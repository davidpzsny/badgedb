"""Post one message to X (@BadgeDatabase) by hand: Actions -> "Post to X" -> Run workflow, or
gh api -X POST repos/<repo>/actions/workflows/x_post.yml/dispatches -f ref=main -f inputs[text]=...
The account has X Premium, so posts may be longer than 280 characters. Prints the new post's link."""
import os, sys
import tweepy

text = (os.environ.get("POST_TEXT") or "").replace("\r\n", "\n").strip()
if not text:
    sys.exit("POST_TEXT is empty")
client = tweepy.Client(consumer_key=os.environ["X_API_KEY"], consumer_secret=os.environ["X_API_SECRET"],
                       access_token=os.environ["X_ACCESS_TOKEN"], access_token_secret=os.environ["X_ACCESS_SECRET"])
r = client.create_tweet(text=text)
tid = r.data["id"]
print(f"Posted: https://x.com/BadgeDatabase/status/{tid}")
with open(os.environ.get("GITHUB_STEP_SUMMARY", os.devnull), "a") as f:
    f.write(f"Posted: https://x.com/BadgeDatabase/status/{tid}\n")
