import { CAPITALS } from "./capitals.js?v=7";
import { getPuzzle, msUntilNextPuzzle } from "./daily.js?v=7";
import { Globe } from "./globe.js?v=7";
import { createEye } from "./eye.js?v=7";

const GAME_NAME = "Capital Coords";
const STORAGE_KEY = "capital-coords:v1";
const MAX_SCORE = 5000;
const SCORE_FALLOFF_KM = 1500;

// ---------- helpers ----------

const $ = (sel) => document.querySelector(sel);

// Whole degrees everywhere: the guess snaps to integers and answers are rounded for display.
const fmtDeg = (v, pos, neg) => {
  const r = Math.round(v);
  return r === 0 ? "0°" : `${Math.abs(r)}° ${r > 0 ? pos : neg}`;
};

// A degree value for the segment font, with the degree sign drawn as a ring.
function degNodes(v, pos, neg) {
  const r = Math.round(v);
  const ring = document.createElement("span");
  ring.className = "ring";
  const hemi = document.createElement("span");
  hemi.className = "hemi";
  hemi.textContent = r === 0 ? "" : r > 0 ? pos : neg;
  return [String(Math.abs(r)), ring, hemi];
}

function showDeg(el, v, pos, neg) {
  el.replaceChildren(...degNodes(v, pos, neg));
  el.setAttribute("aria-label", fmtDeg(v, pos, neg));
}

// The segment font only has plain letters: drop accents and apostrophes, and
// use "!" (the font's full-width blank) plus a zero-width space for spaces, so
// long names can still wrap.
const segmentText = (s) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9 .,-]/g, "")
    .replace(/ /g, "!​");

function haversineKm(a, b) {
  const R = 6371;
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Shortest signed longitude difference, accounting for the ±180° wrap.
const lonDiff = (a, b) => ((((a - b) % 360) + 540) % 360) - 180;

// Guesses are whole degrees, so hitting the city's nearest whole-degree
// coordinates is a perfect answer.
const isBullseye = (guess, target) =>
  guess.lat === Math.round(target.lat) && Math.round(lonDiff(guess.lon, Math.round(target.lon))) === 0;

const scoreFor = (km, bullseye) => (bullseye ? MAX_SCORE : Math.round(MAX_SCORE * Math.exp(-km / SCORE_FALLOFF_KM)));

// ---------- storage ----------

function loadStore() {
  try {
    const s = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (s && typeof s.results === "object") return s;
  } catch {}
  return { results: {} };
}

function saveStore(store) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {}
}

// ---------- setup ----------

const puzzle = getPuzzle(CAPITALS);
const { capital } = puzzle;
const store = loadStore();

document.title = `${GAME_NAME} #${puzzle.number}`;
$("#city").textContent = segmentText(capital.city);
$("#country").textContent = capital.country === capital.city ? "" : segmentText(capital.country);
$(".place").setAttribute("aria-label", `${capital.city}, ${capital.country}`);

const globe = new Globe($("#globe"));
globe.attachLabels({ lat: $("#lat-value"), lon: $("#lon-value"), actual: $("#actual-value") });
const eyeEl = $("#eye");
const eye = createEye(eyeEl);
eye.scheduleIdleBlinks();
globe.loadLand().catch((err) => console.warn(err));

// ---------- the guess ----------

const guess = { lat: 0, lon: 0 };
let locked = false;

// Whole degrees; latitude stops at the poles, longitude wraps around.
function setGuess({ lat, lon }) {
  if (locked) return;
  if (lat !== undefined) guess.lat = Math.max(-90, Math.min(90, Math.round(lat)));
  if (lon !== undefined) guess.lon = ((((Math.round(lon) + 180) % 360) + 360) % 360) - 180;
  globe.setGuess(guess.lat, guess.lon);
  showDeg($("#lat-value"), guess.lat, "N", "S");
  showDeg($("#lon-value"), guess.lon, "E", "W");
}

// On the globe: drag the point anywhere, tap a spot to send the point gliding
// there, or drag anywhere else to spin the globe.
globe.enableDrag(setGuess);
globe.enableKeys(setGuess);
globe.onTap = (spot) => globe.travelTo(spot, setGuess);
setGuess(guess);

// ---------- the eye's gaze ----------

// It follows the pointer around the page; with no pointer (touch devices,
// or the mouse outside the window) it looks at the point on the globe.
let pointer = null;
const look = () => eye.lookAt(pointer ?? globe.focusClientPoint());
globe.onRender = () => { if (!pointer) look(); };
addEventListener("pointermove", (e) => { pointer = { x: e.clientX, y: e.clientY }; look(); }, { passive: true });
addEventListener("pointerup", (e) => { if (e.pointerType !== "mouse") { pointer = null; look(); } });
document.addEventListener("mouseout", (e) => { if (!e.relatedTarget) { pointer = null; look(); } });
addEventListener("resize", look);
addEventListener("scroll", look, { passive: true });

// Clicking the eye blinks and locks in the guess while the lid is shut.
function lockIn() {
  eye.blink(() => { if (!locked) submit(); });
}
eyeEl.addEventListener("click", lockIn);
eyeEl.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    lockIn();
  }
});

// ---------- result ----------

function submit() {
  const km = haversineKm(guess, capital);
  const result = { lat: guess.lat, lon: guess.lon, km: Math.round(km), score: scoreFor(km, isBullseye(guess, capital)) };
  if (!puzzle.practice) {
    store.results[puzzle.number] = result;
    saveStore(store);
  }
  showResult(result, true);
}

function showResult(result, animate) {
  setGuess(result);
  locked = true;
  globe.disableDrag();
  document.body.classList.add("done");
  eyeEl.setAttribute("aria-label", "Blink");

  globe.reveal(capital, animate);
  eye.setPupil(0.55);

  $("#result").hidden = false;
  $("#score").textContent = String(result.score);
  $("#score").setAttribute("aria-label", `Score ${result.score} of ${MAX_SCORE}, ${result.km} km away`);

  // The real city's coordinates sit beside its dot on the globe.
  const actual = $("#actual-value");
  const gap = document.createElement("span");
  gap.className = "gap";
  actual.replaceChildren(...degNodes(capital.lat, "N", "S"), gap, ...degNodes(capital.lon, "E", "W"));
  actual.setAttribute("aria-label", `${capital.city}: ${fmtDeg(capital.lat, "N", "S")}, ${fmtDeg(capital.lon, "E", "W")}`);

  const share = $("#share");
  share.onclick = () => copyResult(result, share);
}

function shareText(result) {
  const filled = Math.round(result.score / 1000);
  const bar = "🟩".repeat(filled) + "⬜".repeat(5 - filled);
  const url = location.origin + location.pathname;
  return `${GAME_NAME} #${puzzle.number} 🌍\n${bar} ${result.score}/${MAX_SCORE}\n📍 ${result.km.toLocaleString()} km off\n${url}`;
}

async function copyResult(result, button) {
  const text = shareText(result);
  try {
    await navigator.clipboard.writeText(text);
    button.classList.add("copied");
    setTimeout(() => button.classList.remove("copied"), 1600);
  } catch {
    if (navigator.share) navigator.share({ text }).catch(() => {});
    else window.prompt("Copy your result:", text);
  }
}

// A new capital at local midnight.
if (!puzzle.practice) setTimeout(() => location.reload(), msUntilNextPuzzle() + 1000);

const saved = !puzzle.practice && store.results[puzzle.number];
if (saved) showResult(saved, false);
