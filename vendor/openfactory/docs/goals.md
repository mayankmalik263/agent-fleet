# Keep a big piece of work honest

Name a folder for them in `.openfactory.json`: `{ "goals": "goals" }`. A feature that takes days then gets a file there on your main branch,
for example `goals/voice.json`:

```json
{
  "title": "Voice", "owner": "voice-lead", "branch": "feat/voice", "started": "2026-12-01", "plan": "docs/plans/voice.md",
  "live": { "what": "answers after 2.3 s", "on": "2026-12-01" },
  "tries": [{ "on": "2026-12-01T16:00:00Z", "what": "one spoken question, start to end", "guard": "a test account", "whole": true, "result": "answered after 6 s" }],
  "changes": [{ "what": "our own end of a sentence", "why": "two parts collided", "yes": "2026-12-02, by the founder" }],
  "holds": [{ "what": "it may only read", "why": "acting is not proven yet", "until": "2026-12-04" }],
  "dates": [{ "said": "2026-12-02", "from": "2026-12-05", "to": "2026-12-08" }]
}
```

`openfactory goals` and the screen then say what is off:

- a day without a real try, or no measure of what is live today
- a change to the agreed plan without your yes. A yes starts with its day
- a hold without a reason and an end date, or past its end. It never ends by itself
- a date given before the first try of the whole thing, or one day instead of a range
- a date that moved twice. You decide what to leave out, and `"cut": { "on": "2026-12-08", "what": "..." }` settles it

`"alone": [{ "branch": "feat/voice-fix", "why": "..." }]` lists a part its owner lets land before the rest. The screen shows it with its reason.

It reads the newest version: yours, or the one on the goal's own branch at `origin` since your last fetch. `"done": true` closes a
goal. A day without a time counts as that whole day in every time zone. A file that can't be read, or holds a wrong value, needs a look and never counts as fine.
