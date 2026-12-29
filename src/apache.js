'use strict';

// Client for the plain Apache folder listings on the ICC servers.
// There is no search API, so a disk is indexed by walking its folders.

const { REQUEST_TIMEOUT_MS, CRAWL_CONCURRENCY, CRAWL_RETRIES } = require('./config');

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'" };
const unescapeHtml = (s) => s.replace(/&(amp|lt|gt|quot|apos|#39);/g, (_, e) => ENTITIES[e]);

const UNITS = { K: 1024, M: 1024 ** 2, G: 1024 ** 3, T: 1024 ** 4 };

// "840M", "1.5G", "512", "-" -> bytes. Apache rounds, so this is approximate.
function parseSize(text) {
  const m = text.trim().match(/^(\d+(?:\.\d+)?)\s*([KMGT])?$/i);
  if (!m) return 0;
  return Math.round(Number(m[1]) * (m[2] ? UNITS[m[2].toUpperCase()] : 1));
}

// One listing page -> [{ name, href, dir, size, time }]. `href` is relative and URL-encoded.
function parseListing(html) {
  const out = [];
  const row = /<tr><td[^>]*>.*?<\/td><td[^>]*><a href="([^"]+)">.*?<\/a>\s*<\/td><td[^>]*>(.*?)<\/td><td[^>]*>(.*?)<\/td>/g;
  for (const m of html.matchAll(row)) {
    const href = unescapeHtml(m[1]);
    if (/^[/?]/.test(href) || href.startsWith('..')) continue; // parent folder, sort links
    let name;
    try {
      name = decodeURIComponent(href.replace(/\/$/, ''));
    } catch {
      continue; // broken file name that no player could open either
    }
    // Server time is Bangladesh time (UTC+6).
    const t = Date.parse(m[2].trim().replace(' ', 'T') + ':00+06:00');
    out.push({ name, href, dir: href.endsWith('/'), size: parseSize(m[3]), time: Number.isNaN(t) ? 0 : t });
  }
  return out;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Disks spin down when idle, so the first request to one often times out: retry.
async function list(host, path) {
  let lastErr;
  for (let attempt = 0; attempt <= CRAWL_RETRIES; attempt++) {
    if (attempt) await sleep(1000 * attempt);
    try {
      const res = await fetch(`http://${host}${path}`, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const html = await res.text();
      if (!/<title>Index of/i.test(html)) throw new Error('not a folder listing');
      return parseListing(html);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}

// Walk everything under `root`. `enter(segs)` decides which folders to open,
// `keep(entry)` which files to return. Folders that stay unreadable are
// reported in `failed` instead of aborting the walk.
async function walk(host, root, { enter = () => true, keep = () => true, concurrency = CRAWL_CONCURRENCY, lister = list } = {}) {
  const files = [];
  const failed = [];
  const queue = [{ path: root, segs: [] }];
  let active = 0;
  await new Promise((resolve) => {
    const next = () => {
      if (!queue.length && !active) return resolve();
      while (active < concurrency && queue.length) {
        const dir = queue.shift();
        active++;
        lister(host, dir.path)
          .then((entries) => {
            for (const e of entries) {
              const segs = [...dir.segs, e.name];
              if (e.dir) {
                if (segs.length <= 10 && enter(segs)) queue.push({ path: dir.path + e.href, segs });
              } else if (keep(e)) {
                files.push({ u: dir.path + e.href, s: e.size, t: e.time });
              }
            }
          })
          .catch((err) => failed.push({ path: dir.path, error: err.message }))
          .finally(() => {
            active--;
            next();
          });
      }
    };
    next();
  });
  return { files, failed };
}

module.exports = { list, walk, parseListing, parseSize };
