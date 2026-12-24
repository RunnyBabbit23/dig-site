# Dig Site

An excavator simulator for macOS. The ground is real: dig a hole and it stays
dug, pile up dirt and it slumps.

![A yellow excavator scooping from a dirt pile beside a red dump truck](docs/screenshot.jpg)

## Jobs

| Job | What you do |
| --- | --- |
| First Shift | Load a dump truck from the stockpile |
| Drain Trench | Cut an 8 m trench to depth |
| Live Line | Trench past a buried gas main without hitting it |
| Foundation | Dig a footing and haul the spoil away |
| Backfill | Fill the old trench and grade it flat |
| Open Site | No goals and endless trucks, with five things buried to find |

Every job but Open Site is timed and scored out of three stars.

## Build and play

You need macOS 13 or later, [Node.js](https://nodejs.org), and Apple's Command
Line Tools (`xcode-select --install`).

    git clone https://github.com/RunnyBabbit23/dig-site.git
    cd dig-site
    npm ci
    ./mac/build.sh
    open "build/Dig Site.app"

To keep it, drag `build/Dig Site.app` into Applications. The game runs offline.

## Controls

| Keys | Action |
| --- | --- |
| `A` / `D` | Swing left / right |
| `W` / `S` | Stick out / in |
| `↑` / `↓` | Boom up / down |
| `←` / `→` | Curl / dump the bucket |
| `Shift` + `WASD` | Drive |
| `R` / `F`, `T` / `G` | Left and right tracks separately |
| `Space` | Fine control |
| `H` | Send the truck |
| `C`, or `1` to `4` | Camera: chase, cab, overview, side |
| Mouse | Drag to look around, scroll to zoom |
| `X` | Control pattern |
| `L` / `M` / `K` | Light / sound / hide the key guide |
| `Esc` | Pause |

These are the Easy controls. `X` switches to ISO, the usual excavator pattern,
or SAE, the backhoe pattern. The game also reads standard controllers, though
that hasn't been tested on real hardware yet.

## Code

A [Three.js](https://threejs.org) game bundled into one HTML file, inside a
small Swift window.

    npm test            # physics checks, plus a scripted operator that plays the jobs
    npm run build       # dist/index.html

- `src/sim.js`: soil, excavator, truck, jobs. No graphics, runs in node.
- `src/scene.js`, `src/look.js`: models, ground shader, sky, post-processing.
- `src/audio.js`, `src/main.js`, `src/index.html`: sound, input, screens.
- `test/bot.mjs`: the scripted operator.

In-app check: `DIGSITE_SELFTEST=/tmp/out.png "build/Dig Site.app/Contents/MacOS/DigSite"`
prints the frame rate, saves a picture and quits.

## License

[MIT](LICENSE). Three.js is also MIT licensed, and its license ships inside the app.
