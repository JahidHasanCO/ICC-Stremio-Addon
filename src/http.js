'use strict';

// The request handler: install page plus the addon's own routes.

const { getRouter } = require('stremio-addon-sdk');
const { createAddon } = require('./addon');
const { renderLanding } = require('./landing');
const cinemeta = require('./cinemeta');
const { withOrigin } = require('./origin');
const { PUBLIC_URL } = require('./config');

function originOf(req) {
  if (PUBLIC_URL) return PUBLIC_URL;
  const proto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost').split(',')[0].trim();
  return `${proto}://${host}`;
}

// ICC has no artwork: send Stremio to the poster Cinemeta has for the title.
async function poster(store, id, res) {
  const item = store.get(id);
  const meta = item && (await cinemeta.lookup(item, { full: false }));
  if (meta && meta.poster) {
    res.statusCode = 302;
    res.setHeader('Location', meta.poster);
    res.setHeader('Cache-Control', 'public, max-age=86400');
  } else {
    res.statusCode = 404;
    res.setHeader('Cache-Control', 'public, max-age=600');
  }
  res.end();
}

function createHandler(store) {
  const addon = createAddon(store);
  const router = getRouter(addon);

  return (req, res) => {
    const path = req.url.split('?')[0];
    if (path === '/' || path === '/configure') {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      // Beamup's Cloudflare turns any max-age into 4 hours, which would hide new deploys.
      res.setHeader('Cache-Control', 'no-store');
      res.end(renderLanding({ manifest: addon.manifest, store, origin: originOf(req) }));
      return;
    }

    // Same for the manifest: a cached copy would hide new catalogs for hours.
    if (path === '/manifest.json') res.setHeader('Cache-Control', 'no-store');

    // Let a CDN (Cloudflare on Beamup) cache whatever the addon marks cacheable.
    const setHeader = res.setHeader.bind(res);
    res.setHeader = (name, value) => {
      const m = /^cache-control$/i.test(name) && /max-age=(\d+)/.exec(String(value));
      if (m) setHeader('CDN-Cache-Control', `max-age=${m[1]}`);
      return setHeader(name, value);
    };

    const image = path.match(/^\/poster\/([\w-]+)\.jpg$/);
    if (image) return void poster(store, image[1], res);

    withOrigin(originOf(req), () => router(req, res, () => {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ err: 'not found' }));
    }));
  };
}

module.exports = { createHandler };
