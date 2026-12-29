'use strict';

// The in-memory index of every ICC item. What is saved to data/index.json.gz
// is the raw file list per disk; items are rebuilt from it on load.

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { SECTIONS, DISKS, DATA_DIR } = require('./config');
const { buildItems, crawlDisk } = require('./indexer');
const { normTitle } = require('./parse');

const FILE = path.join(DATA_DIR, 'index.json.gz');
const sectionById = new Map(SECTIONS.map((s) => [s.id, s]));

function titleKeys(title) {
  const k = normTitle(title);
  if (!k) return [];
  return k.startsWith('the') && k.length > 3 ? [k, k.slice(3)] : [k];
}

// ICC adds these to tell remakes apart ("The Office US").
const SUFFIXES = ['us', 'uk', 'md'];

class Store {
  constructor() {
    this.disks = {}; // id -> { files, builtAt, error }
    this.builtAt = 0;
    this.refreshing = null;
    this.setItems([]);
  }

  reindex() {
    this.setItems(buildItems(DISKS.filter((d) => this.disks[d.id]).map((d) => ({ ...d, files: this.disks[d.id].files }))));
  }

  setItems(items) {
    this.byId = new Map();
    this.byKey = new Map();
    this.lists = new Map(); // `${section}:${type}` -> items, newest first
    for (const item of items) {
      this.byId.set(item.id, item);
      for (const k of new Set([item.title, ...(item.aka || [])].flatMap(titleKeys))) {
        if (!this.byKey.has(k)) this.byKey.set(k, []);
        this.byKey.get(k).push(item);
      }
      const lk = `${item.section}:${item.type}`;
      if (!this.lists.has(lk)) this.lists.set(lk, []);
      this.lists.get(lk).push(item);
    }
    for (const list of this.lists.values()) list.sort((a, b) => b.time - a.time);
  }

  get size() {
    return this.byId.size;
  }

  get(id) {
    return this.byId.get(id);
  }

  list(sectionId, type) {
    return this.lists.get(`${sectionId}:${type}`) || [];
  }

  // Decades, or language folders where a section has them: the catalog's genre
  // filter. Only the biggest groups, to keep the manifest under Stremio's 8 KB.
  groups(sectionId, type, max = 30) {
    const counts = new Map();
    for (const it of this.list(sectionId, type)) if (it.group) counts.set(it.group, (counts.get(it.group) || 0) + 1);
    const isDecade = (s) => /^\d{4}s$/.test(s);
    return [...counts]
      .sort((a, b) => b[1] - a[1])
      .slice(0, max)
      .map(([g]) => g)
      .sort((a, b) => isDecade(a) - isDecade(b) || (isDecade(a) ? b.localeCompare(a) : a.localeCompare(b)));
  }

  // Items matching a Cinemeta title. Movie years must agree within one year.
  // Series folders carry the season's year, so those only must not predate the
  // show; the stream handler then checks each season's year.
  match(type, name, year) {
    const yearOk = (it) => !year || !it.year || (type === 'series' ? (it.endYear || it.year) >= year - 1 : Math.abs(it.year - year) <= 1);
    const find = (keys) => [
      ...new Set(keys.flatMap((k) => this.byKey.get(k) || []).filter((it) => it.type === type && yearOk(it))),
    ];
    const exact = find(titleKeys(name));
    if (exact.length || !year) return exact;
    return find(titleKeys(name).flatMap((k) => SUFFIXES.map((s) => k + s)));
  }

  load() {
    try {
      const data = JSON.parse(zlib.gunzipSync(fs.readFileSync(FILE)).toString('utf8'));
      this.disks = data.disks || {};
      this.builtAt = data.builtAt || 0;
      this.reindex();
      return true;
    } catch (err) {
      if (err.code !== 'ENOENT') console.warn(`Could not read ${FILE}: ${err.message}`);
      return false;
    }
  }

  save() {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = FILE + '.tmp';
    fs.writeFileSync(tmp, zlib.gzipSync(JSON.stringify({ builtAt: this.builtAt, disks: this.disks })));
    fs.renameSync(tmp, FILE);
  }

  // Crawl every disk, one at a time per server. Unreadable folders keep their previous files.
  refresh(log = console.log, crawl = crawlDisk) {
    if (this.refreshing) return this.refreshing;
    this.refreshing = (async () => {
      const started = Date.now();
      log(`Indexing ${DISKS.length} ICC disks...`);
      let failedDisks = 0;
      const perHost = [...new Set(DISKS.map((d) => d.host))].map(async (host) => {
        for (const disk of DISKS.filter((d) => d.host === host)) {
          const prev = this.disks[disk.id] || { files: [], builtAt: 0 };
          const { files, failed } = await crawl(disk, prev.files);
          const unreachable = failed.some((f) => f.path === disk.root);
          if (failed.length) failedDisks++;
          this.disks[disk.id] = {
            files,
            builtAt: unreachable ? prev.builtAt : Date.now(),
            ...(failed.length && { error: `${failed.length} folder(s) unreadable, first: ${decodeURIComponent(failed[0].path)} (${failed[0].error})` }),
          };
          log(`  ${disk.id}: ${files.length} videos${failed.length ? `, ${this.disks[disk.id].error}; kept previous entries` : ''}`);
        }
      });
      await Promise.all(perHost);
      if (DISKS.every((d) => !this.disks[d.id].files.length)) throw new Error('no ICC disk could be read. Are you on an ICC connection?');
      // Offline: keep the old date so the index is not reported as fresh.
      if (DISKS.some((d) => this.disks[d.id].builtAt >= started)) this.builtAt = Date.now();
      this.reindex();
      this.save();
      log(`Index ready: ${this.size} titles in ${((Date.now() - started) / 1000).toFixed(0)}s${failedDisks ? `, ${failedDisks} disk(s) had problems` : ''}`);
    })().finally(() => {
      this.refreshing = null;
    });
    return this.refreshing;
  }
}

module.exports = { Store, sectionById };
