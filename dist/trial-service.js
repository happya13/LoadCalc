// A single cache entry for the current input snapshot, including the active mode.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LoadCalcTrials = factory();
})(globalThis, function () {
  'use strict';
  const backgroundThreshold = 25;
  function validTrials(rows) {
    if (!Array.isArray(rows) || rows.length > 8) return false;
    for (const row of rows) {
      if (typeof row?.name !== 'string' || typeof row.key !== 'string' ||
          ![row.base, row.value, row.impact].every(Number.isFinite) || row.impact < 0 ||
          !Number.isInteger(row.impactIndex) || row.impactIndex < 0 || row.impactIndex > 3 ||
          !Array.isArray(row.changes) || row.changes.length !== 4 ||
          !Array.from(row.changes).every(Number.isFinite)) return false;
    }
    return true;
  }
  function create(engine, ready, spawn = () => new Worker('trial-worker.js'), timeoutMs = 15000) {
    let key, values, worker, timer, error = null;
    function stop() {
      clearTimeout(timer);
      worker?.terminate();
      worker = null;
    }
    function reset() {
      stop();
      key = values = error = null;
    }
    function get(project, result, immediate = false) {
      const snapshot = JSON.stringify(project);
      if (key !== snapshot) {
        reset();
        key = snapshot;
      }
      if (values) return values;
      // A failed job stays visible until the user retries or changes the inputs.
      if (error) return null;
      if (worker && !immediate) return null;
      function local() {
        stop();
        try {
          const rows = engine.sensitivity(project, result).slice(0, 8);
          if (!validTrials(rows)) throw new Error('Invalid sensitivity result');
          values = rows;
          return values;
        } catch (failure) {
          error = failure || new Error('Sensitivity calculation failed');
          return null;
        }
      }
      // Small jobs finish faster than starting a new browser thread.
      const work = result.rows.length + (project.network?.nodes.length ?? 1) - 1;
      if (immediate || work < backgroundThreshold) return local();
      try {
        const job = spawn();
        worker = job;
        function fallback(event) {
          event?.preventDefault?.();
          if (worker !== job) return;
          local();
          ready(error);
        }
        job.onmessage = ({ data }) => {
          if (worker !== job) return;
          if (data?.error?.code === 'methodConfig') {
            stop();
            error = data.error;
            return ready(error);
          }
          if (!validTrials(data)) return fallback();
          stop();
          values = data;
          ready();
        };
        job.onerror = job.onmessageerror = fallback;
        // A worker can load successfully and still never answer.
        timer = setTimeout(fallback, timeoutMs);
        job.postMessage(project);
        return null;
      } catch {
        return local();
      }
    }
    return { get, reset, get error() { return error; } };
  }
  return { create };
});
