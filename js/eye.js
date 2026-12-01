// The drawn eye: its iris looks toward a point on the page, and it can blink.

const IRIS_BASE = { x: 669.775, y: 215.311 }; // where the iris is drawn in the art
const REST = { x: 338, y: 262 }; // iris centre when looking straight ahead
const REACH = { x: 64, y: 40 }; // how far the iris can travel from REST
const NEAR = 260; // distance (in art units) at which the gaze is about two-thirds of the way out
const IRIS_SCALE = 0.86;
const PUPIL_SCALE = 1.25; // the black pupil, relative to the original art
// The pupil widens as the mouse comes near and narrows as it moves away.
const SIZE_NEAR = 1.35;
const SIZE_FAR = 0.8;
const SIZE_FALLOFF = 420; // art units: about halfway between the two sizes
const LASH_LENGTH = 0.72; // lashes are drawn at this fraction of the original art

// Blink: the lid closes across the eye's long axis, which tilts up to the right.
const LID_ORIGIN = { x: 392, y: 304 }; // on the lower lid line
const EYE_TILT = -26.5; // degrees
const BLINK_MS = 300;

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
  const lidParts = [svg.querySelector("#eye-art"), svg.querySelector("#lashes-top")];
  const cur = { x: 0, y: 0, pupil: 1, size: 1 };
  const target = { x: 0, y: 0, pupil: 1, size: 1 };
  let raf = 0;
  let blinking = false;

  function draw() {
    const nx = cur.x / REACH.x;
    const ny = cur.y / REACH.y;
    // Foreshorten the iris as it turns away from straight ahead.
    const sx = IRIS_SCALE * (1 - 0.22 * Math.abs(nx));
    const sy = IRIS_SCALE * (1 - 0.15 * Math.abs(ny));
    setTransform(iris, REST.x + cur.x - IRIS_BASE.x, REST.y + cur.y - IRIS_BASE.y, 4, sx, sy, IRIS_BASE.x, IRIS_BASE.y);
    const p = PUPIL_SCALE * cur.pupil * cur.size;
    setTransform(pupil, 0, 0, 0, p, p, IRIS_BASE.x, IRIS_BASE.y);
  }

  function tick() {
    cur.x += (target.x - cur.x) * 0.25;
    cur.y += (target.y - cur.y) * 0.25;
    cur.pupil += (target.pupil - cur.pupil) * 0.08;
    cur.size += (target.size - cur.size) * 0.12;
    const done =
      Math.abs(target.x - cur.x) < 0.05 &&
      Math.abs(target.y - cur.y) < 0.05 &&
      Math.abs(target.pupil - cur.pupil) < 0.002 &&
      Math.abs(target.size - cur.size) < 0.002;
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

  // Look toward a point given in client (page viewport) pixels.
  function lookAt(point) {
    const ctm = svg.getScreenCTM();
    if (!point || !ctm) return;
    const p = new DOMPoint(point.x, point.y).matrixTransform(ctm.inverse());
    const dx = p.x - REST.x;
    const dy = p.y - REST.y;
    const dist = Math.hypot(dx, dy);
    // Close targets move the iris a little, distant ones push it toward the rim.
    const amount = dist / (dist + NEAR / 2);
    const ux = dist ? dx / dist : 0;
    const uy = dist ? dy / dist : 0;
    target.x = ux * amount * REACH.x;
    target.y = uy * amount * REACH.y;
    target.size = SIZE_FAR + (SIZE_NEAR - SIZE_FAR) * (SIZE_FALLOFF / (dist + SIZE_FALLOFF));
    animate();
  }

  function setPupil(scale) {
    target.pupil = scale;
    animate();
  }

  function setLid(open) {
    const s = Math.max(0.04, open);
    for (const part of lidParts) {
      part.setAttribute(
        "transform",
        `translate(${LID_ORIGIN.x} ${LID_ORIGIN.y}) rotate(${EYE_TILT}) scale(1 ${s.toFixed(3)}) rotate(${-EYE_TILT}) translate(${-LID_ORIGIN.x} ${-LID_ORIGIN.y})`,
      );
    }
  }

  // Close and reopen the eye; `onClosed` runs while it is shut. A request
  // during a blink joins it if the lid hasn't shut yet, or blinks again after.
  let closedCallbacks = [];
  let shut = false;
  let queued = null;
  function blink(onClosed) {
    if (blinking) {
      if (!shut) {
        if (onClosed) closedCallbacks.push(onClosed);
      } else if (onClosed) {
        queued = onClosed;
      }
      return;
    }
    if (reduceMotion) {
      onClosed?.();
      return;
    }
    blinking = true;
    shut = false;
    closedCallbacks = onClosed ? [onClosed] : [];
    const start = performance.now();
    const step = (now) => {
      // rAF timestamps can predate `start` slightly; clamp so the lid never opens wider.
      const t = Math.min(1, Math.max(0, (now - start) / BLINK_MS));
      setLid(1 - Math.sin(Math.PI * t));
      if (!shut && t >= 0.5) {
        shut = true;
        closedCallbacks.forEach((cb) => cb());
        closedCallbacks = [];
      }
      if (t < 1) {
        requestAnimationFrame(step);
        return;
      }
      lidParts.forEach((p) => p.removeAttribute("transform"));
      blinking = false;
      if (queued) {
        const next = queued;
        queued = null;
        blink(next);
      }
    };
    requestAnimationFrame(step);
  }

  // Blink on its own every few seconds.
  function scheduleIdleBlinks(minMs = 2500, maxMs = 6500) {
    const next = () => {
      setTimeout(() => {
        if (!document.hidden) blink();
        next();
      }, minMs + Math.random() * (maxMs - minMs));
    };
    next();
  }

  // Fine radial fibres across the iris: pale and dark streaks, drawn once
  // between the coloured disc and the pupil. A fixed seed keeps them the same
  // on every visit.
  {
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const NS = "http://www.w3.org/2000/svg";
    const fibres = document.createElementNS(NS, "g");
    fibres.setAttribute("stroke-linecap", "round");
    fibres.setAttribute("pointer-events", "none");
    const COUNT = 110;
    for (let i = 0; i < COUNT; i++) {
      const a = ((i + rand() * 0.8) / COUNT) * Math.PI * 2;
      const r0 = 24 + rand() * 10;
      const r1 = 52 + rand() * 15;
      const bend = (rand() - 0.5) * 0.12;
      const pale = i % 3 !== 0;
      const line = document.createElementNS(NS, "path");
      const pt = (r, da = 0) =>
        `${(IRIS_BASE.x + Math.cos(a + da) * r).toFixed(2)} ${(IRIS_BASE.y + Math.sin(a + da) * r).toFixed(2)}`;
      line.setAttribute("d", `M${pt(r0)}Q${pt((r0 + r1) / 2, bend)} ${pt(r1)}`);
      line.setAttribute("fill", "none");
      line.setAttribute("stroke", pale ? "#d8e6a8" : "#0b2214");
      line.setAttribute("stroke-opacity", (pale ? 0.1 + rand() * 0.16 : 0.18 + rand() * 0.2).toFixed(2));
      line.setAttribute("stroke-width", (0.7 + rand() * 1.1).toFixed(2));
      fibres.append(line);
    }
    // A soft amber ring around the pupil, as in most green eyes.
    const collar = document.createElementNS(NS, "circle");
    collar.setAttribute("cx", IRIS_BASE.x);
    collar.setAttribute("cy", IRIS_BASE.y);
    collar.setAttribute("r", 40);
    collar.setAttribute("fill", "none");
    collar.setAttribute("stroke", "#a8862f");
    collar.setAttribute("stroke-width", 9);
    collar.setAttribute("stroke-opacity", 0.28);
    fibres.prepend(collar);
    iris.insertBefore(fibres, pupil);
  }

  // Shorten each lash by scaling it toward its root, where it meets the lid
  // (the first point of its path).
  for (const lash of svg.querySelectorAll(".lashes path")) {
    const m = /^M\s*(-?[\d.]+)[\s,]+(-?[\d.]+)/.exec(lash.getAttribute("d"));
    if (m) lash.setAttribute("transform", `translate(${m[1]} ${m[2]}) scale(${LASH_LENGTH}) translate(${-m[1]} ${-m[2]})`);
  }

  draw();
  return { lookAt, setPupil, blink, scheduleIdleBlinks };
}
