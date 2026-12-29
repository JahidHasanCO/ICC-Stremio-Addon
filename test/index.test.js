'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildItems, crawlDisk } = require('../src/indexer');
const { Store } = require('../src/store');
const { shouldEnter, sectionFor, SECTIONS } = require('../src/config');
const { pickResult } = require('../src/cinemeta');
const { createAddon, buildManifest } = require('../src/addon');

const GB = 1024 ** 3;
const disk = (n, paths) => ({ host: `10.0.0.${n}`, root: `/d${n}/`, files: paths.map((p) => ({ u: encodeURI(`/d${n}/${p}`), s: GB, t: n })) });
const eps = (it) => it.files.map((f) => [f.se, f.ep]);

test('copies of one movie on several disks become one item', () => {
  const items = buildItems([
    disk(1, ['Movies/English/Heat (1995) 1080p BluRay.mkv', 'Games/Heat (1995).mkv']),
    disk(2, ['Movies/English/Heat (1995) 720p BluRay.mp4', 'Movies/English/Heat (1986) 720p.mp4']),
  ]);
  assert.equal(items.length, 2, 'different years stay apart, games are ignored');
  const heat = items.find((i) => i.year === 1995);
  assert.deepEqual(heat.files.map((f) => f.h), ['10.0.0.1', '10.0.0.2']);
});

test('season folders on different disks join into one show', () => {
  const items = buildItems([
    disk(1, ['Tv Show/English/Vikings Season 02 (2014) Completed/Vikings S02E01.mp4']),
    disk(2, ['TV Shows/English/Vikings Season 01 (2013) Completed/Vikings S01E01 & E02.mp4', 'Movies/Documentaries/Arabic/Vikings.S06E11.1080p.mkv']),
  ]);
  assert.equal(items.length, 1);
  assert.deepEqual([items[0].section, items[0].year, items[0].endYear], ['tvenglish', 2013, 2014]);
  assert.deepEqual(eps(items[0]), [[1, 1], [1, 2], [2, 1], [6, 11]]);
});

test('remakes with the same name are split', () => {
  const items = buildItems([disk(1, [
    'TV Show/English/Doctor Who Season 01 (1963) Completed/Doctor Who S01E01.mp4',
    'TV Show/English/Doctor Who Season 01 (2005) Completed/Doctor Who S01E01.mp4',
    'TV Show/English/Doctor Who Season 02 (2006) Completed/Doctor Who S02E01.mp4',
    'TV Show/English/Twin Peaks Season 01 (1990) Completed/Twin Peaks S01E01.mp4',
    'TV Show/English/Twin Peaks Season 03 (2017) Completed/Twin Peaks S03E01.mp4',
  ])]);
  assert.deepEqual(items.filter((i) => i.title === 'Doctor Who').map((i) => [i.year, i.files.length]).sort(), [[1963, 1], [2005, 2]]);
  assert.equal(new Set(items.map((i) => i.id)).size, 3);
  assert.equal(items.filter((i) => i.title === 'Twin Peaks').length, 1, 'a long gap alone is not a remake');
});

test('weekly wrestling gets a season per year; copies share an episode', () => {
  const [raw] = buildItems([disk(1, [
    'TV Show/WWE/WWE Monday Night Raw/WWE Monday Night Raw (2024.01.22) 720p HDTV.mp4',
    'TV Show/WWE/Raw/WWE Monday Night Raw (2024.01.15) 720p HDTV.mp4',
    'TV Show/WWE/WWE Monday Night Raw (2024.01.15) 1080p HDTV.mp4',
    'TV Show/WWE/Raw/WWE Monday Night Raw (2021.02.08) 720p HDTV.mkv',
  ])]);
  assert.equal(raw.title, 'WWE Monday Night Raw');
  assert.deepEqual(eps(raw), [[2021, 1], [2024, 1], [2024, 1], [2024, 2]]);
});

test('sections', () => {
  const id = (p) => sectionFor(p.split('/'))?.id;
  assert.equal(id('Movies/South Indian (Hindi Dubbed)/x.mkv'), 'southdub');
  assert.equal(id('Movies/South Indian/x.mkv'), 'south');
  assert.equal(id('Movies/Japanese /x.mkv'), 'japanese');
  assert.equal(id('TV Show/Documentaries/x.mkv'), 'documentary');
  assert.equal(id('Others/Learning/x.mkv'), undefined);
  assert.equal(shouldEnter(['Games']), false);
  assert.equal(shouldEnter(['Other', 'Cartoon']), true);
  assert.equal(shouldEnter(['Other', 'Music Videos']), false);
});

test('an unreadable folder keeps its previous files', async () => {
  const pages = {
    '/d1/': [{ name: 'Movies', href: 'Movies/', dir: true }],
    '/d1/Movies/': [{ name: 'English', href: 'English/', dir: true }, { name: 'Hindi', href: 'Hindi/', dir: true }],
    '/d1/Movies/English/': [{ name: 'New (2024).mkv', href: 'New%20(2024).mkv', dir: false, size: GB, time: 1 }],
  };
  const lister = async (host, path) => { if (!pages[path]) throw new Error('timed out'); return pages[path]; };
  const previous = [{ u: '/d1/Movies/English/Gone%20(2020).mkv' }, { u: '/d1/Movies/Hindi/Kept%20(2020).mkv' }];
  const { files, failed } = await crawlDisk({ host: 'h', root: '/d1/' }, previous, { lister });
  assert.deepEqual(files.map((f) => f.u), ['/d1/Movies/English/New%20(2024).mkv', '/d1/Movies/Hindi/Kept%20(2020).mkv']);
  assert.equal(failed.length, 1);
});

test('matching Stremio titles', () => {
  const store = new Store();
  const item = (id, title, year, type = 'movie', more = {}) => ({ id, title, aka: [], year, type, section: 'x', files: [], time: 0, ...more });
  store.setItems([
    item('a', 'Spider Man No Way Home', 2021),
    item('b', 'Shrews Nest', 2014, 'movie', { aka: ['Musaranas'] }),
    item('c', 'Friends', 1996, 'series', { endYear: 1997 }),
    item('d', 'The Office US', 2005, 'series', { endYear: 2013 }),
    item('e', 'It Follows', 2014),
  ]);
  const ids = (t, n, y) => store.match(t, n, y).map((i) => i.id);
  assert.deepEqual(ids('movie', 'Spider-Man: No Way Home', 2021), ['a']);
  assert.deepEqual(ids('movie', 'Spider-Man: No Way Home', 2005), []);
  assert.deepEqual(ids('movie', 'Musarañas', 2014), ['b'], 'alternative title');
  assert.deepEqual(ids('series', 'Friends', 1994), ['c'], 'only later seasons on ICC');
  assert.deepEqual(ids('series', 'Friends', 2020), [], 'show started after the files');
  assert.deepEqual(ids('series', 'The Office', 2005), ['d']);
  assert.deepEqual(ids('movie', 'It', 2017), []);
});

test('picking a poster', () => {
  const metas = [{ name: 'Heat', releaseInfo: '1986' }, { name: 'Heat', releaseInfo: '1995' }, { name: 'The Heat', releaseInfo: '2013' }];
  assert.equal(pickResult({ type: 'movie', title: 'Heat', aka: [], year: 1995 }, metas).releaseInfo, '1995');
  assert.equal(pickResult({ type: 'movie', title: 'Heat', aka: [], year: 2005 }, metas), null);
});

test('streams of a Stremio episode come from the right show', async (t) => {
  const store = new Store();
  store.setItems(buildItems([disk(1, [
    'TV Show/Dual Audio/Elite Season 03 (2020) (English & Spanish) Completed/Elite S03E01.mp4',
    'TV Show/English/Elite Season 03 (1999) Completed/Elite S03E01.mp4',
  ])]));
  t.mock.method(globalThis, 'fetch', async () => Response.json({
    meta: { name: 'Elite', year: '2018-2024', videos: [{ season: 3, episode: 1, released: '2020-03-13T00:00:00Z' }] },
  }));
  const { streams } = await createAddon(store).get('stream', 'series', 'tt0000001:3:1');
  assert.equal(streams.length, 1);
  assert.match(streams[0].url, /^http:\/\/10\.0\.0\.1\/d1\/TV%20Show\/Dual%20Audio\/Elite%20Season%2003%20\(2020\)/);
  assert.match(streams[0].description, /🔊 English & Spanish/);
});

test('the manifest stays under the 8 KB Stremio accepts, with every filter full', () => {
  const store = new Store();
  const items = [];
  for (const s of SECTIONS) for (const type of s.types) {
    const nested = ['foreign', 'tvforeign', '4k'].includes(s.id);
    for (let i = 0; i < 60; i++) {
      items.push({ id: `${s.id}${type}${i}`, title: 't', aka: [], type, section: s.id, group: nested ? `Language ${i}` : `${190 + (i % 13)}0s`, time: 0, files: [] });
    }
  }
  store.setItems(items);
  const size = JSON.stringify(buildManifest(store)).length;
  assert.ok(size < 8192, `${size} bytes`);
});
