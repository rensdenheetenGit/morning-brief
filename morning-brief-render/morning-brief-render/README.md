# Morning Brief

A daily dashboard. For each stock and coin on your watchlist it shows the
moving-average trend signal, a fundamentals grade, and how close the price is to
its 1/5/10-year low — plus the morning's market headlines.

This version runs as a small Node web service: it serves the app AND proxies
Yahoo Finance server-side, so the browser never calls Yahoo directly (no CORS
problem, no API key sitting in the page). Built to deploy on Render from GitHub.

## Deploy on Render (from GitHub)

1. Push this folder to a GitHub repo.
2. On https://render.com → New → **Web Service** → connect the repo.
3. Settings:
   - Runtime: **Node**
   - Build Command: `npm install && npm run build`
   - Start Command: `npm start`
   - Instance type: Free is fine.
4. Create the service. Render builds it and gives you a public URL.
5. Open the URL. Price data defaults to **Yahoo Finance** and works immediately —
   nothing to configure. (For news + fundamentals, open "Watchlist & keys" and
   add a free Alpha Vantage key.)

Note: Render's free tier sleeps after inactivity, so the first morning visit may
take ~30 seconds to wake up.

## Run it locally

Needs Node 18+.

```bash
npm install
npm run build        # build the front-end once
npm start            # serve app + Yahoo proxy on http://localhost:3000
```

For live-reload development, run the server and Vite together in two terminals:

```bash
npm start            # terminal 1: API on :3000
npm run dev          # terminal 2: Vite on :5173, proxies /api to :3000
```

## How data flows

- Prices (stocks): Yahoo Finance via the built-in `/api/yahoo` proxy. Free, no key.
- Prices (coins): CoinGecko, directly from the browser. Free, no key.
- News + fundamentals: Alpha Vantage, optional, key entered in the app.

## Honest notes

- Yahoo's endpoint is unofficial — free and reliable enough, but it can change or
  rate-limit without notice. Data is ~15 min delayed (fine for an end-of-day brief)
  and split/dividend adjusted.
- Signals are end-of-day. A near-multi-year-low flag is a fact, not a buy signal.
- A website only runs while open, so it can't message you at 7am on its own — that
  needs a scheduled job (cron) added to this same server.
- This is not financial advice.
