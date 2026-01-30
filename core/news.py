"""
News fetching from Finnhub API.
Used by momentum scanner for catalyst detection.
"""

import requests
from datetime import datetime, timedelta

from .config import FINNHUB_API_KEY, FINNHUB_BASE_URL, NEWS_LOOKBACK_HOURS


def get_recent_news(symbol: str, api_key: str = None, lookback_hours: int = None) -> list:
    """
    Fetch recent news for a symbol from Finnhub.
    
    Args:
        symbol: Stock symbol
        api_key: Optional API key override (for BYOK backend)
        lookback_hours: Hours to look back (defaults to config)
    
    Returns:
        List of news dicts [{headline, source, time, url}, ...]
    """
    key = api_key or FINNHUB_API_KEY
    hours = lookback_hours or NEWS_LOOKBACK_HOURS
    
    if not key or key == "YOUR_FINNHUB_API_KEY":
        return []
    
    try:
        end_time = datetime.now()
        start_time = end_time - timedelta(hours=hours)
        
        params = {
            "symbol": symbol,
            "from": start_time.strftime("%Y-%m-%d"),
            "to": end_time.strftime("%Y-%m-%d"),
            "token": key
        }
        
        response = requests.get(
            f"{FINNHUB_BASE_URL}/company-news",
            params=params,
            timeout=10
        )
        
        if response.status_code == 200:
            articles = response.json()
            
            if articles:
                cutoff_timestamp = start_time.timestamp()
                recent_articles = [
                    a for a in articles 
                    if a.get("datetime", 0) >= cutoff_timestamp
                ]
                
                return [{
                    'headline': article.get('headline', ''),
                    'source': article.get('source', ''),
                    'time': datetime.fromtimestamp(article.get('datetime', 0)),
                    'url': article.get('url', '')
                } for article in recent_articles[:3]]
        
        return []
        
    except Exception:
        return []


def validate_finnhub_key(api_key: str) -> tuple:
    """
    Validate a Finnhub API key.
    
    Args:
        api_key: Finnhub API key to validate
    
    Returns:
        Tuple of (is_valid: bool, message: str)
    """
    try:
        response = requests.get(
            f"{FINNHUB_BASE_URL}/quote",
            params={"symbol": "AAPL", "token": api_key},
            timeout=10
        )
        
        if response.status_code == 200 and response.json().get("c"):
            return True, "Finnhub API key is valid"
        elif response.status_code == 401:
            return False, "Invalid Finnhub API key"
        else:
            return False, "Could not validate Finnhub key"
    except Exception as e:
        return False, str(e)
