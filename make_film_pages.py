"""Builds the data behind /film/<slug>, /films browse pages, site search and the film sitemap.
Reads data/films-master.csv. Writes:
  data/film-pages.json          (read by api/film.js)
  public/data/search-films.json (homepage search, loaded when the search box is used)
  public/sitemap-films.xml
Only films with India nett that is not in conflict and not an old unverified Boxoffy figure.
Run: python make_film_pages.py   (or make-film-pages.cmd). Safe to re-run any time."""
import csv, json, re, os, sys, datetime
ROOT = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(ROOT, "data", "films-master.csv")
TODAY = datetime.date.today().isoformat()

def slugify(t):
    return re.sub(r"[^a-z0-9]+", "-", t.lower()).strip("-")

def num(v):
    try:
        x = float(str(v).replace(",", "").strip())
        return round(x, 2) if x > 0 else None
    except Exception:
        return None

def status(conf):
    c = conf.lower()
    if c.startswith("2 sources agree") or c.startswith("matches"):
        return "verified", "Verified: matches an approved trade source"
    if c.startswith("1 approved source"):
        return "single_source", "From one approved trade source"
    return None, None

rows = list(csv.DictReader(open(SRC, encoding="utf-8")))
best = {}
for r in rows:
    nett = num(r["india_nett_cr"])
    st, label = status(r.get("data_confidence", ""))
    if not nett or not st:
        continue
    y = r["year"].strip()
    rel = r.get("release_date", "")
    score = 1 if y and y in rel else 0
    k = r["film_id"]
    if k not in best or score > best[k][0]:
        best[k] = (score, r, nett, st, label)

pages, search, seen = {}, [], set()
for score, r, nett, st, label in best.values():
    y = r["year"].strip()
    slug = slugify(r["title"]) + "-" + y
    if slug in seen:
        slug += "-" + slugify(r["language"])
    seen.add(slug)
    old = r.get("page_url", "").strip()
    url = ("/" + old.lstrip("/")) if old else "/film/" + slug
    cast = [c.strip() for c in r.get("cast", "").split(",") if c.strip()][:5]
    rec = {
        "title": r["title"], "year": y, "language": r["language"], "release": r.get("release_date", ""),
        "director": r.get("director", ""), "cast": cast, "runtime": r.get("runtime", ""),
        "genres": r.get("genres", ""), "poster": r.get("poster_path", ""), "imdb": r.get("imdb_id", ""),
        "tmdb": r.get("tmdb_id", ""), "nett": nett, "ww": num(r["ww_gross_cr"]), "verdict": r.get("verdict", "").strip(),
        "status": st, "status_label": label, "updated": r.get("updated", "") or TODAY,
    }
    if not old:
        pages[slug] = rec
    search.append({"t": r["title"], "y": y, "l": r["language"], "d": r.get("director", ""),
                   "c": " ".join(cast[:3]), "n": nett, "v": rec["verdict"], "u": url})

search.sort(key=lambda s: (-(s["n"] or 0)))
os.makedirs(os.path.join(ROOT, "public", "data"), exist_ok=True)
json.dump(pages, open(os.path.join(ROOT, "data", "film-pages.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
json.dump(search, open(os.path.join(ROOT, "public", "data", "search-films.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))

langs = sorted({p["language"] for p in pages.values()})
years = sorted({p["year"] for p in pages.values()})
urls = ["https://www.boxoffy.com/films"] + ["https://www.boxoffy.com/films/" + slugify(l) for l in langs] \
     + ["https://www.boxoffy.com/films/" + y for y in years] \
     + ["https://www.boxoffy.com/film/" + s for s in sorted(pages)]
with open(os.path.join(ROOT, "public", "sitemap-films.xml"), "w", encoding="utf-8") as f:
    f.write('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n')
    for u in urls:
        f.write("<url><loc>%s</loc><lastmod>%s</lastmod></url>\n" % (u, TODAY))
    f.write("</urlset>\n")
print("film pages: %d new | search entries: %d | sitemap urls: %d | languages %d | years %d" % (len(pages), len(search), len(urls), len(langs), len(years)))
