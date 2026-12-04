"""Live total of our Twitch charity campaign (twitch.tv/badge_db) -> charity.json for the site.

Uses the official Helix endpoint GET /charity/campaigns, which needs a user token of the broadcaster
(badge_db) with the channel:read:charity scope. Create it on badgedatabase.com/admin/ ("Charity tracker")
and save it as the repository secret TWITCH_CHARITY_TOKEN. Without a token (or with an expired one) the
script changes nothing, so the last saved total stays on the site.
"""
import datetime, json, os, sys
import requests

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "charity.json")
TOKEN = (os.environ.get("TWITCH_CHARITY_TOKEN") or "").strip().removeprefix("OAuth ").removeprefix("Bearer ").strip()


def money(a):
    if not a: return None
    return {"value": a["value"] / 10 ** a["decimal_places"], "currency": a["currency"]}


def main():
    try: old = json.load(open(OUT, encoding="utf-8"))
    except Exception: old = {}
    now = datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds")
    if not TOKEN:
        print("charity: no TWITCH_CHARITY_TOKEN secret, nothing to do"); return
    v = requests.get("https://id.twitch.tv/oauth2/validate", headers={"Authorization": "OAuth " + TOKEN}, timeout=20)
    if v.status_code != 200:
        print("::warning::TWITCH_CHARITY_TOKEN was rejected (expired?). Make a new one on /admin/ -> Charity tracker.")
        if old.get("token_ok") is not False:
            old["token_ok"] = False; json.dump(old, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        return
    me = v.json()
    r = requests.get("https://api.twitch.tv/helix/charity/campaigns", params={"broadcaster_id": me["user_id"]},
                     headers={"Client-Id": me["client_id"], "Authorization": "Bearer " + TOKEN}, timeout=20)
    if r.status_code != 200:
        print("charity: Helix answered", r.status_code, r.text[:200]); return
    data = (r.json().get("data") or [None])[0]
    if not data:
        out = {**old, "active": False, "token_ok": True}
        out.pop("checked", None)
    else:
        out = {
            "active": True,
            "channel": me.get("login") or "badge_db",
            "charity_name": data.get("charity_name"),
            "charity_logo": data.get("charity_logo"),
            "charity_website": data.get("charity_website"),
            "description": data.get("charity_description"),
            "current": money(data.get("current_amount")),
            "target": money(data.get("target_amount")),
            "donate_url": "https://www.twitch.tv/charity/" + (me.get("login") or "badge_db"),
            "token_ok": True,
            "source": "twitch",
        }
        if old.get("current") != out["current"] or not old.get("updated"):
            out["updated"] = now                       # when the total last changed
        else:
            out["updated"] = old["updated"]
        for k in ("badges_until", "ends"):           # set by hand in charity.json, kept here
            if old.get(k): out[k] = old[k]
    days = int(me.get("expires_in") or 0) // 86400
    if me.get("expires_in") and days < 7:
        print(f"::warning::TWITCH_CHARITY_TOKEN expires in {days} days. Make a new one on /admin/.")
    if out != old:
        json.dump(out, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        print("charity: saved", out.get("current"), "of", out.get("target"))
    else:
        print("charity: no change")


if __name__ == "__main__":
    main()
