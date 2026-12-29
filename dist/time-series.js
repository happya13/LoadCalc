// Operating profiles use total electrical input per load row. All times are integer seconds.
(function (root, factory) {
  // Project imports can validate profiles before the rest of the engine is initialized.
  if (typeof module === 'object' && module.exports) module.exports = factory(() => require('./engine.js'));
  else root.LoadCalcTimeSeries = factory(() => root.LoadCalc);
})(globalThis, function (getEngine) {
  'use strict';
  const limits = Object.freeze({ seconds: 31536000, bins: 100000, states: 32, events: 500000, kw: 1e9 });
  const record = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
  const singleLine = (value, max) =>
    typeof value === 'string' && value.trim().length > 0 && value.length <= max && !/[\r\n\0]/.test(value);
  const validPower = (value) => Number.isFinite(value) && value >= 0;
  const secondsIn = (value, min = 1, max = limits.seconds) =>
    Number.isInteger(value) && value >= min && value <= max;
  function check(valid, code, message) {
    if (!valid) throw Object.assign(new Error(message), { code });
  }
  function cleanState(state) {
    check(record(state), 'timeStates', 'Invalid operating state.');
    const { name, seconds, kw, pf } = state;
    check(singleLine(name, 60), 'timeName', 'Enter a state name of 1–60 characters.');
    check(secondsIn(seconds), 'timeSeconds', 'State duration must be 1–31536000 whole seconds.');
    check(validPower(kw) && kw <= limits.kw, 'timeKw', 'Input must be 0–1000000000 kW.');
    check(Number.isFinite(pf) && pf >= 0.1 && pf <= 1, 'timePf', 'Displacement PF must be 0.1–1.');
    return { name: name.trim(), seconds, kw, pf };
  }
  function normalize(config, project) {
    check(record(config) && Array.isArray(project?.loads), 'timeConfig', 'Invalid simulation settings.');
    const { duration, interval, profiles } = config;
    check(secondsIn(duration), 'timeDuration', 'Duration must be 1–31536000 whole seconds.');
    check(secondsIn(interval, 1, duration), 'timeInterval', 'Choose a whole-second interval within the run.');
    check(Math.ceil(duration / interval) <= limits.bins, 'timeBins', 'Use at most 100000 intervals.');
    check(
      Array.isArray(profiles) && profiles.length <= project.loads.length,
      'timeProfiles',
      'Provide at most one profile per load.',
    );
    const idCounts = new Map();
    for (const load of project.loads) {
      const id = load?.id;
      idCounts.set(id, (idCounts.get(id) ?? 0) + 1);
    }
    const seen = new Set();
    const clean = Array.from(profiles, (profile) => {
      check(record(profile), 'timeProfiles', 'Invalid load profile.');
      const { id, offset, states } = profile;
      check(
        singleLine(id, 256) && idCounts.get(id) === 1,
        'timeLoad',
        'Each profile must identify exactly one load.',
      );
      check(!seen.has(id), 'timeDuplicate', 'Duplicate load profile.');
      seen.add(id);
      check(secondsIn(offset, 0), 'timeOffset', 'Start offset must be 0–31536000 whole seconds.');
      check(
        Array.isArray(states) && states.length >= 1 && states.length <= limits.states,
        'timeStates',
        'Use 1–32 states per profile.',
      );
      return { id, offset, states: Array.from(states, cleanState) };
    });
    return { duration, interval, profiles: clean };
  }

  // Count state entries in [offset, duration) without expanding repeated cycles.
  function entries(profile, duration) {
    const span = duration - profile.offset;
    if (span <= 0) return 0;
    const states = profile.states;
    if (states.length === 1) return 1;
    const period = states.reduce((sum, s) => sum + s.seconds, 0);
    let count = Math.floor(span / period) * states.length;
    let rest = span % period;
    for (const s of states) {
      if (rest === 0) break;
      count++;
      rest = Math.max(0, rest - s.seconds);
    }
    return count;
  }

  // Each branch stores its next transition and phase sums. Updating affected branches only
  // avoids scanning all loads per event and avoids drift from repeatedly subtracting states.
  function merge(node) {
    const { left, right, lines } = node;
    node.next = Math.min(left.next, right.next);
    for (let i = 0; i < lines.length; i++) {
      const a = left.lines[i],
        b = right.lines[i];
      lines[i].p = a.p + b.p;
      lines[i].q = a.q + b.q;
      lines[i].h = a.h + b.h;
    }
    return node;
  }
  function buildTree(rows, profiles, duration, phases, electrical) {
    const steady = electrical.blank(phases);
    const leaves = [{ lines: steady, next: Infinity }];
    let count = 0;
    for (const { load, p, q, h } of rows) {
      const profile = profiles.get(load.id);
      if (!profile) {
        check([p, q, h].every(validPower), 'timePower', 'Invalid steady power. Recalculate the project.');
        electrical.add(steady, load, p, q, h);
        continue;
      }
      if (profile.offset >= duration) continue;
      count += entries(profile, duration);
      check(count <= limits.events, 'timeEvents', 'Limit the run to 500000 state entries.');
      const states = profile.states.map(({ seconds, kw, pf }) => {
        const lines = electrical.blank(phases);
        const kvar = kw * Math.tan(Math.acos(pf));
        electrical.add(lines, load, kw, kvar, (Math.hypot(kw, kvar) * (load.thdi ?? 0)) / 100);
        return { seconds, lines };
      });
      leaves.push({ lines: electrical.blank(phases), next: profile.offset, states, index: 0 });
    }
    function branch(from, to) {
      if (to === from + 1) return leaves[from];
      const mid = Math.floor((from + to) / 2);
      return merge({ lines: electrical.blank(phases), left: branch(from, mid), right: branch(mid, to) });
    }
    return branch(0, leaves.length);
  }
  function advance(node, time) {
    if (node.next !== time) return;
    if (node.states) {
      const state = node.states[node.index];
      node.lines = state.lines;
      node.index = (node.index + 1) % node.states.length;
      node.next = node.states.length === 1 ? Infinity : time + state.seconds;
    } else {
      advance(node.left, time);
      advance(node.right, time);
      merge(node);
    }
  }

  // Neumaier compensation retains small contributions alongside much larger ones.
  class CompensatedSum {
    constructor() {
      this.sum = 0;
      this.correction = 0;
    }
    add(x) {
      const s = this.sum;
      const next = s + x;
      this.correction += Math.abs(s) >= Math.abs(x) ? s - next + x : x - next + s;
      this.sum = next;
    }
    addSpan(power, seconds) {
      if (seconds === 1) return this.add(power);
      // Dekker split: both parts fit in 27 bits. Multiplication by a duration
      // (at most 25 bits) is exact, even when power * seconds would round.
      const scaled = (2 ** 27 + 1) * power;
      const high = scaled - (scaled - power);
      this.add(high * seconds);
      this.add((power - high) * seconds);
    }
    get value() {
      return this.sum + this.correction;
    }
  }

  function activeRows(engine, project, result) {
    if (result == null) return engine.calculate(project).rows;
    return engine.matchRows(project, result)
      .filter(({ row }) => row)
      .map(({ load, row }) => ({ load, p: row.p, q: row.q, h: row.h }));
  }
  function run(engine, rawProject, config, result) {
    const project = engine.normalize(rawProject);
    // Migration can replace missing or duplicate IDs. Bind external profiles to the original IDs.
    const settings = normalize(config, rawProject);
    const rows = activeRows(engine, project, result);
    const byId = new Map(settings.profiles.map((profile) => [profile.id, profile]));
    const tree = buildTree(rows, byId, settings.duration, project.phases, engine.electrical);
    return integrate(tree, engine.electrical, project, settings);
  }

  // Keep the earliest time when only summation roundoff separates two instantaneous peaks.
  const higher = (x, best) => x - best > 1e-12 * Math.max(x, best);
  function integrate(tree, electrical, project, { duration, interval }) {
    const bins = [];
    const total = new CompensatedSum();
    let peakKw = 0,
      peakAt = 0,
      peakKva = 0,
      peakKvaAt = 0,
      peakA = 0,
      peakAAt = 0;
    let maxDemandKw = 0,
      demandAt = 0,
      time = 0,
      metrics;
    for (let start = 0; start < duration; start += interval) {
      const end = Math.min(start + interval, duration);
      const real = new CompensatedSum();
      const reactive = new CompensatedSum();
      let pSince = start,
        qSince = start,
        peak = 0;
      while (time < end) {
        if (!metrics || tree.next === time) {
          // All transitions at this boundary take effect before measuring the next span.
          advance(tree, time);
          const next = electrical.metrics(tree.lines, project);
          // Integrate each constant span once. P and Q can change independently.
          if (time > start && next.p !== metrics.p) {
            real.addSpan(metrics.p, time - pSince);
            pSince = time;
          }
          if (time > start && next.q !== metrics.q) {
            reactive.addSpan(metrics.q, time - qSince);
            qSince = time;
          }
          metrics = next;
          if (higher(metrics.p, peakKw)) peakAt = time;
          if (higher(metrics.s, peakKva)) peakKvaAt = time;
          if (higher(metrics.amps, peakA)) peakAAt = time;
          peakKw = Math.max(peakKw, metrics.p);
          peakKva = Math.max(peakKva, metrics.s);
          peakA = Math.max(peakA, metrics.amps);
        }
        peak = Math.max(peak, metrics.p);
        time = Math.min(tree.next, end);
      }
      real.addSpan(metrics.p, end - pSince);
      reactive.addSpan(metrics.q, end - qSince);
      total.add(real.sum);
      total.add(real.correction);
      const width = end - start;
      // Avoid a multiply/divide round trip for flat windows and bound final rounding by the peak.
      const kw = pSince === start ? metrics.p : Math.min(peak, real.value / width);
      const kvar = qSince === start ? metrics.q : reactive.value / width;
      check(
        [kw, kvar, total.value, peakKva, peakA].every(Number.isFinite),
        'numericRange',
        'The simulated load or energy exceeds the numeric range.',
      );
      bins.push({ start, end, kw, kvar, peakKw: peak });
      // Select the first complete window attaining the reported maximum, without a tolerance.
      if (width === interval && kw > maxDemandKw) {
        maxDemandKw = kw;
        demandAt = start;
      }
    }
    return {
      duration,
      interval,
      energyKwh: total.value / 3600,
      averageKw: total.value / duration,
      peakKw,
      peakAt,
      peakKva,
      peakKvaAt,
      peakA,
      peakAAt,
      maxDemandKw,
      demandAt,
      bins,
    };
  }

  // Bind custom load methods without replacing the built-in engine in other callers.
  // Reuse a previously calculated result only within the same engine instance.
  function withEngine(engine) {
    if (
      typeof engine?.normalize !== 'function' ||
      typeof engine.calculate !== 'function' ||
      typeof engine.matchRows !== 'function' ||
      !['blank', 'add', 'metrics'].every((key) => typeof engine.electrical?.[key] === 'function')
    )
      throw new TypeError('Expected a LoadCalc engine.');
    return { normalize, simulate: run.bind(null, engine), limits };
  }
  const simulate = (project, config, result) => run(getEngine(), project, config, result);
  return { normalize, simulate, limits, withEngine };
});
