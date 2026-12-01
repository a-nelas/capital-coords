// Orthographic globe with the guess point, its latitude circle and meridian,
// and degree labels sitting on those lines.
//
// The view follows the point on a "leash": the point can move freely within
// LEASH of the view centre, and beyond that the globe turns to keep it in front.

const SIZE = 500;
const R = 238;
const C = SIZE / 2;
const LEASH = (50 * Math.PI) / 180;
const LABEL_LIMIT = (72 * Math.PI) / 180; // labels stay this far inside the rim
const TAP_SLOP = 5; // SVG units a press can wander and still count as a tap
const SVG_NS = "http://www.w3.org/2000/svg";
const LAND_URL = "https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/countries-110m.json";
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

function svgEl(name, attrs = {}, parent) {
  const el = document.createElementNS(SVG_NS, name);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  parent?.append(el);
  return el;
}

const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

export class Globe {
  constructor(container) {
    this.container = container;
    this.view = { lat: 20, lon: 0 };
    this.guess = { lat: 0, lon: 0 };
    this.actual = null;
    this.land = null;
    this.borders = null;
    this.labels = null;
    this.dragging = false;
    this.dragDisabled = false;
    this.anim = 0;
    this.travel = 0;
    this.onRender = null;
    this.onTap = null;

    this.projection = d3.geoOrthographic().scale(R).translate([C, C]).clipAngle(90).precision(0.3);
    this.path = d3.geoPath(this.projection);
    this.graticule = d3.geoGraticule().step([30, 30])();

    const svg = (this.svg = svgEl("svg", { viewBox: `0 0 ${SIZE} ${SIZE}`, "aria-hidden": "true" }));
    const defs = svgEl("defs", {}, svg);
    // Night: a deep navy sphere, lit faintly from the upper left, with a thin
    // atmospheric glow around the rim.
    const grad = svgEl("radialGradient", { id: "sphere-shade", cx: "36%", cy: "30%", r: "80%" }, defs);
    svgEl("stop", { offset: "0", "stop-color": "#1c3452" }, grad);
    svgEl("stop", { offset: "0.6", "stop-color": "#0d1c2e" }, grad);
    svgEl("stop", { offset: "1", "stop-color": "#050b14" }, grad);
    const GLOW = R * 1.06;
    const glow = svgEl("radialGradient", { id: "atmosphere", cx: C, cy: C, r: GLOW, gradientUnits: "userSpaceOnUse" }, defs);
    svgEl("stop", { offset: R / GLOW - 0.01, "stop-color": "#5b8fd6", "stop-opacity": "0.55" }, glow);
    svgEl("stop", { offset: "1", "stop-color": "#5b8fd6", "stop-opacity": "0" }, glow);
    svgEl("circle", { cx: C, cy: C, r: GLOW, fill: "url(#atmosphere)", "pointer-events": "none" }, svg);

    this.els = {
      sphere: svgEl("path", { class: "sphere", fill: "url(#sphere-shade)" }, svg),
      grid: svgEl("path", { class: "graticule" }, svg),
      land: svgEl("path", { class: "land" }, svg),
      borders: svgEl("path", { class: "borders" }, svg),
      route: svgEl("path", { class: "route" }, svg),
      parallel: svgEl("path", { class: "guide" }, svg),
      meridian: svgEl("path", { class: "guide" }, svg),
      outline: svgEl("path", { class: "outline" }, svg),
      actual: svgEl("circle", { class: "dot dot-actual", r: 7 }, svg),
      point: svgEl("circle", { class: "dot dot-guess", r: 7.5 }, svg),
      pointHit: svgEl("circle", { class: "hit hit-point", r: 22 }, svg),
    };
    this.els.actual.style.display = "none";
    container.append(svg);
    this.enableSpinAndTap();
    this.render();
  }

  // HTML elements placed over the globe: { lat, lon } sit on the guess's
  // latitude circle and meridian; `actual` sits beside the revealed city.
  attachLabels(labels) {
    this.labels = labels;
    for (const el of Object.values(labels)) this.container.append(el);
    this.render();
  }

  // Dragging the globe's surface spins it (the guess stays where it is, so it
  // may turn out of sight; moving it again brings the globe back around).
  // A tap without dragging calls `onTap` with the tapped { lat, lon }.
  enableSpinAndTap() {
    const svg = this.svg;
    let start = null;
    svg.addEventListener("pointerdown", (e) => {
      if (e.button > 0 || this.dragging || e.target.classList.contains("hit")) return;
      const [x, y] = this.toSvg(e);
      if (Math.hypot(x - C, y - C) > R) return;
      e.preventDefault();
      svg.setPointerCapture(e.pointerId);
      cancelAnimationFrame(this.anim);
      this.stopTravel();
      start = { x, y, view: { ...this.view }, moved: false };
    });
    svg.addEventListener("pointermove", (e) => {
      if (!start || !svg.hasPointerCapture(e.pointerId)) return;
      const [x, y] = this.toSvg(e);
      if (!start.moved && Math.hypot(x - start.x, y - start.y) < TAP_SLOP) return;
      start.moved = true;
      this.container.classList.add("spinning");
      const k = 180 / (Math.PI * R); // degrees per SVG unit: one radius ≈ 57°
      const lon = start.view.lon - (x - start.x) * k;
      this.view = {
        lat: Math.max(-89, Math.min(89, start.view.lat + (y - start.y) * k)),
        lon: ((((lon + 180) % 360) + 360) % 360) - 180,
      };
      this.render();
    });
    const end = (e) => {
      if (!start) return;
      if (svg.hasPointerCapture(e.pointerId)) svg.releasePointerCapture(e.pointerId);
      const tapped = !start.moved && e.type === "pointerup";
      start = null;
      this.container.classList.remove("spinning");
      if (tapped && !this.dragDisabled) this.onTap?.(this.pointerToLatLon(e));
    };
    svg.addEventListener("pointerup", end);
    svg.addEventListener("pointercancel", end);
  }

  toSvg(e) {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(this.svg.getScreenCTM().inverse());
    return [p.x, p.y];
  }

  async loadLand() {
    const res = await fetch(LAND_URL);
    if (!res.ok) throw new Error(`Map data request failed (${res.status})`);
    const topo = await res.json();
    this.land = topojson.feature(topo, topo.objects.land ?? topo.objects.countries);
    this.borders = topojson.mesh(topo, topo.objects.countries, (a, b) => a !== b);
    this.render();
  }

  // ---------- geometry ----------

  static parallel(lat) {
    const coords = [];
    for (let lon = -180; lon <= 180; lon += 2) coords.push([lon, lat]);
    return { type: "LineString", coordinates: coords };
  }

  static meridian(lon) {
    return { type: "LineString", coordinates: [-90, -45, 0, 45, 90].map((lat) => [lon, lat]) };
  }

  distanceFromView([lon, lat]) {
    return d3.geoDistance([this.view.lon, this.view.lat], [lon, lat]);
  }

  isVisible({ lat, lon }) {
    return this.distanceFromView([lon, lat]) < Math.PI / 2 - 1e-6;
  }

  render() {
    const { els, path } = this;
    this.projection.rotate([-this.view.lon, -this.view.lat]);
    const sphere = path({ type: "Sphere" });
    els.sphere.setAttribute("d", sphere);
    els.outline.setAttribute("d", sphere);
    els.grid.setAttribute("d", path(this.graticule) || "");
    if (this.land) {
      els.land.setAttribute("d", path(this.land) || "");
      els.borders.setAttribute("d", path(this.borders) || "");
    }

    const { lat, lon } = this.guess;
    els.parallel.setAttribute("d", path(Globe.parallel(lat)) || "");
    els.meridian.setAttribute("d", path(Globe.meridian(lon)) || "");

    const [x, y] = this.projection([lon, lat]);
    const visible = this.isVisible(this.guess);
    for (const el of [els.point, els.pointHit]) {
      el.setAttribute("cx", x);
      el.setAttribute("cy", y);
      el.style.display = visible ? "" : "none";
    }

    if (this.actual) {
      const [ax, ay] = this.projection([this.actual.lon, this.actual.lat]);
      els.actual.setAttribute("cx", ax);
      els.actual.setAttribute("cy", ay);
      els.actual.style.display = this.isVisible(this.actual) ? "" : "none";
      els.route.setAttribute("d", path({ type: "LineString", coordinates: [[lon, lat], [this.actual.lon, this.actual.lat]] }) || "");
    }
    this.placeLabels();
    this.onRender?.();
  }

  // ---------- labels ----------

  // Centre a label on (x, y) in globe units.
  static setPos(el, x, y) {
    el.style.visibility = "";
    el.style.left = `${(x / SIZE) * 100}%`;
    el.style.top = `${(y / SIZE) * 100}%`;
  }

  // A label's size in globe units.
  labelSize(el) {
    const scale = SIZE / (this.container.clientWidth || SIZE); // page pixels → globe units
    return { w: el.offsetWidth * scale, h: el.offsetHeight * scale };
  }

  placeAt(el, coords) {
    if (!coords) {
      el.style.visibility = "hidden";
      return null;
    }
    const [x, y] = this.projection(coords);
    Globe.setPos(el, x, y);
    return x;
  }

  // Where a label goes when its spot is round the back (or too near the rim
  // to read): floating just outside the edge, in the direction of the spot.
  // The raw orthographic projection of a far-side point still points that way.
  edgeSpot(el, coords) {
    const [px, py] = this.projection(coords);
    const len = Math.hypot(px - C, py - C);
    const ux = len > 1e-6 ? (px - C) / len : 0;
    const uy = len > 1e-6 ? (py - C) / len : -1;
    const { w, h } = this.labelSize(el);
    const r = R + (Math.abs(ux) * w + Math.abs(uy) * h) / 2 + 8;
    return { x: C + ux * r, y: C + uy * r, ux, uy, w, h, r };
  }

  // Keep a floating label on the page (narrow screens have little room
  // beside the globe).
  keepOnPage(e) {
    const box = this.container.getBoundingClientRect();
    const k = box.width / SIZE; // page pixels per globe unit
    if (!k) return;
    const pad = 4 / k;
    const pageW = document.documentElement.clientWidth;
    const pageH = document.documentElement.clientHeight;
    const minX = -box.left / k + e.w / 2 + pad;
    const maxX = (pageW - box.left) / k - e.w / 2 - pad;
    const minY = -box.top / k + e.h / 2 + pad;
    const maxY = (pageH - box.top) / k - e.h / 2 - pad;
    e.x = Math.min(maxX, Math.max(minX, e.x));
    e.y = Math.min(maxY, Math.max(minY, e.y));
  }

  // Float a label just off its line at `coords`: above it, or to the right
  // when the line runs close to vertical. `next` is a nearby point on the
  // same line, which gives the line's direction on screen.
  placeBeside(el, coords, next) {
    this.placeAt(el, coords);
    if (!coords) return;
    const [x0, y0] = this.projection(coords);
    const [x1, y1] = this.projection(next);
    const len = Math.hypot(x1 - x0, y1 - y0) || 1;
    let nx = -(y1 - y0) / len;
    let ny = (x1 - x0) / len;
    if (Math.abs(ny) > 0.5 ? ny > 0 : nx < 0) {
      nx = -nx;
      ny = -ny;
    }
    const { w, h } = this.labelSize(el);
    const off = (Math.abs(nx) * w + Math.abs(ny) * h) / 2 + 4;
    el.style.left = `${((x0 + nx * off) / SIZE) * 100}%`;
    el.style.top = `${((y0 + ny * off) / SIZE) * 100}%`;
  }

  // Latitude sits on the latitude circle beside the point; longitude sits on
  // the meridian above or below it. Each takes the first spot that is well
  // inside the visible side of the globe. When there is none (the point is
  // round the back or near the rim), the label floats outside the nearest edge.
  placeLabels() {
    const L = this.labels;
    if (!L) return;
    const { lat, lon } = this.guess;
    const inside = (p) => this.distanceFromView(p) < LABEL_LIMIT;
    const stretch = 1 / Math.max(0.35, Math.cos((lat * Math.PI) / 180)); // parallels shrink toward the poles
    const latSpots = [24, -24, 42, -42, 12, -12].map((d) => [lon + d * stretch, lat]);
    const lonSpots = [18, -18, 32, -32, 9, -9].map((d) => [lon, lat + d]).filter(([, la]) => Math.abs(la) <= 88);
    // Once the point itself nears the rim or goes round the back, both labels
    // wait at the edge toward it, together.
    const pointInside = inside([lon, lat]);
    const latSpot = pointInside ? latSpots.find(inside) : null;
    const lonSpot = pointInside ? lonSpots.find(inside) : null;

    const latEdge = latSpot ? null : this.edgeSpot(L.lat, [lon, lat]);
    const lonEdge = lonSpot ? null : this.edgeSpot(L.lon, [lon, lat]);
    if (latEdge && lonEdge) this.separate(latEdge, lonEdge);
    for (const e of [latEdge, lonEdge]) if (e) this.keepOnPage(e);
    L.lat.classList.toggle("offside", !!latEdge);
    L.lon.classList.toggle("offside", !!lonEdge);
    if (latEdge) Globe.setPos(L.lat, latEdge.x, latEdge.y);
    else this.placeBeside(L.lat, latSpot, [latSpot[0] + 1, latSpot[1]]);
    if (lonEdge) Globe.setPos(L.lon, lonEdge.x, lonEdge.y);
    else this.placeBeside(L.lon, lonSpot, [lonSpot[0], lonSpot[1] + (lonSpot[1] > 0 ? -1 : 1)]);

    // The real city's coordinates: beside its dot, or at the nearest edge
    // while it is round the back.
    if (L.actual) {
      const a = this.actual && [this.actual.lon, this.actual.lat];
      const off = !!a && !this.isVisible(this.actual);
      L.actual.classList.toggle("offside", off);
      if (off) {
        L.actual.classList.remove("flip");
        const e = this.edgeSpot(L.actual, a);
        this.keepOnPage(e);
        Globe.setPos(L.actual, e.x, e.y);
      } else {
        const x = this.placeAt(L.actual, a);
        L.actual.classList.toggle("flip", x !== null && x > SIZE * 0.62);
      }
    }
  }

  // Two labels floating at the edge: if they would overlap, set them side by
  // side along the rim around their shared direction.
  separate(a, b) {
    const overlap = Math.abs(a.x - b.x) < (a.w + b.w) / 2 + 4 && Math.abs(a.y - b.y) < (a.h + b.h) / 2 + 4;
    if (!overlap) return;
    let ux = a.ux + b.ux;
    let uy = a.uy + b.uy;
    const len = Math.hypot(ux, uy) || 1;
    ux /= len;
    uy /= len;
    a.r = b.r = Math.min(a.r, b.r);
    const tx = -uy;
    const ty = ux;
    const ext = (e) => (Math.abs(tx) * e.w + Math.abs(ty) * e.h) / 2 + 3;
    // Keep latitude first reading left to right (or top to bottom).
    const sign = tx > 0 || (tx === 0 && ty > 0) ? 1 : -1;
    for (const [e, side] of [[a, -sign], [b, sign]]) {
      const r = e.r + ext(e) * 0.3; // ease outward a little to follow the curve
      e.x = C + ux * r + tx * ext(e) * side;
      e.y = C + uy * r + ty * ext(e) * side;
    }
  }

  // ---------- view ----------

  // The view centre that keeps `p` within LEASH of the current centre.
  leashedView(p) {
    const v = [this.view.lon, this.view.lat];
    const q = [p.lon, p.lat];
    const d = d3.geoDistance(v, q);
    if (d <= LEASH) return null;
    const [lon, lat] = d3.geoInterpolate(q, v)(LEASH / d);
    return { lat, lon };
  }

  animateView(target, ms = 550) {
    cancelAnimationFrame(this.anim);
    if (reduceMotion) {
      this.view = target;
      this.render();
      return;
    }
    const interp = d3.geoInterpolate([this.view.lon, this.view.lat], [target.lon, target.lat]);
    const start = performance.now();
    const step = (now) => {
      const k = Math.min(1, Math.max(0, (now - start) / ms));
      const [lon, lat] = interp(ease(k));
      this.view = { lat, lon };
      this.render();
      if (k < 1) this.anim = requestAnimationFrame(step);
    };
    this.anim = requestAnimationFrame(step);
  }

  setGuess(lat, lon) {
    this.guess = { lat, lon };
    if (!this.dragging) {
      const v = this.leashedView(this.guess);
      if (v) {
        cancelAnimationFrame(this.anim);
        this.view = v;
      }
    }
    this.render();
  }

  // Glide the guess along the great circle to `target`, calling `onMove` each frame.
  travelTo(target, onMove) {
    this.stopTravel();
    const from = [this.guess.lon, this.guess.lat];
    const to = [target.lon, target.lat];
    const d = d3.geoDistance(from, to);
    if (reduceMotion || d < 1e-3) {
      onMove(target);
      return;
    }
    const interp = d3.geoInterpolate(from, to);
    const ms = Math.min(1100, 320 + d * 420);
    const start = performance.now();
    const step = (now) => {
      const k = Math.min(1, Math.max(0, (now - start) / ms));
      const [lon, lat] = interp(ease(k));
      onMove({ lat, lon });
      if (k < 1) this.travel = requestAnimationFrame(step);
    };
    this.travel = requestAnimationFrame(step);
  }

  stopTravel() {
    cancelAnimationFrame(this.travel);
  }

  // ---------- dragging the point ----------

  // Pointer position → { lat, lon } on the visible hemisphere (clamped to the rim).
  pointerToLatLon(e) {
    const [px, py] = this.toSvg(e);
    let dx = px - C;
    let dy = py - C;
    const d = Math.hypot(dx, dy);
    const max = R * 0.995;
    if (d > max) {
      dx = (dx / d) * max;
      dy = (dy / d) * max;
    }
    const [lon, lat] = this.projection.invert([C + dx, C + dy]);
    return { lat, lon };
  }

  enableDrag(onMove) {
    const el = this.els.pointHit;
    const move = (e) => onMove(this.pointerToLatLon(e));
    el.addEventListener("pointerdown", (e) => {
      if (this.dragDisabled || e.button > 0) return;
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      cancelAnimationFrame(this.anim);
      this.stopTravel();
      this.dragging = true;
      this.container.classList.add("dragging");
      move(e);
    });
    el.addEventListener("pointermove", (e) => {
      if (el.hasPointerCapture(e.pointerId)) move(e);
    });
    const end = (e) => {
      if (!el.hasPointerCapture(e.pointerId)) return;
      el.releasePointerCapture(e.pointerId);
      this.dragging = false;
      this.container.classList.remove("dragging");
      const v = this.leashedView(this.guess);
      if (v) this.animateView(v);
    };
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
  }

  disableDrag() {
    this.dragDisabled = true;
    this.stopTravel();
    this.container.classList.add("locked");
  }

  // Arrow keys move the guess while the globe has focus (Shift for 10°).
  enableKeys(onMove) {
    this.container.tabIndex = 0;
    this.container.addEventListener("keydown", (e) => {
      if (this.dragDisabled) return;
      const step = e.shiftKey ? 10 : 1;
      const { lat, lon } = this.guess;
      const moves = {
        ArrowUp: { lat: lat + step }, ArrowDown: { lat: lat - step },
        ArrowRight: { lon: lon + step }, ArrowLeft: { lon: lon - step },
      };
      if (!(e.key in moves)) return;
      e.preventDefault();
      this.stopTravel();
      onMove(moves[e.key]);
    });
  }

  // ---------- reveal ----------

  reveal(actual, animate) {
    this.actual = actual;
    this.els.actual.style.display = "";
    const [lon, lat] = d3.geoInterpolate([this.guess.lon, this.guess.lat], [actual.lon, actual.lat])(0.5);
    if (animate) this.animateView({ lat, lon }, 900);
    else {
      this.view = { lat, lon };
      this.render();
    }
  }

  // ---------- positions for the eye ----------

  toClient([x, y]) {
    const ctm = this.svg.getScreenCTM();
    if (!ctm) return null;
    const p = new DOMPoint(x, y).matrixTransform(ctm);
    return { x: p.x, y: p.y };
  }

  focusClientPoint() {
    const target = this.actual ?? this.guess;
    return this.toClient(this.projection([target.lon, target.lat]));
  }
}
