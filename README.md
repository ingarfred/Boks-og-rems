# Boks og rems

A score-tracking web app for the card game "Boks og rems" — replaces pen and
paper. Each player logs in from their own phone/device, joins a game with
3–6 players, and enters their own score for each of the 16 rounds. The app
tracks ongoing and completed games, and shows personal bests, a leaderboard,
and head-to-head stats against people you've played against.

## Tech stack

- **Backend:** Node.js + Express, session-based auth (bcrypt password
  hashing), SQLite (via Node's built-in `node:sqlite` module) for storage —
  a single file database, no separate database server, and no native
  compilation step on `npm install` (deliberately avoided, since that's a
  common source of Python/build-tool errors on Windows).
- **Frontend:** Plain HTML/CSS/JS single-page app (no build step). Mobile
  friendly, since each player uses their own device.
- **Language:** The UI is in Norwegian.

## Running it locally

Requires Node.js 22.5 or newer (check with `node -v`).

```bash
npm install
npm start
```

Then open http://localhost:3000 in a browser. The first time it runs it
creates a `data/cardscore.db` SQLite file — that's your entire database.

Each player creates their own account (username + password) the first time
they use the app, then logs in from their own device from then on.

## The 16 rounds

Round names/order live in `rounds.config.js`. They're already set to your
game's real rounds, using "K" for korte and "L" for lange to keep the score
table narrow on a phone screen ("2K", "1K+1L", … "6K"). If you ever need to
rename or reorder them, that's the only file to touch — nothing else in the
app needs to change.

## App icon (add to home screen)

`public/manifest.json` plus the files in `public/icons/` give the app its
own icon when someone adds it to their home screen (iOS) or installs it as
an app (Android/desktop Chrome) — everyone gets the same icon automatically,
since it's served by the app itself, not something each person sets up on
their own device. To change the icon later, replace the PNGs in
`public/icons/` (keep the same filenames and square dimensions:
`icon-512.png`, `icon-192.png`, `apple-touch-icon.png` at 180×180,
`favicon-32.png`, `favicon-16.png`) — use a **full-bleed square** with no
rounded corners or transparent margin baked in, since each platform applies
its own corner rounding/mask on top, and a pre-rounded source can leave
faint mismatched corners on some launchers.

## How scoring works

- A game needs 3–6 players.
- Players can be registered accounts, or **guests** — people with no account
  at all (typed in by name when the game is created). Guests can still win
  or place in a game; they just don't show up in the leaderboard or
  head-to-head stats, since those are tied to a persistent account.
- While a game is ongoing, **anyone in the game can enter or fix any
  player's score for any round** — including a guest's, or a registered
  player who isn't looking at their phone right now. This mirrors how a
  shared paper scoresheet works: whoever's holding the "pen" can write in
  any cell.
- The player with the **lowest total** across all 16 rounds wins.
- Once a game is completed, scores are locked (no more edits).
- **Rounds are played in order.** Only the topmost not-yet-finished round can
  be edited; round 2 stays locked until round 1 is fully entered and valid,
  and so on. This is enforced by the server, not just hidden in the UI.
- **Score limits:** 0–450 points per round, in steps of 5. The number inputs'
  built-in up/down arrows respect this automatically.
- **Exactly one 0 per round.** Once everyone's entered a score for a round,
  the app checks that precisely one player scored 0 (nobody, or more than
  one, is invalid). If that check fails, the row is highlighted red with an
  explanation, and nobody can move on to the next round until it's fixed.
- **Live standings** are shown in a small "Stilling" panel above the score
  table (renamed "Sluttstilling" once the game is over), so you can see how
  things stand — or ended — without scrolling through all 16 rounds or doing
  the math yourself.
- **Player names in the score table are abbreviated** to 2-3 letters (e.g.
  "Kari Nordmann" → "KN", a single-word name like "Bob" → "BOB") so the
  columns stay narrow enough to comfortably enter scores on a phone. Tap or
  click an abbreviated name to see the full name in a small pop-up. Your own
  column is highlighted in color instead of a text label, so it's still
  clear which one is yours.
- There's no separate "enter your own score" box above the standings —
  you enter your own score exactly the same way as anyone else's: directly
  in your column on the current round, in the table itself.
- You can mark other users as **favorites** (the star icon when picking
  players) — favorites are sorted to the top of the player list so your
  regular playmates are quick to find when starting a new game.
- The **leaderboard is split by player count** (3 / 4 / 5 / 6 players, as
  tabs on the stats page), since a smaller game naturally produces lower
  totals than a bigger one — comparing across sizes wouldn't be fair.
  Clicking a "Beste" (personal best) score on the leaderboard opens that
  actual game — even one you weren't part of — so you can see how it played
  out. Viewing a game you're not in is read-only: no editing, renaming,
  finishing, abandoning, or deleting.
- **A game only finishes when a participant confirms it.** Once all 16
  rounds are valid, a "Fullfør spill" button appears instead of the game
  silently completing itself — this gives everyone a chance to double-check
  the last round first.
- **Fixing a mistake in an earlier round:** each already-completed round has
  a small ✎ icon. Opening it lets you correct one or more scores in that
  specific round; while it's open, nobody can enter new scores for the
  current round elsewhere in the game (so nobody races the correction), and
  a "Lås opp" escape hatch lets any participant clear the lock if it ever
  gets stuck (e.g. someone closed their laptop mid-edit).
- **Ending a game before it's finished:** an ongoing game can be ended early
  from the "Avslutt som uferdig" button. Unfinished games don't count
  towards statistics, but stay visible in their own "Avsluttede uferdige
  spill" list on the dashboard, where they can be resumed (picks up right
  where they left off) or deleted for good.
- **Naming a game:** any logged-in participant can give a game a name (the
  ✎ icon next to the title) — it shows up as "Spill #4 - Hytta 24. april"
  instead of just "Spill #4".
- **Live updates:** the game page and dashboard refresh themselves every 3
  seconds, so if several people are playing on their own phones at once,
  everyone sees a round unlock (or the standings update) automatically —
  no manual refresh needed. It pauses itself while you're actively typing
  into a field, so it never overwrites something you're mid-way through
  entering.

## Upgrading from an older version

If you already had this app running on an older version (before guest
players, or before named/abandonable games existed), the app detects the
old database shape automatically the first time you start it after
upgrading, and migrates your existing games and scores over — nothing is
lost, and you don't need to do anything by hand. You'll see a short
"Migrerer databasen …" message in the terminal the first time it happens.

## Deploying so friends can use it from anywhere

Right now this only runs on your own machine/network. To make it reachable
by everyone, you have a few common options:

- **Render.com / Railway.app / Fly.io** — all have a free or cheap tier and
  can run this Node app directly (`npm install && npm start`) with a
  persistent disk for the `data/` folder.
- **A small VPS** (e.g. Hetzner, DigitalOcean) — run it with `pm2` or a
  systemd service and put it behind a reverse proxy (Caddy/Nginx) for HTTPS.

Whichever you pick, two things matter for a small always-on app: (1) attach
persistent storage so `data/cardscore.db` survives restarts/deploys, and (2)
set the `SESSION_SECRET` environment variable to a random string in
production (see `server.js`) so login sessions don't reset every deploy.

## Tests

`test/browser_test.js` is a Playwright smoke test that exercises the full
flow in a real browser (register, login from separate "devices", create a
game, play it to completion, check stats — plus abandoning/resuming/
deleting unfinished games, editing an earlier round, renaming a game,
viewer-only access from a leaderboard link, and the 3-second live-refresh
polling). It requires Playwright and a Chromium build — run `npm install -D
playwright && npx playwright install chromium` once, then `node
test/browser_test.js` (with the server running).
