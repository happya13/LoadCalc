'use strict';
importScripts('engine-runtime.js');
LoadCalcRuntime.listen((engine, { project, config }) => ({
  simulation: LoadCalcTimeSeries.withEngine(engine).simulate(project, config),
}));
