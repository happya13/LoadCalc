// Trusted deployment code, shared by the page, calculation workers and Node.
// Define pure rules here. Do not rely on the DOM, storage or project-supplied scripts.
(function (root) {
  'use strict';
  const methods = {
    // Example: uncomment to add a non-equipment row with a fixed 7 kW demand.
    // fixed7: {
    //   equipment: false,
    //   keys: [],
    //   display: {
    //     name: ['Fixed 7 kW', '固定 7 kW'],
    //     hint: ['Enter the row power factor.', '填写本行功率因数。'],
    //     formula: ['P = 7 kW', 'P = 7 kW'],
    //   },
    //   basis: () => '7 kW',
    //   calculate: () => ({ p: 7 }),
    // },
  };
  if (typeof module === 'object' && module.exports) module.exports = methods;
  else root.LoadCalcMethods = methods;
})(globalThis);
