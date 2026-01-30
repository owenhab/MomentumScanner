"""
Scanner logic shared between momentum scanner and rapid mover scanner.
Contains criteria checking, price history tracking, and change calculations.
"""

from datetime import datetime, timedelta, timezone
from collections import defaultdict
import threading

from .config import (
    MIN_PRICE, MAX_PRICE, MIN_GAP_PERCENT, MIN_RELATIVE_VOLUME,
    PRICE_HISTORY_MINUTES, PRICE_HISTORY_SECONDS, MIN_2MIN_CHANGE
)


def get_market_mode() -> str:
    """
    Detect current market session: premarket, market, or afterhours.
    
    Schedule (Eastern Time):
    - Premarket: 4:00 AM - 9:29 AM
    - Market: 9:30 AM - 3:59 PM
    - After-hours: 4:00 PM - 8:00 PM
    - Closed: 8:00 PM - 4:00 AM
    
    Returns:
        'premarket', 'market', 'afterhours', or 'closed'
    """
    now_utc = datetime.now(timezone.utc)
    et_offset = timedelta(hours=-5)  # Simplified, ignores DST
    now_et = now_utc + et_offset
    
    hour_et = now_et.hour
    minute_et = now_et.minute
    
    # Convert to minutes since midnight for easier comparisons
    time_minutes = hour_et * 60 + minute_et
    
    # Premarket: 4:00 AM (240) to 9:29 AM (569)
    if 240 <= time_minutes < 570:
        return 'premarket'
    
    # Market hours: 9:30 AM (570) to 3:59 PM (959)
    if 570 <= time_minutes < 960:
        return 'market'
    
    # After-hours: 4:00 PM (960) to 8:00 PM (1200)
    if 960 <= time_minutes < 1200:
        return 'afterhours'
    
    # Closed: 8:00 PM to 4:00 AM
    return 'closed'


def is_extended_hours() -> bool:
    """
    Check if we're in extended hours (premarket or after-hours).
    
    During extended hours, the 'last' price from Tradier may be stale
    (showing the previous close), so we use bid price as a fallback.
    
    Returns:
        True if premarket or afterhours, False otherwise
    """
    mode = get_market_mode()
    return mode in ('premarket', 'afterhours')


def get_et_time() -> datetime:
    """Get current time in Eastern Time."""
    now_utc = datetime.now(timezone.utc)
    et_offset = timedelta(hours=-5)
    return now_utc + et_offset


# ============================================
# MOMENTUM SCANNER LOGIC
# ============================================

def check_momentum_criteria(
    symbol: str,
    price: float,
    volume: int,
    prev_close: float,
    avg_volume: float,
    stock_info: dict
) -> dict | None:
    """
    Check if a stock meets momentum scanner criteria.
    
    Args:
        symbol: Stock symbol
        price: Current price
        volume: Current volume
        prev_close: Previous close price
        avg_volume: Average daily volume
        stock_info: Dict with 'name' and 'float_shares'
    
    Returns:
        Dict with stock data if meets criteria, None otherwise
    """
    if price is None or price <= 0:
        return None
    
    if not (MIN_PRICE <= price <= MAX_PRICE):
        return None
    
    if prev_close is None or prev_close <= 0:
        return None
    
    if avg_volume is None or avg_volume <= 0:
        return None
    
    # Calculate gap from prev_close (always, both premarket and market)
    gap_pct = ((price - prev_close) / prev_close) * 100
    
    # Calculate relative volume
    rel_volume = volume / avg_volume if avg_volume > 0 else 0
    
    if gap_pct >= MIN_GAP_PERCENT and rel_volume >= MIN_RELATIVE_VOLUME:
        return {
            'symbol': symbol,
            'price': price,
            'gap_pct': gap_pct,
            'rel_vol': rel_volume,
            'float_shares': stock_info.get('float_shares', 0),
            'name': stock_info.get('name', symbol),
            'volume': volume,
            'prev_close': prev_close
        }
    
    return None


# ============================================
# RAPID MOVER SCANNER LOGIC
# ============================================

def check_rapid_mover_criteria(
    symbol: str,
    price: float,
    change_2min: float,
    stock_info: dict,
    min_change: float = None
) -> dict | None:
    """
    Check if a stock meets rapid mover criteria.
    
    Args:
        symbol: Stock symbol
        price: Current price
        change_2min: Percentage change over last 2 minutes
        stock_info: Dict with 'name' and 'float_shares'
        min_change: Minimum % change threshold (defaults to config)
    
    Returns:
        Dict with stock data if meets criteria, None otherwise
    """
    if price is None or price <= 0:
        return None
    
    if not (MIN_PRICE <= price <= MAX_PRICE):
        return None
    
    threshold = min_change if min_change is not None else MIN_2MIN_CHANGE
    
    if abs(change_2min) >= threshold:
        return {
            'symbol': symbol,
            'price': price,
            'change_2min': change_2min,
            'float_shares': stock_info.get('float_shares', 0),
            'name': stock_info.get('name', symbol),
        }
    
    return None


# ============================================
# PRICE HISTORY TRACKER
# ============================================

class PriceHistoryTracker:
    """
    Thread-safe tracker for price history.
    Used for calculating N-minute price changes.
    """
    
    def __init__(self, max_seconds: int = 300):
        """
        Initialize tracker.
        
        Args:
            max_seconds: Maximum seconds of history to keep
        """
        self.max_seconds = max_seconds
        self.history = defaultdict(list)
        self.lock = threading.Lock()
    
    def record_price(self, symbol: str, price: float):
        """Record a price point for a symbol."""
        if price is None or price <= 0:
            return
        
        now = datetime.now()
        cutoff = now - timedelta(seconds=self.max_seconds)
        
        with self.lock:
            self.history[symbol].append((now, price))
            # Cleanup old entries
            self.history[symbol] = [
                (ts, p) for ts, p in self.history[symbol]
                if ts > cutoff
            ]
    
    def get_change(self, symbol: str, current_price: float, lookback_seconds: int) -> float:
        """
        Calculate percentage change over a lookback period.
        
        Args:
            symbol: Stock symbol
            current_price: Current price
            lookback_seconds: How far back to look (e.g., 120 for 2 minutes)
        
        Returns:
            Percentage change, or 0.0 if insufficient data
        """
        if current_price is None or current_price <= 0:
            return 0.0
        
        now = datetime.now()
        target_time = now - timedelta(seconds=lookback_seconds)
        
        with self.lock:
            history = self.history.get(symbol, [])
            
            if not history:
                return 0.0
            
            # Find the price closest to target time
            best_price = None
            best_time_diff = float('inf')
            
            for ts, price in history:
                time_diff = abs((ts - target_time).total_seconds())
                if time_diff < best_time_diff:
                    best_time_diff = time_diff
                    best_price = price
            
            # Only use if we have data within 45 seconds of target
            if best_price and best_time_diff < 45 and best_price > 0:
                return ((current_price - best_price) / best_price) * 100
            
            return 0.0
    
    def get_5min_change(self, symbol: str, current_price: float) -> float:
        """Calculate 5-minute percentage change."""
        return self.get_change(symbol, current_price, PRICE_HISTORY_MINUTES * 60)
    
    def get_2min_change(self, symbol: str, current_price: float) -> float:
        """Calculate 2-minute percentage change."""
        return self.get_change(symbol, current_price, 120)


# ============================================
# ALERT TRACKER
# ============================================

class AlertTracker:
    """
    Thread-safe tracker for active alerts.
    Tracks when stocks first appeared and auto-cleans stale alerts.
    """
    
    def __init__(self, stale_minutes: int = 10):
        """
        Initialize tracker.
        
        Args:
            stale_minutes: Minutes after which to remove stale alerts
        """
        self.stale_minutes = stale_minutes
        self.alerts = {}  # symbol -> {first_seen, last_update, data}
        self.lock = threading.Lock()
    
    def update(self, symbol: str, data: dict):
        """Add or update an alert."""
        now = datetime.now()
        
        with self.lock:
            if symbol not in self.alerts:
                self.alerts[symbol] = {
                    'first_seen': now,
                    'last_update': now,
                    'data': data
                }
            else:
                self.alerts[symbol]['last_update'] = now
                self.alerts[symbol]['data'] = data
    
    def remove(self, symbol: str):
        """Remove an alert."""
        with self.lock:
            if symbol in self.alerts:
                del self.alerts[symbol]
    
    def cleanup_stale(self):
        """Remove alerts that haven't been updated recently."""
        now = datetime.now()
        stale_threshold = timedelta(minutes=self.stale_minutes)
        
        with self.lock:
            stale_symbols = [
                symbol for symbol, alert in self.alerts.items()
                if now - alert['last_update'] > stale_threshold
            ]
            
            for symbol in stale_symbols:
                del self.alerts[symbol]
    
    def get_all(self) -> list:
        """Get all alerts as a list of (symbol, alert_data) tuples."""
        with self.lock:
            return list(self.alerts.items())
    
    def get_seconds_on_list(self, symbol: str) -> int:
        """Get how long a symbol has been on the list."""
        with self.lock:
            if symbol in self.alerts:
                return int((datetime.now() - self.alerts[symbol]['first_seen']).total_seconds())
            return 0
    
    def count(self) -> int:
        """Get count of active alerts."""
        with self.lock:
            return len(self.alerts)