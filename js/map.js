// Flat (equirectangular) world map: x is linear in longitude and y in latitude,
// so the crosshair lines up exactly with the latitude/longitude bars.

const W = 1000;
const H = 500;
const SVG_NS = "http://www.w3.org/2000/svg";
const LAND_URL = "https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/countries-110m.json";

// Position as a fraction (0..1) of the map's width/height.
const frac = (lat, lon) => ({ x: (lon + 180) / 360, y: (90 - lat) / 180 });

function svgEl(name, attrs = {}) {
  const el = document.createElementNS(SVG_NS, name);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

function div(className) {
  const el = document.createElement("div");
  el.className = className;
  return el;
}

export class WorldMap {
  constructor(container) {
    this.container = container;
    this.svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: "none", "aria-hidden": "true" });
    this.svg.append(svgEl("rect", { class: "ocean", width: W, height: H }));
    this.land = svgEl("g", { class: "land" });
    this.grid = svgEl("g", { class: "graticule" });
    this.route = svgEl("g", { class: "route" });
    this.svg.append(this.land, this.grid, this.route);
    this.drawGraticule();

    this.crossH = div("cross cross-h");
    this.crossV = div("cross cross-v");
    this.pin = div("pin pin-guess");
    this.target = div("pin pin-actual");
    this.targetLabel = div("pin-label");
    this.target.hidden = this.targetLabel.hidden = true;

    container.append(this.svg, this.crossH, this.crossV, this.target, this.targetLabel, this.pin);
  }

  drawGraticule() {
    for (let lon = -150; lon <= 150; lon += 30) {
      const x = ((lon + 180) / 360) * W;
      this.grid.append(svgEl("line", { x1: x, x2: x, y1: 0, y2: H, class: lon === 0 ? "major" : "" }));
    }
    for (let lat = -60; lat <= 60; lat += 30) {
      const y = ((90 - lat) / 180) * H;
      this.grid.append(svgEl("line", { x1: 0, x2: W, y1: y, y2: y, class: lat === 0 ? "major" : "" }));
    }
  }

  get projection() {
    return d3.geoEquirectangular().scale(W / (2 * Math.PI)).translate([W / 2, H / 2]);
  }

  async loadLand() {
    if (!window.d3 || !window.topojson) throw new Error("Map libraries failed to load");
    const res = await fetch(LAND_URL);
    if (!res.ok) throw new Error(`Map data request failed (${res.status})`);
    const topo = await res.json();
    const path = d3.geoPath(this.projection);
    const countries = topojson.feature(topo, topo.objects.countries).features;
    for (const f of countries) this.land.append(svgEl("path", { d: path(f) }));
  }

  // Lets the player drag the horizontal line (latitude only), the vertical line
  // (longitude only) or the point (both). `onMove` gets { lat?, lon? }.
  enableDrag(onMove) {
    const handles = new Map([
      [this.crossH, { lat: true }],
      [this.crossV, { lon: true }],
      [this.pin, { lat: true, lon: true }],
    ]);
    let active = null;

    const move = (e) => {
      const r = this.container.getBoundingClientRect();
      const fx = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
      const fy = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
      onMove({
        lat: active.lat ? 90 - fy * 180 : undefined,
        lon: active.lon ? fx * 360 - 180 : undefined,
      });
    };

    for (const [el, axes] of handles) {
      el.classList.add("draggable");
      el.addEventListener("pointerdown", (e) => {
        if (this.dragDisabled || e.button > 0) return;
        e.preventDefault();
        e.stopPropagation();
        el.setPointerCapture(e.pointerId);
        active = axes;
        this.container.classList.add("dragging");
        move(e);
      });
      el.addEventListener("pointermove", (e) => {
        if (active === axes && el.hasPointerCapture(e.pointerId)) move(e);
      });
      const end = (e) => {
        if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
        active = null;
        this.container.classList.remove("dragging");
      };
      el.addEventListener("pointerup", end);
      el.addEventListener("pointercancel", end);
    }
  }

  disableDrag() {
    this.dragDisabled = true;
    this.container.classList.add("locked");
  }

  setCrosshair(lat, lon) {
    const { x, y } = frac(lat, lon);
    this.crossH.style.top = `${y * 100}%`;
    this.crossV.style.left = `${x * 100}%`;
    this.pin.style.left = `${x * 100}%`;
    this.pin.style.top = `${y * 100}%`;
  }

  reveal(guess, actual, label) {
    this.container.classList.add("revealed");
    const { x, y } = frac(actual.lat, actual.lon);
    for (const el of [this.target, this.targetLabel]) {
      el.hidden = false;
      el.style.left = `${x * 100}%`;
      el.style.top = `${y * 100}%`;
    }
    this.targetLabel.textContent = label;
    this.targetLabel.classList.toggle("flip-x", x > 0.8);
    this.targetLabel.classList.toggle("flip-y", y < 0.12);

    this.route.replaceChildren();
    const line = { type: "LineString", coordinates: [[guess.lon, guess.lat], [actual.lon, actual.lat]] };
    const d = window.d3
      ? d3.geoPath(this.projection)(line)
      : `M${frac(guess.lat, guess.lon).x * W},${frac(guess.lat, guess.lon).y * H}L${x * W},${y * H}`;
    if (d) this.route.append(svgEl("path", { d }));
  }
}
