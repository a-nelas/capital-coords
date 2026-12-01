import { CAPITALS } from "./capitals.js";
import { getPuzzle, msUntilNextPuzzle } from "./daily.js";
import { createSlider } from "./sliders.js";
import { WorldMap } from "./map.js";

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
const tickLat = (v) => (v === 0 ? "0°" : `${Math.abs(v)}°${v > 0 ? "N" : "S"}`);
const tickLon = (v) => (v % 60 !== 0 ? "" : v === 0 ? "0°" : `${Math.abs(v)}°${v > 0 ? "E" : "W"}`);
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

function rating(score) {
  if (score >= MAX_SCORE) return "Bullseye!";
  if (score >= 4500) return "Superb";
  if (score >= 3500) return "Great";
  if (score >= 2000) return "Good";
  if (score >= 800) return "Not bad";
  return "Way off";
}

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

function computeStats(results, todayNumber) {
  const scores = Object.values(results).map((r) => r.score);
  let streak = 0;
  for (let n = results[todayNumber] ? todayNumber : todayNumber - 1; results[n]; n--) streak++;
  return {
    played: scores.length,
    average: scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : 0,
    best: scores.length ? Math.max(...scores) : 0,
    streak,
  };
}

// ---------- game ----------

const puzzle = getPuzzle(CAPITALS);
const { capital } = puzzle;
const store = loadStore();

document.title = `${GAME_NAME} #${puzzle.number}`;
$("#game-name").textContent = GAME_NAME;
$("#puzzle-number").textContent = `#${puzzle.number}`;
$("#city").textContent = capital.city;
$("#country").textContent = capital.city === capital.country ? "City-state" : capital.country;
if (puzzle.practice) {
  $("#practice").hidden = false;
  $("#practice-number").textContent = puzzle.number;
  $("#eyebrow").textContent = "Practice capital";
}

const map = new WorldMap($("#map"));
map.loadLand().catch((err) => {
  console.warn(err);
  $("#map").classList.add("no-land");
  $("#map-error").hidden = false;
});

function updateGuess() {
  const lat = latSlider.value;
  const lon = lonSlider.value;
  map.setCrosshair(lat, lon);
  $("#lat-value").textContent = fmtLat(lat);
  $("#lon-value").textContent = fmtLon(lon);
}

const latSlider = createSlider($("#lat-slider"), {
  min: -90, max: 90, orientation: "vertical", label: "Latitude",
  format: fmtLat, ticks: range(-60, 60, 30), tickLabel: tickLat, onChange: updateGuess,
});
const lonSlider = createSlider($("#lon-slider"), {
  min: -180, max: 180, orientation: "horizontal", label: "Longitude",
  format: fmtLon, ticks: range(-150, 150, 30), tickLabel: tickLon, onChange: updateGuess,
});
updateGuess();

// Dragging on the map: the horizontal line moves latitude, the vertical line
// moves longitude, and the point moves both.
map.enableDrag(({ lat, lon }) => {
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
  map.disableDrag();
  document.body.classList.add("done");
  $("#controls").hidden = true;

  map.reveal(result, capital, capital.city);

  const panel = $("#result");
  panel.hidden = false;
  panel.classList.toggle("animate", animate);
  $("#score").textContent = result.score.toLocaleString();
  $("#rating").textContent = rating(result.score);
  $("#score-bar").style.setProperty("--fill", result.score / MAX_SCORE);
  $("#distance").textContent = `${result.km.toLocaleString()} km`;
  $("#answer-city").textContent = `${capital.city}, ${capital.country}`;
  $("#guess-coords").textContent = `${fmtLat(result.lat)}, ${fmtLon(result.lon)}`;
  $("#actual-coords").textContent = `${fmtLat(capital.lat)}, ${fmtLon(capital.lon)}`;
  const dLat = Math.round(result.lat) - Math.round(capital.lat);
  const dLon = lonDiff(Math.round(result.lon), Math.round(capital.lon));
  $("#error-coords").textContent = `${Math.abs(dLat)}° lat · ${Math.abs(Math.round(dLon))}° lon`;

  if (puzzle.practice) {
    $("#stats").hidden = true;
  } else {
    const s = computeStats(store.results, puzzle.todayNumber);
    $("#stat-played").textContent = s.played;
    $("#stat-average").textContent = s.average.toLocaleString();
    $("#stat-best").textContent = s.best.toLocaleString();
    $("#stat-streak").textContent = s.streak;
  }

  $("#share").onclick = () => share(result);
  if (animate) panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function shareText(result) {
  const filled = Math.round(result.score / 1000);
  const bar = "🟩".repeat(filled) + "⬜".repeat(5 - filled);
  const url = location.origin + location.pathname;
  return `${GAME_NAME} #${puzzle.number} 🌍\n${bar} ${result.score}/${MAX_SCORE}\n📍 ${result.km.toLocaleString()} km off\n${url}`;
}

async function share(result) {
  const text = shareText(result);
  try {
    await navigator.clipboard.writeText(text);
    toast("Result copied to clipboard");
  } catch {
    if (navigator.share) {
      navigator.share({ text }).catch(() => {});
    } else {
      window.prompt("Copy your result:", text);
    }
  }
}

let toastTimer;
function toast(message) {
  const el = $("#toast");
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2000);
}

function tickCountdown() {
  const ms = msUntilNextPuzzle();
  if (ms <= 1000 && !puzzle.practice) {
    setTimeout(() => location.reload(), ms + 500);
  }
  const s = Math.floor(ms / 1000);
  const pad = (n) => String(n).padStart(2, "0");
  $("#countdown").textContent = `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}
tickCountdown();
setInterval(tickCountdown, 1000);

$("#submit").addEventListener("click", submit);

const saved = !puzzle.practice && store.results[puzzle.number];
if (saved) showResult(saved, false);
