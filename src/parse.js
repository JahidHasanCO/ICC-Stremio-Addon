'use strict';

// Parsing ICC folder and file names.

const VIDEO_RE = /\.(mkv|mp4|avi|m4v|webm|ts|mov|wmv|flv|mpg|mpeg)$/i;
const IMAGE_RE = /\.(jpe?g|png|webp)$/i;
const YEAR = '(?:19|20)\\d{2}';

// "(2020)", "(2014 )", "( 2017 )", "(20180 1080p" and "(2019 1080p": ICC names have typos.
const PAREN_YEAR_RE = new RegExp(`\\(\\s*(${YEAR})(?!\\d*p\\b)[^()]*(?:\\)|$)`, 'g');
// "Laxmii 2020 1080p", "one.night.in.miami.2020.hdr": a bare year after the title.
const BARE_YEAR_RE = new RegExp(`[\\s._-](${YEAR})(?=[\\s._-]|$)`);
const QUALITY_RE = /[\s._(-]+(?:m?\d{3,4}p|web-?(?:dl|rip|hd)|blu-?ray|hdrip|hdtv|dvdrip)\b/i;
// "Season 01", "Season S01", "S01", and the misspellings Sesoan, Sesaon, Seaspn, Seasson.
const SEASON_RE = /(?<![a-z0-9])(?:se[aseonph]{3,7}\s*s?|s)0*(\d{1,3})(?!\d)/i;

function tidyTitle(s) {
  return s
    .replace(/[._]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s-]+|[\s-]+$/g, '')
    .trim();
}

// "Shahmaran (Sahmaran)" -> { title: 'Shahmaran', aka: ['Sahmaran'] }
function splitAka(s) {
  const aka = [];
  let rest = s;
  // Innermost first, so "Komal Gandhar ((E Flat))" unwraps fully.
  for (let prev = null; prev !== rest; ) {
    prev = rest;
    rest = rest.replace(/\(([^()]*)\)/g, (_, a) => (a.trim() && aka.push(tidyTitle(a)), ' '));
  }
  const title = tidyTitle(rest.replace(/[()]/g, ' '));
  if (title) return { title, aka };
  return { title: tidyTitle(s.replace(/[()]/g, ' ')), aka: [] };
}

// Movie file or folder name -> { title, aka, year|null }.
function parseTitle(name) {
  const base = name.replace(VIDEO_RE, '');
  const paren = [...base.matchAll(PAREN_YEAR_RE)].filter((m) => m.index > 0)[0];
  if (paren) return { ...splitAka(base.slice(0, paren.index)), year: Number(paren[1]) };
  const q = base.search(QUALITY_RE);
  const head = q > 0 ? base.slice(0, q) : base;
  const bare = head.match(BARE_YEAR_RE);
  if (bare && bare.index > 0) return { ...splitAka(head.slice(0, bare.index)), year: Number(bare[1]) };
  return { ...splitAka(head), year: null };
}

// "Elite Season 03 (2020) (English & Spanish) Completed" ->
// { title: 'Elite', aka: [], season: 3, year: 2020 }. Null when the folder is
// neither dated nor numbered, e.g. a language folder.
function parseShowFolder(name) {
  const s = name.match(SEASON_RE);
  const years = [...name.matchAll(PAREN_YEAR_RE)];
  if (!years.length && !(s && s.index > 0)) return null;
  const y = years[0];
  const word = name.search(/\s(?:se[aseonph]{3,7})\s*\(/i); // "Bad Cop Season (2024)"
  const cuts = [s && s.index, y && y.index, word].filter((i) => i > 0);
  if (!cuts.length) return null;
  const t = splitAka(name.slice(0, Math.min(...cuts)));
  t.aka = t.aka.filter((a) => !isLanguages(a));
  return { ...t, season: s ? Number(s[1]) : null, year: y ? Number(y[1]) : null };
}

const LANGUAGES = 'hindi|english|spanish|korean|japanese|bangla|bengali|tamil|telugu|malayalam|kannada|french|german|italian|russian|turkish|chinese|urdu|punjabi|arabic|portuguese|norway|norwegian|thai|swedish|danish|polish|dutch|indonesian';
const LANG_RE = new RegExp(`^(?:${LANGUAGES})(?:\\s*(?:&|,|\\+|and|dubbed)\\s*(?:${LANGUAGES})?)*$`, 'i');
const isLanguages = (s) => LANG_RE.test(s.trim());

// "(Hindi & English)" anywhere in a name -> "Hindi & English".
function parseLanguages(name) {
  for (const m of name.matchAll(/\(([^()]*)\)/g)) if (isLanguages(m[1])) return m[1].replace(/\s+/g, ' ').trim();
  return null;
}

const NOISE_RE = new RegExp(
  [
    '\\[[^\\]]*\\]', // [Group] [1080p ...]
    '\\([^)]*\\)', // (1080p BluRay ...)
    '\\b\\d{3,4}p\\b',
    '\\bx\\.?26[45]\\b',
    '\\bh\\.?26[45]\\b',
    '\\b\\d{1,2}bit\\b',
    '\\b\\d\\.\\d\\b',
    `\\b${YEAR}\\b`,
    '\\b\\d+(?:\\.\\d+)?\\s?(?:mb|gb)\\b',
    '\\b(?:2160|4k)\\b',
  ].join('|'),
  'gi'
);

// Episode from a file name. Strict patterns are always trusted; loose ones
// ("Show - 13", "Show 052", "E44") only when `seriesHint` says this is a series,
// so movie titles like "Ocean's 11" are never read as episodes.
function parseEpisode(fileName, { season = null, seriesHint = false } = {}) {
  const base = fileName.replace(VIDEO_RE, '');
  let m = base.match(/(?<![a-z0-9])S(\d{1,2})\s*[._-]?\s*E(\d{1,4})(?!\d)/i);
  if (m) return { season: Number(m[1]), episode: Number(m[2]) };
  m = base.match(/(?<![a-z0-9])S(\d{1,2})\s*[._-]?\s*Ep\.?\s*(\d{1,4})(?!\d)/i);
  if (m) return { season: Number(m[1]), episode: Number(m[2]) };
  m = base.match(/(?<![a-z0-9])Season[\s._]*(\d{1,2})\D{0,6}?Episode[\s._]*(\d{1,4})(?!\d)/i);
  if (m) return { season: Number(m[1]), episode: Number(m[2]) };
  m = base.match(/(?:^|[\s._-])(\d{1,2})x(\d{2,3})(?=$|[\s._-])/i);
  if (m) return { season: Number(m[1]), episode: Number(m[2]) };
  if (!seriesHint) return null;

  const s = season ?? 1;
  // Strip [groups], (tags), checksums, resolutions and years before guessing.
  const clean = base.replace(NOISE_RE, ' ').replace(/[._]+/g, ' ').replace(/\s+/g, ' ').trim();
  m = clean.match(/(?<![a-z0-9])(?:Episode|Ep|E)[\s-]*(\d{1,4})(?!\d)/i);
  if (m) return { season: s, episode: Number(m[1]) };
  m = clean.match(/\s-\s*(\d{1,4})(?:v\d)?(?=\s|$)/);
  if (m) return { season: s, episode: Number(m[1]) };
  const nums = clean.match(/(?:^|\s)(\d{1,4})(?=\s|$)/g);
  if (nums && nums.length) return { season: s, episode: Number(nums[nums.length - 1].trim()) };
  return null;
}

// "Show S06E21 & E22" -> 22; null for single-episode files.
function parseEpisodeEnd(fileName) {
  const m = fileName.match(/S\d{1,2}\s*E(\d{1,4})\s*(?:&|-|and|,)\s*E(\d{1,4})(?!\d)/i);
  if (!m) return null;
  const [from, to] = [Number(m[1]), Number(m[2])];
  return to > from && to - from < 10 ? to : null;
}

// "WWE.SmackDown.2022.04.08.HDTV" -> "2022-04-08".
function parseDate(name) {
  let m = name.match(/\b((?:19|20)\d{2})[.\-_ ](\d{2})[.\-_ ](\d{2})\b/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = name.match(/\b(\d{2})[-.](\d{2})[-.]((?:19|20)\d{2})\b/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  return null;
}

// Labels shown on streams.
function parseQuality(text) {
  const t = text.toLowerCase();
  const res =
    /\b(2160p|4k|uhd)\b/.test(t) ? '4K'
    : /\bm?1080p\b/.test(t) ? '1080p'
    : /\bm?720p\b/.test(t) ? '720p'
    : /\bm?576p\b/.test(t) ? '576p'
    : /\bm?480p\b/.test(t) ? '480p'
    : /\bm?360p\b/.test(t) ? '360p'
    : 'SD';
  const source =
    /blu-?ray|bdrip|brrip/.test(t) ? 'BluRay'
    : /web-?dl/.test(t) ? 'WEB-DL'
    : /web-?hd/.test(t) ? 'WEB-HD'
    : /webrip|-web\b|\bweb\b/.test(t) ? 'WEBRip'
    : /hdrip/.test(t) ? 'HDRip'
    : /hdtv/.test(t) ? 'HDTV'
    : /dvdrip|\bdvd\b/.test(t) ? 'DVDRip'
    : /\b(hdcam|cam|hdts|telesync)\b/.test(t) ? 'CAM'
    : null;
  const tags = [];
  if (/\[3d\]|\b3d\b|h?sbs/.test(t)) tags.push('3D');
  if (/x265|hevc|h\.?265/.test(t)) tags.push('HEVC');
  if (/\b10bit\b/.test(t)) tags.push('10bit');
  if (/\bhdr\b|dolby ?vision|\bdv\b/.test(t)) tags.push('HDR');
  if (/dts-?hd/.test(t)) tags.push('DTS-HD');
  if (/atmos/.test(t)) tags.push('Atmos');
  if (/multi audio/.test(t)) tags.push('Multi Audio');
  else if (/dual audio/.test(t)) tags.push('Dual Audio');
  if (/\besubs?\b|\bmsubs?\b|eng subs/.test(t)) tags.push('Subs');
  const audio = text.match(/\[([^\]]*\d\.\d[^\]]*)\]/); // [Hindi 2.0+English 5.1]
  return { res, source, tags, audio: audio ? audio[1] : parseLanguages(text) };
}

const RES_RANK = { '4K': 6, '1080p': 5, '720p': 4, '576p': 3, '480p': 2, '360p': 1, SD: 0 };

// Normalized key for comparing titles from different sources.
function normTitle(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, '');
}

module.exports = {
  VIDEO_RE,
  IMAGE_RE,
  RES_RANK,
  parseTitle,
  parseShowFolder,
  parseEpisode,
  parseEpisodeEnd,
  parseDate,
  parseQuality,
  normTitle,
  tidyTitle,
};
