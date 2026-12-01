// The drawn eye: its iris follows a point on screen (the guess on the globe).

const IRIS_BASE = { x: 669.775, y: 215.311 }; // where the iris is drawn in the art
const REST = { x: 338, y: 262 }; // iris centre when looking straight ahead
const REACH = { x: 64, y: 40 }; // how far the iris can travel from REST
const TOWARD_GLOBE = 30; // offset toward the globe's centre
const ACROSS_GLOBE = { x: 30, y: 34 }; // extra offset as the point moves across the globe
const IRIS_SCALE = 0.86;
const LASH_LENGTH = 0.72; // lashes are drawn at this fraction of the original art
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

function setTransform(el, x, y, rot, sx, sy, ox, oy) {
  el.setAttribute(
    "transform",
    `translate(${(x + ox).toFixed(2)} ${(y + oy).toFixed(2)}) rotate(${rot}) scale(${sx.toFixed(3)} ${sy.toFixed(3)}) translate(${-ox} ${-oy})`,
  );
}

export function createEye(svg) {
  const iris = svg.querySelector("#iris-pupil");
  const pupil = svg.querySelector("#pupil");
  const cur = { x: 0, y: 0, pupil: 1 };
  const target = { x: 0, y: 0, pupil: 1 };
  let raf = 0;

  function draw() {
    const nx = cur.x / REACH.x;
    const ny = cur.y / REACH.y;
    // Foreshorten the iris as it turns away from straight ahead.
    const sx = IRIS_SCALE * (1 - 0.22 * Math.abs(nx));
    const sy = IRIS_SCALE * (1 - 0.15 * Math.abs(ny));
    setTransform(iris, REST.x + cur.x - IRIS_BASE.x, REST.y + cur.y - IRIS_BASE.y, 4, sx, sy, IRIS_BASE.x, IRIS_BASE.y);
    setTransform(pupil, 0, 0, 0, cur.pupil, cur.pupil, IRIS_BASE.x, IRIS_BASE.y);
  }

  function tick() {
    const k = 0.22;
    cur.x += (target.x - cur.x) * k;
    cur.y += (target.y - cur.y) * k;
    cur.pupil += (target.pupil - cur.pupil) * 0.08;
    const done =
      Math.abs(target.x - cur.x) < 0.05 && Math.abs(target.y - cur.y) < 0.05 && Math.abs(target.pupil - cur.pupil) < 0.002;
    if (done) Object.assign(cur, target);
    draw();
    raf = done ? 0 : requestAnimationFrame(tick);
  }

  function animate() {
    if (reduceMotion) {
      Object.assign(cur, target);
      draw();
    } else if (!raf) {
      raf = requestAnimationFrame(tick);
    }
  }

  const toEye = (pt) => new DOMPoint(pt.x, pt.y).matrixTransform(svg.getScreenCTM().inverse());

  // Looks toward the globe, then further toward wherever `point` sits on it.
  // All arguments are in client pixels.
  function lookAt(point, center, radius) {
    if (!point || !center || !radius || !svg.getScreenCTM()) return;
    const p = toEye(point);
    const c = toEye(center);
    const r = Math.abs(toEye({ x: center.x + radius, y: center.y }).x - c.x) || 1;
    const toC = { x: c.x - REST.x, y: c.y - REST.y };
    const len = Math.hypot(toC.x, toC.y) || 1;
    let x = (toC.x / len) * TOWARD_GLOBE + ((p.x - c.x) / r) * ACROSS_GLOBE.x;
    let y = (toC.y / len) * TOWARD_GLOBE + ((p.y - c.y) / r) * ACROSS_GLOBE.y;
    // Keep the iris inside an ellipse around its resting place.
    const e = Math.hypot(x / REACH.x, y / REACH.y);
    if (e > 1) {
      x /= e;
      y /= e;
    }
    target.x = x;
    target.y = y;
    animate();
  }

  function setPupil(scale) {
    target.pupil = scale;
    animate();
  }

  // Shorten each lash by scaling it toward its root, where it meets the lid
  // (the first point of its path).
  for (const lash of svg.querySelectorAll(".lashes path")) {
    const m = /^M\s*(-?[\d.]+)[\s,]+(-?[\d.]+)/.exec(lash.getAttribute("d"));
    if (m) lash.setAttribute("transform", `translate(${m[1]} ${m[2]}) scale(${LASH_LENGTH}) translate(${-m[1]} ${-m[2]})`);
  }

  draw();
  return { lookAt, setPupil };
}
