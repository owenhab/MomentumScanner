"""
Quick Add Stock Script
Adds missing stocks to the database on-demand.

Usage:
  python add_stock.py EGHT           # Add single stock
  python add_stock.py EGHT AAPL TSLA # Add multiple stocks
  python add_stock.py --check EGHT   # Check if stock is in database
"""

import sys
import yfinance as yf

from core import (
    TRADIER_API_KEY,
    init_database,
    save_stock,
    get_historical_data,
    update_stock_prices,
    get_database_connection,
)


def check_stock(symbol: str) -> dict | None:
    """Check if a stock exists in the database and return its data."""
    conn = get_database_connection()
    cursor = conn.cursor()

    cursor.execute("""
        SELECT symbol, name, float_shares, avg_volume, prev_close
        FROM stocks WHERE symbol = ?
    """, (symbol.upper(),))

    row = cursor.fetchone()
    conn.close()

    if row:
        return {
            'symbol': row[0],
            'name': row[1],
            'float_shares': row[2],
            'avg_volume': row[3],
            'prev_close': row[4]
        }
    return None


def add_stock(symbol: str) -> bool:
    """
    Add a stock to the database.
    Fetches float from Yahoo Finance and volume/price from Tradier.

    Returns True if successful.
    """
    symbol = symbol.upper()
    print(f"\n{'='*50}")
    print(f"Adding {symbol} to database...")
    print(f"{'='*50}")

    # Check if already exists
    existing = check_stock(symbol)
    if existing:
        print(f"  {symbol} already in database:")
        print(f"    Name: {existing['name']}")
        print(f"    Float: {existing['float_shares']:,}" if existing['float_shares'] else "    Float: None")
        print(f"    Avg Volume: {existing['avg_volume']:,.0f}" if existing['avg_volume'] else "    Avg Volume: None")
        print(f"    Prev Close: ${existing['prev_close']:.2f}" if existing['prev_close'] else "    Prev Close: None")

        # Check if we need to update missing data
        if existing['prev_close'] and existing['avg_volume']:
            print(f"  ✓ Data complete - no update needed")
            return True
        else:
            print(f"  ⚠ Missing data - will update...")

    # Step 1: Get basic info from Yahoo Finance
    print(f"  Fetching data from Yahoo Finance...")
    try:
        ticker = yf.Ticker(symbol)
        info = ticker.info

        name = info.get('shortName', symbol)
        float_shares = info.get('floatShares')
        shares_outstanding = info.get('sharesOutstanding')
        market_cap = info.get('marketCap')

        print(f"    Name: {name}")
        print(f"    Float: {float_shares:,}" if float_shares else "    Float: Not available")

    except Exception as e:
        print(f"  ✗ Yahoo Finance error: {e}")
        # Create minimal entry anyway
        name = symbol
        float_shares = None
        shares_outstanding = None
        market_cap = None

    # Step 2: Save to database
    init_database()

    stock_data = {
        'symbol': symbol,
        'name': name,
        'float_shares': float_shares,
        'shares_outstanding': shares_outstanding,
        'market_cap': market_cap,
    }

    save_stock(stock_data)
    print(f"  ✓ Saved to database")

    # Step 3: Get volume and price data from Tradier
    if TRADIER_API_KEY and TRADIER_API_KEY != "YOUR_TRADIER_API_KEY":
        print(f"  Fetching historical data from Tradier...")
        try:
            history = get_historical_data(symbol, days=90)

            if len(history) >= 2:
                # Get prev_close from last complete trading day
                prev_close = history[-1].get("close", 0)

                # Calculate 60-day average volume
                volumes = [day.get("volume", 0) for day in history[:-1]][-60:]
                avg_volume = sum(volumes) / len(volumes) if volumes else 0

                if prev_close > 0:
                    update_stock_prices(symbol, prev_close, avg_volume)
                    print(f"    Prev Close: ${prev_close:.2f}")
                    print(f"    Avg Volume: {avg_volume:,.0f}")
                    print(f"  ✓ Updated price/volume data")
                else:
                    print(f"  ⚠ Could not get price data from history")
            else:
                print(f"  ⚠ Not enough historical data ({len(history)} days)")

        except Exception as e:
            print(f"  ✗ Tradier error: {e}")
    else:
        print(f"  ⚠ Skipping Tradier data - no API key configured")

    # Final verification
    final = check_stock(symbol)
    if final:
        print(f"\n  Final database entry:")
        print(f"    Symbol: {final['symbol']}")
        print(f"    Name: {final['name']}")
        print(f"    Float: {final['float_shares']:,}" if final['float_shares'] else "    Float: None")
        print(f"    Avg Volume: {final['avg_volume']:,.0f}" if final['avg_volume'] else "    Avg Volume: None")
        print(f"    Prev Close: ${final['prev_close']:.2f}" if final['prev_close'] else "    Prev Close: None")
        return True

    return False


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        return

    args = sys.argv[1:]

    # Check mode
    if args[0] == "--check":
        if len(args) < 2:
            print("Usage: python add_stock.py --check SYMBOL")
            return

        symbol = args[1].upper()
        data = check_stock(symbol)

        if data:
            print(f"\n{symbol} is in database:")
            print(f"  Name: {data['name']}")
            print(f"  Float: {data['float_shares']:,}" if data['float_shares'] else "  Float: None")
            print(f"  Avg Volume: {data['avg_volume']:,.0f}" if data['avg_volume'] else "  Avg Volume: None")
            print(f"  Prev Close: ${data['prev_close']:.2f}" if data['prev_close'] else "  Prev Close: None")
        else:
            print(f"\n{symbol} is NOT in database")
        return

    # Add mode
    symbols = [s.upper() for s in args]

    print(f"\nAdding {len(symbols)} stock(s) to database...")

    success = 0
    for symbol in symbols:
        if add_stock(symbol):
            success += 1

    print(f"\n{'='*50}")
    print(f"Complete: {success}/{len(symbols)} stocks added/updated")
    print(f"{'='*50}")
    print(f"\nRestart the backend to pick up changes.")


if __name__ == "__main__":
    main()
