"""
Builds real, crawlable URLs for the site — every page uses the SAME shell as the
homepage (index.html + /assets/app.css + /assets/app.js), so the site looks
identical everywhere. Each page arrives pre-filled with its content (for search
engines and no-JS visitors); the app then takes over with live data.

  /badges/<set>/   one page per global badge set
  /badges/         all global badges
  /timeline/       active / upcoming badges
  /channel/        channel campaign badges
  /faq/ /privacy/ /terms/
  /404.html        fallback: the app routes any other path (e.g. /channel/<id>/, /admin/)
  /sitemap.xml, /robots.txt

Output is deterministic, so files only change when the data changes.
"""
import json, os, html, datetime, re

ROOT = os.path.join(os.path.dirname(__file__), "..")
SITE = (os.environ.get("SITE_URL") or "").rstrip("/") or "https://badgedatabase.com"
CDN = "https://static-cdn.jtvnw.net/badges/v1/{}/3"
JUNK = re.compile(r"beta_title|_beta$|^beta$|placeholder|default-creator-campaign", re.I)
e = lambda s: html.escape(str(s or ""), quote=True)
CTYPE = {"sub": "Sub badge", "watch": "Watch badge", "ranking": "Top supporter", "other": "Campaign"}

def load(name, default):
    try: return json.load(open(os.path.join(ROOT, name), encoding="utf-8"))
    except Exception: return default

def write(rel, text):
    path = os.path.join(ROOT, rel)
    os.makedirs(os.path.dirname(path) or ROOT, exist_ok=True)
    old = open(path, encoding="utf-8").read() if os.path.exists(path) else None
    if old != text:
        open(path, "w", encoding="utf-8").write(text); return 1
    return 0

def utc(iso):
    if not iso: return ""
    return datetime.datetime.fromisoformat(iso.replace("Z", "+00:00")).strftime("%b %-d, %Y, %H:%M UTC")

def ev_time(ev, key):                       # "Oct 21, 2026, 16:00 UTC", or only the day when the time isn't announced yet
    return f'{day(ev[key])} (time not announced)' if ev.get("time_tba") else utc(ev[key])

def day(iso):
    if not iso: return ""
    return datetime.date.fromisoformat(iso[:10]).strftime("%b %-d, %Y")

def awaiting(ev):   # only the days are announced and the badge isn't out yet: Upcoming until it appears (same rule as assets/app.js)
    return bool(ev and ev.get("time_tba") and ev.get("badges") and all(not b.get("img") for b in ev["badges"]))

def status(ev, now):
    if not ev or not ev.get("start"): return "tba"
    if now > ev["end"]: return "ended"
    if now < ev["start"] or awaiting(ev): return "soon"
    return "live"

# ---------------------------------------------------------------- data
def build_sets():
    groups = {}
    for r in load("badges.json", []):
        while len(r) < 7: r.append("")
        if JUNK.search(r[0]) or JUNK.search(r[5] or ""): continue
        groups.setdefault(r[5] or r[1], []).append(r)
    sets = []
    for key, rs in groups.items():
        p = rs[-1]
        vs = sorted(rs, key=lambda x: [int(t) if t.isdigit() else t.lower() for t in re.split(r"(\d+)", x[0])])
        dated = sorted(x[2] for x in rs if x[2])
        sets.append({"set": key, "name": p[0], "img": p[1], "added": p[2] or (dated[0] if dated else ""),
                     "free": any(x[3] == 1 for x in rs), "users": max(x[4] or 0 for x in rs), "desc": p[6] or "",
                     "versions": [{"title": x[0], "img": x[1]} for x in vs]})
    return sets

STALE_DAYS = 21
def is_stale(ev, by_img, now):
    """An event without dates whose badges have been on Twitch for 3+ weeks has almost certainly ended."""
    if not ev or ev.get("start"): return False
    added = sorted(by_img[b["img"]]["added"] for b in ev.get("badges", []) if b.get("img") in by_img and by_img[b["img"]]["added"])
    if not added: return False
    return (datetime.date.fromisoformat(now[:10]) - datetime.date.fromisoformat(added[0])).days > STALE_DAYS

def desc_info(d):
    """Twitch's own badge description -> objective / category / cost (same rules as the site)."""
    d = (d or "").strip(); out = {}
    if not d: return out
    m = re.search(r"in the (.+?) category", d, re.I)
    if m: out["category"] = m.group(1).strip()
    low = d.lower()
    if re.search(r"subscrib|gift(ed|ing)? (a )?sub", low): out["cost"] = "paid"
    elif re.search(r"watch|view|tun(e|ing) in", low): out["cost"] = "free"
    obj = re.sub(r"^this (limited[- ]time )?(chat )?badge (was|is|will be|can be) (earned|awarded|given|granted|unlocked|obtained)( to (people|users|viewers|everyone|twitch users))?( who| by| for| to| when)?\s*", "", d, flags=re.I)
    obj = re.sub(r"\s*(It|This badge) was (added|created|made) to (promote|celebrate).*$", "", obj, flags=re.I).strip()
    if obj and obj != d:
        obj = obj[0].upper() + obj[1:]
        if obj[-1] not in ".!?": obj += "."
        out["objective"] = obj
    return out

def slug_ok(s): return re.fullmatch(r"[A-Za-z0-9._~-]+", s or "") is not None

# ---------------------------------------------------------------- page shell
import hashlib
def _asset_version():
    """Short content hash of app.css + app.js: changes whenever they change, so browsers never use a stale copy."""
    h = hashlib.sha1()
    for f in ("assets/app.css", "assets/app.js"):
        try: h.update(open(os.path.join(ROOT, f), "rb").read())
        except Exception: pass
    return h.hexdigest()[:10]
ASSET_V = _asset_version()
CLIENT_ID = (os.environ.get("TWITCH_CLIENT_ID") or "").strip()      # public app id, used by "Log in with Twitch"
try:                                     # newest date + number of items, so items added on the same day also light the "New" dot
    _cl = [r for r in json.load(open(os.path.join(ROOT, "changelog.json"), encoding="utf-8")) if isinstance(r, dict)]
    CL_LATEST = f'{max(str(r.get("date", "")) for r in _cl)}.{sum(len(r.get("items") or []) for r in _cl):04d}'
except Exception: CL_LATEST = ""
if not re.fullmatch(r"\d{4}-\d{2}-\d{2}\.\d{4}", CL_LATEST or ""): CL_LATEST = ""
try: CH_COUNT = len(json.load(open(os.path.join(ROOT, "channel-badges.json"), encoding="utf-8")))   # the site loads that big file only on the Channel pages
except Exception: CH_COUNT = 0
def _versioned(html_text):
    html_text = re.sub(r'(/assets/app\.(?:css|js))(\?v=[0-9a-f]*)?"', lambda m: f'{m.group(1)}?v={ASSET_V}"', html_text)
    if CLIENT_ID and re.fullmatch(r"[a-z0-9]{10,64}", CLIENT_ID):
        tag = f'<meta name="twitch-client-id" content="{CLIENT_ID}">'
        if 'name="twitch-client-id"' in html_text:
            html_text = re.sub(r'<meta name="twitch-client-id" content="[^"]*">', tag, html_text, count=1)
        else:
            html_text = html_text.replace("</head>", tag + "\n</head>", 1)
    if CH_COUNT:                                                     # Channel Badges count in the menu without loading the list
        html_text = re.sub(r'(<span class="count" id="cChannel">)[^<]*(</span>)', lambda m: f"{m.group(1)}{CH_COUNT}{m.group(2)}", html_text, count=1)
    if CL_LATEST:                                                    # newest changelog date, for the "New" dot on Changelog
        tag = f'<meta name="changelog-latest" content="{CL_LATEST}">'
        if 'name="changelog-latest"' in html_text:
            html_text = re.sub(r'<meta name="changelog-latest" content="[^"]*">', tag, html_text, count=1)
        else:
            html_text = html_text.replace("</head>", tag + "\n</head>", 1)
    return html_text

# keep the homepage (index.html) pointing at the current asset version too
_idx_path = os.path.join(ROOT, "index.html")
_idx = open(_idx_path, encoding="utf-8").read()
if _versioned(_idx) != _idx:
    open(_idx_path, "w", encoding="utf-8").write(_versioned(_idx))
TEMPLATE = open(_idx_path, encoding="utf-8").read()
_s7 = len((load("7tv.json", {}) or {}).get("badges") or [])          # the nav shows how many 7TV badges there are
if _s7:
    import re as _re
    _old = TEMPLATE
    TEMPLATE = _re.sub(r'(<span class="count" id="c7">)[^<]*(</span>)', lambda m: m.group(1) + str(_s7) + m.group(2), TEMPLATE)
    if TEMPLATE != _old: open(_idx_path, "w", encoding="utf-8").write(TEMPLATE)   # the home page is served from this file

def _meta(h, attr, key, value):
    pat = re.compile(r'(<meta\s+' + attr + r'="' + re.escape(key) + r'"\s+content=")[^"]*(")')
    return pat.sub(lambda m: m.group(1) + e(value) + m.group(2), h, count=1)

def page(path, title, desc, section, fills=None, jsonld=None, image=None, noindex=False):
    h = TEMPLATE
    h = re.sub(r"<title>.*?</title>", f"<title>{e(title)}</title>", h, count=1, flags=re.S)
    h = _meta(h, "name", "description", desc)
    h = _meta(h, "property", "og:title", title); h = _meta(h, "property", "og:description", desc)
    h = _meta(h, "property", "og:url", SITE + path)
    h = _meta(h, "name", "twitter:title", title); h = _meta(h, "name", "twitter:description", desc)
    if image:
        h = _meta(h, "property", "og:image", image); h = _meta(h, "name", "twitter:image", image)
        h = _meta(h, "name", "twitter:card", "summary")
        h = re.sub(r'<meta property="og:image:width"[^>]*>\s*<meta property="og:image:height"[^>]*>', "", h, count=1)
    h = re.sub(r'<link rel="canonical" href="[^"]*">', f'<link rel="canonical" href="{e(SITE + path)}">', h, count=1)
    if noindex:
        h = re.sub(r'<meta name="robots" content="[^"]*">', '<meta name="robots" content="noindex">', h, count=1)
    # show only this page's section
    h = re.sub(r'<section data-page="([a-z]+)"( hidden)?>', lambda m: f'<section data-page="{m.group(1)}"{"" if m.group(1) == section else " hidden"}>', h)
    for old, new in (fills or {}).items():
        assert old in h, f"container not found in index.html: {old}"
        h = h.replace(old, new, 1)
    if fills: h = h.replace("<body>", '<body data-ssr="1">', 1)
    if jsonld:
        h = h.replace("</head>", "".join(f'<script type="application/ld+json">{json.dumps(x, ensure_ascii=False)}</script>\n' for x in jsonld) + "</head>", 1)
    return h

def crumbs_ld(*items):
    return {"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [
        {"@type": "ListItem", "position": i + 1, "name": n, **({"item": SITE + h} if h else {})} for i, (n, h) in enumerate(items)]}

# badges Twitch took away again: kept in the list, greyed out and marked Removed (same list in assets/app.js and the overlay)
REMOVED = {"runescape-sant-hat": {"date": "2026-11-23", "see": "runescape-santa-hat", "see_name": "RuneScape Santa Hat", "why": "A duplicate of the RuneScape Santa Hat that Twitch removed again. The real badge is the RuneScape Santa Hat."}}
PILL = {"live": '<span class="pill live">Active</span>', "ending": '<span class="pill ending">Ends soon</span>',
        "soon": '<span class="pill soon">Upcoming</span>', "tba": '<span class="pill tba">Date not announced</span>', "ended": '<span class="pill ended">Ended</span>'}
def state_of(ev, by_img, now):
    if not ev: return None
    st = status(ev, now)
    if st == "live":
        left = datetime.datetime.fromisoformat(ev["end"].replace("Z", "+00:00")) - datetime.datetime.fromisoformat(now.replace("Z", "+00:00"))
        return "ending" if left.total_seconds() < 48 * 3600 else "live"
    if st == "tba": return "ended" if is_stale(ev, by_img, now) else "tba"
    return st

def ev_channels(ev):
    one = ev.get("channel") or (re.search(r"channel:\s*(\S+)", ev.get("category") or "", re.I) or [None, None])[1]
    out = []
    for c in ([one] if one else []) + list(ev.get("channels") or []):
        c = str(c).strip().lstrip("@")
        if c and c not in out: out.append(c)
    return out

GENERIC_CAT = re.compile(r"\b(any|unknown|various|multiple|eligible)\b|twitchcon", re.I)   # not a real Twitch category: no link
def real_cat(cat): return bool(cat) and not GENERIC_CAT.search(cat)

def channels_html(ev, cat):
    ch = ev_channels(ev)
    drops = (f'https://www.twitch.tv/directory/category/{e(re.sub(r"[^a-z0-9]+", "-", cat.lower()).strip("-"))}?filter=drops' if real_cat(cat) else "")
    if ch:
        chips = "".join(f'<a class="chan" href="https://twitch.tv/{e(c)}" target="_blank" rel="noopener">{e(c)}</a>' for c in ch[:150])
        if len(ch) > 150: chips += f'<span class="chan more">+{len(ch) - 150} more</span>'
        note = ""
        if ev.get("channels_partial"):
            note = f'<div class="chan-note">{e(ev.get("channels_note") or "These are some of the participating channels.")}' + \
                   (f' <a href="{drops}" target="_blank" rel="noopener">See every live participating channel on Twitch ↗</a>' if drops else "") + "</div>"
        return f'<div class="chans">{chips}</div>{note}'
    return f'Any channel in the category with Drops enabled. <a href="{drops}" target="_blank" rel="noopener">See live channels ↗</a>' if drops else "Any"

ART = {}                                     # category name (lower case) -> box art URL template, from category-art.json and top-categories.json
def cat_art(cat, w, h):
    g = ART.get(str(cat or "").split(" · ")[0].strip().lower())
    return g.replace("{width}", str(w)).replace("{height}", str(h)) if g else ""

def ctx_art(cat, img, title):
    real = bool(cat) and not re.search(r"any|unknown|twitch|special events|questline|eligible", cat, re.I)
    box = cat_art(cat, 288, 384) if real else ""
    if box:
        url = f'https://www.twitch.tv/directory/category/{e(re.sub(r"[^a-z0-9]+", "-", cat.lower()).strip("-"))}'
        return (f'<a class="ctx-art" href="{url}" target="_blank" rel="noopener"><span class="ctx-bg" style="background-image:url(\'{e(box)}\')"></span>'
                f'<img class="cover" src="{e(box)}" alt="{e(cat)} box art" loading="lazy"><span class="ctx-t"><small>Twitch category</small><b>{e(cat)}</b><em>Browse live channels ↗</em></span></a>')
    return (f'<div class="ctx-art badge"><span class="ctx-bg" style="background-image:url(\'{e(img)}\')"></span><img class="big" src="{e(img)}" alt="" loading="lazy">'
            f'<span class="ctx-t"><small>{"Twitch category" if real else "Event"}</small><b>{e(cat if real else title)}</b></span></div>')

def tile(img, alt=""):
    return f'<span class="tile"><img src="{CDN.format(img)}" alt="{e(alt)}" loading="lazy"></span>' if img else '<span class="tile"><span class="ph">?</span></span>'

def brow(s, state=None, cost=None):
    free = (cost == "free") if cost in ("free", "paid") else s["free"]
    rm = REMOVED.get(s["set"])
    pills = '<span class="pill removed">Removed</span>' if rm else ('<span class="pill free">Free</span>' if free else "") + (PILL.get(state, "") if state else "")
    meta = " · ".join(x for x in [f"Added {day(s['added'])}" if s["added"] else "", f"{s['users']:,} users" if s["users"] else "", f"Removed {day(rm['date'])}" if rm else ""] if x)
    return (f'<a class="brow{" removed" if rm else ""}" href="/badges/{e(s["set"])}/" data-badge="{e(s["set"])}" data-type="global">{tile(s["img"], s["name"])}'
            f'<span class="t"><span class="n">{e(s["name"])}</span><span class="m">{pills}<span>{meta}</span></span></span></a>')

# ---------------------------------------------------------------- pages
def badge_page(s, ev, evb, related, now, stale=False):
    st = status(ev, now)
    info = desc_info(s["desc"])
    cost = (evb or {}).get("cost") or ("free" if s["free"] else "") or ("" if ev else info.get("cost", ""))
    how = (evb or {}).get("how") or ""
    if not how or how.lower().startswith("objective not"): how = info.get("objective", "") if not ev or not how else how
    desc_text = s["desc"] or how or "A Twitch global badge."
    cat = ev.get("category") if ev and ev.get("category") not in (None, "", "Unknown") else ("" if ev else info.get("category", ""))
    when = f"Available {day(ev['start'])} – {day(ev['end'])}." if ev and ev.get("start") else ""
    meta = f"{s['name']} is a Twitch global badge. {how or desc_text} {when}".strip()
    meta = (meta[:157] + "…") if len(meta) > 158 else meta
    rm = REMOVED.get(s["set"])
    pills = '<span class="pill removed">Removed</span>' if rm else ('<span class="pill free">Free</span> ' if cost == "free" else "") + \
            {"live": '<span class="pill live">Active</span>', "soon": '<span class="pill soon">Upcoming</span>', "ended": '<span class="pill na">Ended</span>', "tba": ""}[st]
    base = CDN.format(s["img"])[:-1]
    sizes = "".join(f'<a href="{base}{n}" target="_blank" rel="noopener"><span class="box"><img src="{base}{n}" width="{w}" height="{w}" alt=""></span>{lbl}</a>'
                    for n, w, lbl in ((1, 18, "1x"), (2, 36, "2x"), (3, 72, "4x")))
    vers = ""
    if len(s["versions"]) > 1:
        vers = '<h3 style="margin-top:18px">Versions</h3><div class="vers">' + "".join(
            f'<a href="/badges/{e(s["set"])}/"><img src="{CDN.format(v["img"])}" alt="" loading="lazy">{e(v["title"])}</a>' for v in s["versions"]) + "</div>"
    description = s["desc"] or (f'This badge is earned during the {ev["name"]} event: {how}' if ev and how else "Twitch does not provide a description for this badge.")
    details = [("Title", e(s["name"])), ("Description", e(description)), ("Set ID", f'<code>{e(s["set"])}</code>'),
               ("Version ID", f'<code>1</code>{" of " + str(len(s["versions"])) if len(s["versions"]) > 1 else ""}')]
    if s["added"]: details.append(("Added", day(s["added"])))
    if s["users"]: details.append(("Users", f'{s["users"]:,}'))
    if rm: details.append(("Removed", day(rm["date"])))
    paid = "Paid (donation)" if re.search(r"donat", how or "", re.I) else "Paid (ticket)" if re.search(r"ticket", how or "", re.I) else "Paid (subscription / gift sub)"
    details.append(("Cost", "N/A" if rm else {"free": "Free", "paid": paid}.get(cost, "—")))
    ic = cat_art(cat, 52, 70) if real_cat(cat) else ""
    cat_link = (f'<a class="cat-link" href="https://www.twitch.tv/directory/category/{e(re.sub(r"[^a-z0-9]+", "-", cat.lower()).strip("-"))}?filter=drops" target="_blank" rel="noopener">'
                + (f'<img class="cat-ic" src="{e(ic)}" alt="" loading="lazy">' if ic else "") + f'{e(cat)}</a>') if real_cat(cat) else (e(cat) or "—")
    cats = [c for c in ((ev or {}).get("categories") or []) if c]
    if cats:
        def chip(c):
            a = cat_art(c, 52, 70)
            return (f'<a class="cat-link" href="https://www.twitch.tv/directory/category/{e(re.sub(r"\s+", "-", re.sub(r"[:'’]", "", c.lower())))}?filter=drops" target="_blank" rel="noopener">'
                    + (f'<img class="cat-ic" src="{e(a)}" alt="" loading="lazy">' if a else "") + f'{e(c)}</a>')
        cat_link = '<div class="cat-list">' + "".join(chip(c) for c in cats) + '</div>'
    eventish = bool(info.get("objective") or info.get("category"))
    avail = [("Status", "Removed from Twitch" if rm else ("Ended (dates were never announced)" if stale else {"live": "Active", "soon": "Upcoming", "ended": "Ended", "tba": "Date not announced"}[st]) if ev
                        else ("Ended — exact dates weren't recorded" if eventish else "Not a timed event")),
             ("Objective", e(how) if how else "—"), ("Category", cat_link),
             ("Channels", ("Any channel in these categories with Drops enabled." if cats and not ev_channels(ev) else channels_html(ev, cat)) if ev else "Any"),
             ("Started", ev_time(ev, "start") if ev and ev.get("start") else ("Not recorded" if not ev and eventish else "—")),
             ("Ends", ev_time(ev, "end") if ev and ev.get("end") else ("Not recorded" if not ev and eventish else "—"))]
    dl = lambda rows: '<dl class="kv2">' + "".join(f"<dt>{k}</dt><dd>{v}</dd>" for k, v in rows) + "</dl>"
    def note_html(text):
        """A note may be several lines; lines that start with "- " become a list, so a long note stays readable."""
        out, bullets = [], []
        for line in [l.strip() for l in str(text).split("\n") if l.strip()]:
            if line.startswith("- "): bullets.append(f"<li>{e(line[2:])}</li>"); continue
            if bullets: out.append("<ul class=\"ctx-list\">" + "".join(bullets) + "</ul>"); bullets = []
            out.append(f'<p class="ctx">{e(line)}</p>')
        if bullets: out.append('<ul class="ctx-list">' + "".join(bullets) + "</ul>")
        return "".join(out)
    context = (ev or {}).get("about") or (ev or {}).get("note") or (
        f'This badge was added to promote {ev["name"]}{f" in {len(cats)} eligible categories" if cats else " in the " + cat + " category" if real_cat(cat) else ""} on Twitch.' if ev else "No additional context yet. Follow twitch.tv/badge_db for updates.")
    rel = ""
    if related:
        rel = f'<h2>{"More from this event" if ev and len(ev.get("badges", [])) > 1 else "Recently added badges"}</h2><div class="blist">' + "".join(brow(r) for r in related) + "</div>"
    body = f"""<div class="page-head"><div><h1>{e(s['name'])}{' <span class="pill removed">Removed</span>' if rm else ''}</h1><p class="lead">Everything you need to know about this Twitch global badge.</p></div><div>{pills}</div></div>
<div class="bp-grid">
  <div class="card2"><h3>Images</h3><div class="sizes" style="--bp-bg:#18181b">{sizes}</div>{vers}</div>
  <div class="card2"><h3>Details</h3>{dl(details)}</div>
  <div class="card2"><h3>Availability</h3>{dl(avail)}</div>
  <div class="card2"><h3>Context</h3>{ctx_art(cat, CDN.format(s["img"]), ev["name"] if ev else s["name"])}{f'<p class="ctx">{e(rm["why"])} <a href="/badges/{e(rm["see"])}/">See the {e(rm["see_name"])}</a></p>' if rm else note_html(context)}{f'<a class="ctx-fig" href="{e(ev["note_img"])}" target="_blank" rel="noopener"><img src="{e(ev["note_img"])}" alt="{e(ev["name"])} rewards" loading="lazy" width="1280" height="720"></a>' if ev and ev.get("note_img") else ""}<h3 style="margin-top:18px">History</h3>{dl([("Added", day(s["added"]) or "Before tracking started")] + ([("Removed", day(rm["date"]))] if rm else []))}</div>
</div>{rel}"""
    ld_page = {"@context": "https://schema.org", "@type": "WebPage", "name": f"{s['name']} – Twitch Global Badge", "description": meta,
               "url": f"{SITE}/badges/{s['set']}/", "primaryImageOfPage": {"@type": "ImageObject", "url": CDN.format(s["img"])},
               "isPartOf": {"@type": "WebSite", "name": "Badge Database", "url": SITE + "/"}}
    if s["added"]: ld_page["datePublished"] = s["added"]
    return page(f"/badges/{s['set']}/", f"{s['name']} – Twitch Badge | Badge Database", meta, "badge",
                fills={'<div id="badgePage"></div>': f'<div id="badgePage">{body}</div>'},
                jsonld=[crumbs_ld(("Home", "/"), ("Global Badges", "/badges/"), (s["name"], None)), ld_page], image=CDN.format(s["img"]))

def global_page(sets, ev_of, by_img, now):
    rows = "".join(brow(s, state_of(ev_of.get(s["img"], (None, None))[0], by_img, now), (ev_of.get(s["img"], (None, {}))[1] or {}).get("cost")) for s in sets)
    return page("/badges/", f"All {len(sets)} Twitch Global Badges – Full List | Badge Database",
                f"The complete list of all {len(sets)} Twitch global badges with images, how to get each one, and when it is available. Updated automatically.",
                "global", fills={'<div class="count-line" id="gCount"></div>': f'<div class="count-line" id="gCount">{len(sets)} badge sets</div>',
                                 '<div class="blist" id="gridGlobal"></div>': f'<div class="blist" id="gridGlobal">{rows}</div>'},
                jsonld=[crumbs_ld(("Home", "/"), ("Global Badges", None))])

def ics_feed(events, by_img, now):
    """A calendar feed people can subscribe to: /events.ics. Deterministic, so a rebuild with no data
    change leaves the file untouched. Subscribed calendars re-read it, so edits and new events follow."""
    def esc(t):
        return str(t or "").replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\n", "\\n")
    def fold(line):                              # iCalendar lines are at most 75 octets
        out, cur = [], line
        while len(cur.encode()) > 73:
            cut = 73
            while len(cur[:cut].encode()) > 73: cut -= 1
            out.append(cur[:cut]); cur = " " + cur[cut:]
        out.append(cur); return out
    def stamp(iso, all_day):
        d = datetime.datetime.fromisoformat(iso.replace("Z", "+00:00"))
        return d.strftime("%Y%m%d") if all_day else d.strftime("%Y%m%dT%H%M%SZ")
    rows = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Badge Database//Twitch badge events//EN", "CALSCALE:GREGORIAN",
            "METHOD:PUBLISH", "X-WR-CALNAME:Twitch Badge Events", "X-WR-TIMEZONE:UTC",
            "X-WR-CALDESC:Every Twitch global badge event with its start and end time\\, from badgedatabase.com",
            "REFRESH-INTERVAL;VALUE=DURATION:PT3H", "X-PUBLISHED-TTL:PT3H"]
    keep_from = (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(days=90)).isoformat()
    def dt(iso): return datetime.datetime.fromisoformat(iso.replace("Z", "+00:00"))
    for ev in sorted([e for e in events if e.get("start") and e.get("end")], key=lambda e: e["start"]):
        if is_stale(ev, by_img, now) or ev["end"].replace("Z", "+00:00") < keep_from: continue   # the last 90 days and everything ahead
        names = [b.get("name", "") for b in ev.get("badges", [])]
        sets = [(by_img.get(b.get("img")) or {}).get("set") for b in ev.get("badges", [])]
        url = f"{SITE}/badges/{sets[0]}/" if len(sets) == 1 and sets[0] else f"{SITE}/timeline/"
        lines = [f"{b.get('name','')}: {b.get('how','')}" for b in ev.get("badges", [])]
        title = f"{ev.get('name')} ({', '.join(names)})" if names else str(ev.get("name"))
        # one short timed entry at the exact start and one at the exact end: calendars convert UTC to local time
        if ev.get("time_tba") or ev.get("end_tba"): continue        # no guessed times in the feed
        for kind, iso, word in (("start", ev["start"], "Starts"), ("end", ev["end"], "Ends")):
            at = dt(iso)
            desc = "\n".join([f"{title} {word.lower()} at {at.strftime('%b %-d, %H:%M')} UTC.", ""] + lines + ["", f"All badge events: {SITE}/timeline/"])
            rows += ["BEGIN:VEVENT", f"UID:{ev['id']}-{kind}@badgedatabase.com", f"DTSTAMP:{stamp(iso, False)}",
                     f"DTSTART:{stamp(iso, False)}", f"DTEND:{(at + datetime.timedelta(minutes=15)).strftime('%Y%m%dT%H%M%SZ')}",
                     f"SUMMARY:{esc(word + ': ' + str(ev.get('name')))}",
                     f"DESCRIPTION:{esc(desc)}", f"URL:{url}"]
            if real_cat(ev.get("category")): rows.append(f"CATEGORIES:{esc(ev['category'])}")
            rows += ["TRANSP:TRANSPARENT", "END:VEVENT"]
    rows.append("END:VCALENDAR")
    return "\r\n".join(x for line in rows for x in fold(line)) + "\r\n"

def timeline_page(events, by_img, now):
    def card(ev, b, st):
        s = by_img.get(b.get("img"))
        href = f"/badges/{s['set']}/" if s else "/timeline/"
        cost = {"free": "Free", "paid": "Sub / paid"}.get(b.get("cost"), "TBA")
        when = {"live": f"Ends {day(ev['end'])}", "soon": f"Starts {day(ev['start'])}", "tba": "Dates not announced"}[st]
        cat = f' · {e(ev["category"])}' if ev.get("category") not in (None, "", "Unknown") else ""
        return (f'<a class="ev {st}" href="{href}"><span class="top">{tile(b.get("img"), b.get("name"))}<span><span class="title">{e((s or {}).get("name") or b["name"])}</span>'
                f'<span class="cat">{e(ev.get("name"))}{cat}</span></span></span><span class="obj">{e(b.get("how") or "")}</span>'
                f'<span class="foot"><span class="st {st}"></span><span class="lbl">{when}</span><span class="pill {b.get("cost") or "na"}">{cost}</span></span></a>')
    groups = {"live": [], "soon": [], "tba": []}
    for ev in events:
        st = status(ev, now)
        if st == "tba" and is_stale(ev, by_img, now): continue
        if st in groups:
            for b in ev.get("badges", []): groups[st].append((ev, b))
    # newest badges first (day Twitch added the badge, then start); sort is stable, so an event's badges keep their order
    groups["live"].sort(key=lambda x: ((by_img.get(x[1].get("img")) or {}).get("added") or x[0]["start"][:10], x[0]["start"]), reverse=True)
    groups["soon"].sort(key=lambda x: x[0]["start"])
    groups["tba"].sort(key=lambda x: (by_img.get(x[1].get("img")) or {}).get("added") or "", reverse=True)  # no dates: newest first
    fills = {}
    for key, cid, nid in (("live", "evLive", "nLive"), ("soon", "evSoon", "nSoon"), ("tba", "evTba", "nTba")):
        fills[f'<div class="events" id="{cid}"></div>'] = f'<div class="events" id="{cid}">' + ("".join(card(ev, b, key) for ev, b in groups[key]) or '<div class="empty">Nothing here right now.</div>') + "</div>"
        fills[f'<span class="n" id="{nid}"></span>'] = f'<span class="n" id="{nid}">{len(groups[key]) or ""}</span>'
    n = len(groups["live"])
    return page("/timeline/", f"{n} Twitch Badges Available Now – Timeline | Badge Database",
                f"{n} Twitch global badges can be earned right now. See what each one needs, when it ends, and which badges are coming next.",
                "timeline", fills=fills, jsonld=[crumbs_ld(("Home", "/"), ("Timeline", None))])

CL_TAG = {"new": "New", "improved": "Improved", "fixed": "Fixed"}
def changelog_page(rows):
    """/changelog/ from changelog.json (same markup as app.js renderChangelog)."""
    rows = sorted([r for r in rows if isinstance(r, dict) and r.get("date")], key=lambda r: r["date"], reverse=True)
    arts = "".join(
        f'<article class="cl-entry" id="v{e(r["date"])}"><div class="cl-date"><time datetime="{e(r["date"])}">{day(r["date"])}</time></div>'
        f'<div class="cl-body"><h2>{e(r.get("title"))}</h2><ul>'
        + "".join(f'<li><span class="cl-tag {e(i.get("type"))}">{CL_TAG.get(i.get("type"), e(i.get("type")))}</span><span>{e(i.get("text"))}</span></li>' for i in r.get("items", []))
        + "</ul></div></article>" for r in rows)
    since = f" since {day(rows[-1]['date'])}" if rows else ""
    return page("/changelog/", "Changelog | Badge Database",
                "Every update to Badge Database: new pages, improvements and fixes, newest first.", "changelog",
                fills={'<div class="cl-list" id="clList"></div>': f'<div class="cl-list" id="clList">{arts}</div>',
                       '<div class="count-line" id="clCount"></div>': f'<div class="count-line" id="clCount">{len(rows)} updates{since}</div>'},
                jsonld=[crumbs_ld(("Home", "/"), ("Changelog", None))])

def channel_page(rows):
    shown = rows[:240]
    items = "".join(f'<a class="brow" href="/channel/{e(r[1])}/" data-cbadge="{e(r[1])}">{tile(r[1], r[0])}<span class="t"><span class="n">{e(r[0])}</span>'
                    f'<span class="m"><span class="pill {e(r[6])}">{CTYPE.get(r[6], r[6])}</span><span class="ch">{e(r[4] or r[3])}</span>{"<span>· " + day(r[2]) + "</span>" if r[2] else ""}</span></span></a>'
                    for r in shown if len(r) >= 7)
    chans = len({r[3] for r in rows if len(r) > 3})
    return page("/channel/", f"{len(rows):,} Twitch Channel Badges – Sub, Watch & Top Supporter | Badge Database",
                f"Browse {len(rows):,} Twitch channel campaign badges from {chans} channels — sub badges, watch-time badges and top-supporter badges, collected automatically.",
                "channel", fills={'<div class="count-line" id="chCount"></div>': f'<div class="count-line" id="chCount">{len(rows):,} campaign badges from {chans} channels</div>',
                                  '<div class="blist" id="gridChannel"></div>': f'<div class="blist" id="gridChannel">{items}</div>'},
                jsonld=[crumbs_ld(("Home", "/"), ("Channel Badges", None))])

EMOTE = "https://static-cdn.jtvnw.net/emoticons/v2/{}/default/dark/2.0"
def emotes_page(rows):
    live = [r for r in rows if len(r) >= 5 and r[4] != 0]
    # tracked emotes by first-seen date; the rest by Twitch's own (chronological) list order
    order = {r[0]: i for i, r in enumerate(rows)}
    live.sort(key=lambda r: (r[2] or "", order.get(r[0], 0)), reverse=True)
    items = "".join(f'<button class="emo" data-emote="{e(r[0])}"><span class="pic"><img src="{EMOTE.format(e(r[0]))}" alt="{e(r[1])}" loading="lazy"></span><b>{e(r[1])}</b>'
                    f'<small>{"<span class=\"pill anim\">Animated</span>" if r[3] == 1 else ""}{"Added " + day(r[2]) if r[2] else ""}</small></button>' for r in live)
    return page("/emotes/", f"All {len(live)} Twitch Global Emotes – Full List | Badge Database",
                f"Browse all {len(live)} Twitch global emotes that anyone can use in any chat, including animated ones and the newest additions. Updated automatically.",
                "emotes", fills={'<div class="count-line" id="eCount"></div>': f'<div class="count-line" id="eCount">{len(live)} global emotes</div>',
                                 '<div class="egrid" id="gridEmotes"></div>': f'<div class="egrid" id="gridEmotes">{items}</div>'},
                jsonld=[crumbs_ld(("Home", "/"), ("Global Emotes", None))])

def popularity_page(sets, pop):
    ranked = sorted([s for s in sets if s["users"] > 0], key=lambda s: -s["users"])
    if not ranked:
        return page("/popularity/", "Twitch Badge Popularity | Badge Database", "Which Twitch badges people use most.", "popularity")
    total, top = sum(s["users"] for s in ranked), ranked[0]
    comp = lambda n: (f"{n/1e6:.1f}".rstrip("0").rstrip(".") + "M") if n >= 1e6 else (f"{round(n/1e3)}K" if n >= 1e4 else f"{n:,}")
    rows = "".join(f'<a class="prow{" top" if i < 3 else ""}" href="/badges/{e(s["set"])}/"><span class="rank">{i+1}</span><img src="{CDN.format(s["img"])}" alt="" loading="lazy">'
                   f'<span><span class="nm">{e(s["name"])}</span><span class="bar"><i style="width:{max(0.6, s["users"]/top["users"]*100):.2f}%"></i></span></span>'
                   f'<span class="num">{s["users"]:,}<small>{s["users"]/total*100:.{1 if s["users"]/total >= .01 else 2}f}%</small></span></a>' for i, s in enumerate(ranked))
    stats = (f'<div><b>{len(ranked)}</b><span>badges ranked</span></div><div><b>{comp(total)}</b><span>badge users counted</span></div>'
             f'<div><b>{e(top["name"])}</b><span>most used · {comp(top["users"])} users{" · updated " + day(pop["updated"]) if pop.get("updated") else ""}</span></div>')
    return page("/popularity/", "Twitch Badge Popularity – Most Used Badges Ranked | Badge Database",
                f"Every Twitch global badge ranked by how many users wear it. {top['name']} leads with {top['users']:,} users. Updated daily.",
                "popularity", fills={'<div class="pop-stats" id="popStats"></div>': f'<div class="pop-stats" id="popStats">{stats}</div>',
                                     '<div class="pop-list" id="popList"></div>': f'<div class="pop-list" id="popList">{rows}</div>'},
                jsonld=[crumbs_ld(("Home", "/"), ("Badge Popularity", None))])

def stats_page(sets, events, emotes, ev_of, now):
    yr = now[:4]; d30 = (datetime.date.fromisoformat(now[:10]) - datetime.timedelta(days=30)).isoformat()
    dated = [s for s in sets if s["added"]]
    this_year = sum(1 for s in dated if s["added"].startswith(yr)); last30 = sum(1 for s in dated if s["added"] >= d30)
    lens = [(datetime.datetime.fromisoformat(e["end"].replace("Z", "+00:00")) - datetime.datetime.fromisoformat(e["start"].replace("Z", "+00:00"))).days
            for e in events if e.get("start") and e.get("end")]
    lens = [l for l in lens if 0 < l < 120]; avg = round(sum(lens) / len(lens)) if lens else 0
    live_emotes = sum(1 for r in emotes if len(r) >= 5 and r[4] != 0)
    cards = [(len(sets), "global badge sets"), (this_year, f"added in {yr}"), (last30, "added in the last 30 days"),
             (f"{avg} days" if avg else "—", "average event length"), (live_emotes or "—", "global emotes")]
    cards_html = "".join(f'<div><b>{c if isinstance(c, str) else f"{c:,}"}</b><span>{l}</span></div>' for c, l in cards)
    by_cat = {}
    for s in sets:
        ev, evb = ev_of.get(s["img"], (None, None))
        cat = ev.get("category") if ev and ev.get("category") not in (None, "", "Unknown") else desc_info(s["desc"]).get("category", "")
        if cat and not re.search(r"eligible|categories|any |various|multiple", cat, re.I): by_cat[cat] = by_cat.get(cat, 0) + 1
    top = sorted(by_cat.items(), key=lambda kv: (-kv[1], kv[0]))[:10]
    cmax = top[0][1] if top else 1
    cats_html = "".join(f'<div class="st-row"><span class="st-c">{e(c)}</span><span class="st-track"><i style="width:{n/cmax*100:.1f}%"></i></span><b>{n}</b></div>' for c, n in top)
    years = {}
    for s in dated: years[s["added"][:4]] = years.get(s["added"][:4], 0) + 1
    ymax = max(years.values()) if years else 1
    years_html = "".join(f'<div class="st-row"><span class="st-c">{y}</span><span class="st-track"><i style="width:{n/ymax*100:.1f}%"></i></span><b>{n}</b></div>' for y, n in sorted(years.items(), reverse=True))
    years_html += f'<div class="st-row muted"><span class="st-c">Before tracking</span><span class="st-track"></span><b>{len(sets) - len(dated)}</b></div>'
    return page("/stats/", "Twitch Badge Statistics – How Many Twitch Badges Are There? | Badge Database",
                f"There are {len(sets)} Twitch global badge sets — {this_year} added in {yr} so far. See new badges per month, free vs paid badges and which games get the most.",
                "stats", fills={'<div class="st-cards" id="stCards"></div>': f'<div class="st-cards" id="stCards">{cards_html}</div>',
                                '<div id="stCats"></div>': f'<div id="stCats">{cats_html}</div>',
                                '<div class="st-years" id="stYears"></div>': f'<div class="st-years" id="stYears">{years_html}</div>'},
                jsonld=[crumbs_ld(("Home", "/"), ("Statistics", None))])

def categories_page(top):
    games = (top or {}).get("games") or []
    comp = lambda n: (f"{n/1e6:.1f}".rstrip("0").rstrip(".") + "M") if n >= 1e6 else (f"{round(n/1e3)}K" if n >= 1e4 else f"{n:,}")
    cards = "".join(f'<div class="catc"><a class="catc-art" href="https://www.twitch.tv/directory/category/{e(re.sub(r"[^a-z0-9]+", "-", g["name"].lower()).strip("-"))}" target="_blank" rel="noopener">'
                    f'<img src="{e((g.get("box") or "").replace("{width}", "285").replace("{height}", "380"))}" alt="{e(g["name"])}" loading="lazy"><span class="tc-rank">{i+1}</span></a>'
                    f'<div class="catc-b"><span class="catc-n">{e(g["name"])}</span><div class="catc-v"><b>{comp(g.get("viewers", 0))}</b> watching</div></div></div>'
                    for i, g in enumerate(games))
    top1 = games[0]["name"] if games else "Just Chatting"
    fills_note = {'<span id="catNoteN">Showing Twitch\'s most watched categories.</span>': f'<span id="catNoteN">Showing Twitch\'s {len(games)} most watched categories.</span>'} if games else {}
    return page("/categories/", "Top Twitch Categories Right Now – Most Watched Games | Badge Database",
                f"The most watched Twitch categories right now, led by {top1} — viewers, biggest streams and the badges you can earn in each. Updated every 15 minutes.",
                "categories", fills=({'<div class="cat-grid" id="catGrid"><div class="empty">Loading…</div></div>': f'<div class="cat-grid" id="catGrid">{cards}</div>', **fills_note} if cards else None),
                jsonld=[crumbs_ld(("Home", "/"), ("Top Categories", None))])

SEVENTV_IMG = "https://cdn.7tv.app/badge/{}/{}x.webp"
def seventv_page():
    """7TV's own badges: the data comes from bot/sevtv.py, the rows are rendered here so the page works without JS."""
    data = load("7tv.json", {}) or {}
    rows = data.get("badges") or []
    paints_n = len(data.get("paints") or [])
    def kind(b):
        tags, name = " ".join(b.get("tags") or []).lower(), b["name"].lower()
        if "sub" in tags or name.startswith("7tv subscriber"): return "sub"
        if any(w in name for w in ("admin", "moderator", "contributor", "translator", "owner", "helper", "event coordinator")): return "staff"
        return "event"
    items = []
    for b in rows:
        tags = " ".join(b.get("tags") or []).lower()
        meta = " · ".join(x for x in [b.get("desc") if b.get("desc", "").lower() != b["name"].lower() else "", day(b.get("added")) if b.get("added") else ""] if x)
        items.append(f'<a class="brow s7row go" href="/7tv/{e(b.get("slug") or "")}/" data-n="{e(b["name"].lower())}" data-t="{e(tags)}" data-a="{e(b.get("added") or "")}" data-k="{kind(b)}">'
                     f'<span class="tile s7tile"><img src="{SEVENTV_IMG.format(e(b["id"]), 2)}" srcset="{SEVENTV_IMG.format(e(b["id"]), 3)} 1.5x, {SEVENTV_IMG.format(e(b["id"]), 4)} 2x" alt="{e(b["name"])}" loading="lazy" width="36" height="36"></span>'
                     f'<span class="t"><span class="n">{e(b["name"])}</span><span class="m">{e(meta)}</span></span></a>')
    grid = f'<div class="blist" id="grid7">{"".join(items)}</div>'
    paints = data.get("paints") or []
    pit = []
    for i, pt in enumerate(paints):
        style = f'background-image:{pt["css"]}' + (f';filter:{pt["shadow"]}' if pt.get("shadow") else "")
        pit.append(f'<a class="p7row go{"" if i < 60 else " p7hid"}" href="/7tv/paint/{e(pt.get("slug") or "")}/" data-n="{e(pt["name"].lower())}" data-a="{e(pt.get("added") or "")}">'
                   f'<span class="p7name" style="{e(style)}">{e(pt["name"] or "Paint")}</span>'
                   f'<span class="p7meta">{e(day(pt.get("added")) if pt.get("added") else "")}</span></a>')
    pgrid = f'<div class="p7grid" id="grid7p" hidden>{"".join(pit)}</div>'
    return page("/7tv/", f"{len(rows)} 7TV Badges and {len(paints)} Paints – Full List | Badge Database",
                f"Every one of the {len(rows)} badges and {len(paints)} name paints on 7TV: subscriber tiers, event cosmetics and country badges, with the date each one was created.",
                "seventv", fills={'<div class="blist" id="grid7"></div>': grid,
                                  '<div class="p7grid" id="grid7p"></div>': pgrid,
                                  '<div class="count-line" id="s7Count"></div>': f'<div class="count-line" id="s7Count">{len(rows)} badges</div>'},
                jsonld=[crumbs_ld(("Home", "/"), ("7TV Badges", None))])

def s7_kind(b):
    tags, name = " ".join(b.get("tags") or []).lower(), (b.get("name") or "").lower()
    if "sub" in tags or name.startswith("7tv subscriber"): return "sub"
    if any(w in name for w in ("admin", "moderator", "contributor", "translator", "owner", "helper", "event coordinator")): return "staff"
    return "event"

S7_KIND_NAME = {"sub": "Subscriber tier", "staff": "7TV team", "event": "Event or shop"}

def s7_item_page(it, paint, siblings):
    """One page per 7TV badge or paint, so each one can be found and linked on its own."""
    name, uid = it["name"], it["id"]
    path = f"/7tv/paint/{it['slug']}/" if paint else f"/7tv/{it['slug']}/"
    img = SEVENTV_IMG.format(uid, 4)
    kind = "paint" if paint else s7_kind(it)
    style = f'background-image:{it["css"]}' + (f';filter:{it["shadow"]}' if it.get("shadow") else "") if paint else ""
    hero = (f'<div class="s7hero big" style="{e(style)}">{e(name)}</div>' if paint else
            f'<div class="hero-img"><span class="tile s7tile" style="width:128px;height:128px"><img src="{e(img)}" alt="{e(name)}" width="96" height="96"></span></div>')
    desc = (it.get("desc") or "").strip()
    rows = [("Type", "Name paint" if paint else "Badge · " + S7_KIND_NAME[kind]),
            ("Created", day(it.get("added")) or "Unknown"),
            ("Tags", e(", ".join(it.get("tags") or [])) if it.get("tags") else "—"),
            ("7TV ID", f'<code>{e(uid)}</code>')]
    dl = '<dl class="kv2">' + "".join(f"<dt>{k}</dt><dd>{v}</dd>" for k, v in rows) + "</dl>"
    rel = ""
    if siblings:
        rel = ('<h2>More 7TV ' + ("paints" if paint else "badges") + '</h2><div class="blist">' +
               "".join(f'<a class="brow go" href="/7tv/{"paint/" if paint else ""}{e(o["slug"])}/">'
                       + (f'<span class="tile s7tile"><span class="p7name" style="background-image:{e(o["css"])};font-size:15px">{e(o["name"][:3])}</span></span>' if paint
                          else f'<span class="tile s7tile"><img src="{SEVENTV_IMG.format(e(o["id"]), 2)}" alt="" loading="lazy" width="36" height="36"></span>')
                       + f'<span class="t"><span class="n">{e(o["name"])}</span><span class="m">{e(day(o.get("added")) or "")}</span></span></a>'
                       for o in siblings) + "</div>")
    what = ("name paint" if paint else "badge")
    body = f"""<div class="page-head"><div><h1>{e(name)}</h1><p class="lead">{e(desc) if desc and desc.lower() != name.lower() else f"A 7TV {what}, shown in chat for everyone running the 7TV extension."}</p></div></div>
<div class="bp-grid">
  <div class="card2"><h3>{"Preview" if paint else "Image"}</h3>{hero}{"" if paint else f'<p class="sub" style="margin-top:12px"><a href="{e(img)}" target="_blank" rel="noopener">Open full size ↗</a></p>'}</div>
  <div class="card2"><h3>Details</h3>{dl}</div>
</div>
<p class="attrib">This is a 7TV cosmetic, not a Twitch badge: it is only visible to people who use the <a href="https://7tv.app/" target="_blank" rel="noopener">7TV</a> extension. Data and artwork come from 7TV and its creators. Badge Database is an independent fan project with no affiliation to 7TV.</p>
{rel}"""
    title = f"{name} – 7TV {'Paint' if paint else 'Badge'} | Badge Database"
    meta = (f"{name}: a 7TV {what}" + (f", {desc}" if desc and desc.lower() != name.lower() else "") +
            (f", created {day(it.get('added'))}" if it.get("added") else "") + ". Only visible with the 7TV extension.")
    return path, page(path, title, meta[:300], "s7item",
                      fills={'<div id="s7Item"></div>': f'<div id="s7Item">{body}</div>',
                             '<span id="s7Crumb">Badge</span>': f'<span id="s7Crumb">{e(name)}</span>'},
                      jsonld=[crumbs_ld(("Home", "/"), ("7TV Badges & Paints", "/7tv/"), (name, None))],
                      image=None if paint else img)

def chat_lines(events, now):
    """Short plain-text lines a chat bot can read: one file per command, under Twitch's 500 character limit."""
    import datetime as _dt
    nd = _dt.datetime.fromisoformat(now.replace("Z", "+00:00"))
    def left(iso):
        d = _dt.datetime.fromisoformat(iso.replace("Z", "+00:00")) - nd
        h, m = divmod(int(d.total_seconds()) // 60, 60)
        return f"{h // 24}d {h % 24}h" if h >= 24 else (f"{h}h {m}m" if h else f"{m}m")
    def names(ev): return ", ".join(b.get("name", "") for b in ev.get("badges", []))
    note = load("chat.json", {}) or {}                     # a hand-written line for the quiet periods, with its own expiry
    if note.get("until") and note["until"] < now[:10]: note = {}
    NOT_FOR_VIEWERS = {"unity-guilds"}          # streamer-only events: nothing for chat to collect
    ok = lambda e: e.get("id") not in NOT_FOR_VIEWERS
    live  = [e for e in events if ok(e) and status(e, now) == "live" and e.get("end")]
    soon  = [e for e in events if ok(e) and status(e, now) == "soon" and e.get("start")
             and (_dt.datetime.fromisoformat(e["start"].replace("Z", "+00:00")) - nd).days < 21]
    live.sort(key=lambda e: e["end"]); soon.sort(key=lambda e: e["start"])
    free  = [e for e in live if any(b.get("cost") == "free" for b in e.get("badges", []))]
    ending = [e for e in live if (_dt.datetime.fromisoformat(e["end"].replace("Z", "+00:00")) - nd).total_seconds() < 48 * 3600]
    def pack(items, fmt, empty, cap=460):
        out = []
        for e in items:
            piece = fmt(e)
            if sum(len(x) + 3 for x in out) + len(piece) > cap: out.append("…"); break
            out.append(piece)
        return " · ".join(out) if out else empty
    files = {
      "chat/active.txt":  pack(live, lambda e: f"{names(e)} ({left(e['end'])} left)", "No badges are active right now."),
      "chat/soon.txt":    pack(soon, lambda e: f"{names(e)} (in {left(e['start'])})", note.get("soon") or "No new badge events have been announced yet. Active ones: !badges"),
      "chat/ending.txt":  pack(ending, lambda e: f"{names(e)} ends in {left(e['end'])}", "Nothing ends in the next 48 hours."),
      "chat/free.txt":    pack(free, lambda e: f"{names(e)} ({left(e['end'])} left)", "No free badges are active right now."),
    }
    # one rotating line for a chat timer: what is ending soonest, then what is next
    bits = []
    if ending: bits.append(f"Ending soon: {names(ending[0])} in {left(ending[0]['end'])}")
    elif live: bits.append(f"Active now: {names(live[0])} ({left(live[0]['end'])} left)")
    if soon: bits.append(f"Next up: {names(soon[0])} in {left(soon[0]['start'])}")
    elif live: bits.append(note.get("next") or "Nothing new announced yet, see !badges")
    bits.append("Full list: badgedatabase.com/timeline/ (!badges !soon)")
    # a seasonal greeting, live only inside its own window (UTC)
    for sea in note.get("seasonal") or []:
        if (sea.get("from") or "") <= now <= (sea.get("to") or "") and sea.get("text"):
            bits.insert(0, sea["text"]); break
    def cmd_list(items):
        seen, out = set(), []
        for e in items:
            c = (e.get("cmd") or "").strip().lower()
            if c and c not in seen: seen.add(c); out.append("!" + c.upper())
        return " ".join(out)
    newest = sorted(live, key=lambda e: e.get("start") or "", reverse=True)
    files["chat/commands.txt"] = (f"🚨 ACTIVE BADGES: {cmd_list(newest)} 🚨 Free only: !FREE 🚨 Sub only: !PAID 🚨 Upcoming: !SOON 🚨 Full list: badgedatabase.com/timeline"
                                  if cmd_list(newest) else "No badges are active right now. Full list: badgedatabase.com/timeline")
    files["chat/commands-free.txt"] = f"🆓 FREE BADGES (no sub needed): {cmd_list([e for e in newest if any(b.get('cost') == 'free' for b in e.get('badges', []))])} 🆓 Paid badges: !PAID 🆓 Full list: badgedatabase.com/timeline"
    files["chat/commands-paid.txt"] = f"💰 SUB/GIFT BADGES: {cmd_list([e for e in newest if any(b.get('cost') == 'paid' for b in e.get('badges', []))])} 💰 Free badges: !FREE 💰 PRIME SUBS DO NOT COUNT: !PRIME 💰 Full list: badgedatabase.com/timeline"
    files["chat/commands-soon.txt"] = (f"🔜 UPCOMING: {cmd_list(soon)} 🔜 Dates: badgedatabase.com/timeline" if cmd_list(soon)
                                       else "🔜 Nothing announced yet. Full list: badgedatabase.com/timeline")
    files["chat/timer.txt"] = " · ".join(bits)
    files["chat/count.txt"] = f"{len(live)} badge events active, {sum(len(e.get('badges', [])) for e in live)} badges to collect right now."
    return files

def faq_page():
    qa = re.findall(r'<details(?: open)?><summary>(.*?)</summary><div class="a">(.*?)</div></details>', TEMPLATE, flags=re.S)
    strip = lambda s: html.unescape(re.sub(r"<[^>]+>", "", s))
    ld = {"@context": "https://schema.org", "@type": "FAQPage",
          "mainEntity": [{"@type": "Question", "name": strip(q), "acceptedAnswer": {"@type": "Answer", "text": strip(a)}} for q, a in qa]}
    return page("/faq/", "FAQ – Twitch Badges Explained | Badge Database",
                "How to get Twitch badges, whether gifted subs or Prime count, what time zone the dates use, and how Badge Database tracks every badge.",
                "faq", jsonld=[crumbs_ld(("Home", "/"), ("FAQ", None)), ld])

# ---------------------------------------------------------------- main
def main():
    for g in (load("top-categories.json", {}).get("games") or []):
        if g.get("name") and g.get("box"): ART[g["name"].lower()] = g["box"]
    for k, g in (load("category-art.json", {}).get("games") or {}).items():
        if g.get("box"): ART[k] = g["box"]
    now = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    sets = [s for s in build_sets() if slug_ok(s["set"])]
    pop = load("popularity.json", {})
    if pop.get("counts"):
        for s in sets: s["users"] = pop["counts"].get(s["set"], 0)
    sets.sort(key=lambda s: (s["added"] or "0000", s["name"]), reverse=True)
    events = load("events.json", [])
    by_img, ev_of = {}, {}
    for s in sets:
        for v in s["versions"]: by_img[v["img"]] = s
    for ev in events:
        for b in ev.get("badges", []):
            if b.get("img"): ev_of[b["img"]] = (ev, b)
    changed = 0
    recent = [x for x in sets if x["set"] not in ("pinata-mvp", "pinata-breaker")][:8]
    for s in sets:
        ev, evb = ev_of.get(s["img"], (None, None))
        if not ev:
            for v in s["versions"]:
                if v["img"] in ev_of: ev, evb = ev_of[v["img"]]; break
        if ev and len(ev.get("badges", [])) > 1:
            related = [by_img[b["img"]] for b in ev["badges"] if b.get("img") in by_img and by_img[b["img"]]["set"] != s["set"]]
        else:
            related = [r for r in recent if r["set"] != s["set"]][:6]
        changed += write(f"badges/{s['set']}/index.html", badge_page(s, ev, evb, related, now, stale=is_stale(ev, by_img, now)))
    changed += write("badges/index.html", global_page(sets, ev_of, by_img, now))
    changed += write("timeline/index.html", timeline_page(events, by_img, now))
    changed += write("events.ics", ics_feed(events, by_img, now))
    for _p, _t in chat_lines(events, now).items(): changed += write(_p, _t + "\n")
    changed += write("7tv/index.html", seventv_page())
    s7 = load("7tv.json", {}) or {}
    s7_paths = []
    for paint, items in ((False, s7.get("badges") or []), (True, s7.get("paints") or [])):
        for i, it in enumerate(items):
            if not it.get("slug"): continue
            sib = [o for o in items[max(0, i - 3):i + 4] if o is not it and o.get("slug")][:6]
            path, html_ = s7_item_page(it, paint, sib)
            changed += write(path.strip("/") + "/index.html", html_)
            s7_paths.append((path, it.get("added") or None))
    changed += write("channel/index.html", channel_page(load("channel-badges.json", [])))
    changed += write("emotes/index.html", emotes_page(load("emotes.json", [])))
    changed += write("popularity/index.html", popularity_page(sets, pop))
    changed += write("categories/index.html", categories_page(load("top-categories.json", {})))
    changed += write("stats/index.html", stats_page(sets, events, load("emotes.json", []), ev_of, now))
    changed += write("faq/index.html", faq_page())
    changed += write("privacy/index.html", page("/privacy/", "Privacy Policy | Badge Database", "How Badge Database handles personal data: no accounts, no tracking cookies, which third-party services are used, and your rights under the GDPR.", "privacy"))
    changed += write("terms/index.html", page("/terms/", "Terms of Service | Badge Database", "Terms of Service for Badge Database, an independent fan project not affiliated with Twitch: accuracy of badge information, acceptable use and liability.", "terms"))
    changed += write("404.html", page("/404.html", "Page not found | Badge Database", "This page does not exist on Badge Database.", "notfound", noindex=True))
    changed += write("charity/index.html", page("/charity/", "Charity stream for St. Jude | Badge Database",
                     "Badge Database is raising money for St. Jude Children's Research Hospital on its 24/7 Twitch stream. Live total, how to donate and the Together For Good badges.", "charity"))
    changed += write("contact/index.html", page("/contact/", "Contact | Badge Database",
                     "Contact Badge Database: report a wrong date or missing badge, suggest a feature or send a content removal request.", "contact"))
    changed += write("leaderboard/index.html", page("/leaderboard/", "Badge Leaderboard (Coming Soon) | Badge Database",
                     "A ranking of Twitch's top badge collectors is coming soon to Badge Database.", "leaderboard",
                     jsonld=[crumbs_ld(("Home", "/"), ("Leaderboard", None))]))
    changelog = load("changelog.json", [])
    changed += write("changelog/index.html", changelog_page(changelog))
    changed += write("legal/index.html", page("/legal/", "Legal Notice | Badge Database",
                     "Operator, contact, hosting, trademark notice, content removal requests and data sources of Badge Database.", "legal"))
    urls = [("/", now[:10], "hourly", "1.0"), ("/timeline/", now[:10], "hourly", "0.9"), ("/badges/", now[:10], "daily", "0.9"),
            ("/channel/", now[:10], "daily", "0.8"), ("/emotes/", now[:10], "daily", "0.8"), ("/7tv/", now[:10], "daily", "0.7"), ("/popularity/", now[:10], "daily", "0.8"), ("/stats/", now[:10], "daily", "0.7"), ("/categories/", now[:10], "hourly", "0.7"), ("/faq/", None, "monthly", "0.5"), ("/charity/", now[:10], "daily", "0.6"), ("/legal/", None, "yearly", "0.2"), ("/contact/", None, "yearly", "0.3"),
            ("/leaderboard/", None, "weekly", "0.5"),
            ("/changelog/", max((r.get("date", "") for r in changelog if isinstance(r, dict)), default="") or None, "weekly", "0.4")]
    urls += [(f"/badges/{s['set']}/", s["added"] or None, "weekly", "0.7") for s in sets]
    urls += [(p_, lm, "monthly", "0.5") for p_, lm in s7_paths]
    sm = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
    for u, lm, cf, pr in urls:
        sm.append(f"  <url><loc>{SITE}{u}</loc>{f'<lastmod>{lm}</lastmod>' if lm else ''}<changefreq>{cf}</changefreq><priority>{pr}</priority></url>")
    sm.append("</urlset>")
    changed += write("sitemap.xml", "\n".join(sm) + "\n")
    changed += write("robots.txt", f"User-agent: *\nAllow: /\nDisallow: /admin/\n\nSitemap: {SITE}/sitemap.xml\n")
    print(f"pages: {len(sets)} badge pages + list/timeline/channel/faq, {changed} file(s) changed")

if __name__ == "__main__":
    main()
