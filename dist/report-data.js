// Shared numerical report model. No DOM, localized text, rounding or HTML.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./engine.js'));
  else root.LoadCalcReportData = factory(root.LoadCalc);
})(globalThis, function withEngine(E) {
  'use strict';
  const required = ['normalize', 'calculate', 'matchRows', 'summarize', 'audit', 'projectRanges'];
  if (!required.every((name) => typeof E?.[name] === 'function') || !Number.isInteger(E?.limits?.steps))
    throw new TypeError('Expected a LoadCalc engine.');
  const units = Object.freeze({
    runP: 'kW',
    runQ: 'kvar',
    runS: 'kVA',
    runA: 'A',
    peakP: 'kW',
    peakS: 'kVA',
    peakA: 'A',
  });
  function maxima(comparison) {
    const result = {};
    for (const key of ['runP', 'runS', 'runA', 'peakP', 'peakS']) {
      const value = Math.max(...comparison.map((mode) => mode[key]));
      // Grouping the same loads in a different order can change the last few bits.
      const tolerance = 1e-12 * Math.max(1, Math.abs(value));
      const modes = comparison
        .filter((mode) => Math.abs(mode[key] - value) <= tolerance)
        .map(({ id, scenario }) => ({ id, scenario }));
      result[key] = { value, modes, unit: units[key] };
    }
    return result;
  }
  function phaseSummary(r) {
    const known = r.rows.filter(({ load }) => load.thdi !== undefined);
    const phases = r.phaseData.phases.map((v, i) => ({
      ...v,
      hasTHDi: known.some(({ load }) => !load.phase || load.phase === v.name),
      peakA: Math.max(0, ...r.steps.flatMap((step) => step.timeline.map((t) => t.currents[i]))),
    }));
    return {
      phases,
      assigned: r.rows.some(({ load }) => load.phase),
      splitEvenly: phases.length === 3 && r.rows.some(({ load }) => !load.phase),
      thdiCount: known.length,
      high: phases.reduce((a, b) => (a.amps >= b.amps ? a : b)),
      low: phases.reduce((a, b) => (a.amps <= b.amps ? a : b)),
    };
  }
  function peakInterval(step) {
    if (!step) return null;
    const t = step.timeline.find((v) => v.time === step.peakTime);
    return {
      step: step.step,
      timed: step.timed,
      time: t.time,
      end: t.end,
      names: [...(t.motors.length ? t.motors : step.names)],
      overlap: t.motors.length > 1,
    };
  }
  function build(project, result) {
    project = E.normalize(project);
    result ??= E.calculate(project);
    const entries = E.matchRows(project, result);
    const active = entries.filter((entry) => entry.row).map((entry) => entry.row);
    const ordered = { ...result, rows: active };
    const phase = phaseSummary(ordered);
    const schedule = entries.sort(
      (a, b) => (a.load.step ?? E.limits.steps + 1) - (b.load.step ?? E.limits.steps + 1),
    );
    return {
      modeId: result.modeId,
      result,
      units,
      statistics: E.summarize(ordered),
      maxima: maxima(result.comparison),
      peak: peakInterval(result.peak),
      phase,
      assumptions: {
        methods: [...new Set(active.map((row) => row.load.motorPoint ? 'motorPoint' : row.method))],
        balancedLoadIds: phase.splitEvenly ? active.filter((r) => !r.load.phase).map((r) => r.load.id) : [],
        missingThdiIds: active.filter((r) => r.load.thdi === undefined).map((r) => r.load.id),
        fallbackNodeIds: result.levels.filter((g) => g.util?.fallback).map((g) => g.id),
        nominalVoltage: result.supply.voltage,
      },
      review: E.audit(project, ordered),
      inputRanges: E.projectRanges(project, ordered),
      schedule,
      rows: schedule.filter((entry) => entry.row).map((entry) => entry.row),
      loads: schedule.map((entry) => entry.load),
    };
  }
  return { build, withEngine };
});
