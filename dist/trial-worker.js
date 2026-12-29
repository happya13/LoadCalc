'use strict';
importScripts('network.js', 'electrical.js', 'review.js', 'time-series.js', 'motor-model.js', 'engine.js');
self.onmessage = ({ data: project }) => {
  // Only the selected mode contributes to sensitivity.
  const net = project.network;
  if (net?.cases.length) net.cases = net.cases.filter((c) => c.id === net.active);
  const result = LoadCalc.calculate(project);
  self.postMessage(LoadCalc.sensitivity(project, result).slice(0, 8));
};
