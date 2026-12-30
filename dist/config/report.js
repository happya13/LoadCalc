'use strict';

// Print settings do not change calculations or the interactive results page.
globalThis.LoadCalcSettings.report = {
  defaultFormat: 'standard', // 'standard' or 'full'
  preparedBy: '',           // Leave blank for a handwritten signature.
  reviewedBy: '',
  sections: {
    distribution: true,
    starting: true,
    composition: true,
    phases: true,
    ranges: true,
    sensitivity: true,
    schedule: true,
    review: true,
    basis: true,
    signOff: true,
  },
};
