"""
Multi-source news aggregator for stock news.
Combines Yahoo Finance RSS, Google News RSS, and TickerTick API for comprehensive coverage.
All sources are FREE - no API keys required.

Includes caching to avoid repeated fetches during scans.
"""

import requests
import feedparser
from datetime import datetime, timedelta, timezone
from urllib.parse import quote
import concurrent.futures
import logging
import threading

from .config import NEWS_LOOKBACK_HOURS

logger = logging.getLogger(__name__)

# ============================================
# NEWS CACHE
# ============================================
# Cache news results to avoid repeated fetches
# Format: { symbol: { "articles": [...], "fetched_at": datetime, "has_news": bool } }
_news_cache: dict = {}
_news_cache_lock = threading.Lock()
NEWS_CACHE_TTL_MINUTES = 10  # Cache news for 10 minutes


def _get_cached_news(symbol: str, lookback_hours: int) -> tuple:
    """
    Check if we have cached news for this symbol.
    Returns (has_cached, has_news, articles) tuple.
    """
    with _news_cache_lock:
        if symbol not in _news_cache:
            return False, False, []

        cached = _news_cache[symbol]
        cache_age = datetime.now(timezone.utc) - cached["fetched_at"]

        # Check if cache is still valid
        if cache_age > timedelta(minutes=NEWS_CACHE_TTL_MINUTES):
            del _news_cache[symbol]
            return False, False, []

        return True, cached["has_news"], cached["articles"]


def _cache_news(symbol: str, articles: list, has_news: bool):
    """Store news in cache."""
    with _news_cache_lock:
        _news_cache[symbol] = {
            "articles": articles,
            "has_news": has_news,
            "fetched_at": datetime.now(timezone.utc)
        }


def get_cached_has_news(symbol: str) -> tuple:
    """
    Quick check if symbol has fresh news (uses cache).
    Returns (is_cached, has_news) tuple.

    If cached, returns the cached value.
    If not cached, returns (False, False) - caller should fetch.
    """
    has_cached, has_news, _ = _get_cached_news(symbol, 24)
    return has_cached, has_news


def get_yahoo_news(symbol: str, max_articles: int = 5) -> list:
    """
    Fetch news from Yahoo Finance RSS feed.

    Args:
        symbol: Stock symbol
        max_articles: Maximum articles to return

    Returns:
        List of news dicts [{headline, source, time, url}, ...]
    """
    try:
        url = f"https://feeds.finance.yahoo.com/rss/2.0/headline?s={symbol}&region=US&lang=en-US"
        feed = feedparser.parse(url)

        articles = []
        for entry in feed.entries[:max_articles]:
            # Parse published time (RSS feeds use UTC)
            published = entry.get('published_parsed')
            if published:
                pub_time = datetime(*published[:6], tzinfo=timezone.utc)
            else:
                pub_time = datetime.now(timezone.utc)

            articles.append({
                'headline': entry.get('title', ''),
                'source': 'Yahoo Finance',
                'time': pub_time,
                'url': entry.get('link', ''),
                'summary': entry.get('summary', '')[:200] if entry.get('summary') else ''
            })

        return articles
    except Exception as e:
        logger.debug(f"Yahoo news error for {symbol}: {e}")
        return []


def get_google_news(symbol: str, company_name: str = None, max_articles: int = 5) -> list:
    """
    Fetch news from Google News RSS feed.

    Args:
        symbol: Stock symbol
        company_name: Company name for better search results
        max_articles: Maximum articles to return

    Returns:
        List of news dicts [{headline, source, time, url}, ...]
    """
    try:
        # Search for both symbol and company name for better results
        query = f"{symbol} stock"
        if company_name and company_name != symbol:
            # Add company name but keep it short
            short_name = company_name.split()[0] if company_name else symbol
            query = f"{symbol} {short_name} stock"

        encoded_query = quote(query)
        url = f"https://news.google.com/rss/search?q={encoded_query}&hl=en-US&gl=US&ceid=US:en"

        feed = feedparser.parse(url)

        articles = []
        for entry in feed.entries[:max_articles]:
            # Parse published time (RSS feeds use UTC)
            published = entry.get('published_parsed')
            if published:
                pub_time = datetime(*published[:6], tzinfo=timezone.utc)
            else:
                pub_time = datetime.now(timezone.utc)

            # Extract source from title (Google News format: "Headline - Source")
            title = entry.get('title', '')
            source = 'Google News'
            if ' - ' in title:
                parts = title.rsplit(' - ', 1)
                if len(parts) == 2:
                    title = parts[0]
                    source = parts[1]

            articles.append({
                'headline': title,
                'source': source,
                'time': pub_time,
                'url': entry.get('link', ''),
                'summary': ''
            })

        return articles
    except Exception as e:
        logger.debug(f"Google news error for {symbol}: {e}")
        return []


def get_tickertick_news(symbol: str, max_articles: int = 5) -> list:
    """
    Fetch news from TickerTick API (free, 10 req/min).

    Args:
        symbol: Stock symbol
        max_articles: Maximum articles to return

    Returns:
        List of news dicts [{headline, source, time, url}, ...]
    """
    try:
        # TickerTick API endpoint
        url = f"https://api.tickertick.com/feed?q=z:{symbol}&n={max_articles}"

        response = requests.get(url, timeout=10)

        if response.status_code == 200:
            data = response.json()
            stories = data.get('stories', [])

            articles = []
            for story in stories[:max_articles]:
                # Convert timestamp (milliseconds) to UTC datetime
                timestamp_ms = story.get('time', 0)
                pub_time = datetime.fromtimestamp(timestamp_ms / 1000, tz=timezone.utc) if timestamp_ms else datetime.now(timezone.utc)

                articles.append({
                    'headline': story.get('title', ''),
                    'source': story.get('site', 'TickerTick'),
                    'time': pub_time,
                    'url': story.get('url', ''),
                    'summary': story.get('description', '')[:200] if story.get('description') else ''
                })

            return articles

        return []
    except Exception as e:
        logger.debug(f"TickerTick news error for {symbol}: {e}")
        return []


def get_aggregated_news(
    symbol: str,
    company_name: str = None,
    max_articles: int = 10,
    lookback_hours: int = 48,
    use_cache: bool = True
) -> list:
    """
    Fetch and aggregate news from multiple FREE sources.

    Sources (in parallel):
    - Yahoo Finance RSS
    - Google News RSS
    - TickerTick API

    Args:
        symbol: Stock symbol
        company_name: Company name for better Google search
        max_articles: Maximum total articles to return
        lookback_hours: Filter out articles older than this
        use_cache: Whether to use cached results (default True)

    Returns:
        List of news dicts sorted by time (newest first)
    """
    # Check cache first
    if use_cache:
        has_cached, _, cached_articles = _get_cached_news(symbol, lookback_hours)
        if has_cached:
            return cached_articles[:max_articles]

    all_articles = []
    cutoff_time = datetime.now(timezone.utc) - timedelta(hours=lookback_hours)

    # Fetch from all sources in parallel for speed
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as executor:
        futures = {
            executor.submit(get_yahoo_news, symbol, 5): 'yahoo',
            executor.submit(get_google_news, symbol, company_name, 5): 'google',
            executor.submit(get_tickertick_news, symbol, 5): 'tickertick',
        }

        for future in concurrent.futures.as_completed(futures, timeout=15):
            try:
                articles = future.result()
                all_articles.extend(articles)
            except Exception as e:
                source = futures[future]
                logger.debug(f"Error fetching {source} news: {e}")

    # Filter by time
    recent_articles = [
        a for a in all_articles
        if a.get('time') and a['time'] >= cutoff_time
    ]

    # Filter to only articles that mention the symbol in headline
    # This prevents false positives from generic search results
    symbol_upper = symbol.upper()
    symbol_lower = symbol.lower()
    relevant_articles = [
        a for a in recent_articles
        if symbol_upper in a['headline'].upper() or symbol_lower in a['headline'].lower()
    ]

    # Deduplicate by headline similarity
    seen_headlines = set()
    unique_articles = []

    for article in relevant_articles:
        # Normalize headline for comparison
        headline_key = article['headline'].lower()[:50]  # First 50 chars

        if headline_key not in seen_headlines:
            seen_headlines.add(headline_key)
            unique_articles.append(article)

    # Sort by time (newest first)
    unique_articles.sort(key=lambda x: x['time'], reverse=True)

    result = unique_articles[:max_articles]

    # Cache the result
    if use_cache:
        _cache_news(symbol, result, len(result) > 0)

    return result


# Keep original function for backward compatibility
def get_recent_news(symbol: str, lookback_hours: int = None) -> list:
    """
    Fetch recent news for a symbol (backward compatible).
    Uses multi-source aggregation with caching.

    Args:
        symbol: Stock symbol
        lookback_hours: Hours to look back

    Returns:
        List of news dicts [{headline, source, time, url}, ...]
    """
    hours = lookback_hours or NEWS_LOOKBACK_HOURS

    # Use aggregated news but limit to 3 for backward compatibility
    articles = get_aggregated_news(
        symbol=symbol,
        max_articles=3,
        lookback_hours=hours
    )

    return articles


def check_has_fresh_news(symbol: str, lookback_hours: int = 24) -> bool:
    """
    Check if a symbol has fresh news within the lookback period.
    Uses cache to avoid repeated fetches. Fast for repeated calls.

    Args:
        symbol: Stock symbol
        lookback_hours: Hours to look back (default 24)

    Returns:
        True if there's fresh news, False otherwise
    """
    # Check cache first
    has_cached, has_news = get_cached_has_news(symbol)
    if has_cached:
        return has_news

    # Not cached - fetch and cache
    articles = get_aggregated_news(
        symbol=symbol,
        max_articles=3,
        lookback_hours=lookback_hours,
        use_cache=True
    )

    return len(articles) > 0
