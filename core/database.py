"""
Database helpers for the float database.
Handles all SQLite operations for storing and retrieving stock data.
"""

import sqlite3
from datetime import datetime, timedelta
import os

from .config import DATABASE_PATH, MAX_FLOAT


def get_db_path() -> str:
    """Get the database path, allowing override via environment variable."""
    return os.environ.get("DATABASE_PATH", DATABASE_PATH)


def init_database():
    """Create the SQLite database and table if they don't exist."""
    conn = sqlite3.connect(get_db_path())
    cursor = conn.cursor()
    
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS stocks (
            symbol TEXT PRIMARY KEY,
            name TEXT,
            float_shares INTEGER,
            shares_outstanding INTEGER,
            market_cap REAL,
            avg_volume REAL,
            prev_close REAL,
            volume_updated TEXT,
            last_updated TEXT
        )
    """)
    
    conn.commit()
    conn.close()


def save_stock(stock_data: dict):
    """
    Save stock data to the database.
    
    Args:
        stock_data: Dict with symbol, name, float_shares, etc.
    """
    conn = sqlite3.connect(get_db_path())
    cursor = conn.cursor()
    
    cursor.execute("""
        INSERT OR REPLACE INTO stocks 
        (symbol, name, float_shares, shares_outstanding, market_cap, avg_volume, prev_close, volume_updated, last_updated)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    """, (
        stock_data['symbol'],
        stock_data['name'],
        stock_data['float_shares'],
        stock_data['shares_outstanding'],
        stock_data['market_cap'],
        stock_data.get('avg_volume'),
        stock_data.get('prev_close'),
        stock_data.get('volume_updated'),
        datetime.now().isoformat()
    ))
    
    conn.commit()
    conn.close()


def update_stock_prices(symbol: str, prev_close: float, avg_volume: float = None):
    """
    Update price/volume data for a stock.
    
    Args:
        symbol: Stock symbol
        prev_close: Previous closing price
        avg_volume: Average volume (optional, only updates if provided)
    """
    conn = sqlite3.connect(get_db_path())
    cursor = conn.cursor()
    
    if avg_volume is not None:
        cursor.execute("""
            UPDATE stocks 
            SET avg_volume = ?, prev_close = ?, volume_updated = ?
            WHERE symbol = ?
        """, (avg_volume, prev_close, datetime.now().isoformat(), symbol))
    else:
        cursor.execute("""
            UPDATE stocks 
            SET prev_close = ?, volume_updated = ?
            WHERE symbol = ?
        """, (prev_close, datetime.now().isoformat(), symbol))
    
    conn.commit()
    conn.close()


def get_all_symbols() -> list:
    """
    Get all symbols in the database.
    
    Returns:
        List of symbol strings
    """
    db_path = get_db_path()
    if not os.path.exists(db_path):
        return []
    
    conn = sqlite3.connect(db_path)
    cursor = conn.cursor()
    
    cursor.execute("SELECT symbol FROM stocks")
    symbols = [row[0] for row in cursor.fetchall()]
    
    conn.close()
    return symbols


def get_scan_universe() -> dict:
    """
    Get all stocks that meet float criteria with their data.
    
    Returns:
        Dict of {symbol: {name, float_shares, avg_volume, prev_close}}
    """
    db_path = get_db_path()
    if not os.path.exists(db_path):
        return {}
    
    conn = sqlite3.connect(db_path)
    cursor = conn.cursor()
    
    cursor.execute("""
        SELECT symbol, name, float_shares, avg_volume, prev_close
        FROM stocks 
        WHERE float_shares <= ? AND float_shares > 0
    """, (MAX_FLOAT,))
    
    stocks = {}
    for row in cursor.fetchall():
        symbol, name, float_shares, avg_volume, prev_close = row
        stocks[symbol] = {
            'name': name or symbol,
            'float_shares': float_shares,
            'avg_volume': avg_volume,
            'prev_close': prev_close
        }
    
    conn.close()
    return stocks


def get_all_stocks_universe() -> dict:
    """
    Get ALL stocks in database with their data (no float filter).

    Used for expanded gap scanner that shows all 20%+ gappers.
    Float may be None for some stocks - UI should handle this gracefully.

    EXPANDED: Now returns ALL stocks, even those without prev_close.
    The scanner will use Tradier's live data for gap calculation when
    database prev_close is missing.

    Returns:
        Dict of {symbol: {name, float_shares, avg_volume, prev_close}}
        Note: float_shares and prev_close may be None for some stocks
    """
    db_path = get_db_path()
    if not os.path.exists(db_path):
        return {}

    conn = sqlite3.connect(db_path)
    cursor = conn.cursor()

    # Return ALL stocks in database
    # No filters - scanner will use Tradier data when database values are missing
    cursor.execute("""
        SELECT symbol, name, float_shares, avg_volume, prev_close
        FROM stocks
    """)

    stocks = {}
    for row in cursor.fetchall():
        symbol, name, float_shares, avg_volume, prev_close = row
        stocks[symbol] = {
            'name': name or symbol,
            'float_shares': float_shares,  # May be None
            'avg_volume': avg_volume,      # May be None
            'prev_close': prev_close       # May be None - scanner uses Tradier fallback
        }

    conn.close()
    return stocks


def get_scan_universe_basic() -> dict:
    """
    Get basic stock info (name, float) - for rapid mover scanner that doesn't need volume.

    Returns:
        Dict of {symbol: {name, float_shares}}
    """
    db_path = get_db_path()
    if not os.path.exists(db_path):
        return {}

    conn = sqlite3.connect(db_path)
    cursor = conn.cursor()

    cursor.execute("""
        SELECT symbol, name, float_shares
        FROM stocks 
        WHERE float_shares <= ? AND float_shares > 0
    """, (MAX_FLOAT,))
    
    stocks = {}
    for row in cursor.fetchall():
        symbol, name, float_shares = row
        stocks[symbol] = {
            'name': name or symbol,
            'float_shares': float_shares
        }
    
    conn.close()
    return stocks


def get_database_count() -> int:
    """Get count of stocks in database that meet criteria."""
    db_path = get_db_path()
    if not os.path.exists(db_path):
        return 0
    
    conn = sqlite3.connect(db_path)
    cursor = conn.cursor()
    cursor.execute("""
        SELECT COUNT(*) FROM stocks 
        WHERE float_shares <= ? AND float_shares > 0
    """, (MAX_FLOAT,))
    count = cursor.fetchone()[0]
    conn.close()
    return count


def get_volume_freshness() -> tuple:
    """
    Check when volume data was last updated.
    
    Returns:
        Tuple of (is_fresh: bool, hours_old: float)
    """
    db_path = get_db_path()
    if not os.path.exists(db_path):
        return False, float('inf')
    
    conn = sqlite3.connect(db_path)
    cursor = conn.cursor()
    
    cursor.execute("""
        SELECT volume_updated FROM stocks 
        WHERE volume_updated IS NOT NULL 
        LIMIT 1
    """)
    
    result = cursor.fetchone()
    conn.close()
    
    if not result or not result[0]:
        return False, float('inf')
    
    try:
        last_update = datetime.fromisoformat(result[0])
        hours_old = (datetime.now() - last_update).total_seconds() / 3600
        is_fresh = hours_old < 20
        return is_fresh, hours_old
    except:
        return False, float('inf')


def print_database_summary():
    """Print a summary of database contents."""
    db_path = get_db_path()
    if not os.path.exists(db_path):
        print("Database not found. Run build_float_database.py first.")
        return
    
    conn = sqlite3.connect(db_path)
    cursor = conn.cursor()
    
    cursor.execute("""
        SELECT symbol, name, float_shares 
        FROM stocks 
        WHERE float_shares <= ?
        ORDER BY float_shares ASC
    """, (MAX_FLOAT,))
    
    stocks = cursor.fetchall()
    conn.close()
    
    print(f"\n{'='*60}")
    print(f"FLOAT DATABASE SUMMARY")
    print(f"{'='*60}")
    print(f"Total stocks meeting criteria: {len(stocks)}")
    print(f"Float filter: <= {MAX_FLOAT:,} shares")
    print(f"\nTop 20 lowest float stocks:")
    print(f"{'-'*60}")
    print(f"{'Symbol':<10} {'Name':<30} {'Float':>15}")
    print(f"{'-'*60}")
    
    for symbol, name, float_shares in stocks[:20]:
        name_truncated = (name[:27] + '...') if name and len(name) > 30 else (name or '')
        print(f"{symbol:<10} {name_truncated:<30} {float_shares:>15,}")


def get_database_connection():
    """Get a raw database connection for advanced queries."""
    return sqlite3.connect(get_db_path())


# ============================================
# PROVEN MOVERS (Repeat Runners)
# ============================================

def init_proven_movers_table():
    """Create the proven_movers table if it doesn't exist."""
    conn = sqlite3.connect(get_db_path())
    cursor = conn.cursor()
    
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS proven_movers (
            symbol TEXT PRIMARY KEY,
            first_triggered TEXT,
            last_triggered TEXT,
            trigger_count INTEGER DEFAULT 1
        )
    """)
    
    conn.commit()
    conn.close()


def is_proven_mover(symbol: str) -> bool:
    """Check if a symbol is in the proven movers list."""
    conn = sqlite3.connect(get_db_path())
    cursor = conn.cursor()
    
    cursor.execute("SELECT 1 FROM proven_movers WHERE symbol = ?", (symbol,))
    result = cursor.fetchone()
    
    conn.close()
    return result is not None


def get_proven_movers() -> set:
    """Get all proven mover symbols as a set for fast lookup."""
    db_path = get_db_path()
    if not os.path.exists(db_path):
        return set()
    
    conn = sqlite3.connect(db_path)
    cursor = conn.cursor()
    
    cursor.execute("SELECT symbol FROM proven_movers")
    symbols = {row[0] for row in cursor.fetchall()}
    
    conn.close()
    return symbols


def add_proven_mover(symbol: str):
    """Add or update a symbol in the proven movers list."""
    conn = sqlite3.connect(get_db_path())
    cursor = conn.cursor()
    
    now = datetime.now().isoformat()
    
    # Try to update existing entry
    cursor.execute("""
        UPDATE proven_movers 
        SET last_triggered = ?, trigger_count = trigger_count + 1
        WHERE symbol = ?
    """, (now, symbol))
    
    # If no row was updated, insert new entry
    if cursor.rowcount == 0:
        cursor.execute("""
            INSERT INTO proven_movers (symbol, first_triggered, last_triggered, trigger_count)
            VALUES (?, ?, ?, 1)
        """, (symbol, now, now))
    
    conn.commit()
    conn.close()


def cleanup_proven_movers(days_inactive: int = 30) -> int:
    """
    Remove proven movers that haven't triggered in X days.
    
    Args:
        days_inactive: Remove entries older than this many days
        
    Returns:
        Number of entries removed
    """
    conn = sqlite3.connect(get_db_path())
    cursor = conn.cursor()
    
    cutoff = (datetime.now() - timedelta(days=days_inactive)).isoformat()
    
    cursor.execute("""
        DELETE FROM proven_movers 
        WHERE last_triggered < ?
    """, (cutoff,))
    
    deleted = cursor.rowcount
    conn.commit()
    conn.close()
    
    return deleted


def get_proven_movers_stats() -> list:
    """
    Get proven movers with their stats for debugging.
    
    Returns:
        List of dicts with symbol, first_triggered, last_triggered, trigger_count
    """
    db_path = get_db_path()
    if not os.path.exists(db_path):
        return []
    
    conn = sqlite3.connect(db_path)
    cursor = conn.cursor()
    
    cursor.execute("""
        SELECT symbol, first_triggered, last_triggered, trigger_count
        FROM proven_movers
        ORDER BY last_triggered DESC
    """)
    
    results = cursor.fetchall()
    conn.close()
    
    return [
        {
            "symbol": row[0],
            "first_triggered": row[1],
            "last_triggered": row[2],
            "trigger_count": row[3]
        }
        for row in results
    ]