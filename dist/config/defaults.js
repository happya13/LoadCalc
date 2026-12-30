'use strict';
// These values apply to new items only. Imported projects and samples keep their inputs.
globalThis.LoadCalcSettings.defaults = {
  project: {
    duty: 'general',
    targetLoad: 100,
    voltageDip: null,
    // phases: 3, voltage: 400, frequency: 50, altitude: 100, temperature: 40,
  },
  equipment: {
    // motor: { kw: 15, pf: 0.85, efficiency: 92 },
  },
  motorStart: 'direct',
  demand: 100,
};
