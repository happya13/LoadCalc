'use strict';
// Electrical power is in kW / kvar / kVA. RMS currents use the nominal supply voltage.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LoadCalcElectrical = factory();
})(globalThis, function () {
  const secondStage = ['secondAmps', 'secondPf', 'secondSeconds'];
  const timing = ['startDelay', 'startSeconds', ...secondStage];
  const extra = Object.freeze(['phase', 'zone', 'itemCode', 'thdi', 'pfBasis', ...timing]);
  const advanced = (l) => extra.some((k) => l?.[k] !== undefined);
  const motor = (l) =>
    l.method !== 'area' && (l.type === 'motor' || (l.type === 'custom' && l.behavior === 'motor'));
  const code = (s) => s.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
  function validate(l, { fail, validateField, text }) {
    for (const k of ['zone', 'itemCode']) if (l[k] !== undefined) text(l[k], k, 60);
    if (l.phase !== undefined && !['L1', 'L2', 'L3'].includes(l.phase)) fail('choice', 'phase');
    if (l.thdi !== undefined) validateField(l, 'thdi');
    if (l.pfBasis !== undefined && (!['true', 'displacement'].includes(l.pfBasis) || l.thdi === undefined))
      fail('choice', 'pfBasis');
    if (displacement(l) > 1 + 1e-12) fail('inconsistent', 'thdi');
    if (timing.some((k) => l[k] !== undefined)) {
      if (!motor(l)) fail('choice', 'startSeconds');
      validateField(l, 'startSeconds');
      if (l.startDelay !== undefined) validateField(l, 'startDelay');
      if (secondStage.some((k) => l[k] !== undefined)) for (const k of secondStage) validateField(l, k);
    }
  }
  const distortion = (l) => Math.hypot(1, (l.thdi ?? 0) / 100);
  const displacement = (l) => (l.pfBasis === 'true' ? l.pf * distortion(l) : l.pf);
  const voltage = (supply, l) =>
    supply.phases === 1
      ? supply.voltage
      : l.phase
        ? supply.voltage / Math.sqrt(3)
        : supply.voltage * Math.sqrt(3);
  const blank = (n) => Array.from({ length: n }, () => ({ p: 0, q: 0, h: 0 }));
  function add(lines, l, p, q, h = 0, sign = 1) {
    const index = l.phase ? Number(l.phase[1]) - 1 : -1;
    const scale = sign / (index < 0 ? lines.length : 1);
    for (let i = 0; i < lines.length; i++) {
      if (index >= 0 && i !== index) continue;
      const v = lines[i];
      v.p += p * scale;
      v.q += q * scale;
      v.h += h * scale;
    }
  }
  function metrics(lines, supply) {
    const volts = supply.voltage / Math.sqrt(supply.phases);
    let p = 0,
      q = 0,
      s = 0,
      rx = 0,
      iy = 0,
      base = 0;
    const phases = lines.map((v, i) => {
      const a = (-i * 2 * Math.PI) / 3;
      const fundamental = Math.hypot(v.p, v.q),
        va = Math.hypot(fundamental, v.h);
      p += v.p;
      q += v.q;
      s += va;
      base += fundamental;
      rx += v.p * Math.cos(a) + v.q * Math.sin(a);
      iy += v.p * Math.sin(a) - v.q * Math.cos(a);
      return {
        ...v,
        name: 'L' + (i + 1),
        s: va,
        amps: (va * 1000) / volts,
        baseA: (fundamental * 1000) / volts,
        harmonicA: (v.h * 1000) / volts,
        thdi: fundamental ? (v.h * 100) / fundamental : 0,
      };
    });
    const mean = (s * 1000) / volts / lines.length,
      amps = Math.max(...phases.map((v) => v.amps));
    const imbalance = mean ? (Math.max(...phases.map((v) => Math.abs(v.amps - mean))) * 100) / mean : 0;
    return {
      p,
      q,
      s,
      base,
      amps,
      phases,
      mean,
      imbalance,
      neutral: lines.length === 3 ? (Math.hypot(rx, iy) * 1000) / volts : null,
    };
  }
  // Magnitudes add within each phase as a conservative envelope when the harmonic spectrum is unknown.
  function running(rows, supply) {
    const lines = blank(supply.phases);
    for (const r of rows) {
      const { p, q } = r;
      add(lines, r.load, p, q, (Math.hypot(p, q) * (r.load.thdi ?? 0)) / 100);
    }
    return metrics(lines, supply);
  }
  function stage(r, supply) {
    const l = r.load;
    const s = (voltage(supply, l) * l.secondAmps * l.qty) / 1000;
    return [s * l.secondPf, s * Math.sqrt(1 - l.secondPf ** 2), 0];
  }
  function simulate(rows, supply, withNames, together, trial = false) {
    const operating = blank(supply.phases);
    const byStep = new Map();
    for (const r of rows) {
      const step = together ? 1 : r.load.step;
      if (!byStep.has(step)) byStep.set(step, []);
      byStep.get(step).push(r);
    }
    const steps = [];
    let final = metrics(operating, supply),
      peakS = 0;
    for (const step of [...byStep.keys()].sort((a, b) => a - b)) {
      const entries = byStep.get(step),
        before = final,
        events = new Map();
      const lines = operating.map((x) => ({ ...x }));
      let timed = false,
        addP = 0;
      function event(seconds, row, from, to, label) {
        // Quantize times only to align equivalent decimal boundaries.
        const t = +seconds.toFixed(9);
        if (!events.has(t)) events.set(t, []);
        events.get(t).push({ row, from, to, label });
      }
      for (const r of entries) {
        const l = r.load,
          normal = [r.p, r.q, r.h],
          start = [r.startP, r.startQ, 0];
        add(operating, l, ...normal);
        addP += r.p;
        const delay = together ? 0 : (l.startDelay ?? 0);
        event(delay, r, null, r.start ? start : normal, r.start ? 1 : 0);
        if (l.startSeconds !== undefined) {
          timed = true;
          const end = delay + l.startSeconds;
          if (l.secondSeconds !== undefined) {
            const second = stage(r, supply);
            event(end, r, start, second, 2);
            event(end + l.secondSeconds, r, second, normal, 0);
          } else event(end, r, start, normal, 0);
        }
      }
      const timeline = [],
        active = new Map();
      const times = [...events.keys()].sort((a, b) => a - b);
      for (const [index, t] of times.entries()) {
        for (const e of events.get(t)) {
          if (e.from) add(lines, e.row.load, ...e.from, -1);
          add(lines, e.row.load, ...e.to);
          if (withNames) {
            if (e.label) active.set(e.row, e.label);
            else active.delete(e.row);
          }
        }
        // The last transition to steady state belongs in the running column.
        if (index > 0 && index === times.length - 1 && events.get(t).every((e) => e.from && e.label === 0))
          break;
        if (trial) {
          // Keep the same event boundaries, but only project the transient kVA.
          let s = 0;
          for (const v of lines) s += Math.hypot(Math.hypot(v.p, v.q), v.h);
          peakS = Math.max(peakS, s);
          continue;
        }
        const m = metrics(lines, supply);
        timeline.push({
          time: t,
          end: times[index + 1] ?? null,
          p: m.p,
          s: m.s,
          amps: m.amps,
          currents: m.phases.map((v) => v.amps),
          motors:
            timed && withNames ? [...active].map(([r, n]) => r.load.name + (n === 2 ? ' (2)' : '')) : [],
        });
      }
      if (trial) continue;
      final = metrics(operating, supply);
      const peak = timeline.reduce((a, b) => (a.s >= b.s ? a : b));
      const maxP = Math.max(...timeline.map((v) => v.p));
      steps.push({
        step,
        names: entries.map((r) => r.load.name),
        beforeP: before.p,
        beforeS: before.s,
        addP,
        startP: maxP - before.p,
        runP: final.p,
        runS: final.s,
        transientP: peak.p,
        transientS: peak.s,
        transientA: peak.amps,
        maxP,
        maxA: Math.max(...timeline.map((v) => v.amps)),
        peakTime: peak.time,
        timed,
        timeline,
      });
    }
    if (trial) {
      const { p: runP, s: runS, amps: runA } = metrics(operating, supply);
      return { runP, runS, runA, peakS };
    }
    const peak = steps.reduce((a, b) => (!a || b.transientS > a.transientS ? b : a), null);
    return { steps, final, peak };
  }
  function sequence(rows, supply, withNames = true) {
    const scheduled = simulate(rows, supply, withNames, false);
    // The reference starts every row at t=0, retaining all stage transitions.
    // Maximum current and maximum kVA can occur at different times.
    const reference =
      scheduled.steps.length > 1 || rows.some((r) => r.load.startDelay)
        ? simulate(rows, supply, false, true)
        : scheduled;
    return {
      ...scheduled,
      simultaneous: { s: reference.peak?.transientS ?? 0, amps: reference.peak?.maxA ?? 0 },
    };
  }
  const trialMetrics = (rows, supply) => simulate(rows, supply, false, false, true);
  return {
    extra,
    advanced,
    motor,
    code,
    validate,
    distortion,
    displacement,
    voltage,
    blank,
    add,
    metrics,
    running,
    sequence,
    trialMetrics,
  };
});
