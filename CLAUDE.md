# Instructions for AI coding tools

Read this file before you change anything. `AGENTS.md`, `CLAUDE.md` and `GEMINI.md` hold the same text; when you edit one, make the same edit in the others.

## What this repository is

A browser game that its owner publishes on Forkomos, a platform that hosts static browser games from public GitHub repositories. The platform deploys the files in `game/` exactly as they are and shows the game inside a player on the game's page. Other people can read how the game was made and fork it.

| Path | Purpose |
|---|---|
| `game/` | The served folder. Everything the game loads at run time, and nothing else. Must contain `index.html` |
| `media/` | The cover image and preview video for the game's page. Not deployed with the game |
| `RECIPE.md` | How the game was made. Published on the game's page |
| `LICENSE` | The license of the code and assets |
| `README.md` | The template's README. Replace it with one for this game, and delete `.github/forkomos.png` |
| `media/README.md` | Notes about the folder. It can stay or go: files that are not images or videos are ignored |

The platform's docs for creators: [Project setup](http://heeon-macbookair.tail19d071.ts.net:3100/docs/project-setup), [Publishing](http://heeon-macbookair.tail19d071.ts.net:3100/docs/publishing), [Licenses](http://heeon-macbookair.tail19d071.ts.net:3100/docs/licenses), [Forking](http://heeon-macbookair.tail19d071.ts.net:3100/docs/forking). This file repeats what a game must follow; when the two differ, the docs are right.

## How to work here

1. Before you write code, read the standards below and check that the plan fits them.
2. Keep the game working after every change. Test it by serving `game/` with any static server (for example `python3 -m http.server` inside `game/`) and opening it in a browser: the platform serves the folder the same way, from its root.
3. A task that changes the game is not finished until `RECIPE.md` describes the game as it is now. Update it before you report that you are done (see "Recipe").
4. When the owner asks you to commit and push, write a one-line message that says what changed for players (the first line fills "What changed" on the deploy page). The repository is public: before the first commit, check `git config user.email`, and if it is a personal address, ask the owner whether to use their GitHub noreply address (`NUMBER+NAME@users.noreply.github.com`) instead.
5. Before the owner publishes, go through "Before publishing" at the end.

## Game standards

### Files and loading

- Static files only. The platform does not build, install packages or run a server. If the game needs a build step, commit the built files and tell the owner to set the served folder to the build output.
- `game/` must contain `index.html`.
- Load the game's own files with relative paths such as `assets/hero.png`. Do not load them with a full URL: every version has its own address, and files are served only to the game at that address.
- Only file types a browser game uses are published. Programs, installers, scripts and archives (`.exe`, `.msi`, `.bat`, `.sh`, `.py`, `.jar`, `.zip`, `.7z` …) and names starting with a dot are skipped, so the game must not load them. The full list is in the platform's docs, [Project setup → File types](http://heeon-macbookair.tail19d071.ts.net:3100/docs/project-setup).
- Pre-compressed files ending in `.br` or `.gz` are served with the matching `Content-Encoding`; their type comes from the extension before it (`game.wasm.br` is WebAssembly).
- Keep only run-time files in `game/`. Source art, notes and tools go outside it. Delete assets the game no longer uses: every published file counts toward the limits.
- Give `index.html` an icon (`<link rel="icon">` pointing at a file in `game/` or a `data:` URI). Without one the browser asks for a `favicon.ico` that is not there and logs an error.
- Do not request the same files in a loop. A game that asks for its files thousands of times a minute is refused for up to a minute.

### The player

- The game runs inside an iframe on its own isolated address. It cannot read the main site's cookies or call its API.
- Pop-ups, form submissions and navigating the top page are blocked. That includes `<form method="dialog">`: close dialogs and sheets with plain buttons and `dialog.close()`. `alert()`, `confirm()` and `prompt()` work. An iframe inside the game can open only the game's own HTML pages.
- `localStorage` and IndexedDB work, but browsers may clear them (iPhone Safari clears a game's storage when Safari is closed). To keep players' progress, use the save script (see "Saving progress" below).
- Keyboard input reaches the game only after the player has clicked or tapped inside it. Esc leaves fullscreen, so never make Esc the only way to do something.
- Start sound only after the player's first tap, click or key press. Browsers block sound before that.
- No threads: no `SharedArrayBuffer`, no multi-threaded engine exports. Export engines in single-threaded mode.
- Calls to outside servers are not blocked. The repository is public, so never put secret keys in the code. Use only keys that are meant to be public in a browser.

### Saving progress

- To keep each player's progress on the site, put `<script src="http://heeon-macbookair.tail19d071.ts.net:3100/sdk/v1.js"></script>` in `index.html`, the page the game runs in, as a tag before the game's own scripts and without `async` or `defer`, so it is ready when the game starts. Loading it from JavaScript does not count, and a frame the game opens inside itself cannot use it. A version with the tag saves progress: players sign in to play it, and the game's History says "Saves progress".
- Load once when the game starts, inside an async function (top-level `await` only works in modules), and only when the script loaded:

  ```js
  let state = { v: 1, level: 1 };
  async function start() {
    // Show the loading screen here and keep the game's input off.
    if (window.forkomos) state = (await forkomos.load()) ?? state;
    // Hide the loading screen and start the game here.
  }
  start();
  ```

  `load()` gives the saved data or `null` for a new game. Show a loading screen while it waits and never give up on it with a timeout: a game that starts over while it waits replaces the player's save. A `save()` before `load()` has finished is not kept.
- While `load()` waits, keep the game's input off, not only covered: keyboard shortcuts and Tab must not reach its buttons either. Setting `inert` on the game's root stops clicks and Tab, but key handlers on `window` or `document` still run, so make them return until `load()` has finished. A button used before the save arrives acts on a new game.
- Do not call `focus()` after `await forkomos.load()`. On the site the browser refuses focus that does not follow the player's own tap or key press, and logs an error. If the game needs focus when it starts, give it before awaiting (for example to the loading screen) and change that screen's contents when the save arrives.
- Call `window.forkomos?.save(state)` when progress changes, not every frame. `state` is anything JSON can hold, up to 64 KB. Put a format version in it (`v: 1`) and keep reading older versions: a new deploy keeps existing saves.
- `save()` never throws. It may give `{ saved: false, reason }` with `too_large`, `not_json`, `blocked`, `suspended` (the player's account was suspended while playing), `not_loaded`, `off` (this version does not save because the script was loaded from JavaScript instead of the tag; `load()` then gives `null`), or `unavailable` (outside the site). Keep the game playable then, and also when the script did not load (`window.forkomos` is missing).
- If the game already keeps progress in `localStorage` or IndexedDB, use that only when `window.forkomos` is missing. On the site the save script is the only save, and progress kept the old way does not move to the player's account.
- Do not read or change `window.name`; the script uses it to tell that it runs on the site.
- Players can edit their saves. Never use them for scores or rewards.
- Outside the site (opening the file, an AI tool's preview), the same calls use the browser's `localStorage` with the same 64 KB limit.
- An engine's own save files (Unity, Godot, Ren'Py) are cleared the same way. To keep progress, call `forkomos.load()` and `forkomos.save()` from the engine's save code through its JavaScript bridge.

### Leaderboards

- To keep each player's best score on the site, add the attributes to the same script tag as in "Saving progress": `<script src="http://heeon-macbookair.tail19d071.ts.net:3100/sdk/v1.js" data-leaderboard="high" data-leaderboard-periods="day week" data-leaderboard-min="0"></script>`.
  - `data-leaderboard` is `high` (the larger score is on top) or `low`. If you know the score's range, add `data-leaderboard-min` and `-max`. From that version on, the game's History says "Leaderboard".
  - `data-leaderboard-periods` lists the boards to keep, separated by spaces: `day` (today), `week` (this week), `month` (this month). Without it the game has `month`. There is no all-time board.
  - A board empties when its period ends, and past results are not kept. Periods change at midnight UTC: a week starts on Monday and a month on the 1st.
  - Put the same attributes on the tag in every HTML file of the game: the site reads one of them. Write ranges with `-` and digits only (no `+`, decimal point or comma), and periods with spaces only (no commas). Do not add `type="module"` to the tag or character references (`&#…;`) to the values.
  - Like a game that saves progress, players sign in to play a version with a leaderboard.
- Post and draw:

  ```js
  async function gameOver(score) {
    if (!window.forkomos?.leaderboard) return;
    const posted = await forkomos.leaderboard.post(score);
    if (posted.posted) showResult(posted.periods.week?.best, posted.periods.week?.rank, posted.rankMax);
  }

  async function openLeaderboard() {
    const board = await window.forkomos?.leaderboard?.get(10);
    if (board?.ok) drawLines(board.periods.week?.entries ?? [], board.periods.week?.me);
  }
  ```

- When a run ends, `await forkomos.leaderboard.post(score)`. Do not call it every frame, and wait for its answer before posting the next score. A score is a whole number; post times in milliseconds.
- The answer is per period: `periods.week` holds `improved`, `best` and `rank` for this week. Draw the result screen from it. When `rank` is `null`, draw `rankMax` as "1000+".
- To draw a board, `await forkomos.leaderboard.get(10)`. Its `periods.week.entries` are the lines from the top (up to 100), and `periods.week.me` is the player's own line, or `null`. A line has `rank`, `login`, `name` (can be `null`), `avatarUrl`, `score`, `at` and `me`. For the player's own line only, call `get(0)`.
- `periods` has only the periods the game turns on. A tab opened before a new version changed them may not have the one you expect, so read `periods.week?.rank`.
- Draw the time left from the period's `endsAt`; do not work out Mondays or UTC yourself. A score posted just before midnight can get an `endsAt` that has already passed. Then draw no time left and read the board once more (not again if that answer has passed too).
- Check that `window.forkomos?.leaderboard` exists before calling it. It is missing when the script did not load or the repository has an old copy of `sdk/v1.js`. Keep the game playable without the board, and replace the copy with the new file.
- Call `get` when the board opens, not every frame or on a timer. The site gives the same answer to a repeat within 10 seconds, and each account has a limit per minute.
- Draw names and logins as text (`textContent`, text on a canvas), never through `innerHTML`. Names can be long (about 64 characters) and hold spaces and letters other than English ones; cut them when they do not fit.
- To draw avatars on a canvas or with WebGL, set `img.crossOrigin = "anonymous"` before loading them. Avatars on the site come from GitHub, so without it a canvas that worked outside the site breaks there. An `<img>` that only shows the avatar does not need it.
- Keep the game playing on `{ posted: false, reason }` and `{ ok: false, reason }`. The reason is `signed_out`, `suspended`, `invalid`, `out_of_range`, `busy`, `rate_limited`, `removed`, `blocked`, `unavailable` or `off`.
- Scores come from the player's browser and are not checked. Do not give rewards for ranks.
- Remove cheated scores on the game's page: open ⋯ on the line and choose Remove.
- When you deploy a version that changes how scores are counted or which way they rank, clear the board on the game's page with Clear leaderboard.
- Use the player's login only to draw the board, not to track them or send it elsewhere.
- Outside the site (opening the file, a local server), the same calls keep the best score of each period in this browser and answer with it among sample lines (`sample-1` …). Periods follow the device's clock. Answers about signing in, limits and removed scores come only from the site.

### Multiplayer rooms

- For online play with other people, add `data-rooms="8"` (the most players in one room, 2–16) to the same `v1.js` script tag as saves. A fast-moving game also adds `data-rooms-tick="10"` (5 when left out). From that version on, History shows Multiplayer and players must sign in to play.
- Do not add `type="module"` to the tag: rooms are then `unavailable`, even on the site. If you copy `sdk/v1.js` into the repository, copy `sdk/v1-rooms.js` into the same folder (the room code is loaded next to the tag's `src` on first use).
- Check that `window.forkomos?.rooms` exists before calling it, and keep the game playable alone when it does not.
- On start, `await forkomos.rooms.invited()`. If it gives a code, the player came from an invite link: `join(code)` right away.
- Playing with friends: `create()` a room and show `room.link` or let the player copy it. A room from `create()` is private: it is never matched or listed.
- Playing with anyone: `match()`. When no room fits, a room is opened and the player waits alone, so draw a "waiting" screen.
- For your own lobby, `forkomos.rooms.list({ mode })` gives a page of public rooms (`code`, `players`, `capacity`, `host`); join the chosen row with its `code`. Full rooms are listed too; locked rooms are not. Pass `next` as `cursor` for the next page; a page that comes back empty is the end. A repeat within 10 seconds gets the same answer, so if the room filled or closed meanwhile, `join` fails: read the list again.
- Add handlers with `room.on` right after the open call answers, with no `await` in between, or early notices are missed. A page is in one room at a time; `room.leave()` before opening another.
- Values that keep changing (position, direction, keys held) go with `room.set(key, value)` (keys 0–7). Only the last value counts and it goes once per tick. Every player, the sender included, gets `state`; skip your own seat (`seat === room.me`).
- Things that happen once (a button, an answer, a shot) go with `room.send(value)`, or `room.send(value, seat)` for one player. Events reach everyone in the same order, and an event to everyone also comes back to the sender (one sent to a single seat does not). Decide "who was first" by that order, never by the player's own clock.
- Keep states small. All of one player's keys together get 512 bytes divided by `data-rooms`, and each key takes 3 bytes on top of its value (with 16 players that is 32 bytes, so one key holds up to 29). Use arrays (`[x, y, dir]`) instead of objects and whole numbers instead of decimals; for less, send a `Uint8Array`.
- An event or a shared value is at most 128 bytes. Each player sends at most 32 events a second divided by `data-rooms`, 10 at once; `setShared`, `lock` and `kick` count as events. This room's numbers are in `room.limits`.
- Move other players smoothly from the previous value to the new one over one tick (`1000 / room.tick` ms) instead of jumping.
- What a newcomer or the next host must know (score, stage, when the round ends) goes in `room.setShared(key, value)` (keys 0–15). When it changes, everyone, the writer included, gets `shared`. Events are not sent again to a player who comes back; on `resync`, redraw from `room.players`, `room.states` and `room.shared`.
- Only the host runs the game (start, next round): check `room.host === room.me`. The host can change; on `host`, the new host carries on. When a round starts, `room.lock(true)` so nobody new comes in.
- Nothing throws. `set`, `setShared` and `send` answer at once with `{ sent: true }` or `{ sent: false, reason }`. The `forkomos.rooms` functions, `room.lock` and `room.kick` return a Promise of `{ ok: true, ... }` or `{ ok: false, reason }`. Keep the game running either way. On `close`, tell the player why and go back to the title.
- A room closes after 120 seconds in which nobody sends anything (`close` with `idle`). A `set` with an unchanged value is not sending. On quiet screens (lobby, waiting for others, a long turn) send a small event with `room.send` every 30 seconds.
- A player who drops keeps their seat for 120 seconds.
- When the site is updated, running rooms may close (`close` with `restart`). Say so and offer a new room.
- Draw names and logins as text (`textContent`, text on a canvas), never through `innerHTML`.
- Values from other players are not checked and can be forged. Do not attach ranks or rewards to them.
- Outside the site (a file, a local server), tabs of the same browser become one room. Open two tabs to test.

### Screen and input

- The player has no fixed size. On the game's page it is 4:3 in a wide window beside the game's details; in a narrower window it is 9:16 when the window is taller than wide (16:9 for Landscape games) and 16:9 when it is wider than tall. Make the game fill its window and follow `resize`. Size everything from the window (`innerWidth` and `innerHeight`, or 100% of the page), not from `screen`, and make it work from a phone held upright to a wide desktop window.
- The platform plays the game in fullscreen on both desktop and mobile. Pressing play opens fullscreen, and the player keeps a button to leave it and come back; after leaving, play continues inside the frame on the page.
  - Design for the whole screen first: a desktop monitor (16:9, 16:10 or wider) and a phone screen (tall and narrow upright, long and low on its side). The frame on the page is the smaller case.
  - Entering and leaving fullscreen is a `resize` like any other. Do not pause, restart or reload because of it.
  - Do not add your own fullscreen button and do not call `requestFullscreen()` yourself: the player already handles fullscreen, the back gesture and the screen orientation, and a second fullscreen inside it breaks the turned drawing on iPhones.
- Build the play screen as an adaptive UI: it adapts to the window's shape and size, it does not just shrink.
  - Lay it out again for the shape. A tall window stacks the play area and the controls; a wide window puts panels beside the play area. Change the layout at a ratio (for example when the window becomes wider than tall), not at fixed device sizes.
  - Use the whole window. Do not draw a fixed-size picture with empty bars around it. If the play area needs a fixed ratio, give the leftover space to the HUD, the controls or the background.
  - Keep things usable at every size: text stays readable (about 14 px or more on a phone), touch targets stay at least 44 px, and nothing important sits under a notch or at the very edge. On a dense board whose cells cannot be that large on a phone, make a wrong tap cheap to undo.
  - When the window changes during play (the phone is turned, the browser is resized, fullscreen starts or ends), keep the game's state and lay it out again without a restart.
  - Check it at an upright phone (375×667), the same phone on its side (667×375) and a desktop window (1280×800).
- Tag the game **Mobile friendly** only if it really plays by touch on a small screen:
  - Touch controls and readable text, nothing that needs a keyboard or hovering.
  - Keyboard and mouse controls keep working too: the same game is played on computers.
  - While playing, touches on the game do not scroll or zoom the page.

  Otherwise it is PC only.
- A Mobile friendly game picks a screen orientation when it is deployed. On a phone, fullscreen play turns to it. On iPhones the platform draws the game turned instead, so the game gets a window of that shape even while the phone is held the other way (landscape-sized while it is upright for Landscape, portrait-sized while it is sideways for Portrait). Make it play well in that shape, and keep it working in other shapes: on a computer, on an iPad and outside fullscreen the window can have any shape.

  | Orientation | What happens on a phone | Choose it when |
  |---|---|---|
  | Any | Nothing is turned. The game gets whatever shape the phone has | The layout adapts to upright and sideways windows |
  | Portrait | Fullscreen play is held upright | The game is designed for a tall window |
  | Landscape | Fullscreen play is held sideways, and the player on the page is 16:9 | The game is designed for a wide window |
- A game that reads the tilt sensors (`deviceorientation`, `devicemotion`) should choose Any: the sensor axes are not turned with the picture.

### Limits

These were the defaults when this template was written. The platform's docs ([Project setup](http://heeon-macbookair.tail19d071.ts.net:3100/docs/project-setup)) have the current values.

| What | Limit |
|---|---|
| Served folder, per version | 100 MB and 500 files |
| A single file | Under 100 MB. Git LFS is not supported |
| Repository download | 200 MB compressed, 500 MB extracted. Keep large source assets out of the branch you deploy |
| Storage per creator | 1024 MB across all playable versions |
| Playable versions | Only the latest. Older ones are archived |

## Media to prepare

Files go directly in `media/` (not in subfolders). Commit them normally, not with Git LFS.

| File | Format | Size | Notes |
|---|---|---|---|
| Cover image (required for the first deploy) | PNG, JPEG or WebP | Shown at 16:9. A 16:9 file such as 1280×720 is shown whole; other shapes are cropped to the middle. Up to 2 MB after cropping | Shown on cards, on the game's page and when the link is shared. No small text: cards are small |
| Preview video (optional, recommended) | MP4 or WebM. H.264 MP4 plays in most browsers. No GIF | Up to 5 MB, about 10 seconds of 720p | Plays muted on the card, so put the best moment first |

The first deploy takes the first image and the first video by name. Later deploys take a file only when it has changed.

A preview video is optional, but cards play it and it is what makes people open a game, so offer to make one. When the game's look or play changes a lot, make a new cover and a new video: an old one that no longer matches the game is worse than none, so remove it.

Text fields on the game's page:

| Field | Limit | Where it comes from |
|---|---|---|
| Title | 100 characters | The name of the game. Don't leave the name of the repository as it is: that is what the register page starts with. The owner can change it there and later on the game's page |
| Description | 500 characters, plain text. Lists show only the first lines | Start with one or two sentences on what the player does and what makes it fun, then the controls if it helps. The register page starts with the repository's **About** text on GitHub. The owner can change it there and later on the game's page |
| What changed (per version) | One line, 200 characters | The owner types it on the deploy page; the first line of the latest commit message is offered. Say what a player notices |
| Version notes (per version) | 1,000 characters, Markdown. Optional | The owner types them on the deploy page when one line is not enough: new features, controls and fixes in this version. Shown in the version history. Not saved if the deploy fails |
| Recipe | 10,000 characters, Markdown | `RECIPE.md` |

When you finish a piece of work, offer the owner a description and a "what changed" line that fit these limits, and version notes when one line is not enough. Before the game is registered, offer a title too.

If the owner has connected the Forkomos tools to you, put up a new game with `check_repo`: send `serveDir` (`/game`, or the build output), `title`, `description` and `firstDeploy`. The link it gives opens the register page, and after it the first deploy page, with them filled in: the owner checks them and presses the buttons. `suggestions` in the result say what could be better: `check_repo` looks at the title, the description and the recipe, and `deploy` at the recipe you send. They don't stop the link or a deploy you call, but the first deploy needs a recipe. Go through them once, fix what applies, and tell the owner what you left as it is.

If the owner has connected the Forkomos tools to you, `deploy` takes the "what changed" line as `summary` and the version notes as `notes`. Send `recipe` only when `RECIPE.md` has changed: left out, the game keeps its recipe. To change the recipe without a new version, use `update_game`; there is no `update_recipe` tool.

Tags, chosen by the owner on the deploy page:

| Tag | Choices |
|---|---|
| Device | Mobile friendly or PC only |
| Genre | One or two of: Action, Arcade, Platformer, Shooter, Puzzle, Strategy, Simulation, RPG, Adventure, Racing, Sports, Card & Board, Other |
| Screen orientation | Any, Portrait or Landscape (Mobile friendly games only) |
| Multiplayer | On when people play together |

## License

The template's `LICENSE` is GPL-3.0, which the platform accepts: it can stay, and anyone who publishes a changed copy of the game (a fork) must share its source under GPL-3.0 too. If the owner wants another license, it must be one of these: MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause, BSL-1.0, CC0-1.0, EPL-2.0, GPL-2.0, GPL-3.0, AGPL-3.0, LGPL-2.1, MPL-2.0, Unlicense, CC-BY-4.0, CC-BY-SA-4.0. The [Licenses page](http://heeon-macbookair.tail19d071.ts.net:3100/docs/licenses) of the platform's docs has the current list. The owner must have the right to publish every asset under that license, so do not add art, sound or fonts whose license you cannot name. Images, audio and 3D models made with another AI tool (an image, voice, music or 3D generator) follow that tool's terms, which often depend on the owner's plan: before adding one, ask the owner to confirm the terms allow publishing and redistribution, including commercial use, and put any credit the tool requires in the README.

## Recipe

`RECIPE.md` tells players and people who fork the game how it was made. A deploy fills the recipe field with it when the file has changed. The unchanged template file is ignored, so write it before the first deploy.

- Write it in English when you can: players and forkers come from many countries.
- Write paragraphs, not a log of prompts. Say what mattered while making this game.
- Use only the five `##` headings already in the file, in this order, and write under each:
  - **Tools**: one line with the AI tools and models used, and other tools that mattered. It comes first. For example: "Claude Code with Claude Opus, and Aseprite for the sprites."
  - **Concept**: what the game is and the feeling it goes for.
  - **Ideas**: what was tried, what was dropped and why, what could come next.
  - **Game flow**: how a round starts, what the player does, how it gets harder and how it ends.
  - **Implementation tips**: the parts that were hard to get right and how they were solved, so a forker can change them safely. Quote a prompt only when it was a turning point.
- The recipe describes the game as it is now. It is not a work log: rewrite the text under a heading when the game changes, and delete sentences that are no longer true. Do not add dated entries or a list of changes.
- Delete a heading that has nothing to say, so no empty section shows on the game's page.
- Do not add a `# Recipe` title or any text above the first heading: the page already has that title.
- Markdown works like a README on GitHub (headings, lists, tables, code blocks, links). Images show as links, only `http` and `https` links work, and HTML tags show as plain text.
- Never include secret keys, passwords or personal information.
- A game has one recipe, and it stays when a version is deployed, archived or deleted. A deploy that changes it replaces it when the deploy succeeds; if the deploy fails, the game keeps the recipe it had. Update the file when the game changes, and keep what is still true.

## Before publishing

- [ ] `game/index.html` runs by itself, with relative paths only.
- [ ] `game/` holds only files the game loads, within the limits.
- [ ] The play screen adapts to the window: checked upright, sideways, small and wide, with no empty bars, no overflow and no restart on resize. If it is Mobile friendly, it plays by touch.
- [ ] `media/` has a cover image (and a preview video if wanted) in the formats above.
- [ ] The title is the name of the game, and the description says what the player does.
- [ ] `RECIPE.md` matches the game as it is now, in English when possible, with no empty headings and no secrets.
- [ ] `LICENSE` is on the list in "License", and the owner has the rights to every asset.
- [ ] `README.md` describes this game, not the template.
