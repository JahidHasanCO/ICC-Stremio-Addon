'use strict';

const env = process.env;

const range = (n, f) => Array.from({ length: n }, (_, i) => f(i + 1));

// Every ICC disk. All of them share the same category folders.
const DISKS = [
  ...range(10, (i) => ({ id: `s10d${i}`, host: '10.16.100.202', root: `/ftps10/iccftps10sasd${i}/` })),
  ...range(8, (i) => ({ id: `s3d${i}`, host: '10.16.100.206', root: `/ftps3/ftps3d${i}/` })),
];

// Catalogs, in the order Stremio shows them. `top` and `dir` are matched against
// the first two folder names on a disk ("Movies/English", "Tv Show/Award").
const MOVIES = /^movies?$/i;
const TV = /^tv\b/i;
const DOC = /^documentar/i;
const OTHER = /^others?$/i;
const SECTIONS = [
  { id: 'english', name: 'English Movies', top: MOVIES, dir: /^english/i, types: ['movie'] },
  { id: 'fullhd', name: 'Exclusive Full HD', top: MOVIES, dir: /^(exclusive|full hd)/i, types: ['movie'] },
  { id: '4k', name: '4K Movies', top: MOVIES, dir: /^4k/i, types: ['movie'] },
  { id: 'dual', name: 'Dual Audio Movies', top: MOVIES, dir: /^dual audio/i, types: ['movie'] },
  { id: 'hindi', name: 'Hindi Movies', top: MOVIES, dir: /^hindi/i, types: ['movie'] },
  { id: 'southdub', name: 'South Indian (Hindi Dubbed)', top: MOVIES, dir: /^south indian.*dub/i, types: ['movie'] },
  { id: 'south', name: 'South Indian Movies', top: MOVIES, dir: /^south indian/i, types: ['movie'] },
  { id: 'banglabd', name: 'Bangla Movies (BD)', top: MOVIES, dir: /^bangla \(bd\)/i, types: ['movie'] },
  { id: 'bangla', name: 'Bangla Movies (Kolkata)', top: MOVIES, dir: /^bangla/i, types: ['movie'] },
  { id: 'animated', name: 'Animated Movies', top: MOVIES, dir: /^animat/i, types: ['movie'] },
  { id: 'animemovies', name: 'Anime Movies', top: MOVIES, dir: /^anime/i, types: ['movie'] },
  { id: 'korean', name: 'Korean Movies', top: MOVIES, dir: /^korean/i, types: ['movie'] },
  { id: 'chinese', name: 'Chinese Movies', top: MOVIES, dir: /^chinese/i, types: ['movie'] },
  { id: 'japanese', name: 'Japanese Movies', top: MOVIES, dir: /^japan/i, types: ['movie'] },
  { id: 'indonesian', name: 'Indonesian Movies', top: MOVIES, dir: /^indonesia/i, types: ['movie'] },
  { id: 'pakistani', name: 'Pakistani Movies', top: MOVIES, dir: /^pakistan/i, types: ['movie'] },
  { id: 'punjabi', name: 'Punjabi Movies', top: MOVIES, dir: /^punjabi/i, types: ['movie'] },
  { id: 'foreign', name: 'Other Foreign Movies', top: MOVIES, dir: /^other/i, types: ['movie'] },
  { id: '3d', name: '3D Movies', top: MOVIES, dir: /^3d/i, types: ['movie'] },
  { id: 'tvenglish', name: 'English TV', top: TV, dir: /^english/i, types: ['series'] },
  { id: 'tvdual', name: 'Dual Audio TV', top: TV, dir: /^dual audio/i, types: ['series'] },
  { id: 'tvhindi', name: 'Hindi TV', top: TV, dir: /^hindi/i, types: ['series'] },
  { id: 'drama', name: 'Bangla Drama & Telefilm', top: TV, dir: /^bangla (drama|telefilm)/i, types: ['movie', 'series'] },
  { id: 'tvbangla', name: 'Bangla TV', top: TV, dir: /^(bangla|kolkata)/i, types: ['series'] },
  { id: 'anime', name: 'Anime', top: TV, dir: /^anime/i, types: ['series'] },
  { id: 'animation', name: 'Animation & Cartoons', top: TV, dir: /^animat/i, types: ['movie', 'series'] },
  { id: 'tvforeign', name: 'Other Foreign TV', top: TV, dir: /^other/i, types: ['series'] },
  { id: 'documentary', name: 'Documentary', top: /^(movies?|tv\b.*)$/i, dir: /documentar/i, types: ['movie', 'series'] },
  { id: 'wwe', name: 'WWE & Wrestling', top: TV, dir: /^wwe/i, types: ['movie', 'series'] },
  { id: 'awards', name: 'Awards', top: TV, dir: /^award/i, types: ['movie', 'series'] },
  { id: 'sports', name: 'Sports', top: TV, dir: /^sport/i, types: ['movie', 'series'] },
];

// Which section a path belongs to, and how many leading folders name it.
// `guess` marks files outside any known category: the indexer moves them next
// to the same title elsewhere if there is one. Null = not video content we list.
function sectionFor(segs) {
  const [top, dir] = segs.map((s) => s.trim());
  if (DOC.test(top)) return { id: 'documentary', depth: 1 };
  if (OTHER.test(top)) return /cartoon/i.test(dir) ? { id: 'animation', depth: 2 } : null;
  if (!MOVIES.test(top) && !TV.test(top)) return null;
  const s = segs.length > 2 && SECTIONS.find((x) => x.top.test(top) && x.dir.test(dir));
  if (s) return { id: s.id, depth: 2 };
  return { id: TV.test(top) ? 'tvforeign' : 'foreign', depth: 1, guess: true };
}

// Folders worth opening while crawling: skips games, software, courses, music.
function shouldEnter(segs) {
  const [top, dir] = segs.map((s) => s.trim());
  if (OTHER.test(top)) return dir === undefined || /cartoon/i.test(dir);
  return MOVIES.test(top) || TV.test(top) || DOC.test(top);
}

module.exports = {
  DISKS,
  SECTIONS,
  sectionFor,
  shouldEnter,
  // 7010 is the DhakaFlix addon, so both can run on one computer.
  PORT: Number(env.PORT) || 7011,
  // Set where a proxy hides the real host name (Beamup). Otherwise taken from each request.
  PUBLIC_URL: (env.PUBLIC_URL || '').replace(/\/+$/, ''),
  DATA_DIR: env.ICC_DATA || require('path').join(__dirname, '..', 'data'),
  // How often the index is rebuilt while the addon runs.
  REFRESH_HOURS: Number(env.REFRESH_HOURS) || 6,
  // Requests at the same time per server; kept low to be gentle with the servers.
  CRAWL_CONCURRENCY: Number(env.CRAWL_CONCURRENCY) || 6,
  CRAWL_RETRIES: 3,
  REQUEST_TIMEOUT_MS: Number(env.REQUEST_TIMEOUT_MS) || 20000,
  CINEMETA_URL: 'https://v3-cinemeta.strem.io',
  PAGE_SIZE: 100,
  // Files smaller than this are treated as samples/trailers and skipped.
  MIN_VIDEO_BYTES: 15 * 1024 * 1024,
};
