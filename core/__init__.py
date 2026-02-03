"""
Core scanner modules.

This package contains all the shared logic used by:
- build_float_database.py
- momentum_scanner.py
- rapid_mover_scanner.py
- backend/main.py
"""

from .config import (
    TRADIER_API_KEY,
    TRADIER_BASE_URL,
    FINNHUB_API_KEY,
    MIN_PRICE,
    MAX_PRICE,
    MAX_FLOAT,
    MIN_GAP_PERCENT,
    MIN_RELATIVE_VOLUME,
    MIN_2MIN_CHANGE,
    DATABASE_PATH,
    REFRESH_INTERVAL,
    MAX_DISPLAY_STOCKS,
    # Highlight criteria for expanded scanner
    HIGHLIGHT_MAX_FLOAT,
    HIGHLIGHT_MIN_RVOL,
    HIGHLIGHT_MAX_PRICE,
    HIGHLIGHT_MIN_PRICE,
)

from .tradier import (
    tradier_request,
    get_quotes,
    get_batch_quotes,
    get_historical_data,
    create_streaming_session,
)

from .database import (
    init_database,
    save_stock,
    update_stock_prices,
    get_all_symbols,
    get_scan_universe,
    get_all_stocks_universe,
    get_scan_universe_basic,
    get_database_count,
    get_volume_freshness,
    print_database_summary,
    get_database_connection,
    # Proven movers (repeat runners)
    init_proven_movers_table,
    get_proven_movers,
    add_proven_mover,
    cleanup_proven_movers,
    get_proven_movers_stats,
)

from .scanner import (
    get_market_mode,
    is_extended_hours,
    get_et_time,
    check_momentum_criteria,
    check_rapid_mover_criteria,
    PriceHistoryTracker,
    AlertTracker,
)

from .news import (
    get_recent_news,
    validate_finnhub_key,
)

from .colors import (
    Colors,
    format_time_on_list,
    format_float,
)

__all__ = [
    # Config
    'TRADIER_API_KEY', 'TRADIER_BASE_URL', 'FINNHUB_API_KEY',
    'MIN_PRICE', 'MAX_PRICE', 'MAX_FLOAT',
    'MIN_GAP_PERCENT', 'MIN_RELATIVE_VOLUME', 'MIN_2MIN_CHANGE',
    'DATABASE_PATH', 'REFRESH_INTERVAL', 'MAX_DISPLAY_STOCKS',
    'HIGHLIGHT_MAX_FLOAT', 'HIGHLIGHT_MIN_RVOL',
    'HIGHLIGHT_MAX_PRICE', 'HIGHLIGHT_MIN_PRICE',

    # Tradier
    'tradier_request', 'get_quotes', 'get_batch_quotes',
    'get_historical_data', 'create_streaming_session',

    # Database
    'init_database', 'save_stock', 'update_stock_prices',
    'get_all_symbols', 'get_scan_universe', 'get_all_stocks_universe',
    'get_scan_universe_basic',
    'get_database_count', 'get_volume_freshness', 'print_database_summary',
    'get_database_connection',
    'init_proven_movers_table', 'get_proven_movers', 'add_proven_mover',
    'cleanup_proven_movers', 'get_proven_movers_stats',
    
    # Scanner
    'get_market_mode', 'is_extended_hours', 'get_et_time',
    'check_momentum_criteria', 'check_rapid_mover_criteria',
    'PriceHistoryTracker', 'AlertTracker',
    
    # News
    'get_recent_news', 'validate_finnhub_key',
    
    # Colors
    'Colors', 'format_time_on_list', 'format_float',
]