import React, { useState, useEffect } from "react";

// ── palette: a dawn theme (distinct from the terminal sim) ──
const C = { up: "#5FD0A0", down: "#F2776B" };

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
function withTimeout(p, ms) {
  return Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), ms))]);
}
async function fetchJSON(url, ms = 9000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try { const r = await fetch(url, { signal: ctrl.signal }); return await r.json(); }
  finally { clearTimeout(t); }
}
const usd = (n) => n == null || isNaN(n) ? "—" : n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: Math.abs(n) >= 1000 ? 0 : 2 });
const pct = (n) => n == null || isNaN(n) ? "—" : (n >= 0 ? "+" : "") + (n * 100).toFixed(2) + "%";

// ── indicators ──
function sma(arr, p) {
  const out = Array(arr.length).fill(null);
  let sum = 0;
  for (let i = 0; i < arr.length; i++) { sum += arr[i]; if (i >= p) sum -= arr[i - p]; if (i >= p - 1) out[i] = sum / p; }
  return out;
}
function classifyMA(prices, fast, slow) {
  const n = prices.length, f = sma(prices, fast), s = sma(prices, slow);
  const ft = f[n - 1], st = s[n - 1], fy = f[n - 2], sy = s[n - 2];
  if (ft == null || st == null || fy == null || sy == null) return { signal: "na" };
  let signal;
  if (fy <= sy && ft > st) signal = "golden";
  else if (fy >= sy && ft < st) signal = "death";
  else if (ft > st) signal = "uptrend";
  else signal = "downtrend";
  const price = prices[n - 1], prev = prices[n - 2] || price;
  return { signal, ft, st, price, change: price / prev - 1, spark: prices.slice(-32) };
}

// ── data fetch (prices) ──
function synthPrices(seed, days) {
  let s = 0; for (const c of seed) s = (s * 31 + c.charCodeAt(0)) % 1e9;
  const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
  const out = []; let p = 80 + rnd() * 300; const now = Date.now();
  for (let i = days; i >= 0; i--) { p = p * (1 + 0.0004 + 0.02 * (rnd() - 0.5) * 2); out.push({ t: now - i * 86400000, price: Math.max(5, p) }); }
  return out;
}
async function fetchDailyPrices(ticker, provider, key, proxy) {
  const T = ticker.trim().toUpperCase();
  if (provider === "yahoo") {
    const base = (proxy || "").trim().replace(/\/+$/, "") || "/api/yahoo";
    try {
      const j = await fetchJSON(`${base}?symbol=${encodeURIComponent(T)}&range=10y&interval=1d`, 12000);
      const res = j && j.chart && j.chart.result && j.chart.result[0];
      if (res && res.timestamp && res.indicators && res.indicators.quote) {
        const closes = res.indicators.quote[0].close || [];
        const data = res.timestamp.map((ts, i) => ({ t: ts * 1000, price: closes[i] })).filter(d => d.price != null && isFinite(d.price));
        if (data.length) return { data };
      }
      return { demo: true, note: (j && j.chart && j.chart.error && (j.chart.error.description || j.chart.error.code)) || `Yahoo returned no data for ${T}`, data: synthPrices(T, 3650) };
    } catch (e) { return { demo: true, note: "proxy/server: " + String(e.message || e), data: synthPrices(T, 3650) }; }
  }
  if (!key) return { demo: true, note: "no price key", data: synthPrices(T, 3650) };
  try {
    if (provider === "twelvedata") {
      const u = `https://api.twelvedata.com/time_series?symbol=${T}&interval=1day&outputsize=5000&apikey=${key}`;
      const j = await fetchJSON(u);
      if (j.status === "ok" && j.values && j.values.length)
        return { data: j.values.map(v => ({ t: new Date(v.datetime).getTime(), price: +v.close })).filter(d => isFinite(d.price)).sort((a, b) => a.t - b.t) };
      return { demo: true, note: j.message || `no data for ${T}`, data: synthPrices(T, 3650) };
    } else {
      const u = `https://www.alphavantage.co/query?function=TIME_SERIES_DAILY&symbol=${T}&outputsize=full&apikey=${key}`;
      const j = await fetchJSON(u);
      const ts = j["Time Series (Daily)"];
      if (ts) return { data: Object.entries(ts).map(([d, o]) => ({ t: new Date(d).getTime(), price: +o["4. close"] })).filter(d => isFinite(d.price)).sort((a, b) => a.t - b.t) };
      return { demo: true, note: j.Note || j.Information || j["Error Message"] || `no data for ${T}`, data: synthPrices(T, 3650) };
    }
  } catch (e) { return { demo: true, note: String(e.message || e), data: synthPrices(T, 3650) }; }
}

// ── coins (keyless via CoinGecko) ──
const CG = { BTC: "bitcoin", ETH: "ethereum", SOL: "solana", BNB: "binancecoin", XRP: "ripple", ADA: "cardano", DOGE: "dogecoin", AVAX: "avalanche-2", DOT: "polkadot", MATIC: "matic-network", LINK: "chainlink", LTC: "litecoin", TRX: "tron", SHIB: "shiba-inu" };
async function fetchCoinHistory(sym) {
  const S = sym.trim().toUpperCase(), id = CG[S] || S.toLowerCase();
  try {
    const j = await fetchJSON(`https://api.coingecko.com/api/v3/coins/${id}/market_chart?vs_currency=usd&days=max`, 12000);
    if (j && Array.isArray(j.prices) && j.prices.length)
      return { data: j.prices.map(p => ({ t: p[0], price: p[1] })).filter(d => isFinite(d.price)) };
    return { demo: true, note: (j && j.status && j.status.error_message) || `no data for ${S}`, data: synthPrices(S, 2600) };
  } catch (e) { return { demo: true, note: String(e.message || e), data: synthPrices(S, 2600) }; }
}

// ── how far is today's price above its 1/5/10-year low ──
function lowStats(data) {
  if (!data || data.length < 10) return [];
  const now = data[data.length - 1].t, price = data[data.length - 1].price;
  const firstT = data[0].t;
  return [{ label: "1Y", y: 1 }, { label: "5Y", y: 5 }, { label: "10Y", y: 10 }].map(w => {
    const cut = now - w.y * 365 * 86400000;
    if (firstT > cut + 60 * 86400000) return { label: w.label, na: true }; // history doesn't reach this far
    const slice = data.filter(d => d.t >= cut);
    if (slice.length < 10) return { label: w.label, na: true };
    let min = Infinity, max = -Infinity;
    for (const d of slice) { if (d.price < min) min = d.price; if (d.price > max) max = d.price; }
    const pctAbove = min > 0 ? price / min - 1 : null;
    return { label: w.label, na: false, min, max, pctAbove, atLow: pctAbove != null && pctAbove <= 0.02, nearLow: pctAbove != null && pctAbove <= 0.08 };
  });
}
function lowHeadline(lows) {
  // most significant low proximity = longest window where price is at/near it
  const hit = lows.filter(l => !l.na && l.nearLow);
  if (!hit.length) return null;
  const longest = hit[hit.length - 1];
  return { key: longest.atLow ? "atlow" : "nearlow", label: `${longest.atLow ? "At" : "Near"} ${longest.label} low` };
}

// ── data fetch (news) ──
function parseAvTime(s) {
  if (!s || s.length < 8) return Date.now();
  return Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(9, 11) || 0, +s.slice(11, 13) || 0) || Date.now();
}
function demoNews(tickers) {
  const now = Date.now(), h = 3600000, T = tickers[0] || "the market";
  return [
    { title: `Futures point higher as markets digest overnight data`, source: "Demo Wire", url: "#", time: now - 1 * h, label: "Somewhat-Bullish" },
    { title: `${T} rallies premarket on upbeat analyst note`, source: "Demo Markets", url: "#", time: now - 2 * h, label: "Bullish" },
    { title: `Central bank commentary keeps rate-cut hopes alive`, source: "Demo Desk", url: "#", time: now - 3 * h, label: "Neutral" },
    { title: `Tech leads early gains; chipmakers in focus`, source: "Demo Today", url: "#", time: now - 4 * h, label: "Somewhat-Bullish" },
    { title: `Energy slips as crude pulls back from highs`, source: "Demo Post", url: "#", time: now - 5 * h, label: "Somewhat-Bearish" },
    { title: `${tickers[1] || "Banks"} in spotlight ahead of earnings`, source: "Demo Journal", url: "#", time: now - 6 * h, label: "Neutral" },
  ];
}
async function fetchTopNews(tickers, avKey) {
  if (!avKey) return { demo: true, articles: demoNews(tickers), note: "Add an Alpha Vantage key to see real headlines." };
  const map = (j) => (j.feed || []).map(f => ({ title: f.title, source: f.source, url: f.url, time: parseAvTime(f.time_published), label: f.overall_sentiment_label }));
  try {
    const calls = [
      `https://www.alphavantage.co/query?function=NEWS_SENTIMENT&topics=financial_markets,economy_macro&sort=LATEST&limit=30&apikey=${avKey}`,
      `https://www.alphavantage.co/query?function=NEWS_SENTIMENT&tickers=${tickers.slice(0, 6).join(",")}&sort=LATEST&limit=30&apikey=${avKey}`,
    ];
    let all = [], note = null;
    for (const u of calls) {
      const j = await fetchJSON(u);
      if (Array.isArray(j.feed)) all = all.concat(map(j));
      else if (!note) note = j.Information || j.Note || j["Error Message"];
      await sleep(1300);
    }
    const seen = new Set(), dedup = [];
    all.sort((a, b) => b.time - a.time).forEach(a => { if (!seen.has(a.url)) { seen.add(a.url); dedup.push(a); } });
    if (dedup.length) return { articles: dedup.slice(0, 10) };
    return { demo: true, articles: demoNews(tickers), note: note || "No headlines returned." };
  } catch (e) { return { demo: true, articles: demoNews(tickers), note: String(e.message || e) }; }
}

// ── fundamentals (Alpha Vantage OVERVIEW) ──
const num = (x) => { const v = parseFloat(x); return isFinite(v) ? v : null; };
function demoOverview(T) {
  let s = 0; for (const c of (T + "fund")) s = (s * 31 + c.charCodeAt(0)) % 1e9;
  const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
  return {
    Symbol: T,
    TrailingPE: (8 + rnd() * 42).toFixed(2),
    PEGRatio: (0.5 + rnd() * 2.6).toFixed(2),
    ProfitMargin: (rnd() * 0.32 - 0.04).toFixed(3),
    ReturnOnEquityTTM: (rnd() * 0.42 - 0.06).toFixed(3),
    QuarterlyRevenueGrowthYOY: (rnd() * 0.32 - 0.08).toFixed(3),
    QuarterlyEarningsGrowthYOY: (rnd() * 0.55 - 0.18).toFixed(3),
  };
}
async function fetchOverview(ticker, avKey) {
  const T = ticker.trim().toUpperCase();
  if (!avKey) return { demo: true, data: demoOverview(T) };
  try {
    const j = await fetchJSON(`https://www.alphavantage.co/query?function=OVERVIEW&symbol=${T}&apikey=${avKey}`);
    if (j && j.Symbol) return { data: j };
    return { demo: true, data: demoOverview(T), note: j.Note || j.Information };
  } catch (e) { return { demo: true, data: demoOverview(T), note: String(e.message || e) }; }
}
// transparent, adjustable rubric — each metric is "good" by a default threshold
function scoreFundamentals(ov) {
  if (!ov) return { grade: "na", metrics: [] };
  const pe = num(ov.TrailingPE) ?? num(ov.PERatio), peg = num(ov.PEGRatio);
  const margin = num(ov.ProfitMargin), roe = num(ov.ReturnOnEquityTTM);
  const revG = num(ov.QuarterlyRevenueGrowthYOY), epsG = num(ov.QuarterlyEarningsGrowthYOY);
  const metrics = [
    { label: "P/E", fmt: pe == null ? "—" : pe.toFixed(1), good: pe == null ? null : (pe > 0 && pe < 30) },
    { label: "PEG", fmt: peg == null ? "—" : peg.toFixed(2), good: peg == null ? null : (peg > 0 && peg < 2) },
    { label: "Margin", fmt: margin == null ? "—" : (margin * 100).toFixed(0) + "%", good: margin == null ? null : margin > 0.10 },
    { label: "ROE", fmt: roe == null ? "—" : (roe * 100).toFixed(0) + "%", good: roe == null ? null : roe > 0.15 },
    { label: "Rev growth", fmt: revG == null ? "—" : (revG * 100).toFixed(0) + "%", good: revG == null ? null : revG > 0.05 },
    { label: "EPS growth", fmt: epsG == null ? "—" : (epsG * 100).toFixed(0) + "%", good: epsG == null ? null : epsG > 0 },
  ];
  const appl = metrics.filter(m => m.good != null), passed = appl.filter(m => m.good).length;
  const ratio = appl.length ? passed / appl.length : 0;
  const grade = appl.length === 0 ? "na" : ratio >= 0.66 ? "strong" : ratio >= 0.4 ? "fair" : "weak";
  return { grade, passed, applicable: appl.length, metrics };
}
// cross trend with value to surface the cases a pure MA rule gets wrong
function combine(signal, grade) {
  const up = signal === "golden" || signal === "uptrend";
  const down = signal === "downtrend" || signal === "death";
  if (grade === "strong") { if (down) return { key: "sale", label: "★ Quality on sale" }; if (up) return { key: "agree", label: "Trend + quality agree" }; }
  if (grade === "weak") { if (up) return { key: "hype", label: "Momentum only — careful" }; if (down) return { key: "avoid2", label: "Weak & falling" }; }
  return null;
}

// ── message copy per signal ──
function messageFor(s, fast, slow) {
  const T = s.ticker, p = usd(s.price);
  if (s.signal === "golden") return { tone: "buy", tag: "BUY", text: `${T} just flashed a golden cross — the ${fast}-day average crossed above the ${slow}-day this morning, with price at ${p}. The MA strategy says enter.` };
  if (s.signal === "uptrend") return { tone: "hold", tag: "HOLD", text: `${T} is still in an uptrend (${fast}-day above ${slow}-day), trading at ${p}. Already a buy — keep holding.` };
  if (s.signal === "death") return { tone: "sell", tag: "SELL", text: `${T} flashed a death cross — the ${fast}-day dropped below the ${slow}-day. At ${p}, the strategy says step aside.` };
  if (s.signal === "downtrend") return { tone: "flat", tag: "WAIT", text: `${T} is below trend (${fast}-day under ${slow}-day) at ${p}. No buy signal today.` };
  return { tone: "flat", tag: "—", text: `${T}: not enough price history to read the moving averages yet.` };
}

const Spark = ({ data, up }) => {
  if (!data || data.length < 2) return null;
  const min = Math.min(...data), max = Math.max(...data), rng = max - min || 1;
  const w = 88, h = 28;
  const pts = data.map((v, i) => `${(i / (data.length - 1)) * w},${h - ((v - min) / rng) * h}`).join(" ");
  return (
    <svg width={w} height={h} className="spark" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none">
      <polyline points={pts} fill="none" stroke={up ? C.up : C.down} strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
};

const timeAgo = (t) => {
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 3600) return Math.round(s / 60) + "m ago";
  if (s < 86400) return Math.round(s / 3600) + "h ago";
  return Math.round(s / 86400) + "d ago";
};

const SIGTONE = { golden: "buy", uptrend: "hold", death: "sell", downtrend: "flat", na: "flat" };
const SIGTAG = { golden: "BUY", uptrend: "HOLD", death: "SELL", downtrend: "WAIT", na: "—" };
const SIGLINE = (s, fa, sl) => {
  if (s.signal === "golden") return `Golden cross today — ${fa}d crossed above ${sl}d.`;
  if (s.signal === "uptrend") return `Uptrend — ${fa}d sits above ${sl}d.`;
  if (s.signal === "death") return `Death cross — ${fa}d dropped below ${sl}d.`;
  if (s.signal === "downtrend") return `Downtrend — ${fa}d below ${sl}d.`;
  return "Not enough price history.";
};

function AssetCard({ s, fa, sl }) {
  const up = s.signal === "golden" || s.signal === "uptrend";
  const tone = SIGTONE[s.signal] || "flat";
  const cb = s.fund && s.fund.grade !== "na" ? combine(s.signal, s.fund.grade) : null;
  const lh = s.lows ? lowHeadline(s.lows) : null;
  const tags = [];
  if (cb) tags.push(cb);
  if (lh) tags.push(lh);
  return (
    <div className={"asset " + tone}>
      <div className="asset-head">
        <span className={"kindtag " + s.kind}>{s.kind}</span>
        <b className="tk">{s.ticker}</b>
        {s.price != null && <span className="px">{usd(s.price)} <b className={s.change >= 0 ? "up" : "down"}>{pct(s.change)}</b></span>}
        <span className={"chip " + tone}>{SIGTAG[s.signal] || "—"}</span>
        {s.signal !== "na" && <Spark data={s.spark} up={up} />}
      </div>

      {tags.length > 0 && (
        <div className="tags">
          {tags.map((t, i) => <span className={"flag " + t.key} key={i}>{t.label}</span>)}
        </div>
      )}

      <div className="lenses">
        <div className="lens">
          <div className="lh">Trend · MA {fa}/{sl}</div>
          <div className="lbody">{SIGLINE(s, fa, sl)}</div>
        </div>
        <div className="lens">
          <div className="lh">Fundamentals</div>
          {s.kind === "coin"
            ? <div className="lbody muted">Valuation ratios don't apply to crypto — judged on trend &amp; lows instead.</div>
            : !s.fund || s.fund.grade === "na"
              ? <div className="lbody muted">No fundamentals available{s.fundDemo ? " (demo)" : ""}.</div>
              : (
                <div className="lbody">
                  <span className={"fgrade " + s.fund.grade}>{s.fund.grade === "strong" ? "Strong" : s.fund.grade === "fair" ? "Fair" : "Weak"}</span>
                  <span className="fmetrics">
                    {s.fund.metrics.filter(m => m.good != null).map((m, j) => (
                      <span className={"fm " + (m.good ? "ok" : "no")} key={j}>{m.label} {m.fmt}</span>
                    ))}
                  </span>
                </div>
              )}
        </div>
        <div className="lens">
          <div className="lh">vs Lows</div>
          {!s.lows || s.lows.every(l => l.na)
            ? <div className="lbody muted">Not enough history.</div>
            : (
              <div className="lbody lows">
                {s.lows.map((l, j) => (
                  <div className={"lowrow " + (l.na ? "na" : l.atLow ? "at" : l.nearLow ? "near" : "")} key={j}>
                    <span className="lwin">{l.label}</span>
                    <span className="lval">{l.na ? "no data" : `${(l.pctAbove * 100).toFixed(0)}% above low`}</span>
                  </div>
                ))}
              </div>
            )}
        </div>
      </div>
    </div>
  );
}

const sentClass = (l) => { const x = (l || "").toLowerCase(); return x.includes("bull") ? "up" : x.includes("bear") ? "down" : "neutral"; };

function diagnose(notes) {
  const j = notes.join(" | ").toLowerCase();
  if (!j) return null;
  if (/proxy|worker|yahoo/.test(j))
    return "Yahoo needs a proxy. Deploy the included Cloudflare Worker (free) and paste its URL in setup — and double-check the URL has no typo or trailing slash.";
  if (/failed to fetch|networkerror|load failed|timeout|aborted|err_|refused|cors/.test(j))
    return "The data request couldn't leave this preview — the sandbox here is blocking calls to the provider. Your key is most likely fine; download and run the file in your own browser (or a sandbox like CodeSandbox/StackBlitz) and it will connect.";
  if (/invalid|apikey|api key|api call|unauthor|forbidden/.test(j))
    return "The provider rejected the request. Make sure the key matches the selected provider — a Twelve Data key needs provider \"Twelve Data,\" an Alpha Vantage key needs \"Alpha Vantage\" — and that there are no extra spaces.";
  if (/25 requests|rate|frequency|premium|standard api|thank you for using/.test(j))
    return "This looks like an Alpha Vantage free-tier limit (25 calls/day, 5/min) or a premium-only endpoint. Wait a minute, shorten the watchlist, turn off fundamentals, or use Twelve Data for prices.";
  return null;
}

const STORE = {
  async get(k){ try{ const v=localStorage.getItem(k); return v==null?null:{value:v}; }catch(e){ return null; } },
  async set(k,v){ try{ localStorage.setItem(k,v); }catch(e){} return {value:v}; },
};

export default function App() {
  const [watch, setWatch] = useState("AAPL, MSFT, NVDA, GOOGL, AMZN");
  const [coins, setCoins] = useState("BTC, ETH");
  const [fast, setFast] = useState(20);
  const [slow, setSlow] = useState(50);
  const [provider, setProvider] = useState("yahoo");
  const [priceKey, setPriceKey] = useState("");
  const [yahooProxy, setYahooProxy] = useState("");
  const [newsKey, setNewsKey] = useState("");
  const [useFund, setUseFund] = useState(true);
  const [showSettings, setShowSettings] = useState(true);

  const [assets, setAssets] = useState([]);
  const [articles, setArticles] = useState([]);
  const [newsNote, setNewsNote] = useState(null);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState("");
  const [lastRun, setLastRun] = useState(null);
  const [loaded, setLoaded] = useState(true);

  // load saved settings once (never blocks the UI)
  useEffect(() => {
    if (!STORE) return;
    (async () => {
      try {
        const r = await withTimeout(STORE.get("mb_settings"), 2500);
        if (r && r.value) {
          const s = JSON.parse(r.value);
          if (s.watch) setWatch(s.watch);
          if (s.coins) setCoins(s.coins);
          if (s.fast) setFast(s.fast);
          if (s.slow) setSlow(s.slow);
          if (s.provider) setProvider(s.provider);
          if (s.priceKey) setPriceKey(s.priceKey);
          if (s.yahooProxy) setYahooProxy(s.yahooProxy);
          if (s.newsKey) setNewsKey(s.newsKey);
          if (typeof s.useFund === "boolean") setUseFund(s.useFund);
          if (s.priceKey) setShowSettings(false);
        }
      } catch (e) { /* first run, missing key, or slow storage — ignore */ }
    })();
  }, []);

  async function persist(next) {
    if (!STORE) return;
    try { await withTimeout(STORE.set("mb_settings", JSON.stringify(next)), 2500); } catch (e) { /* ignore */ }
  }

  async function refresh() {
    setLoading(true);
    try {
      const sList = watch.split(/[\s,]+/).map(x => x.trim().toUpperCase()).filter(Boolean).slice(0, 6);
      const cList = coins.split(/[\s,]+/).map(x => x.trim().toUpperCase()).filter(Boolean).slice(0, 6);
      const fa = Math.min(fast, slow - 1), sl = Math.max(slow, fast + 1);
      const avKey = newsKey || (provider === "alphavantage" ? priceKey : "");
      const delay = (provider === "alphavantage" || (useFund && avKey)) ? 1500 : 300;
      const out = [];

      for (const t of sList) {
        setProgress(`Checking ${t}…`);
        const r = await fetchDailyPrices(t, provider, priceKey, yahooProxy);
        let rec;
        if (r.data && r.data.length > sl + 2) rec = { kind: "stock", ticker: t, ...classifyMA(r.data.map(d => d.price), fa, sl), lows: lowStats(r.data), demo: r.demo, note: r.note };
        else rec = { kind: "stock", ticker: t, signal: "na", demo: r.demo, note: r.note };
        if (useFund) { const ov = await fetchOverview(t, avKey); rec.fund = scoreFundamentals(ov.data); rec.fundDemo = ov.demo; }
        out.push(rec);
        await sleep(delay);
      }
      for (const c of cList) {
        setProgress(`Checking ${c}…`);
        const r = await fetchCoinHistory(c);
        let rec;
        if (r.data && r.data.length > sl + 2) rec = { kind: "coin", ticker: c, ...classifyMA(r.data.map(d => d.price), fa, sl), lows: lowStats(r.data), demo: r.demo, note: r.note };
        else rec = { kind: "coin", ticker: c, signal: "na", demo: r.demo, note: r.note };
        out.push(rec);
        await sleep(350);
      }
      setAssets(out);

      setProgress("Fetching the morning's news…");
      const news = await fetchTopNews([...sList, ...cList], avKey);
      setArticles(news.articles); setNewsNote(news.demo ? (news.note || "Demo headlines.") : null);
      setLastRun(Date.now()); setShowSettings(false);
      persist({ watch, coins, fast: fa, slow: sl, provider, priceKey, yahooProxy, newsKey, useFund });
    } catch (e) {
      setProgress("");
      setNewsNote("Something interrupted the refresh — showing whatever loaded. Try again, or check your key/network.");
    } finally {
      setLoading(false); setProgress("");
    }
  }

  const hour = new Date().getHours();
  const greeting = hour < 5 ? "Still up?" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const today = new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });

  const fa = Math.min(fast, slow - 1), sl = Math.max(slow, fast + 1);
  const ranked = [...assets].sort((a, b) => {
    const order = { golden: 0, uptrend: 1, death: 2, downtrend: 3, na: 4 };
    return (order[a.signal] ?? 5) - (order[b.signal] ?? 5);
  });
  const freshBuys = assets.filter(s => s.signal === "golden").length;
  const saleCount = assets.filter(s => s.fund && s.fund.grade === "strong" && (s.signal === "downtrend" || s.signal === "death")).length;
  const lowCount = assets.filter(s => s.lows && lowHeadline(s.lows)).length;
  const anyDemo = assets.some(s => s.demo || s.fundDemo) || newsNote;
  const rawNotes = [...new Set([...assets.filter(s => s.demo && s.note).map(s => s.note), newsNote].filter(Boolean))];
  const diagnoseMsg = diagnose(rawNotes);

  return (
    <div className="wrap">
      <style>{CSS}</style>

      <div className="sky" />
      <header className="hero">
        <div className="date">{today}</div>
        <h1 className="greet">{greeting}.</h1>
        <p className="sub">
          {lastRun
            ? <>
                {freshBuys > 0
                  ? <>You have <b>{freshBuys} fresh buy {freshBuys === 1 ? "signal" : "signals"}</b> from the {fa}/{sl} moving-average strategy this morning. </>
                  : <>No new crossovers this morning. </>}
                {(saleCount > 0 || lowCount > 0) && <>Worth a look: {saleCount > 0 && <b>{saleCount} quality-on-sale</b>}{saleCount > 0 && lowCount > 0 && ", "}{lowCount > 0 && <b>{lowCount} near a multi-year low</b>}.</>}
              </>
            : <>Your morning brief — for each name: trend, fundamentals, and how close it sits to its 1/5/10-year low, plus the headlines that matter.</>}
        </p>
      </header>

      <div className="bar">
        <button className="primary" onClick={refresh} disabled={loading || !loaded}>
          {loading ? (progress || "Working…") : lastRun ? "Refresh brief" : "Get this morning's brief"}
        </button>
        <button className="ghost" onClick={() => setShowSettings(v => !v)}>{showSettings ? "Hide setup" : "Watchlist & keys"}</button>
        {lastRun && <span className="stamp">updated {timeAgo(lastRun)}</span>}
      </div>

      {showSettings && (
        <section className="card setup">
          <label className="lab">Stocks</label>
          <input className="inp" value={watch} onChange={(e) => setWatch(e.target.value.toUpperCase())} placeholder="AAPL, MSFT, NVDA" />
          <label className="lab">Coins (keyless — via CoinGecko)</label>
          <input className="inp" value={coins} onChange={(e) => setCoins(e.target.value.toUpperCase())} placeholder="BTC, ETH, SOL" />
          <div className="two">
            <div><label className="lab">Fast MA (days)</label><input className="inp" type="number" value={fast} onChange={(e) => setFast(+e.target.value || 1)} /></div>
            <div><label className="lab">Slow MA (days)</label><input className="inp" type="number" value={slow} onChange={(e) => setSlow(+e.target.value || 1)} /></div>
          </div>
          <label className="lab">Price data</label>
          <select className="inp" value={provider} onChange={(e) => setProvider(e.target.value)}>
            <option value="twelvedata">Twelve Data — fast, best for several tickers</option>
            <option value="alphavantage">Alpha Vantage — one key also powers news</option>
            <option value="yahoo">Yahoo Finance — free, no key (needs a proxy)</option>
          </select>
          {provider === "yahoo" ? (
            <>
              <label className="lab">Yahoo source (leave blank if deployed with the server)</label>
              <input className="inp" value={yahooProxy} onChange={(e) => setYahooProxy(e.target.value)} placeholder="blank = use built-in /api/yahoo" />
            </>
          ) : (
            <input className="inp" type="password" value={priceKey} onChange={(e) => setPriceKey(e.target.value)}
              placeholder={provider === "twelvedata" ? "Twelve Data key — twelvedata.com/register" : "Alpha Vantage key — alphavantage.co"} />
          )}
          {provider !== "alphavantage" && (
            <>
              <label className="lab">News &amp; fundamentals (Alpha Vantage key — optional)</label>
              <input className="inp" type="password" value={newsKey} onChange={(e) => setNewsKey(e.target.value)} placeholder="for headlines &amp; fundamentals — alphavantage.co" />
            </>
          )}
          <label className="check"><input type="checkbox" checked={useFund} onChange={(e) => setUseFund(e.target.checked)} /> Show fundamentals (P/E, margins, growth) and flag "quality on sale" — needs an Alpha Vantage key</label>
          <p className="hint">Keys stay in this browser only. Without one you'll see clearly-labeled demo data so you can try the layout. Fundamentals use extra Alpha Vantage calls, so keep the watchlist modest on the free tier.</p>
        </section>
      )}

      {lastRun && saleCount > 0 && (
        <div className="salenote">
          ★ {saleCount} “quality on sale” {saleCount === 1 ? "name" : "names"}: strong fundamentals trading below the moving-average trend — the case a trend rule alone would tell you to skip.
        </div>
      )}

      {anyDemo && lastRun && (
        <div className="demo">
          <b>Showing demo data.</b> {diagnoseMsg || "Check your key, the selected provider, or your daily rate limit."}
          {rawNotes.length > 0 && <div className="demo-detail">Provider response: {rawNotes.join(" · ")}</div>}
        </div>
      )}

      {/* ── WATCHLIST: trend / fundamentals / lows ── */}
      {lastRun && (
        <section className="block">
          <h2 className="h2"><span className="kicker">Watchlist</span> Trend · Fundamentals · Lows</h2>
          {ranked.length === 0 && <p className="empty">No readable signals — check your stocks/coins and keys.</p>}
          <div className="thread">
            {ranked.map((s, i) => <AssetCard s={s} fa={fa} sl={sl} key={i} />)}
          </div>
        </section>
      )}

      {/* ── NEWS ── */}
      {lastRun && (
        <section className="block">
          <h2 className="h2"><span className="kicker">Markets</span> This morning's headlines</h2>
          <div className="news">
            {articles.map((a, i) => {
              const hasLink = a.url && a.url !== "#";
              const inner = (
                <>
                  <div className="story-top">
                    <span>{a.source}</span>
                    <span>{timeAgo(a.time)}</span>
                  </div>
                  <div className="story-title">{a.title}{hasLink && <span className="ext"> ↗</span>}</div>
                  <div className="story-bot">
                    {a.label && <span className={"slabel " + sentClass(a.label)}>{a.label.replace(/-/g, " ")}</span>}
                    {hasLink ? <span className="readat">Read full story</span> : <span className="readat demoamt">demo headline — no link</span>}
                  </div>
                </>
              );
              return hasLink ? (
                <a className="story link" href={a.url} target="_blank" rel="noopener noreferrer" key={i}>{inner}</a>
              ) : (
                <div className="story" key={i}>{inner}</div>
              );
            })}
            {articles.length === 0 && <p className="empty">No headlines yet — tap refresh.</p>}
          </div>
        </section>
      )}

      <footer className="foot">
        <p><b>How to get these as real messages each morning:</b> a webpage can't text or email you on a schedule by itself. To do that, this same logic runs on a small server on a daily timer (a cron job) that sends the buy list via email, Telegram, or SMS. I can help you set that up — for now, open this each morning and tap refresh.</p>
        <p>Signals are end-of-day from the latest available close, not live intraday quotes. Moving-average crossovers lag turns and whipsaw in choppy markets — they're a rule, not a forecast. Nothing here is a recommendation or financial advice.</p>
      </footer>
    </div>
  );
}

const CSS = `
@import url('https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,600&family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@500;600&display=swap');
*{box-sizing:border-box}
:root{
  --night:#10142E; --dusk:#241A3A; --warm:#4A2F3E;
  --card:rgba(31,28,58,.62); --line:rgba(255,255,255,.09);
  --ink:#F3EEF6; --muted:#9E97B5; --rose:#F2856B; --gold:#F2B872;
  --up:#5FD0A0; --down:#F2776B;
}
.wrap{position:relative;font-family:'Inter',system-ui,sans-serif;color:var(--ink);min-height:100%;
  padding:0 18px 40px;overflow:hidden;background:var(--night)}
.sky{position:fixed;inset:0;z-index:0;
  background:
   radial-gradient(120% 70% at 80% -8%, rgba(242,184,114,.30) 0%, rgba(242,133,107,.10) 30%, rgba(16,20,46,0) 60%),
   linear-gradient(180deg, var(--night) 0%, var(--dusk) 60%, var(--warm) 100%);}
.wrap > *{position:relative;z-index:1}
.mono,.px,.spark{font-family:'JetBrains Mono',monospace;font-variant-numeric:tabular-nums}
b{font-weight:600}
.up{color:var(--up)} .down{color:var(--down)}

.hero{max-width:760px;margin:0 auto;padding:46px 4px 14px}
.date{font-size:13px;letter-spacing:.18em;text-transform:uppercase;color:var(--gold);font-weight:600}
.greet{font-family:'Fraunces',serif;font-weight:600;font-size:46px;line-height:1.02;margin:10px 0 12px;
  background:linear-gradient(92deg,#fff,var(--gold));-webkit-background-clip:text;background-clip:text;color:transparent}
.sub{font-size:16px;color:var(--ink);opacity:.92;max-width:560px;line-height:1.5;margin:0}
.sub b{color:var(--gold)}

.bar{max-width:760px;margin:18px auto 0;display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.primary{background:linear-gradient(95deg,var(--gold),var(--rose));color:#2a160e;border:0;border-radius:11px;
  padding:13px 22px;font:inherit;font-weight:600;font-size:15px;cursor:pointer;transition:.15s}
.primary:hover{filter:brightness(1.06)}
.primary:disabled{opacity:.65;cursor:wait}
.ghost{background:transparent;color:var(--ink);border:1px solid var(--line);border-radius:11px;padding:13px 16px;
  font:inherit;font-size:14px;cursor:pointer}
.ghost:hover{border-color:var(--gold)}
.stamp{font-size:12px;color:var(--muted);margin-left:auto}

.card{max-width:760px;margin:14px auto 0;background:var(--card);border:1px solid var(--line);
  border-radius:16px;backdrop-filter:blur(10px)}
.setup{padding:18px;display:flex;flex-direction:column;gap:10px}
.lab{font-size:11px;text-transform:uppercase;letter-spacing:.12em;color:var(--muted);margin-top:4px}
.inp{width:100%;background:rgba(0,0,0,.28);border:1px solid var(--line);border-radius:10px;color:var(--ink);
  padding:12px 13px;font:inherit;font-size:15px;outline:none}
.inp:focus{border-color:var(--gold)}
select.inp{cursor:pointer}
.two{display:flex;gap:10px}.two>div{flex:1}
.hint{font-size:12px;color:var(--muted);margin:4px 0 0;line-height:1.5}

.demo{max-width:760px;margin:14px auto 0;background:rgba(242,184,114,.1);border:1px solid rgba(242,184,114,.32);
  color:var(--gold);border-radius:12px;padding:11px 14px;font-size:12.5px;line-height:1.5}
.demo b{color:var(--ink)}
.demo-detail{margin-top:7px;padding-top:7px;border-top:1px solid rgba(242,184,114,.2);
  font-family:'JetBrains Mono',monospace;font-size:11px;color:var(--muted);word-break:break-word}

.block{max-width:760px;margin:30px auto 0}
.h2{font-family:'Fraunces',serif;font-weight:600;font-size:24px;margin:0 0 16px;display:flex;align-items:baseline;gap:12px}
.kicker{font-family:'Inter',sans-serif;font-size:11px;font-weight:600;letter-spacing:.16em;text-transform:uppercase;
  color:var(--rose);background:rgba(242,133,107,.12);border:1px solid rgba(242,133,107,.3);padding:4px 9px;border-radius:20px}
.empty{color:var(--muted);font-size:14px}

.thread{display:flex;flex-direction:column;gap:11px}
.msg{background:var(--card);border:1px solid var(--line);border-left:3px solid var(--muted);border-radius:14px;
  padding:14px 16px;backdrop-filter:blur(8px)}
.msg.buy{border-left-color:var(--up);background:linear-gradient(90deg,rgba(95,208,160,.10),var(--card) 40%)}
.msg.hold{border-left-color:var(--gold)}
.msg.sell{border-left-color:var(--down);background:linear-gradient(90deg,rgba(242,119,107,.10),var(--card) 40%)}
.msg.flat{border-left-color:var(--line);opacity:.82}
.msg-top{display:flex;align-items:center;gap:11px;flex-wrap:wrap;margin-bottom:7px}
.tk{font-family:'JetBrains Mono',monospace;font-weight:600;font-size:16px;letter-spacing:.03em}
.chip{font-family:'JetBrains Mono',monospace;font-size:11px;font-weight:600;letter-spacing:.08em;padding:3px 9px;border-radius:7px;border:1px solid}
.chip.buy{color:#06140e;background:var(--up);border-color:var(--up)}
.chip.hold{color:var(--gold);background:rgba(242,184,114,.12);border-color:rgba(242,184,114,.4)}
.chip.sell{color:#1b0b09;background:var(--down);border-color:var(--down)}
.chip.flat{color:var(--muted);background:transparent;border-color:var(--line)}
.px{font-family:'JetBrains Mono',monospace;font-size:13px;color:var(--muted)}
.spark{margin-left:auto;opacity:.9}
.msg-body{margin:0;font-size:14px;line-height:1.55;color:var(--ink);opacity:.95}
.fund{display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin-top:11px;padding-top:11px;border-top:1px solid var(--line)}
.fgrade{font-size:11px;font-weight:600;letter-spacing:.03em;padding:3px 9px;border-radius:7px;border:1px solid;white-space:nowrap}
.fgrade.strong{color:var(--up);border-color:rgba(95,208,160,.5);background:rgba(95,208,160,.1)}
.fgrade.fair{color:var(--gold);border-color:rgba(242,184,114,.4);background:rgba(242,184,114,.1)}
.fgrade.weak{color:var(--down);border-color:rgba(242,119,107,.45);background:rgba(242,119,107,.1)}
.fgrade.na{color:var(--muted);border-color:var(--line)}
.fverdict{font-size:11px;font-weight:700;letter-spacing:.02em;padding:3px 10px;border-radius:7px;white-space:nowrap}
.fverdict.sale{color:#06140e;background:var(--up)}
.fverdict.agree{color:var(--up);background:rgba(95,208,160,.14);border:1px solid rgba(95,208,160,.4)}
.fverdict.hype{color:var(--gold);background:rgba(242,184,114,.14);border:1px solid rgba(242,184,114,.4)}
.fverdict.avoid2{color:var(--down);background:rgba(242,119,107,.14);border:1px solid rgba(242,119,107,.4)}
.fmetrics{display:flex;flex-wrap:wrap;gap:6px;margin-left:auto}
.fm{font-family:'JetBrains Mono',monospace;font-size:10.5px;padding:2px 7px;border-radius:6px;background:rgba(255,255,255,.05);color:var(--muted)}
.fm.ok{color:var(--up)} .fm.no{color:var(--down)}

.asset{background:var(--card);border:1px solid var(--line);border-left:3px solid var(--muted);border-radius:14px;
  padding:14px 16px;backdrop-filter:blur(8px)}
.asset.buy{border-left-color:var(--up)}
.asset.hold{border-left-color:var(--gold)}
.asset.sell{border-left-color:var(--down)}
.asset.flat{border-left-color:var(--line)}
.asset-head{display:flex;align-items:center;gap:11px;flex-wrap:wrap}
.kindtag{font-size:9.5px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;padding:3px 7px;border-radius:5px;
  border:1px solid var(--line);color:var(--muted)}
.kindtag.coin{color:var(--gold);border-color:rgba(242,184,114,.4)}
.tags{display:flex;flex-wrap:wrap;gap:7px;margin-top:11px}
.flag{font-size:11px;font-weight:700;letter-spacing:.02em;padding:3px 10px;border-radius:7px;white-space:nowrap}
.flag.sale{color:#06140e;background:var(--up)}
.flag.agree{color:var(--up);background:rgba(95,208,160,.14);border:1px solid rgba(95,208,160,.4)}
.flag.hype{color:var(--gold);background:rgba(242,184,114,.14);border:1px solid rgba(242,184,114,.4)}
.flag.avoid2{color:var(--down);background:rgba(242,119,107,.14);border:1px solid rgba(242,119,107,.4)}
.flag.atlow{color:#06140e;background:var(--gold)}
.flag.nearlow{color:var(--gold);background:rgba(242,184,114,.14);border:1px solid rgba(242,184,114,.45)}
.lenses{display:grid;grid-template-columns:1fr 1.2fr 1fr;gap:1px;margin-top:13px;background:var(--line);
  border:1px solid var(--line);border-radius:11px;overflow:hidden}
.lens{background:rgba(16,20,46,.5);padding:12px 13px}
.lh{font-size:10px;text-transform:uppercase;letter-spacing:.12em;color:var(--muted);margin-bottom:8px;font-weight:600}
.lbody{font-size:12.5px;line-height:1.5;color:var(--ink);display:flex;flex-direction:column;gap:7px}
.lbody.muted{color:var(--muted)}
.lows{gap:5px}
.lowrow{display:flex;justify-content:space-between;gap:10px;font-size:12px;padding:3px 7px;border-radius:6px}
.lowrow .lwin{color:var(--muted);font-family:'JetBrains Mono',monospace}
.lowrow .lval{font-family:'JetBrains Mono',monospace}
.lowrow.na .lval{color:var(--muted)}
.lowrow.near{background:rgba(242,184,114,.12)} .lowrow.near .lval{color:var(--gold)}
.lowrow.at{background:rgba(242,184,114,.22)} .lowrow.at .lval{color:var(--gold);font-weight:600}
.salenote{max-width:760px;margin:16px auto 0;background:rgba(95,208,160,.1);border:1px solid rgba(95,208,160,.35);
  color:var(--up);border-radius:12px;padding:12px 15px;font-size:13.5px;line-height:1.5;font-weight:500}
.check{display:flex;gap:9px;align-items:flex-start;font-size:13px;color:var(--ink);line-height:1.45;cursor:pointer;margin-top:6px}
.check input{margin-top:2px;accent-color:var(--gold);width:16px;height:16px;flex-shrink:0}

.news{display:flex;flex-direction:column}
.story{display:block;padding:15px 4px;border-bottom:1px solid var(--line);text-decoration:none;color:inherit}
.story.link{cursor:pointer;transition:.12s}
.story.link:hover{background:rgba(255,255,255,.03);border-radius:10px;padding-left:10px;padding-right:10px}
.story.link:hover .story-title{color:var(--gold)}
.story.link:hover .readat{color:var(--gold)}
.story-top{display:flex;justify-content:space-between;font-size:11.5px;color:var(--muted);margin-bottom:6px;
  font-family:'JetBrains Mono',monospace;letter-spacing:.02em}
.story-title{font-family:'Fraunces',serif;font-size:18px;line-height:1.3;margin-bottom:8px;transition:.15s}
.ext{font-size:13px;color:var(--gold);font-family:'Inter',sans-serif}
.story-bot{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.readat{font-size:11.5px;color:var(--muted);font-weight:500}
.readat.demoamt{font-style:italic;opacity:.8}
.slabel{font-size:11px;font-weight:600;padding:2px 8px;border-radius:6px;text-transform:capitalize}
.slabel.up{color:var(--up);background:rgba(95,208,160,.1)}
.slabel.down{color:var(--down);background:rgba(242,119,107,.1)}
.slabel.neutral{color:var(--muted);background:rgba(255,255,255,.05)}

.foot{max-width:760px;margin:36px auto 0;border-top:1px solid var(--line);padding-top:18px;
  color:var(--muted);font-size:12px;line-height:1.6}
.foot p{margin:0 0 10px}.foot b{color:var(--ink)}

@media (max-width:560px){
  .greet{font-size:36px}
  .wrap{padding:0 14px 36px}
  .spark{display:none}
  .stamp{margin-left:0;width:100%}
  .lenses{grid-template-columns:1fr}
}
`;
