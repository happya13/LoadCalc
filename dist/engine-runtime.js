// Install the same trusted method registry before any adapter captures the engine.
(function (root) {
  'use strict';
  function configure(base, methods) {
    if (!base?.createEngine) throw new Error('LoadCalc engine missing.');
    if (!methods || typeof methods !== 'object' || Array.isArray(methods) ||
        (Object.getPrototypeOf(methods) !== null && Object.getPrototypeOf(methods) !== Object.prototype))
      throw new TypeError('Expected a method registry in config/methods.js.');
    return Object.keys(methods).length ? base.createEngine(methods) : base;
  }

  if (typeof module === 'object' && module.exports) {
    function create(methods) {
      const engine = configure(require('./engine.js'), methods);
      return {
        engine,
        store: require('./project-store.js').withEngine(engine),
        reportData: require('./report-data.js').withEngine(engine),
        timeSeries: require('./time-series.js').withEngine(engine),
      };
    }
    module.exports = { ...create(require('./config/methods.js')), create };
    return;
  }

  const worker = typeof importScripts === 'function';
  try {
    if (worker) {
      // Only these site files may supply executable code. Jobs carry data only.
      importScripts('network.js', 'electrical.js', 'review.js', 'time-series.js',
        'motor-model.js', 'engine/methods.js', 'engine/schedule.js', 'engine/sample.js',
        'engine.js', 'config/methods.js');
    }
    root.LoadCalc = configure(root.LoadCalc, root.LoadCalcMethods);
    root.LoadCalcRuntime = { engine: root.LoadCalc };
  } catch (error) {
    root.LoadCalcRuntime = { error };
  }

  if (worker) {
    root.LoadCalcRuntime.listen = (run) => {
      const { engine, error } = root.LoadCalcRuntime;
      self.onmessage = ({ data }) => {
        try {
          if (!engine) throw error;
          self.postMessage(run(engine, data));
        } catch (failure) {
          const code = !engine || failure?.field === 'method' ? 'methodConfig' : failure?.code || 'calculationFailed';
          self.postMessage({ error: { code, message: failure?.message || code } });
        }
      };
    };
  }
})(globalThis);
