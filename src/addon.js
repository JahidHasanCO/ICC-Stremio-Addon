'use strict';

const { addonBuilder } = require('stremio-addon-sdk');
const { SECTIONS, PAGE_SIZE } = require('./config');
const { sectionById } = require('./store');
const { parseQuality, normTitle, RES_RANK } = require('./parse');
const cinemeta = require('./cinemeta');
const { origin } = require('./origin');
const pkg = require('../package.json');

const PREFIX = 'icc:';

function catalogId(section, type) {
  return `icc-${section.id}-${type}`;
}

// The SDK rejects manifests over 8 KB, so shorten the filter lists until it fits.
const MAX_MANIFEST_BYTES = 8000;
function buildManifest(store) {
  for (let max = 30; ; max -= 2) {
    const manifest = manifestWith(store, max);
    if (max <= 2 || Buffer.byteLength(JSON.stringify(manifest)) <= MAX_MANIFEST_BYTES) return manifest;
  }
}

function manifestWith(store, maxGenres) {
  const catalogs = [];
  for (const s of SECTIONS) {
    for (const type of s.types) {
      const extra = [{ name: 'search' }, { name: 'skip' }];
      if (!store.list(s.id, type).length) continue;
      const genres = store.groups(s.id, type, maxGenres);
      if (genres.length > 1) extra.push({ name: 'genre', options: genres });
      catalogs.push({ type, id: catalogId(s, type), name: `ICC · ${s.name}`, extra });
    }
  }
  return {
    id: 'community.icc.ftp',
    version: pkg.version,
    name: 'ICC',
    description:
      'Movies, series, anime, documentaries and wrestling from the ICC FTP servers. ' +
      'Adds ICC streams to Stremio titles and ICC catalogs. Needs an ICC internet connection.',
    resources: [
      'catalog',
      { name: 'meta', types: ['movie', 'series'], idPrefixes: [PREFIX] },
      { name: 'stream', types: ['movie', 'series'], idPrefixes: ['tt', PREFIX] },
    ],
    types: ['movie', 'series'],
    idPrefixes: ['tt', PREFIX],
    catalogs,
    behaviorHints: { adult: false, p2p: false },
    // Proves ownership of the listing on stremio-addons.net.
    stremioAddonsConfig: {
      issuer: 'https://stremio-addons.net',
      signature:
        'eyJhbGciOiJkaXIiLCJlbmMiOiJBMTI4Q0JDLUhTMjU2In0..zoUKtQV4QmwSMBCuaD6CBQ.iRELjoNfBJywL7kPQL2ANuvlD4elVVdHL7AwNZhde6ul5N91CEh9jTZpC4TuHV4Uj6gsaZ5TN19Nurgmr18SCkqW3x36emabMcDyvinPoeiViidIWHtzfpD9t9wqoqsN.l5mLW38rzwRvBqf6AL5dWA',
    },
  };
}

const fileUrl = (file) => `http://${file.h}${file.u}`;
// Looked up on Cinemeta when Stremio asks for the image; see http.js.
const posterUrl = (item) => `${origin()}/poster/${item.id}.jpg`;
const fileName = (file) => decodeURIComponent(file.u.slice(file.u.lastIndexOf('/') + 1));

function releaseInfo(item) {
  if (!item.year) return undefined;
  if (item.type === 'series') return item.endYear && item.endYear !== item.year ? `${item.year}–${item.endYear}` : `${item.year}–`;
  return String(item.year);
}

function preview(item) {
  return {
    id: PREFIX + item.id,
    type: item.type,
    name: item.title,
    poster: posterUrl(item),
    posterShape: 'poster',
    releaseInfo: releaseInfo(item),
  };
}

function searchMatches(item, words) {
  return [item.title, ...item.aka].map(normTitle).some((t) => words.every((w) => t.includes(w)));
}

function formatSize(bytes) {
  if (!bytes) return '';
  const gb = bytes / 1024 ** 3;
  return gb >= 1 ? `${gb.toFixed(1)} GB` : `${Math.round(bytes / 1024 ** 2)} MB`;
}

function toStream(item, file) {
  const section = sectionById.get(item.section);
  const name = fileName(file);
  const q = parseQuality(`${name} ${file.f || ''}`);
  const label = item.type === 'series' && file.ep != null
    ? `${item.title} S${String(file.se).padStart(2, '0')}E${String(file.ep).padStart(2, '0')}`
    : `${item.title}${item.year ? ` (${item.year})` : ''}`;
  const lines = [
    label,
    [q.source, ...q.tags].filter(Boolean).join(' · '),
    q.audio ? `🔊 ${q.audio}` : null,
    [formatSize(file.s), section ? section.name : null].filter(Boolean).join(' · '),
  ].filter(Boolean);
  return {
    // Most TV files don't state a quality; "SD" would be a wrong guess.
    name: q.res === 'SD' ? 'ICC' : `ICC\n${q.res}`,
    description: lines.join('\n'),
    url: fileUrl(file),
    behaviorHints: {
      notWebReady: true,
      bingeGroup: `icc-${item.id}`,
      filename: name,
    },
    _rank: (RES_RANK[q.res] || 0) * 1e13 + (file.s || 0),
  };
}

// The folder's year must be near the year that season aired, so a show never
// gets episodes of another show with the same name.
function seasonYearOk(file, meta) {
  // Cinemeta's episode dates are sometimes wrong; season 1 may match the show's start instead.
  if (file.se === 1 && file.y && meta.year && Math.abs(file.y - meta.year) <= 1) return true;
  const aired = meta.seasonYears[file.se];
  return !file.y || !aired || (file.y >= aired[0] - 2 && file.y <= aired[1] + 2);
}

function sortStreams(streams) {
  const seen = new Set();
  return streams
    .filter((s) => !seen.has(s.url) && seen.add(s.url))
    .sort((a, b) => b._rank - a._rank)
    .map(({ _rank, ...s }) => s);
}

function createAddon(store) {
  const builder = new addonBuilder(buildManifest(store));

  builder.defineCatalogHandler(async ({ type, id, extra = {} }) => {
    const section = SECTIONS.find((s) => catalogId(s, type) === id);
    if (!section) return { metas: [] };
    let items = store.list(section.id, type);
    if (extra.genre) items = items.filter((it) => it.group === extra.genre);
    if (extra.search) {
      const words = String(extra.search).split(/\s+/).map(normTitle).filter(Boolean);
      items = items.filter((it) => searchMatches(it, words));
    }
    const skip = Number(extra.skip) || 0;
    return { metas: items.slice(skip, skip + PAGE_SIZE).map(preview), cacheMaxAge: 1800 };
  });

  builder.defineMetaHandler(async ({ type, id }) => {
    const item = store.get(id.slice(PREFIX.length));
    if (!item) return { meta: null };
    const section = sectionById.get(item.section);
    const known = await cinemeta.lookup(item);
    const meta = {
      ...preview(item),
      background: known?.background,
      description: [known?.description, [section && section.name, item.group].filter(Boolean).join(' · ')].filter(Boolean).join('\n\n'),
      genres: known?.genres || (section ? [section.name] : undefined),
      imdbRating: known?.imdbRating,
    };
    if (item.type === 'series') {
      const videos = new Map();
      for (const f of item.files) {
        const vid = `${PREFIX}${item.id}:${f.se}:${f.ep}`;
        if (videos.has(vid)) continue;
        videos.set(vid, {
          id: vid,
          title: f.d || known?.episodes[`${f.se}:${f.ep}`] || `Episode ${f.ep}`,
          season: f.se,
          episode: f.ep,
          released: new Date(f.d || f.t || Date.now()).toISOString(),
        });
      }
      meta.videos = [...videos.values()];
    } else {
      meta.behaviorHints = { defaultVideoId: PREFIX + item.id };
    }
    return { meta, cacheMaxAge: 1800 };
  });

  builder.defineStreamHandler(async ({ type, id }) => {
    // ICC catalog items: "icc:<item>" or "icc:<item>:<season>:<episode>".
    if (id.startsWith(PREFIX)) {
      const [itemId, se, ep] = id.slice(PREFIX.length).split(':');
      const item = store.get(itemId);
      if (!item) return { streams: [] };
      const files = se == null ? item.files : item.files.filter((f) => f.se === Number(se) && f.ep === Number(ep));
      return { streams: sortStreams(files.map((f) => toStream(item, f))), cacheMaxAge: 3600 };
    }

    // Stremio titles: "tt1234567" or "tt1234567:<season>:<episode>".
    const [imdbId, se, ep] = id.split(':');
    const meta = await cinemeta.getMeta(type, imdbId);
    if (!meta) return { streams: [] };
    const items = store.match(type, meta.name, meta.year);
    const streams = [];
    for (const item of items) {
      const files = type === 'series'
        ? item.files.filter((f) => f.se === Number(se) && f.ep === Number(ep) && seasonYearOk(f, meta))
        : item.files;
      for (const f of files) streams.push(toStream(item, f));
    }
    return { streams: sortStreams(streams), cacheMaxAge: streams.length ? 3600 : 600 };
  });

  return builder.getInterface();
}

module.exports = { createAddon, buildManifest };
