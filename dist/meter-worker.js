'use strict';
importScripts('measurements.js', 'meter-jobs.js');
self.onmessage = ({ data }) => {
  try {
    data.simulation.bins = meterTransfer.unpackBins(data.simulation.bins);
    if (data.comparison) data.comparison.rows = meterTransfer.unpackRows(data.comparison.rows);
    const value = LoadCalcMeterJobs.calculate(data);
    if (data.operation === 'compare') {
      value.rows = meterTransfer.packRows(value.rows);
      self.postMessage({ value }, [value.rows.buffer]);
    } else {
      self.postMessage({ value });
    }
  } catch (error) {
    self.postMessage({ error: { code: error.code || 'meterFailure', line: error.line } });
  }
};
