#!/usr/bin/env node
'use strict';

// Rebuild data/index.json.gz without starting the addon.
const { Store } = require('../src/store');
const { SECTIONS } = require('../src/config');

const store = new Store();
store.load();
store
  .refresh()
  .then(() => {
    for (const { id, name } of SECTIONS) {
      const movies = store.list(id, 'movie').length;
      const series = store.list(id, 'series').length;
      console.log(`${name.padEnd(28)} ${String(movies).padStart(6)} movies ${String(series).padStart(6)} series`);
    }
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
