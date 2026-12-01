// Picks the same capital for every player on a given (local) calendar day.

// Puzzle #1 is this date. Changing it renumbers every puzzle.
const LAUNCH = { year: 2026, month: 12, day: 1 };
const SEED = 20261201;
const DAY_MS = 86_400_000;

// Days since launch, counted in the player's local calendar (DST-safe), 1-based.
export function puzzleNumberFor(date = new Date()) {
  const today = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  const launch = Date.UTC(LAUNCH.year, LAUNCH.month - 1, LAUNCH.day);
  return Math.floor((today - launch) / DAY_MS) + 1;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seededShuffle(list, seed) {
  const out = list.slice();
  const rand = mulberry32(seed);
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// Each full pass through the list uses a fresh shuffle, so no capital repeats
// until every other one has appeared.
export function capitalForPuzzle(list, number) {
  const index = number - 1;
  const cycle = Math.floor(index / list.length);
  const order = seededShuffle(list, SEED + cycle);
  return order[index % list.length];
}

// `?day=N` plays puzzle N as a practice round (results are not saved).
export function getPuzzle(list, { search = location.search, now = new Date() } = {}) {
  const todayNumber = Math.max(1, puzzleNumberFor(now));
  const override = Number.parseInt(new URLSearchParams(search).get("day"), 10);
  const practice = Number.isInteger(override) && override > 0 && override !== todayNumber;
  const number = practice ? override : todayNumber;
  return { number, todayNumber, practice, capital: capitalForPuzzle(list, number) };
}

// Milliseconds until the next local midnight.
export function msUntilNextPuzzle(now = new Date()) {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return next - now;
}
