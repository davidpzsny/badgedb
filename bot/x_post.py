"""Post one message to X (@BadgeDatabase) by hand: Actions -> "Post to X" -> Run workflow, or
gh api -X POST repos/<repo>/actions/workflows/x_post.yml/dispatches -f ref=main -f inputs[text]=...

Inputs (workflow inputs / env):
  text    free text to post. With `event` set and `text` empty, the event's own
          "Now available on Twitch" text is used, exactly like the bot writes it.
  event   an id from events.json. Builds the same badge card image the bot posts
          automatically, so a hand-made post looks like the automatic ones.
  delete  post ids to delete first (space or comma separated), to replace a post
          that went out without its image.

The account has X Premium, so posts may be longer than 280 characters. Prints the new post's link."""
import os, sys, io, json, importlib.util
import tweepy

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
KW = dict(consumer_key=os.environ["X_API_KEY"], consumer_secret=os.environ["X_API_SECRET"],
          access_token=os.environ["X_ACCESS_TOKEN"], access_token_secret=os.environ["X_ACCESS_SECRET"])

text = (os.environ.get("POST_TEXT") or "").replace("\r\n", "\n").strip()
event_id = (os.environ.get("POST_EVENT") or "").strip()
delete_ids = [i for i in (os.environ.get("POST_DELETE") or "").replace(",", " ").split() if i.strip()]

client = tweepy.Client(**KW)
summary = []

for tid in delete_ids:                      # replace a post: the old one goes first
    try:
        client.delete_tweet(tid)
        print(f"Deleted: {tid}"); summary.append(f"Deleted: {tid}")
    except Exception as e:
        print(f"Delete failed for {tid}:", e); summary.append(f"Delete failed for {tid}: {e}")

media_ids = None
if event_id:
    import requests
    spec = importlib.util.spec_from_file_location("cb", os.path.join(ROOT, "bot", "check_badges.py"))
    cb = importlib.util.module_from_spec(spec); spec.loader.exec_module(cb)
    with open(os.path.join(ROOT, "events.json"), encoding="utf-8") as f:
        ev = next((e for e in json.load(f) if e["id"] == event_id), None)
    if not ev: sys.exit(f"event not found in events.json: {event_id}")
    meta = [{"title": b["name"], "set": b.get("set") or b["img"], "img": b["img"],
             "url": f"https://static-cdn.jtvnw.net/badges/v1/{b['img']}/3"}
            for b in ev["badges"] if b.get("img")]
    if not meta: sys.exit(f"event has no badge images: {event_id}")
    if not text: text = cb.live_post_text(ev, meta)
    try:                                    # same card the bot builds for a "now available" post
        pngs = [requests.get(m["url"], timeout=30).content for m in meta[:6]]
        if len(meta) > 6: pngs += [b""] * (len(meta) - 6)
        if ev.get("end"):                   # an event with no dates yet still gets a card
            end = cb._dt(ev["end"])
            header, sub = "NOW AVAILABLE ON TWITCH", (
                ("Get it before the end of " + end.strftime("%b %-d")) if ev.get("end_tba")
                else "Get it before " + end.strftime("%b %-d, %H:%M UTC"))
        else:
            header, sub = "NEW ON TWITCH", "Dates are not announced yet"
        card = cb.make_card(pngs, cb.live_title(meta, ev), header=header, header_sub=sub,
                            accent=(52, 211, 153))
        api = tweepy.API(tweepy.OAuth1UserHandler(*KW.values()))
        media_ids = [api.media_upload(filename=f"{meta[0]['img']}-live.png", file=io.BytesIO(card)).media_id]
    except Exception as e:
        print("image failed, posting text only ->", e); summary.append(f"image failed: {e}")

if not text:
    sys.exit("POST_TEXT is empty (and no POST_EVENT to build it from)")

try:
    r = client.create_tweet(text=text, media_ids=media_ids)
except Exception as e:                      # X's own words, so the reason is in the run log
    detail = getattr(getattr(e, "response", None), "text", "") or str(e)
    print("X refused the post:", detail[:800])
    with open(os.environ.get("GITHUB_STEP_SUMMARY", os.devnull), "a") as f:
        f.write("X refused the post: " + detail[:800] + "\n")
    raise
tid = r.data["id"]
line = f"Posted{' with image' if media_ids else ' (text only)'}: https://x.com/BadgeDatabase/status/{tid}"
print(line); summary.append(line)
with open(os.environ.get("GITHUB_STEP_SUMMARY", os.devnull), "a") as f:
    f.write("\n".join(summary) + "\n")
