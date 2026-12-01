// Draggable degree bar (horizontal or vertical) with pointer, touch and keyboard
// support. Vertical bars put `max` at the top, matching north-up maps.

export function createSlider(el, { min, max, step = 1, value = 0, orientation = "horizontal", label, format, ticks = [], tickLabel, onChange }) {
  const snap = (v) => Math.round(v / step) * step;
  const vertical = orientation === "vertical";
  let current = value;
  let disabled = false;

  el.classList.add("slider", vertical ? "v" : "h");
  el.tabIndex = 0;
  el.setAttribute("role", "slider");
  el.setAttribute("aria-label", label);
  el.setAttribute("aria-orientation", orientation);
  el.setAttribute("aria-valuemin", String(min));
  el.setAttribute("aria-valuemax", String(max));

  const rail = document.createElement("div");
  rail.className = "rail";
  el.append(rail);

  for (const t of ticks) {
    const p = (t - min) / (max - min);
    const mark = document.createElement("span");
    mark.className = "tick" + (t === 0 ? " zero" : "");
    mark.style.setProperty("--p", p);
    el.append(mark);
    if (tickLabel) {
      const text = tickLabel(t);
      if (text) {
        const lbl = document.createElement("span");
        lbl.className = "tick-label";
        lbl.style.setProperty("--p", p);
        lbl.textContent = text;
        el.append(lbl);
      }
    }
  }

  const thumb = document.createElement("div");
  thumb.className = "thumb";
  el.append(thumb);

  function set(v, notify = true) {
    const next = Math.min(max, Math.max(min, snap(v))) || 0; // `|| 0` avoids -0
    if (next === current && el.hasAttribute("aria-valuenow")) return;
    current = next;
    el.style.setProperty("--pos", (next - min) / (max - min));
    el.setAttribute("aria-valuenow", String(next));
    el.setAttribute("aria-valuetext", format(next));
    if (notify) onChange?.(next);
  }

  function valueFromPointer(e) {
    const r = el.getBoundingClientRect();
    const frac = vertical ? 1 - (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width;
    return min + Math.min(1, Math.max(0, frac)) * (max - min);
  }

  el.addEventListener("pointerdown", (e) => {
    if (disabled || e.button > 0) return;
    e.preventDefault();
    el.focus({ preventScroll: true });
    el.setPointerCapture(e.pointerId);
    el.classList.add("dragging");
    set(valueFromPointer(e));
  });
  el.addEventListener("pointermove", (e) => {
    if (!disabled && el.hasPointerCapture(e.pointerId)) set(valueFromPointer(e));
  });
  const end = (e) => {
    if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
    el.classList.remove("dragging");
  };
  el.addEventListener("pointerup", end);
  el.addEventListener("pointercancel", end);

  el.addEventListener("keydown", (e) => {
    if (disabled) return;
    const s = e.shiftKey ? step * 10 : step;
    const moves = {
      ArrowUp: s, ArrowRight: s, ArrowDown: -s, ArrowLeft: -s,
      PageUp: step * 10, PageDown: -step * 10,
    };
    if (e.key in moves) set(current + moves[e.key]);
    else if (e.key === "Home") set(min);
    else if (e.key === "End") set(max);
    else return;
    e.preventDefault();
  });

  set(value, false);

  return {
    get value() { return current; },
    set,
    nudge(delta) { if (!disabled) set(current + delta); },
    setDisabled(flag) {
      disabled = flag;
      el.classList.toggle("disabled", flag);
      el.setAttribute("aria-disabled", String(flag));
      el.tabIndex = flag ? -1 : 0;
    },
  };
}
