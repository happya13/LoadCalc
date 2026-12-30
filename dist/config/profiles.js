'use strict';
// Each profile starts with the full feature set. List only the differences.
globalThis.LoadCalcSettings.profiles = {
  full: {},
  lite: {
    distribution: false,
    sequencing: false,
    motorCalculation: false,
    simulation: false,
    analysis: false,
    templates: false,
    reporting: false,
    editionDevices: false,
  },
  electrical: { simulation: false, editionDevices: false },
  generator: { simulation: false, editionDevices: false },
  energy: { sequencing: false, editionDevices: false },
};
