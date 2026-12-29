'use strict';

// Turns the raw file lists of all disks into Stremio items (movies and series).

const crypto = require('crypto');
const { MIN_VIDEO_BYTES, SECTIONS, sectionFor, shouldEnter } = require('./config');
const { walk } = require('./apache');
const { VIDEO_RE, parseTitle, parseShowFolder, parseEpisode, parseEpisodeEnd, parseDate, normTitle, tidyTitle } = require('./parse');

const sectionById = new Map(SECTIONS.map((s) => [s.id, s]));

function shortId(s) {
  return crypto.createHash('sha1').update(s).digest('base64url').slice(0, 12);
}

// The same language is spelled differently from disk to disk.
const GROUP_FIXES = {
  franch: 'French', france: 'French', russain: 'Russian', russia: 'Russian', spain: 'Spanish', italy: 'Italian',
  germany: 'German', turkey: 'Turkish', thailand: 'Thai', pakistan: 'Pakistani', japan: 'Japanese', korea: 'Korean',
  gremany: 'German', espagne: 'Spanish', mexico: 'Mexican', netherland: 'Dutch', netherlands: 'Dutch', hungray: 'Hungarian',
  hungary: 'Hungarian', poland: 'Polish', portugal: 'Portuguese', sweden: 'Swedish', romania: 'Romanian', china: 'Chinese',
  indonesia: 'Indonesian', malaysia: 'Malaysian', gujarat: 'Gujarati', telegu: 'Telugu', 'south inidan': 'South Indian',
  'other foriegn': 'Other Foreign', 'other foreign movies': 'Other Foreign', animation: 'Animated', bd: 'Bangladesh', 'others foreign': 'Other Foreign',
};
function groupName(dir) {
  const g = tidyTitle(dir);
  return GROUP_FIXES[g.toLowerCase()] || g;
}

// Where one file belongs: { section, type, title, aka, year, group, folder, season, episodes, date }.
function locate(segs) {
  const sec = sectionFor(segs);
  if (!sec) return null;
  const section = sectionById.get(sec.id);
  const dirs = segs.slice(sec.depth, -1);
  const name = segs[segs.length - 1];
  const base = { section: sec.id, guess: !!sec.guess, folder: null, group: null, season: null, date: null };

  // The show's (or movie's) own folder is the first one with a year or season.
  let show = null;
  let at = dirs.length;
  for (let i = 0; i < dirs.length && !show; i++) {
    show = parseShowFolder(dirs[i]);
    if (show) at = i;
  }
  // Below WWE and Awards the folders are shows, not languages.
  if (at > 0 && !['wwe', 'awards', 'sports'].includes(sec.id)) base.group = groupName(dirs[0]);

  if (show) {
    base.folder = dirs[at];
    if (show.season == null && !section.types.includes('series')) {
      return { ...base, type: 'movie', title: show.title, aka: show.aka, year: show.year };
    }
    const ep = parseEpisode(name, { season: show.season, seriesHint: true });
    return {
      ...base,
      type: 'series',
      title: show.title,
      aka: show.aka,
      year: show.year,
      season: ep ? ep.season : show.season,
      episodes: ep ? range(ep.episode, parseEpisodeEnd(name) || ep.episode) : null,
    };
  }

  // Weekly shows: "WWE Monday Night Raw (2024.01.22) 720p.mp4" -> one series, a season per year.
  const date = sec.id === 'wwe' || sec.id === 'sports' ? parseDate(name) : null;
  if (date) {
    const title = tidyTitle(name.slice(0, name.search(/[\s(._-]*(?:(?:19|20)\d{2}[.\-_ ]\d{2}|\d{2}[.-]\d{2}[.-](?:19|20)\d{2})/)));
    if (title) return { ...base, type: 'series', title, aka: [], year: Number(date.slice(0, 4)), date };
  }

  // A lone episode: "Brooklyn Nine Nine S01E01.mkv".
  const ep = parseEpisode(name);
  if (ep) {
    const title = tidyTitle(name.slice(0, name.search(/S\d{1,2}\s*[._-]?\s*E|Season|\d{1,2}x\d{2}/i)));
    if (title) {
      const strays = /^movies?$/i.test(segs[0].trim()); // an episode dropped among the movies
      return {
        ...base,
        section: strays ? 'tvforeign' : sec.id,
        guess: base.guess || strays,
        group: strays ? null : base.group,
        type: 'series',
        title,
        aka: [],
        year: null,
        season: ep.season,
        episodes: range(ep.episode, parseEpisodeEnd(name) || ep.episode),
      };
    }
  }

  // A whole season in one file: "Charitraheen Season 03 (2020) Completed.mkv".
  if (section.types.includes('series')) {
    const s = parseShowFolder(name.replace(VIDEO_RE, ''));
    if (s && (s.season != null || !section.types.includes('movie'))) {
      return { ...base, type: 'series', title: s.title, aka: s.aka, year: s.year, season: s.season, episodes: null };
    }
  }

  const t = parseTitle(name);
  return { ...base, type: section.types.includes('movie') ? 'movie' : 'series', ...t };
}

function range(a, b) {
  return Array.from({ length: b - a + 1 }, (_, i) => a + i);
}

// Same title, different shows (Doctor Who 1963 and 2005): when one season
// number has years far apart, split by the start year each folder implies.
function splitRemakes(files) {
  const yearOf = new Map();
  let conflict = false;
  for (const f of files) {
    if (!f.y || f.d) continue;
    if (!yearOf.has(f.se)) yearOf.set(f.se, f.y);
    else if (Math.abs(yearOf.get(f.se) - f.y) > 3) conflict = true;
  }
  if (!conflict) return [files];
  const start = (f) => f.y - (f.se || 1);
  const dated = files.filter((f) => f.y).sort((a, b) => start(a) - start(b));
  const parts = [[dated[0]]];
  for (const f of dated.slice(1)) {
    const part = parts[parts.length - 1];
    if (start(f) - start(part[part.length - 1]) > 3) parts.push([f]);
    else part.push(f);
  }
  parts[0].push(...files.filter((f) => !f.y));
  return parts;
}

// disks: [{ host, root, files: [{ u, s, t }] }] -> items.
function buildItems(disks) {
  const located = [];
  for (const disk of disks) {
    for (const f of disk.files) {
      if (f.s && f.s < MIN_VIDEO_BYTES) continue;
      const segs = decodeURIComponent(f.u).slice(disk.root.length).split('/').filter(Boolean);
      const name = segs[segs.length - 1];
      if (!name || !VIDEO_RE.test(name) || /(^|[\s._\-[(])sample([\s._\-\])]|$)/i.test(name.replace(VIDEO_RE, ''))) continue;
      const loc = locate(segs);
      if (loc && loc.title) located.push({ loc, file: { h: disk.host, u: f.u, s: f.s, t: f.t }, name });
    }
  }

  // Files outside a known category join the same title in a proper one.
  const home = new Map();
  const homeKey = (l) => `${l.type}/${normTitle(l.title)}`;
  for (const { loc } of located) if (!loc.guess && !home.has(homeKey(loc))) home.set(homeKey(loc), loc.section);

  const groups = new Map();
  for (const { loc, file, name } of located) {
    if (loc.guess) loc.section = home.get(homeKey(loc)) || loc.section;
    const norm = normTitle(loc.title) || loc.title;
    const key = `${loc.section}/${loc.type}/${norm}${loc.type === 'movie' ? `/${loc.year || ''}` : ''}`;
    if (!groups.has(key)) groups.set(key, { key, loc, aka: new Set(), files: [] });
    const g = groups.get(key);
    loc.aka.forEach((a) => g.aka.add(a));
    if (!g.loc.group && loc.group) g.loc.group = loc.group;
    if (loc.folder) file.f = loc.folder;
    if (loc.type === 'series') {
      file.n = name;
      if (loc.year) file.y = loc.year;
      if (loc.date) file.d = loc.date;
      if (loc.season != null) file.se = loc.season;
    }
    if (loc.episodes) for (const ep of loc.episodes) g.files.push({ ...file, ep });
    else g.files.push(file);
  }

  const items = [];
  for (const g of groups.values()) {
    if (g.loc.type === 'movie') {
      items.push(makeItem(g, g.files, g.loc.year));
      continue;
    }
    numberEpisodes(g.files);
    for (const files of splitRemakes(g.files)) {
      const years = files.map((f) => f.y).filter(Boolean);
      items.push(makeItem(g, files, years.length ? Math.min(...years) : null, years.length ? Math.max(...years) : null));
    }
  }
  // Ids depend only on titles, so they survive re-indexing.
  const used = new Set();
  for (const it of items) {
    if (used.has(it.id)) it.id = shortId(`${it.id}/${it.year}`);
    used.add(it.id);
  }
  return items;
}

function makeItem(g, files, year, endYear = null) {
  for (const f of files) delete f.n;
  return {
    id: shortId(g.key),
    section: g.loc.section,
    type: g.loc.type,
    title: g.loc.title,
    aka: [...g.aka],
    year,
    endYear,
    // Decades, not years: Stremio rejects manifests over 8 KB.
    group: g.loc.group || (year ? `${Math.floor(year / 10)}0s` : null),
    time: files.reduce((a, f) => Math.max(a, f.t || 0), 0),
    files,
  };
}

// Give every series file a season and episode number. Files we could not
// number get the next free numbers in their season, in file-name order.
function numberEpisodes(files) {
  const dates = new Map(); // year -> sorted dates, so two copies of one show share a number
  for (const f of files) if (f.d) dates.set(f.d.slice(0, 4), (dates.get(f.d.slice(0, 4)) || new Set()).add(f.d));
  for (const [y, set] of dates) dates.set(y, [...set].sort());

  const bySeason = new Map();
  for (const f of files) {
    if (f.d) {
      f.se = Number(f.d.slice(0, 4));
      f.ep = dates.get(f.d.slice(0, 4)).indexOf(f.d) + 1;
    }
    if (f.se == null) f.se = 1;
    if (!bySeason.has(f.se)) bySeason.set(f.se, []);
    bySeason.get(f.se).push(f);
  }
  for (const list of bySeason.values()) {
    let next = list.reduce((a, f) => Math.max(a, f.ep || 0), 0) + 1;
    list
      .filter((f) => f.ep == null)
      .sort((a, b) => a.n.localeCompare(b.n, undefined, { numeric: true }))
      .forEach((f) => {
        f.ep = next++;
      });
  }
  files.sort((a, b) => a.se - b.se || a.ep - b.ep || b.s - a.s);
}

// Crawl one disk. Folders that could not be read keep their entries from `previous`.
async function crawlDisk(disk, previous = [], options = {}) {
  const { files, failed } = await walk(disk.host, disk.root, {
    enter: shouldEnter,
    keep: (e) => VIDEO_RE.test(e.name) && !(e.size && e.size < MIN_VIDEO_BYTES),
    ...options,
  });
  const kept = failed.length ? previous.filter((f) => failed.some((x) => f.u.startsWith(x.path))) : [];
  return { files: files.concat(kept), failed };
}

module.exports = { buildItems, crawlDisk, locate };
