'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const p = require('../src/parse');

test('movie titles, alternative titles and years', () => {
  const t = (s) => { const r = p.parseTitle(s); return [r.title, r.aka, r.year]; };
  assert.deepEqual(t('Hereditary (2018) 1080p BluRay.mp4'), ['Hereditary', [], 2018]);
  assert.deepEqual(t('Shrews Nest (Musaranas) (2014) 1080p BluRay.mp4'), ['Shrews Nest', ['Musaranas'], 2014]);
  assert.deepEqual(t('Blade Runner 2049 (2017) 1080p BluRay.mp4'), ['Blade Runner 2049', [], 2017]);
  assert.deepEqual(t('2012 (2009) 1080p BluRay.mp4'), ['2012', [], 2009]);
  assert.deepEqual(t('Komal Gandhar ((E Flat)) (1961) 1080p WEBDL.mkv'), ['Komal Gandhar', ['E Flat'], 1961]);
  assert.deepEqual(t('Cobweb (2023) (Hindi & English) 1080p WEBDL.mp4'), ['Cobweb', [], 2023]);
});

test('movie names with typos', () => {
  const t = (s) => { const r = p.parseTitle(s); return [r.title, r.year]; };
  assert.deepEqual(t('One On One (2014 ) 1080p BluRay.mkv'), ['One On One', 2014]);
  assert.deepEqual(t('Jab Harry Met Sejal ( 2017 ) 1080p BluRay.mp4'), ['Jab Harry Met Sejal', 2017]);
  assert.deepEqual(t('Go West Go Wild (2020)1080p WEBRip.mkv'), ['Go West Go Wild', 2020]);
  assert.deepEqual(t('A Simple Favor (20180 1080p BluRay.mp4'), ['A Simple Favor', 2018]);
  assert.deepEqual(t('Hawaa (2019 1080p WEBDL.mp4'), ['Hawaa', 2019]);
  assert.deepEqual(t('Laxmii 2020 1080p WEBRip.mp4'), ['Laxmii', 2020]);
  assert.deepEqual(t('one.night.in.miami.2020.hdr.2160p.web.h265-naisu.mkv'), ['one night in miami', 2020]);
  assert.deepEqual(t('I Am 24 1080p WEBDL.mkv'), ['I Am 24', null]);
});

test('show folders', () => {
  const f = (s) => { const r = p.parseShowFolder(s); return r && [r.title, r.aka, r.season, r.year]; };
  assert.deepEqual(f('Elite Season 03 (2020) (English & Spanish) Completed'), ['Elite', [], 3, 2020]);
  assert.deepEqual(f('Shahmaran (Sahmaran) Season 01 (2023) Completed'), ['Shahmaran', ['Sahmaran'], 1, 2023]);
  assert.deepEqual(f('True Story Season 01 (Hindi & English) (2021) Completed'), ['True Story', [], 1, 2021]);
  assert.deepEqual(f('Dead to Me (2020) Season 02 Completed'), ['Dead to Me', [], 2, 2020]);
  assert.deepEqual(f('Rahasya Romancha Series Season 03 (2020) Completed'), ['Rahasya Romancha Series', [], 3, 2020]);
  assert.deepEqual(f('Top of the Lake S02 (2017) complete'), ['Top of the Lake', [], 2, 2017]);
  assert.deepEqual(f('Bad Cop Season (2024) Completed'), ['Bad Cop', [], null, 2024]);
  for (const typo of ['Sesoan', 'Sesaon', 'Seaspn', 'Seasson', 'Seasonh', 'Season S', 'Season ']) {
    assert.deepEqual(f(`Show ${typo} 01 (2021) Completed`.replace('S 01', 'S01')), ['Show', [], 1, 2021], typo);
  }
  for (const dir of ['Korean', 'BD', 'WWE Monday Night Raw', 'Serbo Croatian']) assert.equal(f(dir), null, dir);
});

test('episodes', () => {
  const e = (f, season = 1) => p.parseEpisode(f, { season, seriesHint: true });
  assert.deepEqual(e('Mahabharat S01E191.mp4'), { season: 1, episode: 191 });
  assert.deepEqual(e('Naruto Shippuden Episode 004.mkv'), { season: 1, episode: 4 });
  assert.deepEqual(e('Naruto Shippuden Episodes 322.mkv'), { season: 1, episode: 322 });
  assert.deepEqual(e('Bachelor Point E33.mp4'), { season: 1, episode: 33 });
  assert.deepEqual(e('Mr. Queen 17.mp4'), { season: 1, episode: 17 });
  assert.equal(p.parseEpisode("Ocean's 11 (2001) 720p.mkv"), null);
  assert.equal(p.parseEpisodeEnd('Once Upon a Time S06E21 & E22.mp4'), 22);
  assert.equal(p.parseEpisodeEnd('Gintama S01E01-E02.mkv'), 2);
  assert.equal(p.parseEpisodeEnd('Vikings S02E05.mp4'), null);
});

test('dates', () => {
  assert.equal(p.parseDate('WWE Monday Night Raw (2024.01.22) 720p HDTV.mp4'), '2024-01-22');
  assert.equal(p.parseDate('Aew Revolution (07.03.2021) 720p WEBRip.mkv'), '2021-03-07');
});

test('quality labels', () => {
  const q = (s) => { const r = p.parseQuality(s); return [r.res, r.source, r.tags, r.audio]; };
  assert.deepEqual(q('Cobweb (2023) (Hindi & English) 1080p WEBDL.mp4'), ['1080p', 'WEB-DL', [], 'Hindi & English']);
  assert.deepEqual(q('Assassins Creed (2016) m1080p 3D HSBS BluRay.mkv'), ['1080p', 'BluRay', ['3D'], null]);
  assert.deepEqual(q('Meghmallar (2014) 1080P WEBHD.mp4'), ['1080p', 'WEB-HD', [], null]);
  assert.equal(q('Fast X (2023) 2160p WEBDL.mkv')[0], '4K');
});
