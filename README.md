# Dig Site

An excavator simulator for macOS: a Three.js game in one offline HTML file, inside a small Swift window.

    npm test            # physics checks, plus a scripted operator that finishes every scored job
    npm run build       # dist/index.html
    ./mac/build.sh      # build/Dig Site.app

- `src/sim.js`: soil, excavator, truck, jobs. No graphics, runs in node.
- `src/scene.js`, `src/look.js`: models, ground shader, sky, post-processing.
- `src/audio.js`, `src/main.js`, `src/index.html`: sound, input, screens.
- `test/bot.mjs`: the scripted operator.

In-app check: `DIGSITE_SELFTEST=/tmp/out.png "build/Dig Site.app/Contents/MacOS/DigSite"` prints the frame rate, saves a picture and quits.
