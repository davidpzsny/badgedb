#!/usr/bin/env python3
"""Fetch every 7TV badge and write 7tv.json. The ids are ULIDs, so the creation time comes out of the id itself."""
import json, pathlib, urllib.request, datetime

API = "https://7tv.io/v4/gql"
QUERY = "{ badges { badges { id name description tags updatedAt } } }"
PAINTS = """{ paints { paints { id name data {
  layers { opacity ty { __typename
    ... on PaintLayerTypeSingleColor { color { hex } }
    ... on PaintLayerTypeLinearGradient { angle repeating stops { at color { hex } } }
    ... on PaintLayerTypeRadialGradient { repeating shape stops { at color { hex } } }
    ... on PaintLayerTypeImage { images { url mime width } } } }
  shadows { color { hex } offsetX offsetY blur } } } } }"""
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

def fetch(query=None):
    req = urllib.request.Request(API, data=json.dumps({"query": query or QUERY}).encode(),
                                 headers={"content-type": "application/json", "user-agent": "badgedatabase.com"})
    with urllib.request.urlopen(req, timeout=30) as r:
        data = json.load(r)
    if data.get("errors"): raise RuntimeError(str(data["errors"])[:300])
    return data["data"]

def slugify(name, used, uid):
    base = "".join(ch if ch.isalnum() else "-" for ch in (name or "").lower()).strip("-")
    while "--" in base: base = base.replace("--", "-")
    base = base or "item"
    slug = base
    if slug in used: slug = f"{base}-{uid[-4:].lower()}"
    i = 2
    while slug in used:
        slug = f"{base}-{i}"; i += 1
    used.add(slug)
    return slug

def hexc(c):
    h = (c or {}).get("hex") or ""
    return h if h.startswith("#") else ("#" + h if h else "")

def paint_css(data):
    """Turn 7TV's layers into one CSS background value, the way the extension paints a name."""
    layers, parts = (data or {}).get("layers") or [], []
    for ly in layers:
        ty = ly.get("ty") or {}
        kind, op = ty.get("__typename"), ly.get("opacity")
        stops = lambda: ", ".join(f"{hexc(s.get('color'))} {round((s.get('at') or 0) * 100, 2)}%" for s in (ty.get("stops") or []))
        if kind == "PaintLayerTypeSingleColor":
            c = hexc(ty.get("color"));  part = f"linear-gradient({c}, {c})" if c else ""
        elif kind == "PaintLayerTypeLinearGradient":
            part = f"{'repeating-' if ty.get('repeating') else ''}linear-gradient({round(ty.get('angle') or 0)}deg, {stops()})"
        elif kind == "PaintLayerTypeRadialGradient":
            shape = str(ty.get("shape") or "ellipse").lower()
            part = f"{'repeating-' if ty.get('repeating') else ''}radial-gradient({shape}, {stops()})"
        elif kind == "PaintLayerTypeImage":
            imgs = [i for i in (ty.get("images") or []) if i.get("mime") == "image/webp" and "_static" not in (i.get("url") or "")]
            imgs.sort(key=lambda i: i.get("width") or 0)
            part = f"url({imgs[-1]['url']})" if imgs else ""
        else:
            part = ""
        if not part: continue
        if op is not None and op < 1: part = f"linear-gradient(rgba(0,0,0,{1 - op}), rgba(0,0,0,{1 - op})), {part}"   # fade the layer
        parts.append(part)
    return ", ".join(parts)

def paint_shadow(data):
    out = []
    for sh in (data or {}).get("shadows") or []:
        c = hexc(sh.get("color"))
        if c: out.append(f"drop-shadow({round(sh.get('offsetX') or 0, 1)}px {round(sh.get('offsetY') or 0, 1)}px {round(sh.get('blur') or 0, 1)}px {c})")
    return " ".join(out)

def main():
    rows = []
    for b in fetch()["badges"]["badges"]:
        if not b.get("id") or not b.get("name"): continue
        rows.append({"id": b["id"], "name": b["name"], "desc": b.get("description") or "",
                     "tags": [t for t in (b.get("tags") or []) if t], "added": ulid_time(b["id"])})
    rows.sort(key=lambda r: (r["added"], r["name"]), reverse=True)
    used = set()
    for r in rows: r["slug"] = slugify(r["name"], used, r["id"])
    paints = []
    try:
        for p in fetch(PAINTS)["paints"]["paints"]:
            css = paint_css(p.get("data"))
            if not p.get("id") or not css: continue
            paints.append({"id": p["id"], "name": p.get("name") or "", "added": ulid_time(p["id"]),
                           "css": css, "shadow": paint_shadow(p.get("data"))})
        paints.sort(key=lambda r: (r["added"], r["name"]), reverse=True)
        pused = set()
        for r in paints: r["slug"] = slugify(r["name"], pused, r["id"])
    except Exception as err:
        print("7TV paints failed:", err)
        paints = (json.loads((ROOT / "7tv.json").read_text()).get("paints") or []) if (ROOT / "7tv.json").exists() else []
    out = ROOT / "7tv.json"
    old = json.loads(out.read_text()) if out.exists() else {}
    if old.get("badges") == rows and old.get("paints") == paints:
        print(f"7TV: {len(rows)} badges, {len(paints)} paints, no change"); return
    new_ids = {r["id"] for r in rows} - {r["id"] for r in old.get("badges", [])}
    out.write_text(json.dumps({"updated": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                               "badges": rows, "paints": paints}, indent=1, ensure_ascii=False))
    print(f"7TV: {len(rows)} badges, {len(paints)} paints, {len(new_ids)} new badge(s)" + (": " + ", ".join(r["name"] for r in rows if r["id"] in new_ids)[:200] if new_ids and old else ""))

if __name__ == "__main__":
    main()
