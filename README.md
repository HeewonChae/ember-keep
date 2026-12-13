# Ember Keep

A small tower defense game for the browser. Foes march down a winding road toward a keep whose flame is your life: build archers, cannons and frost towers on the grass, upgrade them to unlock their specials, and unleash the Ember burst when the road is full. Hold for 20 waves. A full game takes ten to fifteen minutes (less at 3x speed), and it plays by touch on a phone or with mouse and keyboard.

## How to play

- Pick a tower, then tap or click a grass tile to build it. Tap a built tower to upgrade or sell it. Gold spent since the last wave started is refunded in full, so a misplaced tower costs nothing.
- **Start** sends the next wave. The line above the buttons says what is coming: Rush waves are mostly Runners, Siege waves bring armored Brutes, and waves 10 and 20 bring a Warlord.
- Kills charge the **Ember burst**. When it is ready, fire it to burn every foe on the map.
- Every foe that reaches the keep dims its flame. When the flame is out, the game is over. Your best result is kept in the browser's `localStorage`.

| Tower | Cost | What it does | At level 3 |
|---|---|---|---|
| Archer | 50 | Fast single shots | Twin shot: hits two foes at once |
| Cannon | 100 | Slow blast that hits a group and cracks armor | Scorch: blasts set foes on fire |
| Frost | 75 | Slows what it hits | Deep freeze: chills a whole group |

| Key | Action |
|---|---|
| 1 / 2 / 3 | Pick Archer / Cannon / Frost |
| Arrow keys, Enter | Move a cursor over the map, build or select there |
| U / S / X | Upgrade / sell / close the selected tower (Esc also closes) |
| Space | Start the next wave |
| E | Ember burst |
| F / M | Speed (1x, 2x, 3x) / sound on or off |

## Run it locally

Open `game/index.html` in a browser, or serve the folder:

```
cd game
python3 -m http.server 8000 --bind 127.0.0.1
```

## Files

| Path | What it is |
|---|---|
| `game/` | The game: `index.html`, `style.css`, `game.js` (pixel art and WebAudio sound, all made in code) and `ember-pixel.otf`, the game's pixel font. No build step, no outside requests |
| `tools/pixel-font/` | The letter grids the pixel font is built from, and the script that builds it |
| `media/cover.png` | The cover image, 1280×720 |
| `media/gameplay.mp4` | The preview video: 10 seconds, 1280×720, H.264 |
| `RECIPE.md` | How the game was made |

## Forkomos

This game is made for [Forkomos](http://heeon-macbookair.tail19d071.ts.net:3100/), a place to publish browser games made with AI tools, play them, and fork them. Its layout follows the [Forkomos starter template](https://github.com/HeewonChae/forkomos-starter), and the [creator docs](http://heeon-macbookair.tail19d071.ts.net:3100/docs) explain how to publish your own.

Released under the GPL-3.0 license (see `LICENSE`).
