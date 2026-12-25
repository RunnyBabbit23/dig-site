# Dig Site

An excavator and bulldozer simulator for macOS. The ground is real: dig a hole
and it stays dug, pile up dirt and it slumps.

**[Download Dig Site](https://github.com/RunnyBabbit23/dig-site/releases/latest)** for Apple
silicon Macs with macOS 13 or later. Open the zip and move Dig Site to your
Applications folder. It is signed and notarized by Apple.

![A yellow excavator scooping from a dirt pile beside a red dump truck](docs/screenshot.jpg)
![A yellow bulldozer pushing a landslide off a road](docs/bulldozer.jpg)

## Jobs

| Job | Machine | What you do |
| --- | --- | --- |
| First Shift | Excavator | Load a dump truck from the stockpile |
| Drain Trench | Excavator | Cut an 8 m trench to depth |
| Live Line | Excavator | Trench past a buried gas main without hitting it |
| Foundation | Excavator | Dig a footing and haul the spoil away |
| Backfill | Excavator | Fill the old trench and grade it flat |
| Road Slide | Bulldozer | Push a landslide off the road |
| Level Pad | Bulldozer | Cut the mounds, fill the dips, leave it flat |
| Stock Pond | Bulldozer | Cut a pond with sloping ends |
| Open Site | Both | No goals and endless trucks, with five things buried to find |

Every job but Open Site is timed and scored out of three stars.

## Build from source

You need macOS 13 or later, [Node.js](https://nodejs.org), and Apple's Command
Line Tools (`xcode-select --install`).

    git clone https://github.com/RunnyBabbit23/dig-site.git
    cd dig-site
    npm ci
    ./mac/build.sh
    open "build/Dig Site.app"

To keep it, drag `build/Dig Site.app` into Applications. The game runs offline.

## Controls

### Excavator

| Keys | Action |
| --- | --- |
| `A` / `D` | Swing left / right |
| `W` / `S` | Stick out / in |
| `↑` / `↓` | Boom up / down |
| `←` / `→` | Curl / dump the bucket |
| `Shift` + `WASD` | Drive |
| `R` / `F`, `T` / `G` | Left and right tracks separately |
| `Space` | Fine control |

### Bulldozer

| Keys | Action |
| --- | --- |
| `W` / `S` | Forward / reverse |
| `A` / `D` | Turn left / right |
| `↑` / `↓` | Raise / lower the blade |
| `←` / `→` | Tilt the blade |
| `Space` | Hold the blade level at its current height, or let it go |

Take thin cuts. A deep cut or a big heap slows the machine and spins the tracks.

### Either machine

| Keys | Action |
| --- | --- |
| `Tab` | Switch machine, on Open Site |
| `H` | Send the truck |
| `C`, or `1` to `4` | Camera: chase, cab, overview, side |
| Mouse | Drag to look around, scroll to zoom |
| `X` | Control pattern |
| `L` / `M` / `K` | Light / sound / hide the key guide |
| `Esc` | Pause |

These are the Easy controls. `X` switches to ISO, the usual excavator pattern,
or SAE, the backhoe pattern. In both, the bulldozer's `↑` lowers the blade and
`↓` raises it. The game also reads standard controllers, though
that hasn't been tested on real hardware yet.

## Code

A [Three.js](https://threejs.org) game bundled into one HTML file, inside a
small Swift window.

    npm test            # physics checks, plus a scripted operator that plays the jobs
    npm run build       # dist/index.html

- `src/sim.js`: soil, excavator, bulldozer, truck, jobs. No graphics, runs in node.
- `src/scene.js`, `src/look.js`: models, ground shader, sky, post-processing.
- `src/audio.js`, `src/main.js`, `src/index.html`: sound, input, screens.
- `test/bot.mjs`: the scripted operator.

In-app check: `DIGSITE_SELFTEST=/tmp/out.png "build/Dig Site.app/Contents/MacOS/DigSite"`
prints the frame rate, saves a picture and quits. Add `DIGSITE_JOB=road` to check
another job.

## License

[MIT](LICENSE). Three.js is also MIT licensed, and its license ships inside the app.
