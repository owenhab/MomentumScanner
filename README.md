# MomentumScanner

A real-time scanner for U.S. stocks making sharp price and volume moves, with a React Native app that shows the results live and sends push alerts.

## What it does

- **Momentum scan (every 15 seconds):** finds stocks up at least 20% from the previous close on at least 5x their average volume. Stocks that have run before qualify at 3x.
- **Rapid mover scan (every 5 seconds):** finds stocks moving about 7% within two minutes, or 5% if trading was quiet just before the move. It alerts again when a stock pulls back and runs a second time.
- **Trade halts:** combines NYSE and NASDAQ halt feeds and estimates when trading will resume.
- **Stock details:** live quote, news, short interest and a risk/reward calculator.

By default it covers stocks priced from $0.50 to $50. Scans run from 7:00 AM to 5:00 PM ET. Most thresholds are in [`convex/lib/config.ts`](convex/lib/config.ts).

## How it works

```mermaid
flowchart LR
  T[Tradier WebSocket] --> S[Streaming bridge<br>Node.js]
  S -->|batched quotes| C[Convex backend<br>scans, cron jobs, database]
  R[Tradier REST] --> C
  F[FINRA, NYSE, NASDAQ, news feeds] --> C
  C -->|live queries| A[React Native app]
  C -->|push alerts| A
```

| Folder | What's in it |
| --- | --- |
| `streaming/` | Node.js service that streams trades and forwards clean quotes to the backend |
| `convex/` | Scanners, scheduled jobs, data integrations, database schema and push notifications |
| `frontend/` | Expo / React Native app |

Two design choices worth knowing about:

- **Bad ticks are filtered before they reach the scanner.** Late or mispriced trades cause false alerts, so the bridge rejects trades from the wrong day or session, trades far outside the bid-ask spread and implausible price jumps. It also ignores the first three seconds after connecting. See [`staleFilter.ts`](streaming/src/staleFilter.ts).
- **Streaming has a fallback.** The bridge reconnects with exponential backoff, and the scans use Tradier's REST API for any stock without a fresh streamed quote.

## Built with

TypeScript, Node.js, WebSockets, Convex, React Native and Expo.

## Running it

You need Node.js, a [Convex](https://www.convex.dev) account and a [Tradier](https://tradier.com) API key. FINRA API credentials are used for short interest data.

1. **Backend:** from the repository root, run `npm install` and `npx convex dev`, and leave it running. In another terminal, set these with `npx convex env set NAME value`:
   - `TRADIER_API_KEY`
   - `STREAMING_AUTH_TOKEN` (any long random string)
   - `FINRA_CLIENT_ID` and `FINRA_CLIENT_SECRET`
2. **Stock list:** run `npx convex run database:buildUniverse` once to load the stocks. Scheduled jobs keep it up to date.
3. **Streaming bridge:** in `streaming/`, create a `.env` file with `TRADIER_API_KEY`, `CONVEX_URL` and the same `STREAMING_AUTH_TOKEN`. Then run `npm install` and `npm start`.
4. **App:** in `frontend/`, set `EXPO_PUBLIC_CONVEX_URL` to your Convex URL. Then run `npm install` and `npx expo start`.

## Status

This is a personal project and still in development. It's a scanning tool, not trading advice, and it doesn't place trades.
