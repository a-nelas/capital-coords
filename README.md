# Capital Coords 🌍

A daily geography game. Each day everyone gets the same capital city. Move a point on a night-time globe to where you think the city is, then click the eye to lock in your one guess.

## How to play

- Tap a spot on the globe and the point glides there, or drag the point itself. Dragging anywhere else on the globe spins it to look around. The globe turns to keep the point in front.
- Guesses are whole degrees. The latitude floats just above the point's latitude circle and the longitude beside its meridian. When the point (or, after guessing, the real city) is round the back of the globe, its coordinates float just outside the nearest edge. For fine adjustments, focus the globe and use the arrow keys: 1° per step, or 10° with Shift.
- The eye follows your mouse around the page and blinks now and then. Click it (or focus it and press Enter) to blink and lock in your guess.
- You get one guess per day. Matching the city's coordinates rounded to whole degrees is a 5,000-point bullseye. Any other guess is scored by great-circle distance: `5000 · e^(−km / 1500)`.
- After guessing, the real city appears on the globe with its coordinates beside it, joined to your guess by a dashed line. A new capital arrives at midnight (your local time).

## Running locally

ES modules need an HTTP server, so opening the file directly won't work:

```powershell
python -m http.server 8000
```

Then open http://localhost:8000. To play any puzzle as a practice round that isn't saved, add `?day=N`.

## Deploying to GitHub Pages

It's a static site with no build step:

1. Push this folder to a GitHub repository.
2. Go to **Settings → Pages → Build and deployment**, set **Source: Deploy from a branch**, pick `main` and `/ (root)`, and save.
3. The game goes live at `https://<user>.github.io/<repo>/`.

## How it works

| File | Purpose |
| --- | --- |
| `index.html`, `style.css` | Layout, styling and the eye artwork (inline SVG) |
| `js/capitals.js` | 194 capitals: the UN member states plus Vatican City |
| `js/daily.js` | Turns the local date into a puzzle number and picks a capital with a seeded shuffle, so there are no repeats within a 194-day cycle |
| `js/globe.js` | Orthographic globe: the point (drag or tap to move), its labelled guide lines, spinning, and the answer reveal |
| `js/eye.js` | Moves the eye's iris to follow the mouse (or the point), and blinks: now and then on its own, and on click |
| `js/game.js` | Scoring and saved results (in `localStorage`) |

Text uses the [DSEG](https://github.com/keshikan/DSEG) clock-display fonts: seven segments for numbers and 14 segments for city names, which seven segments can't spell. The globe uses [d3](https://d3js.org) and [world-atlas](https://github.com/topojson/world-atlas) country shapes from the jsDelivr CDN.

> When you change a script or the stylesheet, bump the `?v=` number in `index.html` and in the imports at the top of `js/game.js`. That stops returning players from mixing a new page with old cached files.

> Editing the capitals list (adding, removing or reordering entries) changes the future daily order. Fixing a coordinate in place is safe.
