(function (root, edition) {
  if (typeof module === 'object' && module.exports) module.exports = edition;
  else root.LoadCalcEdition = edition;
})(
  globalThis,
  Object.freeze({
    name: 'LoadCalc',
    devices: [],
    storagePrefix: 'loadcalc',
    legacyStoragePrefix: 'genset-demo',
  }),
);
