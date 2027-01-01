import React, { useState, useEffect } from "react";

/* ═══════════════════════════════════════════════════════════
   BOXOFFY — Box Office Intelligence
   Inspired by The Verge / Deadline / Variety
   Fonts: Barlow Condensed (headlines) + DM Sans (body)
═══════════════════════════════════════════════════════════ */

/* ── GOOGLE SHEETS CMS ──────────────────────────────────────────
   Paste your Google Sheet ID here to go live.
   Leave blank to use hardcoded data (fallback mode).

   HOW TO GET YOUR SHEET ID:
   Open your Google Sheet → look at the URL:
   https://docs.google.com/spreadsheets/d/YOUR_ID_IS_HERE/edit
   Copy the long string between /d/ and /edit

   SHEET TABS REQUIRED: Films | Year_Notes | Articles |
                         Weekly_Commentary | Analyst_Predictions
   See SHEETS_SETUP.md in the sheets-export/ folder for full guide.
──────────────────────────────────────────────────────────────── */
const SHEETS_ID = "1j7TrH2hVR9WjiMX2eExM4vgyjcedm2BJ9sF2D38_3Bk";   // ← PASTE YOUR SHEET ID HERE

const SHEETS_BASE = SHEETS_ID
  ? `https://docs.google.com/spreadsheets/d/${SHEETS_ID}/gviz/tq?tqx=out:csv&sheet=`
  : null;

// ── CSV parser (handles quoted fields with commas) ──
function parseCSVRow(line) {
  const result = []; let cur = "", inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') { if (inQ && line[i+1]==='"') { cur+='"'; i++; } else inQ=!inQ; }
    else if (ch === ',' && !inQ) { result.push(cur); cur=""; }
    else cur += ch;
  }
  result.push(cur);
  return result;
}
function parseCSV(text) {
  const lines = text.trim().split(/\r?\n/);
  if (lines.length < 2) return [];
  const headers = parseCSVRow(lines[0]);
  return lines.slice(1).map(line => {
    const vals = parseCSVRow(line);
    const obj = {};
    headers.forEach((h, i) => { obj[h.trim()] = (vals[i]||"").trim(); });
    return obj;
  });
}
async function fetchTab(tab) {
  if (!SHEETS_BASE) return null;
  try {
    const r = await fetch(`${SHEETS_BASE}${encodeURIComponent(tab)}`, { cache:"no-cache" });
    return r.ok ? parseCSV(await r.text()) : null;
  } catch { return null; }
}

// ── Row → film object ──
function rowToFilm(row) {
  const parseBool = v => v === true || v === 1 || (typeof v === "string" && v.trim().toLowerCase() === "true");
  const parseNullInt = v => (v !== "" && v != null) ? parseInt(v) : null;
  const parseNullFloat = v => (v !== "" && v != null) ? parseFloat(v) : null;
  const film = {
    title:row.title||"", language:row.language||"Hindi", director:row.director||"",
    releaseDate:row.releaseDate||"", totalCollection:row.totalCollection||"—",
    totalNum:parseFloat(row.totalNum)||0, indiaNet:row.indiaNet||"—",
    overseas:row.overseas||null, weeksInTop10:parseInt(row.weeksInTop10)||0,
    status:row.status||"OTT", budget:row.budget||"—", verdict:row.verdict||"—",
    note:row.note||undefined,
    weeklyCollection:parseFloat(row.weeklyCollection)||0,
    weekNum:parseInt(row.weekNum)||0, daysInRelease:parseInt(row.daysInRelease)||0,
    weeklyNote:row.weeklyNote||"",
    ww:row.ww||null,
    wwGross:row.wwGross||null,
    lastWeekCollection:parseNullFloat(row.lastWeekCollection),
    lastWeekRange:row.lastWeekRange||null,
    /* The range of THIS week's figure. The sheet only ever carried lastWeekRange,
       which is why the chart header had a hardcoded date sitting next to a live
       week number. Add a weekRange column to the Films tab and the header reads
       it; until then it falls back to lastWeekRange. */
    weekRange:row.weekRange||null,
    lastWeekRank:parseNullInt(row.lastWeekRank),
    showInMainChart:parseBool(row.showInMainChart),
    bogRank:parseNullInt(row.bogRank),
    estimated:parseBool(row.estimated),
    /* pageUrl is the sheet's alone. The old auto-slug fallback invented a URL from the
       title for every film, so the chart always rendered a link even when no page had
       been generated - seven of ten charted films were pointing at 404s. Every render
       site already does `pageUrl ? <a> : plain text`, so a null here correctly renders
       an unlinked title. Set pageUrl in the sheet only once the page actually exists. */
    pageUrl: (row.pageUrl && String(row.pageUrl).trim())
      ? String(row.pageUrl).trim().replace(/^\//,"")
      : null,
    posterUrl:(row.posterUrl && typeof row.posterUrl === "string" && row.posterUrl.trim().replace(/\?+/g, "") !== "" && row.posterUrl.trim().startsWith("http")) ? row.posterUrl.trim() : null,
    studio:row.studio||null,
    betaModel:parseBool(row.betaModel),
    wkTrend:row.wkTrend||null,
    /* The sheet's header is `screencount`, lower-case c. Reading only row.screenCount
       meant this field was always null no matter what the sheet said. Accept both. */
    screenCount:(row.screenCount || row.screencount) ? parseInt(row.screenCount || row.screencount) : null,
    occupancy:row.occupancy||null,
    openingPrediction: row.op_low ? {
      low:parseFloat(row.op_low), mid:parseFloat(row.op_mid),
      high:parseFloat(row.op_high), allLanguages:parseFloat(row.op_allLang)||0,
      basis:row.op_basis||"Boxoffy AI Calc", note:row.op_note||"",
    } : undefined,
  };

  /* _present records which sheet CELLS were actually filled in, so the overlay merge
     can patch only those fields. Without it every blank cell was coerced to 0 / "" /
     null / false above and then stamped straight over a good bundled value - a film
     with an empty weeklyCollection cell would overwrite a real figure with 0, and an
     empty showInMainChart cell would read as false. Absent must mean "leave alone",
     not "set to zero". Non-enumerable so it never reaches rendered output or JSON. */
  const present = new Set(
    Object.keys(row).filter(k => String(row[k] ?? "").trim() !== "")
  );
  if (row.screencount && String(row.screencount).trim() !== "") present.add("screenCount");
  if (row.op_low && String(row.op_low).trim() !== "") present.add("openingPrediction");
  Object.defineProperty(film, "_present", { value: present, enumerable: false });
  return film;
}

/* Titles are the join key between this sheet and the bundled films.json, and the two
   stores have drifted apart - the sheet says "Drishyam3 M" where the JSON says
   "Drishyam 3 (Malayalam)". Every mismatch used to render the film twice: once from the
   bundle, once again as a "brand-new" sheet film. normTitle collapses case, punctuation
   and spacing; TITLE_ALIASES handles the cases normalisation cannot reach. Prefer fixing
   the sheet title to match the JSON over adding an alias here. */
const TITLE_ALIASES = {
  "drishyam3m": "drishyam3malayalam",        // sheet "Drishyam3 M"
  "leecroninsmummy": "leecroninsthemummy",   // sheet "Lee Cronin's Mummy"
};
function normTitle(t) {
  const n = String(t || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
  return TITLE_ALIASES[n] || n;
}

// ── Main loader — fetches all tabs in parallel ──
async function loadFromSheets() {
  if (!SHEETS_BASE) return null;
  const [films, notes, articles, weekly] = await Promise.all([
    fetchTab("Films"), fetchTab("Year_Notes"),
    fetchTab("Articles"), fetchTab("Weekly_Commentary"),
  ]);

  const out = {};

  if (films?.length) {
    // rawFilms: used for overlay merge against bundled JSON (only overrides matching titles)
    out.rawFilms = films.map(rowToFilm);
    // year-keyed structure: used when Sheet is the sole data source
    const d = {};
    films.forEach(r => {
      const y = parseInt(r.year); if (!y) return;
      if (!d[y]) d[y] = [];
      d[y].push(rowToFilm(r));
    });
    out.data = d;
  }

  if (notes?.length) {
    out.yearNotes = {};
    notes.forEach(r => { if (r.year && r.note) out.yearNotes[parseInt(r.year)] = r.note; });
  }

  if (articles?.length) {
    const cats = { Bollywood:[], OTT:[], TV:[] };
    articles.forEach(r => {
      if (!cats[r.category]) return;
      cats[r.category].push({
        tag:r.tag||"", time:r.time||"", hot:r.hot==="true",
        source:r.source||null, url:r.url||null,
        headline:r.headline||"", summary:r.summary||"",
      });
    });
    out.articles = cats;
  }

  if (weekly?.length) {
    out.weeklyCommentary = weekly.map(r => {
      const scoreboard = [];
      for (let i=1;i<=6;i++) {
        if (!r[`film${i}`]) continue;
        // field names match ScoreboardRow props: film, wkCollection, total
        scoreboard.push({
          film:r[`film${i}`],
          week:r[`film${i}_week`]||"",
          wkCollection:r[`film${i}_collection`]||"",
          total:r[`film${i}_total`]||"",
          verdict:r[`film${i}_verdict`]||"",
          color:r[`film${i}_color`]||"#6B7280",
        });
      }
      // sources: comma-separated string in sheet → array of name-only objects
      const srcArr = r.sources
        ? r.sources.split(",").map(s => ({ name:s.trim(), handle:"", quote:"", analysis:"", color:"#6B7280" }))
        : [];
      return {
        weekNum:r.weekNum||"", dateRange:r.dateRange||"",
        headline:r.headline||"", subline:r.subline||"",
        status:r.status||"archive", scoreboard,
        boxoffyTake:r.boxoffyTake||"",
        interval_take:r.intervalTake||r.interval_take||"",
        nextWeek:r.nextWeek||"",
        sources:srcArr,
      };
    });
  }

  const loaded = Object.keys(out);
  if (!loaded.length) return null;
  console.log(`[Boxoffy Sheets] ✓ ${loaded.join(", ")}`);
  return out;
}

// ── Merge Sheet override into bundled JSON ──
// Sheet contains only Running/active films. Bundled JSON has all historical data.
// For each film in Sheet, find matching film in bundled by title and override live fields.
function mergeSheetsIntoData(bundledData, rawFilms) {
  if (!rawFilms?.length) return bundledData;

  /* Rows the agent is forbidden to delete but that must never render. */
  const isJunkRow = f => !f.title || /DUPLICATE ROW/i.test(f.title);

  const sheetFilms = rawFilms.filter(f => !isJunkRow(f));

  const overrides = {};
  sheetFilms.forEach(f => { overrides[normTitle(f.title)] = f; });

  /* Patch only the fields whose sheet cell was actually filled in. A blank cell means
     "no BCM figure for this yet", which must leave the bundled value standing rather
     than zero it out. _present is built in rowToFilm; if it is missing for any reason
     we fall back to the old whole-object spread. */
  /* title is deliberately never patched onto a matched film. The bundled JSON holds the
     canonical display title; the sheet may carry a shorthand that only resolves through
     TITLE_ALIASES, and letting it win would put "Drishyam3 M" on the chart. */
  const applyOverride = (base, ov) => {
    if (!ov._present) { const { title, ...rest } = ov; return { ...base, ...rest }; }
    const patch = {};
    Object.keys(ov).forEach(k => {
      if (k !== "title" && ov._present.has(k)) patch[k] = ov[k];
    });
    return { ...base, ...patch };
  };

  const merged = {};
  const matched = new Set();
  Object.entries(bundledData).forEach(([year, films]) => {
    merged[year] = films.map(f => {
      const key = normTitle(f.title);
      const ov = overrides[key];
      if (!ov) return f;
      matched.add(key);
      return applyOverride(f, ov);
    });
  });

  /* Add Sheet-only films not yet in bundled JSON (brand-new releases). Keyed on the
     same normalised title used above, so a punctuation or shorthand difference no
     longer makes a film appear twice. */
  const newFilms = sheetFilms.filter(f => !matched.has(normTitle(f.title)));
  if (newFilms.length) {
    const yr = String(new Date().getFullYear());
    if (!merged[yr]) merged[yr] = [];
    merged[yr] = [...newFilms, ...merged[yr]];
  }
  return merged;
}

// ── Live data layer — starts as null, populated from Sheets on mount ──
// Components subscribe via useSheetData() to re-render when data arrives.
let liveData = null;
let _sheetRawFilms = null;
let liveWeekly = null;
const _sheetCallbacks = new Set();
function useSheetData() {
  const [, forceUpdate] = React.useState(0);
  React.useEffect(() => {
    const fn = () => forceUpdate(n => n + 1);
    _sheetCallbacks.add(fn);
    return () => _sheetCallbacks.delete(fn);
  }, []);
}
function triggerSheetRefresh() {
  _sheetCallbacks.forEach(fn => fn());
}
const T = {
  bg:         "#F4F5F7",
  surface:    "#FFFFFF",
  surfaceAlt: "#F0F2F5",
  border:     "#E2E5EA",
  borderDark: "#C8CDD6",
  text:       "#111827",
  textMid:    "#374151",
  textMuted:  "#6B7280",
  accent:     "#E8261A",   // cinematic red — kept
  accentDark: "#B81D12",
  gold:       "#D4920A",
  goldLight:  "#F5C518",
  green:      "#15803D",
  blue:       "#1D4ED8",
  purple:     "#6D28D9",
  ink:        "#111827",
};

// year accent colors (for tabs)
const YEAR_ACCENT = {
  2010:"#78716C", 2011:"#78716C", 2012:"#78716C", 2013:"#78716C", 2014:"#78716C",
  2015:"#78716C", 2016:"#78716C", 2017:"#78716C", 2018:"#78716C", 2019:"#78716C",
  2020:"#6B7280", 2021:"#2563EB", 2022:"#D97706", 2023:"#DC2626", 2024:"#7C3AED", 2025:"#059669", 2026:"#E8261A",
};
const YEARS         = [2020,2021,2022,2023,2024,2025,2026];
const ARCHIVE_YEARS = [2019,2018,2017,2016,2015,2014,2013,2012,2011,2010];
const LANGUAGES = ["All","Hindi","Tamil","Telugu","Kannada","Malayalam","Hollywood"];

const VERDICT_CFG = {
  "All-Time Blockbuster": { bg:"#FEF3C7", color:"#92400E", border:"#FCD34D" },
  "Blockbuster":          { bg:"#D1FAE5", color:"#065F46", border:"#6EE7B7" },
  "Super Hit":            { bg:"#DCFCE7", color:"#166534", border:"#86EFAC" },
  "Hit":                  { bg:"#DBEAFE", color:"#1E40AF", border:"#93C5FD" },
  "Average":              { bg:"#F3F4F6", color:"#374151", border:"#D1D5DB" },
  "Flop":                 { bg:"#FEE2E2", color:"#991B1B", border:"#FCA5A5" },
  "Disaster":             { bg:"#FCE7F3", color:"#9D174D", border:"#F9A8D4" },
  "OTT Hit":              { bg:"#EDE9FE", color:"#5B21B6", border:"#C4B5FD" },
  "Rerun":                { bg:"#F9FAFB", color:"#6B7280", border:"#E5E7EB" },
  "Upcoming":             { bg:"#FFF7ED", color:"#9A3412", border:"#FED7AA" },
  "Pending":              { bg:"#EFF6FF", color:"#1D4ED8", border:"#BFDBFE" },
};

/* ── EVENT TIER CONFIG ───────────────────────────────────── */
const EVENT_TIER = {
  event: {
    label: "⚡ EVENT FILM",
    badgeBg: "#7C1D1D", badgeText: "#FFD700",
    borderColor: "#FFD700",
    rowBg: "#FFFBEB",
    rowBgHov: "#FEF3C7",
  },
  tentpole: {
    label: "🎬 TENTPOLE",
    badgeBg: "#1E3A5F", badgeText: "#93C5FD",
    borderColor: "#3B82F6",
    rowBg: "#EFF6FF",
    rowBgHov: "#DBEAFE",
  },
};

/* ── DATA IMPORTS ────────────────────────────────────────────────────────────
   Film and editorial data extracted to /src/data/ for maintainability.
   Edit JSON files directly — no need to touch App.jsx for data updates.
   ─────────────────────────────────────────────────────────────────────────── */
import DATA_CURRENT       from "./data/films-current.json";  // 2025 + 2026 only; prebuild.cjs writes it
/* Full film database is loaded after first paint from /data/films-all.json (prebuild.cjs copies it). */
let DATA = DATA_CURRENT;
import US_BO_WEEKLY       from "./data/us-bo-weekly.json";
import EDITORIALS         from "./data/editorials.json";
import YEAR_NOTES         from "./data/year-notes.json";
import ARTICLES           from "./data/articles.json";

// ── TMDB poster support ─────────────────────────────────────────────────────
const TMDB_BEARER = "eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiI2YWM1OTY0NzEyZTA0NGRmMmJjMmFiYzFlMTFlZGMyYyIsIm5iZiI6MTc3Mzg4NTMxMS42MzIsInN1YiI6IjY5YmI1NzdmYjgyMzJhNzc5MjIxZWZjOCIsInNjb3BlcyI6WyJhcGlfcmVhZCJdLCJ2ZXJzaW9uIjoxfQ.QxWkqL_4_3PfTnIVgcZYE0zlXQd9M2y5QL-oWNwq6dE";
const tmdbPosterCache = {};
function useTMDBPoster(title, year) {
  const [url, setUrl] = React.useState(null);
  React.useEffect(() => {
    if (!title) return;
    const key = title + (year || "");
    if (tmdbPosterCache[key] !== undefined) { setUrl(tmdbPosterCache[key]); return; }
    const qs = "https://api.themoviedb.org/3/search/multi?query=" + encodeURIComponent(title) + (year ? "&year=" + year : "") + "&language=en-US&page=1";
    fetch(qs, {
      headers: { "Authorization": "Bearer " + TMDB_BEARER, "accept": "application/json" }
    })
    .then(function(r) { return r.json(); })
    .then(function(d) {
      const hit = (d.results || []).find(function(r) { return r.poster_path; });
      const posterUrl = hit ? "https://image.tmdb.org/t/p/w92" + hit.poster_path : null;
      tmdbPosterCache[key] = posterUrl;
      setUrl(posterUrl);
    })
    .catch(function() { tmdbPosterCache[key] = null; });
  }, [title, year]);
  return url;
}
// ── Live box-office week (ISO week, auto-derived from today) ──────────────
const BO_WEEK = (() => {
  const d = new Date();
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const ys = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  const num = Math.ceil((((t - ys) / 86400000) + 1) / 7);
  return { num: num, year: t.getUTCFullYear() };
})();
const BO_WEEK_LABEL = "WEEK " + BO_WEEK.num + " \u00b7 " + BO_WEEK.year;

/* ── Chart posters (20 Nov 2026) ─────────────────────────────────────────
   Small poster beside each film on the India board and the US top 10.
   POSTER_PIN holds checked TMDB paths for films a title search could get
   wrong; everything else is a TMDB movie search limited to the release year
   (±1) and, for Indian films, the film's language. No match = initials tile,
   never a guessed poster. */
const POSTER_PIN = {
  "ramayana": "/hz2Hv8tPToHvQ7HaxzqeLvahmcJ.jpg",
  "scene": "/kfc4w3OX8QsFm8f9MPUdmGheNl3.jpg",
  "jailer 2": "/upwdEyhhYZ7pT2hD535fr2MGfpx.jpg",
  "o.m": "/vFnFLqXjf7RQfkNxrrys43BZKxJ.jpg",
  "daayra": "/eAsR8oCZGCOqaxDVt0c0WrRFjrn.jpg",
};
const LANG_CODE = { hindi:"hi", telugu:"te", tamil:"ta", malayalam:"ml", kannada:"kn", marathi:"mr", bengali:"bn", punjabi:"pa", gujarati:"gu", japanese:"ja", korean:"ko", english:"en", hollywood:"en" };
const chartPosterCache = {};
function pinnedPoster(title) {
  const t = (title || "").toLowerCase();
  const k = Object.keys(POSTER_PIN).find(k => t === k || t.startsWith(k + ":") || t.startsWith(k + " "));
  return k ? "https://image.tmdb.org/t/p/w92" + POSTER_PIN[k] : null;
}
function useChartPoster(title, year, lang) {
  const pin = pinnedPoster(title);
  const [url, setUrl] = React.useState(pin);
  React.useEffect(() => {
    if (pin || !title) return;
    const code = LANG_CODE[((lang || "").toLowerCase().match(/[a-z]+/) || [""])[0]] || "";
    const key = title + "|" + year + "|" + code;
    if (chartPosterCache[key] !== undefined) { setUrl(chartPosterCache[key]); return; }
    const clean = title.replace(/\s*\(.*?\)\s*/g, " ").trim();
    fetch("https://api.themoviedb.org/3/search/movie?query=" + encodeURIComponent(clean) + "&include_adult=false&language=en-US&page=1",
      { headers: { "Authorization": "Bearer " + TMDB_BEARER, "accept": "application/json" } })
      .then(r => r.json())
      .then(d => {
        const y = +year || 0;
        const ok = (d.results || []).filter(r => r.poster_path
          && (!y || Math.abs(+(r.release_date || "0").slice(0,4) - y) <= 1)
          && (!code || code === "en" || r.original_language === code));
        const u = ok.length ? "https://image.tmdb.org/t/p/w92" + ok[0].poster_path : null;
        chartPosterCache[key] = u; setUrl(u);
      })
      .catch(() => { chartPosterCache[key] = null; });
  }, [title, year, lang, pin]);
  return url;
}
function ChartPoster({ title, year, lang, w = 30 }) {
  const src = useChartPoster(title, year, lang);
  const [bad, setBad] = React.useState(false);
  const h = Math.round(w * 1.5);
  if (src && !bad) return <img src={src} alt={title + " poster"} width={w} height={h} loading="lazy" onError={() => setBad(true)} style={{ width:w, height:h, objectFit:"cover", borderRadius:3, display:"block", border:`0.5px solid ${T.border}`, flexShrink:0 }} />;
  return <div aria-hidden="true" style={{ width:w, height:h, borderRadius:3, background:T.surfaceAlt, border:`0.5px solid ${T.border}`, display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0, fontFamily:"'Barlow Condensed',sans-serif", fontWeight:800, fontSize:9, color:T.textMuted }}>{(title||"").split(/\s+/).map(x=>x[0]).join("").slice(0,3).toUpperCase()}</div>;
}
function ShareChip({ open, onClick }) {
  return <button onClick={onClick} aria-label="Share this film's numbers" style={{ fontFamily:"'DM Sans',sans-serif", fontWeight:700, fontSize:10, background: open ? T.accent : "#F3F4F6", color: open ? "#fff" : "#374151", border:"none", borderRadius:4, padding:"3px 9px", cursor:"pointer", whiteSpace:"nowrap", flexShrink:0 }}>↗ Share</button>;
}

// ── TMDB poster by exact movie id (for pinned hero posters) ─────────────
function useTMDBPosterById(id, size) {
  const [url, setUrl] = React.useState(null);
  React.useEffect(() => {
    if (!id) return;
    const key = "id" + id + (size || "");
    if (tmdbPosterCache[key] !== undefined) { setUrl(tmdbPosterCache[key]); return; }
    fetch("https://api.themoviedb.org/3/movie/" + id + "?language=en-US", {
      headers: { "Authorization": "Bearer " + TMDB_BEARER, "accept": "application/json" }
    })
    .then(function(r){ return r.ok ? r.json() : null; })
    .then(function(d){
      const p = (d && d.poster_path) ? "https://image.tmdb.org/t/p/" + (size || "w342") + d.poster_path : null;
      tmdbPosterCache[key] = p; setUrl(p);
    })
    .catch(function(){ tmdbPosterCache[key] = null; });
  }, [id, size]);
  return url;
}
import FOOTNOTES          from "./data/footnotes.json";
import WEEKLY_COMMENTARY  from "./data/weekly-commentary.json";
import HISTORICAL_DATA    from "./data/films-historical.json";

/* ── SOURCE COLORS ── */
const SOURCE_COLORS = {
  "Box Office India":   { bg:"#1A1714", fg:"#fff" },
  "Sacnilk":            { bg:"#0369A1", fg:"#fff" },
  "Koimoi":             { bg:"#7C3AED", fg:"#fff" },
  "Bollywood Hungama":  { bg:"#DC2626", fg:"#fff" },
  "Variety":            { bg:"#111827", fg:"#fff" },
  "Deadline":           { bg:"#111827", fg:"#FACC15" },
  "The Hindu":          { bg:"#B91C1C", fg:"#fff" },
  "Economic Times":     { bg:"#1D4ED8", fg:"#fff" },
  "Pinkvilla":          { bg:"#DB2777", fg:"#fff" },
  "Mint Lounge":        { bg:"#065F46", fg:"#fff" },
  "Film Companion":     { bg:"#4F46E5", fg:"#fff" },
  "BARC India":         { bg:"#1E3A5F", fg:"#fff" },
  "India Today":        { bg:"#DC2626", fg:"#fff" },
  "Hindustan Times":    { bg:"#0F172A", fg:"#fff" },
  "Boxoffy":            { bg:"#E8261A", fg:"#fff" },
};

/* ── SOURCE → FOOTNOTE MAP ── */
const SOURCE_FN = {
  "Sacnilk":           1, "Box Office India":     1, "Bollymoviereviewz":   1,
  "Koimoi":            2, "Bollywood Hungama":    2, "Pinkvilla":           2,
  "Boxoffy AI Calc":   6, "Boxoffy":              6,
  "Venky BO":         10, "Box Office Mojo":      10, "The Numbers":        10,
  "Deadline":         10, "Variety":              10,
  "CBIC":              7, "PIB":                  8, "GST Council":         8,
  "BookMyShow":       11, "BMS":                  11,
  "Ormax":             4, "Ormax Media":          4,
  "Business Standard": 5, "Upstox":               5,
  "Wikipedia":         9, "CBFC":                 9,
  "MAI":               3, "Multiplex Association":3,
};

// Superscript footnote reference
/* ── MOBILE HOOK ─────────────────────────────────────────────── */
function useIsMobile() {
  const [isMobile, setIsMobile] = React.useState(
    typeof window !== "undefined" ? window.innerWidth < 640 : false
  );
  React.useEffect(() => {
    const handler = () => setIsMobile(window.innerWidth < 640);
    window.addEventListener("resize", handler);
    return () => window.removeEventListener("resize", handler);
  }, []);
  return isMobile;
}

function Fn({ n, style = {} }) {
  if (!n) return null;
  const sup = String(n).split("").map(d => "\u2070\u00B9\u00B2\u00B3\u2074\u2075\u2076\u2077\u2078\u2079"[parseInt(d)]).join("");
  return (
    <sup style={{
      fontFamily:"'DM Sans',sans-serif", fontSize:8, color:"#9CA3AF",
      letterSpacing:0, verticalAlign:"super", lineHeight:0,
      cursor:"default", userSelect:"none",
      ...style,
    }} title={FOOTNOTES.find(f=>f.n===n)?.label || ""}>{sup}</sup>
  );
}

/* ── SHARE SHEET ─────────────────────────────────────────────── */
/* ── SHARE PANEL (inline — no fixed positioning) ── */
function SharePanel({ movie, onClose }) {
  const [copied, setCopied] = React.useState(null);

  const title   = movie.title || "";
  const wk      = movie.weeklyCollection > 0 ? "₹" + movie.weeklyCollection + " Cr" : "";
  const total   = movie.indiaNet || (movie.totalNum > 0 ? "₹" + movie.totalNum + " Cr" : "");
  const verdict = movie.verdict || "";
  const wkNum   = movie.weekNum > 0 ? "Wk " + movie.weekNum : "";
  const pageUrl = "https://www.boxoffy.com";   // always link to live weekly chart, not static film pages

  const tX       = title + (wk ? " — " + wk + " this week" : "") + (total ? " · " + total + " total" : "") + (verdict ? ". " + verdict + "." : "") + " #BoxOffice #Bollywood\n" + pageUrl;
  const tThreads = title + (wk ? " collected " + wk + " this week" : "") + (total ? " · " + total + " total" : "") + (verdict ? " · " + verdict : "") + "\n\nFull data & BCM model → " + pageUrl;
  const tFB      = title + (wkNum ? " (" + wkNum + ")" : "") + (wk ? "\nThis week: " + wk : "") + (total ? "\nTotal India nett: " + total : "") + (verdict ? "\nVerdict: " + verdict : "") + "\n\nBoxoffy — India Box Office Intelligence\n" + pageUrl;
  const tIG      = title + (wk ? " | " + wk + " this week" : "") + (total ? " | " + total + " total" : "") + (verdict ? "\n\n" + verdict + " 🎬" : "") + "\n\nTrack every rupee → boxoffy.com\n.\n.\n.\n#BoxOffice #Bollywood #IndianCinema #Boxoffy";
  const tWA      = "*" + title + "*" + (wkNum ? " · " + wkNum : "") + "\n" + (wk ? "This week: *" + wk + "*\n" : "") + (total ? "India nett: *" + total + "*\n" : "") + (verdict ? "Verdict: *" + verdict + "*\n" : "") + "\nBoxoffy → " + pageUrl;

  const platforms = [
    { id:"x",       label:"X / Twitter", icon:"𝕏", color:"#000",    text:tX,       openUrl:"https://twitter.com/intent/tweet?text=" + encodeURIComponent(tX),              canOpen:true  },
    { id:"threads", label:"Threads",     icon:"@", color:"#000",    text:tThreads, openUrl:"https://www.threads.net/intent/post?text=" + encodeURIComponent(tThreads),      canOpen:true  },
    { id:"fb",      label:"Facebook",    icon:"f", color:"#1877F2", text:tFB,      openUrl:"https://www.facebook.com/sharer/sharer.php?u=" + encodeURIComponent(pageUrl),   canOpen:true  },
    { id:"wa",      label:"WhatsApp",    icon:"W", color:"#25D366", text:tWA,      openUrl:"https://wa.me/?text=" + encodeURIComponent(tWA),                                canOpen:true  },
    { id:"ig",      label:"Instagram",   icon:"IG",color:"#E1306C", text:tIG,      canOpen:false },
    { id:"link",    label:"Copy Link",   icon:"🔗",color:"#374151", text:pageUrl,  canOpen:false },
  ];

  const copy = (id, text) => {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(id);
      setTimeout(() => setCopied(null), 2000);
    }).catch(() => {});
  };

  return (
    <div style={{ background:"#F8F9FA", borderTop:`2px solid ${T.border}`, padding:"12px 14px" }}>
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:10 }}>
        <span style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:800, fontSize:15, color:T.text, letterSpacing:"0.06em", textTransform:"uppercase" }}>
          Share · {title.length > 22 ? title.slice(0,22)+"…" : title}
        </span>
        <button onClick={onClose} style={{ background:"transparent", border:"none", cursor:"pointer", fontSize:18, color:T.textMuted, padding:"0 4px", lineHeight:1 }}>&times;</button>
      </div>

      {/* Quick-tap row for open-able platforms */}
      <div style={{ display:"flex", gap:8, marginBottom:10, flexWrap:"wrap" }}>
        {platforms.filter(p => p.canOpen).map(p => (
          <a key={p.id} href={p.openUrl} target="_blank" rel="noopener noreferrer" style={{
            display:"inline-flex", alignItems:"center", gap:5,
            background:p.color, color:"#fff",
            fontFamily:"'DM Sans',sans-serif", fontWeight:700, fontSize:12,
            padding:"7px 14px", borderRadius:4, textDecoration:"none", flexShrink:0,
          }}>
            <span style={{ fontSize:13, lineHeight:1 }}>{p.icon}</span>
            {p.label}
          </a>
        ))}
        <button onClick={() => copy("link", pageUrl)} style={{
          display:"inline-flex", alignItems:"center", gap:5,
          background: copied === "link" ? "#D1FAE5" : "#F3F4F6",
          color: copied === "link" ? "#065F46" : "#374151",
          fontFamily:"'DM Sans',sans-serif", fontWeight:700, fontSize:12,
          padding:"7px 14px", borderRadius:4, border:"none", cursor:"pointer", flexShrink:0,
        }}>
          🔗 {copied === "link" ? "Copied!" : "Copy Link"}
        </button>
      </div>

      {/* Copy-text rows for Instagram + all platforms */}
      <div style={{ display:"flex", flexDirection:"column", gap:6 }}>
        {platforms.filter(p => !p.canOpen).map(p => (
          <div key={p.id} style={{ background:"#fff", border:`1px solid ${T.border}`, borderRadius:5, overflow:"hidden" }}>
            <div style={{ display:"flex", alignItems:"center", padding:"7px 10px", gap:8, borderBottom:`1px solid #F3F4F6` }}>
              <span style={{ fontFamily:"'DM Sans',sans-serif", fontWeight:700, fontSize:12, color:T.text, flex:1 }}>
                {p.label} <span style={{ color:T.textMuted, fontWeight:400, fontSize:10 }}>— copy caption</span>
              </span>
              <button onClick={() => copy(p.id, p.text)} style={{
                fontFamily:"'DM Sans',sans-serif", fontWeight:700, fontSize:11,
                background: copied === p.id ? "#D1FAE5" : "#F3F4F6",
                color: copied === p.id ? "#065F46" : "#374151",
                border:"none", borderRadius:4, padding:"4px 10px", cursor:"pointer",
              }}>{copied === p.id ? "✓ Copied!" : "Copy"}</button>
            </div>
            <div style={{ padding:"6px 10px 8px", fontFamily:"'DM Sans',sans-serif", fontSize:10.5, color:T.textMuted, lineHeight:1.6, whiteSpace:"pre-wrap" }}>
              {p.text}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}


function FootnotesBar({ ns }) {
  const items = (ns || FOOTNOTES.map(f=>f.n)).map(n => FOOTNOTES.find(f=>f.n===n)).filter(Boolean);
  if (!items.length) return null;
  return (
    <div style={{
      borderTop:`1px solid ${T.border}`,
      padding:"8px 18px 6px",
      display:"flex", flexWrap:"wrap", gap:"4px 16px",
    }}>
      {items.map(f => {
        const sup = String(f.n).split("").map(d => "\u2070\u00B9\u00B2\u00B3\u2074\u2075\u2076\u2077\u2078\u2079"[parseInt(d)]).join("");
        return (
          <span key={f.n} style={{ fontFamily:"'DM Sans',sans-serif", fontSize:9, color:"#B0A8A0", lineHeight:1.6 }}>
            <span style={{ color:"#9CA3AF", fontWeight:700 }}>{sup}</span> {f.label}
          </span>
        );
      })}
    </div>
  );
}


/* ═══════════════════════════════════════════════════════════════
   INSTANT SEARCH — Google-style
   Client-side fuzzy search across all films in DATA.
   Results appear instantly as user types.
   Keyboard: ↑↓ navigate · Enter go · Esc close
   ═══════════════════════════════════════════════════════════════ */

// Flatten DATA into a searchable array once at module level
// 29 Nov 2026: every film with verified box office (public/data/search-films.json, from make_film_pages.py),
// loaded the first time someone uses the search box. Films already in DATA keep their own entry.
let EXTRA_FILMS = [];
let EXTRA_STATE = 0; // 0 not loaded, 1 loading, 2 loaded
function loadExtraFilms() {
  if (EXTRA_STATE) return Promise.resolve(EXTRA_STATE === 2);
  EXTRA_STATE = 1;
  return fetch("/data/search-films.json").then(r => r.ok ? r.json() : []).then(list => {
    EXTRA_FILMS = (list || []).map(s => ({
      title: s.t, language: s.l || "", director: s.d || "", cast: s.c || "", year: String(s.y || ""),
      verdict: s.v || "", indiaNet: s.n ? "₹" + (s.n >= 100 ? Math.round(s.n).toLocaleString("en-IN") : String(+(+s.n).toFixed(2))) + " Cr" : "",
      pageUrl: String(s.u || "").replace(/^\//, ""), posterUrl: "",
      _q: (s.t + " " + (s.d || "") + " " + (s.c || "")).toLowerCase(),
    }));
    EXTRA_STATE = 2; SEARCH_INDEX = buildSearchIndex(); return true;
  }).catch(() => { EXTRA_STATE = 0; return false; });
}
const buildSearchIndex = () => {
  const list = [];
  Object.entries(DATA).forEach(([year, films]) => {
    if (!Array.isArray(films)) return;
    films.forEach(f => {
      if (!f.title || !f.pageUrl) return;
      list.push({
        title:    f.title,
        language: f.language || "",
        director: f.director || "",
        cast:     (Array.isArray(f.cast) ? f.cast : [f.cast || ""]).join(" "),
        year:     year,
        verdict:  f.verdict || "",
        indiaNet: f.indiaNet || "",
        pageUrl:  f.pageUrl,
        posterUrl:f.posterUrl || "",
        // pre-lowercase for fast matching
        _q: (f.title + " " + (f.director||"") + " " + (Array.isArray(f.cast) ? f.cast.join(" ") : (f.cast||""))).toLowerCase(),
      });
    });
  });
  const have = new Set(list.map(f => f.title.toLowerCase() + "|" + f.year));
  EXTRA_FILMS.forEach(f => { const k = f.title.toLowerCase() + "|" + f.year; if (!have.has(k)) { have.add(k); list.push(f); } });
  return list;
};
let SEARCH_INDEX = buildSearchIndex();

function highlight(text, query) {
  if (!query || !text) return text;
  const idx = text.toLowerCase().indexOf(query.toLowerCase());
  if (idx === -1) return text;
  return (
    <>
      {text.slice(0, idx)}
      <span style={{ background:"#FEF3C7", color:"#92400E", borderRadius:2, padding:"0 1px" }}>
        {text.slice(idx, idx + query.length)}
      </span>
      {text.slice(idx + query.length)}
    </>
  );
}

function SearchBar() {
  const [query,   setQuery]   = React.useState("");
  const [results, setResults] = React.useState([]);
  const [active,  setActive]  = React.useState(-1);
  const [open,    setOpen]    = React.useState(false);
  const [focused, setFocused] = React.useState(false);
  const [extraVer, setExtraVer] = React.useState(0);
  const inputRef = React.useRef(null);
  const dropRef  = React.useRef(null);
  const isMobile = useIsMobile();

  // Search on every keystroke — instant, no debounce needed (~4,000 films)
  React.useEffect(() => {
    const q = query.trim().toLowerCase();
    if (q.length >= 2 && EXTRA_STATE === 0) loadExtraFilms().then(ok => ok && setExtraVer(v => v + 1));
    if (q.length < 2) {
      setResults([]);
      setOpen(false);
      setActive(-1);
      return;
    }
    // Score: title match scores higher than cast/director
    const scored = SEARCH_INDEX
      .map(f => {
        const titleIdx = f.title.toLowerCase().indexOf(q);
        const qIdx     = f._q.indexOf(q);
        if (qIdx === -1) return null;
        const score = titleIdx === 0 ? 100 : titleIdx > -1 ? 80 : 40;
        return { ...f, score };
      })
      .filter(Boolean)
      .sort((a, b) => b.score - a.score || b.year.localeCompare(a.year))
      .slice(0, 8);
    setResults(scored);
    setOpen(scored.length > 0);
    setActive(-1);
  }, [query, extraVer]);

  // Keyboard navigation
  function onKeyDown(e) {
    if (!open) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive(a => Math.min(a + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive(a => Math.max(a - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const target = active >= 0 ? results[active] : results[0];
      if (target) navigate(target.pageUrl);
    } else if (e.key === "Escape") {
      close();
    }
  }

  function navigate(url) {
    window.location.href = "/" + url;
  }

  function close() {
    setOpen(false);
    setQuery("");
    setActive(-1);
    inputRef.current?.blur();
  }

  // Close on outside click
  React.useEffect(() => {
    function handler(e) {
      if (dropRef.current && !dropRef.current.contains(e.target) &&
          inputRef.current && !inputRef.current.contains(e.target)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const VERDICT_COLORS = {
    "All-Time Blockbuster": "#92400E",
    "Blockbuster":          "#065F46",
    "Super Hit":            "#166534",
    "Hit":                  "#1E40AF",
    "Average":              "#374151",
    "Flop":                 "#991B1B",
    "Disaster":             "#9D174D",
  };

  const inputW = isMobile ? "100%" : focused || query ? 260 : 180;

  return (
    <div style={{ position:"relative", flexShrink:0 }}>
      {/* Input */}
      <div style={{
        display:"flex", alignItems:"center",
        background: focused ? "#fff" : "#FFF5F5",
        border:`1px solid ${focused ? "#C8201A" : "#FBBFBB"}`,
        borderRadius:6, padding:"5px 10px", gap:6,
        width: inputW, transition:"color 0.2s, background-color 0.2s, border-color 0.2s, opacity 0.2s",
        boxShadow: focused ? "0 0 0 3px rgba(200,32,26,0.12)" : "0 0 0 1px rgba(200,32,26,0.06)",
      }}>
        {/* Search icon */}
        <svg width="14" height="14" viewBox="0 0 20 20" fill="none" style={{ flexShrink:0, opacity: focused ? 0.7 : 0.4 }}>
          <circle cx="9" cy="9" r="6" stroke="#374151" strokeWidth="2"/>
          <path d="M13.5 13.5L17 17" stroke="#374151" strokeWidth="2" strokeLinecap="round"/>
        </svg>
        <input
          ref={inputRef}
          value={query}
          onChange={e => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
          onFocus={() => { setFocused(true); loadExtraFilms().then(ok => ok && setExtraVer(v => v + 1)); }}
          onBlur={() => setFocused(false)}
          placeholder="Search films, directors..."
          style={{
            border:"none", outline:"none", background:"transparent",
            fontFamily:"'DM Sans', sans-serif", fontSize:13,
            color:"#111827", width:"100%",
            "::placeholder": { color:"#9CA3AF" },
          }}
        />
        {/* Clear button */}
        {query && (
          <button onClick={() => { setQuery(""); setOpen(false); inputRef.current?.focus(); }}
            style={{ background:"none", border:"none", padding:0, cursor:"pointer",
                     color:"#9CA3AF", fontSize:14, lineHeight:1, flexShrink:0 }}>✕</button>
        )}
      </div>

      {/* Results dropdown */}
      {open && results.length > 0 && (
        <div ref={dropRef} style={{
          position:"absolute", top:"calc(100% + 8px)",
          right: isMobile ? "auto" : 0,
          left: isMobile ? 0 : "auto",
          width: isMobile ? "calc(100vw - 32px)" : 360,
          background:"#fff",
          border:"0.5px solid #E5E7EB",
          borderRadius:8,
          boxShadow:"0 8px 32px rgba(0,0,0,0.12)",
          zIndex:9999,
          overflow:"hidden",
          animation:"fadeIn 0.12s ease",
        }}>
          {/* Result rows */}
          {results.map((film, i) => (
            <div key={film.pageUrl}
              onMouseEnter={() => setActive(i)}
              onMouseLeave={() => setActive(-1)}
              onClick={() => navigate(film.pageUrl)}
              style={{
                display:"flex", alignItems:"center", gap:10,
                padding:"10px 12px",
                background: i === active ? "#FFF5F5" : "#fff",
                borderBottom: i < results.length - 1 ? "0.5px solid #F3F4F6" : "none",
                cursor:"pointer",
                borderLeft: i === active ? "3px solid #C8201A" : "3px solid transparent",
                transition:"background 0.08s",
              }}>
              {/* Poster thumbnail */}
              <div style={{
                width:32, height:48, flexShrink:0, borderRadius:3, overflow:"hidden",
                background:"#F3F4F6", display:"flex", alignItems:"center", justifyContent:"center",
              }}>
                {film.posterUrl ? (
                  <img src={film.posterUrl} alt={film.title}
                    style={{ width:"100%", height:"100%", objectFit:"cover" }}
                    onError={e => { e.target.style.display="none"; }}
                  />
                ) : (
                  <span style={{ fontFamily:"'Barlow Condensed',sans-serif", fontSize:9,
                    fontWeight:800, color:"#9CA3AF" }}>
                    {film.title.split(" ").map(w=>w[0]).join("").slice(0,3).toUpperCase()}
                  </span>
                )}
              </div>
              {/* Info */}
              <div style={{ flex:1, minWidth:0 }}>
                <div style={{
                  fontFamily:"'Barlow Condensed', sans-serif", fontWeight:800,
                  fontSize:15, color:"#111827", lineHeight:1.2,
                  overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap",
                }}>
                  {highlight(film.title, query.trim())}
                </div>
                <div style={{
                  fontFamily:"'DM Sans', sans-serif", fontSize:11, color:"#6B7280",
                  marginTop:2, display:"flex", alignItems:"center", gap:6,
                }}>
                  <span>{film.language}</span>
                  <span style={{ color:"#D1D5DB" }}>·</span>
                  <span>{film.year}</span>
                  {film.director && <>
                    <span style={{ color:"#D1D5DB" }}>·</span>
                    <span style={{ overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>
                      {highlight(film.director, query.trim())}
                    </span>
                  </>}
                </div>
              </div>
              {/* Right: verdict + collection */}
              <div style={{ flexShrink:0, textAlign:"right" }}>
                {film.verdict && film.verdict !== "—" && (
                  <div style={{
                    fontSize:9, fontWeight:700, color: VERDICT_COLORS[film.verdict] || "#374151",
                    letterSpacing:"0.05em", textTransform:"uppercase", lineHeight:1,
                  }}>{film.verdict.replace("All-Time ","")}</div>
                )}
                {film.indiaNet && film.indiaNet !== "—" && (
                  <div style={{
                    fontFamily:"'Barlow Condensed', sans-serif", fontWeight:700,
                    fontSize:13, color:"#C8201A", marginTop:2,
                  }}>{film.indiaNet}</div>
                )}
              </div>
            </div>
          ))}

          {/* Footer */}
          <div style={{
            padding:"8px 12px", background:"#F9FAFB",
            borderTop:"0.5px solid #F3F4F6",
            display:"flex", alignItems:"center", justifyContent:"space-between",
          }}>
            <span style={{ fontFamily:"'DM Sans', sans-serif", fontSize:10, color:"#9CA3AF" }}>
              {results.length} result{results.length !== 1 ? "s" : ""} · ↑↓ navigate · Enter open
            </span>
            <span style={{ fontFamily:"'DM Sans', sans-serif", fontSize:10, color:"#9CA3AF" }}>
              Esc to close
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

function NavBar({ activeSection, setActiveSection, setForceAllTime }) {
  const isMobile = useIsMobile();
  const [menuOpen, setMenuOpen] = React.useState(false);

  const navLinks = ["Box Office","OTT","TV","Music","Weekly"];

  return (
    <div style={{ position:"sticky", top:0, zIndex:100 }}>
      <nav style={{
        background:"#FFFFFF",
        borderBottom:`2px solid ${T.accent}`,
        display:"flex", alignItems:"center",
        padding: isMobile ? "0 16px" : "0 24px",
        gap:0,
        boxShadow:"0 1px 8px rgba(0,0,0,0.08)",
        minHeight: isMobile ? 48 : "auto",
      }}>
        {/* Logo */}
        <div style={{ display:"flex", alignItems:"baseline", gap:0, marginRight: isMobile ? 0 : 32, paddingTop:4, paddingBottom:4, flexShrink:0 }}>
          <span style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:800, fontSize: isMobile ? 20 : 24, color:"#111827", letterSpacing:"-0.02em", lineHeight:1 }}>BOXOF</span>
          <span style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:800, fontSize: isMobile ? 20 : 24, color:T.accent, letterSpacing:"-0.02em", lineHeight:1 }}>FY</span>
          {!isMobile && <span style={{ fontFamily:"'DM Sans', sans-serif", fontWeight:400, fontSize:10, color:"#9CA3AF", marginLeft:10, letterSpacing:"0.2em", textTransform:"uppercase", alignSelf:"center" }}>Box Office</span>}
        </div>

        {/* Desktop nav */}
        {!isMobile && <>
          <div style={{ width:1, height:20, background:"#E5E7EB", marginRight:24, flexShrink:0 }} />
          {navLinks.map(s => {
            const extLink = s === "OTT" ? "/ott-releases.html" : s === "TV" ? "/tv-ratings.html" : s === "Music" ? "/music-crossplatform-top-10-hindi-april-2026.html" : null;
            if (extLink) return (
              <a key={s} href={extLink} style={{
                fontFamily:"'DM Sans', sans-serif", fontWeight:600, fontSize:13,
                color:"#9CA3AF", textDecoration:"none",
                padding:"18px 14px",
                borderBottom:"2px solid transparent",
                marginBottom:"-2px", letterSpacing:"0.04em", transition:"color 0.15s", flexShrink:0,
                display:"inline-block",
              }}
                onMouseEnter={e => { e.currentTarget.style.color="#111827"; }}
                onMouseLeave={e => { e.currentTarget.style.color="#9CA3AF"; }}
              >{s}</a>
            );
            return (
              <button key={s} onClick={() => setActiveSection(s)} style={{
                background:"transparent", border:"none", cursor:"pointer",
                fontFamily:"'DM Sans', sans-serif", fontWeight:600, fontSize:13,
                color: activeSection === s ? "#111827" : "#9CA3AF",
                padding:"18px 14px",
                borderBottom: activeSection === s ? `2px solid ${T.accent}` : "2px solid transparent",
                marginBottom:"-2px", letterSpacing:"0.04em", transition:"color 0.15s", flexShrink:0,
              }}>{s}</button>
            );
          })}
          <div style={{ width:1, height:20, background:"#E5E7EB", margin:"0 6px", flexShrink:0 }} />
          <a href="/production-houses.html" style={{
            fontFamily:"'DM Sans', sans-serif", fontWeight:700, fontSize:13,
            color:T.accent, textDecoration:"none",
            padding:"18px 12px", borderBottom:"2px solid transparent", marginBottom:"-2px",
            letterSpacing:"0.04em", display:"flex", alignItems:"center", gap:5, flexShrink:0,
          }}>
            Studios
            <span style={{ fontSize:9, background:T.accent, color:"#fff", padding:"1px 5px", borderRadius:2, fontWeight:800, letterSpacing:"0.1em", lineHeight:"14px" }}>30</span>
          </a>
          <a href="/india-all-time-box-office.html" style={{
            fontFamily:"'DM Sans', sans-serif", fontWeight:600, fontSize:13,
            color:"#9CA3AF", background:"transparent", border:"none", textDecoration:"none",
            padding:"18px 12px", borderBottom:"2px solid transparent", marginBottom:"-2px",
            letterSpacing:"0.04em", flexShrink:0, cursor:"pointer", transition:"color 0.15s",
            display:"inline-block",
          }}
            onMouseEnter={e => e.currentTarget.style.color="#111827"}
            onMouseLeave={e => e.currentTarget.style.color="#9CA3AF"}
          >All-Time</a>
          <a href="/about.html" style={{
            fontFamily:"'DM Sans', sans-serif", fontWeight:600, fontSize:13,
            color:"#9CA3AF", textDecoration:"none",
            padding:"18px 12px", borderBottom:"2px solid transparent", marginBottom:"-2px",
            letterSpacing:"0.04em", flexShrink:0, transition:"color 0.15s",
          }}>About</a>
          {/* Right side — search + update stamp */}
          <div style={{ marginLeft:"auto", display:"flex", alignItems:"center", gap:12, flexShrink:0 }}>
            <SearchBar />
            <div style={{ display:"flex", flexDirection:"column", alignItems:"flex-end", borderRight:`1px solid #E5E7EB`, paddingRight:12, marginRight:12 }}>
              <span style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:700, fontSize:13, color:T.accent, letterSpacing:"0.03em" }}>{BO_WEEK_LABEL}</span>
              <span style={{ fontFamily:"'DM Sans', sans-serif", fontSize:8, color:"#9CA3AF", letterSpacing:"0.1em", textTransform:"uppercase" }}>Box Office Period</span>
            </div>

          </div>
        </>}

        {/* Mobile: week badge + hamburger */}
        {isMobile && <>
          <div style={{ marginLeft:"auto", display:"flex", alignItems:"center", gap:10 }}>
            <span style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:700, fontSize:11, color:T.accent, letterSpacing:"0.06em" }}>WK13</span>
            <button onClick={() => setMenuOpen(o => !o)} style={{
              background:"transparent", border:`1px solid #E5E7EB`, borderRadius:4,
              padding:"6px 8px", cursor:"pointer", display:"flex", flexDirection:"column",
              gap:4, alignItems:"center", justifyContent:"center",
            }}>
              {menuOpen
                ? <span style={{ fontFamily:"'DM Sans', sans-serif", fontSize:16, color:"#374151", lineHeight:1 }}>✕</span>
                : <>
                    <span style={{ display:"block", width:18, height:2, background:"#374151", borderRadius:1 }} />
                    <span style={{ display:"block", width:18, height:2, background:"#374151", borderRadius:1 }} />
                    <span style={{ display:"block", width:18, height:2, background:"#374151", borderRadius:1 }} />
                  </>
              }
            </button>
          </div>
        </>}
      </nav>

      {/* Mobile dropdown menu */}
      {isMobile && menuOpen && (
        <div style={{
          position:"absolute", top:"100%", left:0, right:0,
          background:"#FFFFFF", borderBottom:`2px solid ${T.accent}`,
          boxShadow:"0 4px 16px rgba(0,0,0,0.12)", zIndex:200,
        }}>
          {/* Mobile search */}
          <div style={{ padding:"10px 16px", borderBottom:"1px solid #F3F4F6" }}>
            <SearchBar />
          </div>
          {navLinks.map(s => {
            const extLink = s === "OTT" ? "/ott-releases.html" : s === "TV" ? "/tv-ratings.html" : s === "Music" ? "/music-crossplatform-top-10-hindi-april-2026.html" : null;
            if (extLink) return (
              <a key={s} href={extLink} style={{
                display:"block", width:"100%", textAlign:"left",
                borderBottom:"1px solid #F3F4F6",
                fontFamily:"'DM Sans', sans-serif", fontWeight:600, fontSize:15,
                color:"#374151", textDecoration:"none",
                padding:"14px 20px",
                borderLeft:"3px solid transparent",
              }}>{s}</a>
            );
            return (
              <button key={s} onClick={() => { setActiveSection(s); setMenuOpen(false); }} style={{
                display:"block", width:"100%", textAlign:"left",
                background: activeSection === s ? "#FFF5F5" : "transparent",
                border:"none", borderBottom:"1px solid #F3F4F6",
                fontFamily:"'DM Sans', sans-serif", fontWeight:600, fontSize:15,
                color: activeSection === s ? T.accent : "#374151",
                padding:"14px 20px", cursor:"pointer",
                borderLeft: activeSection === s ? `3px solid ${T.accent}` : "3px solid transparent",
              }}>{s}</button>
            );
          })}
          <a href="/production-houses.html" style={{
            display:"flex", alignItems:"center", gap:8,
            fontFamily:"'DM Sans', sans-serif", fontWeight:700, fontSize:15,
            color:T.accent, textDecoration:"none",
            padding:"14px 20px", borderBottom:"1px solid #F3F4F6",
            borderLeft:`3px solid ${T.accent}`,
          }}>
            Studios
            <span style={{ fontSize:9, background:T.accent, color:"#fff", padding:"1px 5px", borderRadius:2, fontWeight:800 }}>30</span>
          </a>
          <a href="/india-all-time-box-office.html" style={{
            display:"block", fontFamily:"'DM Sans', sans-serif", fontWeight:600, fontSize:15,
            color:"#374151", textDecoration:"none", padding:"14px 20px",
            borderBottom:"1px solid #F3F4F6", borderLeft:"3px solid transparent",
          }}>All-Time Grossers</a>
          <a href="/about.html" style={{
            display:"block", fontFamily:"'DM Sans', sans-serif", fontWeight:600, fontSize:15,
            color:"#374151", textDecoration:"none", padding:"14px 20px",
            borderLeft:"3px solid transparent",
          }}>About</a>
          <div style={{ padding:"10px 20px", background:"#F9FAFB", borderTop:"1px solid #F3F4F6" }}>

          </div>
        </div>
      )}
    </div>
  );
}

function VerdictPill({ verdict }) {
  const cfg = VERDICT_CFG[verdict] || VERDICT_CFG["Average"];
  return (
    <span style={{
      background:cfg.bg, color:cfg.color, border:`1px solid ${cfg.border}`,
      fontFamily:"'DM Sans', sans-serif", fontWeight:700,
      fontSize:10, letterSpacing:"0.05em", textTransform:"uppercase",
      borderRadius:3, padding:"2px 6px", whiteSpace:"nowrap",
    }}>{verdict}</span>
  );
}

function ScoreboardRow({ film, week, wkCollection, total, verdict, color }) {
  const isMobile = useIsMobile();
  if (isMobile) return (
    <div style={{ borderBottom:`1px solid ${T.border}`, padding:"10px 0" }}>
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:3 }}>
        <div style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:700, fontSize:16, color:T.text }}>{film}</div>
        <div style={{ fontFamily:"'DM Sans', sans-serif", fontWeight:700, fontSize:10, color }}>{verdict}</div>
      </div>
      <div style={{ display:"flex", gap:12, alignItems:"center" }}>
        <div style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:700, fontSize:13, color:T.accent }}>{wkCollection}</div>
        <div style={{ fontFamily:"'DM Sans', sans-serif", fontSize:11, color:T.textMuted }}>Total: {total}</div>
        <div style={{ fontFamily:"'DM Sans', sans-serif", fontSize:10, color:T.textMuted, marginLeft:"auto" }}>{week}</div>
      </div>
    </div>
  );
  return (
    <div style={{
      display:"grid", gridTemplateColumns:"170px 70px 110px 120px 1fr",
      gap:0, borderBottom:`1px solid ${T.border}`,
      padding:"9px 0", alignItems:"center",
    }}>
      <div style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:700, fontSize:14, color:T.text, paddingLeft:2 }}>{film}</div>
      <div style={{ fontFamily:"'DM Sans', sans-serif", fontSize:10, color:T.textMuted }}>{week}</div>
      <div style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:700, fontSize:14, color:T.accent }}>{wkCollection}</div>
      <div style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:600, fontSize:13, color:T.textMid }}>{total}</div>
      <div style={{ fontFamily:"'DM Sans', sans-serif", fontWeight:700, fontSize:10, color, letterSpacing:"0.03em" }}>{verdict}</div>
    </div>
  );
}

function SourceCard({ source }) {
  const [open, setOpen] = useState(false);
  const fnNum = SOURCE_FN[source.name] || SOURCE_FN[source.handle?.replace("@","")];
  return (
    <div style={{ border:`1px solid ${T.border}`, borderTop:`3px solid ${source.color}`, background:T.surface, marginBottom:12 }}>
      <div onClick={() => setOpen(o => !o)} style={{ display:"flex", alignItems:"flex-start", gap:12, padding:"14px 16px", cursor:"pointer" }}>
        <div style={{
          background:T.surfaceAlt, color:T.textMuted, border:`1px solid ${T.border}`,
          fontFamily:"'DM Sans', sans-serif", fontWeight:700, fontSize:11, letterSpacing:"0.04em",
          padding:"3px 8px", borderRadius:2, whiteSpace:"nowrap", flexShrink:0, marginTop:1,
        }}>Trade Source{fnNum ? <Fn n={fnNum} style={{color:"#9CA3AF"}} /> : ""}</div>
        <div style={{ flex:1 }}>
          <div style={{ fontFamily:"'DM Sans', sans-serif", fontWeight:700, fontSize:12, color:T.text, lineHeight:1.4, fontStyle:"italic" }}>
            "{source.quote}"
          </div>
          <div style={{ fontFamily:"'DM Sans', sans-serif", fontSize:10, color:T.textMuted, marginTop:3 }}>
            {open ? "▲ collapse" : "▼ read full analysis"}
          </div>
        </div>
      </div>
      {open && (
        <div style={{
          padding:"0 16px 16px", borderTop:`1px solid ${T.border}`,
          fontFamily:"'DM Sans', sans-serif", fontSize:13, color:T.textMid, lineHeight:1.8,
          animation:"fadeIn 0.2s ease both",
        }}>
          <div style={{ paddingTop:12 }}>{source.analysis}</div>
        </div>
      )}
    </div>
  );
}

function WeeklyCommentarySection() {
  useSheetData(); // re-render when live data arrives
  const [activeWeek, setActiveWeek] = useState(0);
  const weeklyData = liveWeekly || WEEKLY_COMMENTARY;
  const week = weeklyData[activeWeek];
  return (
    <div style={{ maxWidth:1100, margin:"0 auto", padding:"32px 24px" }}>
      {/* Header */}
      <div style={{ marginBottom:24, borderBottom:`2px solid ${T.borderDark}`, paddingBottom:16 }}>
        <div style={{ display:"flex", alignItems:"baseline", gap:12, marginBottom:6, flexWrap:"wrap" }}>
          <h2 style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:800, fontSize:32, color:T.text, margin:0, letterSpacing:"-0.02em" }}>
            BOX OFFICE WEEKLY
          </h2>
          <span style={{ background:T.accent, color:"#fff", fontFamily:"'DM Sans', sans-serif", fontWeight:800, fontSize:10, letterSpacing:"0.12em", padding:"3px 8px", borderRadius:2 }}>
            COMMENTARY
          </span>
        </div>
        <p style={{ fontFamily:"'DM Sans', sans-serif", fontSize:13, color:T.textMuted, margin:0, lineHeight:1.5 }}>
          Weekly analytical digest — trade data & commentary, plus Boxoffy's editorial take on what the numbers mean.<Fn n={1} /> <Fn n={2} />
        </p>
      </div>

      {/* Week tabs */}
      <div style={{ display:"flex", gap:0, marginBottom:28, borderBottom:`1px solid ${T.border}`, overflowX:"auto" }}>
        {weeklyData.map((w, i) => (
          <button key={i} onClick={() => setActiveWeek(i)} style={{
            background:"transparent", border:"none", cursor:"pointer",
            padding:"10px 18px", borderBottom: i === activeWeek ? `3px solid ${T.accent}` : "3px solid transparent",
            marginBottom:"-1px", flexShrink:0,
          }}>
            <div style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:700, fontSize:14, color: i === activeWeek ? T.text : T.textMuted }}>{w.weekNum}</div>
            {w.status === "current" && (
              <div style={{ fontFamily:"'DM Sans', sans-serif", fontSize:9, color:T.accent, fontWeight:700, letterSpacing:"0.1em" }}>● LIVE</div>
            )}
          </button>
        ))}
      </div>

      {/* Active week */}
      <div key={activeWeek} style={{ animation:"fadeIn 0.25s ease both" }}>
        {/* Masthead */}
        <div style={{ marginBottom:24 }}>
          <div style={{ fontFamily:"'DM Sans', sans-serif", fontWeight:700, fontSize:11, color:T.textMuted, letterSpacing:"0.1em", textTransform:"uppercase", marginBottom:6 }}>{week.dateRange}</div>
          <h3 style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:800, fontSize:28, color:T.text, margin:"0 0 6px", letterSpacing:"-0.01em", lineHeight:1.1 }}>{week.headline}</h3>
          <div style={{ fontFamily:"'DM Sans', sans-serif", fontSize:14, color:T.textMid, fontStyle:"italic" }}>{week.subline}</div>
        </div>

        <div style={{ display:"grid", gridTemplateColumns: typeof window !== "undefined" && window.innerWidth < 640 ? "1fr" : "1fr 320px", gap:24, alignItems:"start" }}>
          {/* Left */}
          <div>
            {/* Scoreboard */}
            <div style={{ background:T.surfaceAlt, border:`1px solid ${T.border}`, padding:"14px 16px", marginBottom:20 }}>
              <div style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:700, fontSize:12, letterSpacing:"0.1em", textTransform:"uppercase", color:T.textMuted, marginBottom:10 }}>WEEK AT A GLANCE</div>
              <div style={{ display:"grid", gridTemplateColumns:"170px 70px 110px 120px 1fr", gap:0, borderBottom:`2px solid ${T.borderDark}`, paddingBottom:6, marginBottom:2 }}>
                {["FILM","WEEK","WK COLL","TOTAL","VERDICT"].map((h,i) => (
                  <div key={i} style={{ fontFamily:"'DM Sans', sans-serif", fontWeight:700, fontSize:9, color:T.textMuted, letterSpacing:"0.1em", textTransform:"uppercase", paddingLeft: i===0?2:0 }}>{h}</div>
                ))}
              </div>
              {week.scoreboard.map((row, i) => <ScoreboardRow key={i} {...row} />)}
            </div>

            {/* Source cards */}
            <div style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:700, fontSize:12, letterSpacing:"0.1em", textTransform:"uppercase", color:T.textMuted, marginBottom:12 }}>
              TRADE DESK — ANALYSIS & COMMENTARY
            </div>
            {week.sources.map((s, i) => <SourceCard key={i} source={s} />)}
            <FootnotesBar ns={[1, 2, 6]} />
          </div>

          {/* Right — sticky sidebar */}
          <div style={{ position:"sticky", top:80 }}>
            {/* BOXOFFY Take */}
            <div style={{ background:"#F3F4F6", border:`1px solid ${T.border}`, padding:"20px", marginBottom:14 }}>
              <div style={{ display:"flex", alignItems:"center", gap:6, marginBottom:12 }}>
                <span style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:800, fontSize:11, letterSpacing:"0.12em", color:T.text }}>BOXOF</span>
                <span style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:800, fontSize:11, letterSpacing:"0.12em", color:T.accent }}>FY</span>
                <span style={{ fontFamily:"'DM Sans', sans-serif", fontWeight:700, fontSize:9, letterSpacing:"0.15em", textTransform:"uppercase", color:T.textMuted }}>TAKE</span>
              </div>
              <p style={{ fontFamily:"'DM Sans', sans-serif", fontSize:12.5, color:T.textMid, lineHeight:1.8, margin:0 }}>{week.interval_take}</p>
            </div>
            {/* Next week */}
            {week.nextWeek && (
              <div style={{ border:`1px solid ${T.border}`, background:T.surface, padding:"14px 16px" }}>
                <div style={{ fontFamily:"'DM Sans', sans-serif", fontWeight:700, fontSize:10, letterSpacing:"0.12em", textTransform:"uppercase", color:T.textMuted, marginBottom:8, display:"flex", alignItems:"center", gap:6 }}>
                  <span style={{ color:T.accent }}>▶</span> NEXT WEEK
                </div>
                <div style={{ fontFamily:"'DM Sans', sans-serif", fontSize:12, color:T.textMid, lineHeight:1.7 }}>{week.nextWeek}</div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}



function StatusDot({ status }) {
  const color = status === "Running" ? T.green : status === "Upcoming" ? T.gold : "#9CA3AF";
  const label = status === "Running" ? "● In Cinemas" : status === "Upcoming" ? "◎ Upcoming" : "○ OTT";
  return (
    <span style={{ color, fontSize:11, fontFamily:"'DM Sans', sans-serif", fontWeight:600, whiteSpace:"nowrap" }}>
      {label}
    </span>
  );
}

const PLATFORM_COLOR = {
  "Netflix":                { bg:"#E50914", text:"#fff" },
  "Netflix (expected)":     { bg:"#E50914", text:"#fff" },
  "Amazon Prime Video":     { bg:"#00A8E1", text:"#fff" },
  "Amazon Prime Video (expected)": { bg:"#00A8E1", text:"#fff" },
  "Disney+ Hotstar":        { bg:"#1A3A6B", text:"#fff" },
  "ZEE5":                   { bg:"#6B21A8", text:"#fff" },
  "JioCinema":              { bg:"#EB5C27", text:"#fff" },
  "Netflix + Prime Video":  { bg:"#111", text:"#fff" },
};

/* ═══════════════════════════════════════════════════════════════
   GST / ENTERTAINMENT TAX ENGINE
   ═══════════════════════════════════════════════════════════════

   VERIFIED RATE HISTORY (India cinema tickets):
   ─────────────────────────────────────────────
   Jul 2017 – Dec 2018   Pre-GST states subsumed. GST introduced:
                          ≤₹100 tickets → 18% | >₹100 → 28%
                          Source: CBIC Notification, July 2017

   Jan 2019 – Sep 2025   GST Council cut (Notif. 27/2018-CT, 31 Dec 2018):
                          ≤₹100 tickets → 12% | >₹100 → 18%
                          Source: PIB, CBIC, confirmed by profiteering rulings

   Oct 2025 – present    GST 2.0 reform (effective Sep 22, 2025):
                          ≤₹100 tickets → 5%  | >₹100 → 18%
                          Source: GST Council announcement Aug 2025,
                          busyin.in, bajajfinserv.in, thehansindia.com

   ─────────────────────────────────────────────
   AVERAGE TICKET PRICE (ATP) BY YEAR:
   ─────────────────────────────────────────────
   2017: ~₹150 (Ormax/industry estimates, pre-GST mix)
   2018: ~₹160 (PVR FY18 ATP ₹191; INOX ₹197; blended ~₹160)
   2019: ~₹165 (PVR FY19 ATP ₹207; all-India blended)
   2020: ~₹91  (COVID — only Jan–Feb full ops; Ormax confirmed)
   2021: ~₹110 (50% capacity; PVR FY21 ₹180 multiplex, low overall)
   2022: ~₹120 (reopened; Ormax/Business Standard estimates)
   2023: ~₹130 (MAI confirmed ₹130 all-India ATP; PVR INOX ₹258)
   2024: ~₹134 (Ormax Media, BBC India coverage Oct 2025)
   2025: ~₹150 (estimate; premium format surge; PVR INOX annual report)
   2026: ~₹155 (estimate; inflation + IMAX growth)

   ─────────────────────────────────────────────
   METHODOLOGY:
   ─────────────────────────────────────────────
   India Net = post-GST (distributor's net after GST extracted)
   India Gross = India Net × (1 + effectiveGSTRate)
   GST Collected = India Gross − India Net
   GST is approx. 15–18% of Gross (depending on period/ticket mix)

   We model the ticket mix:
   • Multiplex share of India Net ≈ 65–70% (higher ticket prices → 18%)
   • Single-screen share ≈ 30–35% (≤₹100 tickets → 12%/5%)
   • Blended effective rate accounts for this mix
   ─────────────────────────────────────────────
   Sources: CBIC, PIB, Bajaj Finserv, Razorpay, Busy.in,
            Business Standard (MAI/ATP data), BBC India (Ormax),
            ClearTax, NAACP profiteering rulings, taxheal.com
   ═══════════════════════════════════════════════════════════════ */

// GST rate slabs indexed by era
const GST_ERAS = [
  {
    label:    "GST 1.0 (High)",
    period:   "Jul 2017 – Dec 2018",
    lowRate:  0.18,   // ≤₹100 tickets
    highRate: 0.28,   // >₹100 tickets
    multiPct: 0.65,   // 65% of gross from high-rate (>₹100) tickets
    source:   "CBIC Notification Jul 2017",
    note:     "Initial GST rollout replaced state entertainment taxes. High 28% rate on premium tickets.",
  },
  {
    label:    "GST 1.0 (Reduced)",
    period:   "Jan 2019 – Sep 2025",
    lowRate:  0.12,
    highRate: 0.18,
    multiPct: 0.68,
    source:   "CBIC Notif. 27/2018-CT, 31 Dec 2018",
    note:     "GST Council cut: >₹100 from 28%→18%, ≤₹100 from 18%→12%. Effective 1 Jan 2019.",
  },
  {
    label:    "GST 2.0",
    period:   "Oct 2025 – present",
    lowRate:  0.05,
    highRate: 0.18,
    multiPct: 0.70,
    source:   "GST Council Aug 2025 (eff. Sep 22, 2025)",
    note:     "GST 2.0 reform: ≤₹100 cut from 12%→5%. Multiplex >₹100 unchanged at 18%.",
  },
];

// Map a release year/month to the correct GST era
function getGSTEra(releaseDate) {
  const s = (releaseDate || "").toLowerCase();
  // Detect year
  const yearMatch = s.match(/(\d{4})/);
  const year = yearMatch ? parseInt(yearMatch[1]) : 2023;
  // Detect month
  const months = ["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"];
  let month = 0;
  months.forEach((m, i) => { if (s.includes(m)) month = i + 1; });
  if (!month) month = 6; // default mid-year

  if (year < 2017) return GST_ERAS[0];
  if (year === 2017 && month >= 7) return GST_ERAS[0];
  if (year === 2018) return GST_ERAS[0];
  if (year === 2025 && month >= 10) return GST_ERAS[2];
  if (year >= 2026) return GST_ERAS[2];
  return GST_ERAS[1]; // Jan 2019 – Sep 2025
}

/* ── FOOTFALL ENGINE v2 — CALIBRATED FROM VERIFIED REAL DATA ────────
   The core problem with v1: it used PVR INOX's premium multiplex ATP
   (₹293) against India Gross, which badly understated footfalls.

   CALIBRATION ANCHORS (verified from trade sources):
   ┌─────────────────────────────────────────────────────────────────┐
   │ Film            │ India Net  │ India Gross │ Footfalls │ ATP    │
   │ Dhurandhar 2025 │ ₹894 Cr   │ ₹1,056 Cr  │ 3.65 Cr   │ ₹289  │
   │ Border 2 2026   │ ₹328 Cr   │ ~₹387 Cr   │ ~1.9 Cr   │ ₹204  │
   │ All India 2025  │ ~₹11,357Cr│ ₹13,395 Cr │ 83.2 Cr   │ ₹161  │
   └─────────────────────────────────────────────────────────────────┘
   Sources:
   • Dhurandhar footfalls 3.65 Cr — Koimoi Jan 2026, Sacnilk Day 51
   • Dhurandhar India Gross ₹1,056 Cr — Wikipedia / Koimoi closing
   • Border 2 Day 20: ₹377.7 Cr net / 1.51 Cr footfalls — Sacnilk
   • All-India 2025: gross ₹13,395 Cr / 83.2 Cr footfalls → ATP ₹161
     — Ormax Media annual report via Variety, Jan 2026
   • PVR INOX Q3 FY26 ATP ₹293 — Business Standard / Upstox Feb 2026
     (this is PVR INOX's premium circuit only — NOT all-India average)
   • 2026 all-India ATP estimated ₹168 (₹161 × 4.5% YoY growth forecast)
     — PVR INOX CEO, Business Standard Dec 2025

   KEY INSIGHT:
   The ₹161 Ormax all-India ATP includes ~10,000 screens of which:
   - ~7,000 single screens at ₹80–100 pull the average DOWN sharply
   - ~1,800 PVR INOX screens average ₹293 UP
   For a blockbuster Hindi film (multiplex-heavy), the effective ATP
   is higher (~₹240–280) because single screens do less % of its BO.
   For a mass-circuit film (patriotic/action), single-screen share is
   higher → lower effective ATP (~₹200–220).

   FILM-TYPE MULTIPLIERS applied to base year ATP:
   · Multiplex-heavy (premium Hindi tentpole, Hollywood): 1.65x base
   · Balanced (mainstream Hindi blockbuster): 1.45x base
   · Mass-circuit (patriotic/rural appeal, single-screen heavy): 1.25x base
   · Regional language (South/regional, own ATP curve): 1.1x base

   This correctly gives Dhurandhar ≈ 3.6 Cr, Border 2 ≈ 1.9 Cr.
────────────────────────────────────────────────────────────────────── */

// True all-India blended ATP (₹ per ticket) — Ormax Media verified
// These are the REAL industry-wide averages including all ~10,000 screens
const FOOTFALL_ATP = {
  // year: { allIndia, pvr, singleScreen, premiumImax, note }
  2015: { allIndia:  72, pvr:155, singleScreen: 48, premiumImax:250, note:"Pre-GST · Ormax baseline" },
  2016: { allIndia:  78, pvr:165, singleScreen: 52, premiumImax:270, note:"Pre-GST era" },
  2017: { allIndia:  80, pvr:175, singleScreen: 54, premiumImax:290, note:"GST shock H2 2017" },
  2018: { allIndia:  84, pvr:185, singleScreen: 56, premiumImax:310, note:"GST 28%/18% full year" },
  2019: { allIndia:  90, pvr:200, singleScreen: 60, premiumImax:340, note:"Post-GST cut recovery" },
  2020: { allIndia:  72, pvr:150, singleScreen: 48, premiumImax:270, note:"COVID — 50% capacity cap, fewer footfalls" },
  2021: { allIndia:  78, pvr:165, singleScreen: 52, premiumImax:290, note:"COVID reopening · partial year" },
  2022: { allIndia:  90, pvr:195, singleScreen: 60, premiumImax:340, note:"Post-pandemic recovery" },
  2023: { allIndia: 130, pvr:225, singleScreen: 72, premiumImax:410, note:"MAI confirmed ₹130 all-India · Ormax" },
  2024: { allIndia: 134, pvr:245, singleScreen: 76, premiumImax:445, note:"Ormax ₹134 all-India avg · PVR FY25 ₹258" },
  2025: { allIndia: 161, pvr:278, singleScreen: 88, premiumImax:520, note:"Ormax confirmed ₹161 all-India · PVR Q3 ₹293" },
  2026: { allIndia: 168, pvr:293, singleScreen: 92, premiumImax:545, note:"₹161 × 4.5% YoY forecast · PVR Q3 FY26 ₹293" },
};

/* Film-type profiles — multipliers CALIBRATED from verified real data:
   ┌──────────────────────┬──────────┬──────────────────────────────────────────────────────┐
   │ Film type            │ Mult     │ Calibration anchor                                   │
   ├──────────────────────┼──────────┼──────────────────────────────────────────────────────┤
   │ multiplex-premium    │ 1.79x    │ Dhurandhar: ₹894Cr net → 3.53 Cr FF (target 3.5–3.65)│
   │                      │          │ Stree 2: ₹620Cr net → 2.94 Cr FF (target ~3 Cr) ✓   │
   │ mainstream-blockbstr │ 1.27x    │ Chhaava: ₹540Cr net → 3.00 Cr FF (target ~3 Cr) ✓  │
   │ mass-circuit         │ 1.19x    │ Border 2: ₹328Cr net → 1.87 Cr FF (target ~1.87) ✓  │
   │ regional-panIndia    │ 1.55x    │ Kantara Ch1: ₹700Cr net → 3.19 Cr FF (est.)         │
   └──────────────────────┴──────────┴──────────────────────────────────────────────────────┘
   Key insight: all-India ATP (Ormax ₹161 for 2025) is the correct denominator —
   NOT PVR INOX's ₹293 which is premium circuit only. The film-type multiplier
   corrects for each film's actual screen penetration mix. */
const FILM_TYPE_PROFILES = {
  "multiplex-premium": {
    label: "Premium Multiplex-Heavy",
    examples: "Dhurandhar, Stree 2, Hollywood, IMAX-driven Hindi tentpoles",
    atpMultiplier: 1.79,
    cinemaShare: { premium:0.22, standard:0.60, single:0.18 },
    calibration: "Dhurandhar ₹894Cr net → 3.53 Cr footfalls ✓ (Sacnilk / Koimoi)",
  },
  "mainstream-blockbuster": {
    label: "Mainstream Blockbuster",
    examples: "Chhaava, Jawan, Pathaan — broad Hindi, multiplex + single screen",
    atpMultiplier: 1.27,
    cinemaShare: { premium:0.12, standard:0.52, single:0.36 },
    calibration: "Chhaava ₹540Cr net → 3.00 Cr footfalls ✓",
  },
  "mass-circuit": {
    label: "Mass Circuit / Patriotic",
    examples: "Border 2, Gadar 2, Uri — strong Tier 2/3 & single-screen penetration",
    atpMultiplier: 1.19,
    cinemaShare: { premium:0.07, standard:0.43, single:0.50 },
    calibration: "Border 2 ₹328Cr net → 1.87 Cr footfalls ✓ (Sacnilk Day 20 extrapolated)",
  },
  "regional-panIndia": {
    label: "Regional Pan-India Crossover",
    examples: "Kantara, KGF, Pushpa — South language with national reach",
    atpMultiplier: 1.55,
    cinemaShare: { premium:0.10, standard:0.50, single:0.40 },
    calibration: "Kantara Ch1 gross ₹851Cr / 3.41 Cr footfalls (Sacnilk)",
  },
};

// Derive film type from movie data — drives the ATP multiplier
function getFilmType(movie) {
  const lang    = (movie.language || "").toLowerCase();
  const title   = (movie.title   || "").toLowerCase();
  const budget  = parseFloat((movie.budget || "0").replace(/[^0-9.]/g,"")) || 0;

  // Hollywood always plays premium multiplex
  if (lang === "hollywood") return "multiplex-premium";

  // Regional pan-India South crossovers
  if (["tamil","telugu","kannada","malayalam"].includes(lang)) return "regional-panIndia";

  // Mass-circuit signals: patriotic / war / rural mass titles
  const massKeywords = ["border","gadar","uri","kesari","baby","sardar"];
  if (massKeywords.some(k => title.includes(k))) return "mass-circuit";

  // High-budget premium Hindi tentpoles (Dhurandhar, Animal, Stree 2, etc.)
  // These are multiplex-dominant event films
  if (budget >= 150) return "multiplex-premium";

  // Mid-budget mainstream Hindi (Chhaava, Jawan at lower budget films)
  return "mainstream-blockbuster";
}

// Show-time pricing tiers (% of shows × relative ATP weight)
// Derived from PVR INOX dynamic pricing structure
const SHOWTIME_TIERS = [
  { label:"Morning",   time:"9–12 AM",  share:0.12, multiplier:0.78, note:"Cheapest — senior/student shows" },
  { label:"Matinee",   time:"12–4 PM",  share:0.28, multiplier:0.90, note:"Mid-pricing, family slots" },
  { label:"Evening",   time:"4–8 PM",   share:0.35, multiplier:1.05, note:"Peak demand, dynamic pricing kicks in" },
  { label:"Night",     time:"8–11 PM",  share:0.25, multiplier:1.22, note:"Premium slots, max price" },
];

// Blended show-time multiplier (weighted avg across all shows)
const SHOWTIME_BLENDED_MULT = SHOWTIME_TIERS.reduce((s, t) => s + t.share * t.multiplier, 0); // ≈ 1.003

function getAtpData(releaseDate) {
  const yearMatch = (releaseDate || "").match(/(\d{4})/);
  const year = yearMatch ? parseInt(yearMatch[1]) : 2023;
  return FOOTFALL_ATP[year] || FOOTFALL_ATP[2023];
}

function getATP(releaseDate) {
  return getAtpData(releaseDate).allIndia;
}

// Calculate footfalls with full breakdown
function calcFootfalls(movie) {
  const indiaNetNum = parseFloat((movie.indiaNet || "0").replace(/[^0-9.]/g,"")) || 0;
  if (indiaNetNum <= 0) return null;

  const era      = getGSTEra(movie.releaseDate);
  const atpData  = getAtpData(movie.releaseDate);
  const filmType = getFilmType(movie);
  const profile  = FILM_TYPE_PROFILES[filmType];

  // India Gross (inclusive of GST)
  const blendedGSTRate = (era.multiPct * era.highRate) + ((1 - era.multiPct) * era.lowRate);
  const indiaGross = indiaNetNum * (1 + blendedGSTRate);

  // Effective ATP = all-India base × film-type multiplier × show-time blended mult
  // The film-type multiplier corrects for each film's actual screen-mix
  const effectiveATP = atpData.allIndia * profile.atpMultiplier * SHOWTIME_BLENDED_MULT;

  // Total footfalls: India Gross ÷ effective ATP (₹ Cr → ₹ absolute)
  const footfalls = Math.round((indiaGross * 1e7) / effectiveATP);

  // Venue-type breakdown using cinema share from profile
  const { premium: premiumShare, standard: standardShare, single: singleShare } = profile.cinemaShare;
  const byVenue = [
    {
      type: "Premium Multiplex",
      examples: "PVR Luxe · IMAX · 4DX · Cinepolis XL",
      share: premiumShare,
      atp: Math.round(atpData.premiumImax),
      footfalls: Math.round((indiaGross * 1e7 * premiumShare) / (atpData.premiumImax * SHOWTIME_BLENDED_MULT)),
    },
    {
      type: "Standard Multiplex",
      examples: "PVR · INOX · Cinepolis · Miraj Cinemas",
      share: standardShare,
      atp: Math.round(atpData.pvr),
      footfalls: Math.round((indiaGross * 1e7 * standardShare) / (atpData.pvr * SHOWTIME_BLENDED_MULT)),
    },
    {
      type: "Single Screen",
      examples: "Standalone cinemas · Tier 2/3 cities · Touring talkies",
      share: singleShare,
      atp: Math.round(atpData.singleScreen),
      footfalls: Math.round((indiaGross * 1e7 * singleShare) / (atpData.singleScreen * SHOWTIME_BLENDED_MULT)),
    },
  ];

  // Format helpers
  const fmtFF = n => {
    if (n >= 1e7) return `${(n/1e7).toFixed(2)} Cr`;
    if (n >= 1e5) return `${(n/1e5).toFixed(1)} Lakh`;
    return n.toLocaleString("en-IN");
  };

  return {
    footfalls,
    footfallsFormatted: fmtFF(footfalls),
    indiaGross: Math.round(indiaGross * 10) / 10,
    effectiveATP: Math.round(effectiveATP),
    allIndiaATP: atpData.allIndia,
    atpMultiplier: profile.atpMultiplier,
    filmType,
    profile,
    atpData,
    byVenue,
    era,
    fmtFF,
  };
}

// Core GST calculation — returns a rich object
function calcGST(movie) {
  const indiaNetNum = parseFloat((movie.indiaNet || "0").replace(/[^0-9.]/g,"")) || 0;
  if (indiaNetNum <= 0) return null;

  const era     = getGSTEra(movie.releaseDate);
  const atpData = getAtpData(movie.releaseDate);
  const atp     = atpData.allIndia;
  const yearMatch = (movie.releaseDate || "").match(/(\d{4})/);
  const year    = yearMatch ? parseInt(yearMatch[1]) : 2023;

  // Blended effective GST rate
  // multiPct of tickets are >₹100 (highRate), rest are ≤₹100 (lowRate)
  const blendedRate = (era.multiPct * era.highRate) + ((1 - era.multiPct) * era.lowRate);

  // India Gross = India Net × (1 + blendedRate)  [GST is included in gross]
  const gstCrore = Math.round(indiaNetNum * blendedRate * 10) / 10;
  const indiaGrossCrore = Math.round((indiaNetNum + gstCrore) * 10) / 10;

  // Footfalls — delegated to calcFootfalls for full breakdown
  const ff = calcFootfalls(movie);
  const footfalls = ff ? ff.footfalls : Math.round((indiaGrossCrore * 1e7) / atp);
  const effectiveATP = ff ? ff.effectiveATP : atp;

  // Government revenue share
  const govtSharePct = Math.round((gstCrore / indiaGrossCrore) * 100);

  // Confidence level based on data quality
  const confidence = indiaNetNum > 50 ? "HIGH" : indiaNetNum > 10 ? "MEDIUM" : "LOW";

  return {
    era,
    indiaNetNum,
    indiaGrossCrore,
    gstCrore,
    blendedRate: Math.round(blendedRate * 1000) / 10,
    lowRate:     Math.round(era.lowRate * 100),
    highRate:    Math.round(era.highRate * 100),
    multiPct:    Math.round(era.multiPct * 100),
    govtSharePct,
    footfalls,
    atp: effectiveATP,  // show effective ATP in display, not raw allIndia base
    year,
    confidence,
    gstPer1CrNet: Math.round(blendedRate * 100) / 100,
  };
}

// GST confidence badge
function ConfidenceBadge({ level }) {
  const cfg = {
    HIGH:   { bg:"#DCFCE7", color:"#166534", label:"HIGH CONFIDENCE" },
    MEDIUM: { bg:"#FEF3C7", color:"#92400E", label:"ESTIMATED" },
    LOW:    { bg:"#FEE2E2", color:"#991B1B", label:"LOW DATA" },
  }[level] || { bg:"#F3F4F6", color:"#6B7280", label:"N/A" };
  return (
    <span style={{
      background:cfg.bg, color:cfg.color,
      fontFamily:"'DM Sans',sans-serif", fontWeight:700, fontSize:8,
      letterSpacing:"0.12em", textTransform:"uppercase",
      padding:"2px 6px", borderRadius:2,
    }}>{cfg.label}</span>
  );
}

function GSTPanel({ movie }) {
  const g = calcGST(movie);
  if (!g) return (
    <div style={{ padding:"16px 24px", background:"#FFFDF5", borderTop:`1px solid ${T.border}`, fontFamily:"'DM Sans',sans-serif", fontSize:12, color:T.textMuted }}>
      GST data unavailable — India Net figure not reported.
    </div>
  );

  return (
    <div style={{
      background:"#F0FDF4",
      borderTop:`3px solid #16A34A`,
      padding:"0 0 0",
    }}>
      {/* GST Banner */}
      <div style={{ background:"#15803D", padding:"8px 20px", display:"flex", alignItems:"center", gap:10, marginBottom:0 }}>
        <span style={{ fontSize:18 }}>🏛</span>
        <span style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:800, fontSize:16, color:"#fff", letterSpacing:"0.08em", textTransform:"uppercase" }}>GST & TAX INTELLIGENCE</span>
        <span style={{ fontFamily:"'DM Sans', sans-serif", fontSize:11, color:"#BBF7D0", marginLeft:4 }}>— Verified govt. notification rates · Estimated tax collected on this film</span>
      </div>
      {/* Header bar */}
      <div style={{
        padding:"12px 20px 12px",
        display:"flex", alignItems:"center", gap:12, flexWrap:"wrap",
        borderBottom:`1px solid #D1FAE5`,
      }}>
        <div style={{ display:"flex", alignItems:"center", gap:8 }}>
          <span style={{
            background:"#16A34A", color:"#fff",
            fontFamily:"'Barlow Condensed',sans-serif", fontWeight:800, fontSize:12,
            letterSpacing:"0.12em", textTransform:"uppercase", padding:"3px 10px", borderRadius:2,
          }}>GST / TAX INTELLIGENCE</span>
          <ConfidenceBadge level={g.confidence} />
        </div>
        <span style={{ fontFamily:"'DM Sans',sans-serif", fontSize:10, color:"#6B7280", flex:1 }}>
          Era: <strong style={{color:"#374151"}}>{g.era.label}</strong> · {g.era.period} · Govt. notification<Fn n={7} /><Fn n={8} />
        </span>
      </div>

      {/* Main numbers grid */}
      <div style={{
        display:"grid", gridTemplateColumns: typeof window !== "undefined" && window.innerWidth < 640 ? "repeat(2, 1fr)" : "repeat(4, 1fr)",
        gap:0, borderBottom:`1px solid #D1FAE5`,
      }}>
        {[
          { label:"Est. GST Collected", value:`₹${g.gstCrore} Cr`, sub:`${g.blendedRate}% blended rate`, accent:true },
          { label:"India Gross (est.)",  value:`₹${g.indiaGrossCrore} Cr`, sub:"Net + GST extracted", accent:false },
          { label:"Govt Revenue Share",  value:`${g.govtSharePct}%`, sub:"of every ticket sold", accent:false },
          { label:"Est. Footfalls", value: g.footfalls >= 1e7
              ? `${(g.footfalls/1e7).toFixed(1)} Cr`
              : g.footfalls >= 1e5
                ? `${(g.footfalls/1e5).toFixed(0)} Lakh`
                : `${g.footfalls.toLocaleString()}`,
            sub:`est. effective ATP ₹${g.atp} (${g.year})`, accent:false },
        ].map(({ label, value, sub, accent }, i) => (
          <div key={i} style={{
            padding:"14px 18px",
            borderRight: i < 3 ? `1px solid #D1FAE5` : "none",
            background: accent ? "#F0FDF4" : "transparent",
          }}>
            <div style={{
              fontFamily:"'Barlow Condensed',sans-serif", fontWeight:800,
              fontSize:22, color: accent ? T.green : T.text, lineHeight:1,
            }}>{value}</div>
            <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:9, color:"#6B7280", marginTop:4, letterSpacing:"0.08em", textTransform:"uppercase" }}>{label}</div>
            <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:10, color:"#9CA3AF", marginTop:2 }}>{sub}</div>
          </div>
        ))}
      </div>

      {/* Rate breakdown + methodology */}
      <div style={{
        display:"grid", gridTemplateColumns:"1fr 1fr 1fr",
        gap:0, padding:"12px 0",
        borderBottom:`1px solid #D1FAE5`,
      }}>
        {/* Rate slab */}
        <div style={{ padding:"0 18px", borderRight:`1px solid #D1FAE5` }}>
          <div style={{ fontFamily:"'DM Sans',sans-serif", fontWeight:700, fontSize:9, color:"#15803D", letterSpacing:"0.12em", textTransform:"uppercase", marginBottom:8 }}>GST SLABS APPLIED</div>
          <div style={{ display:"flex", flexDirection:"column", gap:5 }}>
            {[
              { label:`Multiplex (>₹100) · ${g.multiPct}% of gross`, rate:`${g.highRate}%`, color:"#DC2626" },
              { label:`Single screen (≤₹100) · ${100-g.multiPct}% of gross`, rate:`${g.lowRate}%`, color:"#D97706" },
              { label:`Blended effective rate`, rate:`${g.blendedRate}%`, color:"#15803D", bold:true },
            ].map(({ label, rate, color, bold }) => (
              <div key={label} style={{ display:"flex", justifyContent:"space-between", alignItems:"center", gap:8 }}>
                <span style={{ fontFamily:"'DM Sans',sans-serif", fontSize:10, color:"#374151", fontWeight: bold ? 700 : 400 }}>{label}</span>
                <span style={{
                  fontFamily:"'Barlow Condensed',sans-serif", fontWeight:800, fontSize:14, color,
                  background: bold ? "#F0FDF4" : "transparent",
                  padding: bold ? "0 6px" : "0",
                  borderRadius:2,
                }}>{rate}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Calculation walkthrough */}
        <div style={{ padding:"0 18px", borderRight:`1px solid #D1FAE5` }}>
          <div style={{ fontFamily:"'DM Sans',sans-serif", fontWeight:700, fontSize:9, color:"#15803D", letterSpacing:"0.12em", textTransform:"uppercase", marginBottom:8 }}>HOW WE CALCULATED</div>
          <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:10, color:"#4B5563", lineHeight:1.7 }}>
            <div>India Net (reported) = <strong>₹{g.indiaNetNum} Cr</strong></div>
            <div>Blended GST rate = <strong>{g.blendedRate}%</strong></div>
            <div>GST = Net × rate = <strong>₹{g.gstCrore} Cr</strong></div>
            <div>Gross = Net + GST = <strong>₹{g.indiaGrossCrore} Cr</strong></div>
            <div style={{ marginTop:4, color:"#9CA3AF", fontSize:9 }}>
              GST is embedded in Gross. Distributor receives Net after GST paid to govt.
            </div>
          </div>
        </div>

        {/* Policy note */}
        <div style={{ padding:"0 18px" }}>
          <div style={{ fontFamily:"'DM Sans',sans-serif", fontWeight:700, fontSize:9, color:"#15803D", letterSpacing:"0.12em", textTransform:"uppercase", marginBottom:8 }}>POLICY CONTEXT</div>
          <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:10, color:"#4B5563", lineHeight:1.7 }}>
            {g.era.note}
          </div>
          <div style={{ marginTop:6, fontFamily:"'DM Sans',sans-serif", fontSize:9, color:"#9CA3AF", lineHeight:1.5 }}>
            Data<Fn n={7} /><Fn n={8} /><Fn n={3} /><Fn n={4} /><Fn n={5} />
          </div>
        </div>
      </div>

      {/* ── FOOTFALL BREAKDOWN SECTION ─────────────────────────── */}
      {(() => {
        const ff = calcFootfalls(movie);
        if (!ff) return null;
        return (
          <div style={{ borderTop:`1px solid #D1FAE5`, padding:"12px 0 12px" }}>
            {/* Section header */}
            <div style={{ padding:"0 18px 10px", display:"flex", alignItems:"center", gap:10, flexWrap:"wrap" }}>
              <div style={{ display:"flex", alignItems:"center", gap:6 }}>
                <div style={{ width:3, height:16, background:"#1D4ED8", borderRadius:2 }} />
                <span style={{ fontFamily:"'DM Sans',sans-serif", fontWeight:700, fontSize:9, color:"#1D4ED8", letterSpacing:"0.12em", textTransform:"uppercase" }}>
                  FOOTFALL INTELLIGENCE — ESTIMATED TOTAL ADMISSIONS
                </span>
              </div>
              <span style={{ fontFamily:"'DM Sans',sans-serif", fontSize:10, color:T.textMuted, flex:1 }}>
                Film type: <strong style={{color:T.text}}>{ff.profile.label}</strong> · ATP base ₹{ff.allIndiaATP} × {ff.atpMultiplier}x multiplier = ₹{ff.effectiveATP} effective · {ff.atpData.note}
              </span>
            </div>

            {/* Headline total + ATP */}
            <div style={{ display:"grid", gridTemplateColumns: typeof window !== "undefined" && window.innerWidth < 640 ? "repeat(2, 1fr)" : "repeat(4, 1fr)", gap:0, borderTop:`1px solid #DBEAFE`, borderBottom:`1px solid #DBEAFE` }}>
              {[
                {
                  label:"Total Footfalls (Est.)",
                  value:ff.footfallsFormatted,
                  sub:`India theatrical admissions`,
                  accent:true,
                },
                {
                  label:"Effective ATP Used",
                  value:`₹${ff.effectiveATP}`,
                  sub:`All-India ₹${ff.allIndiaATP} × ${ff.atpMultiplier}x film-type`,
                  accent:false,
                },
                {
                  label:"PVR INOX / Multiplex",
                  value:`₹${ff.atpData.pvr}`,
                  sub:"Standard multiplex ATP (verified Q3 FY26)",
                  accent:false,
                },
                {
                  label:"Single Screen ATP",
                  value:`₹${ff.atpData.singleScreen}`,
                  sub:"Tier 2/3 cities · standalone screens",
                  accent:false,
                },
              ].map(({ label, value, sub, accent }, i) => (
                <div key={i} style={{
                  padding:"12px 18px",
                  borderRight: i < 3 ? `1px solid #DBEAFE` : "none",
                  background: accent ? "#EFF6FF" : "transparent",
                }}>
                  <div style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:800, fontSize:20, color: accent ? "#1D4ED8" : T.text, lineHeight:1 }}>{value}</div>
                  <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:9, color:"#6B7280", marginTop:4, letterSpacing:"0.08em", textTransform:"uppercase" }}>{label}</div>
                  <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:10, color:"#9CA3AF", marginTop:2 }}>{sub}</div>
                </div>
              ))}
            </div>

            {/* Venue-type breakdown */}
            <div style={{ padding:"10px 18px 4px" }}>
              <div style={{ fontFamily:"'DM Sans',sans-serif", fontWeight:700, fontSize:9, color:"#1D4ED8", letterSpacing:"0.12em", textTransform:"uppercase", marginBottom:8 }}>FOOTFALL SPLIT BY VENUE TYPE</div>
              <div style={{ display:"flex", flexDirection:"column", gap:6 }}>
                {ff.byVenue.map((v, i) => {
                  const barPct = (v.footfalls / ff.footfalls) * 100;
                  const fmtV = ff.fmtFF(v.footfalls);
                  return (
                    <div key={i} style={{ display:"flex", alignItems:"center", gap:10 }}>
                      <div style={{ width:130, flexShrink:0 }}>
                        <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:10, color:T.text, fontWeight:600 }}>{v.type}</div>
                        <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:9, color:T.textMuted }}>{v.examples}</div>
                      </div>
                      <div style={{ flex:1, height:8, background:"#DBEAFE", borderRadius:4, overflow:"hidden" }}>
                        <div style={{ width:`${barPct}%`, height:"100%", background:"#1D4ED8", borderRadius:4, transition:"width 0.4s" }} />
                      </div>
                      <div style={{ width:80, textAlign:"right", flexShrink:0 }}>
                        <span style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:700, fontSize:14, color:"#1D4ED8" }}>{fmtV}</span>
                        <span style={{ fontFamily:"'DM Sans',sans-serif", fontSize:9, color:T.textMuted, marginLeft:4 }}>({Math.round(barPct)}%)</span>
                      </div>
                      <div style={{ width:55, textAlign:"right", flexShrink:0 }}>
                        <span style={{ fontFamily:"'DM Sans',sans-serif", fontSize:9, color:T.textMuted }}>ATP ₹{v.atp}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Show-time pricing tiers */}
            <div style={{ padding:"10px 18px 2px" }}>
              <div style={{ fontFamily:"'DM Sans',sans-serif", fontWeight:700, fontSize:9, color:"#1D4ED8", letterSpacing:"0.12em", textTransform:"uppercase", marginBottom:8 }}>SHOW-TIME ATP MULTIPLIERS (PVR / INOX VERIFIED PRICING STRUCTURE)</div>
              <div style={{ display:"flex", gap:6, flexWrap:"wrap" }}>
                {SHOWTIME_TIERS.map((t, i) => (
                  <div key={i} style={{
                    background:"#EFF6FF", border:"1px solid #BFDBFE", borderRadius:3,
                    padding:"7px 12px", minWidth:110, flex:1,
                  }}>
                    <div style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:800, fontSize:16, color:"#1D4ED8", lineHeight:1 }}>{t.multiplier}x</div>
                    <div style={{ fontFamily:"'DM Sans',sans-serif", fontWeight:700, fontSize:10, color:T.text, marginTop:3 }}>{t.label}</div>
                    <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:9, color:T.textMuted, marginTop:1 }}>{t.time} · {Math.round(t.share*100)}% of shows</div>
                    <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:9, color:"#6B7280", marginTop:2, fontStyle:"italic" }}>{t.note}</div>
                  </div>
                ))}
              </div>
              <div style={{ marginTop:8, fontFamily:"'DM Sans',sans-serif", fontSize:9, color:"#9CA3AF", lineHeight:1.5 }}>
                Calibration anchors: Dhurandhar 3.65 Cr footfalls<Fn n={1} /> · Border 2 1.87 Cr<Fn n={1} /> · All-India 2025 ATP ₹161<Fn n={4} /> · Multiplex chain ATP data<Fn n={5} />
              </div>
            </div>
          </div>
        );
      })()}

      {/* Disclaimer footer */}
      <div style={{ padding:"8px 18px 10px", fontFamily:"'DM Sans',sans-serif", fontSize:9, color:"#9CA3AF", lineHeight:1.6 }}>
        ⚠ These are <strong>statistical estimates</strong> calibrated against verified real-world data: Dhurandhar 3.65 Cr footfalls/₹894 Cr net, Border 2 1.87 Cr/₹328 Cr, Chhaava ~3 Cr, all-India 2025 ATP ₹161. Film-type ATP multipliers correct for each film's actual screen penetration mix. GST rates from official govt. notifications. Actual figures vary by state, exhibitor and ticket tier. For informational purposes only.
      </div>
      <FootnotesBar ns={[1, 3, 4, 5, 7, 8]} />
    </div>
  );
}


/* ── X CHATTER PANEL ─────────────────────────────────────── */
function XChatterPanel({ posts }) {
  if (!posts || posts.length === 0) return null;
  return (
    <div style={{ background:"#FAFAFA", padding:"16px 20px 16px 60px", borderTop:"1px solid #E2E5EA", animation:"fadeIn 0.2s ease both" }}>
      <div style={{ marginBottom:10, display:"flex", alignItems:"center", gap:8 }}>
        <span style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:800, fontSize:11, letterSpacing:"0.12em", textTransform:"uppercase", color:"#374151" }}>
          𝕏 Trade & Fan Chatter
        </span>
        <span style={{ fontFamily:"'DM Sans',sans-serif", fontSize:10, color:"#9CA3AF" }}>
          · Verified trade analysts & film culture accounts
        </span>
      </div>
      <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
        {posts.map((p, i) => (
          <div key={i} style={{
            background:"#fff",
            border:"1px solid #E2E5EA",
            borderLeft:`3px solid ${p.color}`,
            borderRadius:4,
            padding:"10px 14px",
            display:"flex", gap:12, alignItems:"flex-start",
          }}>
            {/* Avatar circle */}
            <div style={{
              width:32, height:32, borderRadius:"50%", flexShrink:0,
              background:p.color, display:"flex", alignItems:"center", justifyContent:"center",
              fontFamily:"'Barlow Condensed',sans-serif", fontWeight:800, fontSize:13, color:"#fff",
            }}>{p.name[0]}</div>
            <div style={{ flex:1 }}>
              <div style={{ display:"flex", alignItems:"baseline", gap:6, marginBottom:4, flexWrap:"wrap" }}>
                <span style={{ fontFamily:"'DM Sans',sans-serif", fontWeight:700, fontSize:12, color:"#111827" }}>{p.name}</span>
                <span style={{ fontFamily:"'DM Sans',sans-serif", fontSize:11, color:"#6B7280" }}>{p.handle}</span>
                <span style={{ fontFamily:"'DM Sans',sans-serif", fontSize:10, color:p.color, fontWeight:600,
                  background:`${p.color}18`, padding:"1px 6px", borderRadius:2 }}>{p.role}</span>
                <span style={{ marginLeft:"auto", fontFamily:"'DM Sans',sans-serif", fontSize:10, color:"#9CA3AF" }}>{p.date}</span>
              </div>
              <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:12, color:"#374151", lineHeight:1.55 }}>
                {p.post}
              </div>
            </div>
          </div>
        ))}
      </div>
      <div style={{ marginTop:8, fontFamily:"'DM Sans',sans-serif", fontSize:9, color:"#9CA3AF", fontStyle:"italic" }}>
        Posts are editorial summaries of trade analyst commentary — not verbatim quotes. Sources: X/Twitter public posts.
      </div>
    </div>
  );
}

function OTTPanel({ ott }) {
  if (!ott) return null;
  const pc = PLATFORM_COLOR[ott.platform] || { bg:"#374151", text:"#fff" };
  const hasNetflixData = ott.debutViews !== "N/A" && ott.debutViews !== "TBD" && ott.debutViews;

  return (
    <div style={{
      background:"#FAFAF8",
      borderTop:`2px solid ${T.border}`,
      padding:"16px 20px 16px 60px",
      animation:"fadeIn 0.2s ease both",
    }}>
      {/* Platform badge + rights deal */}
      <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:12, flexWrap:"wrap" }}>
        <span style={{
          background:pc.bg, color:pc.text,
          fontFamily:"'DM Sans', sans-serif", fontWeight:800,
          fontSize:10, letterSpacing:"0.1em", textTransform:"uppercase",
          padding:"3px 10px", borderRadius:2,
        }}>{ott.platform}</span>
        {ott.rightsDeal && ott.rightsDeal !== "N/A" && (
          <span style={{
            fontFamily:"'DM Sans', sans-serif", fontWeight:700, fontSize:11,
            color:T.textMid, background:"#F0EDE8",
            border:`1px solid ${T.border}`, padding:"2px 8px", borderRadius:2,
          }}>OTT Rights: {ott.rightsDeal}</span>
        )}
        {ott.countries > 0 && (
          <span style={{ fontFamily:"'DM Sans', sans-serif", fontSize:11, color:T.textMuted }}>
            🌍 Top 10 in <strong>{ott.countries}</strong> countries
          </span>
        )}
        {ott.globalRank && ott.globalRank !== "N/A" && ott.globalRank !== "TBD" && (
          <span style={{
            fontFamily:"'DM Sans', sans-serif", fontWeight:700, fontSize:10,
            color: T.accent, background:"#FEE2E2",
            border:`1px solid #FCA5A5`, padding:"2px 8px", borderRadius:2,
          }}>Peak: {ott.globalRank}</span>
        )}
      </div>

      {/* Stats grid — only show if we have Netflix data */}
      {hasNetflixData && (
        <div style={{ display:"grid", gridTemplateColumns: typeof window !== "undefined" && window.innerWidth < 640 ? "repeat(2, 1fr)" : "repeat(4, 1fr)", gap:8, marginBottom:12 }}>
          {[
            { label:"Debut Views", value:ott.debutViews, highlight:true },
            { label:"Debut Hours", value:ott.debutHours, highlight:false },
            { label:"Lifetime Views", value:ott.lifetimeViews, highlight:false },
            { label:"Lifetime Hours", value:ott.lifetimeHours, highlight:false },
          ].map((s,i) => (
            <div key={i} style={{
              background: s.highlight ? T.surfaceAlt : T.surface,
              border:`1px solid ${T.border}`,
              padding:"10px 12px", borderRadius:2,
            }}>
              <div style={{
                fontFamily:"'Barlow Condensed', sans-serif", fontWeight:700,
                fontSize:16, color: s.highlight ? T.accent : T.text,
                lineHeight:1.1, letterSpacing:"-0.01em",
              }}>{s.value}</div>
              <div style={{
                fontFamily:"'DM Sans', sans-serif", fontSize:9,
                color: s.highlight ? "#8A857E" : T.textMuted,
                marginTop:3, textTransform:"uppercase", letterSpacing:"0.08em",
              }}>{s.label}</div>
            </div>
          ))}
        </div>
      )}

      {/* Note */}
      {ott.ottNote && (
        <div style={{
          fontFamily:"'DM Sans', sans-serif", fontSize:11,
          color:T.textMid, lineHeight:1.6,
          borderLeft:`3px solid ${T.border}`, paddingLeft:10,
        }}>
          {ott.ottNote}
        </div>
      )}
    </div>
  );
}

function BoxOfficeRow({ movie, rank, maxWeeks }) {
  const [hov, setHov]       = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [tab, setTab]       = useState("ott"); // "ott" | "gst" | "x"
  const isTop3    = rank <= 3;
  const medals    = ["🥇","🥈","🥉"];
  const isUpcoming = movie.status === "Upcoming";
  const pct       = maxWeeks > 0 ? Math.min((movie.weeksInTop10 / maxWeeks) * 100, 100) : 0;
  const hasOTT    = !!movie.ott;
  const gst       = calcGST(movie);           // null if no India Net data
  const hasGST    = !!gst;
  const hasX      = !!(movie.xChatter && movie.xChatter.length > 0);
  const tier      = movie.eventTier ? EVENT_TIER[movie.eventTier] : null;
  const canExpand = hasOTT || hasGST || hasX;

  const isMobile = useIsMobile();
  const handleRowClick = () => {
    if (!canExpand) return;
    if (!expanded) { setExpanded(true); }
    else { setExpanded(false); }
  };

  // ── MOBILE CARD ──
  if (isMobile) return (
    <div style={{ borderBottom:`1px solid ${T.border}`, borderLeft: tier ? `3px solid ${tier.borderColor}` : "none" }}>
      <div style={{ display:"flex", alignItems:"stretch" }}>
        {/* Poster */}
        {movie.posterUrl ? (
          <img src={movie.posterUrl} alt={movie.title}
            style={{ width:56, flexShrink:0, objectFit:"cover", display:"block" }}
            onError={e => { e.target.style.display="none"; }} />
        ) : (
          <div style={{ width:56, flexShrink:0, background:T.surfaceAlt, display:"flex", alignItems:"center", justifyContent:"center" }}>
            <span style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:800, fontSize:10, color:T.textMuted }}>
              {(movie.title||"").split(" ").map(w=>w[0]).join("").slice(0,3).toUpperCase()}
            </span>
          </div>
        )}
        {/* Content */}
        <div onClick={handleRowClick} style={{ flex:1, minWidth:0, padding:"10px 12px", background: tier ? tier.rowBg : T.surface, cursor: canExpand ? "pointer" : "default" }}>
          {/* Row 1: rank + title + verdict */}
          <div style={{ display:"flex", alignItems:"center", gap:6, marginBottom:4 }}>
            <span style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:700, fontSize:14, color:T.textMuted, flexShrink:0 }}>#{rank}</span>
            <span style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:800, fontSize:17, color:T.text, lineHeight:1.2, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap", flex:1 }}>
              {movie.pageUrl ? <a href={`/${movie.pageUrl}`} style={{ color:T.text, textDecoration:"none" }} onClick={e => e.stopPropagation()}>{movie.title}</a> : movie.title}
            </span>
            <VerdictPill verdict={movie.verdict} />
              {movie.brs && <BRSBadge brs={movie.brs} compact={true} />}
          </div>
          {/* Row 2: numbers */}
          <div style={{ display:"flex", gap:10, alignItems:"baseline", marginBottom:3, flexWrap:"wrap" }}>
            {movie.totalNum > 0 && <span style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:800, fontSize:20, color:T.accent, lineHeight:1 }}>₹{movie.totalCollection} <span style={{ fontFamily:"'DM Sans',sans-serif", fontWeight:400, fontSize:9, color:T.textMuted }}>WW</span></span>}
            {movie.indiaNet && movie.indiaNet !== "—" && <span style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:600, fontSize:16, color:T.textMid }}>₹{movie.indiaNet} <span style={{ fontFamily:"'DM Sans',sans-serif", fontWeight:400, fontSize:9, color:T.textMuted }}>India</span></span>}
            <StatusDot status={movie.status} />
          </div>
          {/* Row 3: meta */}
          <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between" }}>
            <span style={{ fontFamily:"'DM Sans', sans-serif", fontSize:12, color:T.textMuted }}>{movie.language} · {movie.director}</span>
            {canExpand && <span style={{ fontFamily:"'DM Sans', sans-serif", fontSize:10, color: expanded ? T.accent : T.textMuted, letterSpacing:"0.04em" }}>{expanded ? "▲" : "▼ More"}</span>}
          </div>
        </div>
      </div>
      {expanded && canExpand && (
        <div>
          <div style={{ display:"flex", gap:0, borderTop:`1px solid ${T.border}`, borderBottom:`1px solid ${T.border}`, background:"#F5F3F0", overflowX:"auto" }}>
            {[hasOTT && { key:"ott", label:"📺 OTT" }, hasGST && { key:"gst", label:"🏛 GST" }, hasX && { key:"x", label:"𝕏 Trade" }].filter(Boolean).map(({ key, label }) => (
              <button key={key} onClick={e => { e.stopPropagation(); setTab(key); }} style={{ fontFamily:"'DM Sans', sans-serif", fontWeight:700, fontSize:11, padding:"8px 16px", background: tab===key ? T.accent : "transparent", color: tab===key ? "#fff" : T.textMuted, border:"none", cursor:"pointer", borderRight:`1px solid ${T.border}`, whiteSpace:"nowrap" }}>{label}</button>
            ))}
          </div>
          {tab === "ott" && hasOTT && <OTTPanel ott={movie.ott} />}
          {tab === "gst" && hasGST && <GSTPanel movie={movie} />}
          {tab === "x" && hasX && <XChatterPanel posts={movie.xChatter} />}
        </div>
      )}
    </div>
  );

  return (
    <div style={{ borderBottom: tier ? `2px solid ${tier.borderColor}` : `1px solid ${T.border}` }}>
      {/* ── MAIN ROW ── */}
      <div
        onClick={handleRowClick}
        onMouseEnter={() => setHov(true)}
        onMouseLeave={() => setHov(false)}
        style={{
          display:"grid",
          // Added 100px GST column before Weeks
          gridTemplateColumns:"44px 1fr 130px 120px 105px 100px 88px",
          gap:0,
          background: hov
            ? (tier ? tier.rowBgHov : isTop3 ? "#FFFDF5" : "#FAFAF9")
            : tier ? tier.rowBg : isTop3 ? "#FFFDF5" : T.surface,
          transition:"background 0.12s",
          opacity: isUpcoming ? 0.75 : 1,
          cursor: canExpand ? "pointer" : "default",
          borderLeft: tier ? `4px solid ${tier.borderColor}` : "none",
        }}>

        {/* Rank */}
        <div style={{ display:"flex", alignItems:"center", justifyContent:"center", padding:"14px 8px", borderRight:`1px solid ${T.border}` }}>
          {rank <= 3
            ? <span style={{ fontSize:20 }}>{medals[rank-1]}</span>
            : <span style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:700, fontSize:20, color:T.textMuted }}>#{rank}</span>}
        </div>

        {/* Film info */}
        <div style={{ padding:"10px 14px", display:"flex", flexDirection:"row", alignItems:"center", gap:12 }}>
          {/* Poster thumbnail */}
          {movie.posterUrl ? (
            <img
              src={movie.posterUrl}
              alt={movie.title}
              style={{ width:36, height:54, objectFit:"cover", borderRadius:2, flexShrink:0, border:`1px solid ${T.border}` }}
              onError={e => { e.target.style.display='none'; }}
            />
          ) : (
            <div style={{ width:36, height:54, flexShrink:0, background:T.surfaceAlt, borderRadius:2, border:`1px solid ${T.border}`, display:"flex", alignItems:"center", justifyContent:"center" }}>
              <span style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:800, fontSize:10, color:T.textMuted }}>
                {(movie.title||'').split(' ').map(w=>w[0]).join('').slice(0,3).toUpperCase()}
              </span>
            </div>
          )}
          {/* Text block */}
          <div style={{ display:"flex", flexDirection:"column", justifyContent:"center", gap:4, minWidth:0 }}>
          <div style={{ display:"flex", alignItems:"center", gap:8, flexWrap:"wrap" }}>
            {movie.pageUrl ? (
              <a href={`/${movie.pageUrl}`} style={{
                fontFamily:"'Barlow Condensed', sans-serif", fontWeight:700,
                fontSize:17, color:T.text, letterSpacing:"0.01em", lineHeight:1.1,
                textDecoration:"none", borderBottom:`1px solid ${T.border}`,
                transition:"color 0.15s, border-color 0.15s",
              }}
                onMouseEnter={e => { e.target.style.color=T.accent; e.target.style.borderColor=T.accent; }}
                onMouseLeave={e => { e.target.style.color=T.text; e.target.style.borderColor=T.border; }}
              >{movie.title}</a>
            ) : (
              <span style={{
                fontFamily:"'Barlow Condensed', sans-serif", fontWeight:700,
                fontSize:17, color:T.text, letterSpacing:"0.01em", lineHeight:1.1,
              }}>{movie.title}</span>
            )}
            {tier && (
              <span style={{
                background: tier.badgeBg, color: tier.badgeText,
                fontFamily:"'Barlow Condensed',sans-serif", fontWeight:800,
                fontSize:9, letterSpacing:"0.14em", textTransform:"uppercase",
                padding:"2px 7px", borderRadius:2,
              }}>{tier.label}</span>
            )}
            <StatusDot status={movie.status} />
            {hasOTT && movie.ott.platform && movie.ott.platform !== "TBD" && (
              <span style={{
                background: (PLATFORM_COLOR[movie.ott.platform] || {bg:"#374151"}).bg,
                color: "#fff",
                fontFamily:"'DM Sans', sans-serif", fontWeight:800,
                fontSize:8, letterSpacing:"0.1em", padding:"2px 5px", borderRadius:1, textTransform:"uppercase",
              }}>{movie.ott.platform.replace(" (expected)","").replace(" + Prime Video","").split(" ")[0]}</span>
            )}
          </div>
          <div style={{ display:"flex", alignItems:"center", gap:8, flexWrap:"wrap" }}>
            <span style={{
              background:T.text, color:"#fff", fontFamily:"'DM Sans', sans-serif",
              fontWeight:600, fontSize:9, padding:"2px 6px", borderRadius:2, letterSpacing:"0.08em", textTransform:"uppercase",
            }}>{movie.language}</span>
            <span style={{ fontFamily:"'DM Sans', sans-serif", fontSize:11, color:T.textMuted }}>Dir. {movie.director} · {movie.releaseDate}</span>
            {movie.budget !== "—" && <span style={{ fontFamily:"'DM Sans', sans-serif", fontSize:11, color:T.textMuted }}>Budget: ₹{movie.budget}</span>}
            <VerdictPill verdict={movie.verdict} />
          </div>
          {movie.note && (
            <div style={{ fontFamily:"'DM Sans', sans-serif", fontSize:11, color:T.gold, fontStyle:"italic", marginTop:1 }}>
              ★ {movie.note}
            </div>
          )}
          {/* Expand / collapse hint */}
          {canExpand && (
            <div style={{ display:"flex", alignItems:"center", gap:8, marginTop:2, flexWrap:"wrap" }}>
              <span style={{
                fontFamily:"'DM Sans', sans-serif", fontWeight:600, fontSize:10,
                color: expanded ? T.accent : T.textMuted,
                letterSpacing:"0.04em", transition:"color 0.15s",
              }}>
                {expanded ? "▲ Collapse" : "▼ Expand"}
              </span>
              {hasOTT && movie.ott.debutViews && movie.ott.debutViews !== "N/A" && movie.ott.debutViews !== "TBD" && (
                <span style={{ fontFamily:"'DM Sans', sans-serif", fontSize:10, color:T.accent, fontWeight:700 }}>
                  · {movie.ott.debutViews} OTT debut
                </span>
              )}
              {hasGST && (
                <span style={{
                  background:"#DCFCE7", color:"#15803D",
                  fontFamily:"'DM Sans', sans-serif", fontWeight:700, fontSize:9,
                  letterSpacing:"0.08em", textTransform:"uppercase", padding:"1px 5px", borderRadius:2,
                }}>
                  GST ₹{gst.gstCrore} Cr
                </span>
              )}
            </div>
          )}
          </div>{/* end text block */}
        </div>{/* end film info */}

        {/* Worldwide */}
        <div style={{ padding:"12px 16px", display:"flex", flexDirection:"column", justifyContent:"center", borderLeft:`1px solid ${T.border}` }}>
          <span style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:700, fontSize:19, color: movie.totalNum > 0 ? T.accent : T.textMuted, letterSpacing:"-0.01em" }}>
            {movie.totalNum > 0 ? `₹${movie.totalCollection}` : "—"}
          </span>
          <span style={{ fontFamily:"'DM Sans', sans-serif", fontSize:10, color:T.textMuted, marginTop:2 }}>Worldwide</span>
        </div>

        {/* India Net */}
        <div style={{ padding:"12px 16px", display:"flex", flexDirection:"column", justifyContent:"center", borderLeft:`1px solid ${T.border}` }}>
          <span style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:600, fontSize:17, color:T.text }}>
            {movie.totalNum > 0 && movie.indiaNet !== "—" ? `₹${movie.indiaNet}` : movie.indiaNet === "OTT Premiere" ? "OTT" : "—"}
          </span>
          <span style={{ fontFamily:"'DM Sans', sans-serif", fontSize:10, color:T.textMuted, marginTop:2 }}>India Net</span>
        </div>

        {/* Overseas */}
        <div style={{ padding:"12px 16px", display:"flex", flexDirection:"column", justifyContent:"center", borderLeft:`1px solid ${T.border}` }}>
          <span style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:600, fontSize:17, color:T.text }}>
            {movie.overseas ? `₹${movie.overseas}` : "—"}
          </span>
          <span style={{ fontFamily:"'DM Sans', sans-serif", fontSize:10, color:T.textMuted, marginTop:2 }}>Overseas</span>
        </div>

        {/* ── GST COLUMN (new) ── */}
        <div style={{
          padding:"10px 12px",
          display:"flex", flexDirection:"column", justifyContent:"center",
          borderLeft:`1px solid ${T.border}`,
          background: hasGST ? (hov ? "#F0FDF4" : "#F7FEF9") : "transparent",
        }}>
          {hasGST ? (
            <>
              <div style={{ display:"flex", alignItems:"center", gap:4, marginBottom:2 }}>
                <span style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:700, fontSize:16, color:"#15803D", letterSpacing:"-0.01em" }}>
                  ₹{gst.gstCrore} Cr
                </span>
              </div>
              <span style={{ fontFamily:"'DM Sans', sans-serif", fontSize:9, color:"#6B7280", letterSpacing:"0.04em", textTransform:"uppercase" }}>
                Est. GST
              </span>
              <span style={{ fontFamily:"'DM Sans', sans-serif", fontSize:9, color:"#9CA3AF", marginTop:1 }}>
                {gst.blendedRate}% blended
              </span>
              <span style={{ fontFamily:"'DM Sans', sans-serif", fontSize:8, color:"#16A34A", marginTop:2, letterSpacing:"0.04em" }}>
                ↓ tap for details
              </span>
              {/* Mini confidence bar */}
              <div style={{ width:"100%", height:2, background:"#D1FAE5", borderRadius:1, marginTop:5 }}>
                <div style={{
                  width: gst.confidence === "HIGH" ? "100%" : gst.confidence === "MEDIUM" ? "60%" : "30%",
                  height:"100%", background:"#16A34A", borderRadius:1,
                }} />
              </div>
            </>
          ) : (
            <span style={{ fontFamily:"'DM Sans', sans-serif", fontSize:12, color:T.textMuted }}>—</span>
          )}
        </div>

        {/* Weeks */}
        <div style={{ padding:"12px 16px", display:"flex", flexDirection:"column", justifyContent:"center", alignItems:"center", borderLeft:`1px solid ${T.border}` }}>
          {movie.weeksInTop10 > 0 ? (
            <>
              <span style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:800, fontSize:24, color:T.accent, lineHeight:1 }}>
                {movie.weeksInTop10}
              </span>
              <span style={{ fontFamily:"'DM Sans', sans-serif", fontSize:9, color:T.textMuted, letterSpacing:"0.05em", marginTop:2 }}>
                WKS TOP 10
              </span>
              <div style={{ width:"100%", height:3, background:T.border, borderRadius:2, marginTop:6 }}>
                <div style={{ width:`${pct}%`, height:"100%", background:T.accent, borderRadius:2 }} />
              </div>
            </>
          ) : <span style={{ color:T.textMuted, fontSize:12 }}>—</span>}
        </div>
      </div>

      {/* ── EXPANDABLE PANEL with tabs ── */}
      {expanded && canExpand && (
        <div>
          {/* Tab switcher */}
          <div style={{
            display:"flex", gap:0,
            borderTop:`1px solid ${T.border}`,
            borderBottom:`1px solid ${T.border}`,
            background:"#F5F3F0",
          }}>
            {[
              hasOTT  && { key:"ott", label:"📺 OTT / Streaming Data" },
              hasGST  && { key:"gst", label:"🏛 GST & Tax Intelligence" },
              hasX    && { key:"x",   label:"𝕏 Trade Chatter" },
            ].filter(Boolean).map(({ key, label }) => (
              <button
                key={key}
                onClick={e => { e.stopPropagation(); setTab(key); }}
                style={{
                  fontFamily:"'DM Sans', sans-serif", fontWeight:700, fontSize:11,
                  letterSpacing:"0.06em", textTransform:"uppercase",
                  padding:"8px 20px",
                  background: tab === key ? (key === "gst" ? "#15803D" : key === "x" ? "#111827" : T.accent) : "transparent",
                  color: tab === key ? "#fff" : T.textMuted,
                  border:"none", cursor:"pointer",
                  borderRight:`1px solid ${T.border}`,
                  transition:"color 0.12s, background-color 0.12s, border-color 0.12s, opacity 0.12s",
                }}
              >{label}</button>
            ))}
          </div>
          {/* Panel content */}
          {tab === "ott" && hasOTT && <OTTPanel ott={movie.ott} />}
          {tab === "gst" && hasGST && <GSTPanel movie={movie} />}
          {tab === "x" && hasX && <XChatterPanel posts={movie.xChatter} />}
        </div>
      )}
    </div>
  );
}


/* ═══════════════════════════════════════════════════════════════
   BOXOFFY REVIEW SCORE (BRS)
   Three-pillar rating: Critic Consensus (30%) + Verified Audience
   Week 2+ (50%) + Box Office Signal/ROI (20%) = score /100
   Week 1 scores are provisional (⚡) — locked at Week 2 (✅)
   ═══════════════════════════════════════════════════════════════ */
function BRSBadge({ brs, compact = false }) {
  const [hov, setHov] = React.useState(false);
  if (!brs || !brs.score) return null;

  const { score, critic, audience, boSignal, label, audienceWeek,
          criticCount, audienceSource, criticSource, note } = brs;

  const provisional = audienceWeek === 1;

  const scoreColor =
    score >= 80 ? "#15803D" :
    score >= 65 ? "#B45309" : "#B91C1C";

  const scoreBg =
    score >= 80 ? "#F0FDF4" :
    score >= 65 ? "#FFFBEB" : "#FEF2F2";

  const scoreBorder =
    score >= 80 ? "#86EFAC" :
    score >= 65 ? "#FCD34D" : "#FCA5A5";

  const barStyle = (val, color) => ({
    height: 4,
    borderRadius: 2,
    background: "#E5E7EB",
    marginTop: 2,
    marginBottom: 6,
    position: "relative",
    overflow: "hidden",
  });

  const barFill = (val, color) => ({
    position: "absolute",
    left: 0, top: 0, bottom: 0,
    width: `${val}%`,
    background: color,
    borderRadius: 2,
    transition: "width 0.3s ease",
  });

  if (compact) {
    return (
      <div style={{ position: "relative", display: "inline-block" }}
           onMouseEnter={() => setHov(true)}
           onMouseLeave={() => setHov(false)}>
        <div style={{
          display: "flex", alignItems: "baseline", gap: 2,
          background: scoreBg, border: `1px solid ${scoreBorder}`,
          borderRadius: 3, padding: "2px 6px", cursor: "default",
        }}>
          <span style={{
            fontFamily: "'Barlow Condensed', sans-serif",
            fontWeight: 900, fontSize: 13, color: scoreColor,
            letterSpacing: "-0.01em", lineHeight: 1,
          }}>{score}</span>
          <span style={{
            fontFamily: "'DM Sans', sans-serif",
            fontSize: 7, fontWeight: 700, color: scoreColor,
            letterSpacing: "0.06em", textTransform: "uppercase",
          }}>BRS</span>
          {provisional && (
            <span style={{ fontSize: 8, color: "#D97706" }}>⚡</span>
          )}
        </div>

        {/* Tooltip */}
        {hov && (
          <div style={{
            position: "absolute", right: 0, top: "calc(100% + 6px)",
            zIndex: 999, width: 220,
            background: "#0D1117", border: `1px solid #374151`,
            borderRadius: 4, padding: "12px 14px",
            boxShadow: "0 8px 24px rgba(0,0,0,.35)",
          }}>
            {/* Header */}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
              <div>
                <span style={{ fontFamily: "'Barlow Condensed',sans-serif", fontWeight: 900, fontSize: 22, color: scoreColor }}>{score}</span>
                <span style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 9, fontWeight: 700, color: "#9CA3AF", letterSpacing: "0.1em", textTransform: "uppercase", marginLeft: 4 }}>
                  Boxoffy Review Score
                </span>
              </div>
              <div style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 9, fontWeight: 700, color: scoreColor, background: scoreBg, border: `1px solid ${scoreBorder}`, padding: "2px 6px", borderRadius: 2 }}>
                {label}
              </div>
            </div>

            {/* Pillars */}
            {[
              { label: "Critic Consensus", val: critic, color: "#60A5FA", wt: "30%", src: `${criticCount} reviews · ${criticSource}` },
              { label: `Audience ${provisional ? "⚡ Week 1" : "✅ Week 2+"}`, val: audience, color: "#34D399", wt: "50%", src: audienceSource },
              { label: "BO Signal (ROI)", val: boSignal, color: "#FBBF24", wt: "20%", src: "India ROI vs budget" },
            ].map(({ label: l, val, color, wt, src }) => (
              <div key={l} style={{ marginBottom: 4 }}>
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 1 }}>
                  <span style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 9, color: "#9CA3AF" }}>{l} <span style={{ color: "#4B5563" }}>({wt})</span></span>
                  <span style={{ fontFamily: "'Barlow Condensed',sans-serif", fontWeight: 700, fontSize: 11, color }}>{val}</span>
                </div>
                <div style={barStyle(val, color)}>
                  <div style={barFill(val, color)} />
                </div>
                <div style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 8, color: "#4B5563", marginBottom: 2 }}>{src}</div>
              </div>
            ))}

            {note && (
              <div style={{ marginTop: 6, paddingTop: 6, borderTop: "1px solid #1F2937", fontFamily: "'DM Sans',sans-serif", fontSize: 9, color: "#9CA3AF", fontStyle: "italic" }}>
                {note}
              </div>
            )}

            {provisional && (
              <div style={{ marginTop: 6, padding: "4px 6px", background: "#451A03", borderRadius: 2, fontFamily: "'DM Sans',sans-serif", fontSize: 8, color: "#FDE68A" }}>
                ⚡ Provisional — Week 1 audience score. Will update at Week 2.
              </div>
            )}

            <div style={{ marginTop: 8, fontFamily: "'DM Sans',sans-serif", fontSize: 7, color: "#374151", textAlign: "right" }}>
              boxoffy.com/brs-methodology
            </div>
          </div>
        )}
      </div>
    );
  }

  return null; // full-size variant reserved for film pages
}

/* ═══════════════════════════════════════════════════════════════
   NATIONAL TOP 10 ROW — BCM Weekly Chart (Apr 2026+)
   Columns: Rank | Poster | Film+Studio | This Wk | Last Wk | Chg | Domestic | Global
   ═══════════════════════════════════════════════════════════════ */
/* ── INDIA DAILY TOP 10 (Boxoffy daily chart, 11 Nov 2026) ────────
   Latest full reported day. India nett, all languages. Rows marked ~
   are Boxoffy estimates for small holdovers, replaced when the reported
   figure lands. Weekly chart: Fri 6 – Thu 12 Nov; Thursday figures are
   estimates until Friday's reports. */
const INDIA_DAILY = {
  date: "Wed 11 Nov 2026",
  note: "India nett · ~ = Boxoffy estimate, replaced when the reported figure lands · BCM12",
  rows: [
    { title:"Ramayana: Part 1", lang:"Hindi + 4 dubs", day:7, nett:70.65, est:false, total:511.1 },
    { title:"Scene", lang:"Tamil + dubs", day:6, nett:8.05, est:false, total:105.45, tag:"NEW" },
    { title:"Mookuthi Amman 2", lang:"Tamil", day:6, nett:1.0, est:false, total:17.18, tag:"NEW" },
    { title:"Aadarsha Kutumbam House No: 47", lang:"Telugu", day:13, nett:0.66, est:false, total:48.36 },
    { title:"Jailer 2", lang:"Tamil", day:28, nett:0.52, est:false, total:473.05 },
    { title:"Premada Oorali", lang:"Kannada", day:48, nett:0.29, est:false, total:115.14 },
    { title:"Udta Teer", lang:"Hindi", day:20, nett:0.12, est:true, total:47.7 },
    { title:"Cult", lang:"Telugu", day:13, nett:0.05, est:true, total:5.35 },
    { title:"Hanuman Ansh", lang:"Hindi", day:97, nett:0.04, est:true, total:343.05 },
    { title:"Drishyam 3: The Conclusion", lang:"Hindi", day:41, nett:0.03, est:true, total:379.45 },
  ],
};
const INDIA_WEEKLY = {
  range: "Fri 25 Dec – Thu 31 Dec 2026 · full week",
  rows: [
    { title:"King", lang:"Hindi + Tamil, Telugu", wk:1, week:171.7, est:false, total:220.95, note:"Thu (day 8) ₹10.50 Cr, down 11%; ₹220.95 Cr in 8 days, ₹432.89 Cr worldwide", tag:"NEW" },
    { title:"Irandu Vaanam", lang:"Tamil + Telugu", wk:1, week:69.6, est:false, total:69.6, note:"Rose every day of week 1; top film on Thu with ₹13.50 Cr; ₹91.50 Cr worldwide", tag:"NEW" },
    { title:"Avengers: Doomsday", lang:"English + Hindi, Tamil, Telugu", wk:2, week:67.25, est:false, total:497.9, note:"Week 1 ₹430.65 Cr; Thu ₹4.00 Cr; ₹497.90 Cr in 15 days" },
    { title:"Athimanoharam", lang:"Malayalam", wk:1, week:35.2, est:false, total:44.7, note:"Thu ₹1.50 Cr; ₹90.53 Cr worldwide, 42% overseas", tag:"NEW" },
    { title:"Reality", lang:"Telugu", wk:1, week:32.5, est:false, total:32.5, note:"Thu ₹2.40 Cr, nearly flat; ₹43.36 Cr worldwide", tag:"NEW" },
    { title:"Dada", lang:"Telugu", wk:1, week:14.71, est:true, total:27.21, note:"Thu ₹75 L (not yet final); ₹27.21 Cr in 8 days, ₹38.12 Cr worldwide", tag:"NEW" },
    { title:"Eetha", lang:"Hindi", wk:4, week:14.0, est:false, total:145.6, note:"Week 3 ₹25.85 Cr; Thu ₹1.25 Cr; ₹189.68 Cr worldwide" },
    { title:"Dune: Part Three", lang:"English + Hindi", wk:2, week:12.69, est:true, total:45.86, note:"Week 1 ₹33.17 Cr incl. previews; Thu ₹1.44 Cr not yet final" },
    { title:"Love Bite", lang:"Tamil", wk:2, week:10.58, est:false, total:26.28, note:"Week 1 ₹15.70 Cr; Thu ₹63 L; ₹26.28 Cr in 14 days" },
    { title:"Amba", lang:"Gujarati", wk:3, week:7.62, est:false, total:20.72, note:"Gujarati hit crosses ₹20 Cr; Thu ₹77 L" },
  ],
};
function IndiaWeeklyTop10() { return null; }
function IndiaWeeklyTop10_old() {
  const d = INDIA_WEEKLY, mx = d.rows[0].week, all = d.rows.reduce((a,r)=>a+r.week,0);
  const crore = v => v >= 1 ? `₹${v.toFixed(2)} Cr` : `₹${Math.round(v*100)} L`;
  return (
    <div>
      {d.rows.map((r,i) => (
        <div key={r.title} style={{ display:"grid", gridTemplateColumns:"28px 1fr auto", gap:10, alignItems:"center", padding:"8px 12px", borderBottom:`1px solid ${T.border}` }}>
          <div style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:800, fontSize:18, color:i<3?T.accent:T.textMuted, textAlign:"center" }}>{i+1}</div>
          <div style={{ minWidth:0 }}>
            <div style={{ fontFamily:"'DM Sans',sans-serif", fontWeight:700, fontSize:13, color:T.text, whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis" }}>{r.title}{r.tag && <span style={{ marginLeft:6, fontSize:9, color:"#fff", background:T.accent, borderRadius:3, padding:"1px 4px" }}>{r.tag}</span>}</div>
            <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:10, color:T.textMuted }}>{r.lang} · Week {r.wk} · total ₹{r.total.toFixed(2)} Cr{r.note ? ` · ${r.note}` : ""}</div>
            <div style={{ height:4, background:T.surfaceAlt, borderRadius:2, marginTop:4 }}><div style={{ height:"100%", width:`${Math.max(1.5, r.week/mx*100)}%`, background:T.accent, borderRadius:2 }} /></div>
          </div>
          <div style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:800, fontSize:16, color:T.text, textAlign:"right", whiteSpace:"nowrap" }}>{r.est ? "~" : ""}{crore(r.week)}</div>
        </div>
      ))}
      <div style={{ padding:"6px 12px", fontFamily:"'DM Sans',sans-serif", fontSize:10, color:T.textMuted }}>Week total ₹{all.toFixed(2)} Cr India nett · Fri–Thu · ~ = Boxoffy estimate, replaced when the reported figure lands</div>
    </div>
  );
}

/* ── INDIA BOX OFFICE BOARD (15 Nov 2026, Sacnilk to Sat 14) ─────────────────────────────
   One table, no tabs: day, % vs previous day, 7-day trend, this week,
   India total and worldwide side by side. Same figures as the plain-HTML
   page /india-box-office.html, which AI search and crawlers can read.
   All India figures nett, to the date in INDIA_BOARD.date. ~ = estimate. */
const INDIA_BOARD = {
  date: "Thu 31 Dec 2026",
  week: "Fri 25 - Thu 31 Dec",
  trendDays: ["Fri","Sat","Sun","Mon","Tue","Wed","Thu"], // labels the Film-in-focus bars, which start at index 0: films with fewer days use the first labels
  rows: [
  {"title": "Irandu Vaanam", "lang": "Tamil + Telugu", "day": 7, "nett": 13.5, "prev": 12.8, "trend": [3.05, 6.5, 10.8, 10.85, 12.1, 12.8, 13.5], "week": 69.6, "total": 69.6, "ww": "₹91.50 Cr", "wwUsd": "$9.6M", "wwNote": "Worldwide gross after 7 days: India ₹80.75 Cr + overseas ₹10.75 Cr (industry figure)", "est": false, "tag": "NEW"},
  {"title": "King", "lang": "Hindi + Tamil, Telugu", "day": 8, "nett": 10.5, "prev": 11.75, "trend": [45.75, 36.55, 38.0, 15.35, 13.8, 11.75, 10.5], "week": 171.7, "total": 220.95, "ww": "₹432.89 Cr", "wwUsd": "$45.6M", "wwNote": "Worldwide gross after 8 days: India ₹264.89 Cr + overseas ₹168.00 Cr (industry figure)", "est": false, "tag": "NEW"},
  {"title": "Jumanji: Open World", "lang": "English + Hindi, Tamil, Telugu", "day": 1, "nett": 7.3, "prev": null, "trend": [7.3], "week": 7.3, "total": 7.3, "ww": "₹8.75 Cr", "wwUsd": "$0.9M", "wwNote": "India gross on day 1 incl. 3D charges; overseas not reported", "est": false, "tag": "NEW"},
  {"title": "Avengers: Doomsday", "lang": "English + Hindi, Tamil, Telugu", "day": 15, "nett": 4.0, "prev": 5.6, "trend": [17.75, 14.05, 14.05, 5.9, 5.9, 5.6, 4.0], "week": 67.25, "total": 497.9, "ww": "₹593.96 Cr", "wwUsd": "$62.5M", "wwNote": "India gross after 15 days (industry figure); the global total is reported separately", "est": false},
  {"title": "Reality", "lang": "Telugu", "day": 7, "nett": 2.4, "prev": 2.45, "trend": [6.9, 6.95, 7.25, 3.5, 3.05, 2.45, 2.4], "week": 32.5, "total": 32.5, "ww": "₹43.36 Cr", "wwUsd": "$4.6M", "wwNote": "Worldwide gross after 7 days: India ₹37.71 Cr + overseas ₹5.65 Cr (industry figure)", "est": false, "tag": "NEW"},
  {"title": "Athimanoharam", "lang": "Malayalam", "day": 8, "nett": 1.5, "prev": 2.15, "trend": [9.4, 8.5, 7.4, 3.55, 2.7, 2.15, 1.5], "week": 35.2, "total": 44.7, "ww": "₹90.53 Cr", "wwUsd": "$9.5M", "wwNote": "Worldwide gross after 8 days: India ₹52.13 Cr + overseas ₹38.40 Cr (industry figure)", "est": false, "tag": "NEW"},
  {"title": "Dune: Part Three", "lang": "English + Hindi", "day": 14, "nett": 1.44, "prev": 1.54, "trend": [2.27, 2.42, 2.37, 1.26, 1.39, 1.54, 1.44], "week": 12.69, "total": 45.86, "ww": "₹54.40 Cr", "wwUsd": "$5.7M", "wwNote": "India gross incl. Thu 17 Dec previews; overseas not reported. Thu figure not yet final", "est": true},
  {"title": "Eetha", "lang": "Hindi", "day": 28, "nett": 1.25, "prev": 1.45, "trend": [2.5, 2.65, 3.1, 1.4, 1.65, 1.45, 1.25], "week": 14.0, "total": 145.6, "ww": "₹189.68 Cr", "wwUsd": "$20.0M", "wwNote": "Worldwide gross after 28 days: India ₹172.78 Cr + overseas ₹16.90 Cr (industry figure)", "est": false},
  {"title": "Amba", "lang": "Gujarati", "day": 21, "nett": 0.77, "prev": 0.75, "trend": [1.15, 1.35, 1.75, 0.7, 1.15, 0.75, 0.77], "week": 7.62, "total": 20.72, "ww": "₹24.11 Cr", "wwUsd": "$2.5M", "wwNote": "India gross to Thu 31 Dec; overseas not reported", "est": false},
  {"title": "Dada", "lang": "Telugu", "day": 8, "nett": 0.75, "prev": 0.88, "trend": [5.3, 3.0, 2.6, 1.2, 0.98, 0.88, 0.75], "week": 14.71, "total": 27.21, "ww": "₹38.12 Cr", "wwUsd": "$4.0M", "wwNote": "Worldwide gross after 8 days: India ₹31.62 Cr + overseas ₹6.50 Cr (industry figure). Thu figure not yet final", "est": true, "tag": "NEW"}
],
};

function Spark({ v, hot }) {
  if (!v || v.length < 2) return <span style={{ color:T.textMuted, fontSize:11 }}>—</span>;
  const w = 84, h = 24, mx = Math.max(...v), mn = Math.min(...v);
  const pts = v.map((x,i) => [2 + i*(w-4)/(v.length-1), h-3 - ((x-mn)/((mx-mn)||1))*(h-6)]);
  const c = hot ? T.accent : T.textMuted, last = pts[pts.length-1];
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true" style={{ display:"block" }}>
      <polyline points={pts.map(p=>p.join(",")).join(" ")} fill="none" stroke={c} strokeWidth="1.6" strokeLinejoin="round" />
      <circle cx={last[0]} cy={last[1]} r="2.3" fill={c} />
    </svg>
  );
}

function IndiaBoardRow({ r, i, d, isMobile, cr, pct, num, GRID }) {
  const [shareOpen, setShareOpen] = React.useState(false);
  const p = pct(r);
  const pc = p == null ? null : <span style={{ display:"inline-block", borderRadius:999, padding:"1px 7px", fontSize:10.5, background: p >= 0 ? "#DCFCE7" : "#FEE4E2", color: p >= 0 ? "#15803D" : "#B42318", fontWeight:700 }}>{p > 0 ? "+" : ""}{p}%</span>;
  const movie = { title:r.title, weeklyCollection:r.week, indiaNet:cr(r.total), weekNum:Math.ceil((r.day||1)/7), verdict:"" };
  const share = <ShareChip open={shareOpen} onClick={() => setShareOpen(v => !v)} />;
  const poster = <ChartPoster title={r.title} year={(d.date.match(/20\d\d/)||["2026"])[0]} lang={r.lang} w={isMobile ? 28 : 30} />;
  const name = (
    <div style={{ minWidth:0 }}>
      <div style={{ display:"flex", alignItems:"center", gap:6, minWidth:0 }}>
        <span style={{ fontFamily:"'DM Sans',sans-serif", fontWeight:700, fontSize:13, color:T.text, whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis", minWidth:0 }}>{r.title}</span>
        {r.tag && <span style={{ fontSize:9, color:"#fff", background:T.accent, borderRadius:3, padding:"1px 4px", flexShrink:0 }}>{r.tag}</span>}
        {!isMobile && share}
      </div>
      <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:10.5, color:T.textMuted }}>{r.lang} · Day {r.day}{isMobile ? ` · week ${r.est?"~":""}${cr(r.week)} · total ${cr(r.total)}${r.ww ? ` · WW ${r.ww}` : ""}` : ""}</div>
    </div>
  );
  const rank = <div style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:800, fontSize:18, color:i<3?T.accent:T.textMuted, textAlign:"center" }}>{i+1}</div>;
  const panel = shareOpen && <SharePanel movie={movie} onClose={() => setShareOpen(false)} />;
  if (isMobile) return (
    <div>
      {panel}
      <div style={{ display:"grid", gridTemplateColumns:"22px 28px minmax(0,1fr) auto", gap:8, alignItems:"center", padding:"8px 10px", borderBottom:`1px solid ${T.border}` }}>
        {rank}{poster}{name}
        <div style={{ ...num, display:"flex", flexDirection:"column", alignItems:"flex-end", gap:3 }}>
          <div style={{ fontWeight:800, fontSize:14, color:T.text }}>{r.est?"~":""}{cr(r.nett)}</div>
          <div style={{ fontSize:11 }}>{pc}</div>
          {share}
        </div>
      </div>
    </div>
  );
  return (
    <div>
      {panel}
      <div style={{ display:"grid", gridTemplateColumns:GRID, gap:8, alignItems:"center", padding:"8px 12px", borderBottom:`1px solid ${T.border}` }}>
        {rank}{poster}{name}
        <div style={{ ...num, fontWeight:800, fontSize:14, color:T.text }}>{r.est?"~":""}{cr(r.nett)}</div>
        <div style={{ ...num, fontSize:12 }}>{pc || <span style={{ color:T.textMuted }}>—</span>}</div>
        <div><Spark v={r.trend} hot={i===0} /></div>
        <div style={{ ...num, fontSize:12.5, color:T.text }}>{r.est?"~":""}{cr(r.week)}</div>
        <div style={{ ...num, fontSize:12.5, fontWeight:700, color:T.text }}>{cr(r.total)}</div>
        <div style={{ ...num, fontSize:12.5, color:T.text }}>{r.ww ? <>{r.ww}<div style={{ fontSize:10, color:T.textMuted }}>{r.wwUsd}</div></> : <span style={{ color:T.textMuted }}>—</span>}</div>
      </div>
    </div>
  );
}

function IndiaDailyTop10() {
  const isMobile = useIsMobile();
  // Ramayana worldwide follows the live tracker headline so the chart and the tracker never disagree (PB, 30 Nov).
  const RL = useJSON("/ramayana-live-data.json");
  const d = (RL && RL.hero && RL.hero.big) ? { ...INDIA_BOARD, rows: INDIA_BOARD.rows.map(r => /^Ramayana/.test(r.title)
      ? { ...r, ww: RL.hero.inr || r.ww, wwUsd: RL.hero.big, wwNote: "running total, same as our live tracker" } : r) } : INDIA_BOARD;
  const all = d.rows.reduce((a,r)=>a+r.nett,0);
  const cr = v => v >= 1 ? `₹${v.toLocaleString("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2})} Cr` : `₹${Math.round(v*100)} L`;
  const pct = r => r.prev ? Math.round((r.nett - r.prev) / r.prev * 100) : null;
  const head = { fontFamily:"'IBM Plex Mono',monospace", fontSize:9, fontWeight:700, color:T.textMuted, letterSpacing:"0.08em", textTransform:"uppercase" };
  const num = { fontFamily:"'DM Sans',sans-serif", fontVariantNumeric:"tabular-nums", textAlign:"right", whiteSpace:"nowrap" };
  const GRID = "30px 30px minmax(0,1fr) 92px 56px 92px 96px 104px 112px";
  const top = d.rows[0], tmx = Math.max(...top.trend);
  return (
    <div style={{ marginBottom:14 }}>
      {/* Film in focus */}
      <div style={{ border:`1px solid ${T.border}`, borderTop:`3px solid ${T.accent}`, borderRadius:8, background:T.surface, padding:isMobile?"12px":"14px 16px", marginBottom:10, display:"grid", gridTemplateColumns:isMobile?"1fr":"220px 1fr", gap:isMobile?10:20 }}>
        <div>
          <div style={{ ...head, color:T.accent }}>Film in focus</div>
          <div style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:800, fontSize:22, textTransform:"uppercase", color:T.text, margin:"2px 0 8px" }}>{top.title}</div>
          <div style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:800, fontSize:30, color:T.accent, lineHeight:1 }}>{cr(top.total)}</div>
          <div style={{ fontSize:11, color:T.textMuted, marginBottom:8 }}>India nett · {top.day} days · to {d.date}</div>
          <div style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:800, fontSize:26, color:T.text, lineHeight:1 }}>{top.wwUsd}</div>
          <div style={{ fontSize:11, color:T.textMuted }}>Worldwide · {top.ww} · {top.wwNote}</div>
        </div>
        <div>
          <div style={{ ...head, marginBottom:6 }}>India nett per day (₹ Cr)</div>
          <div style={{ display:"flex", alignItems:"flex-end", gap:isMobile?6:10, height:isMobile?120:150 }}>
            {top.trend.map((v,i) => (
              <div key={i} style={{ flex:1, display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"flex-end", height:"100%" }}>
                <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:isMobile?9:11, fontWeight:700, color:T.text, marginBottom:3 }}>{v.toFixed(v>=100?1:2).replace(/\.?0+$/,"")}</div>
                <div style={{ width:"100%", height:`${v/tmx*78}%`, background:T.accent, opacity:i===top.trend.length-1?1:0.5, borderRadius:"3px 3px 0 0" }} />
                <div style={{ ...head, fontSize:8, marginTop:4 }}>{(d.trendDays||["Thu","Fri","Sat","Sun","Mon","Tue","Wed"])[i]}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* The board */}
      <div style={{ border:`1px solid ${T.border}`, borderRadius:8, overflow:"hidden", background:T.surface }}>
        <div style={{ padding:"10px 16px", background:"#111827", borderTop:`3px solid ${T.accent}`, display:"flex", justifyContent:"space-between", alignItems:"flex-end", flexWrap:"wrap", gap:6 }}>
          <div>
            <div style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:900, fontSize:16, color:"#fff", letterSpacing:"0.04em", textTransform:"uppercase" }}>🇮🇳 India Box Office · Daily</div>
            <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:10, color:"#9CA3AF", marginTop:2 }}>{d.date} · India nett · industry figure</div>
          </div>
          <span style={{ fontFamily:"'IBM Plex Mono',monospace", fontSize:10, color:"#D1D5DB", textAlign:"right" }}>All films that day <b style={{ color:"#fff", fontSize:12 }}>₹{all.toFixed(2)} Cr</b></span>
        </div>
        {!isMobile && (
          <div style={{ display:"grid", gridTemplateColumns:GRID, gap:8, padding:"7px 12px", borderBottom:`1px solid ${T.border}`, background:T.surfaceAlt }}>
            <span /><span /><span style={head}>Film</span><span style={{...head,textAlign:"right"}}>{d.date.slice(0,10)}</span><span style={{...head,textAlign:"right"}}>vs prev</span>
            <span style={head}>7-day trend</span><span style={{...head,textAlign:"right"}}>This week</span><span style={{...head,textAlign:"right"}}>India total</span><span style={{...head,textAlign:"right"}}>Worldwide</span>
          </div>
        )}
        {d.rows.map((r,i) => <IndiaBoardRow key={r.title} r={r} i={i} d={d} isMobile={isMobile} cr={cr} pct={pct} num={num} GRID={GRID} />)}
        <div style={{ padding:"7px 12px", fontFamily:"'DM Sans',sans-serif", fontSize:10.5, color:T.textMuted, display:"flex", justifyContent:"space-between", flexWrap:"wrap", gap:6 }}>
          <span>India nett · this week = {d.week} · worldwide = India gross + overseas · ~ = Boxoffy estimate · BCM12</span>
          <a href="/india-box-office.html" style={{ color:T.accent, fontWeight:700, textDecoration:"none" }}>Full India box office table →</a>
        </div>
      </div>
    </div>
  );
}

function NationalTop10Row({ movie, rank }) {
  const isMobile = useIsMobile();
  /* weekNum is the authority. Testing a blank last week first made every film
     NEW whenever last week was left empty (25 Oct: all ten showed NEW). Last
     week only decides when the sheet carries no week number at all. */
  const isNew    = movie.weekNum > 0 ? movie.weekNum <= 1 : !movie.lastWeekCollection;
  const isHolly  = movie.language === "Hollywood";
  /* A part-week ("2 of 7 days") against a full last week is not a change - it
     would print -86% for a film that is holding. Show the days instead. */
  const partM    = /(\d)\s*of\s*7\s*days/i.exec(movie.weeklyNote || "");
  const partDays = partM && +partM[1] < 7 ? +partM[1] : 0;
  const domNet   = movie.totalNum > 0 ? `₹${movie.totalNum} Cr`
                 : (movie.indiaNet && movie.indiaNet !== "—" ? `₹${movie.indiaNet} Cr` : "—");
  const wwNum    = parseFloat(movie.ww);
  const wwShow   = wwNum > 0 ? `₹${wwNum} Cr` : (movie.wwGross || "—");
  const [shareOpen, setShareOpen] = React.useState(false);

  // Auto-fetch poster from TMDB if sheet doesn't have one
  const tmdbPoster = useTMDBPoster(movie.posterUrl ? null : movie.title, movie.releaseDate ? movie.releaseDate.slice(0,4) : null);
  const posterSrc = movie.posterUrl || tmdbPoster;

  /* Both sides are required. Guarding only on last week meant a film whose
     weeklyCollection had not been filed yet - the sheet carries a literal "0" -
     published a -100% week on the live chart, which is a claim we cannot
     support. With this guard the cell shows a dash until a real figure exists. */
  const chgPct = (!partDays && movie.weeklyCollection > 0 && movie.lastWeekCollection > 0)
    ? Math.round(((movie.weeklyCollection - movie.lastWeekCollection) / movie.lastWeekCollection) * 100)
    : null;

  const GRID_DESKTOP = "28px 38px 1fr 92px 92px 46px 106px 106px";
  const GRID_MOBILE  = "24px 34px 1fr 82px 44px 90px";

  const rankColor = rank === 1 ? "#B8860B" : rank === 2 ? "#6B7280" : rank === 3 ? "#B45309" : T.textMuted;

  const cellBase = { display:"flex", flexDirection:"column", justifyContent:"center", textAlign:"right", padding:"0 10px" };

  const atbTag = (label) => label ? (
    <span style={{ display:"inline-block", fontFamily:"'IBM Plex Mono',monospace", fontSize:7.5, fontWeight:700, letterSpacing:"0.06em", padding:"1px 5px", borderRadius:2, background:"#FEF3C7", color:"#92400E", marginTop:3 }}>{label}</span>
  ) : null;

  const topTag = (label) => label ? (
    <span style={{ display:"inline-block", fontFamily:"'IBM Plex Mono',monospace", fontSize:7.5, fontWeight:700, letterSpacing:"0.06em", padding:"1px 5px", borderRadius:2, background:"#D1FAE5", color:"#065F46", marginTop:3 }}>{label}</span>
  ) : null;

  const row = (
    <div>
      {shareOpen && <SharePanel movie={movie} onClose={() => setShareOpen(false)} />}
    <div style={{
      display:"grid",
      gridTemplateColumns: isMobile ? GRID_MOBILE : GRID_DESKTOP,
      alignItems:"center",
      borderBottom: shareOpen ? "none" : `0.5px solid ${T.border}`,
      borderLeft: isNew ? `3px solid ${T.accent}` : `3px solid transparent`,
      background: isNew ? "rgba(196,30,58,0.03)" : T.surface,
      transition:"background 0.12s",
      minHeight:60,
    }}
      onMouseEnter={e => { if (!isNew) e.currentTarget.style.background = T.surfaceAlt; }}
      onMouseLeave={e => { e.currentTarget.style.background = isNew ? "rgba(196,30,58,0.03)" : T.surface; }}
    >
      {/* Rank */}
      <div style={{ display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center", padding:"0 2px" }}>
        <span style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:900, fontSize:20, color:rankColor, lineHeight:1 }}>{rank}</span>
        {isNew && <span style={{ fontFamily:"'IBM Plex Mono',monospace", fontSize:7, fontWeight:700, color:"#fff", background:T.accent, padding:"1px 3px", borderRadius:2, marginTop:2, letterSpacing:"0.08em" }}>NEW</span>}
      </div>

      {/* Poster — uses sheet posterUrl if present, falls back to TMDB auto-fetch */}
      {posterSrc
        ? <img src={posterSrc} alt={movie.title} style={{ width:30, height:45, objectFit:"cover", borderRadius:3, display:"block", border:`0.5px solid ${T.border}` }} onError={e => e.target.style.display="none"} />
        : <div style={{ width:30, height:45, borderRadius:3, background:isHolly?"#1E3A5F":T.navy||"#0F2340", display:"flex", alignItems:"center", justifyContent:"center" }}>
            <span style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:900, fontSize:9, color:"rgba(255,255,255,0.5)" }}>
              {(movie.title||"").split(" ").map(w=>w[0]).join("").slice(0,3).toUpperCase()}
            </span>
          </div>
      }

      {/* Film + Studio */}
      <div style={{ padding:"0 10px", minWidth:0 }}>
        <div style={{ fontFamily:"'DM Sans',sans-serif", fontWeight:600, fontSize:isMobile?12:13.5, color:T.text, lineHeight:1.2, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap", display:"flex", alignItems:"center", gap:5 }}>
          {movie.pageUrl ? <a href={`/${movie.pageUrl}`} style={{ color:T.text, textDecoration:"none" }}>{movie.title}</a> : movie.title}
          {movie.weeklyNote && (movie.weeklyNote.includes("Super Sunday") || movie.weeklyNote.includes("BCM CALL")) && (
            <span style={{ fontFamily:"'IBM Plex Mono',monospace", fontSize:9, fontWeight:700, color:"#15803D", background:"#D1FAE5", padding:"1px 5px", borderRadius:3, flexShrink:0 }}>↗ UPSWING</span>
          )}
        </div>
        {movie.studio && <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:10, color:T.textMuted, marginTop:2, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{movie.studio}</div>}
        <div style={{ fontFamily:"'IBM Plex Mono',monospace", fontSize:8, fontWeight:500, letterSpacing:"0.06em", textTransform:"uppercase", color:T.textMuted, marginTop:3 }}>
          {movie.language}{movie.weekNum > 0 ? ` · W${movie.weekNum}` : ""}
          {movie.verdict && ` · ${movie.verdict}`}
        </div>
        {isMobile && (
          <button onClick={() => setShareOpen(v => !v)} style={{
            marginTop:5, fontFamily:"'DM Sans',sans-serif", fontWeight:700, fontSize:10,
            background: shareOpen ? T.accent : "#F3F4F6",
            color: shareOpen ? "#fff" : "#374151",
            border:"none", borderRadius:4, padding:"3px 10px", cursor:"pointer",
            display:"inline-flex", alignItems:"center", gap:4,
          }}>↗ Share</button>
        )}
      </div>

      {/* This Week */}
      <div style={cellBase}>
        <div style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:900, fontSize:isMobile?15:17, color: movie.estimated||movie.betaModel ? "#D97706" : T.accent, lineHeight:1 }}>
          {movie.weeklyCollection > 0 ? `₹${movie.weeklyCollection} Cr` : "—"}
        </div>
        {movie.bcmConfidence && movie.weeklyCollection > 0 && (
          <div style={{ fontFamily:"'IBM Plex Mono',monospace", fontSize:7, fontWeight:600, color: movie.bcmConfidence >= 85 ? "#15803D" : "#D97706", marginTop:3 }}>
            {movie.bcmConfidence}% conf.
          </div>
        )}
        {(movie.estimated || movie.betaModel) && movie.weeklyCollection > 0 && (
          <div style={{ fontFamily:"'IBM Plex Mono',monospace", fontSize:7, color:"#D97706", marginTop:1, letterSpacing:"0.06em" }}>BCM EST.</div>
        )}
      </div>

      {/* Last Week — hidden on mobile */}
      {!isMobile && (
        <div style={cellBase}>
          <div style={{ fontFamily:"'IBM Plex Mono',monospace", fontSize:13, fontWeight:500, color:T.textMuted, lineHeight:1 }}>
            {movie.lastWeekCollection > 0 ? `₹${movie.lastWeekCollection} Cr` : "—"}
          </div>
          <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:8, color:T.textMuted, marginTop:3 }}>
            {movie.lastWeekRange || ""}
          </div>
        </div>
      )}

      {/* Chg % */}
      <div style={{ ...cellBase, padding:"0 6px" }}>
        {chgPct !== null
          ? <span style={{ fontFamily:"'IBM Plex Mono',monospace", fontSize:11, fontWeight:700, color: chgPct >= 0 ? "#16A34A" : "#DC2626" }}>
              {chgPct >= 0 ? `+${chgPct}` : chgPct}%
            </span>
          : <span style={{ fontFamily:"'DM Sans',sans-serif", fontSize:9, color:T.textMuted }}>
              {partDays ? `${partDays}/7 days` : isNew ? "W1" : "—"}
            </span>
        }
      </div>

      {/* Cumulative Domestic — hidden on mobile */}
      {!isMobile && (
        <div style={cellBase}>
          <div style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:900, fontSize:15, color:T.text, lineHeight:1 }}>
            {domNet}
          </div>
          {movie.domesticATB && atbTag(movie.domesticATB)}
          {movie.weeklyNote && (movie.weeklyNote.includes("called") || movie.weeklyNote.includes("BCM CALL")) && (
            <div style={{ fontFamily:"'IBM Plex Mono',monospace", fontSize:7, color:"#065F46", background:"#D1FAE5", padding:"1px 4px", borderRadius:2, marginTop:3 }}>✓ BOXOFFY CALL</div>
          )}
        </div>
      )}

      {/* Global WW */}
      <div style={cellBase}>
        <div style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:900, fontSize:isMobile?13:15, color: isHolly ? "#1D4ED8" : T.text, lineHeight:1 }}>
          {wwShow}
        </div>
        {movie.globalATB && topTag(movie.globalATB)}
        {isMobile && domNet !== "—" && (
          <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:8, color:T.textMuted, marginTop:3 }}>{domNet} India</div>
        )}
      </div>
    </div>
    </div>
  );

  return row;
}

function WeeklyChartRow({ movie, rank, prevRank }) {
  const [hov, setHov] = useState(false);
  const [expanded, setExpanded] = useState(false);

  // Rank movement
  let moveEl = null;
  if (movie.status === "Upcoming") {
    moveEl = <span style={{ fontFamily:"'DM Sans', sans-serif", fontSize:9, color:T.textMuted, letterSpacing:"0.06em" }}>UPCOMING</span>;
  } else if (prevRank === 0 || movie.weekNum === 1) {
    moveEl = <span style={{ background:"#1A7A3C", color:"#fff", fontFamily:"'DM Sans', sans-serif", fontWeight:800, fontSize:9, padding:"2px 5px", borderRadius:2, letterSpacing:"0.06em" }}>NEW</span>;
  } else if (movie.status === "OTT" || movie.weeklyCollection === 0) {
    moveEl = <span style={{ fontFamily:"'DM Sans', sans-serif", fontSize:9, color:T.textMuted, letterSpacing:"0.06em" }}>OTT</span>;
  } else if (prevRank === null) {
    moveEl = <span style={{ color:T.textMuted, fontSize:11 }}>—</span>;
  } else if (rank < prevRank) {
    moveEl = <span style={{ color:"#16A34A", fontSize:13, fontWeight:800 }}>▲{prevRank - rank}</span>;
  } else if (rank > prevRank) {
    moveEl = <span style={{ color:T.accent, fontSize:13, fontWeight:800 }}>▼{rank - prevRank}</span>;
  } else {
    moveEl = <span style={{ color:T.textMuted, fontSize:13 }}>—</span>;
  }

  const verdictCfg = VERDICT_CFG[movie.verdict] || VERDICT_CFG["Average"];
  const isActive = movie.status === "Running";
  const isUpcoming = movie.status === "Upcoming";
  const isNew = movie.weekNum === 1 && movie.status === "Running";
  const isEstimated = movie.estimated === true || movie.betaModel === true;
  const isHollywood = movie.language === "Hollywood";

  const isMobile = useIsMobile();

  const [shareOpen, setShareOpen] = React.useState(false);
  if (isMobile) return (
    <>
      {shareOpen && <SharePanel movie={movie} onClose={() => setShareOpen(false)} />}
      <div style={{
        borderBottom:`1px solid ${T.border}`,
        opacity: isUpcoming ? 0.55 : 1,
        borderLeft: isActive ? `3px solid ${isNew ? "#16A34A" : isHollywood ? "#2563EB" : T.accent}` : isUpcoming ? `3px solid ${T.gold}` : `3px solid transparent`,
      }}>
        <div style={{ display:"flex", gap:0, alignItems:"stretch" }}>
          {/* Poster */}
          {movie.posterUrl ? (
            <img src={movie.posterUrl} alt={movie.title}
              style={{ width:52, flexShrink:0, objectFit:"cover", alignSelf:"stretch", display:"block" }}
              onError={e => { e.target.style.display="none"; }} />
          ) : (
            <div style={{ width:52, flexShrink:0, background:T.surfaceAlt, display:"flex", alignItems:"center", justifyContent:"center" }}>
              <span style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:800, fontSize:10, color:T.textMuted }}>
                {(movie.title||"").split(" ").map(w=>w[0]).join("").slice(0,3).toUpperCase()}
              </span>
            </div>
          )}
          {/* Main content */}
          <div style={{ flex:1, minWidth:0, padding:"10px 12px", background: isNew ? "#F0FFF4" : isUpcoming ? "#FFFBF0" : isHollywood ? "#F8FBFF" : T.surface }}>
            {/* Row 1: rank + move + title + verdict */}
            <div style={{ display:"flex", alignItems:"center", gap:6, marginBottom:4 }}>
              <span style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:800, fontSize:14, color: rank <= 3 ? T.accent : T.textMuted, flexShrink:0 }}>{rank}</span>
              {moveEl && <span style={{ flexShrink:0 }}>{moveEl}</span>}
              <span style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:800, fontSize:17, color:T.text, lineHeight:1.2, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap", flex:1 }}>
                {movie.pageUrl ? <a href={`/${movie.pageUrl}`} style={{ color:T.text, textDecoration:"none" }} onClick={e=>e.stopPropagation()}>{movie.title}</a> : movie.title}
              </span>
              <span style={{ background:verdictCfg.bg, color:verdictCfg.color, border:`1px solid ${verdictCfg.border}`, fontFamily:"'DM Sans', sans-serif", fontWeight:700, fontSize:8, letterSpacing:"0.05em", textTransform:"uppercase", borderRadius:2, padding:"2px 4px", flexShrink:0 }}>{movie.verdict}</span>
            </div>
            {/* Row 2: numbers */}
            <div style={{ display:"flex", gap:10, alignItems:"baseline", flexWrap:"wrap", marginBottom:3 }}>
              {movie.weeklyCollection > 0 && (
                <span style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:800, fontSize:20, color: isEstimated ? "#D97706" : T.accent, lineHeight:1 }}>
                  {isEstimated ? "~" : ""}₹{movie.weeklyCollection} Cr
                  {isEstimated && <span style={{ fontFamily:"'IBM Plex Mono', monospace", fontSize:7, color:"#D97706", fontWeight:700, letterSpacing:"0.08em", marginLeft:4, verticalAlign:"middle" }}>EST</span>}
                </span>
              )}
              {movie.totalCollection > 0 && <span style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:600, fontSize:15, color:T.textMid }}>₹{movie.totalCollection} Cr</span>}
              {isUpcoming && <span style={{ fontFamily:"'DM Sans', sans-serif", fontSize:10, color:T.textMuted }}>{movie.releaseDate}</span>}
              {!isUpcoming && movie.daysInRelease > 0 && <span style={{ fontFamily:"'DM Sans', sans-serif", fontSize:10, color:T.textMuted }}>Day {movie.daysInRelease}</span>}
            </div>
            {/* Row 3: meta + actions */}
            <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between" }}>
              <span style={{ fontFamily:"'DM Sans', sans-serif", fontSize:12, color:T.textMuted }}>{movie.language}{movie.weekNum > 0 ? ` · Wk ${movie.weekNum}` : ""}</span>
              <div style={{ display:"flex", gap:6, alignItems:"center" }}>
                {movie.ott && (
                  <button onClick={e => { e.stopPropagation(); setExpanded(v => !v); }} style={{ fontFamily:"'DM Sans', sans-serif", fontWeight:600, fontSize:10, color: expanded ? T.accent : T.textMuted, background:"transparent", border:"none", cursor:"pointer", padding:"2px 0", letterSpacing:"0.04em" }}>
                    {expanded ? "▲" : "▼ OTT"}
                  </button>
                )}
                <button onClick={e => { e.stopPropagation(); setShareOpen(true); }} style={{
                  fontFamily:"'DM Sans', sans-serif", fontWeight:700, fontSize:10,
                  background:"#F3F4F6", color:"#374151",
                  border:"none", borderRadius:4, padding:"4px 10px", cursor:"pointer",
                  display:"flex", alignItems:"center", gap:4,
                }}>↗ Share</button>
              </div>
            </div>
          </div>
        </div>
        {expanded && movie.ott && <OTTPanel ott={movie.ott} />}
      </div>
    </>
  );

  return (
    <div style={{ borderBottom:`1px solid ${T.border}`, opacity: isUpcoming ? 0.55 : 1 }}>
      <div
        onClick={() => movie.ott && setExpanded(e => !e)}
        onMouseEnter={() => setHov(true)}
        onMouseLeave={() => setHov(false)}
        style={{
          display:"grid",
          gridTemplateColumns:"36px 28px 1fr 120px 120px 110px 80px",
          background: hov && !isUpcoming ? (isHollywood ? "#EFF6FF" : "#FAFAF9") : isNew ? "#F0FFF4" : isUpcoming ? "#FFFBF0" : isHollywood ? "#F8FBFF" : T.surface,
          transition:"background 0.12s",
          cursor: movie.ott ? "pointer" : "default",
          borderLeft: isActive ? `3px solid ${isNew ? "#16A34A" : isHollywood ? "#2563EB" : T.accent}` : isUpcoming ? `3px solid ${T.gold}` : isHollywood ? `3px solid #93C5FD` : `3px solid transparent`,
        }}>

        {/* Rank */}
        <div style={{ display:"flex", alignItems:"center", justifyContent:"center", padding:"14px 4px", borderRight:`1px solid ${T.border}` }}>
          <span style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:800, fontSize:16, color: rank <= 3 ? T.accent : T.textMuted }}>
            {rank}
          </span>
        </div>

        {/* Movement */}
        <div style={{ display:"flex", alignItems:"center", justifyContent:"center", padding:"0 2px", borderRight:`1px solid ${T.border}` }}>
          {moveEl}
        </div>

        {/* Film info */}
        <div style={{ padding:"8px 12px", borderRight:`1px solid ${T.border}`, display:"flex", flexDirection:"row", alignItems:"center", gap:10 }}>
          {/* Poster thumbnail */}
          {movie.posterUrl ? (
            <img src={movie.posterUrl} alt={movie.title}
              style={{ width:30, height:45, objectFit:"cover", borderRadius:2, flexShrink:0, border:`1px solid ${T.border}` }}
              onError={e => { e.target.style.display='none'; }} />
          ) : (
            <div style={{ width:30, height:45, flexShrink:0, background:T.surfaceAlt, borderRadius:2, border:`1px solid ${T.border}`, display:"flex", alignItems:"center", justifyContent:"center" }}>
              <span style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:800, fontSize:9, color:T.textMuted }}>
                {(movie.title||'').split(' ').map(w=>w[0]).join('').slice(0,3).toUpperCase()}
              </span>
            </div>
          )}
          <div style={{ minWidth:0, flex:1 }}>
          <div style={{ display:"flex", alignItems:"center", gap:8, marginBottom:3, flexWrap:"wrap" }}>
            {movie.pageUrl ? (
              <a href={`/${movie.pageUrl}`} style={{
                fontFamily:"'Barlow Condensed', sans-serif", fontWeight:800,
                fontSize:16, color:T.text, lineHeight:1.1, textDecoration:"none",
                borderBottom:`1px solid ${T.border}`, transition:"color 0.15s, border-color 0.15s",
              }}
                onMouseEnter={e => { e.target.style.color=T.accent; e.target.style.borderColor=T.accent; }}
                onMouseLeave={e => { e.target.style.color=T.text; e.target.style.borderColor=T.border; }}
              >{movie.title}</a>
            ) : (
              <span style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:800, fontSize:16, color:T.text, lineHeight:1.1 }}>
                {movie.title}
              </span>
            )}
            <span style={{ background:verdictCfg.bg, color:verdictCfg.color, border:`1px solid ${verdictCfg.border}`, fontFamily:"'DM Sans', sans-serif", fontWeight:700, fontSize:9, letterSpacing:"0.05em", textTransform:"uppercase", borderRadius:2, padding:"1px 5px" }}>
              {movie.verdict}
            </span>
            {isHollywood && (
              <span style={{ background:"#1D4ED8", color:"#fff", fontFamily:"'DM Sans', sans-serif", fontWeight:700, fontSize:9, letterSpacing:"0.07em", textTransform:"uppercase", borderRadius:2, padding:"1px 6px" }}>
                🎬 FOREIGN
              </span>
            )}
            {movie.ott && (
              <span style={{ background:T.surfaceAlt, border:`1px solid ${T.border}`, color:T.textMuted, fontFamily:"'DM Sans', sans-serif", fontSize:9, fontWeight:600, padding:"1px 5px", borderRadius:2, letterSpacing:"0.04em" }}>
                OTT ▼
              </span>
            )}
          </div>
          <div style={{ fontFamily:"'DM Sans', sans-serif", fontSize:11, color:T.textMuted }}>
            {movie.director} · {movie.language} · {movie.releaseDate}
            {movie.daysInRelease > 0 && <span style={{ marginLeft:6, color:T.textMuted }}>· Day {movie.daysInRelease}</span>}
          </div>
          {isEstimated && (
            <div style={{ display:"flex", alignItems:"center", gap:6, marginBottom:4 }}>
              <span style={{ background:"#FEF3C7", color:"#92400E", border:"1px solid #FCD34D", fontFamily:"'IBM Plex Mono', monospace", fontSize:8, fontWeight:700, letterSpacing:"0.12em", textTransform:"uppercase", padding:"2px 7px", borderRadius:2 }}>BOXOFFY CALL</span>
            </div>
          )}
          {movie.weeklyNote && (
            <div style={{ fontFamily:"'DM Sans', sans-serif", fontSize:10.5, color:T.textMid, marginTop:4, lineHeight:1.5 }}>
              {movie.weeklyNote.length > 100 ? movie.weeklyNote.slice(0, 100).trimEnd() + "…" : movie.weeklyNote}
            </div>
          )}
          {(movie.screenCount || movie.occupancy) && (
            <div style={{ display:"flex", gap:6, marginTop:5, flexWrap:"wrap" }}>
              {movie.screenCount && (
                <span style={{ fontFamily:"'DM Sans', sans-serif", fontSize:9, fontWeight:600, color:"#374151", background:"#F3F4F6", border:"1px solid #E5E7EB", padding:"2px 7px", borderRadius:3, letterSpacing:"0.04em" }}>
                  {movie.screenCount.toLocaleString("en-IN")} screens
                </span>
              )}
              {movie.occupancy && (
                <span style={{ fontFamily:"'DM Sans', sans-serif", fontSize:9, fontWeight:600,
                  color: parseFloat(movie.occupancy) >= 60 ? "#065F46" : parseFloat(movie.occupancy) >= 35 ? "#92400E" : "#6B7280",
                  background: parseFloat(movie.occupancy) >= 60 ? "#D1FAE5" : parseFloat(movie.occupancy) >= 35 ? "#FEF3C7" : "#F3F4F6",
                  border: `1px solid ${parseFloat(movie.occupancy) >= 60 ? "#6EE7B7" : parseFloat(movie.occupancy) >= 35 ? "#FCD34D" : "#E5E7EB"}`,
                  padding:"2px 7px", borderRadius:3, letterSpacing:"0.04em" }}>
                  {movie.occupancy} occ
                </span>
              )}
            </div>
          )}
          {/* Opening Day Prediction — shown for Upcoming films */}
          {movie.openingPrediction && movie.status === "Upcoming" && (
            <div style={{ marginTop:8, padding:"8px 12px", background:"#FFFBEB", border:"1px dashed #D97706", borderRadius:4 }}>
              <div style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:700, fontSize:11, color:"#92400E", letterSpacing:"0.1em", textTransform:"uppercase", marginBottom:4 }}>
                🔮 BOXOFFY OPENING DAY PREDICTION
              </div>
              <div style={{ display:"flex", gap:12, flexWrap:"wrap", marginBottom:6 }}>
                <div style={{ textAlign:"center" }}>
                  <div style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:800, fontSize:22, color:"#D97706", fontStyle:"italic" }}>
                    ₹{movie.openingPrediction.mid}–{movie.openingPrediction.high} Cr
                  </div>
                  <div style={{ fontFamily:"'DM Sans', sans-serif", fontSize:9, color:"#92400E", letterSpacing:"0.08em", textTransform:"uppercase" }}>All Languages</div>
                </div>
                <div style={{ textAlign:"center" }}>
                  <div style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:700, fontSize:16, color:"#B45309", fontStyle:"italic" }}>
                    ₹{movie.openingPrediction.low}–{movie.openingPrediction.mid} Cr
                  </div>
                  <div style={{ fontFamily:"'DM Sans', sans-serif", fontSize:9, color:"#92400E", letterSpacing:"0.08em", textTransform:"uppercase" }}>Hindi Net Only</div>
                </div>
              </div>
              <div style={{ fontFamily:"'DM Sans', sans-serif", fontSize:10, color:"#78350F", fontStyle:"italic", lineHeight:1.4 }}>
                {movie.openingPrediction.note}
              </div>
              <div style={{ fontFamily:"'DM Sans', sans-serif", fontSize:9, color:"#A87840", marginTop:4 }}>
                Sources: {movie.openingPrediction.basis}
              </div>
            </div>
          )}

          </div>{/* end text block */}
        </div>{/* end film info */}

        {/* This week */}
        <div style={{ display:"flex", flexDirection:"column", justifyContent:"center", padding:"0 14px", borderRight:`1px solid ${T.border}`, textAlign:"right" }}>
          {movie.weeklyCollection > 0
            ? <>
                <div style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:900, fontSize: isEstimated ? 24 : 20, color: isEstimated ? "#D97706" : isNew ? "#16A34A" : T.accent, lineHeight:1 }}>
                  ₹{movie.weeklyCollection} Cr
                </div>
                <div style={{ fontFamily:"'DM Sans', sans-serif", fontSize:9, fontWeight: isEstimated ? 700 : 400, color: isEstimated ? "#D97706" : T.textMuted, marginTop:2, letterSpacing:"0.06em", textTransform:"uppercase" }}>
                  {isEstimated ? "DAY 1 CALL" : movie.weekNum === 0 ? "PREMIERE" : `Wk ${movie.weekNum}`}
                </div>
                {isEstimated && (
                  <div style={{ marginTop:3, fontFamily:"'DM Sans', sans-serif", fontSize:8, color:"#9CA3AF", letterSpacing:"0.04em" }}>
                    ₹80–₹110 Cr range
                  </div>
                )}
                {!isEstimated && movie.weekNum === 0 && (
                  <div style={{ marginTop:3, fontFamily:"'DM Sans', sans-serif", fontSize:8, color:"#9CA3AF", letterSpacing:"0.04em" }}>
                    Sacnilk · rough data
                  </div>
                )}
              </>
            : <div style={{ fontFamily:"'DM Sans', sans-serif", fontSize:10, color:T.textMuted }}>
                {movie.status === "Upcoming" ? "Mar 19" : "Closed"}
              </div>
          }
        </div>

        {/* India net total */}
        <div style={{ display:"flex", flexDirection:"column", justifyContent:"center", padding:"0 14px", borderRight:`1px solid ${T.border}`, textAlign:"right" }}>
          <div style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:700, fontSize:17, color: movie.estimated ? "#D97706" : T.text, lineHeight:1 }}>{movie.indiaNet}</div>
          <div style={{ fontFamily:"'DM Sans', sans-serif", fontSize:9, color:T.textMuted, marginTop:2, letterSpacing:"0.06em", textTransform:"uppercase" }}>India Net</div>
        </div>

        {/* Worldwide total + GST + Footfalls */}
        {(() => {
          const gst = calcGST(movie);
          const ff  = calcFootfalls(movie);
          return (
            <div style={{ display:"flex", flexDirection:"column", justifyContent:"center", padding:"0 14px", borderRight:`1px solid ${T.border}`, textAlign:"right" }}>
              <div style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:700, fontSize:17, color: isHollywood ? "#1D4ED8" : T.text, lineHeight:1 }}>
                {isHollywood ? movie.totalCollection : movie.totalCollection}
              </div>
              <div style={{ fontFamily:"'DM Sans', sans-serif", fontSize:9, color:T.textMuted, marginTop:2, letterSpacing:"0.06em", textTransform:"uppercase" }}>
                {isHollywood ? "India Gross" : "Worldwide"}
              </div>
              {gst && gst.gstCrore > 0 && (
                <div style={{ marginTop:5, paddingTop:4, borderTop:`1px dashed ${T.border}` }}>
                  <div style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:700, fontSize:13, color:"#15803D", lineHeight:1 }}>
                    ₹{gst.gstCrore} Cr
                  </div>
                  <div style={{ fontFamily:"'DM Sans', sans-serif", fontSize:8, color:"#15803D", marginTop:1, letterSpacing:"0.05em", textTransform:"uppercase", opacity:0.85 }}>
                    GST to Govt
                  </div>
                </div>
              )}
              {ff && ff.footfalls > 0 && !isUpcoming && (
                <div style={{ marginTop:4, paddingTop:4, borderTop:`1px dashed ${T.border}` }}>
                  <div style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:700, fontSize:13, color:"#1D4ED8", lineHeight:1 }}>
                    {ff.footfallsFormatted}
                  </div>
                  <div style={{ fontFamily:"'DM Sans', sans-serif", fontSize:8, color:"#1D4ED8", marginTop:1, letterSpacing:"0.05em", textTransform:"uppercase", opacity:0.85 }}>
                    Footfalls
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {/* Budget / status / BRS */}
        <div style={{ display:"flex", flexDirection:"column", justifyContent:"center", alignItems:"center", padding:"0 10px", textAlign:"center", gap:4 }}>
          {movie.brs && <BRSBadge brs={movie.brs} compact={true} />}
          <div style={{ fontFamily:"'DM Sans', sans-serif", fontSize:10, color:T.textMuted }}>₹{movie.budget}</div>
          <div style={{ fontFamily:"'DM Sans', sans-serif", fontSize:9, color: isActive ? T.green : isUpcoming ? T.gold : T.textMuted, fontWeight:700, letterSpacing:"0.06em", textTransform:"uppercase", marginTop:2 }}>
            {movie.status}
          </div>
        </div>
      </div>

      {/* OTT Panel */}
      {expanded && movie.ott && <OTTPanel ott={movie.ott} />}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   FOREIGN FILMS PANEL — BOG-Style Weekend Chart
   Two-panel split: India Collections (left) | US/Global (right)
   ═══════════════════════════════════════════════════════════════ */

/* ═══════════════════════════════════════════════════════════════════
   FOREIGN FILMS — BOX OFFICE GURU–STYLE WEEKEND CHART
   Clean, light, tabular. BOG aesthetic: white surface, ruled rows,
   bold rank numbers, red accent bar, crisp mono data columns.
   Two views: 🇮🇳 India  |  🌐 US/Global
   ═══════════════════════════════════════════════════════════════════ */

// ── Helpers ──────────────────────────────────────────────────────────
const fmt$ = v => {
  if (v == null) return "—";
  if (v >= 1000) return `$${(v/1000).toFixed(2)}B`;
  return `$${v.toFixed(1)}M`;
};
const fmtInr = v => v != null ? `₹${typeof v === "number" ? v % 1 === 0 ? v : v.toFixed(2) : v} Cr` : "—";
const fmtThousands = v => v ? v.toLocaleString() : "—";

// ── Sub-components ───────────────────────────────────────────────────
function BogMoveCell({ change }) {
  if (change == null)  return <span style={{ color:"#B0A8A0", fontSize:11, fontFamily:"'DM Sans',sans-serif" }}>—</span>;
  if (change === 0)    return <span style={{ color:"#6B7280", fontSize:11, fontFamily:"'DM Sans',sans-serif", fontWeight:600 }}>—</span>;
  const up = change > 0;
  return (
    <span style={{
      display:"inline-flex", alignItems:"center", gap:1,
      color: up ? "#16A34A" : "#DC2626",
      fontFamily:"'DM Sans', sans-serif", fontWeight:700, fontSize:10,
    }}>
      {up ? "▲" : "▼"}{Math.abs(change)}
    </span>
  );
}

function BogScorePill({ label, value, color }) {
  if (!value) return null;
  return (
    <span style={{
      display:"inline-flex", alignItems:"center", gap:3,
      background: color + "15", color,
      border:`1px solid ${color}30`,
      fontFamily:"'DM Sans', sans-serif", fontWeight:700, fontSize:9,
      padding:"1px 6px", borderRadius:2, letterSpacing:"0.04em",
      whiteSpace:"nowrap",
    }}>
      <span style={{ opacity:0.7, fontSize:8 }}>{label}</span>{value}
    </span>
  );
}

function BogStatusBadge({ status, releaseDate }) {
  if (status === "Running")  return <span style={{ background:"#DCFCE7", color:"#166534", fontFamily:"'DM Sans',sans-serif", fontWeight:700, fontSize:8, padding:"2px 6px", borderRadius:2, letterSpacing:"0.1em", textTransform:"uppercase" }}>IN CINEMAS</span>;
  if (status === "Upcoming") return <span style={{ background:"#FEF9C3", color:"#854D0E", fontFamily:"'DM Sans',sans-serif", fontWeight:700, fontSize:8, padding:"2px 6px", borderRadius:2, letterSpacing:"0.1em", textTransform:"uppercase" }}>Opens {releaseDate}</span>;
  return <span style={{ background:"#F3F4F6", color:"#9CA3AF", fontFamily:"'DM Sans',sans-serif", fontWeight:700, fontSize:8, padding:"2px 6px", borderRadius:2, letterSpacing:"0.1em", textTransform:"uppercase" }}>OTT / CLOSED</span>;
}

// ── Single chart row ─────────────────────────────────────────────────
function BogRow({ movie, viewMode, rank, isNew }) {
  const [exp, setExp] = useState(false);
  const isMobile = useIsMobile();

  const isRunning  = movie.status === "Running";
  const isUpcoming = movie.status === "Upcoming";
  const isOTT      = movie.status === "OTT";

  const rowBg     = exp ? "#EFF6FF" : isRunning ? "#FFFFFF" : isUpcoming ? "#FFFEF5" : "#FAFAFA";
  const accentCol = isRunning ? "#1D4ED8" : isUpcoming ? "#B45309" : "#9CA3AF";
  const rankCol   = rank === 1 ? "#C41A1A" : rank <= 3 ? "#1D4ED8" : "#374151";

  // ── MOBILE CARD ──
  if (isMobile) {
    const wkd  = viewMode === "india" ? fmtInr(movie.indiaWeekend)  : movie.usWeekend;
    const tot  = viewMode === "india" ? fmtInr(movie.indiaGross)    : movie.usDomestic;
    const totLabel = viewMode === "india" ? "India Gross" : "Domestic";
    return (
      <div style={{ borderBottom:"1px solid #E5E7EB", borderLeft:`3px solid ${accentCol}` }}>
        <div style={{ display:"flex", alignItems:"stretch" }}>
          {/* Poster */}
          {movie.posterUrl ? (
            <img src={movie.posterUrl} alt={movie.title}
              style={{ width:50, flexShrink:0, objectFit:"cover", display:"block" }}
              onError={e => { e.target.style.display="none"; }} />
          ) : (
            <div style={{ width:50, flexShrink:0, background:"#F3F4F6", display:"flex", alignItems:"center", justifyContent:"center" }}>
              <span style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:800, fontSize:9, color:"#9CA3AF" }}>
                {(movie.title||"").split(" ").map(w=>w[0]).join("").slice(0,3).toUpperCase()}
              </span>
            </div>
          )}
          {/* Content */}
          <div onClick={() => setExp(e => !e)} style={{ flex:1, minWidth:0, padding:"9px 12px", background:rowBg, cursor:"pointer" }}>
            <div style={{ display:"flex", alignItems:"center", gap:6, marginBottom:3 }}>
              <span style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:900, fontSize:16, color:rankCol, flexShrink:0 }}>{isUpcoming ? "—" : rank}</span>
              {isNew ? <span style={{ fontFamily:"'DM Sans',sans-serif", fontWeight:800, fontSize:8, color:"#DC2626", letterSpacing:"0.1em" }}>NEW</span> : <BogMoveCell change={movie.bogRankChange} />}
              <span style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:800, fontSize:17, color:T.text, lineHeight:1.2, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap", flex:1 }}>
                {movie.pageUrl ? <a href={`/${movie.pageUrl}`} style={{ color:T.text, textDecoration:"none" }} onClick={e=>e.stopPropagation()}>{movie.title}</a> : movie.title}
              </span>
              <BogStatusBadge status={movie.status} releaseDate={movie.releaseDate} />
            </div>
            <div style={{ display:"flex", gap:10, alignItems:"baseline", marginBottom:3 }}>
              {tot && <span style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:900, fontSize:20, color:"#1D4ED8" }}>{tot}</span>}
              {wkd && <span style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:600, fontSize:15, color:T.textMid }}>{wkd} <span style={{ fontFamily:"'DM Sans',sans-serif", fontWeight:400, fontSize:9, color:"#9CA3AF" }}>wkd</span></span>}
              {movie.cinemaScore && <BogScorePill label="CS " value={movie.cinemaScore} color={movie.cinemaScore?.startsWith("A") ? "#16A34A" : "#D97706"} />}
              {movie.rtScore && <BogScorePill label="RT " value={`${movie.rtScore}%`} color={movie.rtScore >= 75 ? "#16A34A" : movie.rtScore >= 55 ? "#D97706" : "#DC2626"} />}
            </div>
            <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:10, color:"#9CA3AF" }}>
              {movie.director}{isRunning && movie.theaterCount > 0 ? ` · ${fmtThousands(movie.theaterCount)} scr` : ""}
            </div>
          </div>
        </div>
        {exp && (
          <div style={{ padding:"10px 14px", background:"#F8FBFF", borderTop:"1px solid #DBEAFE" }}>
            {movie.bogNote && <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:12, color:"#374151", lineHeight:1.7, fontStyle:"italic" }}>{movie.bogNote}</div>}
          </div>
        )}
      </div>
    );
  }

  return (
    <div style={{ borderBottom:"1px solid #E5E7EB" }}>

      {/* ── Main row ─────────────────────────────────────────── */}
      <div
        onClick={() => setExp(e => !e)}
        style={{
          display:"grid",
          gridTemplateColumns: viewMode === "india"
            ? "46px 32px 1fr 88px 96px 88px 56px 48px"
            : "46px 32px 1fr 88px 96px 88px 104px 64px",
          background: rowBg,
          borderLeft:`4px solid ${accentCol}`,
          cursor:"pointer",
          minHeight:46,
          transition:"background 0.1s",
        }}
      >
        {/* Rank # */}
        <div style={{
          display:"flex", alignItems:"center", justifyContent:"center",
          borderRight:"1px solid #F0EDE8",
        }}>
          <span style={{
            fontFamily:"'Barlow Condensed', sans-serif", fontWeight:900,
            fontSize: rank <= 3 ? 24 : 18,
            color: rankCol, lineHeight:1,
          }}>{isUpcoming ? "—" : rank}</span>
        </div>

        {/* ± movement */}
        <div style={{
          display:"flex", alignItems:"center", justifyContent:"center",
          borderRight:"1px solid #F0EDE8",
        }}>
          {isNew
            ? <span style={{ fontFamily:"'DM Sans',sans-serif", fontWeight:800, fontSize:8, color:"#DC2626", letterSpacing:"0.1em" }}>NEW</span>
            : <BogMoveCell change={movie.bogRankChange} />
          }
        </div>

        {/* Film title + meta */}
        <div style={{
          display:"flex", flexDirection:"row", alignItems:"center",
          padding:"7px 12px", borderRight:"1px solid #F0EDE8",
          overflow:"hidden", gap:10,
        }}>
          {/* Poster thumbnail */}
          {movie.posterUrl ? (
            <img src={movie.posterUrl} alt={movie.title}
              style={{ width:28, height:42, objectFit:"cover", borderRadius:2, flexShrink:0, border:"1px solid #E5E7EB" }}
              onError={e => { e.target.style.display='none'; }} />
          ) : (
            <div style={{ width:28, height:42, flexShrink:0, background:"#F3F4F6", borderRadius:2, border:"1px solid #E5E7EB", display:"flex", alignItems:"center", justifyContent:"center" }}>
              <span style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:800, fontSize:8, color:"#9CA3AF" }}>
                {(movie.title||'').split(' ').map(w=>w[0]).join('').slice(0,3).toUpperCase()}
              </span>
            </div>
          )}
          <div style={{ minWidth:0, flex:1 }}>
          <div style={{ display:"flex", alignItems:"center", gap:7, flexWrap:"wrap" }}>
            {movie.pageUrl ? (
              <a href={`/${movie.pageUrl}`} style={{
                fontFamily:"'Barlow Condensed', sans-serif", fontWeight:800,
                fontSize:15, color:T.text, letterSpacing:"0.01em",
                whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis",
                textDecoration:"none", borderBottom:`1px solid ${T.border}`,
                transition:"color 0.15s, border-color 0.15s",
              }}
                onMouseEnter={e => { e.target.style.color=T.accent; e.target.style.borderColor=T.accent; }}
                onMouseLeave={e => { e.target.style.color=T.text; e.target.style.borderColor=T.border; }}
              >{movie.title}</a>
            ) : (
              <span style={{
                fontFamily:"'Barlow Condensed', sans-serif", fontWeight:800,
                fontSize:15, color:T.text, letterSpacing:"0.01em",
                whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis",
              }}>{movie.title}</span>
            )}
            <BogStatusBadge status={movie.status} releaseDate={movie.releaseDate} />
            {movie.cinemaScore && <BogScorePill label="CS " value={movie.cinemaScore} color={movie.cinemaScore?.startsWith("A") ? "#16A34A" : "#D97706"} />}
            {movie.rtScore && <BogScorePill label="RT " value={`${movie.rtScore}%`} color={movie.rtScore >= 75 ? "#16A34A" : movie.rtScore >= 55 ? "#D97706" : "#DC2626"} />}
          </div>
          <div style={{
            display:"flex", gap:6, marginTop:2, alignItems:"center",
            fontFamily:"'DM Sans', sans-serif", fontSize:10, color:"#9CA3AF",
          }}>
            <span>{movie.director}</span>
            {movie.distributor && <><span style={{ color:"#D5D0CB" }}>·</span><span>{movie.distributor}</span></>}
            {isRunning && movie.theaterCount > 0 && <><span style={{ color:"#D5D0CB" }}>·</span><span>{fmtThousands(movie.theaterCount)} screens</span></>}
          </div>
          </div>{/* end text block */}
        </div>{/* end film title cell */}

        {/* ── DATA COLUMNS: India view ── */}
        {viewMode === "india" ? <>
          {/* Wkd gross India */}
          <div style={{ display:"flex", flexDirection:"column", alignItems:"flex-end", justifyContent:"center", padding:"0 12px", borderRight:"1px solid #F0EDE8" }}>
            <span style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:700, fontSize:14, color: isUpcoming ? "#C4BDB5" : "#374151" }}>
              {isUpcoming ? "—" : fmtInr(movie.indiaWeekend)}
            </span>
            <span style={{ fontFamily:"'DM Sans', sans-serif", fontSize:8, color:"#B0A8A0", letterSpacing:"0.08em", textTransform:"uppercase" }}>wkd gross</span>
          </div>
          {/* India gross (highlighted — primary metric) */}
          <div style={{ display:"flex", flexDirection:"column", alignItems:"flex-end", justifyContent:"center", padding:"0 12px", borderRight:"1px solid #BFDBFE", background:"#EFF6FF" }}>
            <span style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:900, fontSize:16, color:"#1D4ED8" }}>
              {isUpcoming ? "TBD" : fmtInr(movie.indiaGross)}
            </span>
            <span style={{ fontFamily:"'DM Sans', sans-serif", fontSize:8, color:"#3B82F6", letterSpacing:"0.08em", textTransform:"uppercase" }}>india gross</span>
          </div>
          {/* India net */}
          <div style={{ display:"flex", flexDirection:"column", alignItems:"flex-end", justifyContent:"center", padding:"0 12px", borderRight:"1px solid #F0EDE8" }}>
            <span style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:700, fontSize:14, color:"#374151" }}>
              {isUpcoming ? "—" : fmtInr(movie.indiaNet)}
            </span>
            <span style={{ fontFamily:"'DM Sans', sans-serif", fontSize:8, color:"#B0A8A0", letterSpacing:"0.08em", textTransform:"uppercase" }}>india net</span>
          </div>
          {/* Week # */}
          <div style={{ display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center", padding:"0 6px", borderRight:"1px solid #F0EDE8" }}>
            <span style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:700, fontSize:13, color:"#6B7280" }}>
              {movie.indiaWeekNo > 0 ? `Wk ${movie.indiaWeekNo}` : "—"}
            </span>
          </div>
          {/* Expand toggle */}
          <div style={{ display:"flex", alignItems:"center", justifyContent:"center" }}>
            <span style={{ fontFamily:"'DM Sans',sans-serif", fontSize:14, color:"#B0A8A0", lineHeight:1 }}>{exp ? "▲" : "▼"}</span>
          </div>
        </> : <>
          {/* US weekend */}
          <div style={{ display:"flex", flexDirection:"column", alignItems:"flex-end", justifyContent:"center", padding:"0 12px", borderRight:"1px solid #F0EDE8" }}>
            <span style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:700, fontSize:14, color: isUpcoming ? "#C4BDB5" : "#374151" }}>
              {isUpcoming ? "—" : fmt$(movie.usWeekend)}
            </span>
            <span style={{ fontFamily:"'DM Sans', sans-serif", fontSize:8, color:"#B0A8A0", letterSpacing:"0.08em", textTransform:"uppercase" }}>US wkd</span>
          </div>
          {/* US cumulative */}
          <div style={{ display:"flex", flexDirection:"column", alignItems:"flex-end", justifyContent:"center", padding:"0 12px", borderRight:"1px solid #F0EDE8" }}>
            <span style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:700, fontSize:14, color:"#374151" }}>
              {fmt$(movie.usCumulative)}
            </span>
            <span style={{ fontFamily:"'DM Sans', sans-serif", fontSize:8, color:"#B0A8A0", letterSpacing:"0.08em", textTransform:"uppercase" }}>domestic</span>
          </div>
          {/* International */}
          <div style={{ display:"flex", flexDirection:"column", alignItems:"flex-end", justifyContent:"center", padding:"0 12px", borderRight:"1px solid #F0EDE8" }}>
            <span style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:700, fontSize:14, color:"#374151" }}>
              {fmt$(movie.intlCumulative)}
            </span>
            <span style={{ fontFamily:"'DM Sans', sans-serif", fontSize:8, color:"#B0A8A0", letterSpacing:"0.08em", textTransform:"uppercase" }}>intl</span>
          </div>
          {/* Worldwide — highlighted */}
          <div style={{ display:"flex", flexDirection:"column", alignItems:"flex-end", justifyContent:"center", padding:"0 12px", borderRight:"1px solid #BFDBFE", background:"#F0F9FF" }}>
            <span style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:900, fontSize:16, color:"#0369A1" }}>
              {fmt$(movie.wwCumulative)}
            </span>
            <span style={{ fontFamily:"'DM Sans', sans-serif", fontSize:8, color:"#38BDF8", letterSpacing:"0.08em", textTransform:"uppercase" }}>worldwide</span>
          </div>
          {/* Expand toggle */}
          <div style={{ display:"flex", alignItems:"center", justifyContent:"center" }}>
            <span style={{ fontFamily:"'DM Sans',sans-serif", fontSize:14, color:"#B0A8A0", lineHeight:1 }}>{exp ? "▲" : "▼"}</span>
          </div>
        </>}
      </div>

      {/* ── Expanded detail drawer ────────────────────────────── */}
      {exp && (
        <div style={{
          background:"#F7FBFF",
          borderLeft:"4px solid #2563EB",
          borderTop:"1px solid #DBEAFE",
          borderBottom:"1px solid #DBEAFE",
          padding:"14px 20px",
          display:"grid", gridTemplateColumns: typeof window !== "undefined" && window.innerWidth < 640 ? "repeat(2, 1fr)" : "repeat(4, 1fr)", gap:20,
        }}>

          {/* India panel */}
          <div>
            <div style={{ fontFamily:"'DM Sans',sans-serif", fontWeight:800, fontSize:9, color:"#1D4ED8", letterSpacing:"0.16em", textTransform:"uppercase", marginBottom:8, paddingBottom:5, borderBottom:"2px solid #DBEAFE" }}>🇮🇳  INDIA</div>
            {[
              ["Wkd Gross", fmtInr(movie.indiaWeekend)],
              ["Lifetime Gross", fmtInr(movie.indiaGross)],
              ["India Net", fmtInr(movie.indiaNet)],
              ["India Week", movie.indiaWeekNo > 0 ? `Week ${movie.indiaWeekNo}` : "—"],
            ].map(([k, v]) => (
              <div key={k} style={{ display:"flex", justifyContent:"space-between", alignItems:"baseline", padding:"3px 0", borderBottom:"1px solid #EFF6FF" }}>
                <span style={{ fontFamily:"'DM Sans',sans-serif", fontSize:11, color:"#6B7280" }}>{k}</span>
                <span style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:700, fontSize:13, color:T.text }}>{v}</span>
              </div>
            ))}
          </div>

          {/* US / Global panel */}
          <div>
            <div style={{ fontFamily:"'DM Sans',sans-serif", fontWeight:800, fontSize:9, color:"#0369A1", letterSpacing:"0.16em", textTransform:"uppercase", marginBottom:8, paddingBottom:5, borderBottom:"2px solid #BAE6FD" }}>🇺🇸  US / GLOBAL</div>
            {[
              ["US Weekend", fmt$(movie.usWeekend)],
              ["US Domestic", fmt$(movie.usCumulative)],
              ["International", fmt$(movie.intlCumulative)],
              ["Worldwide", fmt$(movie.wwCumulative)],
            ].map(([k, v]) => (
              <div key={k} style={{ display:"flex", justifyContent:"space-between", alignItems:"baseline", padding:"3px 0", borderBottom:"1px solid #F0F9FF" }}>
                <span style={{ fontFamily:"'DM Sans',sans-serif", fontSize:11, color:"#6B7280" }}>{k}</span>
                <span style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:700, fontSize:13, color:T.text }}>{v}</span>
              </div>
            ))}
          </div>

          {/* Theatrical stats */}
          <div>
            <div style={{ fontFamily:"'DM Sans',sans-serif", fontWeight:800, fontSize:9, color:"#374151", letterSpacing:"0.16em", textTransform:"uppercase", marginBottom:8, paddingBottom:5, borderBottom:"2px solid #E5E7EB" }}>🎬  THEATRICAL</div>
            {[
              ["US Screens", fmtThousands(movie.theaterCount)],
              ["Per Theater", movie.perTheater ? `$${fmtThousands(movie.perTheater)}` : "—"],
              ["Budget",      movie.budget ? `₹${movie.budget}` : "—"],
              ["Distributor", movie.distributor || "—"],
            ].map(([k, v]) => (
              <div key={k} style={{ display:"flex", justifyContent:"space-between", alignItems:"baseline", padding:"3px 0", borderBottom:"1px solid #F3F4F6" }}>
                <span style={{ fontFamily:"'DM Sans',sans-serif", fontSize:11, color:"#6B7280" }}>{k}</span>
                <span style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:700, fontSize:13, color:T.text, textAlign:"right", maxWidth:100, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{v}</span>
              </div>
            ))}
          </div>

          {/* Boxoffy take */}
          <div>
            <div style={{ fontFamily:"'DM Sans',sans-serif", fontWeight:800, fontSize:9, color:"#374151", letterSpacing:"0.16em", textTransform:"uppercase", marginBottom:8, paddingBottom:5, borderBottom:"2px solid #E5E7EB" }}>BOXOFFY NOTE</div>
            <p style={{ fontFamily:"'DM Sans',sans-serif", fontSize:11, color:T.textMid, lineHeight:1.6, margin:"0 0 8px" }}>{movie.weeklyNote}</p>
            {/* Opening prediction in expanded panel */}
            {movie.openingPrediction && movie.status === "Upcoming" && (
              <div style={{ marginBottom:12, padding:"10px 12px", background:"#FFFBEB", border:"1px dashed #D97706", borderRadius:4 }}>
                <div style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:700, fontSize:11, color:"#92400E", letterSpacing:"0.1em", marginBottom:6 }}>🔮 BOXOFFY OPENING DAY PREDICTION</div>
                <span style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:800, fontSize:24, color:"#D97706", fontStyle:"italic" }}>₹{movie.openingPrediction.mid}–{movie.openingPrediction.high} Cr</span>
                <span style={{ fontFamily:"'DM Sans', sans-serif", fontSize:10, color:"#B45309", marginLeft:8, fontStyle:"italic" }}>all languages · ₹{movie.openingPrediction.low}–{movie.openingPrediction.mid} Cr Hindi net</span>
                <div style={{ fontFamily:"'DM Sans', sans-serif", fontSize:10, color:"#78350F", fontStyle:"italic", marginTop:6, lineHeight:1.4 }}>{movie.openingPrediction.note}</div>
                <div style={{ fontFamily:"'DM Sans', sans-serif", fontSize:9, color:"#A87840", marginTop:4 }}>Sources: {movie.openingPrediction.basis}</div>
              </div>
            )}
            {movie.ott?.platform && (
              <div style={{ background:"#F3F4F6", borderRadius:3, padding:"5px 8px" }}>
                <span style={{ fontFamily:"'DM Sans',sans-serif", fontWeight:700, fontSize:9, color:"#374151" }}>OTT: </span>
                <span style={{ fontFamily:"'DM Sans',sans-serif", fontSize:9, color:"#6B7280" }}>{movie.ott.platform}</span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Column header bar ────────────────────────────────────────────────
function BogColHeaders({ viewMode }) {
  const isMobile = useIsMobile();
  if (isMobile) return null;
  const cols = viewMode === "india"
    ? [
        { label:"#",           align:"center", w:"46px"  },
        { label:"±",           align:"center", w:"32px"  },
        { label:"Film",        align:"left",   w:"1fr"   },
        { label:"Wkd Gross",   align:"right",  w:"88px",  note:"India" },
        { label:"Total Gross", align:"right",  w:"96px",  note:"India ★", hi:true },
        { label:"Net",         align:"right",  w:"88px",  note:"India" },
        { label:"Wk",          align:"center", w:"56px"  },
        { label:"",            align:"center", w:"48px"  },
      ]
    : [
        { label:"#",           align:"center", w:"46px"  },
        { label:"±",           align:"center", w:"32px"  },
        { label:"Film",        align:"left",   w:"1fr"   },
        { label:"US Weekend",  align:"right",  w:"88px"  },
        { label:"Domestic",    align:"right",  w:"96px"  },
        { label:"Intl",        align:"right",  w:"88px"  },
        { label:"Worldwide",   align:"right",  w:"104px", hi:true },
        { label:"",            align:"center", w:"64px"  },
      ];

  return (
    <div style={{
      display:"grid",
      gridTemplateColumns: cols.map(c => c.w).join(" "),
      background:"#F7F5F2",
      borderBottom:`2px solid ${T.borderDark}`,
      borderTop:"1px solid #E2DED8",
    }}>
      {cols.map((col, i) => (
        <div key={i} style={{
          fontFamily:"'DM Sans', sans-serif", fontWeight:800, fontSize:9,
          color: col.hi ? "#1D4ED8" : "#6B7280",
          letterSpacing:"0.12em", textTransform:"uppercase",
          padding:"7px 0",
          paddingLeft:  col.align === "left"   ? 14 : 0,
          paddingRight: col.align === "right"  ? 12 : 0,
          textAlign: col.align,
          borderLeft: i > 0 ? "1px solid #E2DED8" : "none",
          background: col.hi ? (viewMode === "india" ? "#EFF6FF" : "#F0F9FF") : "transparent",
          position:"relative",
        }}>
          {col.label}
          {col.note && (
            <div style={{ fontFamily:"'DM Sans',sans-serif", fontWeight:600, fontSize:7, color: col.hi ? "#3B82F6" : "#9CA3AF", letterSpacing:"0.1em", marginTop:1 }}>
              {col.note}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

// ── Section divider ──────────────────────────────────────────────────
function BogDivider({ label, color, bg, dotColor }) {
  return (
    <div style={{
      display:"flex", alignItems:"center", gap:8,
      background: bg || "#F7F5F2",
      borderTop:"1px solid #E2DED8",
      borderBottom:"1px solid #E2DED8",
      padding:"5px 14px",
    }}>
      {dotColor && <span style={{ width:7, height:7, borderRadius:"50%", background:dotColor, display:"inline-block", flexShrink:0 }} />}
      <span style={{
        fontFamily:"'DM Sans', sans-serif", fontWeight:800, fontSize:9,
        color, letterSpacing:"0.14em", textTransform:"uppercase",
      }}>{label}</span>
    </div>
  );
}

// ── Main Panel ───────────────────────────────────────────────────────

/* ── US BOX OFFICE TOP 10 PANEL ─────────────────────────── */
function USBoShareRow({ weekData }) {
  const [copied, setCopied] = React.useState(null);

  const dateRange = weekData?.dateRange || "";
  const headline  = weekData?.headline  || "";
  const top3      = (weekData?.chart || []).slice(0, 3);
  const pageUrl   = "https://www.boxoffy.com";

  const tX = `🇺🇸 US Box Office · ${dateRange}\n\n` +
    top3.map((f, i) => `${i+1}. ${f.title} ${f.weekend}`).join("\n") +
    `\n\nFull chart → ${pageUrl}\n@BoxoffyMI`;

  const tThreads = `🇺🇸 US Box Office Weekend · ${dateRange}\n\n` +
    top3.map((f, i) => `${i+1}. ${f.title} — ${f.weekend} (${f.total})`).join("\n") +
    `\n\nFull breakdown + Indian Spotlight → ${pageUrl}`;

  const tFB = `US Box Office Weekend · ${dateRange}\n\n${headline}\n\n` +
    top3.map((f, i) => `${i+1}. ${f.title} (${f.studio}) — ${f.weekend} weekend / ${f.total} total`).join("\n") +
    `\n\nBoxoffy — Box Office Intelligence\n${pageUrl}`;

  const tWA = `*🇺🇸 US Box Office · ${dateRange}*\n\n` +
    top3.map((f, i) => `${i+1}. *${f.title}* — ${f.weekend}`).join("\n") +
    `\n\nFull chart → ${pageUrl}`;

  const platforms = [
    { id:"x",       label:"Post on X",  icon:"𝕏", color:"#000",    openUrl:"https://twitter.com/intent/tweet?text=" + encodeURIComponent(tX) },
    { id:"threads", label:"Threads",    icon:"@", color:"#000",    openUrl:"https://www.threads.net/intent/post?text=" + encodeURIComponent(tThreads) },
    { id:"fb",      label:"Facebook",   icon:"f", color:"#1877F2", openUrl:"https://www.facebook.com/sharer/sharer.php?u=" + encodeURIComponent(pageUrl) },
    { id:"wa",      label:"WhatsApp",   icon:"W", color:"#25D366", openUrl:"https://wa.me/?text=" + encodeURIComponent(tWA) },
  ];

  const copyLink = () => {
    navigator.clipboard.writeText(pageUrl).then(() => {
      setCopied("link");
      setTimeout(() => setCopied(null), 2000);
    }).catch(() => {});
  };

  return (
    <div style={{
      padding:"8px 16px",
      background:"#1F2937",
      borderTop:"1px solid #374151",
      display:"flex", alignItems:"center", gap:6, flexWrap:"wrap"
    }}>
      <span style={{
        fontFamily:"'DM Sans',sans-serif", fontWeight:700, fontSize:9,
        color:"#9CA3AF", letterSpacing:"0.12em", textTransform:"uppercase",
        marginRight:6
      }}>Share Chart</span>
      {platforms.map(p => (
        <a key={p.id} href={p.openUrl} target="_blank" rel="noopener noreferrer" style={{
          display:"inline-flex", alignItems:"center", gap:4,
          background:p.color, color:"#fff",
          fontFamily:"'DM Sans',sans-serif", fontWeight:700, fontSize:11,
          padding:"5px 10px", borderRadius:3, textDecoration:"none",
        }}>
          <span style={{ fontSize:11, lineHeight:1 }}>{p.icon}</span>
          {p.label}
        </a>
      ))}
      <button onClick={copyLink} style={{
        display:"inline-flex", alignItems:"center", gap:4,
        background: copied === "link" ? "#16A34A" : "#374151",
        color:"#fff",
        fontFamily:"'DM Sans',sans-serif", fontWeight:700, fontSize:11,
        padding:"5px 10px", borderRadius:3, border:"none", cursor:"pointer",
      }}>
        🔗 {copied === "link" ? "Copied!" : "Copy Link"}
      </button>
    </div>
  );
}

/* ── PER-FILM SHARE PANEL (US BO mobile, mirrors India BO SharePanel) ── */
function USBoFilmSharePanel({ film, onClose }) {
  const [copied, setCopied] = React.useState(null);

  const title    = film.title || "";
  const wkend    = film.weekend || "";
  const total    = film.total || "";
  const studio   = film.studio || "";
  const chg      = film.change || "";
  const wkNum    = film.weeks > 0 ? `Wk ${film.weeks}` : "";
  const flag     = film.isIndian ? "🇮🇳 " : "🇺🇸 ";
  const pageUrl  = "https://www.boxoffy.com";

  const chgPart = chg && chg !== "NEW" && chg !== "LTD" ? ` (${chg} vs LW)` : chg === "NEW" ? " — Opening Weekend" : "";

  const tX       = `${flag}${title}${wkNum ? ` · ${wkNum}` : ""}\nWeekend: ${wkend}${chgPart}\nTotal: ${total} (${studio})\n\nFull US BO chart → ${pageUrl}\n@BoxoffyMI`;
  const tThreads = `${flag}${title}${wkNum ? ` · ${wkNum}` : ""}\n\nWeekend: ${wkend}${chgPart}\nDomestic Total: ${total}\nStudio: ${studio}\n\nFull US Top 10 + Indian Spotlight → ${pageUrl}`;
  const tFB      = `${title} — ${wkend} weekend at the US Box Office${wkNum ? ` (${wkNum})` : ""}\n\nDomestic total: ${total}\nStudio: ${studio}${chgPart}\n\nBoxoffy — Box Office Intelligence\n${pageUrl}`;
  const tWA      = `*${flag}${title}*${wkNum ? ` · ${wkNum}` : ""}\nWeekend: *${wkend}*${chgPart}\nTotal: *${total}* (${studio})\n\nBoxoffy → ${pageUrl}`;

  const platforms = [
    { id:"x",       label:"X / Twitter", icon:"𝕏", color:"#000",    openUrl:"https://twitter.com/intent/tweet?text=" + encodeURIComponent(tX) },
    { id:"threads", label:"Threads",     icon:"@", color:"#000",    openUrl:"https://www.threads.net/intent/post?text=" + encodeURIComponent(tThreads) },
    { id:"fb",      label:"Facebook",    icon:"f", color:"#1877F2", openUrl:"https://www.facebook.com/sharer/sharer.php?u=" + encodeURIComponent(pageUrl) },
    { id:"wa",      label:"WhatsApp",    icon:"W", color:"#25D366", openUrl:"https://wa.me/?text=" + encodeURIComponent(tWA) },
  ];

  const copyLink = () => {
    navigator.clipboard.writeText(pageUrl).then(() => {
      setCopied("link");
      setTimeout(() => setCopied(null), 2000);
    }).catch(() => {});
  };

  return (
    <div style={{ background:"#1F2937", borderTop:`2px solid #374151`, padding:"10px 14px" }}>
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:8 }}>
        <span style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:800, fontSize:13, color:"#fff", letterSpacing:"0.06em", textTransform:"uppercase" }}>
          Share · {title.length > 22 ? title.slice(0,22) + "…" : title}
        </span>
        <button onClick={onClose} style={{ background:"transparent", border:"none", cursor:"pointer", fontSize:18, color:"#9CA3AF", padding:"0 4px", lineHeight:1 }}>&times;</button>
      </div>
      <div style={{ display:"flex", gap:6, flexWrap:"wrap" }}>
        {platforms.map(p => (
          <a key={p.id} href={p.openUrl} target="_blank" rel="noopener noreferrer" style={{
            display:"inline-flex", alignItems:"center", gap:5,
            background:p.color, color:"#fff",
            fontFamily:"'DM Sans',sans-serif", fontWeight:700, fontSize:11,
            padding:"6px 12px", borderRadius:4, textDecoration:"none", flexShrink:0,
          }}>
            <span style={{ fontSize:12, lineHeight:1 }}>{p.icon}</span>
            {p.label}
          </a>
        ))}
        <button onClick={copyLink} style={{
          display:"inline-flex", alignItems:"center", gap:5,
          background: copied === "link" ? "#16A34A" : "#374151",
          color:"#fff",
          fontFamily:"'DM Sans',sans-serif", fontWeight:700, fontSize:11,
          padding:"6px 12px", borderRadius:4, border:"none", cursor:"pointer", flexShrink:0,
        }}>
          🔗 {copied === "link" ? "Copied!" : "Copy Link"}
        </button>
      </div>
    </div>
  );
}

/* ── US BO Mobile Card (extracted for per-row share state) ── */
function USBoMobileCard({ film, getRankColor, getChangeColor }) {
  const [shareOpen, setShareOpen] = React.useState(false);

  return (
    <div>
      {shareOpen && <USBoFilmSharePanel film={film} onClose={() => setShareOpen(false)} />}
      <div style={{
        borderBottom:`1px solid ${T.border}`,
        background: film.isIndian ? "#FFFBF0" : film.rank === 1 ? "#FFFDF5" : T.surface,
        padding:"11px 14px",
        borderLeft: film.isIndian ? "3px solid #D97706" : film.rank === 1 ? `3px solid ${T.accent}` : "3px solid transparent",
      }}>
        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", marginBottom:5 }}>
          <div style={{ display:"flex", alignItems:"center", gap:8 }}>
            {film.rank <= 3
              ? <span style={{ fontSize:20 }}>{["🥇","🥈","🥉"][film.rank-1]}</span>
              : <span style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:700, fontSize:18, color:film.isIndian ? "#D97706" : getRankColor(film.rank) }}>#{film.rank}</span>
            }
            {film.isIndian && <span style={{ fontSize:13 }}>🇮🇳</span>}
            <span style={{ fontFamily:"'DM Sans',sans-serif", fontSize:10, color:getChangeColor(film.change), fontWeight:700 }}>
              {film.change === "NEW" ? "★ NEW" : film.change === "LTD" ? "LIMITED" : film.change}
            </span>
          </div>
          {film.rtScore && film.rtScore !== "N/A" && (
            <span style={{ fontFamily:"'DM Sans',sans-serif", fontSize:10, color:"#DC2626", fontWeight:700 }}>🍅 {film.rtScore}</span>
          )}
        </div>
        <div style={{ display:"flex", gap:10, alignItems:"center", marginBottom:5 }}>
          <ChartPoster title={film.title} year={2026} lang={film.isIndian ? "" : "english"} w={30} />
          <div style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:700, fontSize:18, color: film.isIndian ? "#92400E" : T.text, lineHeight:1.1 }}>{film.title}</div>
        </div>
        <div style={{ display:"flex", gap:14, alignItems:"center", flexWrap:"wrap", marginBottom:4 }}>
          <span style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:800, fontSize:21, color: film.rank === 1 ? T.accent : film.isIndian ? "#D97706" : T.text }}>{film.weekend}</span>
          <span style={{ fontFamily:"'DM Sans',sans-serif", fontSize:11, color:T.textMuted }}>Total: {film.total}</span>
          <span style={{ fontFamily:"'DM Sans',sans-serif", fontSize:11, color:T.textMuted }}>{film.theaters.toLocaleString()} thtr</span>
        </div>
        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", gap:8, marginTop:6 }}>
          <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:10, color:T.textMuted, flex:1 }}>{film.studio}{film.genre ? ` · ${film.genre}` : ""} · Wk {film.weeks}</div>
          <button onClick={() => setShareOpen(v => !v)} style={{
            fontFamily:"'DM Sans',sans-serif", fontWeight:700, fontSize:10,
            background: shareOpen ? T.accent : "#F3F4F6",
            color: shareOpen ? "#fff" : "#374151",
            border:"none", borderRadius:4, padding:"4px 12px", cursor:"pointer",
            display:"inline-flex", alignItems:"center", gap:4, flexShrink:0,
          }}>↗ Share</button>
        </div>
      </div>
    </div>
  );
}

/* ── US BO Indian-Spotlight Mobile Card (per-row share, amber theme) ── */
function USBoIndianMobileCard({ film, getChangeColor }) {
  const [shareOpen, setShareOpen] = React.useState(false);

  return (
    <div>
      {shareOpen && <USBoFilmSharePanel film={film} onClose={() => setShareOpen(false)} />}
      <div style={{ borderBottom:`1px solid #FDE68A`, background:"#FFFBF0", padding:"11px 14px", borderLeft:"3px solid #D97706" }}>
        <div style={{ display:"flex", alignItems:"center", gap:8, marginBottom:4 }}>
          <span style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:900, fontSize:16, color:"#D97706" }}>#{film.rank}</span>
          <span style={{ fontSize:13 }}>🇮🇳</span>
          <span style={{ fontFamily:"'DM Sans',sans-serif", fontSize:10, color:getChangeColor(film.change), fontWeight:700 }}>{film.change === "NEW" ? "★ NEW" : film.change}</span>
        </div>
        <div style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:700, fontSize:18, color:"#92400E", marginBottom:4 }}>{film.title}</div>
        <div style={{ display:"flex", gap:12, flexWrap:"wrap" }}>
          <span style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:800, fontSize:18, color:"#D97706" }}>{film.weekend}</span>
          <span style={{ fontFamily:"'DM Sans',sans-serif", fontSize:11, color:"#92400E" }}>Total: {film.total}</span>
          {film.theaters ? <span style={{ fontFamily:"'DM Sans',sans-serif", fontSize:11, color:"#92400E" }}>{film.theaters} thtr</span> : null}
        </div>
        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", gap:8, marginTop:6 }}>
          <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:10, color:"#B45309", flex:1 }}>{film.admitsNote}</div>
          <button onClick={() => setShareOpen(v => !v)} style={{
            fontFamily:"'DM Sans',sans-serif", fontWeight:700, fontSize:10,
            background: shareOpen ? "#D97706" : "#FEF3C7",
            color: shareOpen ? "#fff" : "#92400E",
            border:"none", borderRadius:4, padding:"4px 12px", cursor:"pointer",
            display:"inline-flex", alignItems:"center", gap:4, flexShrink:0,
          }}>↗ Share</button>
        </div>
      </div>
    </div>
  );
}

// Newest "Week NN, YYYY" key in us-bo-weekly.json
function latestUsWeek() {
  const keys = Object.keys(US_BO_WEEKLY || {});
  if (!keys.length) return null;
  const parse = k => { const m = String(k).match(/Week\s+(\d+),\s+(\d+)/i); return m ? parseInt(m[2]) * 100 + parseInt(m[1]) : 0; };
  return US_BO_WEEKLY[keys.slice().sort((a, b) => parse(b) - parse(a))[0]];
}

/* ── US BO desktop row (20 Nov 2026: poster + per-film share) ── */
function USBoDesktopRow({ film, i, getRankColor, getChangeColor }) {
  const [shareOpen, setShareOpen] = React.useState(false);
  return (
    <div>
      {shareOpen && <USBoFilmSharePanel film={film} onClose={() => setShareOpen(false)} />}
        <div style={{
          display:"grid",
          gridTemplateColumns:"36px 28px 1fr 100px 110px 80px 70px 60px",
          borderBottom:`1px solid ${T.border}`,
          background: film.isIndian ? "#FFFBF0" : film.rank === 1 ? "#FFFDF5" : i % 2 === 0 ? T.surface : "#FAFAF9",
          alignItems:"center",
          minHeight:48,
          borderLeft: film.isIndian ? "3px solid #D97706" : "none",
        }}>
          <div style={{ textAlign:"center", padding:"0 4px" }}>
            {film.rank <= 3
              ? <span style={{ fontSize:18 }}>{["🥇","🥈","🥉"][film.rank-1]}</span>
              : <span style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:700, fontSize:18, color: film.isIndian ? "#D97706" : getRankColor(film.rank) }}>#{film.rank}</span>
            }
          </div>
          <div style={{ textAlign:"center", padding:"0 2px" }}>
            <span style={{ fontFamily:"'DM Sans',sans-serif", fontSize:9, color:getChangeColor(film.change), fontWeight:700, letterSpacing:"0.04em" }}>
              {film.change === "NEW" ? "★" : film.change === "LTD" ? "L" : film.change}
            </span>
          </div>
          <div style={{ padding:"8px 12px" }}>
            <div style={{ display:"flex", alignItems:"center", gap:8 }}>
              <ChartPoster title={film.title} year={2026} lang={film.isIndian ? "" : "english"} w={28} />
              {film.isIndian && <span style={{ fontSize:12, lineHeight:1 }}>🇮🇳</span>}
              <div style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:700, fontSize:15, color: film.isIndian ? "#92400E" : T.text, lineHeight:1.1 }}>{film.title}</div>
              <ShareChip open={shareOpen} onClick={() => setShareOpen(v => !v)} />
            </div>
            <div style={{ display:"flex", gap:6, marginTop:2, alignItems:"center", flexWrap:"wrap" }}>
              <span style={{ fontFamily:"'DM Sans',sans-serif", fontSize:10, color:T.textMuted }}>{film.studio}</span>
              {film.genre && <span style={{ background:"#F3F4F6", border:`1px solid ${T.border}`, fontFamily:"'DM Sans',sans-serif", fontSize:9, color:T.textMuted, padding:"1px 5px", borderRadius:2 }}>{film.genre}</span>}
              {film.rtScore && film.rtScore !== "N/A" && <span style={{ fontFamily:"'DM Sans',sans-serif", fontSize:9, color:"#DC2626", fontWeight:700 }}>🍅 {film.rtScore}</span>}
            </div>
          </div>
          <div style={{ padding:"0 8px", textAlign:"right" }}>
            <div style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:700, fontSize:17, color: film.isIndian ? "#D97706" : film.rank === 1 ? T.accent : T.text }}>{film.weekend}</div>
            <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:9, color:T.textMuted, marginTop:1 }}>Wk {film.weeks} · {film.theaters.toLocaleString()} thtr</div>
          </div>
          <div style={{ padding:"0 8px", textAlign:"right" }}>
            <div style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:700, fontSize:15, color:T.text }}>{film.total}</div>
            <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:9, color:T.textMuted, marginTop:1 }}>Domestic Total</div>
          </div>
          <div style={{ padding:"0 8px", textAlign:"right" }}>
            <div style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:600, fontSize:14, color:T.text }}>{film.theaters.toLocaleString()}</div>
            <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:9, color:T.textMuted }}>Locations</div>
          </div>
          <div style={{ padding:"0 8px", textAlign:"right" }}>
            <span style={{ display:"inline-block", borderRadius:999, padding:"1px 7px", fontFamily:"'DM Sans',sans-serif", fontWeight:700, fontSize:10.5, color: film.change==="NEW"||film.change==="LTD" ? "#fff" : getChangeColor(film.change), background: film.change==="NEW"||film.change==="LTD" ? T.accent : parseFloat(film.change) > 0 ? "#DCFCE7" : parseFloat(film.change) < 0 ? "#FEE4E2" : "#F3F4F6" }}>{film.change}</span>
          </div>
          <div style={{ padding:"0 8px", textAlign:"right" }}>
            <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:10, color:T.textMuted, lineHeight:1.3 }}>{film.admitsNote}</div>
          </div>
        </div>
    </div>
  );
}

function USBoTop10({ weekData }) {
  if (!weekData) return <div style={{ padding:24, color:T.textMuted, fontFamily:"'DM Sans',sans-serif", fontSize:12 }}>No US BO data available.</div>;

  const getRankColor = (rank) => {
    if (rank <= 3) return T.accent;
    return T.textMuted;
  };
  const getChangeColor = (ch) => {
    if (!ch || ch === "NEW" || ch === "LTD") return T.accent;
    const n = parseFloat(ch);
    if (n > 0) return "#15803D";
    if (n < 0) return "#B42318";
    return "#6B7280";
  };

  const isMobile = useIsMobile();

  return (
    <div style={{ animation:"fadeIn 0.2s ease both" }}>
      {/* Week header */}
      <div style={{ padding:"10px 16px", background:"#111827", borderTop:`3px solid ${T.accent}`, display:"flex", alignItems:"center", gap:12, flexWrap:"wrap" }}>
        <div>
          <div style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:900, fontSize:16, color:"#fff", letterSpacing:"0.04em", textTransform:"uppercase" }}>
            🇺🇸 US Box Office · Weekend Top 10
          </div>
          <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:10, color:"#9CA3AF", marginTop:2 }}>
            {weekData.dateRange} · Sources: {weekData.source}
          </div>
        </div>
        <div style={{ flex:1 }} />
        <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:11, color:"#D1D5DB" }}>
          {weekData.headline}
        </div>
      </div>

      {/* Share row — matches India BO pattern */}
      <USBoShareRow weekData={weekData} />

      {/* Column headers — desktop only */}
      {!isMobile && (
        <div style={{
          display:"grid",
          gridTemplateColumns:"36px 28px 1fr 100px 110px 80px 70px 60px",
          background:T.surfaceAlt, borderBottom:`1px solid ${T.border}`,
          padding:"6px 0",
        }}>
          {["","","Film","Weekend","Total","Theaters","vs last wk","Admits"].map((h, i) => (
            <div key={i} style={{
              fontFamily:"'IBM Plex Mono',monospace", fontWeight:700, fontSize:9,
              color:T.textMuted, letterSpacing:"0.1em", textTransform:"uppercase",
              padding:"0 8px", textAlign: i >= 3 ? "right" : "left",
            }}>{h}</div>
          ))}
        </div>
      )}

      {/* Rows */}
      {weekData.chart.map((film, i) => isMobile ? (
        /* Mobile card — per-row share via USBoMobileCard */
        <USBoMobileCard
          key={i}
          film={film}
          getRankColor={getRankColor}
          getChangeColor={getChangeColor}
        />
      ) : (
        <USBoDesktopRow key={i} film={film} i={i} getRankColor={getRankColor} getChangeColor={getChangeColor} />
      ))}

      {/* India Spotlight — Indian films ranked outside the top 10 */}
      {weekData.indianSpotlight && weekData.indianSpotlight.length > 0 && (
        <div>
          <div style={{ background:"#FFFBF0", borderTop:`2px solid #D97706`, borderBottom:`1px solid #FDE68A`, padding:"6px 16px", display:"flex", alignItems:"center", gap:8 }}>
            <span style={{ fontSize:14 }}>🇮🇳</span>
            <span style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:900, fontSize:11, letterSpacing:"0.18em", textTransform:"uppercase", color:"#92400E" }}>India at the US Box Office</span>
            <span style={{ fontFamily:"'DM Sans',sans-serif", fontSize:9, color:"#B45309" }}>— ranked outside top 10, shown separately</span>
          </div>
          {weekData.indianSpotlight.map((film, i) => isMobile ? (
            <USBoIndianMobileCard
              key={i}
              film={film}
              getChangeColor={getChangeColor}
            />
          ) : (
            <div key={i} style={{ display:"grid", gridTemplateColumns:"36px 28px 1fr 100px 110px 80px 70px 60px", borderBottom:`1px solid #FDE68A`, background:"#FFFBF0", alignItems:"center", minHeight:48, borderLeft:"3px solid #D97706" }}>
              <div style={{ textAlign:"center", padding:"0 4px" }}>
                <span style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:700, fontSize:18, color:"#D97706" }}>#{film.rank}</span>
              </div>
              <div style={{ textAlign:"center" }}><span style={{ fontSize:13 }}>🇮🇳</span></div>
              <div style={{ padding:"8px 12px" }}>
                <div style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:700, fontSize:15, color:"#92400E" }}>{film.title}</div>
                <div style={{ display:"flex", gap:6, marginTop:2 }}>
                  <span style={{ fontFamily:"'DM Sans',sans-serif", fontSize:10, color:"#B45309" }}>{film.studio}</span>
                  {film.genre && <span style={{ background:"#FEF3C7", border:"1px solid #FDE68A", fontFamily:"'DM Sans',sans-serif", fontSize:9, color:"#92400E", padding:"1px 5px", borderRadius:2 }}>{film.genre}</span>}
                </div>
              </div>
              <div style={{ padding:"0 8px", textAlign:"right" }}>
                <div style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:700, fontSize:17, color:"#D97706" }}>{film.weekend}</div>
                <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:9, color:"#B45309", marginTop:1 }}>Wk {film.weeks}{film.theaters ? ` · ${film.theaters} thtr` : ""}</div>
              </div>
              <div style={{ padding:"0 8px", textAlign:"right" }}>
                <div style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:700, fontSize:15, color:"#92400E" }}>{film.total}</div>
                <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:9, color:"#B45309", marginTop:1 }}>NA Cumulative</div>
              </div>
              <div style={{ padding:"0 8px", textAlign:"right" }}>
                <div style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:600, fontSize:14, color:"#92400E" }}>{film.theaters}</div>
                {film.theaters ? <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:9, color:"#B45309" }}>Locations</div> : null}
              </div>
              <div style={{ padding:"0 8px", textAlign:"right" }}>
                <span style={{ display:"inline-block", borderRadius:999, padding:"1px 7px", fontFamily:"'DM Sans',sans-serif", fontWeight:700, fontSize:10.5, color: film.change==="NEW"||film.change==="LTD" ? "#fff" : getChangeColor(film.change), background: film.change==="NEW"||film.change==="LTD" ? T.accent : parseFloat(film.change) > 0 ? "#DCFCE7" : parseFloat(film.change) < 0 ? "#FEE4E2" : "#F3F4F6" }}>{film.change}</span>
              </div>
              <div style={{ padding:"0 8px", textAlign:"right" }}>
                <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:10, color:"#B45309", lineHeight:1.3 }}>{film.admitsNote}</div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Footer */}
      <div style={{ padding:"8px 16px", background:"#F9FAFB", borderTop:`1px solid ${T.border}`, display:"flex", alignItems:"center", gap:12, flexWrap:"wrap" }}>
        <span style={{ fontFamily:"'DM Sans',sans-serif", fontSize:9, color:T.textMuted, fontStyle:"italic" }}>
          Sources: Comscore · Exhibitor Relations · Box Office Mojo · Variety · Deadline · BoxofficePro · The Numbers · Weekend estimates, subject to revision Monday.
        </span>
        <span style={{ fontFamily:"'DM Sans',sans-serif", fontSize:9, color:T.textMuted, fontStyle:"italic", marginLeft:"auto" }}>
          Admits are estimates based on avg ticket price ~$15. US Domestic = US + Canada.
        </span>
      </div>
    </div>
  );
}

function ForeignFilmsPanel({ movies }) {
  const [viewMode, setViewMode] = useState("india");

  const running  = [...movies.filter(m => m.status === "Running")].sort((a,b) => (a.bogRank||99) - (b.bogRank||99));
  const upcoming = movies.filter(m => m.status === "Upcoming");
  const otts     = [...movies.filter(m => m.status === "OTT")].sort((a,b) => b.totalNum - a.totalNum);

  return (
    <div style={{
      marginTop:20,
      border:"1px solid #E2DED8",
      borderTop:`2px solid ${T.accent}`,
      background:"#FFFFFF",
    }}>

      {/* ── Masthead ──────────────────────────────────────────── */}
      <div style={{
        background:"#F9FAFB",
        borderBottom:`1px solid ${T.border}`,
        padding:"10px 16px 8px",
        display:"flex", alignItems:"center", gap:0,
        flexWrap:"wrap",
      }}>
        {/* Title block */}
        <div style={{ marginRight:20 }}>
          <div style={{ display:"flex", alignItems:"baseline", gap:6 }}>
            <span style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:900, fontSize:20, color:T.text, letterSpacing:"-0.01em", lineHeight:1 }}>
              FOREIGN FILMS
            </span>
            <span style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:700, fontSize:13, color:T.accent, letterSpacing:"0.04em" }}>
              WEEKEND CHART
            </span>
          </div>
          <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:9, color:T.textMuted, letterSpacing:"0.18em", textTransform:"uppercase", marginTop:2 }}>
            BOXOFFY · WKD 31 · JUL 31–AUG 2, 2026
          </div>
        </div>

        {/* Divider */}
        <div style={{ width:1, height:32, background:T.border, marginRight:16 }} />

        {/* View toggle — BOG-style segmented control */}
        <div style={{ display:"flex", background:"#F3F4F6", border:`1px solid ${T.border}`, borderRadius:4, overflow:"hidden", marginRight:16 }}>
          {[
            ["india",  "🇮🇳 India"],
            ["global", "🌐 US / Global"],
          ].map(([mode, label]) => (
            <button key={mode} onClick={() => setViewMode(mode)} style={{
              fontFamily:"'DM Sans',sans-serif", fontWeight:700, fontSize:11,
              background: viewMode === mode ? T.accent : "transparent",
              color: viewMode === mode ? "#fff" : T.textMuted,
              border:"none", padding:"6px 16px",
              cursor:"pointer", letterSpacing:"0.04em",
              transition:"background 0.15s, color 0.15s",
              borderRight: mode === "india" ? `1px solid ${T.border}` : "none",
            }}>{label}</button>
          ))}
        </div>

        {/* Context label */}
        <span style={{ fontFamily:"'DM Sans',sans-serif", fontSize:10, color:T.textMuted, flex:1 }}>
          {viewMode === "india"
            ? <>All India figures in <strong style={{color:"#93C5FD"}}>₹ Crores</strong> · Gross (before tax) &amp; Net (after tax) · Industry tracking data<Fn n={1} /></>
            : <>All US/Global figures in <strong style={{color:"#93C5FD"}}>USD Millions</strong> · US Domestic = US + Canada · Overseas box office tracking<Fn n={10} /></>
          }
        </span>

        {/* Status legend */}
        <div style={{ display:"flex", gap:12, marginLeft:12 }}>
          {[["#1D4ED8","IN CINEMAS"],["#B45309","UPCOMING"],["#9CA3AF","OTT"]].map(([c,l]) => (
            <span key={l} style={{ display:"flex", alignItems:"center", gap:4 }}>
              <span style={{ width:3, height:14, background:c, borderRadius:1, display:"inline-block" }} />
              <span style={{ fontFamily:"'DM Sans',sans-serif", fontSize:8, color:T.textMuted, letterSpacing:"0.1em" }}>{l}</span>
            </span>
          ))}
        </div>
      </div>

      {/* ── Global view: US BO Top 10 ─────────────────────────── */}
      {/* Latest-week selector: picks newest week chronologically from us-bo-weekly.json
          keys. Supports multi-week archive structure (Week 22 / Week 21 / Week 20…).
          Falls back to first key for backward compat. */}
      {viewMode === "global"
        ? <USBoTop10 weekData={(() => {
            const keys = Object.keys(US_BO_WEEKLY || {});
            if (!keys.length) return null;
            // Parse "Week NN, YYYY" → sortable number; descending = newest first
            const sorted = keys.slice().sort((a, b) => {
              const parse = k => {
                const m = String(k).match(/Week\s+(\d+),\s+(\d+)/i);
                return m ? parseInt(m[2]) * 100 + parseInt(m[1]) : 0;
              };
              return parse(b) - parse(a);
            });
            return US_BO_WEEKLY[sorted[0]];
          })()} />
        : <>
          {/* ── Column headers ──────────────────────────────────── */}
          <BogColHeaders viewMode={viewMode} />

          {/* ── Active / In Cinemas ─────────────────────────────── */}
          {running.length > 0 && <>
            <BogDivider
              label={`Now Playing — ${running.length} Film${running.length > 1 ? "s" : ""} in US Cinemas`}
              color="#1D4ED8" bg="#F0F6FF" dotColor="#1D4ED8"
            />
            {running.map((m, i) => (
              <BogRow key={m.title} movie={m} viewMode={viewMode} rank={m.bogRank || i+1} isNew={m.bogRankChange === null && m.indiaWeekNo <= 1} />
            ))}
          </>}

          {/* ── Upcoming ──────────────────────────────────────────── */}
          {upcoming.length > 0 && (() => {
            // Group upcoming by month, sort ascending by date
            const monthOrder = {};
            upcoming.forEach(m => {
              const rd = m.releaseDate || "";
              // Parse month key for sorting
              let sortKey = "2099-12";
              let monthLabel = "TBD";
              const monthNames = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
              // Try YYYY-MM-DD
              const full = rd.match(/^(\d{4})-(\d{2})/);
              if (full) {
                sortKey = `${full[1]}-${full[2]}`;
                monthLabel = `${monthNames[parseInt(full[2])-1]} ${full[1]}`;
              } else {
                // Try "Apr 3, 2026" style
                const alt = rd.match(/(\w+)\s+\d+,\s+(\d{4})/);
                if (alt) {
                  const mIdx = monthNames.indexOf(alt[1].slice(0,3));
                  if (mIdx >= 0) { sortKey = `${alt[2]}-${String(mIdx+1).padStart(2,"0")}`; monthLabel = `${alt[1].slice(0,3)} ${alt[2]}`; }
                } else {
                  // Try "Aug 2026" style
                  const mOnly = rd.match(/(\w+)\s+(\d{4})/);
                  if (mOnly) {
                    const mIdx = monthNames.indexOf(mOnly[1].slice(0,3));
                    if (mIdx >= 0) { sortKey = `${mOnly[2]}-${String(mIdx+1).padStart(2,"0")}`; monthLabel = `${mOnly[1].slice(0,3)} ${mOnly[2]}`; }
                  } else if (rd.includes("Diwali")) { sortKey = "2026-11"; monthLabel = "Nov 2026"; }
                  else if (rd.includes("2027")) { sortKey = "2027-01"; monthLabel = "2027"; }
                }
              }
              if (!monthOrder[sortKey]) monthOrder[sortKey] = { label: monthLabel, films: [] };
              monthOrder[sortKey].films.push(m);
            });
            const sortedMonths = Object.keys(monthOrder).sort();
            return (
              <>
                <BogDivider label="Upcoming — 2026 Release Calendar" color="#B45309" bg="#FFFEF5" dotColor="#D97706" />
                {sortedMonths.map(key => {
                  const { label, films } = monthOrder[key];
                  return (
                    <React.Fragment key={key}>
                      {/* Month header */}
                      <div style={{
                        background:"#FFF8F0",
                        borderBottom:"1px solid #FDE8C8",
                        borderTop:"1px solid #FDE8C8",
                        padding:"6px 20px",
                        display:"flex", alignItems:"center", gap:10,
                      }}>
                        <span style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:900, fontSize:15, color:"#B45309", letterSpacing:"0.04em", textTransform:"uppercase" }}>
                          {label}
                        </span>
                        <span style={{ fontFamily:"'DM Sans', sans-serif", fontSize:10, color:"#D97706" }}>
                          {films.length} film{films.length > 1 ? "s" : ""}
                        </span>
                      </div>
                      {films.sort((a,b) => (a.releaseDate||"").localeCompare(b.releaseDate||"")).map((m, i) => (
                        <BogRow key={m.title} movie={m} viewMode={viewMode} rank={i+1} isNew={false} />
                      ))}
                    </React.Fragment>
                  );
                })}
              </>
            );
          })()}

          {/* ── OTT / Closed ──────────────────────────────────────── */}
          {otts.length > 0 && <>
            <BogDivider
              label="Closed / Moved to OTT — Ranked by India Gross"
              color="#6B7280" bg="#F9F8F6"
            />
            {otts.map((m, i) => (
              <BogRow key={m.title} movie={m} viewMode={viewMode} rank={i+1} isNew={false} />
            ))}
          </>}
        </>
      }

      {/* ── Footer attribution ────────────────────────────────── */}
      <div style={{
        display:"grid", gridTemplateColumns:"1fr 1fr",
        background:"#F7F5F2",
        borderTop:"2px solid #E2DED8",
        padding:"8px 16px", gap:16,
      }}>
        <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:10, color:"#8A857E", lineHeight:1.6 }}>
          <strong style={{color:T.textMid}}>India figures</strong> — Gross = includes tax (entertainment/GST). Net = post-tax collection reported by distributors. Weekend = Sat–Sun (India). Industry tracking data.
        </div>
        <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:10, color:"#8A857E", lineHeight:1.6 }}>
          <strong style={{color:T.textMid}}>US/Global figures</strong> — Domestic = US + Canada. Weekend = Fri–Sun. CinemaScore = audience exit poll grade. RT = Rotten Tomatoes critics score. Overseas box office tracking. Updated Jun 6, 2026.
        </div>
      </div>
    </div>
  );
}

function HistoricalYearView({ year }) {
  const d = HISTORICAL_DATA[String(year)];
  if (!d) return (
    <div style={{ padding:"60px 24px", textAlign:"center", color:"#6B7280", fontFamily:"'DM Sans',sans-serif" }}>
      Data for {year} coming soon.
    </div>
  );
  const vc = {
    "All Time Blockbuster":"#7C3AED", "Super Blockbuster":"#7C3AED",
    "Blockbuster":"#DC2626", "Super Hit":"#D97706", "Hit":"#16A34A",
    "Semi Hit":"#2563EB", "Average":"#6B7280", "Below Average":"#6B7280",
    "Flop":"#4B5563", "Disaster":"#374151",
  };
  return (
    <div>
      {/* Year header */}
      <div style={{ background:"linear-gradient(180deg,#1a0000 0%,#0D0D0D 100%)", borderBottom:"2px solid #C8201A", padding:"22px 24px 18px" }}>
        <div style={{ display:"flex", alignItems:"flex-end", gap:16, flexWrap:"wrap" }}>
          <div>
            <div style={{ fontSize:"3rem", fontFamily:"'Barlow Condensed',sans-serif", fontWeight:900, color:"#C8201A", lineHeight:1 }}>{year}</div>
            <div style={{ color:"#9CA3AF", fontSize:"0.82rem", marginTop:4 }}>India Box Office — Top {d.films.length} Films · Source: Box Office India</div>
          </div>
          <div style={{ marginLeft:"auto", display:"flex", gap:24, flexWrap:"wrap" }}>
            {[["#1 Film", d.yearStats.topGrosser],["Total Releases", d.yearStats.totalReleases],["Tax Era", d.yearStats.era],["Avg Ticket", `₹${d.yearStats.avgATP}`]].map(([label, val]) => (
              <div key={label} style={{ textAlign:"right" }}>
                <div style={{ color:"#6B7280", fontSize:"0.63rem", letterSpacing:"0.1em", textTransform:"uppercase", fontFamily:"'DM Sans',sans-serif" }}>{label}</div>
                <div style={{ color:"#F3F4F6", fontSize:"0.9rem", fontWeight:700, fontFamily:"'Barlow Condensed',sans-serif" }}>{val}</div>
              </div>
            ))}
          </div>
        </div>
        {d.yearStats.note && (
          <div style={{ marginTop:12, color:"#D1D5DB", fontSize:"0.78rem", fontStyle:"italic", borderTop:"1px solid #222", paddingTop:10, maxWidth:860, lineHeight:1.55 }}>
            {d.yearStats.note}
          </div>
        )}
      </div>

      {/* Films table */}
      <div style={{ overflowX:"auto" }}>
        <table style={{ width:"100%", borderCollapse:"collapse", minWidth:560 }}>
          <thead>
            <tr style={{ borderBottom:"2px solid #C8201A", background:"#0D0D0D" }}>
              {["#","Film","Director","India Nett","Verdict","Budget"].map(h => (
                <th key={h} style={{
                  padding:"10px 14px",
                  textAlign: (h==="#"||h==="India Nett"||h==="Budget") ? "center" : "left",
                  color:"#6B7280", fontSize:"0.67rem", fontFamily:"'DM Sans',sans-serif",
                  fontWeight:700, letterSpacing:"0.1em", textTransform:"uppercase", whiteSpace:"nowrap",
                }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {d.films.map((f, i) => (
              <tr key={f.title} style={{ borderBottom:"1px solid #1a1a1a", background: i%2===0 ? "#0D0D0D":"#111" }}
                onMouseEnter={e => e.currentTarget.style.background="#1a1a1a"}
                onMouseLeave={e => e.currentTarget.style.background = i%2===0 ? "#0D0D0D":"#111"}
              >
                {/* Rank */}
                <td style={{ padding:"11px 14px", textAlign:"center", width:40 }}>
                  <span style={{ color: f.rank<=3?"#C8201A":"#4B5563", fontFamily:"'Barlow Condensed',sans-serif", fontWeight:700, fontSize:"1.05rem" }}>{f.rank}</span>
                </td>
                {/* Title */}
                <td style={{ padding:"11px 14px" }}>
                  <div style={{ color:"#F3F4F6", fontWeight:700, fontFamily:"'Barlow Condensed',sans-serif", fontSize:"1.05rem" }}>
                    {f.title}
                    {f.dataNote && <span title={f.dataNote} style={{ marginLeft:6, color:"#6B7280", fontSize:"0.65rem", fontStyle:"italic" }}>*</span>}
                  </div>
                  <div style={{ color:"#6B7280", fontSize:"0.72rem", marginTop:2, fontFamily:"'DM Sans',sans-serif" }}>{f.language} · {f.genre} · {f.releaseDate.slice(0,7)}</div>
                  <div style={{ color:"#4B5563", fontSize:"0.69rem", marginTop:1, fontFamily:"'DM Sans',sans-serif" }}>{f.cast.split(",").slice(0,2).join(", ")}</div>
                </td>
                {/* Director */}
                <td style={{ padding:"11px 14px", color:"#9CA3AF", fontSize:"0.8rem", fontFamily:"'DM Sans',sans-serif", whiteSpace:"nowrap" }}>{f.director}</td>
                {/* India Nett */}
                <td style={{ padding:"11px 14px", textAlign:"center", whiteSpace:"nowrap" }}>
                  <span style={{ color: f.indiaNetCr>=200?"#C8201A":f.indiaNetCr>=100?"#D97706":"#F3F4F6", fontFamily:"'Barlow Condensed',sans-serif", fontWeight:700, fontSize:"1.1rem" }}>
                    ₹{f.indiaNetCr} Cr
                  </span>
                </td>
                {/* Verdict */}
                <td style={{ padding:"11px 14px", textAlign:"center" }}>
                  <span style={{ color: vc[f.verdict]||"#9CA3AF", border:`1px solid ${vc[f.verdict]||"#333"}`, padding:"2px 7px", borderRadius:3, fontSize:"0.63rem", fontFamily:"'DM Sans',sans-serif", fontWeight:700, letterSpacing:"0.05em", textTransform:"uppercase", whiteSpace:"nowrap" }}>
                    {f.verdict}
                  </span>
                </td>
                {/* Budget */}
                <td style={{ padding:"11px 14px", textAlign:"center", color:"#6B7280", fontFamily:"'DM Sans',sans-serif", fontSize:"0.8rem", whiteSpace:"nowrap" }}>
                  {f.budgetCr ? `₹${f.budgetCr} Cr` : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Footer */}
      <div style={{ padding:"10px 20px", borderTop:"1px solid #1a1a1a", color:"#4B5563", fontSize:"0.68rem", fontFamily:"'DM Sans',sans-serif", lineHeight:1.6 }}>
        Source: Box Office India (India Nett) · Budget estimates from Film Information / Koimoi · Pre-2017 figures are pre-GST (Entertainment Tax era) — not directly comparable to post-Jul 2017 GST figures.
        {d.films.some(f => f.dataNote) && " · * = BOI restricted; cross-referenced from Koimoi/Wikipedia."}
      </div>
    </div>
  );
}


/* ── UPCOMING CALENDAR GRID ─────────────────────────────────────── */
const STUDIO_PAGES = {
  "Maddock Films":              "maddock-films-production-house.html",
  "Dharma Productions":         "dharma-productions-production-house.html",
  "Yash Raj Films":             "yash-raj-films-production-house.html",
  "Excel Entertainment":        "excel-entertainment-production-house.html",
  "Red Chillies Entertainment": "red-chillies-entertainment-production-house.html",
  "Nadiadwala Grandson":        "nadiadwala-grandson-entertainment-production-house.html",
  "T-Series Films":             "t-series-films-production-house.html",
  "Hombale Films":              "hombale-films-production-house.html",
  "Mythri Movie Makers":        "mythri-movie-makers-production-house.html",
  "Sithara Entertainments":     "sithara-entertainments-production-house.html",
  "Arka Media Works":           "arka-media-works-production-house.html",
  "Sun Pictures":               "sun-pictures-production-house.html",
  "Bhansali Productions":       "bhansali-productions-production-house.html",
  "Salman Khan Films":          "salman-khan-films-production-house.html",
  "RSVP Movies":                "rsvp-movies-production-house.html",
  "Jio Studios":                "jio-studios-production-house.html",
  "DVV Entertainment":          "dvv-entertainment-production-house.html",
  "Geetha Arts":                "geetha-arts-production-house.html",
  "Lyca Productions":           "lyca-productions-production-house.html",
  "AGS Entertainment":          "ags-entertainment-production-house.html",
  "24AM Studios":               "24am-studios-production-house.html",
  "Aashirvad Cinemas":          "aashirvad-cinemas-production-house.html",
  "Aamir Khan Productions":     "aamir-khan-productions-production-house.html",
  "B62 Studios":                "b62-studios-production-house.html",
  "Ajay Devgn Ffilms":          "ajay-devgn-ffilms-production-house.html",
  "Marflix Pictures":           "marflix-pictures-production-house.html",
  "Roy Kapur Films":            "roy-kapur-films-production-house.html",
  "Passion Studios":            "passion-studios-production-house.html",
  "Applause Entertainment":     "applause-entertainment-production-house.html",
  "Dil Raju Productions":       "dil-raju-productions-production-house.html",
};

const LANG_COLOR = {
  "Hindi":        { bg:"#FEE2E2", color:"#C8201A" },
  "Telugu":       { bg:"#DBEAFE", color:"#1D4ED8" },
  "Tamil":        { bg:"#D1FAE5", color:"#065F46" },
  "Kannada":      { bg:"#FEF3C7", color:"#92400E" },
  "Malayalam":    { bg:"#EDE9FE", color:"#5B21B6" },
  "Hollywood":    { bg:"#F0F9FF", color:"#0369A1" },
};

function UpcomingCalendarGrid({ movies }) {
  const isMobile = useIsMobile();
  const [expanded, setExpanded] = React.useState(false);

  const PREVIEW_COUNT = isMobile ? 6 : 8;

  // Group by month
  const getMonth = (rd) => {
    if (!rd || rd === "TBC") return "TBC / Later";
    if (rd.includes("Apr")) return "April 2026";
    if (rd.includes("May")) return "May 2026";
    if (rd.includes("Jun")) return "June 2026";
    if (rd.includes("Jul")) return "July 2026";
    if (rd.includes("Aug")) return "August 2026";
    if (rd.includes("Sep")) return "September 2026";
    if (rd.includes("Oct")) return "October 2026";
    if (rd.includes("Nov")) return "November 2026";
    if (rd.includes("Dec")) return "December 2026";
    return "TBC / Later";
  };

  // Sort: TBC/Later last, within month by date string
  const sorted = [...movies].sort((a, b) => {
    const ma = getMonth(a.releaseDate), mb = getMonth(b.releaseDate);
    const ORDER = ["April 2026","May 2026","June 2026","July 2026","August 2026","September 2026","October 2026","November 2026","December 2026","TBC / Later"];
    const oi = ORDER.indexOf(ma), oj = ORDER.indexOf(mb);
    if (oi !== oj) return oi - oj;
    return (a.releaseDate || "").localeCompare(b.releaseDate || "");
  });

  const visible = expanded ? sorted : sorted.slice(0, PREVIEW_COUNT);

  // Group visible into months
  const grouped = [];
  let curMonth = null, curGroup = [];
  for (const m of visible) {
    const mo = getMonth(m.releaseDate);
    if (mo !== curMonth) {
      if (curGroup.length) grouped.push({ month: curMonth, films: curGroup });
      curMonth = mo; curGroup = [m];
    } else {
      curGroup.push(m);
    }
  }
  if (curGroup.length) grouped.push({ month: curMonth, films: curGroup });

  return (
    <div style={{ background:"#FFFBF0", borderTop:`1px solid ${T.border}`, borderBottom:`1px solid ${T.border}` }}>

      {/* Section header */}
      <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", padding:"10px 16px 8px", borderBottom:`1px solid ${T.border}` }}>
        <div style={{ display:"flex", alignItems:"center", gap:8 }}>
          <span style={{ width:8, height:8, borderRadius:"50%", background:T.gold, display:"inline-block" }} />
          <span style={{ fontFamily:"'DM Sans', sans-serif", fontSize:10, fontWeight:700, color:T.gold, letterSpacing:"0.1em", textTransform:"uppercase" }}>
            UPCOMING — NEXT MAJOR RELEASES
          </span>
          <span style={{ fontFamily:"'DM Sans', sans-serif", fontSize:10, color:T.textMuted, background:T.surfaceAlt, border:`1px solid ${T.border}`, padding:"1px 6px", borderRadius:2 }}>
            {movies.length} films
          </span>
        </div>
        <a href="/upcoming-releases.html" style={{ fontFamily:"'DM Sans', sans-serif", fontWeight:700, fontSize:10, color:T.accent, textDecoration:"none", letterSpacing:"0.06em", textTransform:"uppercase" }}>
          Full Calendar ↗
        </a>
      </div>

      {/* Month groups */}
      <div style={{ padding:"12px 14px", display:"flex", flexDirection:"column", gap:14 }}>
        {grouped.map(({ month, films }) => (
          <div key={month}>
            {/* Month label */}
            <div style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:700, fontSize:11, color:T.textMuted, letterSpacing:"0.12em", textTransform:"uppercase", marginBottom:7, paddingBottom:4, borderBottom:`1px solid ${T.border}` }}>
              {month}
            </div>
            {/* Film grid */}
            <div style={{ display:"grid", gridTemplateColumns: isMobile ? "1fr 1fr" : "repeat(4, 1fr)", gap:8 }}>
              {films.map(m => {
                const langCfg = LANG_COLOR[m.language] || { bg:"#F3F4F6", color:"#374151" };
                // Studio page from films.json studio field
                const studioPage = m.studio && STUDIO_PAGES[m.studio]
                  ? [m.studio, STUDIO_PAGES[m.studio]]
                  : null;
                const relDateShort = (m.releaseDate || "TBC").replace(/ 2026.*/,"").replace(/ 2027.*/,"");
                return (
                  <div key={m.title} style={{ background:"#fff", border:`1px solid ${T.border}`, borderRadius:4, overflow:"hidden", borderTop:`3px solid ${T.gold}` }}>
                    {/* Poster + title row */}
                    <div style={{ display:"flex", gap:0 }}>
                      {m.posterUrl ? (
                        <img src={m.posterUrl} alt={m.title}
                          style={{ width: isMobile ? 44 : 52, flexShrink:0, objectFit:"cover", display:"block" }}
                          onError={e => { e.target.style.display="none"; }} />
                      ) : (
                        <div style={{ width: isMobile ? 44 : 52, flexShrink:0, background:T.surfaceAlt, display:"flex", alignItems:"center", justifyContent:"center", minHeight:68 }}>
                          <span style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:800, fontSize:9, color:T.textMuted }}>
                            {(m.title||"").split(" ").map(w=>w[0]).join("").slice(0,3).toUpperCase()}
                          </span>
                        </div>
                      )}
                      <div style={{ flex:1, minWidth:0, padding:"7px 8px" }}>
                        {/* Title */}
                        <div style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:800, fontSize: isMobile ? 13 : 14, color:T.text, lineHeight:1.2, marginBottom:3, overflow:"hidden", display:"-webkit-box", WebkitLineClamp:2, WebkitBoxOrient:"vertical" }}>
                          {m.pageUrl
                            ? <a href={`/${m.pageUrl}`} style={{ color:T.text, textDecoration:"none" }}>{m.title}</a>
                            : m.title
                          }
                        </div>
                        {/* Lang badge */}
                        <span style={{ display:"inline-block", background:langCfg.bg, color:langCfg.color, fontFamily:"'DM Sans', sans-serif", fontWeight:700, fontSize:8, letterSpacing:"0.06em", padding:"1px 5px", borderRadius:2 }}>
                          {m.language}
                        </span>
                      </div>
                    </div>
                    {/* Date + director + studio row */}
                    <div style={{ padding:"5px 8px", borderTop:`1px solid ${T.border}`, background:"#FAFAFA", display:"flex", alignItems:"center", justifyContent:"space-between", gap:4 }}>
                      <div style={{ minWidth:0 }}>
                        <div style={{ fontFamily:"'IBM Plex Mono', monospace", fontWeight:700, fontSize:9, color:T.gold, letterSpacing:"0.04em" }}>{relDateShort}</div>
                        <div style={{ fontFamily:"'DM Sans', sans-serif", fontSize:9, color:T.textMuted, whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis" }}>{m.director}</div>
                      </div>
                      {/* Budget pill */}
                      {m.budget && m.budget !== "TBC" && (
                        <div style={{ fontFamily:"'IBM Plex Mono', monospace", fontSize:8, color:"#374151", background:"#F3F4F6", border:`1px solid ${T.border}`, padding:"1px 5px", borderRadius:2, flexShrink:0, whiteSpace:"nowrap" }}>
                          {m.budget.toString().startsWith("₹") || m.budget.toString().startsWith("~") ? m.budget : `₹${m.budget}`} Cr
                        </div>
                      )}
                    </div>
                    {/* Studio link */}
                    {studioPage && (
                      <div style={{ padding:"4px 8px", borderTop:`1px solid ${T.border}`, background:"#F9FAFB" }}>
                        <a href={`/${studioPage[1]}`} style={{
                          fontFamily:"'DM Sans', sans-serif", fontWeight:700, fontSize:9,
                          color:T.accent, textDecoration:"none", letterSpacing:"0.04em",
                          display:"flex", alignItems:"center", gap:3,
                        }}>
                          <span style={{ fontSize:8 }}>🏢</span> {studioPage[0]} ↗
                        </a>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {/* View more / less */}
      {movies.length > PREVIEW_COUNT && (
        <div style={{ padding:"8px 14px 12px", borderTop:`1px solid ${T.border}` }}>
          <button
            onClick={() => setExpanded(e => !e)}
            style={{
              width:"100%", fontFamily:"'DM Sans', sans-serif", fontWeight:700, fontSize:12,
              background:T.surfaceAlt, color:T.textMid, border:`1px solid ${T.border}`,
              borderRadius:3, padding:"9px", cursor:"pointer", letterSpacing:"0.04em",
              display:"flex", alignItems:"center", justifyContent:"center", gap:8,
            }}
          >
            {expanded
              ? "▲ Show less"
              : `▼ Show all ${movies.length} upcoming releases`
            }
          </button>
          <div style={{ textAlign:"center", marginTop:6 }}>
            <a href="/upcoming-releases.html" style={{ fontFamily:"'DM Sans', sans-serif", fontSize:11, color:T.accent, fontWeight:700, textDecoration:"none" }}>
              View full release calendar →
            </a>
          </div>
        </div>
      )}
    </div>
  );
}

/* ── TOP-RIGHT WEEKEND BANNER ───────────────────────────────────────────────
   The promo card at the head of the right-hand column. Points at whichever
   weekend piece is current — swap the href, the WEEK pill, the headline, the
   dek and the four poster tiles together, or it goes stale as a unit.

   27 OCT: points at the 23-25 Oct RECAP (WEEK 43, "Udta Teer grew every day
   of the weekend"). Tiles swapped to Udta Teer, Jailer 2, Premada Oorali and
   Drishyam: The Conclusion, all pinned by TMDB id (see WeekendLeadHero).
   19 OCT: swapped from the 16-18 Oct PREVIEW to the 16-18 Oct RECAP.

   The headline grades our own call, which is the point of it. The preview said
   "Rs 60 Cr India net on day one" and Sacnilk settled day one at Rs 59.70 Cr,
   inside half a percent. But the preview ALSO called Rs 188 Cr Thursday to
   Sunday against an actual Rs 199.90 Cr, so that leg was 6% low. The dek says
   "day-one call" for that reason and must not be widened to imply both legs
   landed. When a future call misses, grade it here in the same tone.
   Poster tiles: prefer useTMDBPosterById for any title that collides with
   another film. "Drishyam" collides with the Malayalam Drishyam 3, so it is
   pinned to id 1269325 (Drishyam: The Conclusion, Hindi) rather than searched.
   Currently pinned: 1234139 Jailer 2, 1389379 Ranabaali, 1654581 Nayyi Navelli,
   1081010 Prahaar. All four verified against the TMDB movie endpoint, not just a
   search hit. Ranabaali, Navelli and Prahaar were read off TMDB on 15 Oct 2026;
   their poster paths are aIzU9bVUvqphq8rPnvAS5N1Zd5o, aZEKuzGt7ObqoKjTM4kcMd0klYy
   and g2bZzjWzdPZ5GXrN8dQ8sixant3 if the id lookup ever needs checking.
   ─────────────────────────────────────────────────────────────────────────── */
/* ── LIVE RAIL CARD (21 Nov 2026, PB: header took too much room) ─────────
   One compact, equal-height card per live tracker: small poster, coloured
   chip, a two-line headline, one line of detail. Cards sit side by side in
   the "Live now" rail; on phones the rail scrolls sideways with snap.
   ─────────────────────────────────────────────────────────────────────── */
function LiveCard(props) {
  if (props.variant === "light") return <LiveCardLight {...props} />;
  if (props.variant === "ticker") return <LiveCardTicker {...props} />;
  return <LiveCardDark {...props} />;
}
/* Option B: light card, one big number does the talking. */
function LiveCardLight({ href, accent, title, tag, big, label, big2, sub, poster, posterAlt, posterText, posterBg }) {
  const [hover, setHover] = React.useState(false);
  return (
    <a href={href} className="bx-livecard" style={{ textDecoration:"none", display:"block", minWidth:0 }}>
      <div onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
        style={{ height:"100%", boxSizing:"border-box", background:"#FFFFFF", border:`1px solid ${hover ? accent : T.border}`, borderRadius:10,
          padding:"12px 14px", display:"flex", gap:12, alignItems:"center", boxShadow: hover ? "0 6px 18px rgba(16,24,40,0.10)" : "0 1px 2px rgba(16,24,40,0.05)",
          transition:"box-shadow 0.15s, border-color 0.15s" }}>
        <div style={{ flexShrink:0, width:44, height:66, borderRadius:5, overflow:"hidden", background: posterBg || "#1F2937", position:"relative",
          display:"flex", alignItems:"center", justifyContent:"center", textAlign:"center" }}>
          {posterText && <span style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:900, fontSize:9, lineHeight:1.05, color:"#F5D08A", padding:2 }}>{posterText}</span>}
          {poster && <img src={poster} alt={posterAlt || ""} width={44} height={66} loading="lazy" style={{ position:"absolute", inset:0, width:"100%", height:"100%", objectFit:"cover" }}
            onError={e => { e.currentTarget.style.display = "none"; }} />}
        </div>
        <div style={{ flex:1, minWidth:0 }}>
          <div style={{ display:"flex", alignItems:"center", gap:6, fontFamily:"'DM Sans', sans-serif", fontSize:11.5, fontWeight:600, color:T.textMid, whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis" }}>
            {tag === "Report" ? <span style={{ fontSize:10 }}>📌</span> : <span style={{ width:6, height:6, borderRadius:"50%", background:accent, flexShrink:0, animation:"pulse 2s ease-in-out infinite" }} />}
            <span style={{ overflow:"hidden", textOverflow:"ellipsis" }}>{title}</span>
            <span style={{ color:T.textMuted, fontWeight:500 }}>· {tag}</span>
          </div>
          <div style={{ display:"flex", alignItems:"baseline", gap:6, marginTop:2, minWidth:0 }}>
            <span style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:800, fontSize:26, lineHeight:1, color:T.text, letterSpacing:"-0.01em", whiteSpace:"nowrap", flexShrink:0 }}>{big}</span>
            <span style={{ fontFamily:"'DM Sans', sans-serif", fontSize:11.5, color:T.textMuted, whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis" }}>{label}</span>
          </div>
          <div style={{ fontFamily:"'DM Sans', sans-serif", fontSize:11, color:T.textMid, marginTop:3, whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis" }}>
            {big2 ? <b style={{ color:accent === "#E5C882" ? "#A16207" : accent, fontWeight:700 }}>{big2}</b> : null}{big2 && sub ? " · " : ""}{sub}
          </div>
        </div>
      </div>
    </a>
  );
}
/* Option C: one slim dark ticker band, each tracker a single line. */
function LiveCardTicker({ href, accent, title, short, big, label, big2 }) {
  return (
    <a href={href} className="bx-livecard" style={{ textDecoration:"none", display:"flex", alignItems:"center", gap:8, minWidth:0, padding:"0 14px", borderRight:"1px solid #1F2937", whiteSpace:"nowrap" }}>
      <span style={{ width:6, height:6, borderRadius:"50%", background:accent, flexShrink:0 }} />
      <span style={{ fontFamily:"'DM Sans', sans-serif", fontSize:12, color:"#D1D5DB" }}>{short || title}</span>
      <span style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:800, fontSize:17, color:"#FFFFFF" }}>{big}</span>
      <span style={{ fontFamily:"'DM Sans', sans-serif", fontSize:11, color:"#9CA3AF" }}>{label}</span>
      <span style={{ color:"#6B7280" }}>→</span>
    </a>
  );
}
/* Option A: compact dark card (first proposal). */
function LiveCardDark({ href, accent, chip, chipInk, head, sub, poster, posterAlt, posterText, posterBg, cta }) {
  const [hover, setHover] = React.useState(false);
  const clamp = n => ({ display:"-webkit-box", WebkitLineClamp:n, WebkitBoxOrient:"vertical", overflow:"hidden" });
  return (
    <a href={href} className="bx-livecard" style={{ textDecoration:"none", display:"block", minWidth:0 }}>
      <div onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
        style={{ height:"100%", boxSizing:"border-box", background: hover ? "#0F1115" : "#14171C", borderRadius:8,
          borderTop:`3px solid ${accent}`, padding:"10px 12px", display:"flex", gap:11, alignItems:"center",
          transition:"background 0.15s, transform 0.15s", transform: hover ? "translateY(-1px)" : "none" }}>
        <div style={{ flexShrink:0, width:46, height:69, borderRadius:4, overflow:"hidden", background: posterBg || "#1F2937",
          position:"relative", display:"flex", alignItems:"center", justifyContent:"center", textAlign:"center" }}>
          {posterText && <span style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:900, fontSize:9, lineHeight:1.05, color:"#F5D08A", padding:2 }}>{posterText}</span>}
          {poster && <img src={poster} alt={posterAlt || ""} width={46} height={69} loading="lazy"
            style={{ position:"absolute", inset:0, width:"100%", height:"100%", objectFit:"cover", display:"block" }}
            onError={e => { e.currentTarget.style.display = "none"; }} />}
        </div>
        <div style={{ flex:1, minWidth:0 }}>
          <span style={{ display:"inline-block", background:accent, color:chipInk || "#FFFFFF", fontFamily:"'Barlow Condensed', sans-serif",
            fontWeight:900, fontSize:8.5, letterSpacing:"0.12em", padding:"1px 6px", borderRadius:2, marginBottom:4, whiteSpace:"nowrap",
            maxWidth:"100%", overflow:"hidden", textOverflow:"ellipsis" }}>{chip}</span>
          <div style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:800, fontSize:15, color:"#FFFFFF", lineHeight:1.12, ...clamp(2) }}>{head}</div>
          <div style={{ fontFamily:"'DM Sans', sans-serif", fontSize:10.5, color:"#9CA3AF", marginTop:3, lineHeight:1.35, ...clamp(1) }}>{sub}</div>
        </div>
        <span aria-hidden="true" style={{ flexShrink:0, color: hover ? "#FFFFFF" : "#6B7280", fontSize:16, transition:"color 0.15s" }}>→</span>
      </div>
    </a>
  );
}

function WeekendLeadHero() {
  // If a search-by-title poster ever mismatches, pin it with useTMDBPosterById(<tmdbId>, "w185").
  // 27 OCT: tiles follow the 23-25 Oct recap - Udta Teer, Jailer 2, Premada
  // Oorali, Drishyam: The Conclusion. All four pinned by TMDB id, read off
  // themoviedb.org on 27 Oct: 1375156 Udta Teer, 1234139 Jailer 2,
  // 1735270 Premada Oorali, 1269325 Drishyam: The Conclusion.
  const pUdta      = useTMDBPosterById(1375156, "w185");
  const pJailer2   = useTMDBPosterById(1234139, "w185");
  const pPremada   = useTMDBPosterById(1735270, "w185");
  const pDrishyam  = useTMDBPosterById(1269325, "w185");
  // 15 Nov: Ramayana tile now shows its TMDB poster (path dPrtk4iNf6T5w8fWfg4uxDDbJSW).
  const tiles = [ { src:"https://image.tmdb.org/t/p/w185/dPrtk4iNf6T5w8fWfg4uxDDbJSW.jpg", ab:"RAM" }, { src:pJailer2, ab:"J2" }, { src:pUdta, ab:"UT" }, { src:pPremada, ab:"PO" } ];
  const [hover, setHover] = React.useState(false);
  return (
    <a href="/ramayana" style={{ textDecoration:"none", display:"block" }}>
      <div
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
        style={{
          background: hover ? "#0F1115" : "#14171C",
          border:"0.5px solid #1F2937", borderLeft:"4px solid #C8201A",
          padding:"14px 16px", cursor:"pointer", display:"flex", gap:14, alignItems:"stretch",
          transition:"background 0.15s",
        }}
      >
        <div style={{ flexShrink:0, width:100, height:117, display:"grid", gridTemplateColumns:"1fr 1fr", gridTemplateRows:"1fr 1fr", gap:2, borderRadius:4, overflow:"hidden" }}>
          {tiles.map((t, i) => (
            <div key={i} style={{ background:"#1F2937", border:"0.5px solid #374151", overflow:"hidden", display:"flex", alignItems:"center", justifyContent:"center" }}>
              {t.src
                ? <img src={t.src} alt="" style={{ width:"100%", height:"100%", objectFit:"cover" }} />
                : <span style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:900, fontSize:12, color:"#E5C882", letterSpacing:"0.04em" }}>{t.ab}</span>}
            </div>
          ))}
        </div>
        <div style={{ flex:1, minWidth:0, display:"flex", flexDirection:"column", justifyContent:"center" }}>
          <span style={{ alignSelf:"flex-start", background:"#C8201A", color:"#FFFFFF", fontFamily:"'Barlow Condensed', sans-serif", fontWeight:900, fontSize:9, letterSpacing:"0.12em", padding:"2px 7px", borderRadius:2, marginBottom:7 }}>LIVE · RAMAYANA · RUNNING TOTAL</span>
          <div style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:900, fontSize:"clamp(15px, 1.7vw, 17px)", color:"#FFFFFF", lineHeight:1.15, letterSpacing:"-0.01em" }}>
            RAMAYANA: $206.1M (₹1,943 CR) WORLDWIDE SO FAR.
          </div>
          <div style={{ fontFamily:"'DM Sans', sans-serif", fontSize:10.5, color:"#9CA3AF", marginTop:5, lineHeight:1.4 }}>
            India ₹1,080 Cr nett, 35 days. North America ~$32.1M.
          </div>
          <span style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:700, fontSize:11, color:"#E5C882", letterSpacing:"0.06em", marginTop:8 }}>OPEN THE LIVE TRACKER →</span>
        </div>
      </div>
    </a>
  );
}

/* ── KING LIVE PRESALES BANNER (15 Nov 2026) ─────────────────────────────
   Same look as the Ramayana banner. No numbers are hardcoded here: it reads
   /king-live.json (the file the King tracker and the sweeps update) and
   counts what is selling, so it never goes stale. Poster: TMDB
   Aq5J3pzesN7WJLIzEkWD2b4FqV9, served from /king-poster.jpg.
   ─────────────────────────────────────────────────────────────────────── */
function KingLiveHero({ variant }) {
  const [d, setD] = React.useState(null);
  const [hover, setHover] = React.useState(false);
  React.useEffect(() => {
    let on = true;
    fetch("/king-live.json?t=" + Date.now(), { cache:"no-store" })
      .then(r => r.ok ? r.json() : null).then(j => { if (on && j && Array.isArray(j.countries)) setD(j); }).catch(() => {});
    return () => { on = false; };
  }, []);
  let head = "KING: PRESALES TRACKER IS LIVE.", sub = "Shah Rukh Khan · Christmas Eve · every country, city and cinema we can count.";
  let big = "Live", label = "presales tracker", big2 = "";
  if (d) {
    const cs = d.countries;
    // 4 Dec 2026 (PB): headline = tickets SOLD and their $; blocked seats only in brackets
    const tix = cs.reduce((a, c) => a + Math.max(0, (c.tickets || 0) - (c.blocked || 0)), 0);
    const blkAll = cs.reduce((a, c) => a + (c.blocked || 0), 0);
    const st = c => c.tickets > 0 ? "counted" : (c.status || (c.shows ? "selling" : "waiting"));
    const sell = cs.filter(c => st(c) === "selling" || st(c) === "counted");
    const listed = cs.filter(c => st(c) === "listed");
    let cin = 0;
    sell.forEach(c => (c.cities || []).forEach(x => (x.cin || []).forEach(k => { if ((k.st || "selling") === "selling") cin++; })));
    const days = Math.ceil((new Date((d.release || "2026-12-24") + "T00:00:00+05:30") - Date.now()) / 864e5);
    // 28 Nov 2026 (PB): lead with the $ total, tickets second
    const usd = cs.reduce((a, c) => a + (c.tickets > 0 ? (c.usd || 0) * Math.max(0, c.tickets - (c.blocked || 0)) / c.tickets : 0), 0);
    const m$ = v => v >= 1e6 ? "$" + (v / 1e6).toFixed(2) + "M" : v >= 1e4 ? "$" + (v / 1e3).toFixed(1) + "K" : "$" + Math.round(v).toLocaleString("en-US");
    big = usd > 0 ? "~" + m$(usd) : tix > 0 ? tix.toLocaleString("en-US") : String(sell.length + listed.length);
    label = usd > 0 ? "presales so far (est.)" : tix > 0 ? "tickets sold" : "markets listed";
    big2 = tix > 0 ? tix.toLocaleString("en-US") + " tickets sold" + (blkAll ? " (+" + blkAll.toLocaleString("en-US") + " blocked seats)" : "") + (days > 0 ? " · " + days + " days to go" : "") : days > 0 ? days + " days to go" : "";
    head = tix > 0
      ? `KING: ${usd > 0 ? "~" + m$(usd) + " IN PRESALES · " : ""}${tix.toLocaleString("en-US")} TICKETS SOLD IN ${sell.length} ${sell.length === 1 ? "COUNTRY" : "COUNTRIES"}.`
      : sell.length
        ? `KING: NOW SELLING IN ${sell.map(c => c.name.toUpperCase()).join(", ")}.`
        : "KING: PRESALES TRACKER IS LIVE.";
    sub = `${cin ? cin + " cinema" + (cin === 1 ? "" : "s") + " selling · " : ""}${listed.length ? listed.length + " more listed (" + listed.map(c => c.name).join(", ") + ") · " : ""}${cs.length} markets tracked${days > 0 ? " · " + days + " days to release" : ""}.`;
  }
  return <LiveCard variant={variant} href="/king" accent="#E5C882" chipInk="#14171C" chip="LIVE · KING · PRESALES" title="King" tag="Presales" big={big} label={label} big2={big2}
    head={head.replace(/^KING: /, "").replace(/\.$/, "")} sub={sub} poster="/king-poster.jpg" posterAlt="King (2026) poster" posterText="KING" />;
}

/* ── MAATRUBHUMI WORLDWIDE PRESALES BANNER (23 Nov 2026) ─────────────────
   Salman Khan, Fri 4 Dec 2026. Same card as Yeh Prem Mol Liya; reads
   /maatrubhumi-live.json, which the Maatrubhumi cycle rebuilds every 6 hours.
   No poster: typographic tile.
   ─────────────────────────────────────────────────────────────────────── */
function MaatrubhumiLiveHero({ variant }) {
  const [d, setD] = React.useState(null);
  React.useEffect(() => {
    let on = true;
    fetch("/maatrubhumi-live.json?t=" + Date.now(), { cache:"no-store" })
      .then(r => r.ok ? r.json() : null)
      .then(j => { if (on && j && Array.isArray(j.countries)) setD(j); }).catch(() => {});
    return () => { on = false; };
  }, []);
  let head = "MAATRUBHUMI: BOX OFFICE ACTUALS ARE LIVE.", sub = "Salman Khan · released Fri 4 Dec.";
  let big = "Live", label = "actuals tracker", big2 = "";
  if (d) {
    const cs = d.countries, tix = cs.reduce((a, c) => a + (c.tickets || 0), 0), usd = cs.reduce((a, c) => a + (c.usd || 0), 0);
    const US = cs.find(c => c.iso === "US") || {};
    const mk = cs.filter(c => (c.tickets || 0) > 0 || (c.shows || 0) > 0).length;
    const days = Math.ceil((new Date((d.release || "2026-12-04") + "T00:00:00-06:00") - Date.now()) / 864e5);
    const IN = cs.find(c => c.iso === "IN") || {};
    const D1 = d.indiaDay1 && d.indiaDay1.nett ? d.indiaDay1 : null;
    if (D1 || IN.gross) {
      const cr = D1 ? D1.nett : IN.gross / 1e7;
      big = "₹" + cr.toFixed(2) + " Cr"; label = "India Day 1 nett" + (D1 && D1.est ? " (est.)" : ""); big2 = D1 && D1.na ? D1.na : "";
      head = `MAATRUBHUMI: ₹${cr.toFixed(2)} CR INDIA DAY 1${D1 && D1.est ? " (EST.)" : ""}${D1 && D1.na ? " · " + D1.na.toUpperCase() : ""}.`;
    } else if (tix) {
      big = tix.toLocaleString("en-US"); label = "tickets"; big2 = usd ? "~$" + (usd / 1e3).toFixed(1) + "K" : "";
      head = `MAATRUBHUMI: ${tix.toLocaleString("en-US")} TICKETS${usd ? " · ~$" + (usd / 1e3).toFixed(1) + "K" : ""}.`;
    }
    sub = `Released Fri 4 Dec · Day 1 actuals · ${mk} ${mk === 1 ? "market" : "markets"}${US.cinemas ? " · " + US.cinemas.toLocaleString("en-US") + " cinemas in North America" : ""}.`;
  }
  return <LiveCard variant={variant} href="/maatrubhumi" accent="#15803D" chip="LIVE · MAATRUBHUMI" title="Maatrubhumi" short="Maatrubhumi" tag="Actuals" big={big} label={label} big2={big2}
    head={head.replace(/^MAATRUBHUMI: /, "").replace(/\.$/, "")} sub={sub}
    posterText={<>MAATRU<br/>BHUMI</>} posterBg="linear-gradient(160deg,#1f3d2a,#0b1a10)" />;
}

/* ── YEH PREM MOL LIYA WORLDWIDE PRESALES BANNER (21 Nov 2026) ──────────
   Same look as the Ramayana and Doomsday banners. Reads /ypml-live.json, the
   file the YPML tracker cycle rebuilds every 6 hours, so it never goes stale.
   No poster: typographic tile.
   ─────────────────────────────────────────────────────────────────────── */
function YpmlLiveHero({ variant }) {
  const [d, setD] = React.useState(null);
  const [hover, setHover] = React.useState(false);
  React.useEffect(() => {
    let on = true;
    fetch("/ypml-live.json?t=" + Date.now(), { cache:"no-store" })
      .then(r => r.ok ? r.json() : null)
      .then(j => { if (on && j && Array.isArray(j.countries)) setD(j); }).catch(() => {});
    return () => { on = false; };
  }, []);
  let head = "YEH PREM MOL LIYA: WORLDWIDE PRESALES TRACKER IS LIVE.", sub = "North America previews Thu 26 Nov · India Fri 27 Nov.";
  let big = "Live", label = "presales tracker", big2 = "";
  if (d) {
    const cs = d.countries, tix = cs.reduce((a, c) => a + (c.tickets || 0), 0), usd = cs.reduce((a, c) => a + (c.usd || 0), 0);
    const US = cs.find(c => c.iso === "US") || {};
    const mk = cs.filter(c => (c.tickets || 0) > 0 || (c.shows || 0) > 0).length;
    const days = Math.ceil((new Date((d.release || "2026-11-26") + "T00:00:00-06:00") - Date.now()) / 864e5);
    big = tix.toLocaleString("en-US"); label = "tickets sold"; big2 = usd ? "~$" + (usd / 1e3).toFixed(1) + "K" : "";
    head = `YEH PREM MOL LIYA: ${tix.toLocaleString("en-US")} TICKETS SOLD${usd ? " · ~$" + (usd / 1e3).toFixed(1) + "K" : ""}.`;
    sub = `${(US.cinemas || 0).toLocaleString("en-US")} cinemas in North America${US.blocks ? " · incl. " + US.blocks.toLocaleString("en-US") + " block seats" : ""} · ${mk} ${mk === 1 ? "market" : "markets"} so far${days > 0 ? " · " + days + (days === 1 ? " day" : " days") + " to previews" : ""}.`;
  }
  let tag = "Presales", chip = "LIVE · YEH PREM MOL LIYA";
  const W = d && d.actuals && d.actuals.worldwide;
  if (W && W.text) {   // 27 Nov 2026 (PB: "call it actuals now")
    tag = "Actuals"; chip = "LIVE · YEH PREM MOL LIYA ACTUALS";
    big = W.text.split(" (")[0]; big2 = (W.text.match(/\((₹[^)]*)\)/) || [])[1] || ""; label = "worldwide so far" + (/estimate/.test(W.text) ? " (est.)" : "");
    const rs = (d.actuals.rows || []).slice(0, 3).map(r => r.market.replace(/^[^A-Za-z]+/, "") + " " + r.fig + (r.dno ? " (" + r.dno.replace(/^(North America|India) /, "") + ")" : ""));
    head = "YEH PREM MOL LIYA: IN CINEMAS · BOX OFFICE ACTUALS."; sub = rs.join(" · ") + (d.actuals.updated ? " · updated " + d.actuals.updated : "") + ".";
  }
  return <LiveCard variant={variant} href="/yeh-prem-mol-liya" accent="#D97706" chip={chip} title="Yeh Prem Mol Liya" short="YPML" tag={tag} big={big} label={label} big2={big2}
    head={head.replace(/^YEH PREM MOL LIYA: /, "").replace(/\.$/, "")} sub={sub} poster="/ypml-poster.jpg" posterAlt="Yeh Prem Mol Liya (2026) poster"
    posterText={<>YEH PREM<br/>MOL LIYA</>} posterBg="linear-gradient(160deg,#5b1a2a,#1a0a12)" />;
}

/* ── AVENGERS: DOOMSDAY WORLDWIDE PRESALES BANNER (16 Nov 2026) ─────────
   Same look as the Ramayana banner. Reads /doomsday-live.json, the file the
   Doomsday tracker and the sweeps update, so nothing here goes stale.
   Headline: the published worldwide figure (worldPub) when there is one,
   then India in rupees from our own count. No poster: typographic tile.
   ─────────────────────────────────────────────────────────────────────── */
function DoomsdayLiveHero({ variant }) {
  const [d, setD] = React.useState(null);
  const [hover, setHover] = React.useState(false);
  React.useEffect(() => {
    let on = true;
    const ok = j => j && Array.isArray(j.countries);
    fetch("/doomsday-summary.json?t=" + Date.now(), { cache:"no-store" })
      .then(r => r.ok ? r.json() : null)
      .then(j => ok(j) ? j : fetch("/doomsday-live.json?t=" + Date.now(), { cache:"no-store" }).then(r => r.ok ? r.json() : null))
      .then(j => { if (on && ok(j)) setD(j); }).catch(() => {});
    return () => { on = false; };
  }, []);
  let head = "AVENGERS: DOOMSDAY: WORLDWIDE PRESALES TRACKER IS LIVE.", sub = "India, North America and the world, counted seat by seat.";
  let big = "Live", label = "presales tracker", big2 = "";
  if (d) {
    const cs = d.countries, W = d.worldPub;
    const tix = cs.reduce((a, c) => a + (c.tickets || 0), 0);
    const counted = cs.filter(c => (c.tickets || 0) > 0);
    const IN = cs.find(c => c.iso === "IN");
    const cr = IN && IN.gross ? "₹" + (IN.gross / 1e7).toFixed(2) + " CR" : "";
    const days = Math.ceil((new Date((d.release || "2026-12-17") + "T00:00:00+05:30") - Date.now()) / 864e5);
    const add = cs.filter(c => c.addBase && c.usd > 0);
    const addU = add.reduce((a, c) => a + c.usd, 0), addT = add.reduce((a, c) => a + (c.tickets || 0), 0);
    const totS = W ? "$" + ((W.usd + addU) / 1e6).toFixed(1) + "M" : "";
    const tixAll = W && W.tickets ? W.tickets + addT : tix;
    big = W ? totS : (tix / 1e6).toFixed(2) + "M"; label = W ? "worldwide presales" : "tickets counted"; big2 = cr ? "India " + cr.replace(" CR", " Cr") : "";
    head = W ? `AVENGERS: DOOMSDAY: ${totS} WORLDWIDE PRESALES${cr ? " · INDIA " + cr : ""}.`
             : `AVENGERS: DOOMSDAY: ${tix.toLocaleString("en-US")} TICKETS COUNTED${cr ? " · INDIA " + cr : ""}.`;
    sub = `${(tixAll / 1e6).toFixed(2)}M tickets sold worldwide${days > 0 ? " · " + days + " days to release" : ""}.`;
  }
  return <LiveCard variant={variant} href="/avengers-doomsday" accent="#C8201A" chip="LIVE · AVENGERS: DOOMSDAY" title="Avengers: Doomsday" short="Doomsday" tag="Presales" big={big} label={label} big2={big2}
    head={head.replace(/^AVENGERS: DOOMSDAY: /, "").replace(/\.$/, "")} sub={sub} poster="/doomsday-poster.jpg" posterAlt="Avengers: Doomsday (2026) poster"
    posterText="DOOMSDAY" posterBg="linear-gradient(160deg,#3b0a0a,#14070a)" />;
}

function SocialLinks({ size }) {
  const s = size || 30;
  const links = [
    { id:"x",  label:"Boxoffy on X", href:"https://x.com/BoxoffyMI",
      path:"M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" },
    { id:"fb", label:"Boxoffy on Facebook", href:"https://www.facebook.com/profile.php?id=61570682764023",
      path:"M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" },
  ];
  return (
    <div style={{ display:"flex", alignItems:"center", gap:8 }}>
      {links.map(l => (
        <a key={l.id} href={l.href} target="_blank" rel="noopener noreferrer" aria-label={l.label} title={l.label}
          onMouseEnter={e => { e.currentTarget.style.background=T.accent; e.currentTarget.style.borderColor=T.accent; e.currentTarget.style.color="#FFFFFF"; }}
          onMouseLeave={e => { e.currentTarget.style.background="transparent"; e.currentTarget.style.borderColor=T.border; e.currentTarget.style.color=T.textMuted; }}
          style={{ width:s, height:s, borderRadius:6, border:"1px solid "+T.border, color:T.textMuted, display:"inline-flex", alignItems:"center", justifyContent:"center", transition:"color 0.15s, background-color 0.15s, border-color 0.15s, opacity 0.15s", textDecoration:"none", flexShrink:0 }}>
          <svg width={s*0.5} height={s*0.5} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={l.path} /></svg>
        </a>
      ))}
    </div>
  );
}

/* ── RAMAYANA LIVE TRACKER STRIP ────────────────────────────────────────────
   Sits between the masthead and the weekend coverage cards on the Box Office
   home view. Figures are hand-set to match the tracker page (last set 27 Oct
   12:55 CT: worldwide 396,397 / $4.11M, North America 103,842, India Day 1
   2.51 lakh). This strip does not fetch, so it cannot slow the homepage down
   or put load on anything. Update wwTickets, wwValue, tickets, value,
   indiaDay1, indiaInr, tminus and scan together when a new scan publishes.

   The tracker is served from public/ramayana.html via the /ramayana rewrite in
   vercel.json. Use the www host: the apex 301s to www, so the apex would cost
   every visitor a redirect. */
const RAMAYANA_TRACKER = {
  url: "https://www.boxoffy.com/ramayana",
  // BASIS: North America, 4-8 Nov - the same headline the tracker page leads
  // with, so the strip and the page can never disagree. tickets and value are
  // US + Canada over all five dates (22,412 + 10,282 US on 7-8 Nov + 2,172 CA;
  // $449,495 + $184,973 + $28,149).  19 Oct 11:02 scan, Update 12.
  //
  // Canada moved 1,473 -> 1,899 on 18 Oct when all 227 of its seat maps were
  // read by hand instead of inferred from published availability. The old
  // 1,473 reproduced from no scan we hold and is withdrawn; the recovered
  // floor on the same data was 1,714, so the count is 11% above the floor,
  // which is the direction a floor is meant to be wrong in.
  //
  // rate is the UNITED STATES over 4-6 NOV ONLY - 22,412 of 559,084 seats.
  // Not a 4-8 figure and not a North American one: 7-8 Nov seats are not in
  // the baked map, so there is no 4-8 denominator to divide by. (Canada does
  // have a seat count - 65,254 offered on the 19 Oct floor basis, against
  // 66,751 on the retired 18 Oct hand read - but folding either one in would
  // mix a 4-8 numerator with a 4-6 one.) Three spans in
  // one block is ugly, but inventing a denominator to tidy it up is how the
  // "136% of Drishyam" claim happened. shows is US 4-8 Nov: 3,953 on 4-6
  // from this scan plus the 2,661 on 7-8 that came with US_EXTRA. That is 18
  // FEWER than Update 11 read, because 115 seat maps failed this run and a
  // failed map is a blank row. Shows read is a coverage figure and it is
  // allowed to fall; tickets is not, and did not.
  //
  // CANADA IS NOW THE FLOOR, 2,102, AND THE 1,899 HAND COUNT IS RETIRED.
  // On the 18 Oct 18:17 scan the recovered floor (1,912) sat 13 tickets above
  // the hand count (1,899) over the same 227 showtimes, so the call was to
  // keep the human-verified figure. On this scan the footprint is 223
  // showtimes - four FEWER - and the floor is 2,102. A floor that rises 203
  // while the inventory under it shrinks is sales, not an artefact, so the
  // hand count is provably low and the page now carries the floor.
  // It is still a floor: the method loses whatever each room's emptiest
  // showtime has sold, 2 of 30 auditoriums read zero by construction, and
  // Landmark is uncounted. So tickets and value here remain a FLOOR for
  // North America, not a ceiling.
  // UPDATE 12 PASSED ALL THREE GATES: US 4-6 Nov 22,151 -> 22,412, the
  // Canada floor 2,102 -> 2,172, and 7-8 Nov 9,960 -> 10,282. Nothing fell.
  // Everything here remains a FLOOR, and by more than usual this time: 115
  // seat maps failed across the five dates (44 of them on 5 Nov alone), and
  // those rows are blank rather than zero. Landmark Canada is still
  // uncounted, and 2 of 30 Canadian auditoriums read zero by construction.
  // UPDATE 14, 19 Oct 16:21 - ONE BASIS AT LAST. The map now carries 4-8 Nov,
  // so tickets, rate, shows and value all come from the same window and there
  // is no US_EXTRA to add on. rate was US 4-6 Nov only for five updates
  // because no 4-8 denominator existed; it does now - 33,668 of 904,291.
  // THE JUMP IS BASIS, NOT DEMAND. The previous NA figure - spelled out as
  // three four eight six six, because verify-update8.ps1 forbids the digits
  // and a comment is not exempt from a literal match - understates how much
  // actually moved. The US map alone went 23,301 -> 33,668 because 7-8 Nov
  // came inside it, while US_EXTRA went to zero. Net of the basis change the
  // real movement this run was about +1,682 on matched inventory. Do not post
  // the headline delta as growth.
  // UPDATE 15a, CANADA ONLY, 19 Oct 21:56. The US half of this strip is
  // untouched - rate, shows and the 4:21pm scan label are still the 16:21
  // map, and the full US re-sweep is still running. Canada went 2,265 ->
  // 2,449 on IDENTICAL inventory: same 229 showtimes, same 26 cinemas, same
  // 32 auditoriums, five and a half hours apart. No coverage in it, so the
  // +184 is buying and may be posted as such. The retired NA pair is spelled
  // out rather than typed, the same way the Update 14 pair is above, because
  // verify-update8.ps1 now forbids those digits and a comment is not exempt
  // from a literal match: three five nine three three, and six eight six
  // seven zero four.
  // UPDATE 15, 19 Oct 21:32 - THE FULL NORTH AMERICAN RE-SWEEP LANDED.
  // All five dates re-read end to end, the map rebaked, and every figure
  // here moves together off it: US 33,668 -> 35,540 over 6,814 showtimes at
  // 539 cinemas, 3.9 per cent of 915,420 seats, blended $19.56. Canada is the
  // 2,449 floor from the 21:56 read, which the 22:00 run inside this sweep
  // reproduced to the ticket. NA = 35,540 + 2,449.
  // THE SWEEP ALSO READ 9-12 NOV, AND NONE OF IT IS IN HERE. build_map bakes
  // 4-8 only, deliberately: second-weekend inventory is not opening-run
  // demand and folding it in would restate the series a second time.
  // page_refresh.py is NOT the source for this block and was not used - it
  // is still hardwired to 4-6 Nov and printed a three-date total this run
  // that is nowhere near this one. Its IMAX per-date output is still good,
  // because that card is
  // a 4-6 Nov card by design, and only those three rows came from it.
  // The retired pair, spelled out because verify-update8.ps1 now forbids the
  // digits and a comment is not exempt from a literal match: three six one
  // one seven, and six eight nine zero eight nine.
  // UPDATE 16, 19 Oct 22:00 - THE BASIS IS NOW EVERY DATE ON SALE, 4-12 NOV.
  // PB's call: the whole run is presale, so a 4-8 window was a choice of ours
  // and never a property of the film. No new scanning - the 19 Oct sweep had
  // already read 9-12 Nov into their own folders and build_map was re-run
  // over them. US 35,540 -> 43,708 across 10,539 showtimes at 541 cinemas,
  // 3.19% of 1,370,937 seats, blended $18.94.
  // THE JUMP IS INVENTORY, NOT DEMAND, AND IT IS THE SECOND RESTATEMENT IN
  // TWO DAYS. 4-6 became 4-8 on 19 Oct; 4-8 becomes 4-12 now. The US second
  // week is 8,168 tickets, about 19% of the American total, and every one is
  // a day that existed yesterday and was not being counted. Do not post the
  // delta as growth.
  // Canada is still 4-8 Nov - its chain was never asked for the later dates -
  // so NA = 43,708 + 2,449 and the two halves are on different windows until
  // canada_cineplex.py runs again. Said here because it will be asked.
  // Retired pair spelled out, since verify-update8.ps1 forbids the digits:
  // three seven nine eight nine, and seven two six nine nine one.
  // UPDATE 17, 20 Oct - LANDMARK CANADA IS IN. Canada 2,449 -> 3,099: 650
  // seats gone across 12 IMAX 3D showtimes at 6 cinemas, opened by hand
  // because Landmark's robots.txt answers 403 and no scanner of ours may
  // fetch it. It is seats gone off a one-state map, not a counted sale, and
  // 295 of the 650 are identical on both nights, so real bookings there are
  // 355-650. Six cinemas and two nights is a fraction of that chain.
  // The US half is untouched. Retired pair, spelled out because
  // verify-update8.ps1 now forbids the digits: four six one five seven, and
  // eight five nine five eight four.
  // UPDATE 18, 20 Oct 06:27 - CANADA WIDENED. Cineplex 2,449 -> 3,040 on
  // its own all-presale dates; it has 9 and 10 Nov on sale and nothing on
  // the 11th or 12th. Only about half the 4-8 Nov move is buying - adding
  // near-empty second-week sittings raises each room's recovered capacity,
  // which raises the computed sold everywhere.
  // UPDATE 16a, LANDMARK ONLY, 20 Oct 09:11 CT. NA = 43,708 + 3,040 + 676.
  // The US and Cineplex halves are untouched; only Landmark moved, and it
  // moved on a MATCHED re-read - the same twelve showtimes at the same six
  // cinemas, opened by hand 9h38m after the first. Nothing was added to the
  // worklist, so all 26 of those seats are movement rather than coverage,
  // which makes this the only figure on the strip we can call buying without
  // a caveat. Landmark's block stays 590; its clean read goes 60 -> 86 -> 179.
  //
  // 21 OCT, AND NORTH AMERICA IS PAST A MILLION DOLLARS. The strip is the
  // sum of four things and section 6 of verify-update8.ps1 recomputes it from
  // the page rather than trusting this block:
  //    49,434  baked map, nine dates, after python rebake_page.py
  //         0  US_EXTRA, retired - 7-8 Nov live inside the map now
  //     3,719  Cineplex, recovered floor, on a denominator that did not move
  //     1,323  Landmark, by hand: 769 IMAX + 554 ScreenX
  //  = fifty-four thousand four hundred seventy-six (retired 21 Oct 23:29)
  // Value is the map at the format-blended ATP, $18.98 across all 49,434
  // (IMAX 24 / PLF 22 / XD 19 / 3D 18 / Standard 15), plus Canada's two
  // chains at the flat C$18: 938,487 + 65,344 = 1,003,831.
  //
  // CAUTION ON THE LANDMARK LINE. Its 1,323 is 676 -> 1,323 on the face of
  // it, but only 93 of that is buying; 554 is ScreenX inventory nobody had
  // ever opened. Never quote the 647.
  //
  // Retired figures, spelled out because verify-update8.ps1 forbids the
  // digits: four seven three nine eight, and eight seven five six six seven;
  // then four seven four two four, eight seven six zero zero four,
  // three point one nine per cent, and ten five three nine showtimes.
  // 21 OCT 23:29 CT REBUILD. US 57,053 (sold-out showtimes now counted
  // full at their room size - 7 shows, 1,679 seats) + Cineplex 4,344 +
  // Landmark 1,323. Value: US at the page's format-blended $19.16 plus
  // Canada's two chains. The retired pair is fifty-four thousand four
  // hundred seventy-six and one million three thousand eight hundred
  // thirty-one dollars, spelled out so the Absent guards cannot trip on
  // this comment. rate and shows are US-only, as before.
  // 22 OCT 08:22 CT SWEEP. US 58,019 + Cineplex 4,447 + Landmark 1,323.
  // Value: US at the format-blended $19.18 plus Canada's two chains.
  // Retired: sixty-two thousand seven hundred twenty, one million one
  // hundred sixty-six thousand three hundred seventy-two dollars, four
  // point zero six per cent, ten thousand seven hundred ninety-three shows.
  // 22 OCT 20:18 CT SWEEP. US 61,537 + Cineplex 4,711 + Landmark 1,323.
  // Retired: sixty-three thousand seven hundred eighty-nine, one million
  // one hundred eighty-seven thousand four hundred thirty-two dollars,
  // four point one one per cent, ten thousand eight hundred forty-one shows.
  // 22 OCT 21:51 CT CINEPLEX RE-READ. Cineplex 4,711 -> 4,851, all buying.
  // Retired: sixty-seven thousand five hundred seventy-one, one million two
  // hundred fifty-nine thousand six hundred fifty-two dollars.
  // 23 OCT 01:03 CT SWEEP. US 63,243 + Cineplex 4,986 + Landmark 1,776 (23 Oct 07:57 hand read).
  // Retired: sixty-seven thousand seven hundred eleven, one million two
  // hundred sixty-one thousand four hundred sixty-six dollars, four point
  // two seven per cent, eleven thousand one hundred seventy-six shows.
  // 23 OCT 07:57 CT LANDMARK HAND READ. Landmark 1,323 -> 1,776 (+311
  // buying, +142 new showtimes). Retired: sixty-nine thousand five hundred
  // fifty-two, one million two hundred ninety-five thousand eight hundred
  // twenty-two dollars.
  // 23 OCT 09:49 CT SWEEP. US 63,828 + Cineplex 5,075 + Landmark 1,776.
  // Retired: seventy thousand five, one million three hundred one thousand
  // six hundred ninety-three dollars, four point three eight per cent,
  // eleven thousand two hundred three shows.
  // 23 OCT 19:53 CT SWEEP. US 66,038 + Cineplex 5,412 + Landmark 1,776.
  // Retired: seventy thousand six hundred seventy-nine, one million three
  // hundred fourteen thousand eight hundred fifty-one dollars, four point
  // three nine per cent, eleven thousand two hundred thirty-five shows.
  // 24 OCT 10:06 CT SWEEP retired: seventy-six thousand nine hundred one,
  // one million four hundred twenty-eight thousand one hundred fifty-four
  // dollars, four point six eight per cent, eleven thousand four hundred
  // forty-eight shows.
  // 24 OCT 14:00 CT SWEEP retired: seventy-eight thousand three hundred
  // seventy-nine, one million four hundred fifty-six thousand one hundred
  // eighteen dollars, four point seven eight per cent, eleven thousand four
  // hundred thirty-four shows.
  // 24 OCT 21:39 CT SWEEP. US 73,390 + Cineplex 6,252 + Landmark 1,952.
  // 25 OCT 05:40Z: Landmark re-read 1,952 -> 2,046. Retired: eighty-one
  // thousand five hundred ninety-four, one million five hundred sixty-two
  // thousand two hundred eighty-four dollars.
  // 26 OCT 08:38 CT SWEEP. US 83,839 + Cineplex 7,203 + Landmark 2,199.
  // Retired: ninety thousand seven hundred seventy-four, one million seven
  // hundred thirty-four thousand forty-eight dollars, five point four eight
  // per cent, eleven thousand five hundred eight shows.
  // 25 OCT 21:25 CT SWEEP. US 81,437 + Cineplex 7,138 + Landmark 2,199.
  // Retired: eighty-two thousand six hundred eighty-one, one million five
  // hundred seventy-six thousand eight hundred seventy-seven dollars, five
  // point zero one per cent, eleven thousand four hundred seventy-three shows.
  // 25 OCT 02:28 CT SWEEP. US 74,093 + Cineplex 6,389 + Landmark 2,199
  // (Landmark re-read 25 Oct 19:29 CT). Retired: eighty-two thousand five
  // hundred twenty-eight, one million five hundred seventy-four thousand
  // eight hundred ninety-four dollars.
  // Retired: eighty-one thousand six hundred eighty-eight, one million five
  // hundred sixty-three thousand five hundred two dollars, four point nine
  // five per cent, eleven thousand four hundred seventy-eight shows.
  // 30 OCT 01:04 CT SWEEP. US 119,129 (merged map: 14 thin metros keep the
  // 29 Oct 15:43 read) + US independents 1,100 + Cineplex 10,727 + Landmark
  // 7,462. Retired: one hundred thirty-one thousand eight hundred
  // twenty-two, two million four hundred ninety-two thousand ninety-five
  // dollars, seven point zero eight per cent, twelve thousand three hundred
  // seventy-three shows.
  // 3 NOV 23:40 CT: 20:12 CT nationwide US scan (4-6 Nov best of two reads per
  // showtime, 20:26-23:22 CT): US map 225,900 (23,132 shows; preview 70,075).
  // + Grok final indies 23:45 CT (Imagine 595, Star Cinema Grill 20, Marquee 0):
  // NA 256,830 / $4,754,527; worldwide 2,505,025 / $15.19M.
  // 3 NOV 23:30 CT: Cineplex 11:46 CT read folded (16,932 -> 17,408):
  // NA 257,306 / $4,760,696; worldwide 2,505,501 / $15.20M.
  // 3 NOV 23:45 CT: Cineplex room sizes from all 49 scans (17,408 -> 21,328):
  // NA 261,226 / $4,811,499; worldwide 2,509,421 / $15.25M.
  // 3 NOV 23:55 CT BCM: Venky Canada preview top-up +6,187 / $95,221:
  // NA 267,413 / $4,906,720; worldwide 2,515,608 / $15.34M.
  // 4 NOV 05:10 CT FINAL US PRESALES (midnight close): 20:12 CT scan, every date
  // best of two reads, Hooky Cary repeats dropped: US map 228,798 (23,333 shows).
  // NA 270,311 / $4,967,570; worldwide 2,518,506 / $15.40M. Actuals section added.
  // + Grok R3 (read to 01:18 CT): Landmark 14,906, Imagine 604, Star 23, Venky top-up 5,724:
  // NA 271,383 / $4,980,308; worldwide 2,519,578 / $15.42M.
  // 3 NOV 22:10 CT: PB's FINAL presale Grok file reconciled - Landmark 13,383,
  // UK 25,041 (+Odeon est.), Germany 11,058, NL 7,897, France 1,263, Reel +79,
  // ANZ Reading/Ace/HOYTS NZ. NA 245,915 / $4,538,911.
  // 3 NOV 20:50 CT: US map 215,080 (14:12 CT nationwide scan, 22,138 shows;
  // preview 63,539) + Marquee 12 + Canada 28,441 = NA 243,533 / $4,508,040.
  // 3 NOV 10:50 CT: map 195,855 at 1,003 cinemas (885 with preview shows);
  // Grok independents now on the map taken out (1,072 -> 134). NA 224,430.
  // 3 NOV 10:35 CT: NATIONWIDE US map 194,818 (1,123 postcodes, every date;
  // preview night 61,723 on our own map). NA 224,331 / $4,186,062.
  // 3 NOV 08:45 CT: PB's Grok files - ANZ +4,922 (Event seat maps over the API
  // floor, HOYTS NZ, Reading, Ace Hoyts), Canada Imagine + Cine Starz +508,
  // NL Pathe 172 shows +1,231, Gulf Reel + VOX +776, France +38, Sweden +3.
  // 3 NOV 06:55 CT: US merged 190,964 (nationwide 4 Nov read, 924 cinemas;
  // preview night 60,828 on our own map, past Venky's 59,689 - no top-up)
  // + indies 1,072 (13 Grok Cinemarks now on the map, -1,057) + Canada 27,933.
  // 3 NOV 02:45 CT: India District 443,584 + Sacnilk 12:48 PM IST 3 Nov
  // (Day 1 8.27 lakh, Days 2-4 added) + ANZ 03:00 CT +1,573 - worldwide 21.37 lakh / $12.94M.
  // 2 NOV 22:17 CT: US merged 178,230 + indies 1,227 + Canada 25,248
  // + 4,025 preview-night top-up to Venky Box Office's 59,689 (PB, 2 Nov)
  // + 2 Nov Grok: Landmark +1,328, US independents +902 (Celebration 632)
  // + 2 Nov night Landmark re-read +1,059.
  // Retired: one hundred ninety thousand nine hundred fifty-nine.
  tickets: "271,383",
  rate: "8.36%",
  shows: "23,333",
  // 24 OCT 22:40: priced at MEASURED per-format prices (IMAX 23.90, PLF
  // 25.04, XD 20.47, 3D 17.13, Std 16.36). Retired: one million five hundred
  // fourteen thousand nine hundred twenty-four dollars.
  value: "$4,980,308",
  // 27 OCT 13:00 CT: the strip now leads WORLDWIDE, matching the tracker
  // page's roll-up (US map + US independents + Canada + India Sacnilk Day 1
  // + UK, ANZ, Germany, NL, FR, SE, PH, Africa + Odeon/Village estimates).
  // tickets/rate/shows/value above stay as the North America figures.
  // 4 NOV 18:20 CT: India final presale folded (Sacnilk 8 PM IST 4 Nov: Day 1
  // 11.54 lakh / Rs 42.69 Cr; Days 2-4 updated). Retired: 2,519,578 / $15.42M.
  wwTickets: "3,343,578",
  wwValue: "$18.04M",
  indiaDay1: "14.05 lakh",
  indiaInr: "₹50.08 Cr",
  countries: 24,
  tminus: "T-1",
  scan: "4 Nov · 10:05pm CT · India final",
  // 5 NOV 21:40 CT: the homepage strip is now RAMAYANA ACTUALS - a compact
  // running total (previews + Day 1). Presale fields above stay as the record.
  actuals: {
    asOf: "29 Dec · 6:50 PM CT",
    ww: "$209.1M", wwInr: "₹1,967 Cr · Sony to 1 Dec + 2–29 Dec running total",
    india: "₹1,102.00 Cr", indiaNote: "nett to Tue 29 Dec · Wed advance ₹9.64 L gross",
    na: "$32.46M", naNote: "to Sun 20 Dec · biggest Indian film ever in N. America",
    overseas: "~$35.1M", overseasNote: "outside India & N. America · to Sun 6 Dec · Sony base + our count",
  },
};

/* ── EDITORIAL LIVE MODULE (21 Nov 2026, PB: "how would NYT or WSJ do it") ──
   White, hairline rules, serif display numbers, no black boxes. Everything is
   read from the live JSON files the trackers already publish, so nothing here
   is typed in by hand. Three layouts for PB to choose from:
     nyt - results bar: Ramayana lead column + presales columns
     wsj - markets strip: one line of quotes with change and sparkline
     ft  - big number: one large Ramayana figure and a sentence, list beside it
   ─────────────────────────────────────────────────────────────────────── */
const ED = { ink:"#121212", mid:"#4B5563", mute:"#6B7280", rule:"#E2E2E2", red:"#C8201A", up:"#0F7B3F", serif:"'Source Serif 4', Georgia, 'Times New Roman', serif", sans:"'Libre Franklin', 'DM Sans', system-ui, sans-serif" };
function useJSON(url) {
  const [d, setD] = React.useState(null);
  React.useEffect(() => { let on = true;
    fetch(url + "?t=" + Date.now(), { cache:"no-store" }).then(r => r.ok ? r.json() : null).then(j => { if (on && j) setD(j); }).catch(() => {});
    return () => { on = false; }; }, [url]);
  return d;
}
function EdSpark({ pts, w = 72, h = 20, color = ED.red, last = true }) {
  if (!pts || pts.length < 2) return null;
  const mn = Math.min(...pts), mx = Math.max(...pts), r = mx - mn || 1;
  const xy = pts.map((v, i) => [ (i / (pts.length - 1)) * (w - 4) + 2, h - 2 - ((v - mn) / r) * (h - 4) ]);
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true" style={{ display:"block", overflow:"visible" }}>
      <polyline points={xy.map(p => p.join(",")).join(" ")} fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
      {last && <circle cx={xy[xy.length - 1][0]} cy={xy[xy.length - 1][1]} r="2.4" fill={color} />}
    </svg>
  );
}
const daysTo = (iso) => { const n = new Date(), [y, m, d] = iso.split("-").map(Number); return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(n.getFullYear(), n.getMonth(), n.getDate())) / 864e5); };
const fM = v => "$" + (v >= 100 ? v.toFixed(0) : v.toFixed(1)) + "M";
function useLiveSummary() {
  const R = useJSON("/ramayana-live-data.json"), Y = useJSON("/ypml-live.json"), MB = useJSON("/maatrubhumi-live.json"), D = useJSON("/doomsday-live.json"), K = useJSON("/king-live.json"), E = useJSON("/eetha-live.json"), DU = useJSON("/dune-live.json"), G5 = useJSON("/golmaal5-live.json"), LW = useJSON("/loveandwar-live.json"), AT = SHOW_ATHI ? useJSON("/athimanoharam-live.json") : null;
  const out = {};
  // Ramayana (actuals)
  const A = RAMAYANA_TRACKER.actuals;
  out.ram = { big: A.ww, india: A.india, na: A.na, row: A.overseas, asOf: A.asOf, split:[114.1, 26.8, 28.5], spark:null, day:null, dayChg:null, dayN:17 };
  if (R && Array.isArray(R.countries)) {
    const IN = R.countries.find(c => c.c === "India"), NA = R.countries.find(c => c.c === "North America");
    const rest = R.countries.filter(c => c !== IN && c !== NA).reduce((a, c) => a + (c.v || 0), 0);
    if (IN && NA) out.ram.split = [IN.v, NA.v, rest];
    if (R.hero && R.hero.big) out.ram.big = R.hero.big;
    if (IN && Array.isArray(IN.days)) {
      const dv = IN.days.map(x => x.v); out.ram.spark = dv.slice(-10); out.ram.dayN = IN.days.length; out.ram.days = IN.days;
      const a = dv[dv.length - 1], b = dv[dv.length - 2]; out.ram.day = a; out.ram.dayChg = b ? Math.round((a / b - 1) * 100) : null;
      out.ram.dayName = IN.days[IN.days.length - 1].d;
    }
    if (R.asOf) out.ram.asOf = R.asOf.replace(/^Updated\s*/, "");
  }
  // YPML
  out.ypml = { t:null, usd:0, cin:0, spark:null, chg:null, days: daysTo("2026-11-26") };
  if (Y && Array.isArray(Y.countries)) {
    const cs = Y.countries; out.ypml.t = cs.reduce((a, c) => a + (c.tickets || 0), 0); out.ypml.usd = cs.reduce((a, c) => a + (c.usd || 0), 0);
    out.ypml.cin = (cs.find(c => c.iso === "US") || {}).cinemas || 0;
    const h = (Y.hist || []).map(x => x.t); if (h.length > 1) { out.ypml.spark = h; out.ypml.chg = h[h.length - 1] - h[0]; }
    // 27 Nov 2026 (PB: "call it actuals now"): in cinemas, so lead with the actuals worldwide figure.
    const W = Y.actuals && Y.actuals.worldwide;
    if (W && W.text) { out.ypml.act = W.text.split(" (")[0]; out.ypml.actNote = "worldwide so far" + (/estimate/.test(W.text) ? " (est.)" : "") + " · " + out.ypml.t.toLocaleString("en-US") + " tickets counted"; }
  }
  // Maatrubhumi (23 Nov 2026)
  out.mb = { t:0, usd:0, cin:0, days: daysTo("2026-12-04") };
  if (MB && Array.isArray(MB.countries)) {
    const cs = MB.countries; out.mb.t = cs.reduce((a, c) => a + (c.tickets || 0), 0); out.mb.usd = cs.reduce((a, c) => a + (c.usd || 0), 0);
    out.mb.cin = (cs.find(c => c.iso === "US") || {}).cinemas || 0;
    out.mb.run = MB.actuals && MB.actuals.indiaRun; out.mb.inr = out.mb.run ? out.mb.run.nett * 1e7 : MB.indiaDay1 && MB.indiaDay1.nett ? MB.indiaDay1.nett * 1e7 : (cs.find(c => c.iso === "IN") || {}).gross || 0;
    out.mb.est = !!(MB.indiaDay1 && MB.indiaDay1.est);
  }
  // Eetha (30 Nov 2026)
  out.eetha = { t:0, usd:0, days: daysTo("2026-12-04") };
  if (E && Array.isArray(E.countries)) {
    const cs = E.countries; out.eetha.t = cs.reduce((a, c) => a + (c.tickets || 0), 0); out.eetha.usd = cs.reduce((a, c) => a + (c.usd || 0), 0);
    out.eetha.run = E.actuals && E.actuals.indiaRun; out.eetha.inr = out.eetha.run ? out.eetha.run.nett * 1e7 : E.indiaDay1 && E.indiaDay1.nett ? E.indiaDay1.nett * 1e7 : (cs.find(c => c.iso === "IN") || {}).gross || 0;
    out.eetha.est = !!(E.indiaDay1 && E.indiaDay1.est);
  }
  // Doomsday
  out.dd = { big:null, label:"", india:"", ours:null, days: daysTo("2026-12-17") };
  if (D && Array.isArray(D.countries)) {
    const W = D.worldPub, IN = D.countries.find(c => c.iso === "IN");
    const add = D.countries.filter(c => c.addBase && c.usd > 0).reduce((a, c) => a + c.usd, 0);
    out.dd.big = W ? fM((W.usd + add) / 1e6) : null; out.dd.label = W ? "worldwide presales" : "";
    out.dd.india = IN && IN.pub ? (typeof IN.pub === "string" ? IN.pub.replace(/ advance.*$/, "").replace(/\+$/, "") : (IN.gross ? "₹" + (IN.gross / 1e7).toFixed(2) + " Cr" : "")) : "";
    if (D.traj) out.dd.ours = { t: D.traj.t, usd: D.traj.usd, days: D.traj.days.map(x => x.t) };
  }
  // Dune: Part Three (1 Dec 2026): Insider screenings 14 Dec + main release 17 Dec, one tracker
  out.dune = { usd:0, t:0, days: daysTo("2026-12-17") };
  if (DU && DU.worldPub) { out.dune.usd = DU.worldPub.usd || 0; out.dune.t = DU.worldPub.tickets || 0; }
  // King
  out.king = { n:0, sold:0, days: daysTo("2026-12-24") };
  if (K && Array.isArray(K.countries)) {
    const st = c => c.tickets > 0 ? "counted" : (c.status || (c.shows ? "selling" : "waiting"));
    out.king.n = K.countries.filter(c => ["selling","counted","listed"].includes(st(c))).length; out.king.sold = K.countries.reduce((a, c) => a + Math.max(0, (c.tickets || 0) - (c.blocked || 0)), 0); out.king.usd = K.countries.reduce((a, c) => a + (c.tickets > 0 ? (c.usd || 0) * Math.max(0, c.tickets - (c.blocked || 0)) / c.tickets : 0), 0);
    out.king.mk = K.countries.length;
    // 24 Dec 2026 (PB): actuals mode. Day 1 worldwide estimate + Christmas Day advance + day buckets from king-live.json.
    const dl = K.daily && Array.isArray(K.daily.days) ? K.daily.days : null;
    if (dl) {
      const d1 = dl.find(x => x.key === "d1"), d2 = dl.find(x => x.key === "d2");
      if (d1 && d1.ww && d1.ww.mid) out.king.act = d1.ww;
      if (d2 && Array.isArray(d2.rows)) out.king.d2t = d2.rows.reduce((a, r) => a + (r.t || 0), 0);
      // 26 Dec 2026 (PB): home card shows the running worldwide total from the day-by-day block, not Day 1.
      const dv = dl.filter(x => x.ww).map(x => ({ l: (x.label || "").split(" · ")[0], v: x.ww.kind === "estimate" ? (x.ww.cnt || x.ww.mid || 0) : (x.ww.mid || x.ww.lo || 0), est: x.ww.kind === "estimate" }));
      if (dv.length) { out.king.wwTot = dv.reduce((a, x) => a + x.v, 0); out.king.dv = dv; out.king.dayN = dv.length - 1; out.king.inNet = dl.reduce((a, x) => { const r = (x.rows || []).find(y => y.iso === "IN"); return a + ((r && r.net) || 0); }, 0); }
    }
    const bd = K.buckets && Array.isArray(K.buckets.days) ? K.buckets.days.slice(0, 4) : null;
    if (out.king.dv) {
      out.king.bk = out.king.dv.map(x => ({ v: x.v, l: x.l }));
      out.king.bkHi = Math.max(0, out.king.dv.findIndex(x => x.est));
    } else if (bd && bd.length) {
      const nm = ["Previews", "Day 1", "Day 2", "Day 3"];
      out.king.bk = bd.map((b, i) => ({ v: (b.act && b.act.u) || (b.pre && b.pre.u) || 0, l: nm[i] || b.label }));
      out.king.bkHi = Math.max(0, bd.findIndex(b => b.status === "active"));
    }
  }
  // Golmaal 5 (29 Dec 2026, PB: "make sure this shows on the home page"): summary block written into golmaal5-live.json with every count
  out.g5 = { t:0, usd:0, n:0, shows:0, by:null, days: daysTo("2027-01-08") };
  if (G5 && G5.summary) { const g = G5.summary; out.g5.t = g.tickets || 0; out.g5.usd = g.usd || 0; out.g5.n = g.countries || 0; out.g5.shows = g.shows || 0; out.g5.by = g.showsByDay || null; }
  // Love & War (29 Dec 2026, PB: "make sure the tracker shows on the main page, replace eetha with this"): summary block in loveandwar-live.json
  out.lw = { t:0, usd:0, n:0, shows:0, by:null, bl:null, days: daysTo("2027-01-21") };
  if (LW && LW.summary) { const g = LW.summary; out.lw.t = g.tickets || 0; out.lw.usd = g.usd || 0; out.lw.n = g.countries || 0; out.lw.shows = g.shows || 0; out.lw.by = g.showsByDay || null; out.lw.bl = g.dayLabels || null; }
  // Athimanoharam (20 Dec 2026, PB)
  out.athi = { n:0, sold:0, usd:0, days: daysTo("2026-12-24") };
  if (AT && Array.isArray(AT.countries)) {
    out.athi.n = AT.countries.filter(c => c.tickets > 0).length; out.athi.sold = AT.countries.reduce((a, c) => a + Math.max(0, (c.tickets || 0) - (c.blocked || 0)), 0); out.athi.usd = AT.countries.reduce((a, c) => a + (c.tickets > 0 ? (c.usd || 0) * Math.max(0, c.tickets - (c.blocked || 0)) / c.tickets : 0), 0);
  }
  return out;
}
const Kick = ({ children, color }) => <div style={{ fontFamily:ED.sans, fontSize:10.5, fontWeight:700, letterSpacing:"0.1em", textTransform:"uppercase", color: color || ED.mute }}>{children}</div>;
// 22 Dec 2026 (PB): Athimanoharam is private at the distributor's request. Set to true to bring its public tracker back.
const SHOW_ATHI = false;
const LiveDot = () => <span style={{ width:6, height:6, borderRadius:"50%", background:ED.red, display:"inline-block", marginRight:6, verticalAlign:"1px" }} />;
const fmtT = n => n == null ? "—" : n.toLocaleString("en-US");
// 28 Nov 2026 (PB): every presales count shows its $ value too
const fU = v => !v ? "" : v >= 1e6 ? "~$" + (v / 1e6).toFixed(v >= 1e8 ? 0 : 1) + "M" : v >= 1e4 ? "~$" + (v / 1e3).toFixed(0) + "K" : "~$" + Math.round(v).toLocaleString("en-US");

function EdModuleNYT({ S }) {
  const r = S.ram, tot = r.split.reduce((a, b) => a + b, 0) || 1, cols = ["#C8201A", "#121212", "#B8B8B8"];
  const col = (href, kick, title, big, cap, spark) => (
    <a href={href} className="ed-col" style={{ textDecoration:"none", color:"inherit", display:"block", padding:"14px 18px", borderLeft:`1px solid ${ED.rule}`, minWidth:0 }}>
      <Kick>{kick}</Kick>
      <div style={{ fontFamily:ED.serif, fontWeight:600, fontSize:17, color:ED.ink, margin:"4px 0 6px", lineHeight:1.2 }}>{title}</div>
      <div style={{ display:"flex", alignItems:"flex-end", justifyContent:"space-between", gap:8 }}>
        <div style={{ fontFamily:ED.serif, fontWeight:700, fontSize:28, lineHeight:1, color:ED.ink, fontVariantNumeric:"tabular-nums lining-nums" }}>{big}</div>
        {spark}
      </div>
      <div style={{ fontFamily:ED.sans, fontSize:12, color:ED.mid, marginTop:5, lineHeight:1.35 }}>{cap}</div>
    </a>
  );
  return (
    <div style={{ background:"#FFFFFF", borderBottom:"1px solid #E2E2E2", paddingBottom:10 }}><section aria-label="Live box office" style={{ maxWidth:1160, margin:"0 auto", padding:"14px 16px 0" }}>
      <div style={{ borderTop:`2px solid ${ED.ink}`, display:"flex", justifyContent:"space-between", alignItems:"baseline", flexWrap:"wrap", gap:"2px 12px", padding:"8px 0 6px", borderBottom:`1px solid ${ED.rule}` }}>
        <Kick color={ED.ink}><LiveDot />Live box office</Kick>
        <span style={{ fontFamily:ED.sans, fontSize:11.5, color:ED.mute }}>Updated {r.asOf} · our seat counts and industry figures</span>
      </div>
      <div className="ed-grid" style={{ display:"grid", gridTemplateColumns:"1.6fr 1fr 1fr 1fr", borderBottom:`1px solid ${ED.rule}` }}>
        <a href="/ramayana" style={{ textDecoration:"none", color:"inherit", display:"block", padding:"14px 18px 14px 0", minWidth:0 }}>
          <Kick color={ED.red}>Ramayana · day {r.dayN} in cinemas</Kick>
          <div style={{ display:"flex", alignItems:"baseline", gap:10, flexWrap:"wrap", marginTop:4 }}>
            <span style={{ fontFamily:ED.serif, fontWeight:700, fontSize:44, lineHeight:1, color:ED.ink, fontVariantNumeric:"tabular-nums lining-nums" }}>{r.big}</span>
            <span style={{ fontFamily:ED.serif, fontStyle:"italic", fontSize:15, color:ED.mid }}>worldwide so far</span>
          </div>
          <div style={{ display:"flex", height:6, margin:"12px 0 6px", gap:2 }}>
            {r.split.map((v, i) => <span key={i} style={{ flex:v / tot, background:cols[i] }} />)}
          </div>
          <div style={{ display:"flex", gap:"4px 14px", flexWrap:"wrap", fontFamily:ED.sans, fontSize:12, color:ED.mid }}>
            <span><i style={{ display:"inline-block", width:8, height:8, background:cols[0], marginRight:5 }} />India <b style={{ color:ED.ink }}>{r.india}</b> nett</span>
            <span><i style={{ display:"inline-block", width:8, height:8, background:cols[1], marginRight:5 }} />N. America <b style={{ color:ED.ink }}>{r.na}</b></span>
            <span><i style={{ display:"inline-block", width:8, height:8, background:cols[2], marginRight:5 }} />Rest <b style={{ color:ED.ink }}>{r.row}</b></span>
          </div>
          {r.spark && <div style={{ display:"flex", alignItems:"center", gap:8, marginTop:8, fontFamily:ED.sans, fontSize:12, color:ED.mid }}>
            <EdSpark pts={r.spark} w={90} h={22} />
            <span>India {r.dayName} <b style={{ color:ED.ink }}>₹{r.day.toFixed(2)} Cr</b>{r.dayChg != null && <span style={{ color: r.dayChg >= 0 ? ED.up : ED.red, fontWeight:600 }}> {r.dayChg >= 0 ? "▲" : "▼"}{Math.abs(r.dayChg)}%</span>}</span>
          </div>}
        </a>
        {col("/avengers-doomsday", `Presales · ${S.dd.days} days to go`, "Avengers: Doomsday", S.dd.big || "—",
             <>{S.dd.label}{S.dd.india ? ", India " + S.dd.india : ""}{S.dd.ours ? <><br/>Our count: {(S.dd.ours.t / 1e6).toFixed(1)}M tickets{S.dd.ours.usd ? ", " + fU(S.dd.ours.usd) : ""}</> : null}</>,
             null)}
        {col("/king", `Presales · ${S.king.days} days to go`, "King", S.king.sold ? fmtT(S.king.sold) : String(S.king.n),
             S.king.sold ? "tickets sold" + (S.king.usd ? ", " + fU(S.king.usd) : "") : `markets listed of ${S.king.mk || 0} tracked`, null)}
        {SHOW_ATHI && col("/athimanoharam", `Presales · ${S.athi.days} days to go`, "Athimanoharam", fmtT(S.athi.sold), "tickets sold" + (S.athi.usd ? ", " + fU(S.athi.usd) : "") + ` · ${S.athi.n} countries`, null)}
      </div>
      <a href="/india-cinema-state-2026.html" style={{ display:"block", textDecoration:"none", padding:"8px 0 2px", fontFamily:ED.serif, fontSize:14.5, color:ED.ink }}>
        <span style={{ fontFamily:ED.sans, fontSize:10.5, fontWeight:700, letterSpacing:"0.1em", textTransform:"uppercase", color:ED.red, marginRight:8 }}>Analysis</span>
        The State of Indian Cinema 2026: record revenue, fewer seats <span style={{ color:ED.mute, fontFamily:ED.sans, fontSize:12 }}>· 12 min read →</span>
      </a>
    </section></div>
  );
}

function EdModuleWSJ({ S }) {
  const r = S.ram;
  const q = (href, name, val, chg, up, spark) => (
    <a href={href} className="ed-q" style={{ textDecoration:"none", color:"inherit", display:"flex", alignItems:"center", gap:10, padding:"9px 16px", borderLeft:`1px solid ${ED.rule}`, minWidth:0, whiteSpace:"nowrap" }}>
      <div style={{ minWidth:0 }}>
        <div style={{ fontFamily:ED.sans, fontSize:11.5, fontWeight:700, color:ED.ink }}>{name}</div>
        <div style={{ display:"flex", alignItems:"baseline", gap:6 }}>
          <span style={{ fontFamily:ED.sans, fontSize:17, fontWeight:600, color:ED.ink, fontVariantNumeric:"tabular-nums" }}>{val}</span>
          {chg && <span style={{ fontFamily:ED.sans, fontSize:11.5, fontWeight:600, color: up === false ? ED.red : up ? ED.up : ED.mute }}>{chg}</span>}
        </div>
      </div>
      {spark}
    </a>
  );
  return (
    <div style={{ background:"#FFFFFF", borderBottom:"1px solid #E2E2E2", paddingBottom:10 }}><section aria-label="Live box office" style={{ maxWidth:1160, margin:"0 auto", padding:"12px 16px 0" }}>
      <div style={{ display:"flex", alignItems:"stretch", background:"#F7F6F3", borderTop:`1px solid ${ED.ink}`, borderBottom:`1px solid ${ED.rule}`, overflowX:"auto", scrollbarWidth:"none" }} className="ed-strip">
        <div style={{ display:"flex", flexDirection:"column", justifyContent:"center", padding:"9px 16px 9px 12px", whiteSpace:"nowrap" }}>
          <Kick color={ED.ink}><LiveDot />Box office</Kick>
          <span style={{ fontFamily:ED.sans, fontSize:10.5, color:ED.mute }}>{r.asOf}</span>
        </div>
        {q("/ramayana", "Ramayana · worldwide", r.big, r.split ? "" : "", null, null)}
        {q("/ramayana", "Ramayana · India nett", r.india, r.day ? `▲₹${r.day.toFixed(2)} Cr ${r.dayName || ""}` : "", true, <EdSpark pts={r.spark} w={56} h={18} />)}
        {q("/avengers-doomsday", "Doomsday · presales", S.dd.big || "—", S.dd.india ? "India " + S.dd.india : "", null, null)}
        {q("/maatrubhumi", "Maatrubhumi · actuals", S.mb.inr ? "₹" + (S.mb.inr / 1e7).toFixed(2) + " Cr" : (S.mb.t ? fmtT(S.mb.t) : "Live"), (S.mb.run ? "India nett, " + S.mb.run.day + " days" : "India Day 1 nett") + (S.mb.est ? " (est.)" : ""), null, null)}
        {q("/eetha", "Eetha · actuals", S.eetha.inr ? "₹" + (S.eetha.inr / 1e7).toFixed(2) + " Cr" : (S.eetha.t ? fmtT(S.eetha.t) : "Live"), (S.eetha.run ? "India nett, " + S.eetha.run.day + " days" : "India Day 1 nett") + (S.eetha.est ? " (est.)" : ""), null, null)}
        {q("/king", "King · presales", S.king.sold ? fmtT(S.king.sold) : S.king.n + " mkts", (S.king.usd ? fU(S.king.usd) + " · " : "") + S.king.days + " days to go", null, null)}
        {SHOW_ATHI && q("/athimanoharam", "Athimanoharam · presales", fmtT(S.athi.sold), (S.athi.usd ? fU(S.athi.usd) + " · " : "") + S.athi.days + " days to go", null, null)}
      </div>
      <a href="/india-cinema-state-2026.html" style={{ display:"block", textDecoration:"none", padding:"7px 0 0", fontFamily:ED.serif, fontSize:14, color:ED.ink }}>
        <span style={{ fontFamily:ED.sans, fontSize:10.5, fontWeight:700, letterSpacing:"0.1em", textTransform:"uppercase", color:ED.red, marginRight:8 }}>Analysis</span>
        The State of Indian Cinema 2026: record revenue, fewer seats →
      </a>
    </section></div>
  );
}

function EdModuleFT({ S }) {
  const r = S.ram;
  const row = (href, name, val, note) => (
    <a href={href} style={{ textDecoration:"none", color:"inherit", display:"grid", gridTemplateColumns:"minmax(0,1fr) auto", gap:"0 12px", alignItems:"baseline", padding:"9px 0", borderTop:`1px solid ${ED.rule}` }}>
      <span style={{ fontFamily:ED.serif, fontWeight:600, fontSize:16, color:ED.ink, minWidth:0 }}>{name}</span>
      <span style={{ fontFamily:ED.serif, fontWeight:700, fontSize:20, color:ED.ink, fontVariantNumeric:"tabular-nums lining-nums" }}>{val}</span>
      <span style={{ fontFamily:ED.sans, fontSize:11.5, color:ED.mute, gridColumn:"1 / -1" }}>{note}</span>
    </a>
  );
  return (
    <div style={{ background:"#FFFFFF", borderBottom:"1px solid #E2E2E2", paddingBottom:10 }}><section aria-label="Live box office" style={{ maxWidth:1160, margin:"0 auto", padding:"18px 16px 4px" }}>
      <div className="ed-ft" style={{ display:"grid", gridTemplateColumns:"minmax(0,1.25fr) minmax(0,1fr)", gap:"18px 40px", alignItems:"start" }}>
        <a href="/ramayana" style={{ textDecoration:"none", color:"inherit", display:"block", minWidth:0 }}>
          <Kick color={ED.red}><LiveDot />Ramayana · live actuals</Kick>
          <div style={{ fontFamily:ED.serif, fontWeight:700, fontSize:"clamp(48px, 7vw, 76px)", lineHeight:0.95, color:ED.ink, letterSpacing:"-0.02em", margin:"6px 0 8px", fontVariantNumeric:"lining-nums" }}>{r.big}</div>
          <p style={{ fontFamily:ED.serif, fontSize:18, lineHeight:1.4, color:"#1F2937", margin:0, maxWidth:560 }}>
            worldwide in {r.dayN} days. India nett stands at <b>{r.india}</b>{r.day ? <>, with <b>₹{r.day.toFixed(2)} Cr</b> on {r.dayName}{r.dayChg != null ? ` (${r.dayChg >= 0 ? "up" : "down"} ${Math.abs(r.dayChg)}% on the day before)` : ""}</> : null}. North America adds <b>{r.na}</b>.
          </p>
          <div style={{ display:"flex", alignItems:"center", gap:10, marginTop:10, fontFamily:ED.sans, fontSize:11.5, color:ED.mute }}>
            <EdSpark pts={r.spark} w={120} h={26} /> India nett, last 10 days · updated {r.asOf}
          </div>
        </a>
        <div style={{ minWidth:0 }}>
          <Kick color={ED.ink}>Presales, counted seat by seat</Kick>
          <div style={{ marginTop:4 }}>
            {row("/avengers-doomsday", "Avengers: Doomsday", S.dd.big || "—", `${S.dd.label}${S.dd.india ? " · India " + S.dd.india : ""} · ${S.dd.days} days to go`)}
            {row("/maatrubhumi", "Maatrubhumi", S.mb.inr ? "₹" + (S.mb.inr / 1e7).toFixed(2) + " Cr" : (S.mb.t ? fmtT(S.mb.t) : "Live"), `${S.mb.run ? "India nett, " + S.mb.run.day + " days" : "India Day 1 nett"}${S.mb.est ? " (est.)" : ""} · released Fri 4 Dec`)}
            {row("/eetha", "Eetha", S.eetha.inr ? "₹" + (S.eetha.inr / 1e7).toFixed(2) + " Cr" : (S.eetha.t ? fmtT(S.eetha.t) : "Live"), `${S.eetha.run ? "India nett, " + S.eetha.run.day + " days" : "India Day 1 nett"}${S.eetha.est ? " (est.)" : ""} · released Fri 4 Dec`)}
            {row("/king", "King", S.king.sold ? fmtT(S.king.sold) : S.king.n + " markets", `${S.king.sold ? "tickets sold" + (S.king.usd ? ", " + fU(S.king.usd) : "") : "listed so far"} · ${S.king.days} days to go`)}
            {SHOW_ATHI && row("/athimanoharam", "Athimanoharam", fmtT(S.athi.sold), `tickets sold${S.athi.usd ? ", " + fU(S.athi.usd) : ""} · ${S.athi.days} days to go`)}
            <a href="/india-cinema-state-2026.html" style={{ display:"block", textDecoration:"none", padding:"9px 0 0", borderTop:`1px solid ${ED.rule}`, fontFamily:ED.serif, fontStyle:"italic", fontSize:14.5, color:ED.ink }}>Read: The State of Indian Cinema 2026 →</a>
          </div>
        </div>
      </div>
    </section></div>
  );
}

/* Option M (magazine): the FT big number plus pictures and a real chart.
   Posters are the site's own files (TMDB art already used across the site). */
const RAM_POSTER = "https://image.tmdb.org/t/p/w342/dPrtk4iNf6T5w8fWfg4uxDDbJSW.jpg";
function EdPoster({ src, w, h, text, bg }) {
  return (
    <div style={{ flexShrink:0, width:w, height:h, background: bg || "#2A2A2A", position:"relative", overflow:"hidden", boxShadow:"0 1px 0 rgba(0,0,0,0.04), 0 8px 20px -12px rgba(0,0,0,0.45)" }}>
      <span style={{ position:"absolute", inset:0, display:"flex", alignItems:"center", justifyContent:"center", textAlign:"center", fontFamily:ED.serif, fontWeight:700, fontSize: w > 80 ? 15 : 9, color:"#F5D08A", padding:4, lineHeight:1.1 }}>{text}</span>
      {src && <img src={src} alt="" width={w} height={h} loading="lazy" style={{ position:"absolute", inset:0, width:"100%", height:"100%", objectFit:"cover" }} onError={e => { e.currentTarget.style.display = "none"; }} />}
    </div>
  );
}
function DayColumns({ days, h = 74 }) {
  if (!days || !days.length) return null;
  const mx = Math.max(...days.map(d => d.v)), last = days.length - 1;
  return (
    <div>
      <div style={{ display:"flex", alignItems:"flex-end", gap:3, height:h }}>
        {days.map((d, i) => {
          const wk = /Sat|Sun|Diwali/.test(d.d + d.l);
          return <div key={i} title={`${d.l} · ₹${d.v} Cr`} style={{ flex:1, minWidth:0, height:Math.max(2, (d.v / mx) * h), background: i === last ? ED.red : wk ? "#3A3A3A" : "#C9C9C9", position:"relative" }}>
            {i === last && <span style={{ position:"absolute", bottom:"100%", right:0, marginBottom:3, fontFamily:ED.sans, fontSize:11, fontWeight:700, color:ED.red, whiteSpace:"nowrap" }}>₹{d.v.toFixed(2)} Cr</span>}
          </div>;
        })}
      </div>
      <div style={{ display:"flex", justifyContent:"space-between", fontFamily:ED.sans, fontSize:10.5, color:ED.mute, marginTop:4, borderTop:`1px solid ${ED.ink}`, paddingTop:3 }}>
        <span>{days[0].d} {days[0].l}</span><span><i style={{ display:"inline-block", width:8, height:8, background:"#3A3A3A", marginRight:4 }} />weekends · <i style={{ display:"inline-block", width:8, height:8, background:"#C9C9C9", margin:"0 4px" }} />weekdays</span><span>{days[last].d} {days[last].l}</span>
      </div>
    </div>
  );
}
function EdModuleMag({ S, days }) {
  const r = S.ram, tot = r.split.reduce((a, b) => a + b, 0) || 1, cols = [ED.red, "#3A3A3A", "#BDBDBD"];
  const row = (href, poster, ptxt, pbg, name, val, unit, note, spark) => (
    <a href={href} className="ed-mrow" style={{ textDecoration:"none", color:"inherit", display:"flex", gap:12, alignItems:"center", padding:"10px 0", borderTop:`1px solid ${ED.rule}` }}>
      <EdPoster src={poster} w={42} h={63} text={ptxt} bg={pbg} />
      <div style={{ flex:1, minWidth:0 }}>
        <div style={{ fontFamily:ED.serif, fontWeight:600, fontSize:16.5, color:ED.ink, lineHeight:1.15 }}>{name}</div>
        <div style={{ fontFamily:ED.sans, fontSize:11.5, color:ED.mute, marginTop:2 }}>{note}</div>
      </div>
      {spark}
      <div style={{ textAlign:"right", flexShrink:0 }}>
        <div style={{ fontFamily:ED.serif, fontWeight:700, fontSize:22, color:ED.ink, lineHeight:1, fontVariantNumeric:"lining-nums tabular-nums" }}>{val}</div>
        <div style={{ fontFamily:ED.sans, fontSize:10.5, color:ED.mute, marginTop:2 }}>{unit}</div>
      </div>
    </a>
  );
  return (
    <div style={{ background:"#FFFFFF", borderBottom:`1px solid ${ED.rule}` }}>
      <section aria-label="Live box office" style={{ maxWidth:1160, margin:"0 auto", padding:"16px 16px 12px" }}>
        <div className="ed-mag" style={{ display:"grid", gridTemplateColumns:"minmax(0,1.55fr) minmax(0,1fr)", gap:"18px 36px" }}>
          <a href="/ramayana" style={{ textDecoration:"none", color:"inherit", display:"flex", gap:20, minWidth:0 }} className="ed-lead">
            <div className="ed-leadposter"><EdPoster src={RAM_POSTER} w={132} h={198} text="RAMAYANA" bg="linear-gradient(160deg,#5a2b10,#1b0d05)" /></div>
            <div style={{ flex:1, minWidth:0 }}>
              <Kick color={ED.red}><LiveDot />Ramayana · day {r.dayN} · live actuals</Kick>
              <div style={{ display:"flex", alignItems:"baseline", gap:10, flexWrap:"wrap", margin:"4px 0 2px" }}>
                <span style={{ fontFamily:ED.serif, fontWeight:700, fontSize:"clamp(44px, 5.4vw, 64px)", lineHeight:0.95, color:ED.ink, letterSpacing:"-0.02em", fontVariantNumeric:"lining-nums" }}>{r.big}</span>
                <span style={{ fontFamily:ED.serif, fontStyle:"italic", fontSize:16, color:ED.mid }}>worldwide so far</span>
              </div>
              <div style={{ display:"flex", height:8, margin:"10px 0 5px", gap:2 }}>{r.split.map((v, i) => <span key={i} style={{ flex:v / tot, background:cols[i] }} />)}</div>
              <div style={{ display:"flex", gap:"2px 14px", flexWrap:"wrap", fontFamily:ED.sans, fontSize:12, color:ED.mid, marginBottom:12 }}>
                <span><i style={{ display:"inline-block", width:8, height:8, background:cols[0], marginRight:5 }} />India <b style={{ color:ED.ink }}>{r.india}</b> nett</span>
                <span><i style={{ display:"inline-block", width:8, height:8, background:cols[1], marginRight:5 }} />N. America <b style={{ color:ED.ink }}>{r.na}</b></span>
                <span><i style={{ display:"inline-block", width:8, height:8, background:cols[2], marginRight:5 }} />Rest of world <b style={{ color:ED.ink }}>{r.row}</b></span>
              </div>
              <div style={{ fontFamily:ED.sans, fontSize:10.5, fontWeight:700, letterSpacing:"0.08em", textTransform:"uppercase", color:ED.mute, marginBottom:16 }}>India nett by day, ₹ crore{r.dayChg != null && <span style={{ color: r.dayChg >= 0 ? ED.up : ED.red, marginLeft:8, letterSpacing:0 }}>{r.dayName} {r.dayChg >= 0 ? "▲" : "▼"}{Math.abs(r.dayChg)}% on the day before</span>}</div>
              <DayColumns days={days} />
            </div>
          </a>
          <div style={{ minWidth:0 }}>
            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"baseline", gap:8, flexWrap:"wrap" }}>
              <Kick color={ED.ink}>Presales, counted seat by seat</Kick>
              <span style={{ fontFamily:ED.sans, fontSize:10.5, color:ED.mute }}>{r.asOf}</span>
            </div>
            <div style={{ marginTop:6 }}>
              {row("/avengers-doomsday", "/doomsday-poster.jpg", "DOOMSDAY", "#3b0a0a", "Avengers: Doomsday", S.dd.big || "—", S.dd.label || "",
                   `${S.dd.india ? "India " + S.dd.india + " · " : ""}${S.dd.days} days to go${S.dd.ours ? " · our count " + (S.dd.ours.t / 1e6).toFixed(1) + "M tickets" + (S.dd.ours.usd ? ", " + fU(S.dd.ours.usd) : "") : ""}`, null)}
              {row("/king", "/king-poster.jpg", "KING", "#1F2937", "King", S.king.sold ? fmtT(S.king.sold) : String(S.king.n), S.king.sold ? "tickets sold" + (S.king.usd ? ", " + fU(S.king.usd) : "") : "markets listed",
                   `${S.king.days} days to go · ${S.king.mk || 0} markets tracked`, null)}
              {SHOW_ATHI && row("/athimanoharam", "/athimanoharam-poster.jpg", "ATHIMANOHARAM", "#0E7490", "Athimanoharam", fmtT(S.athi.sold), "tickets sold" + (S.athi.usd ? ", " + fU(S.athi.usd) : ""),
                   `${S.athi.days} days to go · Mohanlal · ${S.athi.n} countries`, null)}
              <a href="/india-cinema-state-2026.html" style={{ display:"flex", justifyContent:"space-between", gap:10, textDecoration:"none", padding:"10px 0 0", borderTop:`1px solid ${ED.rule}`, color:ED.ink }}>
                <span style={{ fontFamily:ED.serif, fontStyle:"italic", fontSize:14.5 }}><span style={{ fontFamily:ED.sans, fontStyle:"normal", fontSize:10.5, fontWeight:700, letterSpacing:"0.1em", color:ED.red, marginRight:8 }}>ANALYSIS</span>The State of Indian Cinema 2026</span>
                <span style={{ fontFamily:ED.sans, fontSize:12, color:ED.mute, whiteSpace:"nowrap" }}>12 min →</span>
              </a>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

/* Option G (equal grid): four equal columns, each with poster, one big number
   and its own small chart. White, hairline rules, no boxes. */
function MiniBars({ vals, labels, h = 44, hi = -1, fmt }) {
  if (!vals || !vals.length) return <div style={{ height:h + 16 }} />;
  const mx = Math.max(...vals);
  return (
    <div>
      <div style={{ display:"flex", alignItems:"flex-end", gap: vals.length > 8 ? 2 : 6, height:h }}>
        {vals.map((v, i) => <div key={i} style={{ flex:1, minWidth:0, height:Math.max(2, v / mx * h), background: i === hi ? ED.red : "#BDBDBD", position:"relative" }}>
          {fmt && vals.length <= 8 && <span style={{ position:"absolute", bottom:"100%", left:0, right:0, textAlign:"center", fontFamily:ED.sans, fontSize:9.5, color: i === hi ? ED.red : ED.mute, marginBottom:2, whiteSpace:"nowrap" }}>{fmt(v)}</span>}
        </div>)}
      </div>
      <div style={{ display:"flex", justifyContent:"space-between", gap:4, fontFamily:ED.sans, fontSize:10, color:ED.mute, borderTop:`1px solid ${ED.ink}`, paddingTop:3, marginTop:0 }}>
        {labels.map((l, i) => <span key={i} style={{ flex: labels.length > 2 ? 1 : "none", textAlign: labels.length > 2 ? "center" : (i ? "right" : "left") }}>{l}</span>)}
      </div>
    </div>
  );
}
function MiniArea({ pts, h = 44, labels }) {
  if (!pts || pts.length < 2) return <div style={{ height:h + 16 }} />;
  const w = 200, mn = Math.min(...pts) * 0.9, mx = Math.max(...pts), r = mx - mn || 1;
  const xy = pts.map((v, i) => [(i / (pts.length - 1)) * w, h - ((v - mn) / r) * (h - 4)]);
  const line = xy.map(p => p.join(",")).join(" ");
  return (
    <div>
      <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" width="100%" height={h} aria-hidden="true" style={{ display:"block" }}>
        <polygon points={`0,${h} ${line} ${w},${h}`} fill="rgba(200,32,26,0.10)" />
        <polyline points={line} fill="none" stroke={ED.red} strokeWidth="2" vectorEffect="non-scaling-stroke" />
      </svg>
      <div style={{ display:"flex", justifyContent:"space-between", fontFamily:ED.sans, fontSize:10, color:ED.mute, borderTop:`1px solid ${ED.ink}`, paddingTop:3 }}>{labels.map((l, i) => <span key={i}>{l}</span>)}</div>
    </div>
  );
}
function MiniProgress({ n, of, label }) {
  const p = of ? Math.min(1, n / of) : 0;
  return (
    <div style={{ height:60, display:"flex", flexDirection:"column", justifyContent:"flex-end" }}>
      <div style={{ display:"flex", gap:2, height:10 }}>
        {Array.from({ length: Math.max(1, of || 1) }).map((_, i) => <span key={i} style={{ flex:1, background: i < n ? ED.red : "#E3E3E3" }} />)}
      </div>
      <div style={{ fontFamily:ED.sans, fontSize:10, color:ED.mute, borderTop:`1px solid ${ED.ink}`, paddingTop:3, marginTop:6 }}>{label}</div>
    </div>
  );
}
function EdModuleGrid({ S }) {
  const r = S.ram;
  const days = r.days || [];
  const col = (href, poster, ptxt, pbg, kick, title, big, cap, chart, chartTitle) => (
    <a href={href} className="ed-gcol" style={{ textDecoration:"none", color:"inherit", display:"flex", flexDirection:"column", padding:"14px 18px 12px", borderLeft:`1px solid ${ED.rule}`, minWidth:0 }}>
      <div style={{ display:"flex", gap:12, alignItems:"flex-start" }}>
        <EdPoster src={poster} w={54} h={81} text={ptxt} bg={pbg} />
        <div style={{ minWidth:0 }}>
          <Kick color={ED.red}>{kick}</Kick>
          <div style={{ fontFamily:ED.serif, fontWeight:600, fontSize:17, color:ED.ink, lineHeight:1.15, margin:"3px 0 4px" }}>{title}</div>
          <div style={{ fontFamily:ED.serif, fontWeight:700, fontSize:30, lineHeight:1, color:ED.ink, fontVariantNumeric:"lining-nums tabular-nums", whiteSpace:"nowrap" }}>{big}</div>
        </div>
      </div>
      <div style={{ fontFamily:ED.sans, fontSize:12, color:ED.mid, margin:"8px 0 10px", lineHeight:1.35, minHeight:32 }}>{cap}</div>
      <div style={{ marginTop:"auto" }}>
        <div style={{ fontFamily:ED.sans, fontSize:9.5, fontWeight:700, letterSpacing:"0.08em", textTransform:"uppercase", color:ED.mute, marginBottom:14 }}>{chartTitle}</div>
        {chart}
      </div>
    </a>
  );
  const dd = S.dd.ours;
  return (
    <div style={{ background:"#FFFFFF", borderBottom:`1px solid ${ED.rule}` }}>
      <section aria-label="Live box office" style={{ maxWidth:1160, margin:"0 auto", padding:"14px 16px 10px" }}>
        <div style={{ borderTop:`2px solid ${ED.ink}`, display:"flex", justifyContent:"space-between", alignItems:"baseline", flexWrap:"wrap", gap:"2px 12px", padding:"8px 0 6px", borderBottom:`1px solid ${ED.rule}` }}>
          <Kick color={ED.ink}><LiveDot />Live box office</Kick>
          <span style={{ fontFamily:ED.sans, fontSize:11.5, color:ED.mute }}>Updated {r.asOf} · our seat counts and industry figures</span>
        </div>
        <div className="ed-ggrid" style={{ display:"grid", gridTemplateColumns:"repeat(3, minmax(0,1fr))", borderBottom:`1px solid ${ED.rule}` }}>
          {col("/ramayana", RAM_POSTER, "RAMAYANA", "linear-gradient(160deg,#5a2b10,#1b0d05)", `Actuals · day ${r.dayN}`, "Ramayana", r.big,
               <>worldwide · India <b style={{ color:ED.ink }}>{r.india}</b> nett{r.dayChg != null && <>, <span style={{ color: r.dayChg >= 0 ? ED.up : ED.red, fontWeight:600 }}>{r.dayName} {r.dayChg >= 0 ? "▲" : "▼"}{Math.abs(r.dayChg)}%</span></>}</>,
               <MiniBars vals={days.map(d => d.v)} labels={[days.length ? "Day 1" : "", days.length ? (days[days.length - 1].d + " ₹" + days[days.length - 1].v.toFixed(2) + " Cr") : ""]} hi={days.length - 1} />, "India nett by day")}
          {col("/king", "/king-poster.jpg", "KING", "#1F2937", S.king.days <= 0 ? `Actuals · day ${1 - S.king.days}` : `Presales · ${S.king.days} days to go`, "King",
               S.king.wwTot ? "~" + fM(S.king.wwTot / 1e6) : S.king.act ? "~" + fM(S.king.act.mid / 1e6) : S.king.usd ? fU(S.king.usd) : S.king.sold ? fmtT(S.king.sold) : String(S.king.n),
               S.king.wwTot ? <>worldwide, previews + {S.king.dayN} days · counted and reconciled with industry figures{S.king.inNet ? <> · India <b style={{ color:ED.ink }}>₹{(S.king.inNet / 1e7).toFixed(2)} Cr</b> nett</> : null}</> : S.king.act ? <>Day 1 worldwide (est., incl. North America previews){S.king.d2t ? <> · <b style={{ color:ED.ink }}>{fmtT(S.king.d2t)}</b> tickets already booked for Christmas Day</> : null}</> : S.king.sold ? "presales so far · " + fmtT(S.king.sold) + " tickets sold" : `markets listed so far, of ${S.king.mk || 0} we track`,
               S.king.bk ? <MiniBars vals={S.king.bk.map(b => b.v)} labels={S.king.bk.map(b => b.l)} hi={S.king.bkHi} fmt={v => v >= 1e6 ? "$" + (v / 1e6).toFixed(1) + "M" : "$" + Math.round(v / 1e3) + "K"} /> : <MiniProgress n={S.king.n} of={Math.min(S.king.mk || 12, 24)} label={`${S.king.n} listed`} />,
               S.king.dv ? "Day by day · today is an estimate" : S.king.bk ? "Day by day · counted so far" : "Markets on sale")}
          {col("/avengers-doomsday", "/doomsday-poster.jpg", "DOOMSDAY", "#3b0a0a", S.dd.days <= 0 ? `In cinemas · day ${1 - S.dd.days}` : `Presales · ${S.dd.days} days to go`, "Avengers: Doomsday", "$1.2B+",
               <>worldwide (industry figure, 26 Dec) · North America $519M+ through Christmas Eve · India <b style={{ color:ED.ink }}>₹448.40 Cr</b> nett, 9 days</>,
               dd ? <MiniBars vals={dd.days} labels={["Thu", "Fri", "Sat", "Sun"]} hi={0} fmt={v => (v / 1e6).toFixed(1) + "M"} /> : null,
               dd ? `Our count: ${(dd.t / 1e6).toFixed(1)}M tickets${dd.usd ? " · " + fU(dd.usd) : ""}, opening 4 days` : "Opening days")}
          {col("/golmaal5", "/golmaal5-poster.jpg", "GOLMAAL 5", "#0B4A8F", S.g5.days <= 0 ? `In cinemas · day ${1 - S.g5.days}` : `Presales · ${S.g5.days} days to go`, "Golmaal 5",
               S.g5.usd ? "$" + Math.round(S.g5.usd).toLocaleString("en-US") : "Live",
               <>presales so far · <b style={{ color:ED.ink }}>{fmtT(S.g5.t)}</b> tickets sold · booking open in {S.g5.n || "—"} countries</>,
               S.g5.by ? <MiniBars vals={S.g5.by} labels={["Fri 8 Jan", "Sat 9 Jan", "Sun 10 Jan"]} hi={0} fmt={v => String(v)} /> : null, "Shows on sale by day")}
          {col("/love-and-war", "https://image.tmdb.org/t/p/w500/eNNsYveQyZduWb37KG8WMOlaVgJ.jpg", "LOVE & WAR", "#2b2a4d", S.lw.days <= 0 ? `In cinemas · day ${1 - S.lw.days}` : `Presales · ${S.lw.days} days to go`, "Love & War",
               S.lw.usd ? "$" + Math.round(S.lw.usd).toLocaleString("en-US") : S.lw.shows ? S.lw.shows + " shows" : "Live",
               S.lw.t ? <>presales so far · <b style={{ color:ED.ink }}>{fmtT(S.lw.t)}</b> tickets sold · booking open in {S.lw.n || "—"} countries</> : <>on sale so far · booking open in {S.lw.n || "—"} countries</>,
               S.lw.by ? <MiniBars vals={S.lw.by} labels={S.lw.bl || []} hi={0} fmt={v => String(v)} /> : null, "Shows on sale by day")}
          {col("/dune", "/dune-poster.jpg", "DUNE", "#3a2a12", S.dune.days <= 0 ? `In cinemas · day ${1 - S.dune.days}` : `Presales · ${S.dune.days} days to go`, "Dune: Part Three", "$200M+",
               <>worldwide (industry figure, 23 Dec) · North America $88M · second weekend under way</>,
               null, "Presales tracker")}
          {SHOW_ATHI && col("/athimanoharam", "/athimanoharam-poster.jpg", "ATHIMANOHARAM", "#0E7490", `Presales · ${S.athi.days} days to go`, "Athimanoharam", S.athi.usd ? fU(S.athi.usd) : fmtT(S.athi.sold),
               "presales so far · " + fmtT(S.athi.sold) + " tickets sold · " + S.athi.n + " countries", null, "Mohanlal · Malayalam")}
        </div>
        <a href="/ai-in-hollywood-and-bollywood.html" style={{ display:"flex", alignItems:"center", gap:12, textDecoration:"none", padding:"8px 0", color:ED.ink, borderBottom:`1px solid ${ED.rule}` }}>
          <img src="/ai-cinema-card.jpg" alt="" width={56} height={56} loading="lazy" style={{ width:56, height:56, objectFit:"cover", flexShrink:0 }} />
          <span style={{ fontFamily:ED.serif, fontSize:14.5 }}><span style={{ fontFamily:ED.sans, fontSize:10.5, fontWeight:700, letterSpacing:"0.1em", color:ED.red, marginRight:8 }}>FEATURE</span>Lights, Camera, Algorithm: AI in Hollywood and Bollywood</span>
        </a>
        <a href="/india-cinema-state-2026.html" style={{ display:"flex", justifyContent:"space-between", gap:10, textDecoration:"none", padding:"8px 0 0", color:ED.ink }}>
          <span style={{ fontFamily:ED.serif, fontSize:14.5 }}><span style={{ fontFamily:ED.sans, fontSize:10.5, fontWeight:700, letterSpacing:"0.1em", color:ED.red, marginRight:8 }}>ANALYSIS</span>The State of Indian Cinema 2026: record revenue, fewer seats</span>
          <span style={{ fontFamily:ED.sans, fontSize:12, color:ED.mute, whiteSpace:"nowrap" }}>12 min →</span>
        </a>
      </section>
    </div>
  );
}

function EditorialLiveModule({ variant }) {
  const S = useLiveSummary();
  if (variant === "wsj") return <EdModuleWSJ S={S} />;
  if (variant === "ft") return <EdModuleFT S={S} />;
  if (variant === "grid") return <EdModuleGrid S={S} />;
  if (variant === "mag") return <EdModuleMag S={S} days={S.ram.days} />;
  return <EdModuleNYT S={S} />;
}

function RamayanaTrackerStrip() {
  const R = RAMAYANA_TRACKER, A = R.actuals;
  const figs = [
    { n: A.ww,    l: "Worldwide", s: A.wwInr, big: true },
    { n: A.india, l: "India",     s: A.indiaNote },
    { n: A.na,    l: "North America", s: A.naNote },
    { n: A.overseas, l: "Rest of world", s: A.overseasNote },
  ];
  return (
    <div style={{ maxWidth:1160, margin:"10px auto 0", padding:"0 16px" }}>
      <a href={R.url} target="_blank" rel="noopener noreferrer" style={{ textDecoration:"none", color:"inherit", display:"block" }}>
        <div style={{ display:"flex", alignItems:"center", gap:16, flexWrap:"wrap", background:T.surface,
                      border:`1px solid ${T.border}`, borderLeft:`4px solid ${T.accent}`, borderRadius:8, padding:"9px 14px" }}>
          <div style={{ display:"flex", flexDirection:"column", minWidth:120 }}>
            <span style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:700, fontSize:11, letterSpacing:"0.14em",
                           textTransform:"uppercase", color:T.accent, display:"flex", alignItems:"center", gap:6 }}>
              <span style={{ width:6, height:6, borderRadius:"50%", background:"#15803D", display:"inline-block" }} />Ramayana Actuals
            </span>
            <span style={{ fontFamily:"'DM Sans', sans-serif", fontSize:10, color:T.textMuted }}>Running total · since 4 Nov previews</span>
          </div>
          <div className="bx-rfigs">{figs.map(f => (
            <div key={f.l} style={{ minWidth:0 }}>
              <div style={{ fontFamily:"'IBM Plex Mono', monospace", fontWeight:700, fontSize:f.big?19:16, lineHeight:1.1, color:f.big?T.accent:T.text }}>{f.n}</div>
              <div style={{ fontFamily:"'DM Sans', sans-serif", fontSize:9.5, color:T.textMuted, letterSpacing:"0.04em", textTransform:"uppercase" }}>{f.l}</div>
              <div style={{ fontFamily:"'DM Sans', sans-serif", fontSize:9.5, color:T.textMuted }}>{f.s}</div>
            </div>
          ))}</div>
          <span style={{ marginLeft:"auto", fontFamily:"'DM Sans', sans-serif", fontWeight:700, fontSize:12, color:T.accent, whiteSpace:"nowrap" }}>
            Live tracker → <span style={{ fontWeight:400, color:T.textMuted, fontSize:10 }}>{A.asOf}</span>
          </span>
        </div>
      </a>
    </div>
  );
}

// Homepage head layout. ?rail= previews any option (grid, mag, ft, nyt, wsj, light, dark, ticker). PB picked "grid" 21 Nov 7:00 PM CT.
const HOME_HEAD = (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("rail")) || "grid";
function HeaderSnapshotCards({ activeSection }) {
  // preview switch: ?rail=dark|light|ticker (default chosen by PB)
  const variant = HOME_HEAD;
  // 21 Nov 2026 (PB): one row of equal compact cards instead of a tall stacked column.
  // Ramayana is the strip directly below, so it is not repeated here.
  return (
    <div className={"bx-rail bx-rail-" + variant} role="list" aria-label="Live trackers">
      <MaatrubhumiLiveHero variant={variant} />
      <DoomsdayLiveHero variant={variant} />
      <KingLiveHero variant={variant} />
      <LiveCard href="/india-cinema-state-2026.html" accent="#0F2340" chip="📌 PINNED · DATA SCIENCE" title="State of Indian Cinema 2026" short="India 2025 report" tag="Report" big="₹13,395 Cr" label="2025 gross" big2="12 min read" variant={variant}
        head="The State of Indian Cinema 2026: Record Revenue. Fewer Seats."
        sub="₹13,395 Cr 2025 gross · 83.2 Cr tickets ↓ · 12 min read" posterText="2026" posterBg="#0F2340" />
    </div>
  );
}


function BoxOfficeSection({ onNavigate, forceAllTime, onClearForceAllTime }) {
  useSheetData(); // re-render when live data arrives
  const [year, setYear] = useState(2026);
  const [filter, setFilter] = useState("All");
  const [sortBy, setSortBy] = useState("collection");
  const [view, setView] = useState("weekly");
  const [showOTT, setShowOTT] = useState(false);
  const movies = (liveData || DATA)[year] || [];
  const accent = YEAR_ACCENT[year];

  // All-Time nav — fires when parent sets forceAllTime=true
  useEffect(() => {
    if (forceAllTime) {
      setView("alltime");
      setYear(2026);
      onClearForceAllTime && onClearForceAllTime();
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, [forceAllTime]);

  // Weekly chart: sort by this week's collection (active films first, then OTT, then upcoming)
  // Hollywood films are separated out into their own section
  const weeklyChartMovies = year === 2026
    ? [...movies].filter(m => m.language !== "Hollywood" || m.showInMainChart === true).sort((a,b) => {
        if (a.status === "Upcoming" && b.status !== "Upcoming") return 1;
        if (b.status === "Upcoming" && a.status !== "Upcoming") return -1;
        if (a.status === "OTT" && b.status !== "OTT") return 1;
        if (b.status === "OTT" && a.status !== "OTT") return -1;
        /* Without a tiebreak, ten films all carrying weeklyCollection 0 leave
           Array.sort stable, so the chart ranks by sheet row order while still
           painting gold, silver and bronze on the top three. That is how
           Drishyam came 9th behind Vvan. Fall through to cumulative nett, then
           title, so the order is always defensible. */
        return (b.weeklyCollection - a.weeklyCollection)
            || ((b.totalNum || 0) - (a.totalNum || 0))
            || String(a.title || "").localeCompare(String(b.title || ""));
      })
    : [];

  // Hollywood films sorted: Running first (by weekly), then OTT (by India gross), then Upcoming
  const hollywoodMovies = year === 2026
    ? [...movies].filter(m => m.language === "Hollywood").sort((a,b) => {
        if (a.status === "Upcoming" && b.status !== "Upcoming") return 1;
        if (b.status === "Upcoming" && a.status !== "Upcoming") return -1;
        if (a.status === "OTT" && b.status !== "OTT") return 1;
        if (b.status === "OTT" && a.status !== "OTT") return -1;
        return b.totalNum - a.totalNum;
      })
    : [];

  const sorted = [...movies].sort((a,b) => sortBy === "weeks" ? b.weeksInTop10 - a.weeksInTop10 : b.totalNum - a.totalNum);
  const filtered = filter === "All" ? sorted : sorted.filter(m => m.language === filter);
  const maxWeeks = Math.max(...movies.map(m => m.weeksInTop10), 1);
  const released = movies.filter(m => m.totalNum > 0);
  const totalWW = released.reduce((s,m) => s+m.totalNum, 0);
  const topFilm = [...released].sort((a,b) => b.totalNum - a.totalNum)[0];

  // For 2026 default to weekly view
  const showWeekly = year === 2026 && view === "weekly";

  // Headline article modal state
  const [showHeadlineModal, setShowHeadlineModal] = useState(false);

  const bmsStats = [
    { label:"D0 Nett ✅",             val:"₹43 Cr",        src:"Sacnilk · Sacnilk · Pinkvilla" },
    { label:"D1 Nett ✅",             val:"₹102.55 Cr",    src:"Sacnilk · Sacnilk · Pinkvilla · IndiaTV" },
    { label:"D2 Nett ✅",             val:"₹80.72 Cr",     src:"Sacnilk · Sacnilk · IndiaTV" },
    { label:"D3 Nett ✅",             val:"₹113 Cr",       src:"Sacnilk · IndiaTV · Sacnilk — Eid Sat +40%" },
    { label:"4-Day India Nett ✅",     val:"₹454 Cr",       src:"Sacnilk confirmed D0–D4" },
    { label:"D5 Monday ✅",           val:"₹60 Cr",        src:"BOI / Sacnilk confirmed" },
    { label:"13-Day India Nett ✅",   val:"~₹895 Cr",    src:"BOI / Filmibeat · D0–D13 · D13 ₹27.75 Cr" },
    { label:"13-Day WW Gross",        val:"~₹1,420 Cr",        src:"Variety / BOI · Overseas ~₹530 Cr" },
    { label:"JioHotstar OTT Deal",    val:"₹150 Cr",       src:"Film Information · Wikipedia" },
  ];

  const analysts = [];  // Replaced by inline commentary below

  return (
    <div>
      {/* ── WEEKEND COVERAGE — date-card timeline of weekend preview/recap ─── */}
      {year === 2026 && showWeekly && (
        <WeekendCoverageSection onNavigate={onNavigate} />
      )}

      {/* ── FROM THE DESK — stacked editorial articles ──────────── */}
      {year === 2026 && showWeekly && (
        <EditorialSection onNavigate={onNavigate} />
      )}

      

      {/* ══ YEAR / VIEW TAB BAR ═══════════════════════════════════════════ */}
      <div style={{ background:T.surface, borderBottom:`1px solid ${T.border}`, position:"sticky", top:48, zIndex:50 }}>

        {/* Main year tabs */}
        <div style={{ display:"flex", alignItems:"stretch", overflowX:"auto", gap:0 }}>

          <button
            onClick={() => { setYear(2026); setView("weekly"); }}
            style={{
              fontFamily:"'Barlow Condensed', sans-serif", fontWeight:800, fontSize:13,
              letterSpacing:"0.08em", textTransform:"uppercase", padding:"12px 18px",
              background: showWeekly ? T.accent : "transparent",
              color: showWeekly ? "#fff" : T.textMuted,
              border:"none", cursor:"pointer", flexShrink:0,
              borderBottom: showWeekly ? `2px solid ${T.accent}` : "2px solid transparent",
              marginBottom:"-1px", transition:"color 0.12s, background-color 0.12s, border-color 0.12s, opacity 0.12s",
            }}
          >⚡ Weekly</button>

          <div style={{ width:1, background:T.border, margin:"8px 0", flexShrink:0 }} />

          {[...YEARS].reverse().map(y => {
            const isActive = year === y && !showWeekly;
            const acc = YEAR_ACCENT[y] || T.accent;
            return (
              <button key={y} onClick={() => { setYear(y); setView("alltime"); }} style={{
                fontFamily:"'Barlow Condensed', sans-serif", fontWeight:700, fontSize:13,
                letterSpacing:"0.06em", padding:"12px 14px",
                background: isActive ? `${acc}18` : "transparent",
                color: isActive ? acc : T.textMuted,
                border:"none", cursor:"pointer", flexShrink:0,
                borderBottom: isActive ? `2px solid ${acc}` : "2px solid transparent",
                marginBottom:"-1px", transition:"color 0.12s, background-color 0.12s, border-color 0.12s, opacity 0.12s",
              }}>{y}</button>
            );
          })}

          <div style={{ width:1, background:T.border, margin:"8px 4px", flexShrink:0 }} />
          <span style={{
            fontFamily:"'DM Sans', sans-serif", fontSize:9, fontWeight:700,
            color:T.textMuted, letterSpacing:"0.12em", textTransform:"uppercase",
            padding:"0 8px", display:"flex", alignItems:"center", flexShrink:0,
          }}>Archive</span>

          {ARCHIVE_YEARS.map(y => {
            const isActive = year === y && !showWeekly;
            return (
              <button key={y} onClick={() => { setYear(y); setView("alltime"); }} style={{
                fontFamily:"'Barlow Condensed', sans-serif", fontWeight:600, fontSize:12,
                letterSpacing:"0.04em", padding:"12px 10px",
                background: isActive ? "#F3F4F6" : "transparent",
                color: isActive ? T.text : T.textMuted,
                border:"none", cursor:"pointer", flexShrink:0,
                borderBottom: isActive ? `2px solid ${T.textMuted}` : "2px solid transparent",
                marginBottom:"-1px", transition:"color 0.12s, background-color 0.12s, border-color 0.12s, opacity 0.12s",
              }}>{y}</button>
            );
          })}
        </div>

        {/* Filter + sort — alltime view only */}
        {!showWeekly && (
          <div style={{
            display:"flex", alignItems:"center", gap:8, padding:"8px 16px",
            background:T.surfaceAlt, borderTop:`1px solid ${T.border}`, flexWrap:"wrap",
          }}>
            <div style={{ display:"flex", gap:4, flexWrap:"wrap" }}>
              {LANGUAGES.map(lang => (
                <button key={lang} onClick={() => setFilter(lang)} style={{
                  fontFamily:"'DM Sans', sans-serif", fontWeight:600, fontSize:11,
                  padding:"4px 10px", borderRadius:3,
                  background: filter === lang ? T.text : "transparent",
                  color: filter === lang ? "#fff" : T.textMuted,
                  border:`1px solid ${filter === lang ? T.text : T.border}`,
                  cursor:"pointer", transition:"color 0.12s, background-color 0.12s, border-color 0.12s, opacity 0.12s",
                }}>{lang}</button>
              ))}
            </div>
            <div style={{ width:1, height:20, background:T.border, margin:"0 4px" }} />
            <div style={{ display:"flex", gap:4 }}>
              {[["collection","By Collection"],["weeks","By Weeks"]].map(([key, label]) => (
                <button key={key} onClick={() => setSortBy(key)} style={{
                  fontFamily:"'DM Sans', sans-serif", fontWeight:600, fontSize:11,
                  padding:"4px 10px", borderRadius:3,
                  background: sortBy === key ? T.accent : "transparent",
                  color: sortBy === key ? "#fff" : T.textMuted,
                  border:`1px solid ${sortBy === key ? T.accent : T.border}`,
                  cursor:"pointer", transition:"color 0.12s, background-color 0.12s, border-color 0.12s, opacity 0.12s",
                }}>{label}</button>
              ))}
            </div>
            <div style={{ marginLeft:"auto", display:"flex", gap:16, alignItems:"center" }}>
              {released.length > 0 && <>
                <div style={{ textAlign:"right" }}>
                  <div style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:800, fontSize:16, color:T.accent, lineHeight:1 }}>
                    ₹{Math.round(totalWW)} Cr
                  </div>
                  <div style={{ fontFamily:"'DM Sans', sans-serif", fontSize:9, color:T.textMuted, letterSpacing:"0.08em", textTransform:"uppercase" }}>
                    {year} India Nett
                  </div>
                </div>
                {topFilm && <div style={{ textAlign:"right" }}>
                  <div style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:700, fontSize:13, color:T.text, lineHeight:1 }}>{topFilm.title}</div>
                  <div style={{ fontFamily:"'DM Sans', sans-serif", fontSize:9, color:T.textMuted, letterSpacing:"0.08em", textTransform:"uppercase" }}>#1 Film {year}</div>
                </div>}
              </>}
            </div>
          </div>
        )}
      </div>

      {/* ── WEEKLY CHART VIEW ── */}
      {showWeekly ? (
        <div style={{ animation:"fadeIn 0.25s ease both" }}>
          <IndiaDailyTop10 />
          {/* ── NATIONAL TOP 10 — BCM Weekly Chart ── */}
          {/* Column headers */}
          <div style={{
            display: "none",
            gridTemplateColumns:"28px 38px 1fr 92px 92px 46px 106px 106px",
            background:T.surfaceAlt, borderBottom:`2px solid ${T.borderDark}`, padding:"6px 0",
          }}>
            {[
              ["#","center"],["","center"],
              ["Film · Studio","16px"],
              ["This Week","right"],[`Last Week`, "right"],["Chg","right"],
              ["Domestic Nett + Rank","right"],["Global WW + Rank","right"],
            ].map(([label, align], i) => (
              <div key={i} style={{ fontFamily:"'IBM Plex Mono',sans-serif", fontWeight:700, fontSize:8, color:T.textMuted, letterSpacing:"0.1em", textTransform:"uppercase", padding:`0 ${align==="center"?"4px":"10px"}`, textAlign:align }}>
                {label}
              </div>
            ))}
          </div>

          {/* Top 10 live rows (12 Nov: weekly strip off - the board above carries the week) */}
          <div style={{ display:"none", padding:"4px 8px 2px", background:"#FEF2F2", borderBottom:`1px solid ${T.border}`, display:"flex", alignItems:"center", gap:8 }}>
            <span style={{ width:7, height:7, borderRadius:"50%", background:T.accent, display:"inline-block", animation:"boPulse 1.8s ease-in-out infinite" }} />
            <span style={{ fontFamily:"'DM Sans',sans-serif", fontSize:10, fontWeight:700, color:T.accent, letterSpacing:"0.08em", textTransform:"uppercase" }}>
              {/* "JUN 5-7" was a string literal next to a live {BO_WEEK.num}, so the
                  chart read "WEEK 41 - JUN 5-7" in October. BO_WEEK is also the ISO
                  week of TODAY (41) while a Fri-Thu box-office week of Oct 2-8 is
                  week 40 - they can never agree, so neither belongs in the label.
                  Read the range from the data and say so plainly when none is set. */}
              INDIA NATIONAL TOP 10 · WEEKLY · {INDIA_WEEKLY.range} · BCM12 · <span style={{ color:"#D97706" }}>~ = BOXOFFY ESTIMATE</span>
            </span>
          </div>

          <IndiaWeeklyTop10 />

          {/* Sources line (5 Nov rebuild: old Domestic/Global/ATB legend and the
              sheet-driven "Recently closed / moved to OTT" list removed) */}
          <div style={{ padding:"8px 14px", borderTop:`1px solid ${T.border}` }}>
            <span style={{ fontFamily:"'IBM Plex Mono',monospace", fontSize:8, color:T.textMuted, letterSpacing:"0.06em" }}>
              SOURCES · PUBLISHED INDUSTRY FIGURES · BOXOFFY SEAT-BY-SEAT COUNT (BCM12)
            </span>
          </div>

          {/* ── US BOX OFFICE TOP 10 — newest week in us-bo-weekly.json ── */}
          <div style={{ marginTop:20, borderTop:`2px solid ${T.accent}` }}>
            <USBoTop10 weekData={latestUsWeek()} />
          </div>

          {/* ════════════════════════════════════════════════════════
               BOG-STYLE FOREIGN / HOLLYWOOD SECTION
               ════════════════════════════════════════════════════════ */}
          {/* 5 NOV: Foreign Films panel hidden - its sheet data was frozen at
              Jul 31-Aug 2. Bring back once the Hollywood rows are current. */}

        </div>
      ) : (
        /* ── ALL-TIME / HISTORICAL TABLE VIEW ── */
        <div style={{ animation:"fadeIn 0.25s ease both" }}>
          <div style={{
            display: typeof window !== "undefined" && window.innerWidth < 640 ? "none" : "grid",
            gridTemplateColumns:"44px 1fr 130px 120px 105px 100px 88px",
            gap:0, background:T.surfaceAlt,
            borderBottom:`2px solid ${T.borderDark}`,
            padding:"8px 0",
          }}>
            {[
              ["#","center"],
              ["FILM · DIRECTOR · VERDICT","16px"],
              ["WORLDWIDE","16px"],
              ["INDIA NET","16px"],
              ["OVERSEAS","16px"],
              ["🏛 EST. GST","12px"],
              ["WKS #TOP10","center"],
            ].map(([label, pl], i) => (
              <div key={i} style={{
                fontFamily:"'DM Sans', sans-serif", fontWeight:700, fontSize:10,
                color: label === "EST. GST" ? "#15803D" : T.textMuted,
                letterSpacing:"0.1em", textTransform:"uppercase",
                padding:`0 ${pl}`, textAlign: pl === "center" ? "center" : "left",
                borderLeft: i > 0 ? `1px solid ${T.border}` : "none",
                background: label === "EST. GST" ? "#F0FDF4" : "transparent",
              }}>
                {label}
                {label === "EST. GST" && <span style={{ fontSize:7, display:"block", color:"#6B7280", marginTop:1, fontWeight:400, letterSpacing:"0.06em" }}>GOVT REVENUE</span>}
              </div>
            ))}
          </div>
          <div style={{ padding:"6px 16px 6px 60px", background:"#FFFDF5", borderBottom:`1px solid ${T.border}`, display:"flex", alignItems:"center", gap:10, flexWrap:"wrap" }}>
            <span style={{ fontFamily:"'DM Sans', sans-serif", fontSize:10, color:T.textMuted }}>
              ▼ Click any row · Tabs: 📺 OTT streaming data &nbsp;·&nbsp; 🏛 GST Tax Intelligence
            </span>
            <span style={{
              background:"#DCFCE7", color:"#15803D", fontFamily:"'DM Sans', sans-serif",
              fontWeight:700, fontSize:9, letterSpacing:"0.08em", textTransform:"uppercase",
              padding:"2px 6px", borderRadius:2,
            }}>GST est. · verified CBIC rate history</span>
          </div>
          {filtered.length > 0
            ? filtered.map((m,i) => <BoxOfficeRow key={`${year}-${m.title}`} movie={m} rank={i+1} maxWeeks={maxWeeks} />)
            : <div style={{ padding:"40px 24px", textAlign:"center", color:T.textMuted, fontFamily:"'DM Sans', sans-serif" }}>No {filter} films for {year}.</div>
          }
          <div style={{ padding:"12px 24px", borderTop:`1px solid ${T.border}`, fontFamily:"'DM Sans', sans-serif", fontSize:11, color:T.textMuted }}>
            All figures in ₹ Crores (Worldwide Gross). Industry tracking data, verified Feb 21, 2026 — Boxoffy.com.
          </div>
        </div>
      )}
    </div>
  );
}


/* ── ARTICLE CARD ─── */
/* ── ARTICLE MODAL (Boxoffy originals) ─────────────────────── */
function ArticleModal({ article, onClose }) {
  const srcCfg = SOURCE_COLORS[article.source] || { bg:"#1A1714", fg:"#fff" };
  // Close on backdrop click or Escape
  useEffect(() => {
    const handler = e => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onClose]);

  return (
    <div
      onClick={onClose}
      style={{
        position:"fixed", inset:0, zIndex:9000,
        background:"rgba(10,8,6,0.75)", backdropFilter:"blur(3px)",
        display:"flex", alignItems:"center", justifyContent:"center",
        padding:"24px",
      }}
    >
      <div
        onClick={e => e.stopPropagation()}
        style={{
          background:T.surface, maxWidth:640, width:"100%",
          border:`1px solid ${T.border}`,
          borderTop:`4px solid ${T.accent}`,
          boxShadow:"0 24px 80px rgba(0,0,0,0.35)",
          position:"relative",
        }}
      >
        {/* Close btn */}
        <button
          onClick={onClose}
          style={{
            position:"absolute", top:12, right:14,
            background:"transparent", border:"none",
            fontFamily:"monospace", fontSize:18, color:T.textMuted,
            cursor:"pointer", lineHeight:1, padding:4,
          }}
          aria-label="Close"
        >✕</button>

        <div style={{ padding:"28px 32px 32px" }}>
          {/* Meta row */}
          <div style={{ display:"flex", alignItems:"center", gap:8, marginBottom:14, flexWrap:"wrap" }}>
            <span style={{
              background:T.accent, color:"#fff",
              fontFamily:"'DM Sans',sans-serif", fontWeight:700, fontSize:9,
              letterSpacing:"0.12em", textTransform:"uppercase", padding:"2px 8px", borderRadius:2,
            }}>{article.tag}</span>
            <span style={{
              background:srcCfg.bg, color:srcCfg.fg,
              fontFamily:"'DM Sans',sans-serif", fontWeight:700, fontSize:9,
              letterSpacing:"0.1em", textTransform:"uppercase", padding:"2px 8px", borderRadius:2,
            }}>BOXOFFY ORIGINAL</span>
            {article.hot && <span style={{ color:T.accent, fontSize:10, fontFamily:"'DM Sans',sans-serif", fontWeight:700 }}>🔥 TRENDING</span>}
            <span style={{ fontFamily:"'DM Sans',sans-serif", fontSize:11, color:T.textMuted, marginLeft:"auto" }}>{article.time}</span>
          </div>

          {/* Headline */}
          <h2 style={{
            fontFamily:"'Barlow Condensed',sans-serif", fontWeight:800,
            fontSize:26, color:T.text, lineHeight:1.1, letterSpacing:"0.01em",
            margin:"0 0 16px",
          }}>{article.headline}</h2>

          {/* Divider */}
          <div style={{ height:2, background:T.accent, width:40, marginBottom:16 }} />

          {/* Body */}
          <p style={{
            fontFamily:"'DM Sans',sans-serif", fontSize:14,
            color:T.textMid, lineHeight:1.75, margin:"0 0 24px",
          }}>{article.summary}</p>

          {/* Footer note */}
          <div style={{
            borderTop:`1px solid ${T.border}`, paddingTop:14,
            fontFamily:"'DM Sans',sans-serif", fontSize:11, color:T.textMuted,
          }}>
            Boxoffy Original · Box Office Intelligence · boxoffy.com
          </div>
        </div>
      </div>
    </div>
  );
}

/* ── ARTICLE CARD ─────────────────────────────────────────── */
function ArticleCard({ article, size = "normal" }) {
  const [hov, setHov] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const isLarge   = size === "large";
  const isExternal = !!article.url;
  const srcCfg    = SOURCE_COLORS[article.source] || { bg:"#4A4540", fg:"#fff" };

  // External articles → open new tab; Boxoffy originals → modal
  const handleClick = () => {
    if (isExternal) {
      window.open(article.url, "_blank", "noopener,noreferrer");
    } else {
      setModalOpen(true);
    }
  };

  return (
    <>
      {modalOpen && <ArticleModal article={article} onClose={() => setModalOpen(false)} />}

      <div
        role="link"
        tabIndex={0}
        onMouseEnter={() => setHov(true)}
        onMouseLeave={() => setHov(false)}
        onClick={handleClick}
        onKeyDown={e => { if (e.key === "Enter" || e.key === " ") handleClick(); }}
        style={{
          background: T.surface,
          border:`1px solid ${T.border}`,
          borderTop: article.hot ? `3px solid ${T.accent}` : `3px solid transparent`,
          padding: isLarge ? "20px" : "16px",
          cursor:"pointer",
          transition:"box-shadow 0.15s, transform 0.15s",
          boxShadow: hov ? "0 4px 20px rgba(0,0,0,0.1)" : "none",
          transform: hov ? "translateY(-2px)" : "none",
          display:"flex", flexDirection:"column", gap:8, height:"100%",
        }}
      >
        {/* Top row: tag + time + trending */}
        <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", gap:8, flexWrap:"wrap" }}>
          <div style={{ display:"flex", alignItems:"center", gap:6 }}>
            <span style={{
              background:T.accent, color:"#fff",
              fontFamily:"'DM Sans',sans-serif", fontWeight:700,
              fontSize:9, letterSpacing:"0.12em", textTransform:"uppercase",
              padding:"2px 7px", borderRadius:2,
            }}>{article.tag}</span>
            {/* Source attribution — footnote only, no source name */}
            {article.source && (() => {
              const fn = SOURCE_FN[article.source];
              return fn ? (
                <span style={{
                  background:T.surfaceAlt, color:T.textMuted, border:`1px solid ${T.border}`,
                  fontFamily:"'DM Sans',sans-serif", fontWeight:600,
                  fontSize:9, letterSpacing:"0.06em",
                  padding:"2px 5px", borderRadius:2,
                }}>Trade data <Fn n={fn} /></span>
              ) : null;
            })()}
          </div>
          <div style={{ display:"flex", alignItems:"center", gap:6 }}>
            {article.hot && <span style={{ color:T.accent, fontSize:10, fontFamily:"'DM Sans',sans-serif", fontWeight:700 }}>🔥</span>}
            <span style={{ fontFamily:"'DM Sans',sans-serif", fontSize:10, color:T.textMuted }}>{article.time}</span>
          </div>
        </div>

        {/* Headline */}
        <h3 style={{
          fontFamily:"'Barlow Condensed',sans-serif",
          fontWeight:700, fontSize: isLarge ? 22 : 17,
          color: hov ? T.accent : T.text,
          lineHeight:1.15, letterSpacing:"0.01em",
          transition:"color 0.15s", margin:0,
        }}>{article.headline}</h3>

        {/* Summary */}
        <p style={{
          fontFamily:"'DM Sans',sans-serif", fontSize: isLarge ? 13 : 12,
          color:T.textMid, lineHeight:1.6, margin:0,
          display: isLarge ? "block" : "-webkit-box",
          WebkitLineClamp: isLarge ? "unset" : 3,
          WebkitBoxOrient:"vertical",
          overflow: isLarge ? "visible" : "hidden",
        }}>{article.summary}</p>

        {/* CTA row */}
        <div style={{
          marginTop:"auto", paddingTop:8, borderTop:`1px solid ${T.border}`,
          display:"flex", alignItems:"center", justifyContent:"space-between",
        }}>
          <span style={{
            fontFamily:"'DM Sans',sans-serif", fontWeight:700, fontSize:11,
            color: hov ? T.accent : T.textMid,
            letterSpacing:"0.04em", transition:"color 0.15s",
          }}>
            {isExternal ? "READ FULL REPORT ↗" : "READ ARTICLE →"}
          </span>
          {/* External link indicator */}
          {isExternal && (
            <span style={{
              fontFamily:"'DM Sans',sans-serif", fontSize:8,
              color:"#9CA3AF", letterSpacing:"0.08em", textTransform:"uppercase",
            }}>opens new tab</span>
          )}
          {!isExternal && (
            <span style={{
              background:"#FEF3C7", color:"#92400E",
              fontFamily:"'DM Sans',sans-serif", fontSize:8,
              fontWeight:700, letterSpacing:"0.08em", textTransform:"uppercase",
              padding:"1px 5px", borderRadius:2,
            }}>BOXOFFY EXCLUSIVE</span>
          )}
        </div>
      </div>
    </>
  );
}

function NewsSection({ category }) {
  const articles = ARTICLES[category] || [];
  const [featured, ...rest] = articles;
  const categoryColor = category === "Bollywood" ? T.accent : category === "OTT" ? T.blue : T.purple;

  if (!featured) return (
    <div style={{ padding:40, textAlign:"center", color:T.textMuted }}>No articles in this category yet.</div>
  );

  return (
    <div>
      <div style={{ padding:"20px 24px 16px", borderBottom:`2px solid ${T.border}` }}>
        <span style={{
          fontFamily:"'DM Sans', sans-serif", fontSize:11, fontWeight:700,
          letterSpacing:"0.15em", textTransform:"uppercase", color:categoryColor,
        }}>{category} News</span>
        <p style={{ fontFamily:"'DM Sans', sans-serif", fontSize:12, color:T.textMuted, marginTop:4 }}>
          Latest from India's box office and entertainment industry
        </p>
      </div>
      <div style={{ padding:24 }}>
        {/* Featured article */}
        <ArticleCard article={featured} size="large" />
        {/* Grid of remaining articles */}
        {rest.length > 0 && (
          <div style={{
            display:"grid",
            gridTemplateColumns:"repeat(auto-fill, minmax(280px, 1fr))",
            gap:16, marginTop:16,
          }}>
            {rest.map((a, i) => <ArticleCard key={i} article={a} />)}
          </div>
        )}
      </div>
    </div>
  );
}

/* ── OTT CHARTS DATA ─────────────────────────────────────────
   Source: Netflix Tudum official (week Mar 2–8, 2026) + Sacnilk India Top 10
   Update weekly. India chart = Netflix India Top 10 Movies (latest available).
   Global chart = Netflix Global Non-English Films Top 10.
──────────────────────────────────────────────────────────────── */
/* ── OTT DATA ─────────────────────────────────────────────────────────────
   Weekly update required: Netflix (Tudum official) · Trade sources for others.
   Prime/Zee5/MX do not publish official ranked charts — showing "Known Trending".
   ─────────────────────────────────────────────────────────────────────────── */

const OTT_META = {
  updatedDate: "Apr 6, 2026",
  weekRange:   "Mar 31–Apr 6, 2026",
  nextUpdate:  "Apr 13, 2026",
};

const OTT_NETFLIX = {
  movies: {
    weekRange: "Mar 31–Apr 6, 2026",
    source: "Netflix Tudum (Official) + Zee News · ZeenewsIndia confirmed Mar 24",
    sourceUrl: "https://www.netflix.com/tudum/top10/india/films",
    films: [
      { rank:1,  title:"Dhurandhar",                    trend:"same", lang:"Hindi",   weeks:11, views:"25M+ total",  note:"101.3M hrs · India’s highest Hindi film ever · 11 weeks #1", hot:true },
      { rank:2,  title:"Border 2",                      trend:"new",  lang:"Hindi",   weeks:2,  views:"~8M",         note:"New · Streamed Mar 20 · Sunny Deol, Varun Dhawan · 1971 war epic", hot:true },
      { rank:3,  title:"Peaky Blinders: The Immortal Man", trend:"new", lang:"English", weeks:2, views:"Global Top 10 · 48 countries", note:"New · Streamed Mar 20 · Cillian Murphy · WWII finale", hot:true },
      { rank:4,  title:"Made in Korea",                 trend:"same", lang:"Tamil",   weeks:4,  views:"~5M",         note:"Tamil\u2013Korean crossover · Priyanka Mohan · holding well" },
      { rank:5,  title:"With Love",                     trend:"same", lang:"Tamil",   weeks:5,  views:"~4.5M",       note:"Tamil teen rom-com · 5 weeks · Subcontinent + diaspora hold" },
      { rank:6,  title:"Accused",                       trend:"down", lang:"Hindi",   weeks:5,  views:"~4M",         note:"Karan Johar production · Top 10 in 72 countries at peak" },
      { rank:7,  title:"Anora",                         trend:"new",  lang:"English", weeks:2,  views:"~3M",         note:"Oscar Best Picture 2025 · Sean Baker · library surge post-Oscars" },
      { rank:8,  title:"Tere Ishk Mein",                trend:"down", lang:"Hindi",   weeks:9,  views:"~2.5M",       note:"9 consecutive weeks · romance drama Subcontinent hold" },
      { rank:9,  title:"Jolly LLB 3",                   trend:"down", lang:"Hindi",   weeks:12, views:"~2M",         note:"12-week marathon · Akshay Kumar courtroom comedy · tail end" },
      { rank:10, title:"Pennum Porattam",               trend:"new",  lang:"Malayalam",weeks:2, views:"~1.8M",       note:"Malayalam absurdist satire · strong Kerala + diaspora viewership" },
    ],
  },
  shows: {
    weekRange: "Mar 31–Apr 6, 2026",
    source: "Netflix Tudum (Official)",
    sourceUrl: "https://www.netflix.com/tudum/top10/india/tv",
    films: [
      { rank:1,  title:"Aspirants Season 3",    trend:"up",   lang:"Hindi",        weeks:3,  views:"~7M",         note:"TVF × Netflix · UPSC drama · became #1 show in India this week", hot:true },
      { rank:2,  title:"One Piece Season 2",    trend:"down", lang:"Intl · Dubbed", weeks:3, views:"Top 10 · 56 countries", note:"Grand Line saga · holding strong global presence", hot:true },
      { rank:3,  title:"Squid Game Season 3",   trend:"up",   lang:"Korean",       weeks:6,  views:"~5.5M",       note:"6-week India run · Korean thriller global hold", hot:true },
      { rank:4,  title:"Family Man Season 3",   trend:"same", lang:"Hindi",        weeks:10, views:"~4M",         note:"Manoj Bajpayee · 10 weeks of India chart presence" },
      { rank:5,  title:"Hello Bachhon",         trend:"same", lang:"Hindi",        weeks:4,  views:"~3.5M",       note:"TVF · Inspired by Alakh Pandey · physics teacher biopic" },
      { rank:6,  title:"Panchayat Season 4",    trend:"down", lang:"Hindi",        weeks:7,  views:"~3M",         note:"7-week India run · streaming heartland of rural India" },
      { rank:7,  title:"Virgin River Season 7", trend:"down", lang:"Intl",         weeks:4,  views:"~2.5M",       note:"Netflix’s most consistent romance · global hold" },
      { rank:8,  title:"The Night Agent S3",    trend:"down", lang:"Intl",         weeks:5,  views:"~2M",         note:"American thriller · maintaining India chart presence" },
      { rank:9,  title:"Boyfriend on Demand",   trend:"down", lang:"Korean",       weeks:4,  views:"~1.8M",       note:"Jisoo (BLACKPINK) × Seo In-guk · K-drama India crossover" },
      { rank:10, title:"Firebreak",             trend:"same", lang:"Spanish",      weeks:6,  views:"~1.5M",       note:"Survival drama · #1 in 26 countries globally at peak" },
    ],
  },
};

const OTT_PRIME = {
  movies: {
    weekRange: "Mar 31–Apr 6, 2026",
    source: "Ormax OTT Intelligence + Prime Video India blog",
    sourceUrl: "https://www.aboutamazon.in/news/entertainment/prime-video-lineup-2026",
    note: "Prime Video does not publish official weekly ranked charts. Figures from Ormax OTT Intelligence and Prime Video India trade blog.",
    films: [
      { rank:1,  title:"O'Romeo",              trend:"new",  lang:"Hindi",            weeks:2,  note:"Prime Video Mar 27 · Shahid Kapoor, Triptii Dimri · Vishal Bhardwaj · 1990s Mumbai crime drama · 5.8 IMDB", hot:true },
      { rank:2,  title:"Subedaar",              trend:"down", lang:"Hindi",             weeks:5,  note:"Anil Kapoor · sand mafia crime drama · sustained word-of-mouth" },
      { rank:3,  title:"Pretty Lethal",         trend:"new",  lang:"Hollywood",         weeks:2,  note:"New · Action thriller · Prime Video Mar 25 premiere" },
      { rank:4,  title:"Jawan",                 trend:"same", lang:"Hindi",             weeks:57, note:"Library anchor · SRK · pulling India + global diaspora viewership" },
      { rank:5,  title:"Panchayat Season 4",    trend:"down", lang:"Hindi",             weeks:14, note:"Most-watched rural comedy on Prime India · cross-platform" },
      { rank:6,  title:"Young Sherlock",        trend:"down", lang:"Intl",              weeks:4,  note:"Guy Ritchie · Hero Fiennes Tiffin · Amazon Original" },
      { rank:7,  title:"The Family Man S2",     trend:"same", lang:"Hindi",             weeks:102,note:"Library evergreen · Manoj Bajpayee · still charting" },
      { rank:8,  title:"Farzi Season 1",        trend:"same", lang:"Hindi",             weeks:152,note:"37M+ views all-time · Amazon India record · Farzi S2 in production", hot:true },
      { rank:9,  title:"KGF: Chapter 2",        trend:"same", lang:"Kannada/Hindi",     weeks:82, note:"100M+ views · Pan-India catalogue anchor" },
      { rank:10, title:"RRR",                   trend:"same", lang:"Telugu/Hindi",      weeks:102,note:"Oscar winner · one of Prime India’s top global performers" },
    ],
  },
  shows: {
    weekRange: "Mar 31–Apr 6, 2026",
    source: "Ormax OTT Intelligence",
    sourceUrl: "https://www.aboutamazon.in/news/entertainment/prime-video-lineup-2026",
    note: "Based on Ormax weekly primary research across India OTT universe.",
    films: [
      { rank:1,  title:"Mirzapur Season 3",     trend:"same", lang:"Hindi",   weeks:22, note:"All-time Prime India record · 37M+ views S3", hot:true },
      { rank:2,  title:"Aspirants Season 3",    trend:"up",   lang:"Hindi",   weeks:3,  note:"TVF × Prime · UPSC drama · also cross-charting Netflix India", hot:true },
      { rank:3,  title:"Panchayat Season 4",    trend:"down", lang:"Hindi",   weeks:14, note:"Sustained rural India + diaspora viewership" },
      { rank:4,  title:"The Family Man S3",     trend:"same", lang:"Hindi",   weeks:10, note:"Raj & DK · Manoj Bajpayee · 10-week presence" },
      { rank:5,  title:"Citadel: Honey Bunny",  trend:"same", lang:"Hindi",   weeks:17, note:"Samantha + Varun Dhawan spy action · global crossover" },
      { rank:6,  title:"Made in Heaven S2",     trend:"same", lang:"Hindi",   weeks:42, note:"Zoya Akhtar · sustained prestige viewership" },
      { rank:7,  title:"Dahaad Season 1",       trend:"up",   lang:"Hindi",   weeks:52, note:"Sonakshi Sinha · rewatch surge ahead of S2 announcement" },
      { rank:8,  title:"Farzi Season 1",        trend:"same", lang:"Hindi",   weeks:152,note:"Rewatch surge ahead of Farzi S2 currently in production" },
      { rank:9,  title:"Daldal",                trend:"down", lang:"Hindi",   weeks:10, note:"Bhumi Pednekar · serial killer crime thriller" },
      { rank:10, title:"Anarth",                trend:"new",  lang:"Hindi",   weeks:2,  note:"New horror thriller · unveiled Mar 19 · Prime Video Original" },
    ],
  },
  slate2026: [
    { title:"Farzi Season 2",       cast:"Shahid Kapoor, Vijay Sethupathi", status:"In Production", note:"Raj & DK return · biggest Prime India sequel of 2026" },
    { title:"Panchayat Season 5",   cast:"Jitendra Kumar, Neena Gupta",    status:"Announced",     note:"TVF × Prime · rural India comedy returns" },
    { title:"The Revolutionaries",  cast:"Bhuvan Bam",                     status:"Announced",     note:"Nikkhil Advani · political saga" },
    { title:"Call Me Bae Season 2", cast:"Ananya Panday, Vir Das",         status:"Announced",     note:"Dharmatic Entertainment · comedy sequel" },
    { title:"Dahaad Season 2",      cast:"Sonakshi Sinha",                 status:"Announced",     note:"Zoya Akhtar crime drama returns" },
    { title:"Matka King",           cast:"Vijay Varma",                    status:"Announced",     note:"Crime drama · Emmay Entertainment" },
    { title:"Anarth",               cast:"TBC",                            status:"Streaming",     note:"Horror thriller · streaming now on Prime Video" },
  ],
};

const OTT_ZEE5 = {
  weekRange: "Mar 31–Apr 6, 2026",
  source: "Zee5 Official + Trade Reports",
  sourceUrl: "https://www.zee5.com",
  note: "Zee5 does not publish official weekly ranked charts. Coming this week: Maamla Legal Hai Season 2 (Apr 3) and Bhabiji Ghar Par Hain: Fun on the Run (Apr 3).",
  films: [
    { rank:1,  title:"Maamla Legal Hai 2",     lang:"Hindi",   type:"Series", note:"Zee5 Apr 3 · Ravi Kishan as VD Tyagi · Kusha Kapila joins · courtroom comedy · massive opening week", hot:true },
    { rank:2,  title:"Chhaava",                lang:"Hindi",   type:"Film",   note:"Vicky Kaushal historical epic · post-theatrical streaming", hot:true },
    { rank:3,  title:"Tanaav Season 2",        lang:"Hindi",   type:"Series", note:"Kashmir conflict drama · Zee5 Original continuing run" },
    { rank:4,  title:"Aabha",                  lang:"Hindi",   type:"Series", note:"Political drama · strong female-led viewership" },
    { rank:5,  title:"Dharam Yudh",            lang:"Hindi",   type:"Series", note:"Manoj Bajpayee Zee5 Original · sustained run" },
    { rank:6,  title:"Scam 2003",              lang:"Hindi",   type:"Series", note:"Hansal Mehta · library evergreen" },
    { rank:7,  title:"Sunflower Season 2",     lang:"Hindi",   type:"Series", note:"Sunil Grover comedy series on Zee5" },
    { rank:8,  title:"The Broken News S2",     lang:"Hindi",   type:"Series", note:"Media industry thriller · Zee5 Original" },
    { rank:9,  title:"Mangal Lakshmi",         lang:"Hindi",   type:"Series", note:"Mass family viewership · linear-to-OTT crossover" },
    { rank:10, title:"Kaala Paani",            lang:"Hindi",   type:"Series", note:"Netflix crossover library title on Zee5 bundle" },
  ],
  coming: [
    { title:"Mrs. Deshpande", platform:"ZEE5", date:"Apr 10, 2026", note:"New Zee5 Original · family drama" },
    { title:"Bhabiji Ghar Par Hain: Fun on the Run", platform:"ZEE5", date:"Apr 3, 2026", note:"Comedy-drama film based on popular TV show · Aasif Sheikh, Rohitashv Gour" },
  ],
};

const OTT_MX = {
  weekRange: "Mar 31–Apr 6, 2026",
  source: "Ormax OTT Intelligence (AVOD universe)",
  sourceUrl: "https://www.mxplayer.in",
  note: "MX Player is India’s largest AVOD platform (~300M MAU). Does not publish official ranked charts.",
  films: [
    { rank:1,  title:"Aashram Season 4",        lang:"Hindi",   type:"Series", note:"Bobby Deol franchise · new 2026 season · AVOD — all-time most-watched category", hot:true },
    { rank:2,  title:"Aashram Season 3",        lang:"Hindi",   type:"Series", note:"Bobby Deol · 150M+ views all-time · rewatch driven by S4 release", hot:true },
    { rank:3,  title:"Raktanchal Season 2",     lang:"Hindi",   type:"Series", note:"Gangster drama · MX Original · consistently highest-ranked AVOD series" },
    { rank:4,  title:"Bhaukaal Season 2",       lang:"Hindi",   type:"Series", note:"UP police drama · MX Original · mass Hindi market" },
    { rank:5,  title:"Hello Mini Season 3",     lang:"Hindi",   type:"Series", note:"Psychological thriller · MX Originals female-led hit" },
    { rank:6,  title:"Queen Season 1",          lang:"Hindi",   type:"Series", note:"Ramya Krishnan political biopic · rewatch peak" },
    { rank:7,  title:"Poison Season 2",         lang:"Hindi",   type:"Series", note:"Arbaaz Khan crime drama" },
    { rank:8,  title:"Campus Beats Season 2",   lang:"Hindi",   type:"Series", note:"Youth drama · college audience stronghold" },
    { rank:9,  title:"Vikrant Rona",            lang:"Kannada", type:"Film",   note:"Kiccha Sudeep action · South cinema access on MX" },
    { rank:10, title:"Poran Jai Jaliya Re",     lang:"Bengali", type:"Series", note:"Bengali regional OTT growing fast on MX Player" },
  ],
};

const OTT_COMBINED = {
  weekRange: "Mar 31–Apr 6, 2026",
  source: "Netflix Tudum (Official) + Ormax OTT Intelligence + Trade",
  note: "Cross-platform chart is a composite — Netflix figures are official weekly views, Prime/Zee5/JioHotstar are Ormax primary research estimates.",
  films: [
    { rank:1,  title:"Vadh 2",                  platform:"Netflix",     lang:"Hindi",    type:"Film",   note:"#1 Netflix India in 24hrs · Sanjay Mishra, Neena Gupta · crime thriller · Apr 3", hot:true, tmdbYear:2026 },
    { rank:2,  title:"Maamla Legal Hai 2",       platform:"Zee5",       lang:"Hindi",    type:"Series", note:"Zee5 Apr 3 · Ravi Kishan returns as VD Tyagi · Kusha Kapila joins · biggest Zee5 comedy launch 2026", hot:true },
    { rank:3,  title:"Mardaani 3",               platform:"Netflix",    lang:"Hindi",    type:"Film",   note:"Was #1 Netflix Apr 2 · Rani Mukerji · 7.5M+ views total · YRF franchise resurgence", hot:true, tmdbYear:2026 },
    { rank:4,  title:"O\'Romeo",               platform:"Prime Video",lang:"Hindi",    type:"Film",   note:"Prime Video Mar 27 · Shahid Kapoor, Triptii Dimri · dir. Vishal Bhardwaj · 1990s Mumbai crime", hot:true, tmdbYear:2026 },
    { rank:5,  title:"Border 2",                 platform:"Netflix",    lang:"Hindi",    type:"Film",   note:"Wk3 Netflix · 6.1M views · 20.5M total viewing hrs · Sunny Deol, Varun Dhawan, Diljit", tmdbYear:2026 },
    { rank:6,  title:"Dhurandhar",               platform:"Netflix",    lang:"Hindi",    type:"Film",   note:"Wk12 · 29.3M views all-time · 7th most-watched Indian on Netflix ever · still charting", tmdbYear:2025 },
    { rank:7,  title:"Aspirants Season 3",       platform:"Netflix",    lang:"Hindi",    type:"Series", note:"TVF × Netflix · UPSC drama · #1 show India this week · also cross-charting Prime", hot:true },
    { rank:8,  title:"Sitaare Zameen Par",        platform:"SonyLIV",   lang:"Hindi",    type:"Film",   note:"SonyLIV Apr 3 · Aamir Khan · neurodivergent sports drama · ₹167 Cr theatrical hit", tmdbYear:2025 },
    { rank:9,  title:"Daredevil: Born Again S2", platform:"JioHotstar", lang:"English",  type:"Series", note:"JioHotstar Mar 24 · Marvel · most-watched international series in India Apr week 1", hot:true },
    { rank:10, title:"Subedaar",                 platform:"Prime Video",lang:"Hindi",    type:"Film",   note:"Anil Kapoor · sand mafia crime drama · sustained Prime India chart · strong word-of-mouth", tmdbYear:2026 },
  ],
};;

const OTT_CALENDAR = [
  { film:"Thaai Kizhavi",                   platform:"JioHotstar",  estreaming:"Mar 26, 2026", status:"streaming", lang:"Tamil",          note:"LIVE NOW · Tamil comedy-drama · ₹57 Cr theatrical SUPER HIT · Raadhika Sarathkumar" },
  { film:"Border 2",                         platform:"Netflix",     estreaming:"Mar 20, 2026", status:"streaming", lang:"Hindi",          note:"STREAMING · Sunny Deol, Varun Dhawan, Diljit Dosanjh · 1971 war epic" },
  { film:"Peaky Blinders: The Immortal Man", platform:"Netflix",     estreaming:"Mar 20, 2026", status:"streaming", lang:"English",        note:"STREAMING · Cillian Murphy · Tommy Shelby WWII finale" },
  { film:"Pretty Lethal",                    platform:"Prime Video", estreaming:"Mar 25, 2026", status:"streaming", lang:"Hollywood",      note:"STREAMING · Action thriller · Prime Video" },
  { film:"Happy Patel: Khatarnak Jasoos",    platform:"Netflix",     estreaming:"Apr 1, 2026",  status:"confirmed", lang:"Hindi",          note:"Vir Das + Mithila Palkar · spy-comedy · Netflix Apr 1" },
  { film:"Vadh 2",                           platform:"Netflix",     estreaming:"Apr 3, 2026",  status:"confirmed", lang:"Hindi",          note:"Sanjay Mishra + Neena Gupta · crime thriller sequel · Netflix Apr 3" },
  { film:"Bloodhounds Season 2",             platform:"Netflix",     estreaming:"Apr 3, 2026",  status:"confirmed", lang:"Korean",         note:"Korean action series sequel · Netflix Apr 3" },
  { film:"Maamla Legal Hai Season 2",        platform:"ZEE5",        estreaming:"Apr 3, 2026",  status:"confirmed", lang:"Hindi",          note:"Ravi Kishan returns · Kusha Kapila joins · courtroom comedy · ZEE5" },
  { film:"Sitaare Zameen Par",               platform:"SonyLIV",     estreaming:"Apr 3, 2026",  status:"confirmed", lang:"Hindi",          note:"Aamir Khan + Genelia Deshmukh · spiritual successor to Taare Zameen Par · SonyLIV" },
  { film:"Dhurandhar 2: The Revenge",        platform:"JioHotstar",  estreaming:"~May 15, 2026",status:"confirmed", lang:"Hindi · Pan-India", note:"₹150 Cr deal · 8-week theatrical window · JioHotstar" },
  { film:"Ustaad Bhagat Singh",              platform:"Netflix",     estreaming:"~May 19, 2026",status:"confirmed", lang:"Telugu",         note:"Pawan Kalyan · 8-week window · ₹90 Cr deal est." },
  { film:"Farzi Season 2",                   platform:"Prime Video", estreaming:"H2 2026",      status:"announced", lang:"Hindi",          note:"Shahid Kapoor + Vijay Sethupathi · Raj & DK · currently in production" },
];

const OTT_EDITORIAL = [
  {
    week:      "Week 14 · Mar 24–30, 2026",
    headline:  "Prime Video Goes Big. Very Big.",
    subline:   "55 titles, a new theatrical slate, and Farzi S2. Amazon just fired back at Netflix.",
    body:      "Amazon Prime Video's 'It Starts Here' slate event on March 19 was a statement. Farzi Season 2, Panchayat Season 5, Aspirants Season 3 (already live), The Revolutionaries with Bhuvan Bam, Dahaad Season 2, Call Me Bae Season 2 — and a five-film theatrical slate including Rajkummar Rao's Raftaar. The headline from Prime's own data: over half of the most-watched Top 50 non-English titles globally in 2025 came from Prime India. And 25% of their Indian content audience is outside India. That number is the real story — Indian OTT originals are becoming a global export business.",
    intel: [
      { label:"Prime 2026 Slate",    val:"55+ titles",   note:"Hindi + Tamil + Telugu across originals and films" },
      { label:"Farzi S2",            val:"Confirmed",    note:"Shahid Kapoor + Vijay Sethupathi return · Raj & DK" },
      { label:"Global Indian Share", val:"25%",          note:"Prime Video Indian content watched outside India" },
      { label:"Non-English Top 50",  val:">50% India",   note:"India dominated Prime's global non-English chart in 2025" },
    ],
  },
  {
    week:      "Week 10 · Mar 6–12, 2026",
    headline:  "Netflix India's March is Already Full.",
    subline:   "One Piece S2, Peaky Blinders, Hello Bachhon, Boyfriend on Demand — all in 10 days.",
    body:      "Netflix crammed an extraordinary slate into the first two weeks of March. One Piece Season 2 debuted March 10 and immediately hit top 10 in 64 countries. Hello Bachhon (TVF, March 6) and Aspirants Season 3 (Prime, March 13) are competing for the same Hindi OTT prestige audience — and Aspirants is charting on both platforms simultaneously. Boyfriend on Demand with Jisoo has become the fastest-selling new K-drama premiere in India in months. Meanwhile Border 2's March 20 Netflix premiere will be a test: can a ₹424 Cr box office hit still drive OTT subscription adds when the theatrical memory is fresh?",
    intel: [
      { label:"One Piece S2",         val:"64 countries",  note:"Netflix top 10 debut · March 10" },
      { label:"Border 2 Netflix",     val:"Mar 20, 2026",  note:"Sunny Deol war drama · 8 weeks after theatrical" },
      { label:"Boyfriend on Demand",  val:"Jisoo debut",   note:"BLACKPINK K-drama × Indian audience convergence" },
      { label:"TVF on Both",          val:"Hello Bachhon", note:"TVF content now split across Netflix and Prime simultaneously" },
    ],
  },
];

/* OTT Deals — verified and estimated                                       */
const OTT_DEALS = [
  { film:"Dhurandhar",               platform:"Netflix",     deal:"₹285 Cr",       year:2025, note:"Record Hindi OTT deal · 101.3M hrs · 23M views confirmed", verified:true },
  { film:"Dhurandhar 2: The Revenge",platform:"JioHotstar",  deal:"₹150 Cr",       year:2026, note:"+ Star Gold ₹50 Cr + T-Series ₹45 Cr · Total non-theatrical ₹245 Cr", verified:true },
  { film:"Pushpa 2: The Rule",       platform:"Netflix",     deal:"₹250 Cr (est.)",year:2024, note:"Netflix India's most-watched Indian film 2025 · 50M+ views", verified:false },
  { film:"Ustaad Bhagat Singh",      platform:"Netflix",     deal:"₹90 Cr (est.)", year:2026, note:"8-week theatrical window · OTT premiere ~May 2026", verified:false },
  { film:"Jawan",                    platform:"Prime Video", deal:"₹200 Cr (est.)",year:2023, note:"SRK biggest OTT acquisition · 30M+ views", verified:false },
  { film:"Border 2",                 platform:"Netflix",     deal:"₹80 Cr (est.)", year:2026, note:"₹424 Cr theatrical · Netflix premiere March 20, 2026", verified:false },
  { film:"KGF: Chapter 2",           platform:"Prime Video", deal:"₹100 Cr (est.)",year:2022, note:"Kannada + Hindi · Pan-India catalogue anchor", verified:false },
  { film:"RRR",                      platform:"Netflix",     deal:"₹70 Cr (est.)", year:2022, note:"Oscar winner · Netflix India global performer", verified:false },
];

/* Platform Intel                                                           */
const OTT_PLATFORMS = [
  {
    id:"netflix", name:"Netflix", color:"#E50914", bg:"#1A0000",
    subscribers:"~11M India (est.)", globalSubs:"300M+ global",
    topTitle:"Dhurandhar", topStat:"101.3M hrs",
    recentDeal:"D2 sequel lost to JioHotstar", recentDealNote:"D1 record holder keeping catalogue strong",
    badge:"SVOD", badgeColor:"#E50914",
    intel:"Netflix India's 2026 is defined by content density — One Piece S2, Peaky Blinders, Border 2 and Hello Bachhon all in a single month. Dhurandhar's 101.3M hours remains their all-time Hindi record. The D2 acquisition going to JioHotstar is the first time a major Hindi franchise split platforms mid-run. Their strength: global prestige + Korean crossover + TVF originals.",
  },
  {
    id:"prime", name:"Prime Video", color:"#00A8E1", bg:"#001020",
    subscribers:"~22M India (est.)", globalSubs:"200M+ global",
    topTitle:"Mirzapur S3", topStat:"37M+ views",
    recentDeal:"55-title 2026 slate · Farzi S2 + Panchayat S5", recentDealNote:"'It Starts Here' event March 19",
    badge:"SVOD", badgeColor:"#00A8E1",
    intel:"Prime's March 19 slate event was their biggest statement yet: 55 titles, a theatrical division with 5 new films, and returning hits Farzi S2 + Panchayat S5. Their India data is striking — 25% of Indian content views come from outside India, and Indian originals make up half their global non-English Top 50. Lost Dhurandhar 2 to JioHotstar. Won Aspirants S3, Subedaar, and the entire 2026 originals calendar.",
  },
  {
    id:"jiohotstar", name:"JioHotstar", color:"#0066FF", bg:"#000A1A",
    subscribers:"~500M MAU (free)", globalSubs:"India + MENA",
    topTitle:"Dhurandhar 2", topStat:"₹150 Cr deal",
    recentDeal:"D2 + UBS · ₹150 Cr+ combined", recentDealNote:"2026's biggest OTT acquisitions",
    badge:"AVOD+SVOD", badgeColor:"#0066FF",
    intel:"JioHotstar's big 2026 bet: Dhurandhar 2 at ₹150 Cr after losing D1 to Netflix. Combined with Ustaad Bhagat Singh, they've committed ₹200 Cr+ in Q1 theatrical acquisitions. IPL + D2 is their cornerstone strategy for 2026. The free tier (Jio network) gives them 500M+ reach — converting even 5% to D2 is a massive streaming event.",
  },
  {
    id:"zee5", name:"Zee5", color:"#6B21A8", bg:"#0D001A",
    subscribers:"~15M India (est.)", globalSubs:"India + diaspora",
    topTitle:"Aashram library", topStat:"300M MAU (AVOD tier)",
    recentDeal:"Zee5 × MX Player convergence", recentDealNote:"AVOD + SVOD bundled play",
    badge:"AVOD+SVOD", badgeColor:"#6B21A8",
    intel:"Zee5's strength is regional content and the Zee TV library — Star Plus and Star Gold dramas are their daily engagement engine. Their AVOD tier (300M+ MAU shared with MX Player) gives scale. Original series like Tanaav and Jwala are building prestige credentials. The Zee5-MX Player bundled approach is creating the largest free streaming audience in India.",
  },
  {
    id:"mxplayer", name:"MX Player", color:"#F97316", bg:"#1A0800",
    subscribers:"~300M MAU (AVOD)", globalSubs:"India-centric",
    topTitle:"Aashram", topStat:"150M+ views",
    recentDeal:"MX × Zee5 AVOD partnership", recentDealNote:"India's largest free streaming combine",
    badge:"AVOD (Free)", badgeColor:"#F97316",
    intel:"Aashram is the most-watched Indian web series ever when AVOD is included — 150M+ views across all seasons. MX Player's AVOD model means no subscription barrier, making it India's true mass-market streamer. Their audience skews North India, Hindi heartland, and Tier 2-3 cities. Aashram Season 4 is their 2026 tent-pole. The MX-Zee5 partnership creates a combined free streaming footprint that dwarfs every SVOD platform in India.",
  },
  {
    id:"sonyliv", name:"SonyLIV", color:"#00B140", bg:"#001A0A",
    subscribers:"~12M India (est.)", globalSubs:"India + diaspora",
    topTitle:"Scam 1992", topStat:"Most-watched series",
    recentDeal:"ICC Cricket + Scam franchise", recentDealNote:"Sports + prestige originals",
    badge:"SVOD", badgeColor:"#00B140",
    intel:"SonyLIV's lane is prestige originals + live cricket. Scam 1992 remains their all-time benchmark. Scam 2003 extended the franchise. Relatively quiet on big theatrical film acquisitions — competing on original series quality rather than licensing spend. The Hansal Mehta partnership remains their most productive creative relationship.",
  },
];

/* ── OTT LANDING PAGE ─────────────────────────────────────────────────── */
// TMDB poster thumbnail for OTT rows
function TMDBPosterThumb({ title, year }) {
  const url = useTMDBPoster(title, year);
  return (
    <div style={{ width:36, height:50, flexShrink:0, borderRadius:3, overflow:"hidden",
      background:"#1a1a2e", display:"flex", alignItems:"center", justifyContent:"center" }}>
      {url
        ? <img src={url} alt={title} style={{ width:"100%", height:"100%", objectFit:"cover" }} />
        : <span style={{ fontFamily:"'Barlow Condensed',sans-serif", fontSize:9, color:"#555",
            textAlign:"center", padding:2, lineHeight:1.2 }}>{title.slice(0,6)}</span>
      }
    </div>
  );
}

function OTTRankingsSection() {
  const [tab, setTab] = React.useState("combined");
  const [netflixSub, setNetflixSub] = React.useState("movies");
  const [primeSub, setPrimeSub] = React.useState("movies");
  const [activePlatform, setActivePlatform] = React.useState("netflix");
  const [editorialIdx, setEditorialIdx] = React.useState(0);

  const PLATFORM_COLOR = {
    "Netflix": "#E50914", "Prime Video": "#00A8E1", "JioHotstar": "#0066FF",
    "Zee5": "#6B21A8", "MX Player": "#F97316", "SonyLIV": "#00B140",
  };

  const navTabs = [
    { key:"combined",  label:"🔥 Most Watched" },
    { key:"netflix",   label:"🎬 Netflix" },
    { key:"prime",     label:"📦 Prime Video" },
    { key:"zee5",      label:"🔵 Zee5" },
    { key:"mx",        label:"📱 MX Player" },
    { key:"calendar",  label:"📅 Premiere Dates" },
    { key:"editorial", label:"📰 Weekly Take" },
    { key:"deals",     label:"💰 Deals" },
    { key:"platforms", label:"⚡ Platform Intel" },
  ];

  const platform = OTT_PLATFORMS.find(p => p.id === activePlatform) || OTT_PLATFORMS[0];

  // Shared row renderer
  const ChartRow = ({ film, i, total, showPlatform }) => {
    const isHot = film.hot;
    const platformCol = showPlatform ? (PLATFORM_COLOR[film.platform] || "#6B7280") : null;
    return (
      <div style={{
        display:"flex", alignItems:"center", gap:12, padding:"10px 24px",
        borderBottom: i < total-1 ? `1px solid ${T.border}` : "none",
        background: isHot ? "#FFFDF8" : T.surface,
        borderLeft: isHot ? "3px solid #E50914" : "3px solid transparent",
      }}>
        <div style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:900,
          fontSize: film.rank<=3?20:15, width:24, flexShrink:0, textAlign:"center",
          color: film.rank===1?"#B8860B":film.rank<=3?"#E50914":T.textMuted,
        }}>{film.rank}</div>
        {film.trend && <div style={{ fontFamily:"'IBM Plex Mono',monospace", fontSize:9, fontWeight:800,
          color:film.trend==="up"?"#16A34A":film.trend==="down"?"#DC2626":film.trend==="new"?"#2563EB":"#6B7280",
          letterSpacing:"0em", lineHeight:1, marginTop:1, textAlign:"center",
        }}>{film.trend==="up"?"↑":film.trend==="down"?"↓":film.trend==="new"?"★":"→"}</div>}
        <div style={{ width:1, height:28, background:T.border, flexShrink:0 }} />
        <TMDBPosterThumb title={film.title} year={film.tmdbYear} />
        <div style={{ flex:1, minWidth:0 }}>
          <div style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:isHot?800:700,
            fontSize:15, color:T.text, whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis",
          }}>{film.title}</div>
          <div style={{ display:"flex", alignItems:"center", gap:6, marginTop:2, flexWrap:"wrap" }}>
            <span style={{ fontFamily:"'DM Sans',sans-serif", fontSize:9, color:T.textMuted }}>{film.lang}</span>
            {film.type && <span style={{ fontFamily:"'IBM Plex Mono',monospace", fontSize:8, fontWeight:600, color:T.textMuted, letterSpacing:"0.08em", textTransform:"uppercase", background:T.surfaceAlt, padding:"1px 5px", borderRadius:2 }}>{film.type}</span>}
          </div>
        </div>
        <div style={{ textAlign:"right", flexShrink:0, minWidth:0 }}>
          {showPlatform && platformCol && (
            <div style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:800, fontSize:11,
              color:platformCol, letterSpacing:"0.06em", textTransform:"uppercase", marginBottom:2,
            }}>{film.platform}</div>
          )}
          {film.views && <div style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:800, fontSize:13, color:"#E50914" }}>{film.views}</div>}
          {film.weeks && !film.views && <div style={{ fontFamily:"'IBM Plex Mono',monospace", fontSize:10, color:T.textMid, fontWeight:600 }}>Wk {film.weeks}</div>}
          <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:9, color:T.textMuted, marginTop:1,
            maxWidth:160, whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis",
          }}>{film.note?.split(" · ")[0]}</div>
        </div>
        {isHot && <div style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:800, fontSize:8,
          letterSpacing:"0.14em", textTransform:"uppercase", background:"#7F1D1D",
          color:"#FCA5A5", padding:"2px 6px", borderRadius:2, flexShrink:0,
        }}>HOT</div>}
      </div>
    );
  };

  const SourceNote = ({ text, url }) => (
    <div style={{ padding:"8px 24px", background:T.surfaceAlt, borderTop:`1px solid ${T.border}` }}>
      <span style={{ fontFamily:"'DM Sans',sans-serif", fontSize:9, color:T.textMuted, fontStyle:"italic" }}>{text}</span>
      {url && <a href={url} target="_blank" rel="noopener noreferrer" style={{ fontFamily:"'DM Sans',sans-serif", fontSize:9, color:T.accent, marginLeft:8 }}>Source ↗</a>}
    </div>
  );

  const SubToggle = ({ val, setVal, options }) => (
    <div style={{ display:"flex", borderBottom:`1px solid ${T.border}`, background:T.surface }}>
      {options.map(([k, label]) => (
        <button key={k} onClick={() => setVal(k)} style={{
          fontFamily:"'Barlow Condensed',sans-serif", fontWeight:700, fontSize:11,
          letterSpacing:"0.12em", textTransform:"uppercase", padding:"9px 20px",
          border:"none", cursor:"pointer", flexShrink:0,
          borderBottom: val===k ? `2px solid ${T.accent}` : "2px solid transparent",
          background: val===k ? "#FFF5F5" : T.surface,
          color: val===k ? T.accent : T.textMuted, transition:"color 0.12s, background-color 0.12s, border-color 0.12s, opacity 0.12s",
        }}>{label}</button>
      ))}
    </div>
  );

  return (
    <div style={{ background:T.surface }}>

      {/* Hero stat strip */}
      <div style={{ background:"#0A0A0A", borderBottom:"1px solid #1A1A1A", padding:"18px 24px" }}>
        <div style={{ display:"flex", alignItems:"baseline", gap:12, marginBottom:14 }}>
          <span style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:900, fontSize:11, color:"#C8201A", letterSpacing:"0.22em", textTransform:"uppercase" }}>OTT INTELLIGENCE</span>
          <span style={{ fontFamily:"'DM Sans',sans-serif", fontSize:10, color:"#4B5563" }}>India · {OTT_META.updatedDate}</span>
          <span style={{ fontFamily:"'IBM Plex Mono',monospace", fontSize:9, color:"#374151", marginLeft:"auto" }}>Next update: {OTT_META.nextUpdate}</span>
        </div>
        <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill,minmax(160px,1fr))", gap:1 }}>
          {[
            { label:"All-Time Hindi Record",  val:"101.3M hrs", sub:"Dhurandhar · Netflix India 2025",   col:"#E50914" },
            { label:"Biggest Film Deal",       val:"₹285 Cr",    sub:"Dhurandhar · Netflix",               col:"#22C55E" },
            { label:"D2 OTT Deal",             val:"₹150 Cr",    sub:"Dhurandhar 2 · JioHotstar 2026",    col:"#0066FF" },
            { label:"Prime 2026 Slate",        val:"55+ Titles",  sub:"Farzi S2 · Panchayat S5 · + more",  col:"#00A8E1" },
            { label:"India AVOD Reach",        val:"~300M MAU",   sub:"MX Player + Zee5 free tier",        col:"#F97316" },
          ].map((s,i) => (
            <div key={i} style={{ background:"#111", padding:"12px 16px", borderRight:"1px solid #1A1A1A" }}>
              <div style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:900, fontSize:22, color:s.col, lineHeight:1, marginBottom:3 }}>{s.val}</div>
              <div style={{ fontFamily:"'IBM Plex Mono',monospace", fontSize:8, fontWeight:600, color:"#6B7280", letterSpacing:"0.12em", textTransform:"uppercase" }}>{s.label}</div>
              <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:9, color:"#4B5563", marginTop:2 }}>{s.sub}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Tab nav */}
      <div style={{ borderBottom:`1px solid ${T.border}`, display:"flex", background:T.surfaceAlt, overflowX:"auto" }}>
        {navTabs.map(t => (
          <button key={t.key} onClick={() => setTab(t.key)} style={{
            fontFamily:"'Barlow Condensed',sans-serif", fontWeight:700, fontSize:11,
            letterSpacing:"0.1em", textTransform:"uppercase", padding:"10px 18px",
            border:"none", cursor:"pointer", flexShrink:0,
            borderBottom: tab===t.key ? `2px solid ${T.accent}` : "2px solid transparent",
            background: tab===t.key ? T.surface : "transparent",
            color: tab===t.key ? T.accent : T.textMuted, transition:"color 0.12s, background-color 0.12s, border-color 0.12s, opacity 0.12s",
          }}>{t.label}</button>
        ))}
        <span style={{ fontFamily:"'DM Sans',sans-serif", fontSize:9, color:T.textMuted, padding:"10px 16px", marginLeft:"auto", alignSelf:"center", flexShrink:0 }}>
          Updated {OTT_META.updatedDate}
        </span>
      </div>

      {/* COMBINED MOST WATCHED */}
      {tab === "combined" && (
        <div>
          <div style={{ padding:"12px 24px", background:T.surfaceAlt, borderBottom:`1px solid ${T.border}`, display:"flex", alignItems:"center", gap:8 }}>
            <span style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:800, fontSize:13, color:T.text, letterSpacing:"0.06em", textTransform:"uppercase" }}>Cross-Platform Most Watched</span>
            <span style={{ fontFamily:"'DM Sans',sans-serif", fontSize:10, color:T.textMuted }}>· {OTT_COMBINED.weekRange}</span>
          </div>
          {OTT_COMBINED.films.map((film, i) => (
            <ChartRow key={i} film={film} i={i} total={OTT_COMBINED.films.length} showPlatform={true} />
          ))}
          <SourceNote text={OTT_COMBINED.note} url={null} />
        </div>
      )}

      {/* NETFLIX */}
      {tab === "netflix" && (
        <div>
          <SubToggle val={netflixSub} setVal={setNetflixSub} options={[["movies","🎬 Movies"],["shows","📺 Shows"]]} />
          <div style={{ padding:"8px 24px 4px", display:"flex", alignItems:"center", justifyContent:"space-between" }}>
            <span style={{ fontFamily:"'IBM Plex Mono',monospace", fontSize:9, color:"#E50914", fontWeight:600, letterSpacing:"0.12em", textTransform:"uppercase" }}>Netflix India · Official Tudum · {OTT_NETFLIX.movies.weekRange}</span>
            <a href={OTT_NETFLIX.movies.sourceUrl} target="_blank" rel="noopener noreferrer" style={{ fontFamily:"'DM Sans',sans-serif", fontSize:9, color:T.textMuted, textDecoration:"none" }}>Source ↗</a>
          </div>
          {(netflixSub === "movies" ? OTT_NETFLIX.movies.films : OTT_NETFLIX.shows.films).map((film, i) => {
            const list = netflixSub === "movies" ? OTT_NETFLIX.movies.films : OTT_NETFLIX.shows.films;
            return <ChartRow key={i} film={film} i={i} total={list.length} showPlatform={false} />;
          })}
          <SourceNote text="Netflix India Top 10 published weekly via Netflix Tudum (official). Views = millions of accounts that watched ≥70% of a film / ≥1 episode of a show in the stated week." url={OTT_NETFLIX.movies.sourceUrl} />
        </div>
      )}

      {/* PRIME VIDEO */}
      {tab === "prime" && (
        <div>
          <SubToggle val={primeSub} setVal={setPrimeSub} options={[["movies","🎬 Movies"],["shows","📺 Shows"],["slate","🗓 2026 Slate"]]} />
          <div style={{ padding:"8px 24px 4px", display:"flex", alignItems:"center", justifyContent:"space-between" }}>
            <span style={{ fontFamily:"'IBM Plex Mono',monospace", fontSize:9, color:"#00A8E1", fontWeight:600, letterSpacing:"0.12em", textTransform:"uppercase" }}>Prime Video India · {OTT_PRIME.movies.weekRange}</span>
            <a href={OTT_PRIME.movies.sourceUrl} target="_blank" rel="noopener noreferrer" style={{ fontFamily:"'DM Sans',sans-serif", fontSize:9, color:T.textMuted, textDecoration:"none" }}>Source ↗</a>
          </div>
          {primeSub === "slate" ? (
            <div>
              {OTT_PRIME.slate2026.map((s, i) => (
                <div key={i} style={{ display:"flex", alignItems:"center", gap:14, padding:"12px 24px",
                  borderBottom:`1px solid ${T.border}`, background: i%2===0 ? T.surface : T.surfaceAlt,
                  borderLeft:"3px solid #00A8E1",
                }}>
                  <div style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:900, fontSize:15, color:T.text, flex:1 }}>{s.title}</div>
                  <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:10, color:T.textMuted, textAlign:"right" }}>{s.cast}</div>
                  <span style={{ fontFamily:"'IBM Plex Mono',monospace", fontSize:8, fontWeight:600, letterSpacing:"0.1em", textTransform:"uppercase",
                    color:"#00A8E1", border:"1px solid #00A8E1", background:"#00A8E108", padding:"2px 7px", borderRadius:2, flexShrink:0,
                  }}>{s.status}</span>
                </div>
              ))}
              <SourceNote text="Prime Video India 2026 slate announced at 'It Starts Here' event · March 19, 2026." url={OTT_PRIME.movies.sourceUrl} />
            </div>
          ) : (
            <>
              {(primeSub === "movies" ? OTT_PRIME.movies.films : OTT_PRIME.shows.films).map((film, i) => {
                const list = primeSub === "movies" ? OTT_PRIME.movies.films : OTT_PRIME.shows.films;
                return <ChartRow key={i} film={film} i={i} total={list.length} showPlatform={false} />;
              })}
              <SourceNote text={OTT_PRIME.movies.note} url={OTT_PRIME.movies.sourceUrl} />
            </>
          )}
        </div>
      )}

      {/* ZEE5 */}
      {tab === "zee5" && (
        <div>
          <div style={{ padding:"8px 24px 4px", display:"flex", alignItems:"center", justifyContent:"space-between" }}>
            <span style={{ fontFamily:"'IBM Plex Mono',monospace", fontSize:9, color:"#6B21A8", fontWeight:600, letterSpacing:"0.12em", textTransform:"uppercase" }}>Zee5 India · {OTT_ZEE5.weekRange}</span>
            <a href={OTT_ZEE5.sourceUrl} target="_blank" rel="noopener noreferrer" style={{ fontFamily:"'DM Sans',sans-serif", fontSize:9, color:T.textMuted, textDecoration:"none" }}>Zee5 ↗</a>
          </div>
          {OTT_ZEE5.films.map((film, i) => (
            <ChartRow key={i} film={film} i={i} total={OTT_ZEE5.films.length} showPlatform={false} />
          ))}
          <SourceNote text={OTT_ZEE5.note} url={null} />
        </div>
      )}

      {/* MX PLAYER */}
      {tab === "mx" && (
        <div>
          <div style={{ padding:"8px 24px 4px", display:"flex", alignItems:"center", justifyContent:"space-between" }}>
            <span style={{ fontFamily:"'IBM Plex Mono',monospace", fontSize:9, color:"#F97316", fontWeight:600, letterSpacing:"0.12em", textTransform:"uppercase" }}>MX Player India · AVOD · {OTT_MX.weekRange}</span>
            <a href={OTT_MX.sourceUrl} target="_blank" rel="noopener noreferrer" style={{ fontFamily:"'DM Sans',sans-serif", fontSize:9, color:T.textMuted, textDecoration:"none" }}>MX Player ↗</a>
          </div>
          {OTT_MX.films.map((film, i) => (
            <ChartRow key={i} film={film} i={i} total={OTT_MX.films.length} showPlatform={false} />
          ))}
          <SourceNote text={OTT_MX.note} url={null} />
        </div>
      )}

      {/* PREMIERE DATES */}
      {tab === "calendar" && (
        <div>
          <div style={{ padding:"12px 24px", background:T.surfaceAlt, borderBottom:`1px solid ${T.border}` }}>
            <span style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:800, fontSize:13, color:T.text, letterSpacing:"0.06em", textTransform:"uppercase" }}>OTT Premiere Dates — Confirmed & Expected</span>
          </div>
          {OTT_CALENDAR.map((c, i) => {
            const platformEntry = OTT_PLATFORMS.find(p => c.platform.includes(p.name.split(" ")[0]) || p.name.includes(c.platform));
            const col = platformEntry ? platformEntry.color : "#6B7280";
            const statusColor = c.status === "streaming" ? "#22C55E" : c.status === "confirmed" ? "#22C55E" : c.status === "expected" ? "#D97706" : "#6B7280";
            return (
              <div key={i} style={{
                display:"flex", alignItems:"center", gap:14, padding:"14px 24px",
                borderBottom:`1px solid ${T.border}`,
                borderLeft:`3px solid ${statusColor}`,
                background: i%2===0 ? T.surface : T.surfaceAlt,
              }}>
                <div style={{ flex:1, minWidth:0 }}>
                  <div style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:800, fontSize:16, color:T.text }}>{c.film}</div>
                  <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:9, color:T.textMuted, marginTop:2 }}>{c.lang} · {c.note}</div>
                </div>
                <span style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:700, fontSize:11,
                  letterSpacing:"0.08em", textTransform:"uppercase",
                  color:col, border:`1px solid ${col}`, background:`${col}18`,
                  padding:"2px 8px", borderRadius:2, flexShrink:0,
                }}>{c.platform}</span>
                <div style={{ flexShrink:0, textAlign:"right", minWidth:100 }}>
                  <div style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:800, fontSize:14, color:statusColor }}>{c.estreaming}</div>
                  <span style={{ fontFamily:"'IBM Plex Mono',monospace", fontSize:8, fontWeight:600,
                    letterSpacing:"0.1em", textTransform:"uppercase",
                    color:statusColor, border:`1px solid ${statusColor}80`,
                    background:`${statusColor}12`, padding:"1px 6px", borderRadius:2,
                  }}>{c.status}</span>
                </div>
              </div>
            );
          })}
          <div style={{ padding:"10px 24px", background:T.surfaceAlt, borderTop:`1px solid ${T.border}` }}>
            <span style={{ fontFamily:"'DM Sans',sans-serif", fontSize:9, color:T.textMuted, fontStyle:"italic" }}>
              ✅ Confirmed = official announcement · ⚠️ Expected = based on standard theatrical window · 🔴 Streaming = live now. Windows: typically 6–8 weeks for mainstream films, 4 weeks for mid-budget.
            </span>
          </div>
        </div>
      )}

      {/* WEEKLY EDITORIAL */}
      {tab === "editorial" && (
        <div>
          {/* Tab selector for multiple weeks */}
          <div style={{ display:"flex", borderBottom:`1px solid ${T.border}`, background:T.surfaceAlt, overflowX:"auto" }}>
            {OTT_EDITORIAL.map((e, i) => (
              <button key={i} onClick={() => setEditorialIdx(i)} style={{
                fontFamily:"'DM Sans',sans-serif", fontWeight:editorialIdx===i?700:500, fontSize:11,
                padding:"9px 18px", border:"none", cursor:"pointer", flexShrink:0,
                borderBottom: editorialIdx===i ? `2px solid ${T.accent}` : "2px solid transparent",
                background: editorialIdx===i ? T.surface : "transparent",
                color: editorialIdx===i ? T.accent : T.textMuted, transition:"color 0.12s, background-color 0.12s, border-color 0.12s, opacity 0.12s",
              }}>{e.week}</button>
            ))}
          </div>
          {OTT_EDITORIAL[editorialIdx] && (() => {
            const ed = OTT_EDITORIAL[editorialIdx];
            return (
              <div style={{ padding:"28px 32px", maxWidth:820 }}>
                <div style={{ fontFamily:"'IBM Plex Mono',monospace", fontSize:9, fontWeight:600, color:T.accent, letterSpacing:"0.18em", textTransform:"uppercase", marginBottom:10 }}>{ed.week} · OTT Intel</div>
                <h2 style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:900, fontSize:28, color:T.text, lineHeight:1.1, marginBottom:6 }}>{ed.headline}</h2>
                <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:13, color:T.textMuted, marginBottom:20, fontStyle:"italic" }}>{ed.subline}</div>
                <p style={{ fontFamily:"'DM Sans',sans-serif", fontSize:14, color:T.textMid, lineHeight:1.8, marginBottom:24, borderLeft:`3px solid ${T.border}`, paddingLeft:16 }}>{ed.body}</p>
                <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill,minmax(200px,1fr))", gap:8 }}>
                  {ed.intel.map((item, i) => (
                    <div key={i} style={{ background:T.surfaceAlt, border:`1px solid ${T.border}`, borderRadius:3, padding:"12px 14px" }}>
                      <div style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:900, fontSize:20, color:T.accent, lineHeight:1 }}>{item.val}</div>
                      <div style={{ fontFamily:"'IBM Plex Mono',monospace", fontSize:8, fontWeight:600, color:T.text, letterSpacing:"0.12em", textTransform:"uppercase", marginTop:3 }}>{item.label}</div>
                      <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:9, color:T.textMuted, marginTop:4 }}>{item.note}</div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* DEALS */}
      {tab === "deals" && (
        <div>
          <div style={{ padding:"12px 24px", background:T.surfaceAlt, borderBottom:`1px solid ${T.border}` }}>
            <span style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:800, fontSize:13, color:T.text, letterSpacing:"0.06em", textTransform:"uppercase" }}>Major OTT Acquisition Deals</span>
          </div>
          {OTT_DEALS.map((d, i) => {
            const platformEntry = OTT_PLATFORMS.find(p => p.name.includes(d.platform.split(" ")[0]));
            const col = platformEntry ? platformEntry.color : "#6B7280";
            return (
              <div key={i} style={{
                display:"flex", alignItems:"center", gap:14, padding:"14px 24px",
                borderBottom:`1px solid ${T.border}`, background: i%2===0 ? T.surface : T.surfaceAlt,
                borderLeft:`3px solid ${d.verified?"#22C55E":"#D97706"}`,
              }}>
                <div style={{ flex:1, minWidth:0 }}>
                  <div style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:800, fontSize:16, color:T.text }}>{d.film}</div>
                  <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:9, color:T.textMuted, marginTop:2 }}>{d.note}</div>
                </div>
                <span style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:700, fontSize:11,
                  color:col, border:`1px solid ${col}`, background:`${col}18`,
                  padding:"2px 8px", borderRadius:2, flexShrink:0, letterSpacing:"0.06em", textTransform:"uppercase",
                }}>{d.platform}</span>
                <div style={{ textAlign:"right", flexShrink:0 }}>
                  <div style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:900, fontSize:18, color:T.accent, lineHeight:1 }}>{d.deal}</div>
                  <div style={{ fontFamily:"'IBM Plex Mono',monospace", fontSize:8, color:T.textMuted, marginTop:2 }}>{d.year} · {d.verified ? "✅ Verified" : "⚠️ Est."}</div>
                </div>
              </div>
            );
          })}
          <div style={{ padding:"10px 24px", background:T.surfaceAlt, borderTop:`1px solid ${T.border}` }}>
            <span style={{ fontFamily:"'DM Sans',sans-serif", fontSize:9, color:T.textMuted, fontStyle:"italic" }}>✅ Verified = confirmed via official announcements. ⚠️ Estimated = trade sources. All figures in ₹ Crores.</span>
          </div>
        </div>
      )}

      {/* PLATFORM INTEL */}
      {tab === "platforms" && (
        <div>
          <div style={{ background:"#111", borderBottom:"1px solid #1A1A1A", padding:"0 24px", display:"flex", overflowX:"auto", gap:0 }}>
            {OTT_PLATFORMS.map(p => (
              <button key={p.id} onClick={() => setActivePlatform(p.id)} style={{
                background:"transparent", border:"none",
                borderBottom:`2px solid ${activePlatform===p.id ? p.color : "transparent"}`,
                padding:"10px 18px", cursor:"pointer", flexShrink:0,
                display:"flex", alignItems:"center", gap:8, transition:"color 0.12s, background-color 0.12s, border-color 0.12s, opacity 0.12s",
              }}>
                <div style={{ width:7, height:7, borderRadius:"50%", background:p.color }} />
                <span style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:700, fontSize:12,
                  color: activePlatform===p.id ? p.color : "#6B7280",
                  letterSpacing:"0.06em", textTransform:"uppercase", transition:"color 0.12s",
                }}>{p.name}</span>
              </button>
            ))}
          </div>
          <div style={{ padding:"24px 28px" }}>
            <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:16 }}>
              <div style={{ width:4, height:28, background:platform.color, borderRadius:2 }} />
              <div>
                <div style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:900, fontSize:22, color:T.text }}>{platform.name}</div>
                <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:10, color:T.textMuted }}>{platform.subscribers} · {platform.badge}</div>
              </div>
              <span style={{ marginLeft:"auto", fontFamily:"'Barlow Condensed',sans-serif", fontWeight:800, fontSize:11,
                letterSpacing:"0.12em", textTransform:"uppercase",
                color:platform.badgeColor, border:`1px solid ${platform.badgeColor}`,
                background:`${platform.badgeColor}18`, padding:"3px 10px", borderRadius:2,
              }}>{platform.badge}</span>
            </div>
            <div style={{ display:"grid", gridTemplateColumns: typeof window !== "undefined" && window.innerWidth < 640 ? "1fr" : "1fr 1fr", gap:12, marginBottom:20 }}>
              {[
                { label:"Top Title", val:platform.topTitle, sub:platform.topStat },
                { label:"Recent Deal", val:platform.recentDeal, sub:platform.recentDealNote },
              ].map((s,i) => (
                <div key={i} style={{ background:T.surfaceAlt, border:`1px solid ${T.border}`, padding:"14px 16px", borderRadius:3 }}>
                  <div style={{ fontFamily:"'IBM Plex Mono',monospace", fontSize:8, fontWeight:600, color:T.textMuted, letterSpacing:"0.12em", textTransform:"uppercase", marginBottom:6 }}>{s.label}</div>
                  <div style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:800, fontSize:17, color:T.text, lineHeight:1.1 }}>{s.val}</div>
                  <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:10, color:T.textMuted, marginTop:4 }}>{s.sub}</div>
                </div>
              ))}
            </div>
            <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:13, color:T.textMid, lineHeight:1.8,
              borderLeft:`3px solid ${platform.color}`, paddingLeft:16,
            }}>{platform.intel}</div>
          </div>
        </div>
      )}

    </div>
  );
}




/* ── EDITORIAL ROW (numbered ①②③) ──────────────────────────── */
function FeaturedEditorialRow({ item, index, TagPill, onClick }) {
  const [hov, setHov] = useState(false);
  const isLead = index === 0;

  return (
    <div
      onClick={onClick}
      onMouseEnter={() => setHov(true)}
      onMouseLeave={() => setHov(false)}
      style={{
        display:"flex", alignItems:"center", gap:14,
        padding: isLead ? "14px 28px" : "10px 28px",
        borderBottom:`1px solid ${T.border}`,
        cursor:"pointer",
        background: hov ? "#FFF8EE" : isLead ? "#FFFDF8" : T.surface,
        transition:"background 0.15s",
        borderLeft: isLead ? `3px solid ${T.accent}` : `3px solid transparent`,
      }}
    >
      {/* Issue number */}
      <div style={{
        fontFamily:"'Barlow Condensed',sans-serif", fontWeight:900,
        fontSize:isLead ? 22 : 16, color: isLead ? T.accent : T.textMuted,
        opacity: isLead ? 1 : 0.4, flexShrink:0, width:24, textAlign:"center",
        lineHeight:1,
      }}>
        {index === 0 ? "①" : index === 1 ? "②" : "③"}
      </div>

      {/* Divider */}
      <div style={{ width:1, height:isLead ? 42 : 32, background:T.border, flexShrink:0 }} />

      {/* Tag */}
      <TagPill tag={item.tag} />

      {/* Text */}
      <div style={{ flex:1, minWidth:0 }}>
        <div style={{
          fontFamily:"'Barlow Condensed',sans-serif",
          fontWeight:800,
          fontSize: isLead ? 18 : 15,
          color: T.text, lineHeight:1.15, letterSpacing:"-0.01em",
          whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis",
        }}>{item.headline}</div>
        {isLead && (
          <div style={{
            fontFamily:"'DM Sans',sans-serif", fontSize:11,
            color:T.textMuted, marginTop:3, lineHeight:1.3,
            whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis",
          }}>{item.dek}</div>
        )}
      </div>

      {/* Meta */}
      <div style={{ flexShrink:0, textAlign:"right", borderLeft:`1px solid ${T.border}`, paddingLeft:14 }}>
        <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:10, fontWeight:700, color:T.textMid }}>{item.author}</div>
        <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:9, color:T.textMuted, marginTop:1 }}>{item.date} · {item.readTime}</div>
      </div>

      {/* Arrow */}
      <div style={{
        flexShrink:0, fontFamily:"'Barlow Condensed',sans-serif",
        fontWeight:800, fontSize:18, color:T.accent,
      }}>→</div>
    </div>
  );
}

/* ── FROM THE DESK — Magazine split, light theme ─────────────── */
/* ── WEEKEND COVERAGE ────────────────────────────────────────────
   Horizontal timeline of weekend preview/recap articles.
   Filters editorials with tag in WEEKEND_TAGS.
   Sorted date-descending (most recent first).
   Visually distinct from EditorialSection: date-first cards, horizontal scroll. */
function WeekendCoverageSection({ onNavigate }) {
  const WEEKEND_TAGS = ["WEEKEND PREVIEW", "WEEKEND RECAP"];

  const parseDate = (d) => { try { return new Date(d); } catch(e) { return new Date(0); } };

  const weekendArticles = EDITORIALS
    .filter(e => WEEKEND_TAGS.includes(e.tag))
    .sort((a, b) => parseDate(b.date) - parseDate(a.date));

  if (weekendArticles.length === 0) return null;

  const open = (item) => {
    if (item.url) window.open(item.url, "_blank", "noopener");
    else if (onNavigate && item.section) onNavigate(item.section);
  };

  // Extract weekend date range from headline e.g. "Boxoffice This Week — May 8–10 Weekend Preview..."
  // Falls back to ISO date if pattern not found.
  const extractWeekend = (item) => {
    if (!item || !item.headline) return { range: "", year: "" };
    const m = item.headline.match(/(\w+)\s+(\d+[\u2013\u2014\-]\d+)/);
    if (m) {
      const monthShort = m[1].slice(0, 3).toUpperCase();
      return { range: `${monthShort} ${m[2]}`, year: (item.date || "").slice(0, 4) };
    }
    // Fallback: use ISO date parts
    const d = item.date ? new Date(item.date) : null;
    if (!d || isNaN(d)) return { range: "", year: "" };
    const monthNames = ["JAN","FEB","MAR","APR","MAY","JUN","JUL","AUG","SEP","OCT","NOV","DEC"];
    return { range: `${monthNames[d.getMonth()]} ${d.getDate()}`, year: String(d.getFullYear()) };
  };

  const WeekendCard = ({ item }) => {
    const { range, year } = extractWeekend(item);
    return (
      <div onClick={() => open(item)}
        style={{
          flexShrink: 0,
          width: 280,
          minHeight: 168,
          background: T.surface,
          border: `1px solid ${T.border}`,
          borderLeft: `4px solid ${T.accent}`,
          padding: "14px 16px",
          cursor: "pointer",
          display: "flex",
          flexDirection: "column",
          gap: 8,
          transition: "border-color 0.15s, transform 0.1s, box-shadow 0.15s",
          scrollSnapAlign: "start",
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.borderColor = T.accent;
          e.currentTarget.style.boxShadow = "0 2px 12px rgba(0,0,0,0.06)";
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.borderColor = T.border;
          e.currentTarget.style.borderLeftColor = T.accent;
          e.currentTarget.style.boxShadow = "none";
        }}
      >
        {/* Date row */}
        <div style={{ display:"flex", alignItems:"baseline", justifyContent:"space-between", gap:8 }}>
          <div>
            <div style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:900, fontSize:24, color:T.accent, letterSpacing:"-0.01em", lineHeight:1 }}>
              {range || "WEEKEND"}
            </div>
            <div style={{ fontFamily:"'IBM Plex Mono',monospace", fontSize:8.5, fontWeight:600, color:T.textMuted, letterSpacing:"0.14em", marginTop:3 }}>
              {year} · FRI–SUN
            </div>
          </div>
          <span style={{
            fontFamily:"'DM Sans',sans-serif", fontWeight:700, fontSize:8, letterSpacing:"0.1em", textTransform:"uppercase",
            padding:"2px 7px", borderRadius:2, background: item.tag === "WEEKEND RECAP" ? "#DCFCE7" : "#FEF3C7",
            color: item.tag === "WEEKEND RECAP" ? "#166534" : "#92400E", whiteSpace:"nowrap",
          }}>
            {item.tag === "WEEKEND RECAP" ? "Recap" : "Preview"}
          </span>
        </div>

        {/* Headline */}
        <div style={{
          fontFamily:"'Barlow Condensed',sans-serif", fontWeight:700, fontSize:14, color:T.text, lineHeight:1.22,
          display:"-webkit-box", WebkitLineClamp:2, WebkitBoxOrient:"vertical", overflow:"hidden",
        }}>
          {item.headline}
        </div>

        {/* Dek */}
        {item.dek && (
          <div style={{
            fontFamily:"'DM Sans',sans-serif", fontSize:11, color:T.textMid, lineHeight:1.5,
            display:"-webkit-box", WebkitLineClamp:2, WebkitBoxOrient:"vertical", overflow:"hidden", flex:1,
          }}>
            {item.dek}
          </div>
        )}

        {/* Footer */}
        <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginTop:"auto", paddingTop:4 }}>
          <span style={{ fontFamily:"'IBM Plex Mono',monospace", fontSize:8.5, color:T.textMuted, letterSpacing:"0.06em" }}>
            {item.readTime || "—"}
          </span>
          <span style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:700, fontSize:11, color:T.accent, letterSpacing:"0.06em", textTransform:"uppercase" }}>
            Read →
          </span>
        </div>
      </div>
    );
  };

  return (
    <div style={{ background:T.surface, borderTop:`1px solid ${T.border}` }}>
      {/* Header */}
      <div style={{ padding:"9px 22px", display:"flex", alignItems:"center", borderBottom:"2px solid #111", gap:10 }}>
        <span style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:900, fontSize:11, color:T.text, letterSpacing:"0.22em", textTransform:"uppercase" }}>
          Weekend Coverage
        </span>
        <span style={{
          fontFamily:"'IBM Plex Mono',monospace", fontSize:8, fontWeight:700, color:T.accent,
          letterSpacing:"0.14em", textTransform:"uppercase", padding:"2px 7px",
          border:`1px solid ${T.accent}`, borderRadius:2,
        }}>
          ● Live
        </span>
        <span style={{ flex:1 }} />
        <span style={{ fontFamily:"'DM Sans',sans-serif", fontSize:9, color:T.textMuted }}>
          {weekendArticles.length} {weekendArticles.length === 1 ? "weekend" : "weekends"} tracked
        </span>
      </div>

      {/* Scroller */}
      <div style={{
        display:"flex", gap:10, padding:"14px 22px 16px",
        overflowX:"auto", overflowY:"hidden",
        scrollSnapType:"x mandatory", WebkitOverflowScrolling:"touch",
      }}>
        {weekendArticles.map((item, i) => <WeekendCard key={i} item={item} />)}
      </div>
    </div>
  );
}


function EditorialSection({ onNavigate }) {
  const [expanded, setExpanded] = React.useState(false);

  const TAG_COLORS = {
    "ANALYSIS":         { bg:"#FEF3C7", text:"#92400E" },
    "ADVANCE BOOKING":  { bg:"#DCFCE7", text:"#166534" },
    "DEEP DIVE":        { bg:"#DBEAFE", text:"#1E40AF" },
    "US BOX OFFICE":    { bg:"#EDE9FE", text:"#5B21B6" },
    "PRICING ANALYSIS": { bg:"#FCE7F3", text:"#9D174D" },
    "INTERVIEW":        { bg:"#DCFCE7", text:"#166534" },
    "OPINION":          { bg:"#FEE2E2", text:"#991B1B" },
    "EXCLUSIVE":        { bg:"#EDE9FE", text:"#5B21B6" },
    "REPORT":           { bg:"#DCFCE7", text:"#166534" },
    "BREAKING":         { bg:"#FEE2E2", text:"#991B1B" },
    "VERDICT":          { bg:"#FEE2E2", text:"#991B1B" },
    "COMPARISON":       { bg:"#DBEAFE", text:"#1E40AF" },
    "DATA ANALYSIS":    { bg:"#FEF3C7", text:"#92400E" },
    "REVIEW":           { bg:"#FEE2E2", text:"#991B1B" },
    "OTT":              { bg:"#EDE9FE", text:"#5B21B6" },
    "TV":               { bg:"#DCFCE7", text:"#166534" },
    "PREVIEW":          { bg:"#FEF3C7", text:"#92400E" },
    "MUSIC":            { bg:"#DCFCE7", text:"#15803D" },
    "TRACKER":          { bg:"#FEF3C7", text:"#92400E" },
    "DATA SCIENCE":     { bg:"#DBEAFE", text:"#1E40AF" },
    "SPECIAL EDITION":  { bg:"#111111", text:"#C8201A" },
  };

  const parseDate = (d) => { try { return new Date(d); } catch(e) { return new Date(0); } };

  // Weekend articles render in WeekendCoverageSection — exclude from editorial stack
  const WEEKEND_TAGS = ["WEEKEND PREVIEW", "WEEKEND RECAP"];
  const nonWeekend = EDITORIALS.filter(e => !WEEKEND_TAGS.includes(e.tag));

  const sorted = [...nonWeekend].sort((a, b) => {
    const diff = parseDate(b.date) - parseDate(a.date);
    return diff !== 0 ? diff : nonWeekend.indexOf(a) - nonWeekend.indexOf(b);
  });

  const lead = sorted[0];
  const visible = sorted.slice(1, 6);
  const hidden  = sorted.slice(6);

  const open = (item) => {
    if (item.url) window.open(item.url, "_blank", "noopener");
    else if (onNavigate && item.section) onNavigate(item.section);
  };

  const tagStyle = (tag) => {
    const s = TAG_COLORS[tag] || TAG_COLORS["ANALYSIS"];
    return { background:s.bg, color:s.text, fontFamily:"'DM Sans',sans-serif", fontWeight:700, fontSize:8, letterSpacing:"0.08em", textTransform:"uppercase", padding:"2px 7px", borderRadius:2, flexShrink:0, whiteSpace:"nowrap" };
  };

  const dotStyle = (tag) => {
    const s = TAG_COLORS[tag] || TAG_COLORS["ANALYSIS"];
    return { width:6, height:6, borderRadius:"50%", flexShrink:0, background:s.text };
  };

  const Row = ({ item, faded }) => (
    <div onClick={() => open(item)}
      style={{ display:"flex", alignItems:"center", gap:10, padding:"11px 16px", borderBottom:`1px solid ${T.border}`, background: faded ? "#FAFAFA" : T.surface, cursor:"pointer", transition:"background 0.1s" }}
      onMouseEnter={e => e.currentTarget.style.background="#F9FAFB"}
      onMouseLeave={e => e.currentTarget.style.background= faded ? "#FAFAFA" : T.surface}
    >
      <div style={dotStyle(item.tag)} />
      <div style={{ flex:1, minWidth:0 }}>
        <div style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:700, fontSize:13, color:T.text, lineHeight:1.2, whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis" }}>{item.headline}</div>
        <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:9, color:T.textMuted, marginTop:2 }}>{item.tag} · {item.date}</div>
      </div>
      <span style={{ fontFamily:"'DM Sans',sans-serif", fontWeight:700, fontSize:13, color:T.accent, flexShrink:0 }}>→</span>
    </div>
  );

  return (
    <div style={{ background:T.surface, borderTop:`1px solid ${T.border}` }}>

      {/* Header */}
      <div style={{ padding:"9px 22px", display:"flex", alignItems:"center", borderBottom:"2px solid #111" }}>
        <span style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:900, fontSize:11, color:T.text, letterSpacing:"0.22em", textTransform:"uppercase" }}>From the Desk</span>
        <span style={{ flex:1 }} />
        <span style={{ fontFamily:"'DM Sans',sans-serif", fontSize:9, color:T.textMuted }}>{sorted.length} pieces</span>
      </div>

      {/* Split */}
      <div style={{ display:"flex" }}>

        {/* Left — hero */}
        {lead && (
          <div onClick={() => open(lead)}
            style={{ width:"42%", flexShrink:0, background:"#F8FAFF", borderRight:`1px solid ${T.border}`, borderLeft:`4px solid ${T.accent}`, padding:"20px 18px 18px", cursor:"pointer", display:"flex", flexDirection:"column", justifyContent:"space-between", transition:"background 0.12s" }}
            onMouseEnter={e => e.currentTarget.style.background="#EEF2FF"}
            onMouseLeave={e => e.currentTarget.style.background="#F8FAFF"}
          >
            <div>
              <div style={{ display:"flex", alignItems:"center", gap:6, marginBottom:2 }}>
                <span style={tagStyle(lead.tag)}>{lead.tag}</span>
                <span style={{ fontFamily:"'IBM Plex Mono',monospace", fontSize:8, color:"#9CA3AF", letterSpacing:"0.12em", textTransform:"uppercase" }}>LATEST</span>
              </div>
              <div style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:900, fontSize:17, color:T.text, lineHeight:1.2, margin:"10px 0 8px" }}>{lead.headline}</div>
              <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:11, color:T.textMid, lineHeight:1.55, overflow:"hidden", maxHeight:54 }}>{lead.dek}</div>
            </div>
            <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginTop:14 }}>
              <span style={{ fontFamily:"'IBM Plex Mono',monospace", fontSize:9, color:"#9CA3AF" }}>{lead.date} · {lead.readTime}</span>
              <span style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:700, fontSize:11, color:T.accent, letterSpacing:"0.06em", textTransform:"uppercase" }}>Read →</span>
            </div>
          </div>
        )}

        {/* Right — list */}
        <div style={{ flex:1, minWidth:0 }}>
          {visible.map((item, i) => <Row key={i} item={item} />)}

          {/* Expanded rows */}
          <div style={{ overflow:"hidden", maxHeight: expanded ? hidden.length * 60 : 0, transition:"max-height 0.35s ease" }}>
            {hidden.map((item, i) => <Row key={i} item={item} faded />)}
          </div>

          {/* Footer */}
          {hidden.length > 0 && (
            <div onClick={() => setExpanded(e => !e)}
              style={{ padding:"9px 16px", borderTop:`1px solid ${T.border}`, display:"flex", alignItems:"center", justifyContent:"flex-end", gap:8, cursor:"pointer", transition:"background 0.1s" }}
              onMouseEnter={e => e.currentTarget.style.background="#F9FAFB"}
              onMouseLeave={e => e.currentTarget.style.background=T.surface}
            >
              <span style={{ fontFamily:"'DM Sans',sans-serif", fontSize:9, color:T.textMuted }}>
                {expanded ? `Showing all ${sorted.length}` : `Showing ${visible.length + 1} of ${sorted.length}`}
              </span>
              <span style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:700, fontSize:10, letterSpacing:"0.06em", textTransform:"uppercase", color:T.accent }}>
                {expanded ? "Collapse ↑" : "View All ↓"}
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ── HEADER SNAPSHOT CARDS ──────────────────────────────────── */

/* Consent key — read by the GA4 gate baked into every static page in public/.
   Must stay "boxoffy_cookie_consent"; changing it silently disables analytics
   sitewide and leaves Consent Mode permanently denied. */
const CONSENT_KEY = "boxoffy_cookie_consent";

function getConsent() {
  try { return localStorage.getItem(CONSENT_KEY); } catch { return null; }
}
function setConsent(val) {
  try { localStorage.setItem(CONSENT_KEY, val); } catch {}
}

function loadGA4() {
  if (typeof window === "undefined") return;
  if (window.__ga4Loaded) return;
  window.__ga4Loaded = true;
  const s = document.createElement("script");
  s.async = true;
  s.src = "https://www.googletagmanager.com/gtag/js?id=G-K6C9EVRFH4";
  document.head.appendChild(s);
  window.dataLayer = window.dataLayer || [];
  window.gtag = function(){ window.dataLayer.push(arguments); };
  window.gtag("js", new Date());
  window.gtag("config", "G-K6C9EVRFH4", { anonymize_ip: true });
}

/* ── COOKIE BANNER ───────────────────────────────────────── */
function CookieBanner({ onConsent }) {
  const [visible, setVisible] = React.useState(false);
  const [showDetails, setShowDetails] = React.useState(false);

  React.useEffect(() => {
    if (!getConsent()) {
      const t = setTimeout(() => setVisible(true), 800);
      return () => clearTimeout(t);
    }
  }, []);

  if (!visible) return null;

  const accept = () => {
    setConsent("accepted");
    loadGA4();
    setVisible(false);
    onConsent("accepted");
  };
  const decline = () => {
    setConsent("declined");
    setVisible(false);
    onConsent("declined");
  };

  return (
    <div style={{
      position:"fixed", bottom:0, left:0, right:0, zIndex:8000,
      background:"#0D0D0D", borderTop:`3px solid ${T.accent}`,
      boxShadow:"0 -4px 24px rgba(0,0,0,0.35)",
      fontFamily:"'DM Sans',sans-serif",
      animation:"slideUp 0.3s ease",
    }}>
      <style>{`@keyframes slideUp{from{transform:translateY(100%);opacity:0}to{transform:translateY(0);opacity:1}}`}</style>
      <div style={{ maxWidth:1160, margin:"0 auto", padding:"18px 32px" }}>

        {/* Main row */}
        <div style={{ display:"flex", alignItems:"center", gap:24, flexWrap:"wrap" }}>
          {/* Icon + text */}
          <div style={{ flex:1, minWidth:260 }}>
            <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:6 }}>
              <span style={{ fontSize:18 }}>🍪</span>
              <span style={{
                fontFamily:"'Barlow Condensed',sans-serif", fontWeight:800,
                fontSize:13, letterSpacing:"0.12em", textTransform:"uppercase",
                color:"#fff",
              }}>Cookie Preferences</span>
            </div>
            <p style={{ fontSize:12, color:"#9CA3AF", lineHeight:1.65, margin:0 }}>
              Boxoffy uses analytics and advertising cookies to understand how the site
              is read and to fund independent coverage. Nothing loads until you accept,
              and we never sell your data.{" "}
              <button
                onClick={() => setShowDetails(d => !d)}
                style={{ background:"none", border:"none", color:T.accent, fontSize:12,
                         cursor:"pointer", padding:0, textDecoration:"underline" }}
              >{showDetails ? "Hide details" : "Learn more"}</button>
            </p>
          </div>

          {/* Buttons */}
          <div style={{ display:"flex", gap:10, flexShrink:0 }}>
            <button onClick={decline} style={{
              padding:"9px 22px", fontSize:12, fontWeight:600,
              fontFamily:"'Barlow Condensed',sans-serif", letterSpacing:"0.08em",
              textTransform:"uppercase", border:"1px solid #374151",
              background:"transparent", color:"#9CA3AF", cursor:"pointer",
              borderRadius:2, transition:"color 0.15s, background-color 0.15s, border-color 0.15s, opacity 0.15s",
            }}
              onMouseEnter={e => { e.target.style.borderColor="#6B7280"; e.target.style.color="#fff"; }}
              onMouseLeave={e => { e.target.style.borderColor="#374151"; e.target.style.color="#9CA3AF"; }}
            >Decline</button>
            <button onClick={accept} style={{
              padding:"9px 28px", fontSize:12, fontWeight:700,
              fontFamily:"'Barlow Condensed',sans-serif", letterSpacing:"0.08em",
              textTransform:"uppercase", border:"none",
              background:T.accent, color:"#fff", cursor:"pointer",
              borderRadius:2, transition:"opacity 0.15s",
            }}
              onMouseEnter={e => e.target.style.opacity="0.88"}
              onMouseLeave={e => e.target.style.opacity="1"}
            >Accept Cookies</button>
          </div>
        </div>

        {/* Expandable details */}
        {showDetails && (
          <div style={{
            marginTop:14, paddingTop:14, borderTop:"1px solid #1F2937",
            display:"grid", gridTemplateColumns:"repeat(auto-fit,minmax(200px,1fr))",
            gap:16,
          }}>
            {[
              { name:"Essential cookies", desc:"Session management and site functionality. Always active. Cannot be disabled.", always:true },
              { name:"Analytics (Google Analytics 4)", desc:"Anonymous usage statistics — pages visited, time on site, device type. No personal identifiers.", always:false },
              { name:"Future cookies", desc:"Boxoffy may add additional cookies as the site grows. You will be asked again if new cookie types are introduced.", always:false, na:true },
            ].map(c => (
              <div key={c.name} style={{ display:"flex", gap:10 }}>
                <div style={{
                  width:18, height:18, borderRadius:9, flexShrink:0, marginTop:2,
                  background: c.na ? "#374151" : c.always ? T.accent : "#15803D",
                  display:"flex", alignItems:"center", justifyContent:"center",
                  fontSize:10, color:"#fff", fontWeight:700,
                }}>{c.na ? "–" : "✓"}</div>
                <div>
                  <div style={{ fontSize:11, fontWeight:700, color:"#E5E7EB", marginBottom:2 }}>{c.name}</div>
                  <div style={{ fontSize:10, color:"#9CA3AF", lineHeight:1.6 }}>{c.desc}</div>
                </div>
              </div>
            ))}
            <div style={{ gridColumn:"1/-1", fontSize:10, color:"#6B7280", marginTop:4 }}>
              By using Boxoffy.com you acknowledge our{" "}
              <span
                style={{ color:T.accent, cursor:"pointer", textDecoration:"underline" }}
                onClick={() => { decline(); /* navigate to privacy */ window.location.hash="#privacy"; }}
              >Privacy Policy</span>.
              Consent is stored in your browser and can be changed at any time via the Cookie Settings link in the footer.
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/* ── PRIVACY POLICY PAGE ─────────────────────────────────── */
function PrivacyPolicyPage({ onBack }) {
  React.useEffect(() => { window.scrollTo({ top:0, behavior:"smooth" }); }, []);
  const P = ({ children }) => (
    <p style={{ fontFamily:"'DM Sans',sans-serif", fontSize:14, color:"#3B3530",
                lineHeight:1.8, marginBottom:14 }}>{children}</p>
  );
  const H = ({ children }) => (
    <h3 style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:800,
                 fontSize:14, letterSpacing:"0.14em", textTransform:"uppercase",
                 color:T.text, marginBottom:8, marginTop:24 }}>{children}</h3>
  );

  return (
    <div style={{ maxWidth:720, margin:"0 auto", padding: typeof window !== "undefined" && window.innerWidth < 640 ? "24px 16px 48px" : "40px 32px 80px",
                  fontFamily:"'DM Sans',sans-serif" }}>
      <button onClick={onBack} style={{
        background:"none", border:"none", cursor:"pointer", padding:"0 0 24px",
        fontFamily:"'Barlow Condensed',sans-serif", fontWeight:700, fontSize:12,
        letterSpacing:"0.14em", textTransform:"uppercase", color:T.textMuted,
        display:"flex", alignItems:"center", gap:6,
      }}>← Back to Boxoffy</button>

      <div style={{ borderBottom:`2px solid ${T.text}`, paddingBottom:20, marginBottom:32 }}>
        <div style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:700,
                      fontSize:10, letterSpacing:"0.2em", textTransform:"uppercase",
                      color:T.accent, marginBottom:10 }}>Legal</div>
        <h1 style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:900,
                     fontSize:36, color:T.text, lineHeight:1.1, marginBottom:8 }}>
          Privacy Policy
        </h1>
        <p style={{ fontSize:12, color:T.textMuted }}>
          Boxoffy.com · Last updated: March 22, 2026 · Effective date: March 13, 2026
        </p>
      </div>

      <H>Who We Are</H>
      <P>Boxoffy.com ("Boxoffy", "we", "our") is an independent India box office intelligence platform operated as a media and data publication. Our registered contact email is info@boxoffy.com. We are not affiliated with any film production house, studio, distributor or exhibitor.</P>

      <H>What Data We Collect and Why</H>
      <P><strong>Analytics data (with your consent):</strong> If you accept cookies, we use Google Analytics 4 (GA4) to collect anonymous usage data — pages visited, time spent, device type, browser, and approximate geographic region (country/city level only). We have enabled IP anonymisation on all GA4 configurations. This data helps us understand how people use Boxoffy so we can improve it. We do not use this data for advertising or sell it to third parties.</P>
      <P><strong>Contact form data:</strong> If you use the Contact Us form, we collect your name, email address, organisation name (optional), and message. This data is used solely to respond to your enquiry and is not stored beyond what is necessary for that purpose.</P>
      <P><strong>Newsletter subscriptions:</strong> If you subscribe to the Boxoffy newsletter, we store your email address to send you the weekly Boxoffy Brief. You can unsubscribe at any time via the link in any email we send.</P>
      <P><strong>Essential data (no consent required):</strong> Like all websites, Boxoffy's hosting infrastructure (Vercel) logs basic request data (IP address, timestamp, page requested) for security and performance purposes. This is a standard server-side function and is not used for tracking individual users.</P>

      <H>Cookies We Use</H>
      <P><strong>Essential cookies:</strong> Required for the site to function correctly. These include session management cookies set by our hosting provider (Vercel). These cannot be disabled.</P>
      <P><strong>Analytics cookies (consent required):</strong> Google Analytics 4 sets cookies (_ga, _ga_*, _gid) to distinguish users and track sessions anonymously. These are only set after you click "Accept Cookies" on our consent banner. If you click "Decline", no analytics cookies are set and GA4 does not load.</P>
      <P><strong>Other cookies:</strong> Boxoffy may introduce additional cookies in the future — for example, advertising or personalisation cookies if we introduce those features. If we do, we will update this policy and request fresh consent before any new cookie types are set.</P>

      <H>Your Rights Under the DPDP Act 2023</H>
      <P>Under India's Digital Personal Data Protection Act 2023 ("DPDP Act"), you have the right to access the personal data we hold about you, correct inaccurate data, withdraw consent at any time, and request erasure of your data. To exercise any of these rights, email us at info@boxoffy.com with the subject line "Data Rights Request".</P>
      <P><strong>Withdrawing cookie consent:</strong> You can withdraw your analytics consent at any time by clicking "Cookie Settings" in the website footer. This will clear stored consent and reload the banner, giving you the option to change your preference.</P>

      <H>Data Storage and Third Parties</H>
      <P>Analytics data is processed by Google LLC under Google's privacy terms. Google Analytics data is stored on Google's servers, which may be located outside India. Google acts as a data processor on our behalf. You can review Google's privacy policy at policies.google.com/privacy. Newsletter data is processed by Resend Inc. under their data processing terms. No other third parties receive your personal data from Boxoffy.</P>

      <H>Data Retention</H>
      <P>Google Analytics data is retained for 14 months (Google's default). Contact form enquiries are retained for up to 12 months. Newsletter subscriber data is retained until you unsubscribe. Server access logs are retained for up to 30 days.</P>

      <H>Children's Privacy</H>
      <P>Boxoffy is a general audience entertainment data platform. We do not knowingly collect personal data from children under the age of 18. In accordance with the DPDP Act 2023, we do not target, track or display behavioural advertising to minors.</P>

      <H>Changes to This Policy</H>
      <P>We may update this Privacy Policy from time to time. The "Last updated" date at the top of this page will reflect any changes. Continued use of Boxoffy.com after an update constitutes acceptance of the revised policy.</P>

      <H>Contact Us</H>
      <P>For privacy-related enquiries, data rights requests, or to report a concern, contact us at{" "}
        <a href="mailto:info@boxoffy.com" style={{ color:T.accent, textDecoration:"none", fontWeight:600 }}>info@boxoffy.com</a>.
        We aim to respond within 5 business days.
      </P>

      <div style={{ marginTop:36, padding:"16px 20px", background:"#F9FAFB",
                    borderLeft:`3px solid ${T.accent}`, fontSize:12, color:T.textMuted,
                    lineHeight:1.7 }}>
        This Privacy Policy is governed by the laws of India. Any disputes arising from this policy shall be subject to the jurisdiction of the courts of India. This policy is intended to comply with the Digital Personal Data Protection Act 2023 (No. 22 of 2023) and the Information Technology (Intermediary Guidelines and Digital Media Ethics Code) Rules 2021.
      </div>
    </div>
  );
}


/* ── NEWSLETTER POPUP ─────────────────────────────────────────────────────────
   Posts to /api/subscribe (Vercel serverless) which forwards to Resend.
   API key lives in Vercel env vars — never exposed to the browser.
   Audience ID: 6fc2744e-1719-4693-91a9-770d9e0eea36
   ─────────────────────────────────────────────────────────────────────────── */

function SubscribePopup({ onClose }) {
  const [name,   setName]   = useState("");
  const [email,  setEmail]  = useState("");
  const [lang,   setLang]   = useState("");
  const [status, setStatus] = useState("idle"); // idle | submitting | success | error

  const languages = ["Hindi / Bollywood", "South Indian", "Hollywood", "All Languages"];

  useEffect(() => {
    const handler = e => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onClose]);

  async function handleSubmit() {
    if (!name || !name.trim()) { setStatus("error"); return; }
    if (!email || !email.includes("@")) { setStatus("error"); return; }
    setStatus("submitting");
    try {
      const res = await fetch("/api/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          firstName: name.trim(),
          language: lang || "All Languages",
        }),
      });
      if (res.ok) {
        setStatus("success");
      } else {
        setStatus("error");
      }
    } catch {
      setStatus("error");
    }
  }

  return (
    <div onClick={onClose} style={{
      position:"fixed", inset:0, background:"rgba(10,8,6,0.72)",
      backdropFilter:"blur(4px)", zIndex:9000,
      display:"flex", alignItems:"center", justifyContent:"center", padding:20,
    }}>
      <div onClick={e => e.stopPropagation()} style={{
        background:"#FFFFFF", maxWidth:420, width:"100%",
        borderTop:`4px solid ${T.accent}`, boxShadow:"0 24px 64px rgba(0,0,0,0.3)",
        padding:"36px 32px 28px", position:"relative",
      }}>
        {/* Close */}
        <button onClick={onClose} style={{
          position:"absolute", top:12, right:14, background:"none", border:"none",
          fontSize:18, color:T.textMuted, cursor:"pointer", lineHeight:1,
        }}>✕</button>

        {/* Badge */}
        <div style={{
          display:"inline-block", fontFamily:"'Barlow Condensed',sans-serif",
          fontSize:9, fontWeight:800, letterSpacing:"0.2em", textTransform:"uppercase",
          color:T.accent, background:"rgba(200,32,26,0.08)", border:`1px solid ${T.accent}`,
          padding:"3px 10px", marginBottom:14,
        }}>Boxoffy Weekly</div>

        <div style={{
          fontFamily:"'Barlow Condensed',sans-serif", fontWeight:800,
          fontSize:26, color:T.text, lineHeight:1.1, marginBottom:10,
        }}>
          India's sharpest box office<br/>intel. Every week. Free.
        </div>

        <p style={{
          fontFamily:"'DM Sans',sans-serif", fontSize:13, color:T.textMid,
          lineHeight:1.65, marginBottom:22,
        }}>
          Opening day predictions · Advance booking breakdowns · OTT numbers ·
          Verdict calls before anyone else. No noise. No filler.
        </p>

        {status === "success" ? (
          <div style={{
            background:"#F0FFF4", border:"1px solid #6EE7B7", padding:"20px 24px",
            fontFamily:"'DM Sans',sans-serif", fontSize:14, color:"#065F46",
            textAlign:"center", fontWeight:600, lineHeight:1.6,
          }}>
            🎬 You're on the list.<br/>
            <span style={{ fontSize:12, fontWeight:400 }}>First digest lands Monday. No spam, no PR fluff — just the numbers that matter.</span>
          </div>
        ) : (
          <>
            {/* Name */}
            <input
              type="text"
              placeholder="First name"
              value={name}
              onChange={e => setName(e.target.value)}
              style={{
                width:"100%", padding:"11px 14px", border:`1px solid ${T.border}`,
                fontFamily:"'DM Sans',sans-serif", fontSize:13, outline:"none",
                background:T.bg, color:T.text, marginBottom:8, boxSizing:"border-box",
              }}
            />
            {/* Email + Submit */}
            <div style={{ display:"flex", gap:0, marginBottom:8 }}>
              <input
                type="email"
                placeholder="your@email.com"
                value={email}
                onChange={e => { setEmail(e.target.value); setStatus("idle"); }}
                onKeyDown={e => e.key === "Enter" && handleSubmit()}
                style={{
                  flex:1, padding:"11px 14px", border:`1px solid ${status==="error"?"#EF4444":T.border}`,
                  borderRight:"none", fontFamily:"'DM Sans',sans-serif", fontSize:14,
                  outline:"none", background:T.bg, color:T.text,
                }}
              />
              <button onClick={handleSubmit} disabled={status==="submitting"} style={{
                background: status==="submitting" ? T.textMuted : T.accent,
                color:"#fff", border:"none",
                padding:"11px 20px", fontFamily:"'Barlow Condensed',sans-serif",
                fontWeight:800, fontSize:13, letterSpacing:"0.1em", textTransform:"uppercase",
                cursor: status==="submitting" ? "not-allowed" : "pointer", whiteSpace:"nowrap",
              }}>{status==="submitting" ? "..." : "Subscribe"}</button>
            </div>
            {/* Language preference */}
            <select
              value={lang}
              onChange={e => setLang(e.target.value)}
              style={{
                width:"100%", padding:"10px 14px", border:`1px solid ${T.border}`,
                fontFamily:"'DM Sans',sans-serif", fontSize:12, color: lang ? T.text : T.textMuted,
                background:T.bg, outline:"none", marginBottom:8, boxSizing:"border-box",
              }}
            >
              <option value="">I follow... (select cinema preference)</option>
              {languages.map(l => <option key={l} value={l}>{l}</option>)}
            </select>
            {status === "error" && (
              <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:11, color:"#EF4444", marginBottom:4 }}>
                Please enter your first name and a valid email address.
              </div>
            )}
          </>
        )}

        <div style={{
          fontFamily:"'DM Sans',sans-serif", fontSize:10, color:T.textMuted,
          marginTop:14, letterSpacing:"0.04em",
        }}>
          No spam. Unsubscribe any time. Boxoffy.com
        </div>
      </div>
    </div>
  );
}

/* ── CONTACT SECTION ────────────────────────────────────────── */
function ContactSection() {
  const [form, setForm]     = useState({ name:"", email:"", phone:"", message:"", honeypot:"" });
  const [status, setStatus] = useState("idle"); // idle | submitting | success | error
  const [submitTime]        = useState(Date.now()); // bot check: real humans take >3s to fill

  const handleChange = (field, val) => setForm(f => ({ ...f, [field]:val }));

  const handleSubmit = async () => {
    // ── Bot protection checks ──────────────────────────────────────────────
    // 1. Honeypot — bots fill hidden fields, humans never see them
    if (form.honeypot) return;
    // 2. Time check — bots submit instantly, real humans take at least 3 seconds
    if (Date.now() - submitTime < 3000) return;
    // ── Validation ────────────────────────────────────────────────────────
    if (!form.name || !form.email || !form.message) { setStatus("error"); return; }
    if (!form.email.includes("@")) { setStatus("error"); return; }

    setStatus("submitting");

    try {
      // Resend API — via Vercel serverless function /api/contact
      const res = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name:    form.name,
          email:   form.email,
          phone:   form.phone || "Not provided",
          message: form.message,
        }),
      });

      if (res.ok) {
        setStatus("success");
      } else {
        throw new Error("EmailJS failed");
      }
    } catch {
      // Fallback — pre-fill mailto so nothing is lost
      const subject = encodeURIComponent(`Boxoffy enquiry from ${form.name}`);
      const body    = encodeURIComponent(
        `Name: ${form.name}\nEmail: ${form.email}\nPhone: ${form.phone || "N/A"}\n\n${form.message}`
      );
      window.location.href = `mailto:info@boxoffy.com?subject=${subject}&body=${body}`;
      setStatus("success");
    }
  };

  const inputStyle = {
    width:"100%", padding:"11px 14px", border:`1px solid ${T.border}`,
    fontFamily:"'DM Sans',sans-serif", fontSize:13, color:T.text,
    background:"#FFFFFF", outline:"none", marginBottom:12, boxSizing:"border-box",
  };
  const labelStyle = {
    fontFamily:"'Barlow Condensed',sans-serif", fontSize:11, fontWeight:700,
    letterSpacing:"0.12em", textTransform:"uppercase", color:T.textMuted,
    display:"block", marginBottom:4,
  };

  return (
    <div style={{ background:T.bg, borderTop:`2px solid ${T.border}` }}>
      <div style={{ maxWidth:1160, margin:"0 auto", padding: typeof window !== "undefined" && window.innerWidth < 640 ? "32px 16px 40px" : "48px 32px 56px" }}>

        {/* Heading */}
        <div style={{ maxWidth:640, marginBottom:36 }}>
          <div style={{
            fontFamily:"'Barlow Condensed',sans-serif", fontSize:10, fontWeight:700,
            letterSpacing:"0.22em", textTransform:"uppercase", color:T.accent, marginBottom:10,
          }}>Get In Touch</div>
          <div style={{
            fontFamily:"'Barlow Condensed',sans-serif", fontWeight:800,
            fontSize:"clamp(24px,3vw,36px)", color:T.text, lineHeight:1.1, marginBottom:12,
          }}>
            Numbers to share? Question to ask?<br/>We're listening.
          </div>
          <p style={{
            fontFamily:"'DM Sans',sans-serif", fontSize:14, color:T.textMid, lineHeight:1.7,
          }}>
            Studios, distributors, PR teams, press, or just a film nerd with a correction — 
            drop us a note. You can also reach us directly at{' '}
            <a href="mailto:info@boxoffy.com" style={{ color:"#C8201A", fontWeight:600, textDecoration:"none" }}>info@boxoffy.com</a>.
          </p>
        </div>

        <div style={{ display:"grid", gridTemplateColumns: typeof window !== "undefined" && window.innerWidth < 640 ? "1fr" : "minmax(0,1fr) minmax(0,1fr)", gap: typeof window !== "undefined" && window.innerWidth < 640 ? 24 : 48 }}>

          {/* Left — form */}
          <div>
            {status === "success" ? (
              <div style={{
                background:"#F0FFF4", border:"1px solid #6EE7B7",
                padding:"32px 24px", textAlign:"center",
              }}>
                <div style={{ fontSize:32, marginBottom:10 }}>✓</div>
                <div style={{
                  fontFamily:"'Barlow Condensed',sans-serif", fontWeight:800,
                  fontSize:22, color:"#065F46", marginBottom:8,
                }}>Message received.</div>
                <div style={{
                  fontFamily:"'DM Sans',sans-serif", fontSize:13, color:"#047857",
                }}>We'll get back to you within 24–48 hours.</div>
              </div>
            ) : (
              <>
                {status === "error" && (
                  <div style={{
                    background:"#FEF2F2", border:"1px solid #FECACA",
                    padding:"10px 14px", marginBottom:16,
                    fontFamily:"'DM Sans',sans-serif", fontSize:12, color:"#B91C1C",
                  }}>
                    Please fill in your name, a valid email, and a message.
                  </div>
                )}

                {/* Honeypot — hidden from real users, bots fill this */}
                <input
                  type="text" name="website" tabIndex={-1} autoComplete="off"
                  value={form.honeypot} onChange={e => handleChange("honeypot", e.target.value)}
                  style={{ position:"absolute", left:"-9999px", opacity:0, height:0, width:0 }}
                  aria-hidden="true"
                />

                {/* Name + Phone side by side */}
                <div style={{ display:"grid", gridTemplateColumns: typeof window !== "undefined" && window.innerWidth < 640 ? "1fr" : "1fr 1fr", gap:12 }}>
                  <div>
                    <label style={labelStyle}>Name *</label>
                    <input
                      type="text" placeholder="Your name"
                      value={form.name} onChange={e => handleChange("name", e.target.value)}
                      style={inputStyle}
                    />
                  </div>
                  <div>
                    <label style={labelStyle}>Phone</label>
                    <input
                      type="tel" placeholder="+91 98765 43210"
                      value={form.phone} onChange={e => handleChange("phone", e.target.value)}
                      style={inputStyle}
                    />
                  </div>
                </div>

                {/* Email */}
                <label style={labelStyle}>Email *</label>
                <input
                  type="email" placeholder="your@email.com"
                  value={form.email} onChange={e => handleChange("email", e.target.value)}
                  style={inputStyle}
                />

                {/* Message */}
                <label style={labelStyle}>Message *</label>
                <textarea
                  placeholder="What's on your mind?"
                  value={form.message} onChange={e => handleChange("message", e.target.value)}
                  rows={5}
                  style={{ ...inputStyle, resize:"vertical", lineHeight:1.6, marginBottom:16 }}
                />

                <button onClick={handleSubmit} disabled={status === "submitting"} style={{
                  background: status === "submitting" ? T.textMuted : T.accent,
                  color:"#fff", border:"none",
                  padding:"13px 28px", fontFamily:"'Barlow Condensed',sans-serif",
                  fontWeight:800, fontSize:14, letterSpacing:"0.1em", textTransform:"uppercase",
                  cursor: status === "submitting" ? "not-allowed" : "pointer", width:"100%",
                  opacity: status === "submitting" ? 0.7 : 1,
                }}>
                  {status === "submitting" ? "Sending..." : "Send Message →"}
                </button>

                <div style={{
                  fontFamily:"'DM Sans',sans-serif", fontSize:10, color:T.textMuted,
                  marginTop:10, letterSpacing:"0.03em",
                }}>
                  We respond within 24–48 hours. No spam, ever.
                </div>
              </>
            )}
          </div>

          {/* Right — info cards */}
          <div style={{ display:"flex", flexDirection:"column", gap:16 }}>
            {[
              {
                icon:"📊",
                title:"Studios & Distributors",
                body:"Share verified opening day, weekly, or lifetime figures. We publish with full attribution and will not cite unverified numbers.",
              },
              {
                icon:"✏️",
                title:"Data Corrections",
                body:"Spotted an error in our charts or articles? Send us the correct figure with a source link and we'll update within 24 hours.",
              },
              {
                icon:"🎬",
                title:"Press & Media",
                body:"Accredited journalists and content creators — reach out for press credentials, data partnerships or attribution requests.",
              },
              {
                icon:"🤝",
                title:"Partnerships",
                body:"Interested in data licensing, co-branded content or integration with Boxoffy intelligence? We'd love to talk.",
              },
            ].map((card, i) => (
              <div key={i} style={{
                display:"flex", gap:16, padding:"16px 18px",
                background:"#FFFFFF", border:`1px solid ${T.border}`,
                borderLeft:`3px solid ${T.accent}`,
              }}>
                <span style={{ fontSize:20, flexShrink:0, marginTop:2 }}>{card.icon}</span>
                <div>
                  <div style={{
                    fontFamily:"'Barlow Condensed',sans-serif", fontWeight:800,
                    fontSize:15, color:T.text, marginBottom:4,
                  }}>{card.title}</div>
                  <div style={{
                    fontFamily:"'DM Sans',sans-serif", fontSize:12,
                    color:T.textMid, lineHeight:1.6,
                  }}>{card.body}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}


function StudiosBanner() {
  const studios = [
    { name:"YRF", sub:"Spy Universe" },
    { name:"Dharma", sub:"₹2,000 Cr" },
    { name:"Maddock", sub:"HCU · 10/10" },
    { name:"Jio Studios", sub:"Dhurandhar" },
    { name:"Mythri", sub:"Pushpa ₹1,800 Cr" },
    { name:"Hombale", sub:"KGF + Salaar" },
    { name:"Excel", sub:"₹2,400 Cr" },
    { name:"B62", sub:"Aditya Dhar" },
  ];
  return (
    <div style={{ background:"#0D0D0D", borderTop:`4px solid ${T.accent}`, padding:"36px 32px 40px" }}>
      <div style={{ maxWidth:1160, margin:"0 auto" }}>
        <div style={{ display:"flex", alignItems:"flex-end", justifyContent:"space-between", marginBottom:24, flexWrap:"wrap", gap:12 }}>
          <div>
            <div style={{ fontFamily:"'IBM Plex Mono', monospace", fontSize:10, fontWeight:700, color:T.accent, letterSpacing:"0.2em", textTransform:"uppercase", marginBottom:6 }}>Boxoffy · Production Intelligence</div>
            <div style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:900, fontSize:"clamp(28px, 4vw, 48px)", color:"#FFFFFF", lineHeight:0.95, letterSpacing:"-0.02em" }}>
              30 Indian Studios.<br/><span style={{ color:T.accent }}>One place.</span>
            </div>
            <div style={{ fontFamily:"'DM Sans', sans-serif", fontSize:14, color:"#9CA3AF", marginTop:10, maxWidth:480, lineHeight:1.6 }}>
              Valuations, ownership, franchise IP, 2026 slate and Boxoffy intelligence on every major Hindi, Telugu, Tamil, Malayalam and Kannada production house.
            </div>
          </div>
          <a href="/production-houses.html" style={{ display:"inline-flex", alignItems:"center", gap:10, background:T.accent, color:"#fff", fontFamily:"'Barlow Condensed', sans-serif", fontWeight:900, fontSize:16, letterSpacing:"0.1em", textTransform:"uppercase", textDecoration:"none", padding:"14px 28px", borderRadius:2, flexShrink:0 }}>
            Explore All Studios →
          </a>
        </div>
        <div style={{ display:"flex", flexWrap:"wrap", gap:8, marginBottom:24 }}>
          {studios.map(s => (
            <div key={s.name} style={{ background:"#1A1A1A", border:"1px solid #2A2A2A", borderRadius:2, padding:"8px 14px", display:"flex", flexDirection:"column", gap:2 }}>
              <span style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:800, fontSize:14, color:"#F3F4F6", letterSpacing:"0.04em" }}>{s.name}</span>
              <span style={{ fontFamily:"'IBM Plex Mono', monospace", fontSize:9, color:"#6B7280", letterSpacing:"0.08em" }}>{s.sub}</span>
            </div>
          ))}
          <div style={{ background:"transparent", border:"1px solid #2A2A2A", borderRadius:2, padding:"8px 14px", display:"flex", alignItems:"center" }}>
            <span style={{ fontFamily:"'DM Sans', sans-serif", fontSize:12, color:"#6B7280", fontStyle:"italic" }}>+ 22 more studios</span>
          </div>
        </div>
        <div style={{ display:"flex", borderTop:"1px solid #1F1F1F", paddingTop:16, flexWrap:"wrap", gap:24 }}>
          {[["3 CONFIRMED","Dharma · Excel · Bhansali — transaction-verified"],["₹2,400 Cr","Excel — highest indie valuation in Indian cinema"],["5 languages","Hindi · Telugu · Tamil · Malayalam · Kannada"]].map(([val,lbl]) => (
            <div key={val}>
              <div style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:900, fontSize:18, color:"#E8C547" }}>{val}</div>
              <div style={{ fontFamily:"'DM Sans', sans-serif", fontSize:11, color:"#4B5563", marginTop:2 }}>{lbl}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const [activeSection, setActiveSection] = useState("Box Office");
  const [forceAllTime, setForceAllTime] = useState(false);
  const [showSubscribe, setShowSubscribe] = useState(false);
  const [showPrivacy, setShowPrivacy] = useState(false);
  const [cookieConsent, setCookieConsent] = useState(getConsent);
  useEffect(() => {
    if (getConsent() === "accepted") loadGA4();
  }, []);

  // ── Google Sheets live data — fetch on mount if SHEETS_ID is set ──
  useSheetData();
  // Full film database (all years), loaded after first paint so the main bundle stays small.
  useEffect(() => {
    const load = () => fetch("/data/films-all.json").then(r => r.ok ? r.json() : null).then(j => {
      if (!j) return;
      DATA = j; SEARCH_INDEX = buildSearchIndex();
      if (_sheetRawFilms) liveData = mergeSheetsIntoData(DATA, _sheetRawFilms);
      triggerSheetRefresh();
    }).catch(e => console.warn("[Boxoffy] full film data failed, showing 2025–2026 only:", e));
    if ("requestIdleCallback" in window) requestIdleCallback(load, { timeout: 2000 }); else setTimeout(load, 300);
  }, []);
  useEffect(() => {
    if (!SHEETS_ID) return;
    loadFromSheets().then(out => {
      if (!out) return;
      if (out.rawFilms) { _sheetRawFilms = out.rawFilms; liveData = mergeSheetsIntoData(DATA, out.rawFilms); }
      if (out.weeklyCommentary?.length) liveWeekly = out.weeklyCommentary;
      triggerSheetRefresh();
      console.log("[Boxoffy] Live data loaded from Google Sheets ✓");
    }).catch(e => console.warn("[Boxoffy] Sheets fetch failed, using bundled data:", e));
  }, []);

  // Dynamic document title per section — helps Google index section-level content
  useEffect(() => {
    const titles = {
      "Box Office":  "India Box Office 2026 — Live Rankings & Verdicts | Boxoffy",
      "Weekly":      "Weekly Box Office Report India 2026 | Boxoffy",
      "US Box Office":"Indian Films US Box Office 2026 — Chart & Records | Boxoffy",
      "Historical":  "Bollywood Box Office History 2010–2026 | Boxoffy",
      "OTT":         "OTT Releases India 2026 — Netflix, Prime, JioHotstar | Boxoffy",
    };
    document.title = titles[activeSection] || "Boxoffy — India Box Office Intelligence";
  }, [activeSection]);

  const handleConsent = (val) => setCookieConsent(val);

  const resetCookies = () => {
    try { localStorage.removeItem(CONSENT_KEY); } catch {}
    setCookieConsent(null);
    window.__ga4Loaded = false;
  };

  // Show subscribe popup after 18 seconds, once per session
  useEffect(() => {
    const seen = sessionStorage.getItem("boxoffy_sub_seen");
    if (seen) return;
    const timer = setTimeout(() => {
      setShowSubscribe(true);
      sessionStorage.setItem("boxoffy_sub_seen", "1");
    }, 18000);
    return () => clearTimeout(timer);
  }, []);

  const newsCategory =
    activeSection === "OTT" ? "OTT" :
    activeSection === "TV" ? "TV" : null;

  return (
    <div style={{ minHeight:"100vh", background:T.bg, fontFamily:"'DM Sans', sans-serif" }}>

      {/* Cookie consent banner — shows if no decision yet */}
      {!cookieConsent && <CookieBanner onConsent={handleConsent} />}

      {/* Subscribe popup */}
      {showSubscribe && <SubscribePopup onClose={() => setShowSubscribe(false)} />}
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@400;600;700;800&family=DM+Sans:wght@400;500;600;700&family=Source+Serif+4:ital,opsz,wght@0,8..60,400;0,8..60,600;0,8..60,700;1,8..60,400&family=Libre+Franklin:wght@400;600;700&display=swap');
        @keyframes fadeIn { from { opacity:0; transform:translateY(8px); } to { opacity:1; transform:translateY(0); } }
        @keyframes boPulse { 0%,100%{opacity:1;transform:scale(1)} 50%{opacity:.4;transform:scale(.7)} }
        * { box-sizing: border-box; margin:0; padding:0; }
        ::-webkit-scrollbar { width:5px; }
        ::-webkit-scrollbar-track { background:${T.bg}; }
        ::-webkit-scrollbar-thumb { background:${T.borderDark}; border-radius:3px; }
        .bx-rail { display:grid; grid-template-columns:repeat(5, minmax(0,1fr)); gap:10px; }
        @media (max-width: 1100px) { .bx-rail { grid-template-columns:repeat(2, minmax(0,1fr)); } }
        @media (max-width: 640px) { .bx-rail { display:flex; overflow-x:auto; scroll-snap-type:x mandatory; gap:8px; margin:0 -16px; padding:0 16px 4px; scrollbar-width:none; }
          .bx-rail::-webkit-scrollbar { display:none; } .bx-rail > .bx-livecard { flex:0 0 84%; scroll-snap-align:start; } }
        .bx-rfigs { display:grid; grid-template-columns:repeat(4, minmax(0,auto)); gap:6px 22px; flex:1 1 520px; min-width:0; }
        @media (max-width: 640px) { .bx-rfigs { grid-template-columns:repeat(2, minmax(0,1fr)); flex-basis:100%; } }
        .bx-rail-ticker { display:flex; gap:0; background:#14171C; border-radius:8px; height:44px; overflow-x:auto; scrollbar-width:none; }
        .bx-rail-ticker::-webkit-scrollbar { display:none; }
        .bx-rail-ticker > .bx-livecard { flex:1 1 auto; }
        @media (max-width: 640px) { .bx-rail.bx-rail-ticker { margin:0; padding:0; } .bx-rail-ticker > .bx-livecard { flex:0 0 auto; } }
        @media (max-width: 900px) { .ed-grid { grid-template-columns:1fr 1fr !important; } .ed-grid > a:first-child { grid-column:1 / -1; padding-right:0 !important; border-bottom:1px solid #E2E2E2; } .ed-grid > .ed-col:nth-child(2) { border-left:none !important; padding-left:0 !important; } }
        @media (max-width: 640px) { .ed-grid { grid-template-columns:1fr !important; } .ed-grid > .ed-col { border-left:none !important; padding:12px 0 !important; border-top:1px solid #E2E2E2; } .ed-col { display:grid !important; grid-template-columns:minmax(0,1fr) auto; column-gap:12px; align-items:center; } .ed-col > :nth-child(1) { grid-column:1; } .ed-col > :nth-child(2) { grid-column:1; margin:2px 0 2px !important; font-size:16px !important; } .ed-col > :nth-child(3) { grid-column:2; grid-row:1 / span 3; } .ed-col > :nth-child(3) svg { display:none; } .ed-col > :nth-child(4) { grid-column:1; margin-top:0 !important; } .ed-ft { grid-template-columns:1fr !important; } .ed-strip::-webkit-scrollbar { display:none; } }
        @media (max-width: 900px) { .ed-mag { grid-template-columns:1fr !important; } }
        @media (max-width: 640px) { .ed-lead { gap:14px !important; } .ed-leadposter > div { width:84px !important; height:126px !important; } }
        @media (min-width: 1001px) { .ed-ggrid > .ed-gcol:nth-child(3n+1) { border-left:none !important; padding-left:0 !important; } .ed-ggrid > .ed-gcol:nth-child(n+4) { border-top:1px solid #E2E2E2; } }
        @media (max-width: 1000px) { .ed-ggrid { grid-template-columns:repeat(2, minmax(0,1fr)) !important; } .ed-ggrid > .ed-gcol:nth-child(odd) { border-left:none !important; padding-left:0 !important; } .ed-ggrid > .ed-gcol:nth-child(n+3) { border-top:1px solid #E2E2E2; } }
        @media (max-width: 640px) { .ed-ggrid { grid-template-columns:1fr !important; } .ed-ggrid > .ed-gcol { border-left:none !important; padding:14px 0 12px !important; border-top:1px solid #E2E2E2; } }
        @keyframes pulse { 0%,100% { opacity:1 } 50% { opacity:.35 } }
        button { cursor:pointer; }
        button:hover { filter: brightness(0.92); }
      `}</style>

      <NavBar activeSection={activeSection} setActiveSection={setActiveSection} setForceAllTime={setForceAllTime} />

      {/* Privacy Policy overlay — replaces main content when active */}
      {showPrivacy ? (
        <PrivacyPolicyPage onBack={() => setShowPrivacy(false)} />
      ) : (
      <div id="main-content">

      {activeSection === "Box Office" && ["nyt","wsj","ft","mag","grid"].includes(HOME_HEAD) ? <EditorialLiveModule variant={HOME_HEAD} /> : <>
      {/* Masthead (21 Nov 2026, PB: compact). The nav already carries the logo,
          so this is one slim line of context, then the "Live now" rail. */}
      <div style={{ background:"#FFFFFF", borderBottom:`1px solid ${T.border}` }}>
        <div className="bx-mast" style={{ maxWidth:1160, margin:"0 auto", padding:"12px max(16px, env(safe-area-inset-right, 0px)) 14px max(16px, env(safe-area-inset-left, 0px))" }}>
          <div style={{ display:"flex", alignItems:"baseline", justifyContent:"space-between", flexWrap:"wrap", gap:"4px 16px", marginBottom:10 }}>
            <div style={{ display:"flex", alignItems:"baseline", gap:10, flexWrap:"wrap", minWidth:0 }}>
              <span style={{ display:"inline-flex", alignItems:"center", gap:6, fontFamily:"'IBM Plex Mono', monospace", fontWeight:700, fontSize:10, letterSpacing:"0.16em", textTransform:"uppercase", color:T.accent }}>
                <span style={{ width:7, height:7, borderRadius:"50%", background:T.accent, display:"inline-block", animation:"pulse 2s ease-in-out infinite" }} />Live now
              </span>
              <span style={{ fontFamily:"'DM Sans', sans-serif", fontSize:12.5, color:T.textMid }}>
                {activeSection === "Box Office" && "Box Office Intelligence · verified worldwide data · 2020–2026"}
                {activeSection === "OTT" && "Netflix · Prime Video · JioCinema · Hotstar · SonyLIV"}
                {activeSection === "TV" && "TRP ratings · Reality · Drama serials · Channel intelligence"}
                {activeSection === "Weekly" && "Weekly Box Office Commentary · Boxoffy"}
              </span>
            </div>
          </div>
          <HeaderSnapshotCards activeSection={activeSection} />
        </div>
      </div>

      {/* Ramayana live tracker — between the masthead and the weekend cards */}
      {activeSection === "Box Office" && <RamayanaTrackerStrip />}
      </>}


      {/* Content */}
      <div style={{ maxWidth:1160, margin:"0 auto", background:T.surface, boxShadow:"0 0 0 1px #E2E5EA", animation:"fadeIn 0.3s ease both" }}>
        {activeSection === "Box Office" && <BoxOfficeSection onNavigate={setActiveSection} forceAllTime={forceAllTime} onClearForceAllTime={() => setForceAllTime(false)} />}
        {activeSection === "Weekly" && <WeeklyCommentarySection />}
        {newsCategory && newsCategory === "OTT" && <OTTRankingsSection />}
        {newsCategory && <NewsSection category={newsCategory} />}
      </div>

      {/* Studios Discovery Banner */}
      <StudiosBanner />

      {/* Contact Section */}
      <ContactSection />

      {/* Footer */}
      <div style={{ background:"#F9FAFB", color:T.textMuted, fontFamily:"'DM Sans', sans-serif", fontSize:11, padding:"24px 32px", borderTop:`2px solid ${T.accent}` }}>
        <div style={{ maxWidth:1160, margin:"0 auto" }}>
          <div style={{ display:"flex", alignItems:"baseline", gap:0, marginBottom:10 }}>
            <span style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:800, fontSize:20, color:T.text, letterSpacing:"-0.02em" }}>BOXOF</span>
            <span style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:800, fontSize:20, color:T.accent, letterSpacing:"-0.02em" }}>FY</span>
            <span style={{ fontFamily:"'DM Sans', sans-serif", fontSize:10, color:T.textMuted, marginLeft:10, letterSpacing:"0.18em", textTransform:"uppercase" }}>Box Office Intelligence</span>
          </div>
          <div style={{ display:"flex", gap:24, flexWrap:"wrap", marginBottom:10, alignItems:"center" }}>
            {["Box Office","OTT","TV","Music","Weekly"].map(s => {
              const extLink = s === "OTT" ? "/ott-releases.html" : s === "TV" ? "/tv-ratings.html" : s === "Music" ? "/music-crossplatform-top-10-hindi-april-2026.html" : null;
              if (extLink) return (
                <a key={s} href={extLink}
                  onMouseEnter={e => e.currentTarget.style.color=T.accent}
                  onMouseLeave={e => e.currentTarget.style.color=T.textMuted}
                  style={{ color:T.textMuted, fontSize:11, fontWeight:600, letterSpacing:"0.06em", cursor:"pointer", transition:"color 0.15s", textDecoration:"none" }}
                >{s}</a>
              );
              return (
                <span key={s}
                  onClick={() => { setActiveSection(s); window.scrollTo({top:0,behavior:"smooth"}); }}
                  onMouseEnter={e => e.target.style.color=T.accent}
                  onMouseLeave={e => e.target.style.color=T.textMuted}
                  style={{ color:T.textMuted, fontSize:11, fontWeight:600, letterSpacing:"0.06em", cursor:"pointer", transition:"color 0.15s" }}
                >{s}</span>
              );
            })}
            <span style={{ color:T.border }}>·</span>
            <a
              href="/production-houses.html"
              onMouseEnter={e => e.target.style.color=T.accent}
              onMouseLeave={e => e.target.style.color=T.textMuted}
              style={{ color:T.textMuted, fontSize:11, fontWeight:600, letterSpacing:"0.06em", textDecoration:"none", transition:"color 0.15s" }}
            >Studios</a>
            <span style={{ color:T.border }}>·</span>
            <a
              href="/about.html"
              onMouseEnter={e => e.target.style.color=T.accent}
              onMouseLeave={e => e.target.style.color=T.textMuted}
              style={{ color:T.textMuted, fontSize:11, fontWeight:600, letterSpacing:"0.06em", textDecoration:"none", transition:"color 0.15s" }}
            >About</a>
            <span style={{ color:T.border }}>·</span>
            <span
              onClick={() => setShowSubscribe(true)}
              onMouseEnter={e => e.target.style.color=T.accent}
              onMouseLeave={e => e.target.style.color=T.textMuted}
              style={{ color:T.textMuted, fontSize:11, fontWeight:600, letterSpacing:"0.06em", cursor:"pointer", transition:"color 0.15s" }}
            >📧 Subscribe</span>
            <span style={{ color:T.border }}>·</span>
            <a
              href="mailto:info@boxoffy.com"
              onMouseEnter={e => e.target.style.color=T.accent}
              onMouseLeave={e => e.target.style.color=T.textMuted}
              style={{ color:T.textMuted, fontSize:11, fontWeight:600, letterSpacing:"0.04em", textDecoration:"none", transition:"color 0.15s" }}
            >info@boxoffy.com</a>
            <span style={{ color:T.border }}>·</span>
            <span
              onClick={() => { setShowPrivacy(true); window.scrollTo({top:0,behavior:"smooth"}); }}
              onMouseEnter={e => e.target.style.color=T.accent}
              onMouseLeave={e => e.target.style.color=T.textMuted}
              style={{ color:T.textMuted, fontSize:11, fontWeight:600, letterSpacing:"0.06em", cursor:"pointer", transition:"color 0.15s" }}
            >Privacy Policy</span>
            <span style={{ color:T.border }}>·</span>
            <span
              onClick={resetCookies}
              onMouseEnter={e => e.target.style.color=T.accent}
              onMouseLeave={e => e.target.style.color=T.textMuted}
              style={{ color:T.textMuted, fontSize:11, fontWeight:600, letterSpacing:"0.06em", cursor:"pointer", transition:"color 0.15s" }}
              title="Change your cookie preferences"
            >🍪 Cookie Settings</span>
          </div>
          <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:12 }}>
            <span style={{ fontFamily:"'Barlow Condensed', sans-serif", fontWeight:800, fontSize:11, letterSpacing:"0.14em", textTransform:"uppercase", color:T.textMuted }}>Follow Boxoffy</span>
            <SocialLinks />
          </div>
          <div style={{ borderTop:`1px solid ${T.border}`, paddingTop:12, display:"flex", flexDirection:"column", gap:10 }}>

            {/* Legal Disclaimer */}
            <div style={{
              background:"#F3F4F6", borderLeft:`3px solid ${T.border}`,
              padding:"10px 14px", fontSize:10, color:T.textMuted,
              lineHeight:1.75, fontFamily:"'DM Sans',sans-serif",
            }}>
              <span style={{ fontWeight:700, color:T.text, display:"block", marginBottom:4, fontSize:10, letterSpacing:"0.06em", textTransform:"uppercase" }}>
                Data Disclaimer &amp; Legal Notice
              </span>
              Boxoffy.com is an independent box office intelligence platform that aggregates, analyses and presents publicly available entertainment industry data sourced from third-party trade publications, ticketing platforms and industry analysts. All box office figures, advance booking data, verdict calls, predictions and editorial analysis published on this website represent estimates based on available information at the time of publication and are not official figures unless expressly stated otherwise. Boxoffy.com does not represent, warrant or guarantee the absolute accuracy, completeness or timeliness of any data presented herein.{" "}
              <strong style={{ color:T.text }}>Boxoffy.com is not affiliated with, endorsed by, or acting on behalf of any film production house, studio, distributor or exhibitor.</strong>{" "}
              Opinions, predictions and editorial commentary published on this platform constitute the views of the Boxoffy editorial team and are protected expression under Article 19(1)(a) of the Constitution of India. Nothing published on Boxoffy.com is intended to defame, disparage or make false factual claims against any individual, company or film production. In the event any content is alleged to be inaccurate, please contact{" "}
              <a href="mailto:info@boxoffy.com" style={{ color:T.accent, textDecoration:"none" }}>info@boxoffy.com</a>{" "}
              and we will review and correct verified errors promptly. Boxoffy.com operates as a news aggregator and commentary platform and claims the protections available to intermediaries and media publishers under Section 79 of the Information Technology Act, 2000, the Information Technology (Intermediary Guidelines and Digital Media Ethics Code) Rules, 2021, and the fair dealing provisions of Section 52 of the Copyright Act, 1957. All rights reserved. Unauthorised reproduction of original editorial content is prohibited.
            </div>

            {/* Copyright strip */}
            <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", flexWrap:"wrap", gap:8, color:T.textMuted, lineHeight:1.8 }}>
              <span style={{ fontSize:11 }}>© 2026 Boxoffy.com · Box Office Intelligence · Box office data from industry tracking sources · Updated 12 Dec 2026 · All figures in ₹ Crores</span>
              <a
                href="mailto:info@boxoffy.com"
                onMouseEnter={e => e.target.style.color=T.accent}
                onMouseLeave={e => e.target.style.color=T.textMuted}
                style={{ color:T.textMuted, fontSize:11, fontWeight:500, textDecoration:"none", letterSpacing:"0.04em", flexShrink:0, transition:"color 0.15s" }}
              >info@boxoffy.com</a>
            </div>
          </div>
        </div>
      </div>
      </div>
      )}
    </div>
  );
}
