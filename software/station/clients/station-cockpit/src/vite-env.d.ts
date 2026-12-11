/// <reference types="vite/client" />

/** Set at build time: what the console was built from (`scripts/build-stamp.mjs`), or null; read it through `stampOf`. */
// oxlint-disable-next-line no-underscore-dangle
declare const __COCKPIT_BUILD__: unknown;
