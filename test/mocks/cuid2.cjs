// test/mocks/cuid2.cjs
//
// CommonJS shim for @paralleldrive/cuid2, which ships ESM-only ("type":
// "module", no CJS export). Jest's CJS/ts-jest pipeline doesn't transform
// node_modules, so any suite that transitively imports auth.service.ts or
// media.service.ts fails to load with "Cannot use import statement outside
// a module". This shim is mapped over the package via moduleNameMapper in
// package.json (unit) — keep it in sync if the real API surface grows.
//
// Only createId() is used by src/ today; ids are unique per process so
// jti/token-rotation logic that relies on distinctness still behaves.

let counter = 0;

module.exports = {
  createId: () => `test-cuid-${(++counter).toString(36).padStart(6, '0')}`,
  init: () => ({ counter: 0, fingerprint: '' }),
  getConstants: () => ({ defaultLength: 24 }),
  isCuid: () => true,
};
