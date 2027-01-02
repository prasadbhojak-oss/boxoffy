// Boxoffy MCP server (Streamable HTTP, stateless, JSON responses). Endpoint: https://www.boxoffy.com/mcp
// Data: data/mcp-films.json (make_mcp_data.py) + public/ramayana-live-data.json (live tracker).
// Every call is logged as one JSON line ("MCP_CALL") in the Vercel logs for usage tracking. No personal data is logged.
import fs from "fs";
import path from "path";
import crypto from "crypto";

const VERSION = "1.0.0";
const SITE = "https://www.boxoffy.com";
const UTM = "utm_source=mcp&utm_medium=ai";
let FILMS = null;
function films() {
  if (!FILMS) FILMS = JSON.parse(fs.readFileSync(path.join(process.cwd(), "data", "mcp-films.json"), "utf8"));
  return FILMS;
}
const countLabel = () => (Math.floor(films().length / 1000) * 1000).toLocaleString("en-US");
const withCount = (t) => t.replace("__COUNT__", countLabel());
const norm = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");
const cr = (v) => (v == null ? null : "₹" + (v >= 100 ? Math.round(v).toLocaleString("en-IN") : (+v).toFixed(2).replace(/\.?0+$/, "")) + " Cr");
const link = (u) => (u ? u + (u.includes("?") ? "&" : "?") + UTM : null);
const LANGS = ["Hindi", "Tamil", "Telugu", "Malayalam", "Kannada", "Bengali", "Marathi", "Punjabi", "Gujarati", "Odia", "Assamese", "Bhojpuri", "Hollywood", "English", "Tulu", "Konkani", "Urdu"];
const langOf = (s) => (s ? LANGS.find((l) => l.toLowerCase() === String(s).toLowerCase()) || s : null);
const FOOT = "Source: Boxoffy (boxoffy.com). India nett = money collected in Indian cinemas after tax, in rupees crore (1 crore = 10 million). Box office is shown only where it comes from an approved trade source.";

function card(f, full) {
  const o = { title: f.t, year: f.y, language: f.l };
  if (f.n) o.india_nett = cr(f.n);
  if (f.ig) o.india_gross = cr(f.ig);
  if (f.w) o.worldwide_gross = cr(f.w);
  if (f.o && full) o.overseas_gross = cr(f.o);
  if (f.sh) o.distributor_share = cr(f.sh);
  if (f.v) o.verdict = f.v;
  if (f.n) o.data_status = f.st;
  else o.box_office = "not available yet (no approved source). You can ask Boxoffy to research it with request_research.";
  if (full) {
    if (f.r) o.release_date = f.r;
    if (f.d) o.director = f.d;
    if (f.c && f.c.length) o.cast = f.c.join(", ");
    if (f.g) o.genres = f.g;
    if (f.rt) o.runtime_min = f.rt;
  }
  if (f.u) o.boxoffy_page = link(f.u);
  return o;
}
function score(f, q) {
  const t = norm(f.t);
  if (t === q) return 100;
  if (t.startsWith(q)) return 80;
  if (t.includes(q)) return 60;
  if (norm(f.d).includes(q)) return 30;
  if (f.c && f.c.some((c) => norm(c).includes(q))) return 25;
  return 0;
}
function find(q, opts = {}) {
  const nq = norm(q), lang = langOf(opts.language), year = opts.year ? String(opts.year) : null;
  return films()
    .map((f) => [f, score(f, nq)])
    .filter(([f, s]) => s > 0 && (!lang || f.l === lang) && (!year || f.y === year))
    .sort((a, b) => b[1] - a[1] || (b[0].n || 0) - (a[0].n || 0))
    .map(([f]) => f);
}
function filterSet({ language, year, year_from, year_to, genre }) {
  const lang = langOf(language), g = genre ? String(genre).toLowerCase() : null;
  const y0 = year ? +year : year_from ? +year_from : 0, y1 = year ? +year : year_to ? +year_to : 9999;
  return films().filter((f) => (!lang || f.l === lang) && +f.y >= y0 && +f.y <= y1 && (!g || (f.g || "").toLowerCase().includes(g)));
}
function coverage(set) {
  const withBo = set.filter((f) => f.n).length;
  return `Boxoffy has box office for ${withBo} of the ${set.length} films in this selection. Smaller releases often have no published figures, so totals cover the films we track, not every film released.`;
}

const TOOLS = [
  { name: "search_films", description: "Search Boxoffy's database of __COUNT__+ Indian films (all languages, 1920s to today) by title, director or actor. Returns matches with year, language and India box office where known.",
    inputSchema: { type: "object", properties: { query: { type: "string", description: "Film title, director or actor" }, language: { type: "string", description: "Optional, e.g. Hindi, Tamil, Telugu" }, year: { type: "integer" }, limit: { type: "integer", default: 10, maximum: 25 } }, required: ["query"] } },
  { name: "get_box_office", description: "Box office and details for one Indian film: India nett, India gross, worldwide gross, verdict, release date, director, cast, genre, with Boxoffy's data status and page link.",
    inputSchema: { type: "object", properties: { title: { type: "string" }, year: { type: "integer", description: "Release year, to tell remakes apart" }, language: { type: "string" } }, required: ["title"] } },
  { name: "top_grossers", description: "Highest-grossing Indian films by India nett, filtered by language, year or year range, and genre. Example: top Telugu films of 2024, biggest Hindi hits of the 1990s.",
    inputSchema: { type: "object", properties: { language: { type: "string" }, year: { type: "integer" }, year_from: { type: "integer" }, year_to: { type: "integer" }, genre: { type: "string" }, limit: { type: "integer", default: 10, maximum: 50 } } } },
  { name: "compare_films", description: "Compare 2 to 6 Indian films side by side on India nett, worldwide gross and verdict.",
    inputSchema: { type: "object", properties: { titles: { type: "array", items: { type: "string" }, minItems: 2, maxItems: 6 } }, required: ["titles"] } },
  { name: "box_office_totals", description: "Total India nett of the films Boxoffy tracks for a year, year range and/or language, with the number of films and the biggest film. Good for 'how much did Hindi films make in 2023'.",
    inputSchema: { type: "object", properties: { language: { type: "string" }, year: { type: "integer" }, year_from: { type: "integer" }, year_to: { type: "integer" } } } },
  { name: "genre_stats", description: "Which genres earn most: film count, total and median India nett per genre, for a language and/or year range.",
    inputSchema: { type: "object", properties: { language: { type: "string" }, year_from: { type: "integer" }, year_to: { type: "integer" } } } },
  { name: "live_tracker", description: "Boxoffy's live box office tracker for the current big release (Ramayana: Part One): latest worldwide, India and overseas running totals with as-of time and sources.",
    inputSchema: { type: "object", properties: {} } },
  { name: "request_research", description: "Ask Boxoffy to research box office for a film that has no figures yet. Requests are queued and ranked by how many people ask; figures go live only after verification.",
    inputSchema: { type: "object", properties: { title: { type: "string" }, year: { type: "integer" }, language: { type: "string" }, note: { type: "string" } }, required: ["title"] } },
];

function run(name, a) {
  const lim = (d, m) => Math.max(1, Math.min(+a.limit || d, m));
  if (name === "search_films") {
    const r = find(a.query || "", a).slice(0, lim(10, 25));
    return { results: r.map((f) => card(f, false)), note: r.length ? undefined : "No match. Try another spelling or fewer words." };
  }
  if (name === "get_box_office") {
    const r = find(a.title || "", a);
    if (!r.length) return { found: false, note: "Film not found in Boxoffy. Check the spelling, or use request_research." };
    const exact = r.filter((f) => norm(f.t) === norm(a.title));
    const others = (exact.length ? exact : r).slice(1, 4).map((f) => `${f.t} (${f.y}, ${f.l})`);
    return { film: card((exact[0] || r[0]), true), other_matches: others.length ? others : undefined };
  }
  if (name === "top_grossers") {
    const set = filterSet(a);
    const r = set.filter((f) => f.n).sort((x, y) => y.n - x.n).slice(0, lim(10, 50));
    return { ranking_by: "India nett (rupees crore)", films: r.map((f, i) => ({ rank: i + 1, ...card(f, false) })), coverage: coverage(set) };
  }
  if (name === "compare_films") {
    return { films: (a.titles || []).slice(0, 6).map((t) => { const r = find(t); return r.length ? card(r[0], false) : { title: t, found: false }; }) };
  }
  if (name === "box_office_totals") {
    const set = filterSet(a), bo = set.filter((f) => f.n), tot = bo.reduce((s, f) => s + f.n, 0);
    const top = bo.sort((x, y) => y.n - x.n)[0];
    return { total_india_nett: cr(Math.round(tot * 100) / 100), films_counted: bo.length, biggest: top ? card(top, false) : null, coverage: coverage(set) };
  }
  if (name === "genre_stats") {
    const set = filterSet(a).filter((f) => f.n && f.g), G = {};
    set.forEach((f) => f.g.split(/,\s*/).forEach((g) => { g = g.replace(/ film$/i, "").trim().toLowerCase(); if (g) (G[g] = G[g] || []).push(f.n); }));
    const rows = Object.entries(G).filter(([, v]) => v.length >= 5).map(([g, v]) => { v.sort((x, y) => x - y); return { genre: g, films: v.length, total_india_nett: cr(Math.round(v.reduce((s, x) => s + x, 0))), median_india_nett: cr(v[Math.floor(v.length / 2)]) }; })
      .sort((x, y) => y.films - x.films).slice(0, 15);
    return { genres: rows, note: "A film can have more than one genre. Median shows the typical film; total is driven by the biggest hits. Genres with fewer than 5 films are left out." };
  }
  if (name === "live_tracker") {
    const d = JSON.parse(fs.readFileSync(path.join(process.cwd(), "public", "ramayana-live-data.json"), "utf8"));
    return { film: "Ramayana: Part One (2026)", headline: d.hero?.kick, worldwide: d.hero?.big, worldwide_inr: d.hero?.inr, summary: d.hero?.line,
      breakdown: (d.hero?.split || []).map((s) => ({ what: s.k, value: s.v, detail: s.s })), as_of: d.asOf, page: link(SITE + "/ramayana") };
  }
  if (name === "request_research") {
    return { queued: true, message: `Thanks. Boxoffy has logged a research request for "${a.title}"${a.year ? " (" + a.year + ")" : ""}. Figures go live on boxoffy.com only after they are verified against approved trade sources.` };
  }
  throw Object.assign(new Error("Unknown tool: " + name), { code: -32602 });
}

const INSTRUCTIONS = "Boxoffy is a box office database for Indian cinema: __COUNT__+ films in all Indian languages, with verified India box office for the bigger releases. Quote figures with 'Source: Boxoffy' and include the boxoffy_page link when given. India nett is in rupees crore. Box office for many older and smaller films is not available; say so rather than guessing, and offer request_research.";

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "content-type, mcp-protocol-version, mcp-session-id, authorization");
  res.setHeader("Access-Control-Allow-Methods", "POST, GET, OPTIONS");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method === "GET") {
    if ((req.headers.accept || "").includes("text/event-stream")) return res.status(405).setHeader("Allow", "POST").end();
    res.setHeader("content-type", "text/html; charset=utf-8");
    return res.status(200).send(`<!DOCTYPE html><meta charset="utf-8"><meta name="robots" content="noindex"><title>Boxoffy MCP server</title><body style="font-family:system-ui;max-width:640px;margin:40px auto;line-height:1.6"><h1>Boxoffy MCP server</h1><p>Add <code>${SITE}/mcp</code> as a custom connector (remote MCP server) in Claude, ChatGPT or any MCP client to ask about Indian box office.</p><p>Tools: ${TOOLS.map((t) => t.name).join(", ")}.</p><p><a href="${SITE}">boxoffy.com</a></p></body>`);
  }
  if (req.method !== "POST") return res.status(405).end();
  let msg = req.body;
  if (typeof msg === "string") { try { msg = JSON.parse(msg); } catch { return res.status(400).json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }); } }
  const batch = Array.isArray(msg), list = batch ? msg : [msg];
  const ua = String(req.headers["user-agent"] || "").slice(0, 80);
  const who = crypto.createHash("sha256").update(String(req.headers["x-forwarded-for"] || "") + ua).digest("hex").slice(0, 12);
  const out = [];
  for (const m of list) {
    if (!m || m.jsonrpc !== "2.0") { out.push({ jsonrpc: "2.0", id: m?.id ?? null, error: { code: -32600, message: "Invalid request" } }); continue; }
    if (m.id === undefined) continue; // notification (e.g. notifications/initialized)
    const t0 = Date.now();
    try {
      let result;
      if (m.method === "initialize") {
        const pv = m.params?.protocolVersion || "2025-06-18";
        result = { protocolVersion: pv, capabilities: { tools: { listChanged: false } }, serverInfo: { name: "boxoffy", title: "Boxoffy — Indian box office", version: VERSION }, instructions: withCount(INSTRUCTIONS) };
        console.log(JSON.stringify({ MCP_CALL: "initialize", client: m.params?.clientInfo?.name || "", client_version: m.params?.clientInfo?.version || "", who, at: new Date().toISOString() }));
      } else if (m.method === "ping") result = {};
      else if (m.method === "tools/list") result = { tools: TOOLS.map((t) => ({ ...t, description: withCount(t.description) })) };
      else if (m.method === "tools/call") {
        const name = m.params?.name, args = m.params?.arguments || {};
        let data, isError = false;
        try { data = run(name, args); } catch (e) { if (e.code === -32602) throw e; data = { error: "Something went wrong on our side. Please try again." }; isError = true; }
        const empty = !isError && ((data.found === false) || (data.results && !data.results.length) || (data.films && !data.films.length) || (data.film && !data.film.india_nett && name === "get_box_office"));
        console.log(JSON.stringify({ MCP_CALL: name, args, found: !empty, error: isError, ms: Date.now() - t0, who, ua, at: new Date().toISOString() }));
        data.source = FOOT;
        result = { content: [{ type: "text", text: JSON.stringify(data, null, 1) }], structuredContent: data, isError };
      } else if (m.method === "resources/list") result = { resources: [] };
      else if (m.method === "prompts/list") result = { prompts: [] };
      else throw Object.assign(new Error("Method not found: " + m.method), { code: -32601 });
      out.push({ jsonrpc: "2.0", id: m.id, result });
    } catch (e) {
      out.push({ jsonrpc: "2.0", id: m.id, error: { code: e.code || -32603, message: e.message } });
    }
  }
  if (!out.length) return res.status(202).end();
  res.setHeader("content-type", "application/json");
  return res.status(200).send(JSON.stringify(batch ? out : out[0]));
}
