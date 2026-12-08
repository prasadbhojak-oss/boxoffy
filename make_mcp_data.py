"""Writes data/mcp-films.json for the Boxoffy MCP server (api/mcp.js) from data/films-master.csv.
Every catalogue film (in_20k=yes). Box office is included only when it comes from an approved source;
old unchecked or conflicting figures are left out. Run by ship-now.cmd."""
import csv, json, os, re
ROOT = os.path.dirname(os.path.abspath(__file__))
rows = csv.DictReader(open(os.path.join(ROOT, "data", "films-master.csv"), encoding="utf-8"))
pages = json.load(open(os.path.join(ROOT, "data", "film-pages.json"), encoding="utf-8")) if os.path.exists(os.path.join(ROOT, "data", "film-pages.json")) else {}
def num(v):
    try: x = float(str(v).replace(",", "")); return round(x, 2) if x > 0 else None
    except: return None
slug = lambda t: re.sub(r"[^a-z0-9]+", "-", t.lower()).strip("-")
out = []
for r in rows:
    if r.get("in_20k") != "yes": continue
    conf = r.get("data_confidence", "")
    ok = conf.startswith(("matches", "2 sources agree", "1 approved source"))
    st = "verified" if conf.startswith(("matches", "2 sources agree")) else "one approved source" if ok else ""
    s = slug(r["title"]) + "-" + r["year"]
    url = ("https://www.boxoffy.com/" + r["page_url"].lstrip("/")) if r.get("page_url", "").strip() else \
          ("https://www.boxoffy.com/film/" + s if s in pages else "")
    f = {"t": r["title"], "y": r["year"], "l": r["language"], "r": r.get("release_date", ""), "d": r.get("director", ""),
         "c": [x.strip() for x in r.get("cast", "").split(",") if x.strip()][:4], "g": r.get("genres", ""), "rt": r.get("runtime", "")}
    if ok:
        for k, c in (("n", "india_nett_cr"), ("ig", "india_gross_cr"), ("w", "ww_gross_cr"), ("o", "overseas_cr"), ("sh", "share_cr")):
            v = num(r.get(c, ""))
            if v: f[k] = v
        if r.get("verdict", "").strip(): f["v"] = r["verdict"].strip()
        f["st"] = st
    if url: f["u"] = url
    out.append(f)
json.dump(out, open(os.path.join(ROOT, "data", "mcp-films.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
print("mcp films: %d | with box office: %d" % (len(out), sum(1 for f in out if "n" in f)))
