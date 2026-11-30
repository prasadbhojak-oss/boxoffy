// /film/<slug>  -> one film's box office page
// /films, /films/<language>, /films/<year>, /films/<language>/<year> -> browse lists
// Data comes from data/film-pages.json and public/data/search-films.json, both written by make_film_pages.py.
// Pages are rendered here so Google and AI tools can read them, then cached at the edge for a day.
import fs from "fs";
import path from "path";

let PAGES = null, ALL = null;
function load() {
  if (PAGES) return;
  const root = process.cwd();
  PAGES = JSON.parse(fs.readFileSync(path.join(root, "data", "film-pages.json"), "utf8"));
  ALL = JSON.parse(fs.readFileSync(path.join(root, "public", "data", "search-films.json"), "utf8"));
}
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const slugify = (t) => String(t).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const cr = (v) => (v == null ? "—" : "₹" + (v >= 100 ? Math.round(v).toLocaleString("en-IN") : (+v).toFixed(2).replace(/\.?0+$/, "")) + " Cr");
const SITE = "https://www.boxoffy.com";

const CSS = `*{box-sizing:border-box;margin:0;padding:0}
:root{--ink:#0D0C0B;--paper:#F7F4EF;--rule:#E4DDD3;--accent:#C8201A;--fog:#7A7470}
body{background:var(--paper);color:var(--ink);font-family:'DM Sans',system-ui,sans-serif;line-height:1.6}
a{color:var(--accent);text-decoration:none}a:hover{text-decoration:underline}
.nav{background:#fff;border-bottom:2px solid var(--ink);padding:0 20px;height:52px;display:flex;align-items:center;justify-content:space-between;position:sticky;top:0;z-index:9}
.logo{font-family:'Barlow Condensed',sans-serif;font-weight:900;font-size:22px;color:var(--ink)}.logo span{color:var(--accent)}
.nl a{font-size:11px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:var(--fog);margin-left:16px}
.hero{background:#0D0C0B;color:#fff;padding:32px 20px}.in{max-width:820px;margin:0 auto}
.hero .in{display:flex;gap:24px;align-items:flex-start}.poster{width:140px;flex:none;border-radius:4px}
.eye{font-size:11px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:#9CA3AF;margin-bottom:8px}.eye a{color:#9CA3AF}
h1{font-family:'Barlow Condensed',sans-serif;font-weight:900;font-size:clamp(32px,6vw,56px);line-height:.95;margin-bottom:12px}
.ans{color:#E5E1DA;font-size:16px;margin-bottom:12px}.ans strong{color:#fff}
.meta{font-size:13px;color:#9CA3AF}.meta strong{color:#D1D5DB}
.grid{display:flex;flex-wrap:wrap;gap:8px;margin-top:20px}
.box{background:#161412;border:1px solid #2a2724;padding:12px 14px;min-width:170px}.lbl{font-size:10px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:#6B7280}
.val{font-family:'Barlow Condensed',sans-serif;font-weight:900;font-size:24px;color:#fff}.sub{font-size:11px;color:#6B7280}
.badge{display:inline-block;padding:3px 10px;border-radius:2px;font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;margin-bottom:12px}
.verified{background:#DCFCE7;color:#166534}.single_source{background:#FEF3C7;color:#92400E}
main{max-width:820px;margin:0 auto;padding:28px 20px 60px}h2{font-family:'Barlow Condensed',sans-serif;font-size:24px;margin:24px 0 10px;border-bottom:2px solid var(--rule);padding-bottom:6px}
p{margin-bottom:10px}table{width:100%;border-collapse:collapse;font-size:14px;background:#fff}
th,td{text-align:left;padding:8px 10px;border-bottom:1px solid var(--rule)}th{font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:var(--fog);background:#FAF8F4}
td.n,th.n{text-align:right;white-space:nowrap}.chips a{display:inline-block;margin:0 6px 8px 0;padding:4px 10px;border:1px solid var(--rule);border-radius:14px;background:#fff;font-size:13px;color:var(--ink)}
.btn{display:inline-block;padding:10px 16px;background:var(--accent);color:#fff;border-radius:3px;font-weight:700}
footer{max-width:820px;margin:0 auto;padding:20px;font-size:12px;color:var(--fog);border-top:1px solid var(--rule)}
@media(max-width:600px){.hl{display:none}th,td{padding:8px 6px}.hero .in{flex-direction:column}.poster{width:110px}}`;

function shell({ title, desc, canonical, body, jsonld, noindex }) {
  return `<!DOCTYPE html><html lang="en-IN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}">
<meta name="robots" content="${noindex ? "noindex, follow" : "index, follow, max-snippet:-1, max-image-preview:large"}">
<link rel="canonical" href="${canonical}"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${canonical}"><meta property="og:image" content="${SITE}/og-image.png"><meta property="og:site_name" content="Boxoffy">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:site" content="@BoxoffyMI">
<link rel="icon" href="/favicon.svg"><link href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@900&family=DM+Sans:wght@400;700&display=swap" rel="stylesheet">
${jsonld ? `<script type="application/ld+json">${JSON.stringify(jsonld).replace(/</g, "\\u003c")}</script>` : ""}
<style>${CSS}</style></head><body>
<nav class="nav"><a href="/" class="logo">BOX<span>OF</span>FY</a><div class="nl"><a href="/">Home</a><a href="/films">All films</a><a href="/india-all-time-box-office.html">All-time</a></div></nav>
${body}
<footer>Box office figures are India nett in rupees crore unless marked worldwide gross. Every figure on Boxoffy is kept with its source and date. Film details from TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB. · <a href="/films">Browse all films</a></footer>
</body></html>`;
}

function filmPage(slug, f) {
  const url = `${SITE}/film/${slug}`;
  const langSlug = slugify(f.language);
  const verdict = f.verdict ? ` Verdict: <strong>${esc(f.verdict)}</strong>.` : "";
  const ans = `<strong>${esc(f.title)}</strong> (${esc(f.year)}) collected <strong>${cr(f.nett)} India nett</strong>${f.ww ? ` and <strong>${cr(f.ww)} worldwide gross</strong>` : ""}.${verdict}`;
  const poster = f.poster ? `<img class="poster" src="https://image.tmdb.org/t/p/w342${esc(f.poster)}" alt="${esc(f.title)} poster" width="140" loading="eager">` : "";
  const title = `${f.title} (${f.year}) Box Office Collection: ${cr(f.nett)} India Nett | Boxoffy`;
  const desc = `${f.title} (${f.year}, ${f.language}) box office: ${cr(f.nett)} India nett${f.ww ? `, ${cr(f.ww)} worldwide` : ""}.${f.verdict ? " " + f.verdict + "." : ""}${f.director ? " Directed by " + f.director + "." : ""} Source and date on Boxoffy.`;
  const body = `<section class="hero"><div class="in">${poster}<div>
<div class="eye"><a href="/films/${langSlug}">${esc(f.language)} film</a> · <a href="/films/${esc(f.year)}">${esc(f.year)}</a> · Box office</div>
<h1>${esc(f.title)}</h1><span class="badge ${f.status}">${esc(f.status_label)}</span>
<p class="ans">${ans}</p>
<div class="meta">${f.director ? `<strong>Director</strong> ${esc(f.director)}` : ""}${f.cast.length ? ` · <strong>Cast</strong> ${esc(f.cast.join(", "))}` : ""}${f.release ? ` · <strong>Released</strong> ${esc(f.release)}` : ""}${f.runtime ? ` · ${esc(f.runtime)} min` : ""}</div>
<div class="grid"><div class="box"><div class="lbl">India nett</div><div class="val">${cr(f.nett)}</div><div class="sub">Lifetime, after tax</div></div>
${f.ww ? `<div class="box"><div class="lbl">Worldwide</div><div class="val">${cr(f.ww)}</div><div class="sub">Gross</div></div>` : ""}
${f.verdict ? `<div class="box"><div class="lbl">Verdict</div><div class="val" style="font-size:20px">${esc(f.verdict)}</div><div class="sub">Trade verdict</div></div>` : ""}</div>
</div></div></section>
<main><h2>About these numbers</h2>
<p>${f.status === "verified" ? "This figure matches an approved trade source and our own records." : "This figure comes from one approved trade source. We mark it verified once a second source agrees within 5%."} India nett is the money collected in Indian cinemas after tax. Last checked ${esc(f.updated)}.</p>

<h2>More ${esc(f.language)} films</h2><p class="chips"><a href="/films/${langSlug}/${esc(f.year)}">${esc(f.language)} films of ${esc(f.year)}</a><a href="/films/${langSlug}">All ${esc(f.language)} films</a><a href="/films/${esc(f.year)}">All films of ${esc(f.year)}</a></p>
${f.genres ? `<p style="color:var(--fog);font-size:13px">Genre: ${esc(f.genres)}</p>` : ""}</main>`;
  const jsonld = { "@context": "https://schema.org", "@type": "Movie", name: f.title, url, inLanguage: f.language,
    ...(f.release ? { datePublished: f.release } : {}), ...(f.director ? { director: { "@type": "Person", name: f.director } } : {}),
    ...(f.cast.length ? { actor: f.cast.map((n) => ({ "@type": "Person", name: n })) } : {}),
    ...(f.imdb ? { sameAs: ["https://www.imdb.com/title/" + f.imdb + "/"] } : {}) };
  return shell({ title, desc, canonical: url, body, jsonld });
}

function listPage(a, b) {
  const langs = {};
  ALL.forEach((f) => (langs[slugify(f.l)] = f.l));
  let lang = null, year = null;
  for (const x of [a, b].filter(Boolean)) {
    if (/^\d{4}$/.test(x)) year = x; else if (langs[x]) lang = langs[x]; else return null;
  }
  let rows = ALL.filter((f) => (!lang || f.l === lang) && (!year || f.y === year));
  const name = [lang, "films", year && "of " + year].filter(Boolean).join(" ");
  const heading = lang || year ? name.charAt(0).toUpperCase() + name.slice(1) : "All films with box office";
  const canonical = `${SITE}/films${a ? "/" + a : ""}${b ? "/" + b : ""}`;
  let chips = "";
  if (!lang && !year) {
    const byLang = {}; ALL.forEach((f) => (byLang[f.l] = (byLang[f.l] || 0) + 1));
    const byDec = {}; ALL.forEach((f) => { const d = f.y.slice(0, 3) + "0s"; byDec[d] = (byDec[d] || 0) + 1; });
    chips = `<h2>By language</h2><p class="chips">${Object.entries(byLang).sort((x, y) => y[1] - x[1]).map(([l, n]) => `<a href="/films/${slugify(l)}">${esc(l)} (${n})</a>`).join("")}</p>
<h2>By year</h2><p class="chips">${[...new Set(ALL.map((f) => f.y))].sort().reverse().map((y) => `<a href="/films/${y}">${y}</a>`).join("")}</p>`;
    rows = rows.slice(0, 100);
  } else {
    const years = [...new Set(ALL.filter((f) => !lang || f.l === lang).map((f) => f.y))].sort().reverse();
    if (lang) chips = `<p class="chips">${years.map((y) => `<a href="/films/${slugify(lang)}/${y}">${y}</a>`).join("")}</p>`;
    else chips = `<p class="chips">${[...new Set(rows.map((f) => f.l))].map((l) => `<a href="/films/${slugify(l)}/${year}">${esc(l)}</a>`).join("")}</p>`;
  }
  const table = `<table><thead><tr><th class="hl">#</th><th>Film</th><th>Year</th><th class="hl">Language</th><th class="n">India nett</th><th class="hl">Verdict</th></tr></thead><tbody>
${rows.map((f, i) => `<tr><td class="hl">${i + 1}</td><td><a href="${esc(f.u)}">${esc(f.t)}</a></td><td>${esc(f.y)}</td><td class="hl">${esc(f.l)}</td><td class="n">${cr(f.n)}</td><td class="hl">${esc(f.v)}</td></tr>`).join("")}</tbody></table>`;
  const top = rows[0] ? ` Top: ${rows[0].t} (${cr(rows[0].n)}).` : "";
  const body = `<section class="hero"><div class="in"><div><div class="eye"><a href="/films">All films</a></div><h1>${esc(heading)}</h1>
<p class="ans">${!lang && !year ? "The biggest 100 shown below. Pick a language or year to see every film." : rows.length + " films with box office, ranked by India nett."}${top ? esc(top) : ""}</p></div></div></section>
<main>${chips}${!lang && !year ? "<h2>Top 100 by India nett</h2>" : ""}${table}</main>`;
  return shell({ title: `${heading} — box office collection list | Boxoffy`, desc: `${heading}: India nett box office for ${rows.length} films, with verdicts and sources.${top}`, canonical, body, noindex: rows.length === 0 });
}

export default function handler(req, res) {
  try { load(); } catch (e) { res.status(500).send("data missing"); return; }
  const slug = String(req.query.slug || "");
  let html = null;
  if (slug) {
    const f = PAGES[slug];
    if (f) html = filmPage(slug, f);
  } else {
    html = listPage(String(req.query.a || "").toLowerCase(), String(req.query.b || "").toLowerCase());
  }
  if (!html) {
    res.status(404).setHeader("content-type", "text/html; charset=utf-8");
    res.send(shell({ title: "Film not found | Boxoffy", desc: "Film not found", canonical: SITE + "/films", noindex: true,
      body: `<main><h1 style="color:var(--ink)">We don't have this film yet</h1><p>Try the search on the <a href="/">homepage</a> or <a href="/films">browse all films</a>.</p></main>` }));
    return;
  }
  res.setHeader("content-type", "text/html; charset=utf-8");
  res.setHeader("cache-control", "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800");
  res.status(200).send(html);
}
