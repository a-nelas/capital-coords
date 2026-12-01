// Orthographic globe with a draggable guess point, latitude circle and meridian.
// The view follows the point on a "leash": the point can move freely within
// LEASH of the view centre, and beyond that the globe turns to keep it in front.

const SIZE = 500;
const R = 238;
const C = SIZE / 2;
const LEASH = (50 * Math.PI) / 180;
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
    this.dragging = false;
    this.dragDisabled = false;
    this.anim = 0;
    this.onRender = null;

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
      parallelHit: svgEl("path", { class: "hit hit-lat" }, svg),
      meridianHit: svgEl("path", { class: "hit hit-lon" }, svg),
      actual: svgEl("circle", { class: "dot dot-actual", r: 7 }, svg),
      point: svgEl("circle", { class: "dot dot-guess", r: 7.5 }, svg),
      pointHit: svgEl("circle", { class: "hit hit-point", r: 22 }, svg),
    };
    this.els.actual.style.display = "none";
    container.append(svg);
    this.enableSpin();
    this.render();
  }

  // Dragging the globe's surface (anywhere but the point and guides) spins it.
  // The guess stays where it is, so it may turn out of sight; moving it again
  // brings the globe back around.
  enableSpin() {
    const svg = this.svg;
    let start = null;
    svg.addEventListener("pointerdown", (e) => {
      if (e.button > 0 || this.dragging || e.target.classList.contains("hit")) return;
      const [x, y] = this.toSvg(e);
      if (Math.hypot(x - C, y - C) > R) return;
      e.preventDefault();
      svg.setPointerCapture(e.pointerId);
      cancelAnimationFrame(this.anim);
      start = { x, y, view: { ...this.view } };
      this.container.classList.add("spinning");
    });
    svg.addEventListener("pointermove", (e) => {
      if (!start || !svg.hasPointerCapture(e.pointerId)) return;
      const [x, y] = this.toSvg(e);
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
      start = null;
      this.container.classList.remove("spinning");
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

  isVisible({ lat, lon }) {
    return d3.geoDistance([this.view.lon, this.view.lat], [lon, lat]) < Math.PI / 2 - 1e-6;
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
    const par = path(Globe.parallel(lat)) || "";
    const mer = path(Globe.meridian(lon)) || "";
    els.parallel.setAttribute("d", par);
    els.parallelHit.setAttribute("d", par);
    els.meridian.setAttribute("d", mer);
    els.meridianHit.setAttribute("d", mer);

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
    this.onRender?.();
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
      const k = Math.min(1, (now - start) / ms);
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

  // ---------- dragging ----------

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

  // Latitude circle drags north–south, meridian drags east–west, point drags anywhere.
  enableDrag(onMove) {
    const handles = [
      [this.els.parallelHit, { lat: true }],
      [this.els.meridianHit, { lon: true }],
      [this.els.pointHit, { lat: true, lon: true }],
    ];
    for (const [el, axes] of handles) {
      const move = (e) => {
        const { lat, lon } = this.pointerToLatLon(e);
        onMove({ lat: axes.lat ? lat : undefined, lon: axes.lon ? lon : undefined });
      };
      el.addEventListener("pointerdown", (e) => {
        if (this.dragDisabled || e.button > 0) return;
        e.preventDefault();
        el.setPointerCapture(e.pointerId);
        cancelAnimationFrame(this.anim);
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
  }

  disableDrag() {
    this.dragDisabled = true;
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

  centerClientPoint() {
    return this.toClient([C, C]);
  }

  clientRadius() {
    const ctm = this.svg.getScreenCTM();
    return ctm ? R * Math.hypot(ctm.a, ctm.b) : 0;
  }
}
