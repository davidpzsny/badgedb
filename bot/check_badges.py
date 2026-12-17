"""
BadgeDB bot — runs on a schedule (GitHub Actions), compares Twitch's global
badge list with badges.json, and for every NEW badge:
  1. posts to X (@BadgeDatabase) with the badge image
  2. (optional) posts to a Discord webhook
  3. appends the badge to badges.json so the website updates too

Environment variables (set as GitHub Secrets):
  TWITCH_CLIENT_ID, TWITCH_CLIENT_SECRET
  X_API_KEY, X_API_SECRET, X_ACCESS_TOKEN, X_ACCESS_SECRET
  DISCORD_WEBHOOK   (optional)
  SITE_URL          (optional, e.g. https://badgedb.hu — only used in Discord,
                     NOT in X posts, because posts containing links cost more)
"""
import json, os, sys, io, time, datetime, requests

ROOT = os.path.join(os.path.dirname(__file__), "..")
DB = os.path.join(ROOT, "badges.json")
MAX_POSTS_PER_RUN = 5          # safety valve so one bad run can't burn credits
import re
# Twitch internal / placeholder sets that should be saved but never announced
JUNK = re.compile(r"beta_title|_beta$|^beta$|placeholder|default-creator-campaign", re.I)
def is_junk(b): return bool(JUNK.search(b["set"]) or JUNK.search(b["title"]))
DRY_RUN = os.environ.get("DRY_RUN") == "1"

# ---------- Twitch ----------
def twitch_global_badges():
    r = requests.post("https://id.twitch.tv/oauth2/token", params={
        "client_id": os.environ["TWITCH_CLIENT_ID"],
        "client_secret": os.environ["TWITCH_CLIENT_SECRET"],
        "grant_type": "client_credentials"}, timeout=30)
    r.raise_for_status()
    token = r.json()["access_token"]
    r = requests.get("https://api.twitch.tv/helix/chat/badges/global", headers={
        "Client-Id": os.environ["TWITCH_CLIENT_ID"],
        "Authorization": f"Bearer {token}"}, timeout=30)
    r.raise_for_status()
    out = []
    for s in r.json()["data"]:
        for v in s["versions"]:
            img_id = v["image_url_4x"].split("/badges/v1/")[1].split("/")[0]
            title = v.get("title") or s["set_id"].replace("-", " ").replace("_", " ").title()
            out.append({"set": s["set_id"], "version": v["id"], "title": title,
                        "img": img_id, "url": v["image_url_4x"],
                        "desc": v.get("description", "")})
    return out

# ---------- events.json: timeline entries, kept in sync with Twitch's own badge descriptions ----------
PLACEHOLDER_HOW = {"", "objective not announced yet.", "objective not confirmed yet.", "details not announced yet."}
def is_placeholder_how(h):
    h = (h or "").strip().lower()
    return h in PLACEHOLDER_HOW or h.startswith("watch in the category (exact time") or h.startswith("this badge was")

def slugify(t):
    return re.sub(r"[^a-z0-9]+", "-", t.lower()).strip("-")[:48] or "badge"

def parse_desc(desc):
    """Turn Twitch's badge description into structured info.
    e.g. 'This badge was earned by watching a streamer in the CONTROL Resonant category for 1 hour'
         -> {category: 'CONTROL Resonant', cost: 'free', how: 'Watch 60 minutes in the category.'}"""
    d = (desc or "").strip(); low = d.lower(); out = {}
    if not d: return out
    m = re.search(r"in the (.+?) category", d, re.I)
    if m: out["category"] = m.group(1).strip()
    mins = None
    m = re.search(r"for (\d+)\s*(hours?|minutes?|mins?)", low)
    if m: mins = int(m.group(1)) * (60 if m.group(2).startswith("hour") else 1)
    elif re.search(r"for (an|one) hour", low): mins = 60
    where = " in the category" if "category" in out else ""
    if re.search(r"subscrib|gift", low):
        out["cost"] = "paid"; out["how"] = f"Subscribe (Tier 1) or gift a Tier 1 sub{where}."
    elif "watch" in low:
        out["cost"] = "free"; out["how"] = (f"Watch {mins} minutes{where}." if mins else f"Watch a stream{where}.")
    elif re.search(r"cheer|bits", low):
        out["cost"] = "paid"; out["how"] = "Cheer Bits in a participating channel."
    m = re.search(r"(?:on|watching|to)\s+([A-Za-z0-9_]{3,25})(?:'s)?\s+channel", d)
    if m: out["channel"] = m.group(1)
    return out

_STOP = {"badge", "twitch", "elden", "ring", "the", "and", "launch", "event", "edition", "season", "supporter"}
def _words(t): return {w for w in re.findall(r"[a-z0-9]+", (t or "").lower()) if len(w) >= 4 and w not in _STOP}

def resolve_placeholders(events, title_to_img):
    """Badges entered before Twitch published them have no image. Link them to the real badge by name,
    or drop them once a real badge with a clearly matching name has joined the same event."""
    fixed = 0
    for ev in events:
        real = [b for b in ev.get("badges", []) if b.get("img")]
        keep = []
        for b in ev.get("badges", []):
            if b.get("img"): keep.append(b); continue
            img = title_to_img.get(_norm(b.get("name")))
            if img:
                if any(r["img"] == img for r in real): fixed += 1; continue          # already there -> drop the duplicate
                b["img"] = img; keep.append(b); fixed += 1; continue
            common = [w for r in real for w in _words(b.get("name")) & _words(r.get("name"))]
            if len(set(common)) >= 2 or any(len(w) >= 6 for w in common):
                fixed += 1; continue                                                # e.g. "Festering Bloody Finger" -> "Bloody Finger ELDEN RING"
            keep.append(b)
        ev["badges"] = keep
    return fixed

def load_events():
    try: return json.load(open(EV_DB, encoding="utf-8"))
    except Exception: return []

def save_events(events):
    json.dump(events, open(EV_DB, "w", encoding="utf-8"), ensure_ascii=False, indent=1)

def sync_events(desc_by_img, new_sets, title_to_img=None):
    """1) Fill placeholder fields of existing events from Twitch descriptions (never overwrites manual edits).
       2) Put newly discovered badge sets on the timeline, grouped by category / merged into a matching open event."""
    events = load_events(); changed = 0
    for ev in events:
        for b in ev.get("badges", []):
            desc = desc_by_img.get(b.get("img") or "")
            if not desc: continue
            info = parse_desc(desc)
            if desc != b.get("desc"): b["desc"] = desc; changed += 1
            if info.get("how") and is_placeholder_how(b.get("how")): b["how"] = info["how"]; changed += 1
            if info.get("cost") and b.get("cost") in (None, "", "na"): b["cost"] = info["cost"]; changed += 1
            if info.get("category") and ev.get("category") in (None, "", "Unknown"):
                ev["category"] = info["category"]; changed += 1
            if info.get("channel") and not ev.get("channel"): ev["channel"] = info["channel"]; changed += 1

    known_imgs = {b.get("img") for e in events for b in e.get("badges", [])}
    ids = {e["id"] for e in events}
    now = datetime.datetime.now(datetime.timezone.utc).isoformat()
    def open_event_for(cat):
        # only an event without dates yet (e.g. created a moment ago for another badge of the same campaign): an event
        # with dates or a channel list is a campaign of its own, so a new badge in that category gets a new event
        for e in events:
            if (e.get("category") or "").lower() != cat.lower(): continue
            if e.get("end") and e["end"] < now: continue          # already over
            if e.get("start") or e.get("channels"): continue
            return e
        return None
    def placeholder_for(title):
        # a badge entered by hand before Twitch published it (no image yet, same name) in an event that isn't over
        n = _norm(title)
        for e in events:
            if e.get("end") and e["end"] < now: continue
            for pb in e.get("badges", []):
                if not pb.get("img") and _norm(pb.get("name")) == n: return pb
        return None
    added = 0
    for b in new_sets:
        if b["img"] in known_imgs: continue
        info = parse_desc(b.get("desc"))
        pb = placeholder_for(b["title"])
        if pb:                                   # fill the hand-made entry instead of creating a second event
            pb["img"] = b["img"]
            if b.get("desc"): pb["desc"] = b["desc"]
            if info.get("how") and is_placeholder_how(pb.get("how")): pb["how"] = info["how"]
            if info.get("cost") and pb.get("cost") in (None, "", "na"): pb["cost"] = info["cost"]
            known_imgs.add(b["img"]); added += 1; continue
        badge = {"name": b["title"], "img": b["img"], "how": info.get("how") or "Objective not announced yet.",
                 "cost": info.get("cost") or "na"}
        if b.get("desc"): badge["desc"] = b["desc"]
        cat = info.get("category")
        target = open_event_for(cat) if cat else None
        if target:
            target["badges"].append(badge)
        else:
            eid = slugify(cat or b["set"] or b["title"])
            while eid in ids: eid += "-2"
            ids.add(eid)
            ev = {"id": eid, "name": cat or b["title"], "category": cat or "Unknown", "start": "", "end": "", "badges": [badge]}
            if info.get("channel"): ev["channel"] = info["channel"]
            events.insert(0, ev)
        known_imgs.add(b["img"]); added += 1
    linked = resolve_placeholders(events, title_to_img or {})
    if changed or added or linked:
        save_events(events)
        print(f"events.json: {added} new badge(s) on the timeline, {changed} field(s) filled from Twitch descriptions, {linked} placeholder(s) resolved")


# ---------- Twitch reward campaigns: dates, category, objective ----------
# The official Helix API has no start/end dates for badge rewards. twitch.tv itself loads them
# (Drops & Rewards page) from its internal GraphQL API — unofficial, may change without notice.
# Everything here is best-effort: if it fails, the rest of the bot keeps working.
GQL_CLIENT_ID = os.environ.get("TWITCH_GQL_CLIENT_ID") or "kimne78kx3ncx6brgo4mv6wki5h1ko"
GQL_OAUTH = (os.environ.get("TWITCH_GQL_OAUTH") or "").strip().removeprefix("OAuth ").strip()
GQL_HASH = os.environ.get("TWITCH_GQL_HASH") or "5a4da2ab3d5b47c9f9ce864e727b2cb346af1e3ea8b897fe8f704a97ff017619"
REWARD_QUERY = """query BadgeDBRewardCampaigns {
  rewardCampaignsAvailableToUser {
    id name brand startsAt endsAt status summary instructions externalURL aboutURL isSitewide
    game { id name displayName }
    unlockRequirements { subsGoal minuteWatchedGoal }
    rewards { id name earnableUntil bannerImage { image1xURL } thumbnailImage { image1xURL } }
  }
}"""

def fetch_reward_campaigns():
    if not GQL_OAUTH:
        print("twitch campaigns: skipped — add the TWITCH_GQL_OAUTH secret (a Twitch login token) to enable automatic dates")
        status("reward_campaigns", "skipped: no TWITCH_GQL_OAUTH secret")
        return []
    headers = {"Client-Id": GQL_CLIENT_ID, "Authorization": f"OAuth {GQL_OAUTH}", "Content-Type": "text/plain;charset=UTF-8",
               "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128 Safari/537.36"}
    attempts = [
        {"operationName": "BadgeDBRewardCampaigns", "query": REWARD_QUERY, "variables": {}},
        {"operationName": "ViewerDropsDashboard", "variables": {"fetchRewardCampaigns": True},
         "extensions": {"persistedQuery": {"version": 1, "sha256Hash": GQL_HASH}}},
    ]
    for body in attempts:
        try:
            r = requests.post("https://gql.twitch.tv/gql", json=body, headers=headers, timeout=30)
            j = r.json()
            if isinstance(j, list): j = j[0] if j else {}
            camps = ((j or {}).get("data") or {}).get("rewardCampaignsAvailableToUser")
            if camps is not None:
                print(f"twitch campaigns: {len(camps)} found via {body['operationName']}")
                for c in camps[:40]:
                    print(f"   - {c.get('name')} | {c.get('startsAt')} -> {c.get('endsAt')} | rewards: {[x.get('name') for x in c.get('rewards') or []]}")
                status("reward_campaigns", f"ok via {body['operationName']}: {len(camps)} campaigns: " +
                       "; ".join(f"{c.get('name')} ({(c.get('startsAt') or '')[:16]} -> {(c.get('endsAt') or '')[:16]})" for c in camps[:12])[:900])
                return camps
            err = str((j or {}).get('errors') or j)
            print(f"twitch campaigns: {body['operationName']} gave no data -> {err[:300]}")
            if "unauthenticated" in err.lower() or "401" in err:
                print("twitch campaigns: the TWITCH_GQL_OAUTH token was rejected — it may have expired (log out = token invalid). Copy a fresh auth-token.")
                status("reward_campaigns", "TWITCH_GQL_OAUTH token rejected (expired?): " + err[:200])
                return []
        except Exception as e:
            print(f"twitch campaigns: {body['operationName']} failed -> {e}")
    status("reward_campaigns", "no data from Twitch (see the run log)")
    return []

DROPS_QUERY = """query BadgeDBDropCampaigns {
  currentUser { dropCampaigns { id name status startAt endAt game { displayName } owner { name } } }
}"""
def fetch_drop_campaigns():
    """Drops campaigns visible to the helper account. Twitch's own badge campaigns are published by 'Twitch Gaming';
    returned in the same shape as reward campaigns (without rewards) so they date events by category/name."""
    if not GQL_OAUTH: return []
    # Twitch currently refuses this ("failed integrity check"). Don't hammer it every 15 minutes from the helper
    # account: after a refusal, try again at most once a day, so it starts working by itself if Twitch ever allows it.
    prev = load_json(os.path.join(ROOT, "status.json"), {}).get("drop_campaigns", {})
    if str(prev.get("msg", "")).startswith("not available") and str(prev.get("at", ""))[:10] == datetime.date.today().isoformat():
        print("drop campaigns: refused by Twitch earlier today — next try tomorrow"); return []
    headers = {"Client-Id": GQL_CLIENT_ID, "Authorization": f"OAuth {GQL_OAUTH}", "Content-Type": "text/plain;charset=UTF-8",
               "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128 Safari/537.36"}
    attempts = [
        {"operationName": "BadgeDBDropCampaigns", "query": DROPS_QUERY, "variables": {}},
        {"operationName": "ViewerDropsDashboard", "variables": {"fetchRewardCampaigns": False},
         "extensions": {"persistedQuery": {"version": 1, "sha256Hash": GQL_HASH}}},
    ]
    last = ""
    for body in attempts:
        try:
            j = requests.post("https://gql.twitch.tv/gql", json=body, headers=headers, timeout=30).json()
            if isinstance(j, list): j = j[0] if j else {}
            camps = (((j or {}).get("data") or {}).get("currentUser") or {}).get("dropCampaigns")
            if camps is not None:
                ours = [c for c in camps if "twitch" in ((c.get("owner") or {}).get("name") or "").lower()
                        and (c.get("status") or "").upper() in ("ACTIVE", "UPCOMING", "")]
                print(f"drop campaigns: {len(camps)} found via {body['operationName']}, {len(ours)} published by Twitch")
                for c in ours[:30]:
                    print(f"   - {c.get('name')} | {(c.get('game') or {}).get('displayName')} | {c.get('startAt')} -> {c.get('endAt')}")
                status("drop_campaigns", f"ok via {body['operationName']}: {len(camps)} total, {len(ours)} by Twitch: "
                       + "; ".join(f"{c.get('name')} ({(c.get('game') or {}).get('displayName')})" for c in ours[:12]))
                return [{"id": c.get("id"), "name": c.get("name"), "startsAt": c.get("startAt"), "endsAt": c.get("endAt"),
                         "game": c.get("game") or {}, "rewards": [], "kind": "drops"} for c in ours]
            last = str((j or {}).get("errors") or j)[:300]
            print(f"drop campaigns: {body['operationName']} gave no data -> {last}")
        except Exception as e:
            last = f"{body['operationName']} failed -> {e}"; print("drop campaigns:", last)
    status("drop_campaigns", f"not available: {last}")
    return []

def _norm(t): return re.sub(r"[^a-z0-9]+", "", (t or "").lower())

def _iso(t):
    if not t: return ""
    try: return datetime.datetime.fromisoformat(t.replace("Z", "+00:00")).astimezone(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    except Exception: return ""

def _how_from(c):
    req = c.get("unlockRequirements") or {}
    where = " in the category" if (c.get("game") and not c.get("isSitewide")) else ""
    subs, mins = req.get("subsGoal") or 0, req.get("minuteWatchedGoal") or 0
    if subs:
        return ("paid", f"Subscribe (Tier 1) or gift a Tier 1 sub{where}." if subs == 1 else f"Subscribe or gift {subs} subs{where}.")
    if mins:
        return ("free", f"Watch {mins} minutes{where}.")
    return (None, None)

def apply_campaigns(rows):
    """Match Twitch reward campaigns to our badges and fill dates/objective/category.
    Fields you edited in the admin page are marked *_src='manual' and are never overwritten."""
    camps = fetch_reward_campaigns()
    try: camps = camps + fetch_drop_campaigns()      # drops have no reward list: they only date events by category/name
    except Exception as e: print("drop campaigns: skipped ->", e)
    if not camps: return
    events = load_events()
    title_of = {r[1]: r[0] for r in rows}
    by_title = {}
    for r in rows: by_title.setdefault(_norm(r[0]), r[1])
    ev_of = {}
    for ev in events:
        for b in ev.get("badges", []):
            if b.get("img"): ev_of[b["img"]] = ev
    ids = {e["id"] for e in events}
    matched = changed = created = 0
    for c in camps:
        imgs = []
        for rw in c.get("rewards") or []:
            urls = " ".join(filter(None, [(rw.get("thumbnailImage") or {}).get("image1xURL"), (rw.get("bannerImage") or {}).get("image1xURL")]))
            hit = next((u for u in re.findall(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", urls) if u in title_of), None)
            if not hit:
                n = _norm(rw.get("name"))
                hit = by_title.get(n) or next((img for t, img in by_title.items() if len(t) >= 5 and (t == n or (len(n) >= 5 and (t in n or n in t)))), None)
            if hit and hit not in imgs: imgs.append(hit)
        if not imgs: continue
        matched += 1
        start, end = _iso(c.get("startsAt")), _iso(c.get("endsAt"))
        cat = ((c.get("game") or {}).get("displayName") or "").strip()
        cost, how = _how_from(c)
        ev = next((ev_of[i] for i in imgs if i in ev_of), None)
        if not ev:
            eid = slugify(c.get("name") or cat or title_of[imgs[0]])
            while eid in ids: eid += "-2"
            ids.add(eid); created += 1
            ev = {"id": eid, "name": c.get("name") or title_of[imgs[0]], "name_src": "twitch", "category": cat or "Unknown", "start": "", "end": "", "badges": []}
            events.insert(0, ev)
        before = json.dumps(ev, sort_keys=True)
        # dates: fill when empty, keep following Twitch unless you set them by hand
        if start and end and (not ev.get("start") or ev.get("dates_src") == "twitch"):
            ev["start"], ev["end"], ev["dates_src"] = start, end, "twitch"
        ev["twitch_campaign"] = c.get("id")
        if cat and ev.get("category") in (None, "", "Unknown"): ev["category"] = cat
        if c.get("name") and ev.get("name_src") != "manual":
            generic = {_norm(ev.get("category")), _norm("Unknown")} | {_norm(title_of.get(i, "")) for i in imgs}
            if _norm(ev.get("name")) in generic or ev.get("name_src") == "twitch":
                ev["name"], ev["name_src"] = c["name"], "twitch"
        if c.get("summary") and ev.get("about_src") != "manual": ev["about"] = c["summary"].strip()
        have = {b.get("img") for b in ev["badges"]}
        for img in imgs:
            if img not in have:
                ev["badges"].append({"name": title_of[img], "img": img, "how": "Objective not announced yet.", "cost": "na"}); ev_of[img] = ev
        for b in ev["badges"]:
            if b.get("img") not in imgs: continue
            if how and (is_placeholder_how(b.get("how")) or b.get("how_src") == "twitch") and b.get("how_src") != "manual":
                b["how"], b["how_src"] = how, "twitch"
            if cost and (b.get("cost") in (None, "", "na") or b.get("how_src") == "twitch"): b["cost"] = cost
        if json.dumps(ev, sort_keys=True) != before: changed += 1
    # Second pass: events still without Twitch dates, matched to a reward campaign by category or event name.
    # Only dates are taken over (the rewards themselves are in-game items, not the badge).
    by_event = {}
    for c in camps:
        g, n = _norm((c.get("game") or {}).get("displayName")), _norm(c.get("name"))
        s_, e_ = _iso(c.get("startsAt")), _iso(c.get("endsAt"))
        if not (s_ and e_): continue
        for ev in events:
            if ev.get("dates_src") == "manual" or (ev.get("start") and ev.get("dates_src") != "twitch"): continue
            cat, nm = _norm(ev.get("category")), _norm(ev.get("name"))
            # same category = identical, or one is a clear prefix of the other ("CONTROL Resonant" vs "CONTROL Resonant: Deluxe"),
            # but not a short family name ("Pokémon" must not match "Pokémon Legends: Z-A")
            same_cat = bool(g and cat and cat != _norm("Unknown") and (g == cat or ((g.startswith(cat) or cat.startswith(g)) and min(len(g), len(cat)) / max(len(g), len(cat)) >= 0.7)))
            same_name = n and nm and len(n) >= 6 and (n in nm or nm in n)
            if same_cat or same_name:
                by_event.setdefault(ev["id"], []).append((s_, e_, c.get("id")))
    by_id = {ev["id"]: ev for ev in events}
    cat_filled = 0
    for eid, wins in by_event.items():
        ev = by_id[eid]
        # several campaigns can match (e.g. one per reward); take the most common window, earliest end on ties
        counts = {}
        for w in wins: counts[(w[0], w[1])] = counts.get((w[0], w[1]), 0) + 1
        (s_, e_), _ = sorted(counts.items(), key=lambda kv: (-kv[1], kv[0][1]))[0]
        if ev.get("start") != s_ or ev.get("end") != e_:
            ev["start"], ev["end"], ev["dates_src"] = s_, e_, "twitch"
            ev["twitch_campaign"] = next(w[2] for w in wins if (w[0], w[1]) == (s_, e_))
            cat_filled += 1
    changed += cat_filled
    if changed or created:
        save_events(events)
    print(f"twitch campaigns: {matched} matched our badges by reward, {cat_filled} event(s) dated by category/name, {created} created")

# ---------- channel campaign badges (sub / watch / ranking) ----------
EV_DB = os.path.join(ROOT, "events.json")
CH_DB = os.path.join(ROOT, "channel-badges.json")
CH_STATE = os.path.join(ROOT, "channels-state.json")
CH_LIST = os.path.join(ROOT, "channels.txt")
CH_PER_RUN = 120            # channels checked per run
CH_RECHECK_HOURS = 24
CH_SKIP = {"streamdatabase"}      # channels never shown on the site: channel badges, live channels, top streams

def helix_get(token, path, params=None):
    r = requests.get("https://api.twitch.tv/helix/" + path, params=params or {}, timeout=30,
                     headers={"Client-Id": os.environ["TWITCH_CLIENT_ID"], "Authorization": f"Bearer {token}"})
    r.raise_for_status(); return r.json().get("data", [])

def app_token():
    r = requests.post("https://id.twitch.tv/oauth2/token", params={"client_id": os.environ["TWITCH_CLIENT_ID"],
        "client_secret": os.environ["TWITCH_CLIENT_SECRET"], "grant_type": "client_credentials"}, timeout=30)
    r.raise_for_status(); return r.json()["access_token"]

def load_json(path, default):
    try: return json.load(open(path, encoding="utf-8"))
    except Exception: return default

def crawl_channel_badges(token):
    db = [r for r in load_json(CH_DB, []) if len(r) < 4 or r[3] not in CH_SKIP]   # rows: [title, img, first_seen, channel_login, channel_display, set_id, type]
    state = {k: v for k, v in load_json(CH_STATE, {}).items() if k not in CH_SKIP}   # login -> {"id":..., "checked": iso}
    known = {r[1] for r in db}
    now = datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None); now_iso = now.isoformat(timespec="seconds")

    # candidates: manual list + top live streams
    wanted = {}
    if os.path.exists(CH_LIST):
        for line in open(CH_LIST, encoding="utf-8"):
            l = line.strip().lower().lstrip("@")
            if l and not l.startswith("#"): wanted[l] = None
    try:
        for st in helix_get(token, "streams", {"first": 100}):
            wanted[st["user_login"].lower()] = (st["user_id"], st["user_name"])
    except Exception as e: print("streams lookup failed:", e)
    for l in CH_SKIP: wanted.pop(l, None)

    # resolve ids for manual names
    need_ids = [l for l, v in wanted.items() if v is None and not state.get(l, {}).get("id")]
    for i in range(0, len(need_ids), 100):
        try:
            for u in helix_get(token, "users", [("login", l) for l in need_ids[i:i+100]]):
                wanted[u["login"].lower()] = (u["id"], u["display_name"])
        except Exception as e: print("users lookup failed:", e)

    due = []
    for login, v in wanted.items():
        st = state.get(login, {})
        if v: st["id"], st["display"] = v
        if not st.get("id"): continue
        last = st.get("checked")
        if not last or (now - datetime.datetime.fromisoformat(last)).total_seconds() > CH_RECHECK_HOURS * 3600:
            due.append(login)
        state[login] = st
    due.sort(key=lambda l: state[l].get("checked") or "")   # least-recently-checked first
    added = 0
    for login in due[:CH_PER_RUN]:
        st = state[login]
        try:
            for sset in helix_get(token, "chat/badges", {"broadcaster_id": st["id"]}):
                sid = sset["set_id"]
                if not sid.startswith("campaign-"): continue
                typ = "sub" if sid.endswith("-sub") else "watch" if sid.endswith("-mw") else "ranking" if sid.endswith("-ranking") else "other"
                for v in sset["versions"]:
                    img = v["image_url_4x"].split("/badges/v1/")[1].split("/")[0]
                    if img in known: continue
                    known.add(img); added += 1
                    db.insert(0, [v.get("title") or sid, img, now_iso[:10], login, st.get("display") or login, sid, typ])
        except Exception as e: print("channel", login, "failed:", e)
        st["checked"] = now_iso
    json.dump(db, open(CH_DB, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    json.dump(state, open(CH_STATE, "w", encoding="utf-8"), separators=(",", ":"))
    print(f"channel badges: checked {min(len(due), CH_PER_RUN)} channels, {added} new campaign badges, {len(db)} total")

# ---------- global emotes (official Helix API) ----------
EMOTES_DB = os.path.join(ROOT, "emotes.json")      # rows: [id, name, first_seen, animated(0/1), active(0/1), removed_date]
def sync_emotes(token):
    data = helix_get(token, "chat/emotes/global")          # helix_get already returns the "data" list
    if not data:
        print("global emotes: none returned"); return
    first_run = not os.path.exists(EMOTES_DB)
    rows = load_json(EMOTES_DB, [])
    by_id = {r[0]: r for r in rows}
    today = datetime.date.today().isoformat()
    live_ids, new = set(), []
    for e in data:
        eid = e.get("id"); live_ids.add(eid)
        animated = 1 if "animated" in (e.get("format") or []) else 0
        if eid in by_id:
            r = by_id[eid]
            while len(r) < 6: r.append("")
            r[1], r[3], r[4], r[5] = e.get("name", r[1]), animated, 1, ""
        else:
            r = [eid, e.get("name", ""), "" if first_run else today, animated, 1, ""]
            rows.append(r); by_id[eid] = r            # file stays oldest → newest, like Twitch's own list
            if not first_run: new.append(r[1])
    removed = []
    for r in rows:
        while len(r) < 6: r.append("")
        if r[0] not in live_ids and r[4] != 0:     # removed from the global set: keep it in the archive with the date
            r[4], r[5] = 0, today; removed.append(r[1])
    before = open(EMOTES_DB, encoding="utf-8").read() if os.path.exists(EMOTES_DB) else ""
    out = json.dumps(rows, ensure_ascii=False, separators=(",", ":"))
    if out != before:
        open(EMOTES_DB, "w", encoding="utf-8").write(out)
    for r in [by_id[x] for x in by_id if by_id[x][1] in new][:5]:      # at most 5 Discord posts per run
        fmt = "animated" if r[3] else "static"
        try:
            discord_send("emote", {"title": f"New Twitch global emote: {r[1]}",
                "description": f"All global emotes: {site_url()}/emotes/", "url": f"{site_url()}/emotes/",
                "thumbnail": {"url": f"https://static-cdn.jtvnw.net/emoticons/v2/{r[0]}/{fmt}/dark/3.0"}, "color": 0x8B5CF6})
        except Exception as e:
            print(f"global emotes: Discord post failed for {r[1]} ->", e)
    status("emotes", f"{len(data)} live, {len(new)} new, {len(removed)} removed")
    print(f"global emotes: {len(data)} live, {len(new)} new, {len(removed)} removed" + (f" -> new: {', '.join(new[:10])}" if new else "")
          + (f" -> removed: {', '.join(removed[:10])}" if removed else "") + (" (first run: baseline saved)" if first_run else ""))

# ---------- badge popularity (public PotatBotat API, updated once a day) ----------
STATUS = {}                                          # small run report -> status.json (readable from the repo for debugging)
def status(key, msg):
    STATUS[key] = {"at": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"), "msg": str(msg)[:600]}
def write_status():
    try:
        old = load_json(os.path.join(ROOT, "status.json"), {})
        old.update(STATUS)
        json.dump(old, open(os.path.join(ROOT, "status.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    except Exception as e: print("status.json not written:", e)

POP_DB = os.path.join(ROOT, "popularity.json")      # {"updated": "YYYY-MM-DD", "source": ..., "counts": {set_id: users}}
POTAT_URL = "https://api.potat.app/twitch/badges"
def _find_list(j, depth=0):
    """First list of dicts anywhere in the response (handles {data:[...]}, {data:{badges:[...]}} etc.)."""
    if isinstance(j, list): return j
    if isinstance(j, dict) and depth < 4:
        for k in ("data", "badges", "results", "items"):
            if k in j:
                r = _find_list(j[k], depth + 1)
                if r: return r
        # {set_id: count} or {set_id: {...}} — checked before diving into the values
        if len(j) > 1 and all(isinstance(v, (int, float, dict)) and not isinstance(v, bool) for v in j.values()):
            return [dict(v, badge=k) if isinstance(v, dict) else {"badge": k, "user_count": v} for k, v in j.items()]
        for v in j.values():
            r = _find_list(v, depth + 1)
            if r and isinstance(r[0], dict): return r
    return []

def update_popularity(live):
    pop = load_json(POP_DB, {})
    today = datetime.date.today().isoformat()
    if pop.get("updated") == today:
        return
    try:
        r = requests.get(POTAT_URL, timeout=40, headers={"User-Agent": "BadgeDatabase (badgedatabase.com)", "Accept": "application/json"})
        print(f"popularity: potat.app answered HTTP {r.status_code}, {len(r.content)} bytes")
        status("popularity_http", f"HTTP {r.status_code}, {len(r.content)} bytes, starts with: {r.text[:300]}")
        j = r.json()
    except Exception as e:
        print("popularity: request failed ->", e); status("popularity", f"request failed: {e}"); return
    items = _find_list(j)
    if not items:
        print(f"popularity: unexpected response -> {str(j)[:400]}"); status("popularity", f"unexpected response: {str(j)[:400]}"); return
    print(f"popularity: {len(items)} rows, first row: {str(items[0])[:300]}")
    sets = {b["set"] for b in live}
    by_title = {_norm(b["title"]): b["set"] for b in live}
    by_img = {b["img"]: b["set"] for b in live}
    uuid_re = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
    counts = {}
    for it in items:
        if not isinstance(it, dict): continue
        flat = dict(it)
        for k, v in it.items():                                  # one level of nesting, e.g. {"badge": {"set_id": ..}}
            if isinstance(v, dict): flat.update({f"{k}_{kk}": vv for kk, vv in v.items()})
        nums = [(k, v) for k, v in flat.items() if isinstance(v, (int, float)) and not isinstance(v, bool)]
        pref = [v for k, v in nums if re.search(r"user|count|total|amount|seen", k, re.I)]
        n = pref[0] if pref else (max(v for k, v in nums) if nums else None)
        if n is None: continue
        strs = [str(v) for v in flat.values() if isinstance(v, str)]
        sid = next((v for v in strs if v in sets), None)
        if not sid:
            sid = next((by_img[u] for v in strs for u in uuid_re.findall(v) if u in by_img), None)
        if not sid:
            sid = next((by_title[_norm(v)] for v in strs if _norm(v) in by_title), None)
        if sid: counts[sid] = max(counts.get(sid, 0), int(n))    # multi-version sets: the largest version
    if not counts:
        print(f"popularity: could not match any badge -> first row {str(items[0])[:300]}"); status("popularity", f"no badge matched, first row: {str(items[0])[:300]}"); return
    sdb = pop.get("sdb") or {}                                  # overlay user counts from /admin/ (stream overlay): kept
    json.dump({"updated": today, "source": "PotatBotat (potat.app)", "counts": dict(sorted(counts.items(), key=lambda kv: -kv[1])),
               **({"sdb": sdb, "sdb_updated": pop.get("sdb_updated")} if sdb else {})},
              open(POP_DB, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    top = max(counts, key=counts.get)
    print(f"popularity: {len(counts)} badge sets updated (top: {top} {counts[top]:,})")
    status("popularity", f"ok: {len(counts)} badge sets, top {top} {counts[top]:,}")

# ---------- "Now available" posts when a badge event starts ----------
X_LIVE_POSTS = (os.environ.get("X_LIVE_POSTS") or "1").strip().lower() not in ("0", "false", "no", "off")
LIVE_WAIT_MIN = 2           # if an event starts within this many minutes, wait for it and post on time. Kept short: the
                            # bot runs every 5 minutes, and a long wait would hold back everything else (e.g. live.json,
                            # which the stream overlay uses to follow badge_db's category)
LIVE_LATE_MIN = 90          # never announce an event that started longer ago than this
def _dt(t): return datetime.datetime.fromisoformat(t.replace("Z", "+00:00"))

def _name_parts(badges_meta):
    """(shared part, short names): 'TwitchCon 2026 - San Diego - BeachBall', '... - Taco' -> ('TwitchCon 2026 - San Diego',
    ['BeachBall', 'Taco']). Without a shared part: ('', the names)."""
    names = [m["title"] for m in badges_meta]
    if len(names) > 1:
        p = os.path.commonprefix(names)
        cut = max(p.rfind(" - "), p.rfind(" – "), p.rfind(": "))
        if cut >= 3:
            short = [n[cut:].lstrip(" -–:").strip() for n in names]
            if all(short): return p[:cut].strip(), short
    return "", names

def with_category(how, ev):
    """'... in the category.' -> '... in the Metaphor: ReFantazio category.' so posts name the category."""
    if not how or "in the category" not in how: return how
    if len(ev.get("categories") or []) > 1: return how.replace("in the category", "in one of the eligible categories")
    cat = (ev.get("category") or "").split(" · ")[0].strip()
    if not cat or cat.lower() in ("unknown", "various", "multiple") or re.search(r"\d+ (eligible )?categories", cat, re.I): return how
    return how.replace("in the category", f"in the {cat} category")

def live_title(badges_meta, ev=None):
    if ev and ev.get("_title"): return ev["_title"]             # one half of a split event: "GTA VI (Watch)"
    pre, names = _name_parts(badges_meta)
    if pre:
        return f"{pre}: " + " & ".join(names[:2]) + (f" + {len(names) - 2} more" if len(names) > 2 else "")
    if len(names) > 2 and ev and ev.get("name"):                # many badges without a shared name: the event
        return f"{ev['name']} ({len(names)} badges)"
    return " & ".join(names[:2]) + (f" + {len(names) - 2} more" if len(names) > 2 else "")

def objective_lines(ev, badges_meta):
    """[(line, badges on it)]: one line when every badge has the same objective, else one line per objective with the
    (short) names of its badges."""
    _, names = _name_parts(badges_meta)
    cat = (ev.get("category") or "").split(" · ")[0].strip().lower()
    named = bool(cat) and cat in live_title(badges_meta, ev).lower()   # the title already says the category: not again per line
    obj = lambda h: re.sub(r"\s+in the category(?=[\s.,;:]|$)", "", h) if named else with_category(h, ev)
    how_of = {b.get("img"): obj((b.get("how") or "").strip()) for b in ev.get("badges", []) if b.get("img")}
    hs = [how_of.get(m["img"], "") for m in badges_meta]
    chain = [re.match(r"^(.+?) for (\d+) days?\.?$", h, re.I) for h in hs]
    if len(hs) > 2 and all(chain) and len({c.group(1).lower() for c in chain}) == 1:
        pre = re.sub(r"\s+in the [^,]+ category$|\s+in the category$", "", chain[0].group(1))
        return [(pre + ":", 0)] + [(f"• {n}: {c.group(2)} day{'' if c.group(2) == '1' else 's'}", 1) for n, c in zip(names, chain)]
    groups = {}
    for n, m in zip(names, badges_meta):
        h = how_of.get(m["img"], "")
        if h: groups.setdefault(h, []).append(n)
    if len(groups) == 1 and len(next(iter(groups.values()))) == len(badges_meta):
        h = next(iter(groups)); return [(h, len(badges_meta))]
    return [(f"• {', '.join(ns)}: {h}", len(ns)) for h, ns in groups.items()]

def compose_post(head, items, tail, limit=280):
    """head + as many WHOLE objective lines as fit + tail (X's weighted length). Nothing is cut in the middle: lines that
    don't fit are left out and counted ("+N more badges"); a single long objective keeps its first whole sentences."""
    def build(ls, more=0):
        extra = [f"• +{more} more badge{'s' if more > 1 else ''}, details in the reply"] if more else []
        body = "\n".join(ls + extra)
        return f"{head}\n\n{body}{tail}" if body else head + tail
    lines = [t for t, _ in items]
    bare = tail.replace("\n#Twitch #TwitchBadges", "")
    cut = lambda l: re.sub(r"^(• [^:]+: [^:]+?):\s.*$", r"\1.", l)   # "• Golden Iguana: Unlock all nine other GTA VI badges."
    tries = [lines]
    for i in range(len(lines) - 1, -1, -1):                          # shorten from the last line up, one at a time
        tries.append(lines[:i] + [cut(l) for l in lines[i:]])
    for ls in tries:                                                 # everything visible first (hashtags go before content)
        for tl in (tail, bare):
            t = f"{head}\n\n" + "\n".join(ls) + tl if ls else head + tl
            if _xlen(t) <= limit: return t
    for k in range(len(lines), 0, -1):
        more = sum(n for _, n in items[k:]) if len(items) > 1 else 0
        t = build(lines[:k], more)
        if _xlen(t) <= limit: return t
    if lines:
        sents = re.split(r"(?<=[.!?])\s+", lines[0])
        for k in range(len(sents) - 1, 0, -1):
            t = build([" ".join(sents[:k])], sum(n for _, n in items[1:]))
            if _xlen(t) <= limit: return t
    return head + tail

def live_post_text(ev, badges_meta):
    title = live_title(badges_meta, ev)
    until = (_dt(ev["end"]).strftime("%b %-d") + " (end time not announced)") if ev.get("end_tba") \
            else _dt(ev["end"]).strftime("%b %-d, %H:%M UTC")
    head = f"🟢 Now available on Twitch: {title}"
    tail = f"\n\n⏳ Until {until}\n#Twitch #TwitchBadges"
    return compose_post(head, objective_lines(ev, badges_meta), tail)

SPLIT_POST_OVER = 4   # an event with more badges than this, both sub and watch ones, is posted as (Subscribe) + (Watch)

def post_parts(events):
    """The events as they are posted: a big event with sub AND watch badges (e.g. GTA VI, 10 badges) becomes two posts,
    "<name> (Subscribe)" and "<name> (Watch)", so every badge and objective fits (ids "<id>#Subscribe" / "<id>#Watch")."""
    out = []
    for ev in events:
        bs = ev.get("badges") or []
        paid = [b for b in bs if b.get("cost") == "paid"]; rest = [b for b in bs if b.get("cost") != "paid"]
        if len(bs) > SPLIT_POST_OVER and paid and rest:
            for part, sub in (("Subscribe", paid), ("Watch", rest)):
                out.append({**ev, "id": f"{ev['id']}#{part}", "name": f"{ev['name']} ({part})", "_title": f"{ev['name']} ({part})", "badges": sub})
        else:
            out.append(ev)
    return out

def announce_live(events, live):
    """Post once per event when it starts. Waits up to LIVE_WAIT_MIN minutes so the post lands on time."""
    if not X_LIVE_POSTS: return
    by_img = {b["img"]: b for b in live}
    posts = load_json(POSTS_DB, {})
    now = datetime.datetime.now(datetime.timezone.utc)
    due = []
    for ev in post_parts(events):
        if not ev.get("start") or not ev.get("end") or f"live:{ev['id']}" in posts: continue
        if "#" in ev["id"] and f"live:{ev['id'].split('#')[0]}" in posts: continue   # already posted as one event
        if ev.get("time_tba") or ev.get("end_tba"): continue     # the times are a guess: announce it only once Twitch confirms them
        start, end = _dt(ev["start"]), _dt(ev["end"])
        if end <= now: continue
        mins = (start - now).total_seconds() / 60
        if -LIVE_LATE_MIN <= mins <= LIVE_WAIT_MIN:
            meta = [by_img[b["img"]] for b in ev.get("badges", []) if b.get("img") in by_img]
            if meta: due.append((start, ev, meta))
    for start, ev, meta in sorted(due, key=lambda x: x[0])[:4]:
        wait = (start - datetime.datetime.now(datetime.timezone.utc)).total_seconds()
        if wait > 0:
            print(f"now-available: waiting {int(wait)}s for {ev['name']} to start")
            time.sleep(wait + 5)
        text = live_post_text(ev, meta)
        first = meta[0]
        if DRY_RUN:
            print("DRY_RUN now-available post:\n" + text); continue
        tweet_id = None
        try:
            import tweepy
            kw = dict(consumer_key=os.environ["X_API_KEY"], consumer_secret=os.environ["X_API_SECRET"],
                      access_token=os.environ["X_ACCESS_TOKEN"], access_token_secret=os.environ["X_ACCESS_SECRET"])
            media_ids = None
            try:
                pngs = [requests.get(m["url"], timeout=30).content for m in meta[:6]]   # every badge of the event on the image
                if len(meta) > 6: pngs += [b""] * (len(meta) - 6)                     # counted in the "+N" tile
                card = make_card(pngs, live_title(meta, ev), header="NOW AVAILABLE ON TWITCH",
                                 header_sub=("Get it before the end of " + _dt(ev["end"]).strftime("%b %-d")) if ev.get("end_tba")
                                            else "Get it before " + _dt(ev["end"]).strftime("%b %-d, %H:%M UTC"), accent=(52, 211, 153))
                api = tweepy.API(tweepy.OAuth1UserHandler(*kw.values()))
                media_ids = [api.media_upload(filename=f"{first['img']}-live.png", file=io.BytesIO(card)).media_id]
            except Exception as e:
                print("now-available: image failed, posting text only ->", e)
            resp = tweepy.Client(**kw).create_tweet(text=text, media_ids=media_ids)
            tweet_id = (resp.data or {}).get("id")
            print(f"now-available: posted for {ev['name']} -> {tweet_id}")
            discord_x(tweet_id)
        except Exception as e:
            print(f"now-available: X post failed for {ev['name']} ->", e)
        try:
            discord_send("live", {"title": f"🟢 Now available: {live_title(meta, ev)}",
                "description": text.split("\n\n", 1)[-1].replace("#Twitch #TwitchBadges", "").strip() + discord_links(meta),
                "url": f"{site_url()}/badges/{first['set']}/", "thumbnail": {"url": first["url"]}, "color": 0x34D399})
        except Exception as e:
            print("now-available: Discord post failed ->", e)
        # remember it (also when X failed, so it's never posted twice); the link reply follows like for new badges
        posts = load_json(POSTS_DB, {})
        posts[f"live:{ev['id']}"] = {"tweet": str(tweet_id) if tweet_id else "", "title": first["title"], "set": first["set"],
                                     **badge_list(meta),
                                     "posted": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
                                     "replied": False if tweet_id else "no tweet",
                                     **({} if tweet_id else {"x_text": text, "x_imgs": [m["url"] for m in meta[:6]],
                                                             "x_title": live_title(meta, ev), "x_kind": "live"}),
                                     "reply": "Objective, channels and exact dates: {url}"}
        json.dump(posts, open(POSTS_DB, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        status("now_available", f"{ev['name']} at {ev['start']} -> tweet {tweet_id}")

# ---------- where to watch right now: live streams for every running badge event (official Helix API) ----------
LIVE_DB = os.path.join(ROOT, "live.json")
OUR_CHANNEL = (os.environ.get("OUR_CHANNEL") or "badge_db").strip().lower()
GENERIC_CATEGORY = ("any", "various", "multiple", "eligible", "categories", "unknown", "twitchcon")

def update_live_channels(token, events, per_event=8):
    """live.json: the biggest live streams of each running event, from its own channel list or else its Twitch category.
    Our own channel goes first when it is live in that category (or in the event's channel list)."""
    now = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    prev = load_json(LIVE_DB, {})
    game_ids = dict(prev.get("game_ids") or {})                 # category name -> Twitch game id (cached between runs)

    def game_id(name):
        key = name.strip().lower()
        if key in game_ids: return game_ids[key]
        gid = ""
        try:
            hit = helix_get(token, "games", {"name": name.strip()})
            if hit: gid = hit[0]["id"]
            else:                                                # e.g. "ACE COMBAT 8" -> "ACE COMBAT 8: WINGS OF THEVE"
                for g in helix_get(token, "search/categories", {"query": name.strip(), "first": 5}):
                    if g.get("name", "").lower() == key or g.get("name", "").lower().startswith(key):
                        gid = g["id"]; break
        except Exception as e:
            print("live channels: category lookup failed for", name, "->", e)
        game_ids[key] = gid
        return gid

    def row(s):
        return {"login": s.get("user_login", ""), "name": s.get("user_name", ""), "viewers": s.get("viewer_count", 0),
                "title": (s.get("title") or "")[:100], "lang": s.get("language", ""), "game": s.get("game_name", ""),
                "sid": s.get("id", ""), "started": s.get("started_at", "")}

    ours = None
    try:
        hit = helix_get(token, "streams", {"user_login": OUR_CHANNEL, "type": "live"})
        if hit: ours = hit[0]
    except Exception as e:
        print("live channels: own channel check failed ->", e)

    out = {}
    for ev in events:
        if not ev.get("start") or not ev.get("end") or not (ev["start"] <= now < ev["end"]): continue
        chans = [c.strip().lower() for c in (ev.get("channels") or []) if c and c.strip()]
        streams, gid = [], ""
        try:
            if chans:                                            # the event names its channels: show the live ones
                for i in range(0, len(chans), 100):
                    streams += helix_get(token, "streams", [("user_login", c) for c in chans[i:i + 100]] + [("first", "100")])
                cat = (ev.get("category") or "").strip()            # ...and only while they stream the event's category
                if cat and not any(w in cat.lower() for w in GENERIC_CATEGORY) and "," not in cat:
                    gid = game_id(cat)
                    if gid: streams = [s for s in streams if s.get("game_id") == gid]
            else:
                cat = (ev.get("category") or "").strip()
                if not cat or any(w in cat.lower() for w in GENERIC_CATEGORY) or "," in cat: continue
                gid = game_id(cat)
                if not gid: continue
                streams = helix_get(token, "streams", {"game_id": gid, "first": 20, "type": "live"})
        except Exception as e:
            print("live channels: lookup failed for", ev.get("id"), "->", e); continue
        streams = sorted(streams, key=lambda x: -x.get("viewer_count", 0))
        rows = [row(s) for s in streams if s.get("user_login", "").lower() not in CH_SKIP | {OUR_CHANNEL}][:per_event]
        if ours and ((OUR_CHANNEL in chans and (not gid or ours.get("game_id") == gid)) if chans else (gid and ours.get("game_id") == gid)):
            rows.insert(0, dict(row(ours), ours=True))
        out[ev["id"]] = {"category": ev.get("category", ""), "game_id": gid, "streams": rows}

    # the stream overlay shows the badges of the category badge_db streams in: Twitch ids of upcoming events' categories
    # (next 14 days) and Twitch's own name for every id, so the overlay can match the channel's category exactly
    soon = (datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(days=14)).strftime("%Y-%m-%dT%H:%M:%SZ")
    upcoming = {}
    for ev in events:
        if not ev.get("start") or not (now < ev["start"] <= soon): continue
        cat = (ev.get("category") or "").strip()
        if not cat or any(w in cat.lower() for w in GENERIC_CATEGORY) or "," in cat: continue
        gid = game_id(cat)
        if gid: upcoming[ev["id"]] = gid
    ids = sorted({v["game_id"] for v in out.values() if v.get("game_id")} | set(upcoming.values()))
    game_names = {}
    try:
        for i in range(0, len(ids), 100):
            for g in helix_get(token, "games", [("id", x) for x in ids[i:i + 100]]): game_names[g["id"]] = g.get("name", "")
    except Exception as e:
        print("live channels: game names failed ->", e)

    try: announce_streams(ours and row(ours), out, events)
    except Exception as e: print("discord streams: skipped ->", e)

    json.dump({"updated": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"), "our_channel": OUR_CHANNEL,
               "our_live": bool(ours), "our_game": (ours or {}).get("game_name", ""), "our_game_id": (ours or {}).get("game_id", ""),
               "events": out, "upcoming": upcoming, "game_names": game_names, "game_ids": game_ids},
              open(LIVE_DB, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    n = sum(len(v["streams"]) for v in out.values())
    status("live_channels", f"{len(out)} running events, {n} live streams" + (f", {OUR_CHANNEL} live" if ours else ""))
    print(f"live channels: {len(out)} running events, {n} streams" + (f" (our channel live in {ours.get('game_name')})" if ours else ""))

# ---------- #x-posts on Discord: every post our X account makes is shared there too ----------
X_HANDLE = (os.environ.get("X_HANDLE") or "BadgeDatabase").strip().lstrip("@")
X_POSTS_CHANNEL = re.sub(r"\D", "", os.environ.get("DISCORD_X_CHANNEL") or "1558852206206390344")
_role_cache = {}
def discord_role_by_name(name, hdr):
    if name in _role_cache: return _role_cache[name]
    rid = ""
    try:
        guild = re.sub(r"\D", "", os.environ.get("DISCORD_GUILD_ID") or "") or "1549031412638679083"
        roles = requests.get(f"https://discord.com/api/v10/guilds/{guild}/roles", headers=hdr, timeout=30).json()
        rid = next((r["id"] for r in roles if r.get("name", "").strip().lower() == name.lower()), "")
    except Exception as e: print("discord: role lookup failed ->", e)
    _role_cache[name] = rid
    return rid

def discord_x(tweet_id):
    """Share a new post of our X account in #x-posts (Discord shows the X preview), pinging the X Posts role."""
    token = (os.environ.get("DISCORD_BOT_TOKEN") or "").strip()
    if not tweet_id or not token or not X_POSTS_CHANNEL: return
    if DRY_RUN: print("DRY_RUN x-posts:", tweet_id); return
    try:
        hdr = {"Authorization": f"Bot {token}", "User-Agent": "BadgeDatabaseBot (https://badgedatabase.com, 1.0)"}
        role = re.sub(r"\D", "", os.environ.get("DISCORD_ROLE_X_POSTS") or "") or discord_role_by_name("X Posts", hdr)
        url = f"https://x.com/{X_HANDLE}/status/{tweet_id}"
        payload = {"content": (f"<@&{role}> " if role else "") + f"New post from @{X_HANDLE} on X\n{url}",
                   "allowed_mentions": {"parse": [], "roles": [role] if role else []}}
        r = requests.post(f"https://discord.com/api/v10/channels/{X_POSTS_CHANNEL}/messages", json=payload, headers=hdr, timeout=30)
        print("posted to Discord (x):", tweet_id) if r.status_code < 300 else print("discord x: failed", r.status_code, r.text[:200])
    except Exception as e: print("discord x: skipped ->", e)

# ---------- #stream-live on Discord: our own streams + the channels named by a running badge event ----------
STREAM_CHANNEL = re.sub(r"\D", "", os.environ.get("DISCORD_STREAM_CHANNEL") or "1558852116104089710")
def announce_streams(ours, live_events, events, max_posts=5):
    """Posted with the Discord bot (DISCORD_BOT_TOKEN) once per stream: when badge_db goes live, and when a channel
    from a running event's own channel list goes live in the event's category. Remembered in posts.json as stream:<id>."""
    token = (os.environ.get("DISCORD_BOT_TOKEN") or "").strip()
    if not token or not STREAM_CHANNEL: return
    hdr = {"Authorization": f"Bot {token}", "User-Agent": "BadgeDatabaseBot (https://badgedatabase.com, 1.0)"}
    role = re.sub(r"\D", "", os.environ.get("DISCORD_ROLE_STREAM_LIVE") or "")
    posts = load_json(POSTS_DB, {})
    if not role: role = discord_role_by_name("Stream Live", hdr)
    by_id = {e["id"]: e for e in events}
    todo = []
    if ours and ours.get("sid"): todo.append((ours, None))
    for eid, v in live_events.items():
        ev = by_id.get(eid) or {}
        if not ev.get("channels"): continue                     # category-wide events would flood the channel
        for r in [r for r in v.get("streams", []) if not r.get("ours")][:3]:
            todo.append((r, ev))
    fresh = datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(hours=2)
    sent = 0
    for r, ev in todo:
        key = f"stream:{r.get('sid')}"
        if not r.get("sid") or key in posts or sent >= max_posts: continue
        if r.get("started") and _dt(r["started"]) < fresh and ev is not None:   # don't announce hours-old streams
            posts[key] = {"skipped": "old", "login": r["login"]}; continue
        url = f"https://twitch.tv/{r['login']}"
        if ev is None:
            title, desc, color = f"{r['name']} is live on Twitch!", r.get("title") or "", 0x9146FF
        elif ev.get("time_tba") or ev.get("end_tba"):
            continue                                                # guessed event times: no badge alert until they are confirmed
        else:
            title = f"{r['name']} is live: {ev.get('name')} badge"
            desc = (r.get("title") or "") + f"\n\nWatch this channel to earn the badge. All badge events: {site_url()}/"
            color = 0x34D399
        embed = {"title": title[:250], "url": url, "description": desc[:1500], "color": color,
                 "fields": [{"name": "Category", "value": r.get("game") or "-", "inline": True},
                            {"name": "Viewers", "value": str(r.get("viewers", 0)), "inline": True}],
                 "image": {"url": f"https://static-cdn.jtvnw.net/previews-ttv/live_user_{r['login']}-1280x720.jpg?t={int(time.time())}"},
                 "footer": {"text": "BadgeDatabase • badgedatabase.com"}}
        payload = {"embeds": [embed], "allowed_mentions": {"parse": [], "roles": [role] if role else []},
                   "components": [{"type": 1, "components": [{"type": 2, "style": 5, "label": "Watch on Twitch", "url": url}]}]}
        if role: payload["content"] = f"<@&{role}>"
        if DRY_RUN: print("DRY_RUN stream-live:", title); continue
        rr = requests.post(f"https://discord.com/api/v10/channels/{STREAM_CHANNEL}/messages", json=payload, timeout=30, headers=hdr)
        if rr.status_code >= 300:
            print("discord streams: post failed", rr.status_code, rr.text[:200]); status("discord_streams", f"post failed {rr.status_code}"); break
        posts[key] = {"login": r["login"], "event": (ev or {}).get("id", ""), "posted": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds")}
        sent += 1; print("posted to Discord (stream):", title)
    if not DRY_RUN: json.dump(posts, open(POSTS_DB, "w", encoding="utf-8"), ensure_ascii=False, indent=1)

# ---------- top Twitch categories right now (official Helix API) ----------
TOPCAT_DB = os.path.join(ROOT, "top-categories.json")
def helix_page(token, path, params):
    r = requests.get("https://api.twitch.tv/helix/" + path, params=params, timeout=30,
                     headers={"Client-Id": os.environ["TWITCH_CLIENT_ID"], "Authorization": f"Bearer {token}"})
    r.raise_for_status(); return r.json()

def update_top_categories(token, n=150):
    """Top Twitch categories (official Helix API, paginated — max 100 per request).
    Viewers = sum of the 100 biggest live streams in each category; looked up in parallel."""
    games, cursor = [], None
    while len(games) < n:
        params = {"first": min(100, n - len(games))}
        if cursor: params["after"] = cursor
        j = helix_page(token, "games/top", params)
        games += j.get("data", [])
        cursor = (j.get("pagination") or {}).get("cursor")
        if not cursor or not j.get("data"): break
    games = games[:n]

    def lookup(g):
        try:
            live = helix_get(token, "streams", {"game_id": g["id"], "first": 100, "type": "live"})
        except Exception as e:
            print("top categories: streams lookup failed for", g.get("name"), "->", e); live = []
        row = {"id": g["id"], "name": g.get("name", ""), "box": g.get("box_art_url", ""),
               "viewers": sum(x.get("viewer_count", 0) for x in live), "streams": len(live)}
        shown = [x for x in live if x.get("user_login", "").lower() not in CH_SKIP]
        if shown:
            t = max(shown, key=lambda x: x.get("viewer_count", 0))
            row["top"] = {"login": t.get("user_login", ""), "name": t.get("user_name", ""), "viewers": t.get("viewer_count", 0)}
        return row

    from concurrent.futures import ThreadPoolExecutor
    with ThreadPoolExecutor(max_workers=8) as pool:
        out = list(pool.map(lookup, games))          # keeps Twitch's own ranking order
    json.dump({"updated": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"), "note": "viewers = top 100 live streams", "games": out},
              open(TOPCAT_DB, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    status("top_categories", f"{len(out)} categories, #1 {out[0]['name'] if out else '-'}")
    print(f"top categories: {len(out)} saved" + (f" (#1 {out[0]['name']}, ~{out[0]['viewers']:,} viewers)" if out else ""))

# ---------- box art of every event category (badge pages show it next to the category and as the context picture) ----------
CATART_DB = os.path.join(ROOT, "category-art.json")
CATART_SKIP = re.compile(r"\b(any|unknown|various|multiple|eligible|special events)\b|twitchcon|questline", re.I)
def update_category_art(token, events):
    """{"games": {"<category name, lower case>": {"id", "name", "box"}}} for every event category, from the official Helix API.
    Names already looked up are kept, so each category is fetched once; misses are retried a day later."""
    db = load_json(CATART_DB, {"games": {}, "missing": {}})
    games, missing = db.setdefault("games", {}), db.setdefault("missing", {})
    now = datetime.datetime.now(datetime.timezone.utc)
    names = []
    for ev in events:
        for c in str(ev.get("category") or "").split(" · ") + [str(x) for x in (ev.get("categories") or [])]:
            c = c.strip()
            k = c.lower()
            if not c or CATART_SKIP.search(c) or k in games or c in names: continue
            tried = missing.get(k)
            if tried and (now - datetime.datetime.fromisoformat(tried)).total_seconds() < 86400: continue
            names.append(c)
    for i in range(0, len(names), 100):
        chunk = names[i:i + 100]
        found = helix_get(token, "games", [("name", n) for n in chunk])
        got = {g.get("name", "").lower(): g for g in found}
        for n in chunk:
            g = got.get(n.lower())
            if g: games[n.lower()] = {"id": g["id"], "name": g.get("name", n), "box": g.get("box_art_url", "")}; missing.pop(n.lower(), None)
            else: missing[n.lower()] = now.isoformat(timespec="seconds")
    if names and not DRY_RUN:
        json.dump(db, open(CATART_DB, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    status("category_art", f"{len(games)} categories with box art, {len(names)} looked up this run")
    print(f"category art: {len(names)} looked up, {len(games)} known")

# ---------- post image (1200x675 card) ----------
def make_card(badge_png_bytes, title, subtitle="", header="NEW TWITCH GLOBAL BADGE", header_sub="Badge added on Twitch", accent=(167, 139, 250)):
    from PIL import Image, ImageDraw, ImageFont, ImageFilter
    W, H = 1200, 675
    def font(sz, bold=True):
        p = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
        try: return ImageFont.truetype(p, sz)
        except Exception: return ImageFont.load_default(size=sz)
    img = Image.new("RGB", (W, H), (12, 11, 17))
    glow = Image.new("RGB", (W, H), (12, 11, 17)); ImageDraw.Draw(glow).ellipse((330, 120, 870, 600), fill=(60, 38, 110))
    img = Image.blend(img, glow.filter(ImageFilter.GaussianBlur(130)), 0.9)
    d = ImageDraw.Draw(img)
    # header
    try:
        logo = Image.open(os.path.join(ROOT, "logo.png")).convert("RGBA").resize((72, 72)); img.paste(logo, (56, 46), logo)
    except Exception: pass
    d.text((148, 52), header, font=font(24), fill=accent)
    d.text((148, 82), header_sub, font=font(26, False), fill=(158, 154, 176))
    d.line((56, 150, W - 56, 150), fill=(45, 43, 58), width=2)
    # badges on rounded tiles, side by side and centered (one event can have several badges);
    # more than 6 → the first 5 and a "+N" tile
    pngs = list(badge_png_bytes) if isinstance(badge_png_bytes, (list, tuple)) else [badge_png_bytes]
    extra = 0
    if len(pngs) > 6: extra = len(pngs) - 5; pngs = pngs[:5]
    n = len(pngs) + (1 if extra else 0); gap = 28 if n <= 3 else 22
    s = int(min(300, (W - 112 - gap * (n - 1)) / n)); x = (W - (s * n + gap * (n - 1))) // 2; y0 = 178 + (300 - s) // 2
    def blank():
        t = Image.new("RGBA", (s, s), (0, 0, 0, 0))
        ImageDraw.Draw(t).rounded_rectangle((0, 0, s - 1, s - 1), radius=int(s * .17), fill=(30, 29, 42), outline=(70, 66, 95), width=2)
        return t
    for p in pngs:
        tile = blank(); bs = int(s * .72)
        try:
            b = Image.open(io.BytesIO(p)).convert("RGBA").resize((bs, bs), Image.NEAREST)
            tile.alpha_composite(b, ((s - bs) // 2, (s - bs) // 2))
        except Exception: pass
        img.paste(tile, (x, y0), tile); x += s + gap
    if extra:
        tile = blank(); td = ImageDraw.Draw(tile); fx = font(int(s * .3)); t = f"+{extra}"
        td.text(((s - td.textlength(t, font=fx)) / 2, s / 2 - s * .19), t, font=fx, fill=(167, 139, 250))
        img.paste(tile, (x, y0), tile)
    # title
    def wrap(f):
        lines, cur = [], ""
        for w in title.split():
            t = (cur + " " + w).strip()
            if d.textlength(t, font=f) > W - 160 and cur: lines.append(cur); cur = w
            else: cur = t
        return lines + [cur]
    tsz = 66 if len(title) <= 22 else 52 if len(title) <= 40 else 44
    while True:                                   # shrink until it fits on one line (two lines at the smallest size)
        f = font(tsz); lines = wrap(f)
        if len(lines) == 1 or tsz <= 38: break
        tsz -= 4
    y = 500 if len(lines) == 1 else 484
    for ln in lines[:2]: d.text(((W - d.textlength(ln, font=f)) / 2, y), ln, font=f, fill=(244, 243, 248)); y += int(tsz * 1.12)
    # footer
    d.line((56, H - 78, W - 56, H - 78), fill=(45, 43, 58), width=2)
    f = font(24); d.text((56, H - 56), "BADGEDATABASE.COM", font=f, fill=(120, 116, 140))
    r = "X.COM/BADGEDATABASE"; d.text((W - 56 - d.textlength(r, font=f), H - 56), r, font=f, fill=(120, 116, 140))
    c = "TWITCH.TV/BADGE_DB"; d.text(((W - d.textlength(c, font=f)) / 2, H - 56), c, font=f, fill=(120, 116, 140))
    out = io.BytesIO(); img.save(out, "PNG"); return out.getvalue()

def subtitle_for(badge): return ""

# ---------- X ----------
def post_to_x(badge, image_bytes):
    import tweepy
    kw = dict(consumer_key=os.environ["X_API_KEY"], consumer_secret=os.environ["X_API_SECRET"],
              access_token=os.environ["X_ACCESS_TOKEN"], access_token_secret=os.environ["X_ACCESS_SECRET"])
    sub = ""
    text = f"Twitch global badge added: {badge['title']}"
    client = tweepy.Client(**kw)
    media_ids = None
    try:  # media upload (v1.1 endpoint) — falls back to text-only if unavailable on your plan
        api = tweepy.API(tweepy.OAuth1UserHandler(*kw.values()))
        try: card = make_card(image_bytes, badge["title"], sub)
        except Exception as e: print("card render failed, using raw badge:", e); card = image_bytes
        m = api.media_upload(filename=f"{badge['img']}.png", file=io.BytesIO(card))
        media_ids = [m.media_id]
    except Exception as e:
        print("media upload failed, posting text only:", e)
    resp = client.create_tweet(text=text, media_ids=media_ids)
    print("posted to X:", resp.data)
    discord_x((resp.data or {}).get("id"))
    return (resp.data or {}).get("id")

# ---------- X: reply with the badge's page link once it is live ----------
POSTS_DB = os.path.join(ROOT, "posts.json")        # {set_id: {"tweet": id, "title": ..., "posted": iso, "replied": bool}}
X_LINK_REPLY = (os.environ.get("X_LINK_REPLY") or "1").strip().lower() not in ("0", "false", "no", "off")
def remember_post(badge, tweet_id, key=None):
    if not tweet_id: return
    posts = load_json(POSTS_DB, {})
    posts[key or badge["set"]] = {"tweet": str(tweet_id), "title": badge["title"], "set": badge["set"],
                           "posted": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"), "replied": False}
    json.dump(posts, open(POSTS_DB, "w", encoding="utf-8"), ensure_ascii=False, indent=1)

def badge_list(meta):
    """Every badge of a post (an event can have several): the link reply then links each badge page."""
    seen, sets, titles = set(), [], []
    for m in meta:
        if m.get("set") and m["set"] not in seen:
            seen.add(m["set"]); sets.append(m["set"]); titles.append(m.get("title") or m["set"])
    return {"sets": sets, "titles": titles}

X_URL_LEN = 23                                     # X counts every link as 23 characters
def _xlen(text):                                   # X's weighted length: links 23, most symbols and emoji (e.g. "•") 2
    light = lambda c: ord(c) <= 4351 or 8192 <= ord(c) <= 8205 or 8208 <= ord(c) <= 8223 or 8242 <= ord(c) <= 8247
    links = r"https?://\S+|\b(?:[a-z0-9-]+\.)+(?:com|tv|gg|net|org|io|app|de|co)(?:/[^\s,]*)?"   # bare domains are links on X too
    return sum(1 if light(c) else 2 for c in re.sub(links, "x" * X_URL_LEN, text, flags=re.I))

def link_reply_text(v, site):
    """(text, urls) of the link reply. One badge: the template with its link. Several: one line per badge
    ("• Hunt Red: link"), as many as fit in a post, the rest as "+ N more" with the timeline link."""
    sets = v.get("sets") or [v["set"]]
    titles = v.get("titles") or []
    urls = [f"{site}/badges/{s}/" for s in sets]
    tmpl = v.get("reply") or f"How to get {v['title']} and when it's available: {{url}}"
    if len(urls) == 1:
        return tmpl.replace("{url}", urls[0]), urls
    head = tmpl.replace("{url}", "").rstrip().rstrip(":") + ":"
    lines = [f"• {titles[i] if i < len(titles) else s}: {u}" for i, (s, u) in enumerate(zip(sets, urls))]
    for n in range(len(lines), 0, -1):
        more = [f"+ {len(lines) - n} more: {site}/timeline/"] if n < len(lines) else []
        text = "\n".join([head] + lines[:n] + more)
        if _xlen(text) <= 280: return text, urls[:n]
    return tmpl.replace("{url}", urls[0]), urls[:1]

def _online(url):
    try: return requests.get(url, timeout=20).status_code == 200
    except Exception: return False

def reply_with_links(max_per_run=3):
    """Next runs after a post: as soon as /badges/<set>/ is online, reply to the post with that link."""
    if not X_LINK_REPLY or DRY_RUN: return
    posts = load_json(POSTS_DB, {})
    site = (os.environ.get("SITE_URL") or "https://badgedatabase.com").rstrip("/")
    now = datetime.datetime.now(datetime.timezone.utc)
    pending = [(k, v) for k, v in posts.items() if not v.get("replied") and v.get("tweet")]
    if not pending: return
    import tweepy
    client = tweepy.Client(consumer_key=os.environ["X_API_KEY"], consumer_secret=os.environ["X_API_SECRET"],
                           access_token=os.environ["X_ACCESS_TOKEN"], access_token_secret=os.environ["X_ACCESS_SECRET"])
    done = 0
    for set_id, v in pending:
        if done >= max_per_run: break
        if (now - datetime.datetime.fromisoformat(v["posted"])).total_seconds() > 3 * 86400:
            v["replied"] = "skipped (too old)"; continue
        text, urls = link_reply_text({**v, "set": v.get("set") or set_id}, site)
        waiting = [u for u in urls if not _online(u)]
        if waiting:
            print(f"x link reply: {', '.join(waiting)} not online yet, will retry"); continue
        try:
            client.create_tweet(text=text, in_reply_to_tweet_id=v["tweet"])
            v["replied"] = True; done += 1
            print(f"x link reply: posted for {set_id}")
        except Exception as e:
            print(f"x link reply failed for {set_id}:", e)
    json.dump(posts, open(POSTS_DB, "w", encoding="utf-8"), ensure_ascii=False, indent=1)

# ---------- Discord (free) ----------
# One webhook per Discord channel (repo secrets) and one role to ping per channel (repo variables, numeric role IDs).
#   kind      webhook secret            role variable              Discord channel
#   badge     DISCORD_WEBHOOK_BADGES    DISCORD_ROLE_BADGE_ADDED   #global-badge-added   (falls back to DISCORD_WEBHOOK)
#   live      DISCORD_WEBHOOK_INFO      DISCORD_ROLE_BADGE_INFO    #global-badge-info    (event started)
#   ending    DISCORD_WEBHOOK_ENDING    DISCORD_ROLE_ENDING_SOON   #ending-soon
#   emote     DISCORD_WEBHOOK_EMOTES    DISCORD_ROLE_EMOTE_ADDED   #global-emote-added
DISCORD_KINDS = {
    "badge":  ("DISCORD_WEBHOOK_BADGES", "DISCORD_ROLE_BADGE_ADDED"),
    "live":   ("DISCORD_WEBHOOK_INFO",   "DISCORD_ROLE_BADGE_INFO"),
    "ending": ("DISCORD_WEBHOOK_ENDING", "DISCORD_ROLE_ENDING_SOON"),
    "emote":  ("DISCORD_WEBHOOK_EMOTES", "DISCORD_ROLE_EMOTE_ADDED"),
}
def site_url(): return (os.environ.get("SITE_URL") or "https://badgedatabase.com").rstrip("/")

def discord_send(kind, embed):
    """Post one embed to the channel of `kind`, pinging its role. Silently skipped when no webhook is set."""
    hook_var, role_var = DISCORD_KINDS[kind]
    hook = (os.environ.get(hook_var) or (os.environ.get("DISCORD_WEBHOOK") if kind == "badge" else "") or "").strip()
    if not hook: return False
    role = re.sub(r"\D", "", os.environ.get(role_var) or "")
    payload = {"username": "BadgeDatabase", "embeds": [embed],
               "allowed_mentions": {"parse": [], "roles": [role] if role else []}}
    if role: payload["content"] = f"<@&{role}>"
    if DRY_RUN:
        print(f"DRY_RUN Discord {kind}: {embed.get('title')}"); return True
    requests.post(hook, json=payload, timeout=30).raise_for_status()
    print(f"posted to Discord ({kind}): {embed.get('title')}")
    return True

def discord_links(meta):
    """One link per badge of an event, for Discord embeds (only the first badge is the embed's own link)."""
    if len(meta) < 2: return ""
    return "\n\n" + "\n".join(f"[{m['title']}]({site_url()}/badges/{m['set']}/)" for m in meta[:10])

def post_to_discord(badge):
    discord_send("badge", {
        "title": f"New Twitch global badge: {badge['title']}",
        "description": f"Details, dates and how to get it: {site_url()}/badges/{badge['set']}/",
        "url": f"{site_url()}/badges/{badge['set']}/",
        "thumbnail": {"url": badge["url"]},
        "footer": {"text": "badgedatabase.com"},
        "color": 0x8B5CF6})

# ---------- Twitch chat: badge_db says it in its own chat ("Twitch global badge added: ...") ----------
# One-time setup: the badge_db account authorizes the bot's Twitch app with the scopes user:write:chat, user:bot and channel:bot
# (README, "Twitch chat messages"). The bot then sends with its own app token: nothing to refresh, nothing stored.
TWITCH_CHAT_POSTS = (os.environ.get("TWITCH_CHAT_POSTS") or "1").strip().lower() not in ("0", "false", "no", "off")
_chat = {}
def post_to_twitch_chat(badge=None, text=None):
    """Send one chat message as badge_db in badge_db's chat. Returns True when Twitch says it was sent."""
    if not TWITCH_CHAT_POSTS: return False
    text = text or f"Twitch global badge added: {badge['title']} {site_url()}/badges/{badge['set']}/"
    if DRY_RUN:
        print("DRY_RUN Twitch chat:", text); return True
    try:
        if not _chat.get("tok"): _chat["tok"] = app_token()
        if not _chat.get("id"): _chat["id"] = helix_get(_chat["tok"], "users", {"login": OUR_CHANNEL})[0]["id"]
        r = requests.post("https://api.twitch.tv/helix/chat/messages", timeout=30,
                          headers={"Client-Id": os.environ["TWITCH_CLIENT_ID"], "Authorization": f"Bearer {_chat['tok']}"},
                          json={"broadcaster_id": _chat["id"], "sender_id": _chat["id"], "message": text[:500]})
        try: body = r.json()
        except Exception: body = {}
        d = (body.get("data") or [{}])[0]
        if r.status_code == 200 and d.get("is_sent"):
            print("posted to Twitch chat:", text[:80]); status("twitch_chat", f"sent: {text[:120]}"); return True
        why = (d.get("drop_reason") or {}).get("message") or body.get("message") or r.text[:200]
        print(f"Twitch chat: not sent (HTTP {r.status_code}): {why}")
        status("twitch_chat", f"not sent (HTTP {r.status_code}): {why}")
    except Exception as e:
        print("Twitch chat failed:", e); status("twitch_chat", f"failed: {e!r}")
    return False

def twitch_chat_selftest():
    """twitch-chat-test.json {"at": ...} newer than the last one handled: send one test message (checks the setup).
    With "sets": [set ids] it sends the usual "Twitch global badge added" message for those badges instead
    (e.g. badges that came while the chat messages weren't set up yet)."""
    req = load_json(os.path.join(ROOT, "twitch-chat-test.json"), {})
    done = load_json(os.path.join(ROOT, "status.json"), {}).get("twitch_chat_test", {})
    if not req.get("at") or done.get("req") == req["at"]: return
    if req.get("sets"):
        rows = {r[5]: r for r in load_json(os.path.join(ROOT, "badges.json"), []) if len(r) > 5}
        sent = [post_to_twitch_chat({"title": rows[s][0], "set": s}) for s in req["sets"] if s in rows]
        ok = bool(sent) and all(sent)
    else:
        ok = post_to_twitch_chat(text="BadgeDB bot is connected: new Twitch global badges will be posted here.")
    STATUS["twitch_chat_test"] = {"at": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
                                  "req": req["at"], "msg": "sent" if ok else STATUS.get("twitch_chat", {}).get("msg", "not sent")}

ENDING_SOON_HOURS = 24      # remind once when an event has less than this many hours left
def announce_ending(events, live):
    by_img = {b["img"]: b for b in live}
    posts = load_json(POSTS_DB, {})
    now = datetime.datetime.now(datetime.timezone.utc)
    changed = False
    for ev in events:
        key = f"ending:{ev.get('id')}"
        if not ev.get("end") or key in posts or ev.get("time_tba") or ev.get("end_tba"): continue   # end time unknown: no "last chance"
        left = (_dt(ev["end"]) - now).total_seconds() / 3600
        if not (0 < left <= ENDING_SOON_HOURS): continue
        meta = [by_img[b["img"]] for b in ev.get("badges", []) if b.get("img") in by_img]
        if not meta: continue
        end_ts = int(_dt(ev["end"]).timestamp())
        try:
            sent = discord_send("ending", {
                "title": f"⏳ Ending soon: {live_title(meta, ev)}",
                "description": f"Ends <t:{end_ts}:R> (<t:{end_ts}:f>)" + (discord_links(meta) if len(meta) > 1 else f"\n{site_url()}/badges/{meta[0]['set']}/"),
                "url": f"{site_url()}/badges/{meta[0]['set']}/",
                "thumbnail": {"url": meta[0]["url"]}, "color": 0xF59E0B})
        except Exception as e:
            print(f"ending soon: Discord post failed for {ev.get('name')} ->", e); continue
        if sent and not DRY_RUN:
            posts[key] = {"tweet": "", "title": meta[0]["title"], "set": meta[0]["set"], "replied": "discord only",
                          "posted": now.isoformat(timespec="seconds")}
            changed = True
    if changed:
        json.dump(posts, open(POSTS_DB, "w", encoding="utf-8"), ensure_ascii=False, indent=1)

# ---------- X: "Last chance" post one day before an event ends ----------
X_ENDING_POSTS = (os.environ.get("X_ENDING_POSTS") or "1").strip().lower() not in ("0", "false", "no", "off")
X_ENDING_MIN_EVENT_H = 48   # only for events that ran at least this long (short ones just had their "Now available" post)
X_ENDING_LATE_H = 3         # never post with less than this many hours left (e.g. after the bot was paused)

def ending_post_text(ev, badges_meta, left_h):
    title = live_title(badges_meta, ev)
    until = _dt(ev["end"]).strftime("%b %-d, %H:%M UTC")
    left = "Less than 24 hours left" if left_h > 20 else f"About {int(left_h)} hours left"
    head = f"⏳ Last chance on Twitch: {title}"
    tail = f"\n\n{left}, ends {until}\n#Twitch #TwitchBadges"
    return compose_post(head, objective_lines(ev, badges_meta), tail)

def announce_last_chance_x(events, live, max_per_run=2):
    """One X post per event when it has less than ENDING_SOON_HOURS left; the link to the badge page follows as a reply."""
    if not X_ENDING_POSTS: return
    by_img = {b["img"]: b for b in live}
    posts = load_json(POSTS_DB, {})
    now = datetime.datetime.now(datetime.timezone.utc)
    due = []
    for ev in post_parts(events):
        key = f"xending:{ev.get('id')}"
        if "#" in ev["id"] and f"xending:{ev['id'].split('#')[0]}" in posts: continue
        if not ev.get("start") or not ev.get("end") or key in posts or ev.get("time_tba") or ev.get("end_tba"): continue   # end time unknown: no "last chance"
        start, end = _dt(ev["start"]), _dt(ev["end"])
        left = (end - now).total_seconds() / 3600
        if not (X_ENDING_LATE_H <= left <= ENDING_SOON_HOURS): continue
        if (end - start).total_seconds() / 3600 < X_ENDING_MIN_EVENT_H: continue
        meta = [by_img[b["img"]] for b in ev.get("badges", []) if b.get("img") in by_img]
        if meta: due.append((end, ev, meta, left))
    for end, ev, meta, left in sorted(due, key=lambda x: x[0])[:max_per_run]:
        text = ending_post_text(ev, meta, left)
        first = meta[0]
        if DRY_RUN:
            print("DRY_RUN last-chance post:\n" + text); continue
        tweet_id = None
        try:
            import tweepy
            kw = dict(consumer_key=os.environ["X_API_KEY"], consumer_secret=os.environ["X_API_SECRET"],
                      access_token=os.environ["X_ACCESS_TOKEN"], access_token_secret=os.environ["X_ACCESS_SECRET"])
            media_ids = None
            try:
                pngs = [requests.get(m["url"], timeout=30).content for m in meta[:6]]
                if len(meta) > 6: pngs += [b""] * (len(meta) - 6)
                card = make_card(pngs, live_title(meta, ev), header="LAST CHANCE ON TWITCH",
                                 header_sub="Ends " + end.strftime("%b %-d, %H:%M UTC"), accent=(245, 158, 11))
                api = tweepy.API(tweepy.OAuth1UserHandler(*kw.values()))
                media_ids = [api.media_upload(filename=f"{first['img']}-ending.png", file=io.BytesIO(card)).media_id]
            except Exception as e:
                print("last chance: image failed, posting text only ->", e)
            resp = tweepy.Client(**kw).create_tweet(text=text, media_ids=media_ids)
            tweet_id = (resp.data or {}).get("id")
            print(f"last chance: posted for {ev['name']} -> {tweet_id}")
            discord_x(tweet_id)
        except Exception as e:
            print(f"last chance: X post failed for {ev['name']} ->", e)
        posts = load_json(POSTS_DB, {})             # remembered even when X failed, so it's never posted twice
        posts[f"xending:{ev['id']}"] = {"tweet": str(tweet_id) if tweet_id else "", "title": first["title"], "set": first["set"],
                                        **badge_list(meta),
                                        "posted": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
                                        "replied": False if tweet_id else "no tweet",
                                        **({} if tweet_id else {"x_text": text, "x_imgs": [m["url"] for m in meta[:6]],
                                                                "x_title": live_title(meta, ev), "x_kind": "ending"}),
                                        "reply": "Objective, channels and the exact end time: {url}"}
        json.dump(posts, open(POSTS_DB, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        status("last_chance", f"{ev['name']} ends {ev['end']} -> tweet {tweet_id}")

# ---------- main ----------
# badges.json rows: [title, img, added, free, users, set_id, description]
def main():
    rows = json.load(open(DB, encoding="utf-8"))
    live = twitch_global_badges()
    img_to_set = {b["img"]: b["set"] for b in live}
    by_img = {b["img"]: b for b in live}
    changed = False

    # 0) Twitch sometimes fills in or edits a badge's title/description days later — pick that up every run
    updated = 0
    for r in rows:
        while len(r) < 7: r.append("")
        lb = by_img.get(r[1])
        if not lb: continue
        if lb.get("desc") and lb["desc"] != r[6]: r[6] = lb["desc"]; updated += 1
        if lb.get("title") and lb["title"] != r[0] and not is_junk(lb): r[0] = lb["title"]; updated += 1
    if updated: changed = True; print(f"refreshed {updated} title/description field(s) from Twitch")

    # 1) make sure every existing row knows its set id (older rows had no 6th field)
    for r in rows:
        if len(r) < 6:
            r.append(img_to_set.get(r[1], "")); changed = True
        elif not r[5] and r[1] in img_to_set:
            r[5] = img_to_set[r[1]]; changed = True

    known_imgs = {r[1] for r in rows}
    known_sets = {r[5] for r in rows if r[5]}
    set_added = {}
    for r in rows:
        if r[5] and r[2] and (r[5] not in set_added or r[2] < set_added[r[5]]):
            set_added[r[5]] = r[2]

    new_versions = [b for b in live if b["img"] not in known_imgs]
    new_sets, seen = [], set()
    for b in new_versions:
        if b["set"] not in known_sets and b["set"] not in seen:
            seen.add(b["set"])
            if is_junk(b): print("skipping internal badge:", b["title"])
            else: new_sets.append(b)
    print(f"{len(live)} versions live, {len(new_versions)} new versions, {len(new_sets)} new sets to announce")

    today = datetime.date.today().isoformat()
    posted = 0
    for b in new_sets:
        if posted >= MAX_POSTS_PER_RUN:
            print("post cap for this run reached; remaining badges are still saved"); break
        if DRY_RUN:
            print("DRY RUN, would post:", b["title"])
        else:
            try:
                img = requests.get(b["url"], timeout=30).content
                remember_post(b, post_to_x(b, img)); post_to_discord(b)
            except Exception as e:
                print("posting failed:", e)
            post_to_twitch_chat(b)                # on its own: an X or Discord failure doesn't stop it
        posted += 1

    # 2) save every new version: extra versions of a known set inherit that set's date (not announced),
    #    versions of a brand-new set get today's date
    for b in new_versions:
        added = set_added.get(b["set"], "") if b["set"] in known_sets else today
        rows.insert(0, [b["title"], b["img"], added, 0, 0, b["set"], b.get("desc", "")]); changed = True

    if changed:
        json.dump(rows, open(DB, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
        print("badges.json updated")

    sync_events({b["img"]: b.get("desc", "") for b in live}, new_sets, {_norm(b["title"]): b["img"] for b in live})
    try: apply_campaigns(rows)
    except Exception as e: print("twitch campaigns: skipped ->", e)

    try: announce_live(load_events(), live)
    except Exception as e: print("now-available: skipped ->", e)

    try: announce_ending(load_events(), live)
    except Exception as e: print("ending soon: skipped ->", e)

    try: announce_last_chance_x(load_events(), live)
    except Exception as e: print("last chance: skipped ->", e)

    try:
        from discord_events import sync_discord_events
        sync_discord_events(load_events(), live, site_url(), make_card=make_card, status=status, root=ROOT)
    except Exception as e: print("discord events: skipped ->", e); status("discord_events", f"crashed: {e!r}")

    try: retry_x_posts()
    except Exception as e: print("retry_x_posts failed:", e)
    try: reply_with_links()
    except Exception as e: print("x link reply: skipped ->", e)

    try: update_popularity(live)
    except Exception as e: print("popularity: skipped ->", e); status("popularity", f"crashed: {e!r}")

    tok = None
    try: tok = app_token()
    except Exception as e: print("app token failed:", e)
    if tok:
        try: update_top_categories(tok)
        except Exception as e: print("top categories: skipped ->", e)
        try: update_category_art(tok, load_events())
        except Exception as e: print("category art: skipped ->", e)
        try: update_live_channels(tok, load_events())
        except Exception as e: print("live channels: skipped ->", e); status("live_channels", f"crashed: {e!r}")
        try: sync_emotes(tok)
        except Exception as e: print("global emotes: skipped ->", e)
        try: crawl_channel_badges(tok)
        except Exception as e: print("channel crawl failed:", e)

    try: twitch_chat_selftest()             # only when twitch-chat-test.json asks for it
    except Exception as e: print("twitch chat test: skipped ->", e)

    try:                                    # overlay user counts, only when asked for in /admin/
        import sdb_users
        STATUS.update(sdb_users.run())
    except Exception as e:
        print("sdb users: skipped ->", e)
        STATUS["sdb_users"] = {"at": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
                               "req": load_json(os.path.join(ROOT, "sdb-request.json"), {}).get("at"), "msg": f"crashed: {e!r}"[:600]}

    write_status()


def retry_x_posts(max_per_run=4, max_age_hours=24):
    """X sometimes refuses a post (a 403 when the account is out of credit, a hiccup). The post was written
    and Discord already had it, so only the X half is missing: send it on a later run, Discord untouched."""
    if DRY_RUN: return
    posts = load_json(POSTS_DB, {})
    now = datetime.datetime.now(datetime.timezone.utc)
    todo = [(k, v) for k, v in posts.items()
            if v.get("replied") == "no tweet" and v.get("x_text") and not v.get("tweet")
            and (now - _dt(v["posted"])).total_seconds() < max_age_hours * 3600]
    if not todo: return
    import tweepy
    kw = dict(consumer_key=os.environ["X_API_KEY"], consumer_secret=os.environ["X_API_SECRET"],
              access_token=os.environ["X_ACCESS_TOKEN"], access_token_secret=os.environ["X_ACCESS_SECRET"])
    changed = False
    for key, v in todo[:max_per_run]:
        media_ids = None
        try:
            pngs = [requests.get(u, timeout=30).content for u in v.get("x_imgs") or []]
            if pngs:
                head = "NOW AVAILABLE ON TWITCH" if v.get("x_kind") == "live" else "ENDING SOON"
                card = make_card(pngs, v.get("x_title") or v.get("title") or "", header=head, header_sub="",
                                 accent=(52, 211, 153) if v.get("x_kind") == "live" else (251, 191, 36))
                api = tweepy.API(tweepy.OAuth1UserHandler(*kw.values()))
                media_ids = [api.media_upload(filename=f"{key.replace(':', '-')}-retry.png", file=io.BytesIO(card)).media_id]
        except Exception as e:
            print(f"retry: image failed for {key}, posting text only ->", e)
        try:
            resp = tweepy.Client(**kw).create_tweet(text=v["x_text"], media_ids=media_ids)
            tid = (resp.data or {}).get("id")
            print(f"retry: posted {key} -> {tid}")
            discord_x(tid)
            v["tweet"] = str(tid); v["replied"] = False
            for f in ("x_text", "x_imgs", "x_title", "x_kind"): v.pop(f, None)
            changed = True
        except Exception as e:
            print(f"retry: X still refuses {key} ->", e)      # kept for the next run, until it is a day old
    if changed:
        json.dump(posts, open(POSTS_DB, "w", encoding="utf-8"), ensure_ascii=False, indent=1)

if __name__ == "__main__":
    main()
