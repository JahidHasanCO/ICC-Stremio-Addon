'use strict';

// The address the current request came in on. The SDK's handlers don't see the
// request, but poster links in their answers must point back to this addon.

const { AsyncLocalStorage } = require('node:async_hooks');

const als = new AsyncLocalStorage();

module.exports = {
  withOrigin: (origin, fn) => als.run(origin, fn),
  origin: () => als.getStore() || '',
};
