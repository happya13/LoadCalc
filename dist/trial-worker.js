'use strict';
importScripts('engine-runtime.js');
LoadCalcRuntime.listen((engine, project) => {
  // Only the selected mode contributes to sensitivity.
  const net = project.network;
  if (net?.cases.length)
    project = { ...project, network: { ...net, cases: net.cases.filter((c) => c.id === net.active) } };
  return engine.sensitivity(project).slice(0, 8);
});
