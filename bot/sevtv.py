#!/usr/bin/env python3
"""Fetch every 7TV badge and write 7tv.json. The ids are ULIDs, so the creation time comes out of the id itself."""
import json, pathlib, urllib.request, datetime

API = "https://7tv.io/v4/gql"
QUERY = "{ badges { badges { id name description tags updatedAt } } }"
ROOT = pathlib.Path(__file__).resolve().parent.parent
B32 = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"

def ulid_time(uid):
    """The first 10 characters of a ULID are the creation time in milliseconds, Crockford base32."""
    try:
        ms = 0
        for ch in uid[:10].upper():
            ms = ms * 32 + B32.index(ch)
        return datetime.datetime.fromtimestamp(ms / 1000, datetime.timezone.utc).strftime("%Y-%m-%d")
    except Exception:
        return ""

def fetch():
    req = urllib.request.Request(API, data=json.dumps({"query": QUERY}).encode(),
                                 headers={"content-type": "application/json", "user-agent": "badgedatabase.com"})
    with urllib.request.urlopen(req, timeout=30) as r:
        data = json.load(r)
    if data.get("errors"): raise RuntimeError(str(data["errors"])[:300])
    return data["data"]["badges"]["badges"]

def main():
    rows = []
    for b in fetch():
        if not b.get("id") or not b.get("name"): continue
        rows.append({"id": b["id"], "name": b["name"], "desc": b.get("description") or "",
                     "tags": [t for t in (b.get("tags") or []) if t], "added": ulid_time(b["id"])})
    rows.sort(key=lambda r: (r["added"], r["name"]), reverse=True)
    out = ROOT / "7tv.json"
    old = json.loads(out.read_text()) if out.exists() else {}
    if old.get("badges") == rows:
        print(f"7TV: {len(rows)} badges, no change"); return
    new_ids = {r["id"] for r in rows} - {r["id"] for r in old.get("badges", [])}
    out.write_text(json.dumps({"updated": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                               "badges": rows}, indent=1, ensure_ascii=False))
    print(f"7TV: {len(rows)} badges, {len(new_ids)} new" + (": " + ", ".join(r["name"] for r in rows if r["id"] in new_ids)[:200] if new_ids and old else ""))

if __name__ == "__main__":
    main()
