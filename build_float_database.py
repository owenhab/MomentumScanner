"""
Float Database Builder
Pulls float data from Yahoo Finance for ALL tradable stocks.
Run weekly to rebuild, daily to refresh prices.

EXPANDED MODE: No float or price filters during build.
All stocks are stored so the scanner can show all 20%+ gappers.
The UI highlights stocks meeting the full criteria (low float, high rvol, price range).

Uses batch API calls for fast daily refresh (~30 seconds).
"""

import time
from datetime import datetime
import logging
import sys

import yfinance as yf
import requests

from core import (
    TRADIER_API_KEY,
    init_database, save_stock, get_all_symbols, update_stock_prices,
    get_batch_quotes, get_historical_data, print_database_summary,
    get_database_connection
)

# Configure logging
logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)

# Track skipped/failed stocks for summary
skipped_stocks = {
    'no_data': [],           # Yahoo Finance returned None
    'no_name': [],           # No name in Yahoo response
    'yahoo_error': [],       # Exception fetching from Yahoo
    'no_history': [],        # Not enough historical data from Tradier
    'no_prev_close': [],     # Could not get prev_close
    'tradier_error': [],     # Exception fetching from Tradier
    'filtered_symbol': [],   # Filtered out (warrants, units, etc.)
}


def get_all_tradable_symbols() -> list:
    """Get list of tradable symbols from NASDAQ's stock screener API."""
    symbols = set()
    filtered_out = []

    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
    }

    exchanges = [
        ("NASDAQ", "https://api.nasdaq.com/api/screener/stocks?tableonly=true&limit=10000&exchange=NASDAQ"),
        ("NYSE", "https://api.nasdaq.com/api/screener/stocks?tableonly=true&limit=10000&exchange=NYSE"),
        ("AMEX", "https://api.nasdaq.com/api/screener/stocks?tableonly=true&limit=10000&exchange=AMEX"),
    ]

    for exchange_name, url in exchanges:
        try:
            response = requests.get(url, headers=headers, timeout=30)
            if response.status_code == 200:
                data = response.json()
                rows = data.get("data", {}).get("table", {}).get("rows", [])
                count = 0
                exchange_filtered = 0
                for row in rows:
                    symbol = row.get("symbol", "")
                    # Filter out warrants, units, and other special securities
                    if symbol:
                        if "/" in symbol or "." in symbol or "^" in symbol:
                            filtered_out.append(f"{symbol} ({exchange_name})")
                            exchange_filtered += 1
                        else:
                            symbols.add(symbol)
                            count += 1
                logger.info(f"Got {count} symbols from {exchange_name} (filtered out {exchange_filtered} special securities)")
        except Exception as e:
            logger.warning(f"Could not fetch {exchange_name} symbols: {e}")

        time.sleep(1)

    # Store filtered symbols
    skipped_stocks['filtered_symbol'] = filtered_out

    logger.info(f"Total unique symbols found: {len(symbols)}")
    logger.info(f"Total filtered out (warrants/units/etc): {len(filtered_out)}")
    return list(symbols)


def get_float_data(symbol: str) -> dict | None:
    """Fetch float and share data from Yahoo Finance."""
    try:
        ticker = yf.Ticker(symbol)
        info = ticker.info

        float_shares = info.get('floatShares')
        shares_outstanding = info.get('sharesOutstanding')
        market_cap = info.get('marketCap')
        name = info.get('shortName', '')
        current_price = info.get('currentPrice') or info.get('regularMarketPrice')

        return {
            'symbol': symbol,
            'name': name,
            'float_shares': float_shares,
            'shares_outstanding': shares_outstanding,
            'market_cap': market_cap,
            'current_price': current_price
        }

    except Exception as e:
        skipped_stocks['yahoo_error'].append(f"{symbol}: {str(e)[:50]}")
        return None


def build_database():
    """
    Main function to build the float database from scratch.

    EXPANDED MODE: Saves ALL stocks with valid data (no float/price filter).
    This allows the scanner to show all 20%+ gappers.
    The UI highlights stocks meeting the full criteria.
    """
    # Reset tracking
    for key in skipped_stocks:
        skipped_stocks[key] = []

    init_database()

    symbols = get_all_tradable_symbols()
    if not symbols:
        logger.error("No symbols retrieved. Check your internet connection.")
        return

    saved_count = 0
    processed_count = 0

    logger.info("=" * 60)
    logger.info("EXPANDED DATABASE BUILD - Saving ALL stocks")
    logger.info("=" * 60)
    logger.info("No float/price filters - scanner will show all 20%+ gappers")
    logger.info("UI will highlight stocks meeting full criteria")
    logger.info("=" * 60)
    logger.info("Starting to fetch data (this will take 2-3 hours)...")

    for i, symbol in enumerate(symbols):
        try:
            data = get_float_data(symbol)

            if data is None:
                skipped_stocks['no_data'].append(symbol)
                continue

            processed_count += 1

            # Save ALL stocks that have valid data
            # No float or price filter - we want everything
            name = data.get('name')
            if name:  # At minimum need a name to be a real stock
                save_stock(data)
                saved_count += 1

                # Log progress for stocks with float data
                float_shares = data.get('float_shares')
                price = data.get('current_price')
                if float_shares and price:
                    logger.debug(f"✓ {symbol}: Float={float_shares:,}, Price=${price:.2f}")
            else:
                skipped_stocks['no_name'].append(symbol)

            if (i + 1) % 100 == 0:
                logger.info(f"Progress: {i + 1}/{len(symbols)} processed, {saved_count} saved")

            time.sleep(0.2)

        except Exception as e:
            skipped_stocks['yahoo_error'].append(f"{symbol}: {str(e)[:50]}")
            continue

    logger.info(f"\nComplete! Processed {processed_count} stocks, {saved_count} saved to database")

    # Print build summary
    print_skip_summary("BUILD")

    # Fetch 60-day average volume from Tradier
    if TRADIER_API_KEY == "YOUR_TRADIER_API_KEY":
        logger.warning("\nSkipping volume data - set TRADIER_API_KEY to fetch 60-day avg volume")
        return

    logger.info("\nFetching 60-day average volume data from Tradier...")

    qualified_symbols = get_all_symbols()

    volume_count = 0
    for i, symbol in enumerate(qualified_symbols):
        try:
            history = get_historical_data(symbol, days=90)

            if len(history) >= 10:
                volumes = [day.get("volume", 0) for day in history[:-1]][-60:]
                prev_close = history[-1].get("close", 0)

                if volumes and prev_close > 0:
                    avg_volume = sum(volumes) / len(volumes)
                    update_stock_prices(symbol, prev_close, avg_volume)
                    volume_count += 1
                else:
                    skipped_stocks['no_prev_close'].append(f"{symbol}: prev_close={prev_close}")
            else:
                skipped_stocks['no_history'].append(f"{symbol}: only {len(history)} days")

            if (i + 1) % 50 == 0:
                logger.info(f"  Volume data: {i + 1}/{len(qualified_symbols)}")

            time.sleep(0.6)

        except Exception as e:
            skipped_stocks['tradier_error'].append(f"{symbol}: {str(e)[:50]}")
            continue

    logger.info(f"Fetched volume data for {volume_count} stocks")

    # Log any stocks that failed to get volume data
    conn = get_database_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT symbol FROM stocks WHERE avg_volume IS NULL")
    missing = cursor.fetchall()
    cursor.execute("SELECT symbol FROM stocks WHERE prev_close IS NULL")
    missing_prev = cursor.fetchall()
    conn.close()

    logger.warning(f"\n{'='*60}")
    logger.warning(f"DATABASE BUILD COMPLETE - SUMMARY")
    logger.warning(f"{'='*60}")
    logger.warning(f"  Total saved to database: {saved_count}")
    logger.warning(f"  Missing avg_volume: {len(missing)}")
    logger.warning(f"  Missing prev_close: {len(missing_prev)}")
    logger.warning(f"{'='*60}")

    if missing:
        logger.warning(f"\n⚠️  STOCKS MISSING VOLUME DATA ({len(missing)}):")
        for row in missing[:50]:  # Show first 50
            logger.warning(f"    - {row[0]}")
        if len(missing) > 50:
            logger.warning(f"    ... and {len(missing) - 50} more")

    if missing_prev:
        logger.warning(f"\n⚠️  STOCKS MISSING PREV_CLOSE ({len(missing_prev)}):")
        for row in missing_prev[:50]:  # Show first 50
            logger.warning(f"    - {row[0]}")
        if len(missing_prev) > 50:
            logger.warning(f"    ... and {len(missing_prev) - 50} more")

    logger.warning(f"\n{'='*60}")
    logger.warning(f"Stocks with missing data won't appear in scanner.")
    logger.warning(f"Use 'python add_stock.py SYMBOL' to manually add missing stocks.")
    logger.warning(f"{'='*60}\n")


def refresh_all():
    """
    Daily refresh using historical data for accurate prev_close.

    Uses historical bars instead of quote's prevclose field because:
    - Quote prevclose can be stale/wrong after splits or corporate actions
    - Historical data is always split-adjusted and accurate

    Takes ~5-10 minutes due to individual API calls per symbol.
    """
    # Reset tracking
    for key in skipped_stocks:
        skipped_stocks[key] = []

    if TRADIER_API_KEY == "YOUR_TRADIER_API_KEY":
        logger.error("Please set TRADIER_API_KEY in core/config.py")
        return

    symbols = get_all_symbols()

    if not symbols:
        logger.error("No stocks in database. Run 'python build_float_database.py' first.")
        return

    logger.info(f"=" * 60)
    logger.info(f"DAILY REFRESH FOR {len(symbols)} STOCKS")
    logger.info(f"=" * 60)
    logger.info(f"Using HISTORICAL DATA for accurate prev_close")
    logger.info(f"(Quote prevclose can be wrong after splits)")
    logger.info(f"=" * 60)

    updated_count = 0
    error_count = 0

    start_time = time.time()
    today = datetime.now().strftime("%Y-%m-%d")

    for i, symbol in enumerate(symbols):
        try:
            # Get last 5 days of history (enough to find prev close)
            history = get_historical_data(symbol, days=5)

            if len(history) >= 1:
                last_bar_date = history[-1].get("date", "")

                # If today's bar exists, prev_close is the bar before it
                # Otherwise, prev_close is the last bar's close
                if last_bar_date == today and len(history) >= 2:
                    prev_close = history[-2].get("close", 0)
                else:
                    prev_close = history[-1].get("close", 0)

                if prev_close and prev_close > 0:
                    update_stock_prices(symbol, prev_close)
                    updated_count += 1
                else:
                    skipped_stocks['no_prev_close'].append(f"{symbol}: prev_close={prev_close}")
                    error_count += 1
            else:
                skipped_stocks['no_history'].append(f"{symbol}: only {len(history)} days")
                error_count += 1

            if (i + 1) % 50 == 0:
                elapsed = time.time() - start_time
                rate = (i + 1) / elapsed if elapsed > 0 else 0
                remaining = (len(symbols) - i - 1) / rate if rate > 0 else 0
                logger.info(f"  Progress: {i + 1}/{len(symbols)} ({updated_count} updated, {error_count} errors, ~{remaining:.0f}s remaining)")

            # Rate limit to avoid API throttling
            time.sleep(0.5)

        except Exception as e:
            error_count += 1
            skipped_stocks['tradier_error'].append(f"{symbol}: {str(e)[:50]}")
            continue

    elapsed = time.time() - start_time

    logger.info(f"\n{'=' * 60}")
    logger.info(f"REFRESH COMPLETE")
    logger.info(f"{'=' * 60}")
    logger.info(f"  Updated: {updated_count} stocks")
    logger.info(f"  Errors: {error_count}")
    logger.info(f"  Time: {elapsed:.1f} seconds")
    logger.info(f"{'=' * 60}")

    # Print detailed error summary
    print_skip_summary("REFRESH")

    logger.info(f"Ready to run: python momentum_scanner.py")


def update_volumes():
    """Update average volume for all stocks (slower, individual calls)."""
    # Reset tracking
    for key in skipped_stocks:
        skipped_stocks[key] = []

    if TRADIER_API_KEY == "YOUR_TRADIER_API_KEY":
        logger.error("Please set TRADIER_API_KEY in core/config.py")
        return

    symbols = get_all_symbols()

    if not symbols:
        logger.error("No stocks in database. Run 'python build_float_database.py' first.")
        return

    logger.info(f"Updating volume data for {len(symbols)} stocks...")

    updated_count = 0
    error_count = 0

    for i, symbol in enumerate(symbols):
        try:
            history = get_historical_data(symbol, days=90)

            if len(history) >= 2:
                today = datetime.now().strftime("%Y-%m-%d")
                last_bar_date = history[-1].get("date", "")

                if last_bar_date == today:
                    prev_close = history[-2].get("close", 0) if len(history) >= 2 else 0
                    volumes = [day.get("volume", 0) for day in history[-62:-2]]
                else:
                    prev_close = history[-1].get("close", 0)
                    volumes = [day.get("volume", 0) for day in history[-61:-1]]

                if volumes and prev_close > 0:
                    avg_volume = sum(volumes) / len(volumes)
                    update_stock_prices(symbol, prev_close, avg_volume)
                    updated_count += 1
                else:
                    skipped_stocks['no_prev_close'].append(f"{symbol}: prev_close={prev_close}")
                    error_count += 1
            else:
                skipped_stocks['no_history'].append(f"{symbol}: only {len(history)} days")
                error_count += 1

            if (i + 1) % 50 == 0:
                logger.info(f"  Processed {i + 1}/{len(symbols)} ({updated_count} updated, {error_count} errors)")

            time.sleep(0.6)

        except Exception as e:
            error_count += 1
            skipped_stocks['tradier_error'].append(f"{symbol}: {str(e)[:50]}")
            continue

    logger.info(f"\nUpdated volume data for {updated_count} stocks, {error_count} errors")
    print_skip_summary("VOLUMES")


def print_skip_summary(operation: str):
    """Print a detailed summary of skipped/failed stocks."""
    total_issues = sum(len(v) for v in skipped_stocks.values())

    if total_issues == 0:
        logger.info(f"\n✓ No issues during {operation}")
        return

    logger.warning(f"\n{'='*60}")
    logger.warning(f"DETAILED {operation} ISSUES ({total_issues} total)")
    logger.warning(f"{'='*60}")

    categories = [
        ('filtered_symbol', 'Filtered (warrants/units/special)', 20),
        ('no_data', 'Yahoo returned no data', 20),
        ('no_name', 'No company name', 20),
        ('yahoo_error', 'Yahoo Finance errors', 10),
        ('no_history', 'Insufficient trading history', 20),
        ('no_prev_close', 'Could not get prev_close', 20),
        ('tradier_error', 'Tradier API errors', 10),
    ]

    for key, label, max_show in categories:
        items = skipped_stocks.get(key, [])
        if items:
            logger.warning(f"\n{label} ({len(items)}):")
            for item in items[:max_show]:
                logger.warning(f"    - {item}")
            if len(items) > max_show:
                logger.warning(f"    ... and {len(items) - max_show} more")

    logger.warning(f"\n{'='*60}")
    logger.warning(f"Use 'python add_stock.py SYMBOL' to manually add missing stocks")
    logger.warning(f"{'='*60}\n")


if __name__ == "__main__":
    if len(sys.argv) > 1:
        command = sys.argv[1].lower()

        if command == "summary":
            print_database_summary()
        elif command == "refresh":
            refresh_all()
        elif command == "volumes":
            update_volumes()
        elif command == "help":
            print("""
Float Database Builder (EXPANDED MODE)
======================================

Builds database of ALL tradable stocks (no float/price filter).
Scanner shows all 20%+ gappers; UI highlights stocks meeting full criteria.

Commands:
  python build_float_database.py             Build database + 60-day avg volume (weekly, 2-3 hours)
  python build_float_database.py refresh     Update prev_close using historical data (~20-40 min)
  python build_float_database.py volumes     Update avg_volume + prev_close (slower)
  python build_float_database.py summary     Show database contents
  python build_float_database.py help        Show this help

Weekly Workflow:
  python build_float_database.py             (rebuilds all data, takes 2-3 hours)

Daily Workflow:
  python build_float_database.py refresh     (update prev_close for all stocks)
  python momentum_scanner.py                 (start scanning)

Troubleshooting:
  python add_stock.py SYMBOL                 (manually add missing stocks)
  python add_stock.py --check SYMBOL         (check if stock is in database)
""")
        else:
            print(f"Unknown command: {command}")
            print("Use 'help' for available commands")
    else:
        build_database()
        print_database_summary()
        print("\nWeekly rebuild complete! Run 'python build_float_database.py refresh' each morning.")
