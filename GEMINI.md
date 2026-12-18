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
- `save()` never throws. It may give `{ saved: false, reason }` with `too_large`, `not_json`, `blocked`, `not_loaded`, `off` (this version does not save because the script was loaded from JavaScript instead of the tag; `load()` then gives `null`), or `unavailable` (outside the site). Keep the game playable then, and also when the script did not load (`window.forkomos` is missing).
- If the game already keeps progress in `localStorage` or IndexedDB, use that only when `window.forkomos` is missing. On the site the save script is the only save, and progress kept the old way does not move to the player's account.
- Do not read or change `window.name`; the script uses it to tell that it runs on the site.
- Players can edit their saves. Never use them for scores or rewards.
- Outside the site (opening the file, an AI tool's preview), the same calls use the browser's `localStorage` with the same 64 KB limit.
- An engine's own save files (Unity, Godot, Ren'Py) are cleared the same way. To keep progress, call `forkomos.load()` and `forkomos.save()` from the engine's save code through its JavaScript bridge.

### Screen and input

- The player has no fixed size. On the game's page it is 4:3 in a wide window beside the game's details; in a narrower window it is 9:16 when the window is taller than wide (16:9 for Landscape games) and 16:9 when it is wider than tall. Make the game fill its window and follow `resize`. Size everything from the window (`innerWidth` and `innerHeight`, or 100% of the page), not from `screen`, and make it work from a phone held upright (about 320×568) to a wide desktop window.
- The platform plays the game in fullscreen on both desktop and mobile. Pressing play opens fullscreen, and the player keeps a button to leave it and come back; after leaving, play continues inside the frame on the page.
  - Design for the whole screen first: a desktop monitor (16:9, 16:10 or wider) and a phone screen (tall and narrow upright, long and low on its side). The frame on the page is the smaller case.
  - Entering and leaving fullscreen is a `resize` like any other. Do not pause, restart or reload because of it.
  - Do not add your own fullscreen button and do not call `requestFullscreen()` yourself: the player already handles fullscreen, the back gesture and the screen orientation, and a second fullscreen inside it breaks the turned drawing on iPhones.
- Build the play screen as an adaptive UI: it adapts to the window's shape and size, it does not just shrink.
  - Lay it out again for the shape. A tall window stacks the play area and the controls; a wide window puts panels beside the play area. Change the layout at a ratio (for example when the window becomes wider than tall), not at fixed device sizes.
  - Use the whole window. Do not draw a fixed-size picture with empty bars around it. If the play area needs a fixed ratio, give the leftover space to the HUD, the controls or the background.
  - Keep things usable at every size: text stays readable (about 14 px or more on a phone), touch targets stay at least 44 px, and nothing important sits under a notch or at the very edge. On a dense board whose cells cannot be that large on a phone, make a wrong tap cheap to undo.
  - When the window changes during play (the phone is turned, the browser is resized, fullscreen starts or ends), keep the game's state and lay it out again without a restart.
  - Check it at an upright phone (375×667), the same phone on its side (667×375), a small phone (320×568) and a desktop window (1280×800).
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
| Title | 100 characters | The repository name when the game is registered. The owner can change it on the game's page |
| Description | 500 characters, plain text. Lists show only the first lines | The repository's **About** text on GitHub when the game is registered. The owner can change it on the game's page |
| What changed (per version) | One line, 200 characters | The owner types it on the deploy page; the first line of the latest commit message is offered. Say what a player notices |
| Recipe | 10,000 characters, Markdown | `RECIPE.md` |

When you finish a piece of work, offer the owner a description and a "what changed" line that fit these limits.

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
- Each version keeps its own recipe. Update the file when the game changes, and keep what is still true.

## Before publishing

- [ ] `game/index.html` runs by itself, with relative paths only.
- [ ] `game/` holds only files the game loads, within the limits.
- [ ] The play screen adapts to the window: checked upright, sideways, small and wide, with no empty bars, no overflow and no restart on resize. If it is Mobile friendly, it plays by touch.
- [ ] `media/` has a cover image (and a preview video if wanted) in the formats above.
- [ ] `RECIPE.md` matches the game as it is now, in English when possible, with no empty headings and no secrets.
- [ ] `LICENSE` is on the list in "License", and the owner has the rights to every asset.
- [ ] `README.md` describes this game, not the template.
