/**
 * Small path helpers shared by the build and its tests.
 *
 * Kept separate from build.mjs because that file runs its whole pipeline at
 * import time, so anything defined inside it is impossible to unit-test.
 */

/**
 * Is this source path inside assets/fonts/?
 *
 * `fs.cp`'s filter callback receives a path built with the platform separator,
 * so matching only on `/` silently stops working on Windows. That bug shipped
 * once: the build copied a full duplicate font set on Windows and then failed
 * its own "no duplicate fonts" assertion.
 */
export const isFontFile = (source) => /[\\/]assets[\\/]fonts[\\/]/.test(source);

/** Is this a hashed, immutable build artefact (e.g. main-FPPAONRI.js)? */
export const isHashedAsset = (path) => /-[A-Z0-9]{8}\.(js|css|woff2)$/i.test(path);