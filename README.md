# Capital Coords 🌍

A daily geography game. Each day everyone gets the same capital city. Drag the **latitude** bar (left) and the **longitude** bar (bottom) to move a point on the globe while a drawn eye watches it. When it's where you think the city is, lock in your one guess.

## How to play

- The vertical bar sets latitude, from 90° S to 90° N. The horizontal bar sets longitude, from 180° W to 180° E.
- You can also drag on the globe itself: the latitude circle moves north–south, the meridian moves east–west, and the point moves freely in any direction. The globe turns to keep the point in front. Dragging anywhere else on the globe spins it to look around.
- Guesses are whole degrees. For fine adjustments, focus a bar and use the arrow keys: 1° per step, or 10° with Shift.
- You get one guess per day. Matching the city's coordinates rounded to whole degrees is a 5,000-point bullseye. Any other guess is scored by great-circle distance: `5000 · e^(−km / 1500)`.
- After guessing, the real city appears on the globe with its coordinates, next to your score. The share button copies a result summary. A new capital arrives at midnight (your local time).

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
| `js/sliders.js` | Draggable degree bars with keyboard and touch support |
| `js/globe.js` | Orthographic globe, draggable point and guide lines, and the answer reveal |
| `js/eye.js` | Moves the eye's iris to look at the point on the globe |
| `js/game.js` | Scoring, saved results (in `localStorage`) and sharing |

Text uses the [DSEG](https://github.com/keshikan/DSEG) clock-display fonts: seven segments for numbers and 14 segments for city names, which seven segments can't spell. The globe uses [d3](https://d3js.org) and [world-atlas](https://github.com/topojson/world-atlas) country shapes from the jsDelivr CDN.

> Editing the capitals list (adding, removing or reordering entries) changes the future daily order. Fixing a coordinate in place is safe.
