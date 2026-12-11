## Tools

Claude Code with Claude Fable 5.2 for the game as it is now (the first version was written with Claude Opus 5.5); headless Chrome driven by Playwright played full games to tune it and rendered the cover.

## Concept

A tower defense game small enough to read in one sitting: one map, three towers, four kinds of foe, twenty waves. The keep at the end of the road has a fire burning on it, and that fire is the whole theme. It is your life bar (it shrinks every time a foe gets through), and it is your one active power: kills charge the Ember burst, a ring of fire that rolls out from the keep across the map.

The feeling it goes for is calm planning between waves and a short scramble inside them. You should always be able to see why you lost flame, and what to build to stop it next time.

## Ideas

The three towers are meant to need each other. Archers are cheap and fast, but Brutes and the Warlord take a fixed amount off every hit, so a wall of archers stalls against them. Cannons hit hard and wide and are slow. Frost does almost no damage and makes everything else better. Level 3 gives each tower a special (two targets, fire, an area chill), so "upgrade one tower or build another" stays a real question for the whole game.

Waves are generated, not hand-written, but some are themed so the curve has landmarks: Rush waves (4, 9, 14, 19) are mostly Runners, Siege waves (7, 12, 17) bring many Brutes, and waves 10 and 20 have a Warlord in the middle. The line above the buttons always says what the next wave holds.

Dropped along the way:

- An Ember burst you aim by tapping a spot. It needed a second targeting mode on a small screen. One button that burns everything, with the choice being when, turned out to be enough.
- Separate layouts for phones and desktops with different maps. Instead the same map is mirrored along its diagonal when the window is tall.
- A confirm step before building on touch. A full refund until the next wave starts does the same job without an extra tap.
- Selling at a loss right away. It punished slips of the finger, not bad plans.

What could come next: a second map, an endless mode after wave 20, a choice between two specials at level 3, and a preview video for the game's page.

## Game flow

The game opens on a start card with three lines of rules. You begin with 150 gold and a full flame of 20. Between waves you build and upgrade with no clock running; a tower sold before the next wave starts gives back everything spent on it since the last one, later it gives back 70%. Pressing Start sends the wave.

During a wave towers shoot on their own, always at the foe furthest along the road (Frost prefers one that is not slowed yet). You keep building, pick the speed (1x to 3x), and decide when to spend the Ember burst: it takes off about a third of every foe's full health, a tenth of a Warlord's, and sets them burning. Each wave has two more foes than the last and their health grows, gently until wave 10 and steeply after it. Clearing a wave pays a bonus.

A foe that reaches the keep costs 1 flame, a Brute 2, a Warlord 10. At zero the game ends on wave N of 20; after wave 20 you win. The end card shows foes defeated, foes that got through and your best result, which is saved: the furthest wave, and for a win, the most flame left.

## Implementation tips

- **One map, two orientations.** `fit()` in `game/game.js` measures the space the CSS leaves for the map and picks whichever orientation gives bigger tiles: 16×11 or 11×16. `setLayout()` then swaps x and y on everything that has a position (towers, foes, shots, effects) and rebuilds the road from the same `WAYPOINTS`. Distance along the road does not change, so a game survives rotating the phone mid-wave. If you add something with a position, add it to `setLayout()`.
- **Everything is drawn in map units.** A tile is always 40 units (`T`); the canvas context is scaled and shifted (`view`) so the map sits in the middle of its box. The canvas covers the whole box, and the space the map does not need is drawn as darker grass with the road running in from the edge, so no window shape leaves empty bars. Do not use pixel sizes from the window in drawing code; the one exception is floating text, which is enlarged on small screens to stay readable.
- **The layout is a CSS grid pinned to the window.** Upright it is HUD, map, controls; when the window is at least 3:2 the controls become a column on the right. The info line has a fixed height on purpose: if it grew, the map would resize on every message.
- **Balance lives in a few places.** `TOWERS`, `ENEMIES`, `towerStats()`, `buildWave()` and `hpScale()`. The game was tuned by a script that plays all 20 waves with a fixed build order: a careless three-archer plan dies around wave 6, a steady plan wins with a few flame left. Change `hpScale()` and replay before trusting a new number; small changes to the late term swing wave 20 a lot.
- **Armor is a flat cut per hit** (`damage()`), never below 1. Fire (`pierce`) ignores it. That one rule is what separates the towers, so think twice before making it a percentage.
- **Fast-forward runs whole extra steps** of the simulation per frame instead of a bigger time step, so shots do not skip past their targets at 3x.
- **Sound is synthesized** with WebAudio oscillators and one noise buffer; there are no audio files. The context is created on the first tap, click or key press, and each sound has a minimum gap so forty kills in one frame do not stack into a bang.
- **The DOM is written only when a value changes** (`put()`), because `updateUi()` runs every frame.
- **Esc is never required.** Every action has a button, and X closes a selection too, because Esc leaves fullscreen in the player.
