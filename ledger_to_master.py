# Bring the latest box office from ledger/boxoffy-ledger.csv into data/films-master.csv (PB 1 Jan 2027).
# Takes, per film, the latest India nett / India gross / worldwide gross running total whose source is an
# industry, official, studio or archive figure (never our own counts or estimates). Films in the ledger that
# are not in the master are added from ledger/films.csv. Also fixes off-by-one years from the release date.
import csv, os, re, sys, json, collections, datetime
ROOT = sys.argv[1] if len(sys.argv) > 1 else r"C:\Users\palla\boxoffy"
TODAY = datetime.date.today().isoformat()
norm = lambda s: re.sub(r"[^a-z0-9]", "", re.sub(r"\(.*?\)", "", s.lower()).replace("&", "and"))
M = os.path.join(ROOT, "data", "films-master.csv")
rows = list(csv.DictReader(open(M, encoding="utf-8"))); cols = list(rows[0].keys())
meta = {r["film"]: r for r in csv.DictReader(open(os.path.join(ROOT, "ledger", "films.csv"), encoding="utf-8"))}
OK_TYPES = {"industry", "official", "studio"}  # archive rows are old imports already in the master
best = {}
for x in csv.DictReader(open(os.path.join(ROOT, "ledger", "boxoffy-ledger.csv"), encoding="utf-8")):
    if x["scope"] not in ("to_date", "lifetime") or x["unit"] != "INR_cr" or x["source_type"] not in OK_TYPES: continue
    if x["status"] in ("estimate", "forecast", "projection"): continue
    if (x["recorded_at"] or "") < "2026-11-01": continue
    key = {("India", "nett"): "india_nett_cr", ("India", "gross"): "india_gross_cr", ("Worldwide", "gross"): "ww_gross_cr"}.get((x["market"], x["metric"]))
    if not key: continue
    try: v = float(x["value"])
    except ValueError: continue
    k = (x["film"], key); stamp = (x["date"] or "", x["recorded_at"] or "")
    if k not in best or stamp > best[k][0]: best[k] = (stamp, v, x)
films = collections.defaultdict(dict)
for (f, key), (stamp, v, x) in best.items(): films[f][key] = (v, x)
idx = collections.defaultdict(list)
for r in rows: idx[norm(r["title"])].append(r)
log = collections.Counter(); changes = []; review = []
def year_of(s):
    m = re.search(r"(19|20)\d{2}", s or ""); return m.group(0) if m else ""
for f, vals in films.items():
    md = meta.get(f, {})
    title = md.get("title") or next(iter(vals.values()))[1]["title"]
    lang = md.get("language", ""); y = year_of(md.get("release_india", "")) or next(iter(vals.values()))[1]["date"][:4]
    if not y: log["no_year_skipped"] += 1; continue
    cand = [r for r in idx.get(norm(title), []) if (not lang or r["language"] in (lang, "")) and r["year"] and abs(int(r["year"]) - int(y)) <= 1]
    if re.search(r"(?i)insider|fan show|premiere|paid preview|re-?release", title): log["skipped_special_shows"] += 1; continue
    if not cand:
        import difflib
        nt = norm(title)
        for rr in rows:
            if rr["year"] and abs(int(rr["year"]) - int(y)) <= 1 and nt and difflib.SequenceMatcher(None, nt, norm(rr["title"])).ratio() >= 0.85 \
               and (not lang or not rr["language"] or rr["language"] == lang):
                cand = [rr]; log["matched_by_spelling"] += 1; break
    if not cand and "nett" not in " ".join(vals): continue
    if not cand:
        if "india_nett_cr" not in vals: continue
        r = {c: "" for c in cols}
        r.update({"film_id": "ledger:" + f, "title": title, "year": y, "language": lang, "release_date": md.get("release_india", ""),
                  "tier": "B", "source": "ledger", "in_20k": "yes"})
        rows.append(r); idx[norm(title)].append(r); log["added"] += 1
    else:
        r = cand[0]
    moved = []
    approved = r.get("data_confidence", "").startswith(("matches", "1 approved", "2 sources"))
    for key, (v, x) in list(vals.items()):
        old = r.get(key, "")
        if old and abs(float(old or 0) - v) < 0.005: continue
        # running totals only go up: an approved figure is never lowered by an older mid-run snapshot
        if approved and old and v < float(old):
            review.append([title, r["year"], key, old, v, x["source"], x["date"] or x["recorded_at"][:10]]); del vals[key]; log["kept_higher_approved"] += 1; continue
        r[key] = str(round(v, 2)); moved.append("%s %s->%s" % (key, old or "-", round(v, 2)))
    if "india_nett_cr" in vals and moved:
        v, x = vals["india_nett_cr"]
        r["bo_status"] = "filled"; r["bo_sources"] = "Boxoffy ledger (%s)" % x["source_type"]; r["updated"] = TODAY
        r["data_confidence"] = "1 approved source (%s figure, Boxoffy ledger, as of %s)" % ("industry" if x["source_type"] == "industry" else x["source_type"], x["date"])
    if moved: log["updated"] += 1; changes.append([title, r["year"], r["language"], "; ".join(moved)])
# off-by-one years from release date (TMDB rows only)
for r in rows:
    ry = year_of(r.get("release_date", ""))
    if ry and r["year"] and r["film_id"].startswith("tmdb:") and abs(int(ry) - int(r["year"])) == 1:
        r["year"] = ry; log["year_fixed"] += 1
with open(M, "w", newline="", encoding="utf-8") as fo:
    w = csv.DictWriter(fo, cols, extrasaction="ignore"); w.writeheader(); w.writerows(rows)
with open(os.path.join(ROOT, "data", "films10k", "ledger-to-master-changes.csv"), "w", newline="", encoding="utf-8") as fo:
    w = csv.writer(fo); w.writerow(["title", "year", "language", "changes"]); w.writerows(changes)
with open(os.path.join(ROOT, "data", "films10k", "ledger-to-master-review.csv"), "w", newline="", encoding="utf-8") as fo:
    w = csv.writer(fo); w.writerow(["title", "year", "field", "master", "ledger", "ledger_source", "ledger_date"]); w.writerows(review)
log["films_in_ledger_with_totals"] = len(films)
print(json.dumps(log))
