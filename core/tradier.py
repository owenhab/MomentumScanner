"""
Tradier API helpers.
Handles all communication with Tradier for quotes, history, and streaming.
"""

import requests
from datetime import datetime, timedelta

from .config import TRADIER_API_KEY, TRADIER_BASE_URL


def tradier_request(endpoint: str, params: dict = None, api_key: str = None):
    """
    Make a request to Tradier API.
    
    Args:
        endpoint: API endpoint (e.g., "/markets/quotes")
        params: Query parameters
        api_key: Optional API key override (for BYOK backend)
    
    Returns:
        JSON response dict or None on error
    """
    key = api_key or TRADIER_API_KEY
    
    headers = {
        "Authorization": f"Bearer {key}",
        "Accept": "application/json"
    }
    
    url = f"{TRADIER_BASE_URL}{endpoint}"
    response = requests.get(url, headers=headers, params=params, timeout=30)
    
    if response.status_code == 200:
        return response.json()
    elif response.status_code == 401:
        raise Exception("Invalid Tradier API key")
    else:
        raise Exception(f"Tradier API error: {response.status_code} - {response.text}")


def get_quotes(symbols: list, api_key: str = None) -> dict:
    """
    Get current quotes for a list of symbols.

    Includes extended hours fix for both premarket AND after-hours:

    - Premarket: 'last' shows yesterday's close IF no trades have happened
    - After-hours: 'last' shows today's 4 PM close IF no trades have happened

    SMART LOGIC:
    - Premarket: If last != prevclose → trade happened, use last; else use bid
    - After-hours: If last != close → trade happened, use last; else use bid

    This ensures we capture real trade prices when they happen, but don't
    use stale data when no extended hours trades have occurred.

    Args:
        symbols: List of stock symbols
        api_key: Optional API key override (for BYOK backend)

    Returns:
        Dict of {symbol: {price, prevclose, volume, bid, ask, change_pct}}
    """
    if not symbols:
        return {}

    # Import here to avoid circular imports at module level
    from .scanner import is_extended_hours, get_market_mode

    symbol_str = ",".join(symbols)
    data = tradier_request("/markets/quotes", {"symbols": symbol_str}, api_key)

    if not data:
        return {}

    quotes = {}
    quote_data = data.get("quotes", {}).get("quote", [])

    # Handle single quote (comes as dict) vs multiple (comes as list)
    if isinstance(quote_data, dict):
        quote_data = [quote_data]

    # Check once if we're in extended hours (premarket or after-hours)
    extended = is_extended_hours()
    market_mode = get_market_mode()

    for quote in quote_data:
        if quote.get("symbol"):
            last_price = quote.get("last")
            prevclose = quote.get("prevclose")
            close_price = quote.get("close")  # Today's 4PM close (for after-hours)
            bid = quote.get("bid")
            ask = quote.get("ask")

            # Start with last price as default
            price = last_price

            # EXTENDED HOURS FIX:
            #
            # Problem:
            # - Premarket: 'last' = yesterday's close (stale) IF no trades happened
            # - After-hours: 'last' = today's 4 PM close (stale) IF no trades happened
            # - BUT: 'last' DOES update when actual trades happen!
            # - AND: 'bid' can be stale even when trades ARE happening
            #
            # Solution:
            # - Premarket: Compare last to prevclose (yesterday's close)
            # - After-hours: Compare last to close (today's 4PM close)
            #
            # If last differs from the reference, a trade has happened - use last.
            # Otherwise, use bid as the current price estimate.

            if extended:
                # Determine reference price based on session
                if market_mode == 'afterhours':
                    # After-hours: reference is today's 4PM close
                    reference = close_price
                else:
                    # Premarket: reference is yesterday's close
                    reference = prevclose

                # Check if a trade has actually happened during extended hours
                trade_happened = (last_price and reference and last_price != reference)

                if trade_happened:
                    # Last price has been updated with a real trade - use it!
                    price = last_price
                elif bid and bid > 0:
                    # No trades yet - use bid as estimate
                    # Verify bid is reasonable (spread check)
                    if ask and ask > 0:
                        spread_pct = abs(ask - bid) / bid * 100 if bid > 0 else 100
                        if spread_pct < 20:
                            price = bid
                    else:
                        price = bid
            elif last_price == prevclose:
                # Market hours but last equals prevclose - edge case, use bid
                if bid and bid > 0:
                    if ask and ask > 0:
                        spread_pct = abs(ask - bid) / bid * 100 if bid > 0 else 100
                        if spread_pct < 20:
                            price = bid
                    else:
                        price = bid
            
            quotes[quote["symbol"]] = {
                "price": price,
                "last": last_price,  # Raw last price
                "close": quote.get("close"),  # Today's regular session close (for afterhours gap calc)
                "prevclose": prevclose,
                "volume": quote.get("volume", 0),
                "change_pct": quote.get("change_percentage", 0),
                "bid": bid,
                "ask": ask,
            }
    
    return quotes


def get_batch_quotes(symbols: list, api_key: str = None) -> dict:
    """
    Get quotes for multiple symbols in one API call (for database refresh).
    
    Note: This returns raw quote data without the extended hours fix,
    since it's typically used for daily price updates during market hours.
    
    Args:
        symbols: List of stock symbols
        api_key: Optional API key override
    
    Returns:
        Dict of {symbol: {prevclose, last, bid, ask, volume}}
    """
    if not symbols:
        return {}
    
    symbols_str = ",".join(symbols)
    data = tradier_request("/markets/quotes", {"symbols": symbols_str}, api_key)
    
    if not data:
        return {}
    
    quotes = data.get("quotes", {})
    quote_list = quotes.get("quote", [])
    
    # Handle single quote (comes as dict) vs multiple (comes as list)
    if isinstance(quote_list, dict):
        quote_list = [quote_list]
    
    result = {}
    for q in quote_list:
        symbol = q.get("symbol")
        if symbol:
            result[symbol] = {
                "prevclose": q.get("prevclose"),
                "last": q.get("last"),
                "bid": q.get("bid"),
                "ask": q.get("ask"),
                "volume": q.get("volume", 0),
            }
    
    return result


def get_historical_data(symbol: str, days: int = 30, api_key: str = None) -> list:
    """
    Get historical daily data for a symbol.
    
    Args:
        symbol: Stock symbol
        days: Number of days of history
        api_key: Optional API key override
    
    Returns:
        List of daily bars [{date, open, high, low, close, volume}, ...]
    """
    end_date = datetime.now()
    start_date = end_date - timedelta(days=days)
    
    params = {
        "symbol": symbol,
        "interval": "daily",
        "start": start_date.strftime("%Y-%m-%d"),
        "end": end_date.strftime("%Y-%m-%d")
    }
    
    data = tradier_request("/markets/history", params, api_key)
    
    if not data:
        return []
    
    history = data.get("history", {})
    if not history:
        return []
    
    day_data = history.get("day", [])
    
    if isinstance(day_data, dict):
        day_data = [day_data]
    
    return day_data


def create_streaming_session(api_key: str = None) -> str:
    """
    Create a streaming session for real-time market data.
    
    Args:
        api_key: Optional API key override
    
    Returns:
        Session ID string
    """
    key = api_key or TRADIER_API_KEY
    
    headers = {
        "Authorization": f"Bearer {key}",
        "Accept": "application/json"
    }
    
    response = requests.post(
        f"{TRADIER_BASE_URL}/markets/events/session",
        headers=headers
    )
    
    if response.status_code == 200:
        data = response.json()
        return data.get("stream", {}).get("sessionid")
    else:
        raise Exception(f"Failed to create streaming session: {response.text}")