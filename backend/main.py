"""
Scanner API Backend
Wraps both momentum scanner and rapid mover scanner logic.
Accepts user's API keys per-request - keys are used transiently and never stored.

Uses shared core modules for all scanner logic.
"""

from fastapi import FastAPI, HTTPException, Header, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import Optional
from datetime import datetime, timezone, timedelta
from collections import defaultdict
from contextlib import asynccontextmanager
import threading
import asyncio
import sys
import os

# Add parent directory to path so we can import core
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from core import (
    MIN_PRICE, MAX_PRICE, MIN_GAP_PERCENT, MIN_RELATIVE_VOLUME, MIN_2MIN_CHANGE,
    HIGHLIGHT_MAX_FLOAT, HIGHLIGHT_MIN_RVOL, HIGHLIGHT_MAX_PRICE, HIGHLIGHT_MIN_PRICE,
    get_quotes, get_scan_universe, get_all_stocks_universe, get_database_count,
    get_market_mode, check_momentum_criteria, check_rapid_mover_criteria,
    get_recent_news, get_aggregated_news, check_has_fresh_news,
    tradier_request,
    # Proven movers
    init_proven_movers_table,
    get_proven_movers,
    add_proven_mover,
    cleanup_proven_movers,
    get_proven_movers_stats,
)
from core.config import PRICE_HISTORY_MINUTES, PRICE_HISTORY_SECONDS

# Startup API key (optional - for pre-warming cache on startup)
# Set via environment variable: TRADIER_API_KEY_STARTUP
STARTUP_API_KEY = os.environ.get("TRADIER_API_KEY_STARTUP")


@asynccontextmanager
async def lifespan(app: FastAPI):
    """
    Startup/shutdown lifecycle manager.

    On startup: Pre-warms price history by fetching quotes for all stocks.
    This makes the first client request much faster.
    """
    print("🚀 Starting Momentum Scanner API...")
    print(f"📊 Database has {get_database_count()} stocks")
    print(f"📈 Market mode: {get_market_mode()}")

    # Pre-warm cache if startup API key is available
    if STARTUP_API_KEY:
        print("🔥 Pre-warming cache with initial quote fetch...")
        try:
            universe = get_all_stocks_universe()
            symbols = list(universe.keys())
            print(f"   Fetching quotes for {len(symbols)} symbols...")

            # Fetch quotes concurrently
            chunks = [symbols[i:i+100] for i in range(0, len(symbols), 100)]
            semaphore = asyncio.Semaphore(MAX_CONCURRENT_BATCHES)

            async def fetch_chunk(chunk):
                async with semaphore:
                    loop = asyncio.get_event_loop()
                    return await loop.run_in_executor(None, get_quotes, chunk, STARTUP_API_KEY)

            results = await asyncio.gather(*[fetch_chunk(chunk) for chunk in chunks])
            total_quotes = sum(len(r) for r in results)
            print(f"✅ Pre-warmed with {total_quotes} quotes")
        except Exception as e:
            print(f"⚠️  Pre-warm failed (non-fatal): {e}")
    else:
        print("ℹ️  No TRADIER_API_KEY_STARTUP env var - skipping pre-warm")
        print("   (Set this to make first scan faster)")

    yield  # App runs here

    print("👋 Shutting down Momentum Scanner API...")


app = FastAPI(
    title="Momentum Scanner API",
    version="3.8.0",  # Version bump for concurrent fetching
    lifespan=lifespan
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Initialize proven movers table on startup
init_proven_movers_table()

# ============================================
# CONFIGURATION
# ============================================

# Percentage move required to reset the "hot" timer
HOT_RESET_PERCENT = 10.0

# Rapid mover quality filters
MIN_VOLUME_DELTA = 5000          # Minimum shares traded during the 2-min move
STABILITY_WINDOW_SECONDS = 60    # Look at 60 seconds of pre-spike data
MAX_PRE_SPIKE_RANGE_PCT = 5.0    # Max 5% range before the spike
VOLUME_HISTORY_SECONDS = 180     # Keep 3 minutes of volume history

# Price activity filter - ensures real trading activity (not just single ticks)
ACTIVITY_WINDOW_SECONDS = 10     # Window to check for price fluctuation
MIN_PRICE_RANGE_PCT = 1.0        # Minimum price range as % within the window (e.g., 1.0 = 1%)

# Proven movers configuration
PROVEN_MOVER_RVOL_THRESHOLD = 3.0  # Relaxed threshold for repeat runners (vs 5.0 normal)
PROVEN_MOVER_CLEANUP_DAYS = 30     # Remove after 30 days of inactivity

# Concurrent API fetching configuration
MAX_CONCURRENT_BATCHES = 10  # Max parallel API calls (be nice to Tradier)

# ============================================
# MODELS
# ============================================

class NewsArticle(BaseModel):
    headline: str
    source: str
    time: str
    url: str

class MomentumResult(BaseModel):
    symbol: str
    name: str
    price: float
    change_5min: float
    gap_percent: float
    volume: int
    relative_volume: float
    float_shares: Optional[int] = None  # Now optional - may be None for some stocks
    prev_close: float
    first_seen: str
    seconds_on_list: int
    hot_price: float  # Price when last marked "hot"
    is_proven_mover: bool = False  # True if this stock has triggered before
    meets_highlight_criteria: bool = False  # True if meets full criteria (float/rvol/price)
    has_fresh_news: bool = False  # True if there's news in the last 24 hours
    news: list[NewsArticle] = []

class RapidMoverResult(BaseModel):
    hit_id: str  # Unique ID for this hit (allows same symbol multiple times)
    symbol: str
    name: str
    price: float  # Frozen at trigger time
    change_2min: float  # Frozen at trigger time
    float_shares: Optional[int] = None  # Now optional - may be None for some stocks
    first_seen: str
    seconds_on_list: int
    hot_price: float  # Price when this hit triggered
    volume_delta: Optional[int] = None  # Frozen at trigger time
    is_hot: bool = False  # True if this was a re-trigger
    meets_highlight_criteria: bool = False  # True if meets float/price criteria (setup stock)
    has_fresh_news: bool = False  # True if there's news in the last 24 hours

class MomentumScanResponse(BaseModel):
    success: bool
    timestamp: str
    market_mode: str  # 'premarket', 'market', 'afterhours', or 'closed'
    results: list[MomentumResult]
    proven_movers_count: Optional[int] = None  # How many proven movers in universe
    error: Optional[str] = None

class RapidMoverScanResponse(BaseModel):
    success: bool
    timestamp: str
    market_mode: str  # Added market_mode to rapid response too
    results: list[RapidMoverResult]
    filtered_count: Optional[int] = None  # How many got filtered out
    error: Optional[str] = None

class HealthResponse(BaseModel):
    status: str
    database_stocks: int
    market_mode: str

class ValidateKeyResponse(BaseModel):
    valid: bool
    message: str

# ============================================
# IN-MEMORY STATE
# ============================================

# Momentum scanner tracking
# Stores: { symbol: { "first_seen": datetime, "hot_price": float } }
momentum_tracking: dict[str, dict] = {}
momentum_tracking_lock = threading.Lock()

price_history_5min: dict[str, list] = defaultdict(list)
price_history_5min_lock = threading.Lock()

# Rapid mover scanner tracking
# Now stores a LIST of hits, each with frozen data at trigger time
# Format: { hit_id: { symbol, name, price, change_2min, float_shares, volume_delta, first_seen, hot_price } }
rapid_hits: dict[str, dict] = {}
rapid_hits_lock = threading.Lock()
rapid_hit_counter = 0  # Unique ID for each hit

# Track last hot_price per symbol to detect re-triggers
rapid_last_hot_price: dict[str, float] = {}
rapid_last_hot_price_lock = threading.Lock()

# How long before a symbol can re-trigger (to avoid duplicate hits on same move)
RAPID_RETRIGGER_COOLDOWN_SECONDS = 30

# Track last trigger time per symbol for cooldown
rapid_last_trigger_time: dict[str, datetime] = {}
rapid_last_trigger_time_lock = threading.Lock()

price_history_2min: dict[str, list] = defaultdict(list)
price_history_2min_lock = threading.Lock()

# Volume tracking for rapid mover quality filter
volume_history: dict[str, list[tuple[datetime, int]]] = defaultdict(list)
volume_history_lock = threading.Lock()


# ============================================
# MOMENTUM TRACKING FUNCTIONS
# ============================================

def get_or_create_momentum_tracking(symbol: str, current_price: float) -> tuple[datetime, float, int]:
    """
    Get or create tracking info for a momentum stock.
    Returns (first_seen, hot_price, seconds_on_list).
    
    Resets the timer if current price is HOT_RESET_PERCENT above the hot_price.
    """
    now = datetime.now()
    
    with momentum_tracking_lock:
        if symbol not in momentum_tracking:
            # New stock - initialize tracking
            momentum_tracking[symbol] = {
                "first_seen": now,
                "hot_price": current_price
            }
            return now, current_price, 0
        
        tracking = momentum_tracking[symbol]
        hot_price = tracking["hot_price"]
        first_seen = tracking["first_seen"]
        
        # Check if stock has moved up HOT_RESET_PERCENT from hot_price
        if hot_price > 0:
            percent_gain = ((current_price - hot_price) / hot_price) * 100
            
            if percent_gain >= HOT_RESET_PERCENT:
                # Reset the timer - stock is "hot" again
                momentum_tracking[symbol] = {
                    "first_seen": now,
                    "hot_price": current_price
                }
                return now, current_price, 0
        
        # No reset - return existing tracking
        seconds_on_list = int((now - first_seen).total_seconds())
        return first_seen, hot_price, seconds_on_list


def should_log_rapid_hit(symbol: str, current_price: float) -> tuple[bool, bool]:
    """
    Determine if we should log a new hit for this symbol.
    
    Returns (should_log, is_hot):
    - should_log: True if this is a new trigger worth logging
    - is_hot: True if this is a re-trigger (price moved +10% from last hot price)
    """
    global rapid_hit_counter
    now = datetime.now()
    
    # Check cooldown - don't log same symbol twice within cooldown period
    with rapid_last_trigger_time_lock:
        last_trigger = rapid_last_trigger_time.get(symbol)
        if last_trigger:
            seconds_since_last = (now - last_trigger).total_seconds()
            if seconds_since_last < RAPID_RETRIGGER_COOLDOWN_SECONDS:
                return False, False
    
    # Check if this is a re-trigger (price moved +10% from last hot price)
    is_hot = False
    with rapid_last_hot_price_lock:
        last_hot_price = rapid_last_hot_price.get(symbol)
        if last_hot_price and last_hot_price > 0:
            percent_gain = ((current_price - last_hot_price) / last_hot_price) * 100
            if percent_gain >= HOT_RESET_PERCENT:
                is_hot = True  # This is a re-trigger
            elif percent_gain < HOT_RESET_PERCENT:
                # Price hasn't moved enough from last hot price - don't log new hit
                # unless this is the first time we're seeing it (last_hot_price would be None)
                return False, False
    
    return True, is_hot


def log_rapid_hit(symbol: str, name: str, price: float, change_2min: float,
                   float_shares: int, volume_delta: int, is_hot: bool,
                   meets_highlight_criteria: bool = False,
                   has_fresh_news: bool = False) -> str:
    """
    Log a new rapid mover hit with frozen data.
    Returns the hit_id.
    """
    global rapid_hit_counter
    now = datetime.now()

    with rapid_hits_lock:
        rapid_hit_counter += 1
        hit_id = f"{symbol}_{rapid_hit_counter}"

        rapid_hits[hit_id] = {
            "symbol": symbol,
            "name": name,
            "price": price,
            "change_2min": change_2min,
            "float_shares": float_shares,
            "volume_delta": volume_delta,
            "first_seen": now,
            "is_hot": is_hot,
            "meets_highlight_criteria": meets_highlight_criteria,
            "has_fresh_news": has_fresh_news
        }

    # Update last hot price and trigger time
    with rapid_last_hot_price_lock:
        rapid_last_hot_price[symbol] = price

    with rapid_last_trigger_time_lock:
        rapid_last_trigger_time[symbol] = now

    return hit_id


# ============================================
# PRICE HISTORY FUNCTIONS
# ============================================

def record_price_5min(symbol: str, price: float):
    """Record price for 5-min change calculation."""
    if not price or price <= 0:
        return
    
    now = datetime.now()
    cutoff = now - timedelta(minutes=PRICE_HISTORY_MINUTES + 1)
    
    with price_history_5min_lock:
        price_history_5min[symbol].append((now, price))
        price_history_5min[symbol] = [
            (ts, p) for ts, p in price_history_5min[symbol] if ts > cutoff
        ]


def get_5min_change(symbol: str, current_price: float) -> float:
    """Calculate 5-min percentage change."""
    if not current_price or current_price <= 0:
        return 0.0
    
    now = datetime.now()
    target_time = now - timedelta(minutes=PRICE_HISTORY_MINUTES)
    
    with price_history_5min_lock:
        history = price_history_5min.get(symbol, [])
        if not history:
            return 0.0
        
        oldest_price = None
        oldest_time = now
        
        for ts, price in history:
            if ts <= target_time and (oldest_price is None or ts > oldest_time):
                oldest_price = price
                oldest_time = ts
        
        if oldest_price is None and history:
            oldest_time, oldest_price = history[0]
        
        if oldest_price and oldest_price > 0:
            return ((current_price - oldest_price) / oldest_price) * 100
        
        return 0.0


def record_price_2min(symbol: str, price: float):
    """Record price for 2-min change calculation."""
    if not price or price <= 0:
        return
    
    now = datetime.now()
    cutoff = now - timedelta(seconds=PRICE_HISTORY_SECONDS)
    
    with price_history_2min_lock:
        price_history_2min[symbol].append((now, price))
        price_history_2min[symbol] = [
            (ts, p) for ts, p in price_history_2min[symbol] if ts > cutoff
        ]


def get_2min_change(symbol: str, current_price: float) -> float:
    """
    Calculate percentage change from the lowest price in the last 2 minutes.
    
    This triggers immediately when threshold is met - doesn't wait for full 2 mins.
    We look for the best entry point (lowest price) in the window and calculate
    the gain from there to current price.
    """
    if not current_price or current_price <= 0:
        return 0.0
    
    now = datetime.now()
    window_start = now - timedelta(seconds=120)
    
    with price_history_2min_lock:
        history = price_history_2min.get(symbol, [])
        if not history:
            return 0.0
        
        # Get all prices within the 2-minute window
        prices_in_window = [
            price for ts, price in history 
            if ts >= window_start and price > 0
        ]
        
        if not prices_in_window:
            return 0.0
        
        # Find the lowest price in the window (best entry point)
        min_price = min(prices_in_window)
        
        if min_price <= 0:
            return 0.0
        
        # Calculate gain from lowest point to current price
        return ((current_price - min_price) / min_price) * 100


# ============================================
# RAPID MOVER QUALITY FILTERS
# ============================================

def record_volume(symbol: str, cumulative_volume: int):
    """Record cumulative volume for volume delta calculation."""
    if cumulative_volume is None or cumulative_volume <= 0:
        return
    
    now = datetime.now()
    cutoff = now - timedelta(seconds=VOLUME_HISTORY_SECONDS)
    
    with volume_history_lock:
        volume_history[symbol].append((now, cumulative_volume))
        volume_history[symbol] = [
            (ts, vol) for ts, vol in volume_history[symbol] if ts > cutoff
        ]


def get_volume_delta(symbol: str, lookback_seconds: int = 120) -> int:
    """
    Calculate shares traded over the lookback period.
    Returns difference between current and past cumulative volume.
    """
    now = datetime.now()
    target_time = now - timedelta(seconds=lookback_seconds)
    
    with volume_history_lock:
        history = volume_history.get(symbol, [])
        
        if len(history) < 2:
            return 0
        
        current_volume = history[-1][1]
        
        # Find volume closest to target time
        old_volume = None
        best_time_diff = float('inf')
        
        for ts, vol in history:
            time_diff = abs((ts - target_time).total_seconds())
            if time_diff < best_time_diff:
                best_time_diff = time_diff
                old_volume = vol
        
        if old_volume and best_time_diff < 45:
            return current_volume - old_volume
        
        return 0


def check_pre_spike_stability(symbol: str) -> tuple[bool, float]:
    """
    Check if the stock had a stable baseline before the current move.
    
    Looks at price range from 120-180 seconds ago (before the 2-min spike window).
    Returns (is_stable, range_pct).
    """
    now = datetime.now()
    
    # Check prices from 120-180 seconds ago (before current 2-min window)
    window_start = now - timedelta(seconds=180)
    window_end = now - timedelta(seconds=120)
    
    with price_history_2min_lock:
        history = price_history_2min.get(symbol, [])
        
        if not history:
            return True, 0.0  # No history, allow it
        
        pre_spike_prices = [
            price for ts, price in history 
            if window_start <= ts <= window_end
        ]
        
        if len(pre_spike_prices) < 3:
            return True, 0.0  # Not enough data, allow it
        
        min_price = min(pre_spike_prices)
        max_price = max(pre_spike_prices)
        avg_price = sum(pre_spike_prices) / len(pre_spike_prices)
        
        if avg_price <= 0:
            return True, 0.0
        
        range_pct = ((max_price - min_price) / avg_price) * 100
        is_stable = range_pct <= MAX_PRE_SPIKE_RANGE_PCT

        return is_stable, round(range_pct, 2)


def has_price_activity(symbol: str) -> tuple[bool, float]:
    """
    Check if the stock has real price activity (fluctuation) in the recent window.

    This filters out stocks with no real trading - where the price is just sitting
    at a single level with no movement. On a chart, these would appear as flat lines
    or single ticks rather than actual candles with bodies/wicks.

    Args:
        symbol: Stock symbol to check

    Returns:
        Tuple of (has_activity, range_pct) where:
        - has_activity: True if price range >= MIN_PRICE_RANGE_PCT
        - range_pct: The actual price range as a percentage within the window
    """
    now = datetime.now()
    window_start = now - timedelta(seconds=ACTIVITY_WINDOW_SECONDS)

    with price_history_2min_lock:
        history = price_history_2min.get(symbol, [])

        if not history:
            return False, 0.0  # No history, reject

        # Get prices within the activity window
        recent_prices = [
            price for ts, price in history
            if ts >= window_start and price > 0
        ]

        if len(recent_prices) < 2:
            return False, 0.0  # Need at least 2 price points to measure fluctuation

        min_price = min(recent_prices)
        max_price = max(recent_prices)

        if min_price <= 0:
            return False, 0.0

        # Calculate range as percentage of min price
        range_pct = ((max_price - min_price) / min_price) * 100

        has_activity = range_pct >= MIN_PRICE_RANGE_PCT

        return has_activity, round(range_pct, 2)


# ============================================
# CONCURRENT QUOTE FETCHING
# ============================================

async def fetch_quotes_concurrent(symbols: list[str], api_key: str) -> dict:
    """
    Fetch quotes for all symbols concurrently in batches.

    Instead of sequential: batch1 -> batch2 -> batch3 (slow)
    Does concurrent: batch1, batch2, batch3 all at once (fast)

    Uses a semaphore to limit concurrent requests to be nice to Tradier.
    """
    if not symbols:
        return {}

    # Split symbols into chunks of 100
    chunks = [symbols[i:i+100] for i in range(0, len(symbols), 100)]

    # Semaphore to limit concurrent requests
    semaphore = asyncio.Semaphore(MAX_CONCURRENT_BATCHES)

    async def fetch_chunk(chunk: list[str]) -> dict:
        async with semaphore:
            # Run the synchronous get_quotes in a thread pool
            loop = asyncio.get_event_loop()
            return await loop.run_in_executor(None, get_quotes, chunk, api_key)

    # Fetch all chunks concurrently
    results = await asyncio.gather(*[fetch_chunk(chunk) for chunk in chunks])

    # Merge all results
    all_quotes = {}
    for chunk_quotes in results:
        all_quotes.update(chunk_quotes)

    return all_quotes


# ============================================
# ENDPOINTS
# ============================================

@app.get("/health", response_model=HealthResponse)
async def health_check():
    """Check API health and database status."""
    return HealthResponse(
        status="healthy",
        database_stocks=get_database_count(),
        market_mode=get_market_mode()
    )


@app.get("/scan", response_model=MomentumScanResponse)
async def run_momentum_scan(
    x_tradier_key: str = Header(..., description="User's Tradier API key"),
    min_5min_change: float = Query(0.0, description="Min 5-min % change filter"),
    require_news: bool = Query(False, description="Only return stocks with news"),
    highlight_only: bool = Query(False, description="Only return stocks meeting highlight criteria")
):
    """
    Run MOMENTUM scan - Shows ALL stocks gapping 20%+.

    EXPANDED MODE: Returns all 20%+ gappers regardless of float/volume/price.
    Each result includes `meets_highlight_criteria` flag indicating if it passes:
    - Float < 10M
    - RVol >= 5x (3x for proven movers)
    - Price $0.50-$20

    Use highlight_only=true to filter to only highlighted stocks (legacy behavior).

    Gap calculation varies by session:
    - Premarket: Gap from yesterday's close (prevclose)
    - Market hours: Gap from yesterday's close (prevclose)
    - After-hours: Gap from TODAY'S 4PM close (close field)

    Hotness tracking:
    - Timer starts when stock first meets criteria
    - Timer resets if stock moves +10% from its "hot price"

    Proven Movers:
    - Stocks that have triggered before get a relaxed RVOL threshold (3x vs 5x)
    - This helps catch repeat runners whose avg_volume got inflated by previous spikes
    - Proven mover status expires after 30 days of inactivity

    Works during premarket, market hours, and after-hours sessions.
    """
    try:
        # Use expanded universe (ALL stocks, not just low-float)
        universe = get_all_stocks_universe()

        if not universe:
            return MomentumScanResponse(
                success=False,
                timestamp=datetime.now().isoformat(),
                market_mode=get_market_mode(),
                results=[],
                error="No stocks in database."
            )

        market_mode = get_market_mode()

        # Get all symbols (we no longer filter by avg_volume - stocks without it just get rvol=0)
        symbols = list(universe.keys())

        if not symbols:
            return MomentumScanResponse(
                success=False,
                timestamp=datetime.now().isoformat(),
                market_mode=market_mode,
                results=[],
                error="No stocks in database. Run build_float_database.py first."
            )

        # Get quotes concurrently (much faster than sequential batches)
        all_quotes = await fetch_quotes_concurrent(symbols, x_tradier_key)

        # Get proven movers set (cached for this request)
        proven_movers = get_proven_movers()

        results = []
        now = datetime.now()

        for symbol in symbols:
            quote = all_quotes.get(symbol)
            if not quote:
                continue

            stock_info = universe[symbol]
            price = quote["price"]
            volume = quote["volume"]

            if not price or price <= 0:
                continue

            # ============================================
            # GAP CALCULATION - Different reference by session
            # ============================================
            # Premarket/Market: Gap from yesterday's close
            # After-hours: Gap from TODAY'S 4PM close (close field)
            #
            # IMPORTANT: We prioritize the DATABASE prev_close over Tradier's
            # prevclose because Tradier's can be stale/wrong after splits.
            # The database is refreshed daily using historical data which is
            # always split-adjusted and accurate.

            if market_mode == 'afterhours':
                # After-hours: compare to today's 4 PM close
                # Use 'close' field (today's regular session close), NOT 'last'
                # 'last' updates with afterhours trades, making gap calc wrong
                reference_price = quote.get('close')
                if not reference_price or reference_price <= 0:
                    # Fallback to database prev_close if close is null
                    reference_price = stock_info.get('prev_close')
                    if not reference_price or reference_price <= 0:
                        # Last resort: Tradier's prevclose
                        reference_price = quote.get('prevclose')
                        if not reference_price or reference_price <= 0:
                            continue
            else:
                # Premarket/Market: compare to yesterday's close
                # Use DATABASE prev_close first (accurate, from historical data)
                # Tradier's prevclose can be wrong after splits/corporate actions
                reference_price = stock_info.get('prev_close')
                if not reference_price or reference_price <= 0:
                    # Fallback to Tradier if database doesn't have it
                    # This catches stocks that failed to get volume data during refresh
                    reference_price = quote.get('prevclose')
                    if not reference_price or reference_price <= 0:
                        continue

            gap_percent = ((price - reference_price) / reference_price) * 100

            # ============================================
            # BASE FILTER: Only 20% gap requirement
            # ============================================
            # This is the only hard filter - everything else is for highlighting
            if gap_percent < MIN_GAP_PERCENT:
                continue

            # Calculate relative volume (may be 0 if no avg_volume data)
            avg_vol = stock_info.get('avg_volume') or 0
            relative_volume = volume / avg_vol if avg_vol > 0 else 0

            # ============================================
            # HIGHLIGHT CRITERIA CALCULATION
            # ============================================
            # Determines if this stock meets the full "setup" criteria
            # Used by UI to visually distinguish quality setups

            float_shares = stock_info.get('float_shares')
            is_proven = symbol in proven_movers
            rvol_threshold = PROVEN_MOVER_RVOL_THRESHOLD if is_proven else HIGHLIGHT_MIN_RVOL

            meets_highlight_criteria = (
                float_shares is not None and
                0 < float_shares <= HIGHLIGHT_MAX_FLOAT and
                relative_volume >= rvol_threshold and
                HIGHLIGHT_MIN_PRICE <= price <= HIGHLIGHT_MAX_PRICE
            )

            # If highlight_only mode, skip non-qualifying stocks
            if highlight_only and not meets_highlight_criteria:
                continue

            record_price_5min(symbol, price)
            change_5min = get_5min_change(symbol, price)

            if min_5min_change > 0 and change_5min < min_5min_change:
                continue

            # Check for fresh news using cached function (fast)
            # This uses a 10-minute cache to avoid repeated API calls
            has_fresh_news = check_has_fresh_news(symbol, lookback_hours=24)

            # Build news list for display (empty - frontend fetches on demand)
            news = []

            if require_news and not news:
                continue

            # Get tracking info (with potential hot reset)
            first_seen, hot_price, seconds_on_list = get_or_create_momentum_tracking(symbol, price)

            # Track as proven mover only if meets highlight criteria
            # (we don't want to pollute proven movers with non-setup stocks)
            if meets_highlight_criteria:
                add_proven_mover(symbol)

            results.append(MomentumResult(
                symbol=symbol,
                name=stock_info['name'],
                price=price,
                change_5min=round(change_5min, 2),
                gap_percent=round(gap_percent, 2),
                volume=volume,
                relative_volume=round(relative_volume, 1),
                float_shares=float_shares,  # May be None
                prev_close=reference_price,  # Shows the reference used (prevclose or today's close)
                first_seen=first_seen.isoformat(),
                seconds_on_list=seconds_on_list,
                hot_price=round(hot_price, 4),
                is_proven_mover=is_proven,
                meets_highlight_criteria=meets_highlight_criteria,
                has_fresh_news=has_fresh_news,
                news=news
            ))

        # Sort by gap_percent descending (leading gaper at top)
        results.sort(key=lambda x: x.gap_percent, reverse=True)

        # Cleanup old entries that no longer meet criteria
        current_symbols = {r.symbol for r in results}
        with momentum_tracking_lock:
            for symbol in list(momentum_tracking.keys()):
                if symbol not in current_symbols:
                    tracking = momentum_tracking[symbol]
                    if (now - tracking["first_seen"]).total_seconds() > 600:
                        del momentum_tracking[symbol]

        # Cleanup stale proven movers (runs quickly, just a DELETE query)
        cleanup_proven_movers(PROVEN_MOVER_CLEANUP_DAYS)

        return MomentumScanResponse(
            success=True,
            timestamp=now.isoformat(),
            market_mode=market_mode,
            results=results,
            proven_movers_count=len(proven_movers)
        )

    except Exception as e:
        return MomentumScanResponse(
            success=False,
            timestamp=datetime.now().isoformat(),
            market_mode=get_market_mode(),
            results=[],
            error=str(e)
        )


@app.get("/rapid", response_model=RapidMoverScanResponse)
async def run_rapid_mover_scan(
    x_tradier_key: str = Header(..., description="User's Tradier API key"),
    min_2min_change: float = Query(10.0, description="Min 2-min % change"),
    min_volume_delta: int = Query(MIN_VOLUME_DELTA, description="Min shares traded during move"),
    require_stability: bool = Query(False, description="Require stable baseline before spike"),
    require_activity: bool = Query(True, description="Require price fluctuation (filters flat/single-tick stocks)")
):
    """
    Run RAPID MOVER scan - Stocks moving 10%+ in 2 minutes.

    Each trigger is logged as a separate "hit" with frozen data.
    The same symbol can appear multiple times if it re-triggers.
    All hits persist indefinitely for review.

    Quality filters (for NEW entries only):
    - min_volume_delta: Minimum shares traded during the 2-min move (default 5000)
    - require_stability: Require stable baseline (max 5% range) before spike (default True)
    - require_activity: Require price fluctuation in 10-sec window (filters noise/flat stocks)

    NOTE: No price or float filter - catches moves on ANY stock.
    Uses expanded universe (all stocks in database).

    Works during premarket, market hours, and after-hours sessions.
    """
    try:
        # Use expanded universe (ALL stocks, not just low-float)
        universe = get_all_stocks_universe()
        market_mode = get_market_mode()
        
        if not universe:
            return RapidMoverScanResponse(
                success=False,
                timestamp=datetime.now().isoformat(),
                market_mode=market_mode,
                results=[],
                error="No stocks in database."
            )
        
        symbols = list(universe.keys())

        # Get quotes concurrently (much faster than sequential batches)
        all_quotes = await fetch_quotes_concurrent(symbols, x_tradier_key)
        
        filtered_count = 0
        now = datetime.now()
        
        # Check each symbol for new triggers
        for symbol, stock_info in universe.items():
            quote = all_quotes.get(symbol)
            if not quote:
                continue
            
            price = quote["price"]
            volume = quote.get("volume", 0)
            
            if not price or price <= 0:
                continue
            
            # NOTE: No price filter for rapid scanner - we want to catch moves at ANY price
            # The momentum scanner still uses MIN_PRICE/MAX_PRICE for gap plays
            
            # Record price and volume history
            record_price_2min(symbol, price)
            record_volume(symbol, volume)
            
            # Calculate 2-min change
            change_2min = get_2min_change(symbol, price)
            
            # Check threshold
            if abs(change_2min) < min_2min_change:
                continue
            
            # Check if we should log this as a new hit
            should_log, is_hot = should_log_rapid_hit(symbol, price)
            
            if not should_log:
                continue
            
            # Get volume delta
            volume_delta = get_volume_delta(symbol, lookback_seconds=120)
            
            # Apply quality filters for brand new symbols (not re-triggers)
            if not is_hot:
                # Check if this symbol has ever triggered before
                with rapid_last_hot_price_lock:
                    ever_triggered = symbol in rapid_last_hot_price

                if not ever_triggered:
                    # Brand new symbol - apply filters

                    # Volume filter: ensure real volume behind the move
                    if volume_delta < min_volume_delta:
                        filtered_count += 1
                        continue

                    # Stability filter: require stable baseline before spike
                    # Filters out stocks that were already volatile/moving
                    if require_stability:
                        is_stable, pre_spike_range = check_pre_spike_stability(symbol)
                        if not is_stable:
                            filtered_count += 1
                            continue

                    # Activity filter: ensure real price movement (not just single ticks)
                    # Filters out flat/stale stocks with no actual trading activity
                    if require_activity:
                        active, range_cents = has_price_activity(symbol)
                        if not active:
                            filtered_count += 1
                            continue

            # Calculate highlight criteria (float + price only, no rvol for rapid scanner)
            float_shares = stock_info.get('float_shares')
            meets_highlight = (
                float_shares is not None and
                0 < float_shares <= HIGHLIGHT_MAX_FLOAT and
                HIGHLIGHT_MIN_PRICE <= price <= HIGHLIGHT_MAX_PRICE
            )

            # Check for fresh news using cached function (fast)
            has_fresh_news = check_has_fresh_news(symbol, lookback_hours=24)

            # Log the hit with frozen data
            log_rapid_hit(
                symbol=symbol,
                name=stock_info['name'],
                price=price,
                change_2min=change_2min,
                float_shares=float_shares,
                volume_delta=volume_delta,
                is_hot=is_hot,
                meets_highlight_criteria=meets_highlight,
                has_fresh_news=has_fresh_news
            )
        
        # Build results from all stored hits
        results = []
        with rapid_hits_lock:
            for hit_id, hit_data in rapid_hits.items():
                first_seen = hit_data["first_seen"]
                seconds_on_list = int((now - first_seen).total_seconds())
                
                # is_hot fades after 10 seconds
                is_hot = hit_data["is_hot"] and seconds_on_list < 10
                
                results.append(RapidMoverResult(
                    hit_id=hit_id,
                    symbol=hit_data["symbol"],
                    name=hit_data["name"],
                    price=hit_data["price"],
                    change_2min=round(hit_data["change_2min"], 2),
                    float_shares=hit_data["float_shares"],
                    first_seen=first_seen.isoformat(),
                    seconds_on_list=seconds_on_list,
                    hot_price=round(hit_data["price"], 4),
                    volume_delta=hit_data["volume_delta"],
                    is_hot=is_hot,
                    meets_highlight_criteria=hit_data.get("meets_highlight_criteria", False),
                    has_fresh_news=hit_data.get("has_fresh_news", False)
                ))
        
        # Sort: hot hits first, then by first_seen (newest first)
        # Using negative tuple: (is_hot descending, first_seen descending)
        results.sort(key=lambda x: (x.is_hot, x.first_seen), reverse=True)
        
        return RapidMoverScanResponse(
            success=True,
            timestamp=now.isoformat(),
            market_mode=market_mode,
            results=results,
            filtered_count=filtered_count
        )
        
    except Exception as e:
        return RapidMoverScanResponse(
            success=False,
            timestamp=datetime.now().isoformat(),
            market_mode=get_market_mode(),
            results=[],
            error=str(e)
        )


@app.get("/validate-key")
async def validate_tradier_key(x_tradier_key: str = Header(...)):
    """Validate that a Tradier API key works."""
    try:
        tradier_request("/markets/quotes", {"symbols": "AAPL"}, x_tradier_key)
        return ValidateKeyResponse(valid=True, message="Tradier API key is valid")
    except Exception as e:
        if "Invalid" in str(e) or "401" in str(e):
            return ValidateKeyResponse(valid=False, message="Invalid Tradier API key")
        raise HTTPException(status_code=502, detail=str(e))


@app.get("/universe")
async def get_universe_info():
    """Get list of all symbols in the scan universe."""
    universe = get_scan_universe()
    symbols_list = list(universe.keys())
    return {
        "count": len(universe),
        "symbols": symbols_list[:100],
        "note": f"Full universe of {len(universe)} symbols used in scans"
    }


@app.get("/market-status")
async def get_market_status():
    """Get current market mode and time info."""
    now_utc = datetime.now(timezone.utc)
    et_offset = timedelta(hours=-5)
    now_et = now_utc + et_offset
    
    market_mode = get_market_mode()
    
    # Session descriptions
    session_info = {
        'premarket': 'Pre-market session (4:00 AM - 9:30 AM ET)',
        'market': 'Regular market hours (9:30 AM - 4:00 PM ET)',
        'afterhours': 'After-hours session (4:00 PM - 8:00 PM ET)',
        'closed': 'Market closed (8:00 PM - 4:00 AM ET)'
    }
    
    return {
        "market_mode": market_mode,
        "session_description": session_info.get(market_mode, "Unknown"),
        "time_et": now_et.strftime("%H:%M:%S"),
        "time_utc": now_utc.strftime("%H:%M:%S"),
        "extended_hours_active": market_mode in ('premarket', 'afterhours'),
        "note": "Gap calculated from Tradier's LIVE prevclose. Extended hours use bid price."
    }


@app.get("/tracking-stats")
async def get_tracking_stats():
    """Debug endpoint to see current tracking state."""
    with momentum_tracking_lock:
        momentum_count = len(momentum_tracking)
        momentum_symbols = list(momentum_tracking.keys())[:10]
    
    with rapid_hits_lock:
        rapid_hit_count = len(rapid_hits)
        recent_hits = sorted(
            rapid_hits.items(), 
            key=lambda x: x[1]["first_seen"], 
            reverse=True
        )[:10]
        rapid_sample = [
            f"{h[1]['symbol']} @ {h[1]['first_seen'].strftime('%H:%M:%S')}" 
            for h in recent_hits
        ]
    
    with rapid_last_hot_price_lock:
        unique_symbols = len(rapid_last_hot_price)
    
    return {
        "momentum_tracked": momentum_count,
        "momentum_sample": momentum_symbols,
        "rapid_total_hits": rapid_hit_count,
        "rapid_unique_symbols": unique_symbols,
        "rapid_recent_hits": rapid_sample,
        "hot_reset_threshold": f"{HOT_RESET_PERCENT}%",
        "retrigger_cooldown_seconds": RAPID_RETRIGGER_COOLDOWN_SECONDS,
        "rapid_filters": {
            "min_volume_delta": MIN_VOLUME_DELTA,
            "require_stability": True,
            "max_pre_spike_range_pct": MAX_PRE_SPIKE_RANGE_PCT,
            "stability_window_seconds": STABILITY_WINDOW_SECONDS,
            "require_activity": True,
            "activity_window_seconds": ACTIVITY_WINDOW_SECONDS,
            "min_price_range_pct": MIN_PRICE_RANGE_PCT
        }
    }


# ============================================
# DEBUG ENDPOINTS
# ============================================

@app.get("/debug/quote/{symbol}")
async def debug_quote(
    symbol: str,
    x_tradier_key: str = Header(..., description="User's Tradier API key")
):
    """
    Debug endpoint to see raw quote data for a symbol.
    Useful for verifying the extended hours fix and gap calculation.
    
    Shows:
    - Raw data from Tradier
    - Processed data after extended hours fix
    - Which price source is being used
    - Which reference is used for gap (prevclose vs today's close)
    """
    try:
        symbol = symbol.upper()
        
        # Get processed quote (with extended hours fix applied)
        quotes = get_quotes([symbol], x_tradier_key)
        processed_quote = quotes.get(symbol)
        
        if not processed_quote:
            return {"error": f"No quote found for {symbol}"}
        
        # Get raw quote from Tradier for comparison
        raw_data = tradier_request("/markets/quotes", {"symbols": symbol}, x_tradier_key)
        raw_quote = raw_data.get("quotes", {}).get("quote", {})
        
        market_mode = get_market_mode()

        # Check database value too (use expanded universe, not filtered)
        universe = get_all_stocks_universe()
        db_info = universe.get(symbol, {})
        
        # Determine price source
        price_source = "unknown"
        if processed_quote["price"] == raw_quote.get("bid"):
            price_source = "bid (extended hours fix)"
        elif processed_quote["price"] == raw_quote.get("last"):
            price_source = "last"
        
        # Determine gap reference based on market mode
        # Note: We prioritize database prev_close over Tradier's prevclose
        # because Tradier's can be stale after splits
        if market_mode == 'afterhours':
            gap_reference = processed_quote.get("close")  # Today's 4 PM close
            gap_reference_name = "close (today's 4PM close)"
            if not gap_reference or gap_reference <= 0:
                gap_reference = db_info.get("prev_close")
                gap_reference_name = "database prev_close (fallback - close was null)"
                if not gap_reference or gap_reference <= 0:
                    gap_reference = processed_quote.get("prevclose")
                    gap_reference_name = "tradier prevclose (last resort)"
        else:
            # Premarket/Market: Use database prev_close first (accurate)
            gap_reference = db_info.get("prev_close")
            gap_reference_name = "database prev_close (from historical data)"
            if not gap_reference or gap_reference <= 0:
                gap_reference = processed_quote.get("prevclose")
                gap_reference_name = "tradier prevclose (fallback - not in database)"
        
        # Calculate gap using the correct reference
        gap = None
        if gap_reference and gap_reference > 0:
            gap = ((processed_quote["price"] - gap_reference) / gap_reference) * 100
        
        # Check proven mover status
        proven_movers = get_proven_movers()
        is_proven = symbol in proven_movers
        
        return {
            "symbol": symbol,
            "market_mode": market_mode,
            "processed_quote": {
                "price": processed_quote["price"],
                "last": processed_quote.get("last"),
                "close": processed_quote.get("close"),  # Today's regular session close
                "prevclose": processed_quote["prevclose"],
                "bid": processed_quote["bid"],
                "ask": processed_quote["ask"],
                "volume": processed_quote["volume"],
            },
            "raw_from_tradier": {
                "last": raw_quote.get("last"),
                "close": raw_quote.get("close"),  # Today's regular session close
                "prevclose": raw_quote.get("prevclose"),
                "bid": raw_quote.get("bid"),
                "ask": raw_quote.get("ask"),
                "volume": raw_quote.get("volume"),
            },
            "database_values": {
                "prev_close": db_info.get("prev_close"),
                "avg_volume": db_info.get("avg_volume"),
                "float_shares": db_info.get("float_shares"),
            },
            "proven_mover_status": {
                "is_proven_mover": is_proven,
                "rvol_threshold": PROVEN_MOVER_RVOL_THRESHOLD if is_proven else MIN_RELATIVE_VOLUME,
            },
            "analysis": {
                "price_source": price_source,
                "gap_reference": gap_reference_name,
                "gap_reference_value": gap_reference,
                "calculated_gap": round(gap, 2) if gap else None,
                "passes_20pct_gap": gap >= 20 if gap else False,
            }
        }
    except Exception as e:
        return {"error": str(e)}


@app.get("/debug/price-history/{symbol}")
async def debug_price_history(symbol: str):
    """
    Debug endpoint to see price history state for a symbol.
    Use this when a stock should have triggered but didn't.
    
    Shows:
    - Current price history entries
    - Volume history entries
    - Overall tracking stats (memory usage indicators)
    """
    symbol = symbol.upper()
    now = datetime.now()
    
    with price_history_2min_lock:
        history = price_history_2min.get(symbol, [])
        history_data = [
            {"time": ts.strftime("%H:%M:%S"), "price": p, "age_seconds": int((now - ts).total_seconds())}
            for ts, p in history
        ]
    
    with volume_history_lock:
        vol_history = volume_history.get(symbol, [])
        vol_data = [
            {"time": ts.strftime("%H:%M:%S"), "volume": v, "age_seconds": int((now - ts).total_seconds())}
            for ts, v in vol_history
        ]
    
    # Calculate what 2min change would be right now
    current_2min_change = None
    if history_data:
        prices_in_window = [h["price"] for h in history_data if h["age_seconds"] <= 120]
        if prices_in_window:
            min_price = min(prices_in_window)
            current_price = history_data[-1]["price"] if history_data else 0
            if min_price > 0:
                current_2min_change = round(((current_price - min_price) / min_price) * 100, 2)
    
    # Check rapid tracking state for this symbol
    with rapid_last_hot_price_lock:
        last_hot_price = rapid_last_hot_price.get(symbol)
    
    with rapid_last_trigger_time_lock:
        last_trigger = rapid_last_trigger_time.get(symbol)
        last_trigger_str = last_trigger.strftime("%H:%M:%S") if last_trigger else None
        seconds_since_trigger = int((now - last_trigger).total_seconds()) if last_trigger else None
    
    return {
        "symbol": symbol,
        "price_history_count": len(history_data),
        "price_history": history_data[-20:],  # Last 20 entries
        "volume_history_count": len(vol_data),
        "volume_history": vol_data[-10:],
        "calculated_2min_change": current_2min_change,
        "rapid_tracking": {
            "last_hot_price": last_hot_price,
            "last_trigger_time": last_trigger_str,
            "seconds_since_last_trigger": seconds_since_trigger,
            "in_cooldown": seconds_since_trigger is not None and seconds_since_trigger < RAPID_RETRIGGER_COOLDOWN_SECONDS,
        },
        "global_stats": {
            "total_symbols_with_price_history": len(price_history_2min),
            "total_symbols_with_volume_history": len(volume_history),
            "total_rapid_hits": len(rapid_hits),
            "total_hot_prices_tracked": len(rapid_last_hot_price),
            "total_trigger_times_tracked": len(rapid_last_trigger_time),
        }
    }


@app.get("/debug/proven-movers")
async def debug_proven_movers():
    """
    Debug endpoint to see the proven movers list.
    
    Proven movers are stocks that have previously triggered the momentum scanner.
    They get a relaxed RVOL threshold (3x instead of 5x) to catch repeat runners
    whose avg_volume got inflated by previous spikes.
    """
    movers = get_proven_movers_stats()
    proven_set = get_proven_movers()
    
    return {
        "count": len(movers),
        "config": {
            "rvol_threshold_normal": MIN_RELATIVE_VOLUME,
            "rvol_threshold_proven": PROVEN_MOVER_RVOL_THRESHOLD,
            "cleanup_days": PROVEN_MOVER_CLEANUP_DAYS,
        },
        "proven_movers": movers[:50],  # Limit to 50 for readability
        "note": f"Showing {min(len(movers), 50)} of {len(movers)} proven movers"
    }


# ============================================
# NEWS ENDPOINT
# ============================================

class NewsArticleResponse(BaseModel):
    headline: str
    source: str
    time: str
    url: str
    summary: str = ""


class NewsResponse(BaseModel):
    symbol: str
    articles: list[NewsArticleResponse]
    source_count: int
    note: str


@app.get("/news/{symbol}")
async def get_symbol_news(
    symbol: str,
    max_articles: int = Query(default=10, ge=1, le=20),
    lookback_hours: int = Query(default=48, ge=1, le=168),
):
    """
    Get aggregated news for a stock symbol from multiple FREE sources.

    Sources:
    - Yahoo Finance RSS
    - Google News RSS
    - TickerTick API

    No API key required.
    """
    try:
        symbol = symbol.upper()

        # Get company name from database for better Google search
        universe = get_all_stocks_universe()
        company_name = universe.get(symbol, {}).get('name', symbol)

        # Fetch aggregated news from free sources
        articles = get_aggregated_news(
            symbol=symbol,
            company_name=company_name,
            max_articles=max_articles,
            lookback_hours=lookback_hours
        )

        # Format response
        formatted_articles = [
            NewsArticleResponse(
                headline=a['headline'],
                source=a['source'],
                time=a['time'].isoformat() if hasattr(a['time'], 'isoformat') else str(a['time']),
                url=a['url'],
                summary=a.get('summary', '')
            )
            for a in articles
        ]

        # Count unique sources
        sources = set(a['source'] for a in articles)

        return NewsResponse(
            symbol=symbol,
            articles=formatted_articles,
            source_count=len(sources),
            note=f"Aggregated from {len(sources)} sources: {', '.join(sorted(sources))}" if sources else "No recent news found"
        )

    except Exception as e:
        raise HTTPException(status_code=500, detail=f"News fetch error: {str(e)}")


# ============================================
# RUN SERVER
# ============================================

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)