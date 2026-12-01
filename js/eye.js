// The drawn eye: its iris follows a point on screen (the guess on the globe).

const IRIS_BASE = { x: 669.775, y: 215.311 }; // where the iris is drawn in the art
const REST = { x: 338, y: 262 }; // iris centre when looking straight ahead
const REACH = { x: 62, y: 38 }; // how far the iris can travel from REST
const GAIN = { x: 58, y: 24 }; // offset per unit of (target − eye) / (globe centre − eye)
const IRIS_SCALE = 0.86;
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

  // `point` and `reference` are client coordinates; `reference` (the globe's
  // centre) sets the scale, so the whole globe maps onto the eye's range.
  function lookAt(point, reference) {
    if (!point || !reference || !svg.getScreenCTM()) return;
    const p = toEye(point);
    const r = toEye(reference);
    const scale = Math.hypot(r.x - REST.x, r.y - REST.y) || 1;
    let x = ((p.x - REST.x) / scale) * GAIN.x;
    let y = ((p.y - REST.y) / scale) * GAIN.y;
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

  draw();
  return { lookAt, setPupil };
}
