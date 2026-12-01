import { CAPITALS } from "./capitals.js";
import { getPuzzle, msUntilNextPuzzle } from "./daily.js";
import { createSlider } from "./sliders.js";
import { Globe } from "./globe.js";
import { createEye } from "./eye.js";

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
const fmtLat = (v) => fmtDeg(v, "N", "S");
const fmtLon = (v) => fmtDeg(v, "E", "W");
const range = (from, to, step) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);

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
$("#city").textContent = capital.city;
$("#city").setAttribute("aria-label", `${capital.city}, ${capital.country}`);

const globe = new Globe($("#globe"));
const eye = createEye($("#eye"));
const lookAtFocus = () => eye.lookAt(globe.focusClientPoint(), globe.centerClientPoint());
globe.onRender = lookAtFocus;
addEventListener("resize", lookAtFocus);
globe.loadLand().catch((err) => console.warn(err));

function updateGuess() {
  const lat = latSlider.value;
  const lon = lonSlider.value;
  globe.setGuess(lat, lon);
  $("#lat-value").textContent = fmtLat(lat);
  $("#lon-value").textContent = fmtLon(lon);
}

const latSlider = createSlider($("#lat-slider"), {
  min: -90, max: 90, orientation: "vertical", label: "Latitude",
  format: fmtLat, ticks: range(-60, 60, 30), onChange: updateGuess,
});
const lonSlider = createSlider($("#lon-slider"), {
  min: -180, max: 180, orientation: "horizontal", label: "Longitude",
  format: fmtLon, ticks: range(-150, 150, 30), onChange: updateGuess,
});
updateGuess();

// On the globe: the latitude circle drags north–south, the meridian drags
// east–west, and the point drags in any direction.
globe.enableDrag(({ lat, lon }) => {
  if (lat !== undefined) latSlider.set(lat);
  if (lon !== undefined) lonSlider.set(lon);
});

// Press-and-hold fine-tune buttons (1° per step).
for (const btn of document.querySelectorAll("[data-nudge]")) {
  const slider = btn.dataset.axis === "lat" ? latSlider : lonSlider;
  const delta = Number(btn.dataset.nudge);
  let timer;
  const stop = () => clearTimeout(timer);
  const repeat = (wait) => {
    slider.nudge(delta);
    timer = setTimeout(() => repeat(Math.max(30, wait * 0.8)), wait);
  };
  btn.addEventListener("pointerdown", (e) => {
    if (e.button > 0) return;
    e.preventDefault();
    stop();
    slider.nudge(delta);
    timer = setTimeout(() => repeat(120), 400);
  });
  for (const ev of ["pointerup", "pointerleave", "pointercancel"]) btn.addEventListener(ev, stop);
  btn.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      slider.nudge(delta);
    }
  });
}

// ---------- guess & result ----------

function submit() {
  const guess = { lat: latSlider.value, lon: lonSlider.value };
  const km = haversineKm(guess, capital);
  const result = { lat: guess.lat, lon: guess.lon, km: Math.round(km), score: scoreFor(km, isBullseye(guess, capital)) };
  if (!puzzle.practice) {
    store.results[puzzle.number] = result;
    saveStore(store);
  }
  showResult(result, true);
}

function showResult(result, animate) {
  latSlider.set(result.lat, false);
  lonSlider.set(result.lon, false);
  updateGuess();
  latSlider.setDisabled(true);
  lonSlider.setDisabled(true);
  globe.disableDrag();
  document.body.classList.add("done");

  globe.reveal(capital, animate);
  eye.setPupil(0.55);

  $("#submit").hidden = true;
  $("#score").hidden = false;
  $("#score").textContent = result.score.toLocaleString();
  $("#score").setAttribute("aria-label", `Score ${result.score} of ${MAX_SCORE}, ${result.km} km away`);
  $("#lat-actual").hidden = false;
  $("#lon-actual").hidden = false;
  $("#lat-actual").textContent = fmtLat(capital.lat);
  $("#lon-actual").textContent = fmtLon(capital.lon);

  const share = $("#share");
  share.hidden = false;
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

$("#submit").addEventListener("click", submit);

// A new capital at local midnight.
if (!puzzle.practice) setTimeout(() => location.reload(), msUntilNextPuzzle() + 1000);

const saved = !puzzle.practice && store.results[puzzle.number];
if (saved) showResult(saved, false);
