"""Post "New Twitch global badge" messages to Discord by hand: Actions -> "Post to Discord" -> Run workflow.

For badges the bot never saw, e.g. ones Twitch published and pulled again the same day, so the automatic
run in check_badges.py cannot announce them. Takes an event id from events.json (all of its badges) or a
list of badge set ids. Uses the same embed and the same channel and role ping as the automatic posts."""
import os, sys, json, importlib.util

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
spec = importlib.util.spec_from_file_location("cb", os.path.join(ROOT, "bot", "check_badges.py"))
cb = importlib.util.module_from_spec(spec); spec.loader.exec_module(cb)

event_id = (os.environ.get("POST_EVENT") or "").strip()
sets = [s for s in (os.environ.get("POST_SETS") or "").replace(",", " ").split() if s.strip()]

with open(os.path.join(ROOT, "badges.json"), encoding="utf-8") as f:
    by_set = {r[5]: r for r in json.load(f)}

if event_id:
    with open(os.path.join(ROOT, "events.json"), encoding="utf-8") as f:
        ev = next((e for e in json.load(f) if e["id"] == event_id), None)
    if not ev: sys.exit(f"event not found in events.json: {event_id}")
    by_img = {r[1]: r[5] for r in by_set.values()}
    sets += [by_img[b["img"]] for b in ev["badges"] if b.get("img") in by_img]
if not sets:
    sys.exit("give POST_EVENT (an event id) or POST_SETS (badge set ids)")

done = []
for s in dict.fromkeys(sets):                       # keep the order, drop duplicates
    row = by_set.get(s)
    if not row:
        print(f"not in badges.json, skipped: {s}"); continue
    cb.post_to_discord({"title": row[0], "set": row[5],
                        "url": f"https://static-cdn.jtvnw.net/badges/v1/{row[1]}/3"})
    done.append(row[0])

print("Posted to Discord: " + (", ".join(done) if done else "nothing"))
with open(os.environ.get("GITHUB_STEP_SUMMARY", os.devnull), "a") as f:
    f.write("Posted to Discord: " + (", ".join(done) if done else "nothing") + "\n")
