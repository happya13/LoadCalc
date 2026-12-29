'use strict';
importScripts('network.js', 'electrical.js', 'review.js', 'time-series.js', 'motor-model.js', 'engine.js');
self.onmessage = ({ data: { project, config } }) => {
  try {
    const simulation = LoadCalcTimeSeries.simulate(project, config);
    self.postMessage({ simulation });
  } catch (error) {
    self.postMessage({ error: { code: error.code, message: error.message } });
  }
};
