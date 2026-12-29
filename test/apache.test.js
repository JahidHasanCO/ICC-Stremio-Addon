'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseListing, parseSize } = require('../src/apache');

test('Apache folder listing', () => {
  const html = `<title>Index of /x</title>
<tr><th><a href="?C=N;O=D">Name</a></th></tr>
<tr><td valign="top"><img src="/icons/back.gif" alt="[PARENTDIR]"></td><td><a href="/ftps10/">Parent Directory</a></td><td>&nbsp;</td><td align="right">  - </td><td>&nbsp;</td></tr>
<tr><td valign="top"><img src="/icons/folder.gif" alt="[DIR]"></td><td><a href="Tv%20Show/">Tv Show/</a></td><td align="right">2021-08-05 13:26  </td><td align="right">  - </td><td>&nbsp;</td></tr>
<tr><td valign="top"><img src="/icons/movie.gif" alt="[VID]"></td><td><a href="Tom%20&amp;%20Jerry%20(2021).mkv">Tom &amp; Jerry..&gt;</a></td><td align="right">2021-08-05 13:26  </td><td align="right">1.5G</td><td>&nbsp;</td></tr>`;
  assert.deepEqual(parseListing(html), [
    { name: 'Tv Show', href: 'Tv%20Show/', dir: true, size: 0, time: Date.parse('2021-08-05T07:26:00Z') },
    { name: 'Tom & Jerry (2021).mkv', href: 'Tom%20&%20Jerry%20(2021).mkv', dir: false, size: 1.5 * 1024 ** 3, time: Date.parse('2021-08-05T07:26:00Z') },
  ]);
});

test('sizes', () => {
  assert.equal(parseSize(' 840M'), 840 * 1024 ** 2);
  assert.equal(parseSize('512'), 512);
  assert.equal(parseSize('  - '), 0);
});
