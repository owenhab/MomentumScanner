"use node";

/**
 * News aggregation from multiple free sources.
 * Ported from core/news.py
 *
 * Sources: Yahoo Finance RSS, Google News RSS, TickerTick API
 */

import { action, internalAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { v } from "convex/values";
import { NEWS_CACHE_TTL_MINUTES } from "./lib/config";
import { isWithinActiveHours } from "./lib/market";

// ============================================
// RSS PARSING HELPER
// ============================================

function parseRSSDate(dateStr: string): Date {
  try {
    return new Date(dateStr);
  } catch {
    return new Date();
  }
}

// Simple RSS parser for Node.js (no external dependencies)
async function fetchRSS(url: string): Promise<
  Array<{
    title: string;
    link: string;
    pubDate: string;
    description: string;
  }>
> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!response.ok) return [];

    const text = await response.text();
    const items: Array<{
      title: string;
      link: string;
      pubDate: string;
      description: string;
    }> = [];

    // Simple regex-based RSS parsing
    const itemRegex = /<item>([\s\S]*?)<\/item>/g;
    let match;

    while ((match = itemRegex.exec(text)) !== null) {
      const itemContent = match[1];
      const getTag = (tag: string) => {
        const tagMatch = new RegExp(`<${tag}[^>]*>(?:<!\\[CDATA\\[)?(.*?)(?:\\]\\]>)?<\\/${tag}>`, "s").exec(
          itemContent
        );
        return tagMatch ? tagMatch[1].trim() : "";
      };

      items.push({
        title: getTag("title"),
        link: getTag("link"),
        pubDate: getTag("pubDate"),
        description: getTag("description").slice(0, 200),
      });
    }

    return items;
  } catch {
    return [];
  }
}

// ============================================
// NEWS SOURCE FETCHERS
// ============================================

async function getYahooNews(symbol: string, maxArticles: number = 5) {
  const url = `https://feeds.finance.yahoo.com/rss/2.0/headline?s=${symbol}&region=US&lang=en-US`;
  const items = await fetchRSS(url);

  return items.slice(0, maxArticles).map((item) => ({
    headline: item.title,
    source: "Yahoo Finance",
    time: parseRSSDate(item.pubDate).toISOString(),
    url: item.link,
    summary: item.description,
  }));
}

async function getGoogleNews(
  symbol: string,
  companyName: string | null,
  maxArticles: number = 5
) {
  let query = `${symbol} stock`;
  if (companyName && companyName !== symbol) {
    const shortName = companyName.split(" ")[0];
    query = `${symbol} ${shortName} stock`;
  }

  const encodedQuery = encodeURIComponent(query);
  const url = `https://news.google.com/rss/search?q=${encodedQuery}&hl=en-US&gl=US&ceid=US:en`;
  const items = await fetchRSS(url);

  return items.slice(0, maxArticles).map((item) => {
    let title = item.title;
    let source = "Google News";

    // Extract source from "Headline - Source" format
    if (title.includes(" - ")) {
      const parts = title.split(" - ");
      source = parts.pop() ?? "Google News";
      title = parts.join(" - ");
    }

    return {
      headline: title,
      source,
      time: parseRSSDate(item.pubDate).toISOString(),
      url: item.link,
      summary: "",
    };
  });
}

async function getTickerTickNews(symbol: string, maxArticles: number = 5) {
  try {
    const url = `https://api.tickertick.com/feed?q=z:${symbol}&n=${maxArticles}`;
    const response = await fetch(url, { signal: AbortSignal.timeout(10000) });

    if (!response.ok) return [];

    const data = await response.json();
    const stories = data?.stories ?? [];

    return stories.slice(0, maxArticles).map((story: any) => ({
      headline: story.title ?? "",
      source: story.site ?? "TickerTick",
      time: story.time
        ? new Date(story.time).toISOString()
        : new Date().toISOString(),
      url: story.url ?? "",
      summary: (story.description ?? "").slice(0, 200),
    }));
  } catch {
    return [];
  }
}

// ============================================
// AGGREGATED NEWS
// ============================================

interface NewsArticle {
  headline: string;
  source: string;
  time: string;
  url: string;
  summary: string;
}

async function fetchAggregatedNews(
  symbol: string,
  companyName: string | null,
  maxArticles: number,
  lookbackHours: number
): Promise<NewsArticle[]> {
  // Fetch from all sources in parallel
  const [yahoo, google, tickertick] = await Promise.all([
    getYahooNews(symbol, 5),
    getGoogleNews(symbol, companyName, 5),
    getTickerTickNews(symbol, 5),
  ]);

  const allArticles = [...yahoo, ...google, ...tickertick];

  // Filter by time
  const cutoff = new Date(
    Date.now() - lookbackHours * 60 * 60 * 1000
  ).toISOString();
  const recent = allArticles.filter((a) => a.time >= cutoff);

  // Filter by symbol mention in headline
  const symbolUpper = symbol.toUpperCase();
  const relevant = recent.filter((a) =>
    a.headline.toUpperCase().includes(symbolUpper)
  );

  // Deduplicate by headline similarity
  const seen = new Set<string>();
  const unique: NewsArticle[] = [];

  for (const article of relevant) {
    const key = article.headline.toLowerCase().slice(0, 50);
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(article);
    }
  }

  // Sort by time (newest first)
  unique.sort((a, b) => b.time.localeCompare(a.time));

  return unique.slice(0, maxArticles);
}

// ============================================
// PUBLIC ACTION
// ============================================

/**
 * Get news for a symbol. Replaces GET /news/{symbol}
 */
export const getForSymbol = action({
  args: {
    symbol: v.string(),
    maxArticles: v.optional(v.number()),
    lookbackHours: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const symbol = args.symbol.toUpperCase();
    const maxArticles = args.maxArticles ?? 10;
    const lookbackHours = args.lookbackHours ?? 48;

    // Check cache
    const cached = await ctx.runQuery(internal.newsQueries.getCached, { symbol });
    if (cached) {
      return {
        symbol,
        articles: cached.articles.slice(0, maxArticles),
        source_count: new Set(cached.articles.map((a: any) => a.source)).size,
        note: `Cached result`,
      };
    }

    // Get company name from database
    const stockInfo = await ctx.runQuery(internal.newsQueries.getStockName, {
      symbol,
    });

    // Fetch fresh news
    const articles = await fetchAggregatedNews(
      symbol,
      stockInfo?.name ?? null,
      maxArticles,
      lookbackHours
    );

    // Cache result
    await ctx.runMutation(internal.newsQueries.cacheNews, {
      symbol,
      articles,
      hasNews: articles.length > 0,
    });

    const sources = new Set(articles.map((a) => a.source));

    return {
      symbol,
      articles,
      source_count: sources.size,
      note:
        sources.size > 0
          ? `Aggregated from ${sources.size} sources: ${Array.from(sources).sort().join(", ")}`
          : "No recent news found",
    };
  },
});

// ============================================
// BACKGROUND NEWS PREFETCH
// ============================================

/**
 * Prefetch news for all symbols currently in scan results.
 * Runs on a cron to keep the newsCache populated so the
 * "has_fresh_news" flag is accurate and the 📰 button appears.
 */
export const prefetchNews = internalAction({
  args: {},
  handler: async (ctx) => {
    // Skip news prefetch outside active hours (6 AM - 4 PM CST)
    if (!isWithinActiveHours()) return;

    // Get all symbols currently in momentum + rapid results
    const activeSymbols = await ctx.runQuery(
      internal.scanningQueries.getActiveSymbols
    );

    if (activeSymbols.length === 0) return;

    // For each symbol, check if cache is still fresh; if not, fetch
    let fetched = 0;
    for (const { symbol, name } of activeSymbols) {
      const cached = await ctx.runQuery(internal.newsQueries.getCached, {
        symbol,
      });

      // Skip if cache is still valid
      if (cached) continue;

      // Fetch fresh news
      const articles = await fetchAggregatedNews(symbol, name, 10, 48);

      // Cache result
      await ctx.runMutation(internal.newsQueries.cacheNews, {
        symbol,
        articles,
        hasNews: articles.length > 0,
      });

      fetched++;
    }

    if (fetched > 0) {
      console.log(
        `News prefetch: refreshed ${fetched}/${activeSymbols.length} symbols`
      );
    }
  },
});

// Queries (getCached, getStockName) and mutations (cacheNews) moved to newsQueries.ts (V8 runtime)
