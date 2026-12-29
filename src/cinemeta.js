'use strict';

// Titles, years and artwork from Stremio's Cinemeta addon.

const { CINEMETA_URL } = require('./config');
const { normTitle } = require('./parse');

const TTL = 24 * 3600 * 1000;
const MAX_ENTRIES = 5000;
const MAX_REQUESTS = 12; // a catalog page asks for up to 100 posters at once

let running = 0;
const waiting = [];
async function getJson(url) {
  if (running >= MAX_REQUESTS) await new Promise((r) => waiting.push(r));
  else running++;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    // Hand the slot to the next in line, or free it.
    if (waiting.length) waiting.shift()();
    else running--;
  }
}

// Remember answers for a day (failures are not remembered) and share requests in flight.
function cached(fn) {
  const cache = new Map();
  return (key, ...args) => {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < TTL) return hit.value;
    const value = fn(...args).catch(() => {
      cache.delete(key);
      return null;
    });
    if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value);
    cache.set(key, { at: Date.now(), value });
    return value;
  };
}

const firstYear = (s) => Number(String(s || '').match(/\d{4}/)?.[0]) || null;

const metaCache = cached(async (type, imdbId) => {
  const { meta } = await getJson(`${CINEMETA_URL}/meta/${type}/${imdbId}.json`);
  if (!meta || !meta.name) return null;
  const seasonYears = {}; // season -> [first, last] year it aired
  const episodes = {}; // "season:episode" -> title
  for (const v of meta.videos || []) {
    const ep = v.episode ?? v.number;
    if (v.name || v.title) episodes[`${v.season}:${ep}`] = v.name || v.title;
    const y = firstYear(v.released || v.firstAired);
    if (!y) continue;
    const span = (seasonYears[v.season] ??= [y, y]);
    span[0] = Math.min(span[0], y);
    span[1] = Math.max(span[1], y);
  }
  return {
    name: meta.name,
    year: firstYear(meta.year || meta.releaseInfo),
    poster: meta.poster,
    background: meta.background,
    description: meta.description,
    genres: meta.genres,
    imdbRating: meta.imdbRating,
    seasonYears,
    episodes,
  };
});
const getMeta = (type, imdbId) => metaCache(`${type}:${imdbId}`, type, imdbId);

// The search result that is this item: same title (or alternative title), fitting year.
function pickResult(item, metas) {
  const names = new Set([item.title, ...item.aka].map(normTitle).filter(Boolean));
  const fits = metas
    .map((m) => ({ m, year: firstYear(m.releaseInfo || m.year) }))
    .filter(({ m, year }) => {
      if (!names.has(normTitle(m.name))) return false;
      if (!item.year || !year) return true;
      // Series folders are dated by season, so the show may have started earlier.
      return item.type === 'series' ? year <= item.year + 1 : Math.abs(year - item.year) <= 1;
    });
  const off = (y) => (item.year && y ? Math.abs(y - item.year) : 99);
  fits.sort((a, b) => off(a.year) - off(b.year));
  return fits[0]?.m || null;
}

const searchCache = cached(async (item) => {
  const url = `${CINEMETA_URL}/catalog/${item.type}/top/search=${encodeURIComponent(item.title)}.json`;
  const { metas } = await getJson(url);
  return pickResult(item, metas || []);
});

// Cinemeta's entry for an ICC item: { poster, background, description, ... } or null.
async function lookup(item, { full = true } = {}) {
  const hit = await searchCache(item.id, item);
  if (!hit) return null;
  if (!full) return { poster: hit.poster };
  return (await getMeta(item.type, hit.imdb_id || hit.id)) || { poster: hit.poster, episodes: {}, seasonYears: {} };
}

module.exports = { getMeta, lookup, pickResult };
