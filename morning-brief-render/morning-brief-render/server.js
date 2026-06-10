// Morning Brief — Node server for Render.
// Serves the built front-end AND proxies Yahoo Finance server-side, so the
// browser never hits Yahoo directly (no CORS issue, no API key in the page).
import express from "express";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 3000;

// Yahoo Finance price history proxy:  /api/yahoo?symbol=AAPL&range=10y&interval=1d
app.get("/api/yahoo", async (req, res) => {
  const { symbol, range = "10y", interval = "1d" } = req.query;
  if (!symbol) return res.status(400).json({ error: "missing ?symbol=" });
  const url =
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}` +
    `?range=${encodeURIComponent(range)}&interval=${encodeURIComponent(interval)}`;
  try {
    const r = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (MorningBrief/1.0)" } });
    const body = await r.text();
    res.status(r.status).type("application/json").send(body);
  } catch (e) {
    res.status(502).json({ error: String(e) });
  }
});

// Serve the built front-end
app.use(express.static(path.join(__dirname, "dist")));
app.get("*", (_req, res) => res.sendFile(path.join(__dirname, "dist", "index.html")));

app.listen(PORT, () => console.log(`Morning Brief running on :${PORT}`));
