'use strict';
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LoadCalcReview = factory();
})(globalThis, function () {
  function audit(p, r, electrical, methods, methodOf) {
    const isArea = (l) => methods[methodOf(l)].areaEstimate;
    const isEquipment = (l) => methods[methodOf(l)].equipment;
    const issues = [],
      groups = new Map(r.levels.map((g) => [g.id, g]));
    const note = (key, subject, detail = '') => issues.push({ key, subject, detail });
    const buckets = new Map(),
      zones = new Map();
    const collect = (map, key, row) => {
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(row);
    };
    let traced = 0,
      assumed = 0;
    const missing = [];
    for (const row of r.rows) {
      const l = row.load,
        g = groups.get(row.nodeId),
        key = electrical.code(l.name);
      const label = l.name + (l.itemCode ? ' · ' + l.itemCode : '');
      const specification = [
        key,
        row.method,
        l.kw,
        l.qty,
        l.area,
        l.density,
        l.phase,
        l.type,
        l.customType,
        l.behavior,
        l.pf,
        l.pfBasis,
        l.thdi,
        l.efficiency,
        row.operatingPoint?.shaftLoad,
        l.motorPoint?.pointEfficiency,
        l.motorPoint?.ratedPf,
        l.motorPoint?.poles,
        l.motorPoint?.noLoadKw,
        l.demand,
        l.utilization,
        l.maxFactor,
        l.rechargeKw ?? 0,
        l.start,
        l.customStart,
        l.startFactor,
        l.startAmps,
        l.startPf,
        l.startDelay ?? 0,
        l.startSeconds,
        l.secondAmps,
        l.secondPf,
        l.secondSeconds,
      ];
      collect(buckets, JSON.stringify(specification), row);
      if (l.zone) collect(zones, electrical.code(l.zone), row);
      if (l.source || l.references?.length) traced++;
      else missing.push(label);
      if (row.operatingPoint?.method === 'motorMaster') note('motorCurve', label);
      if (row.operatingPoint?.method === 'lossSplit' && row.operatingPoint.shaftLoad > 0) note('motorSplit', label);
      if (row.operatingPoint?.shaftSource === 'current') note('motorCurrent', label);
      if (row.operatingPoint?.shaftSource === 'input') note('motorInverse', label);
      if (row.operatingPoint?.shaftSource === 'slip') note('motorSlip', label);
      if (row.operatingPoint?.warnings.includes('reviewBelowHalf')) note('motorBelowHalf', label);
      if (row.operatingPoint?.warnings.includes('lightLoadEfficiency')) note('lightLoadEfficiency', label);
      if (row.operatingPoint?.warnings.includes('drivenService')) note('drivenService', label);
      if (['unknown', 'estimated'].includes(row.operatingPoint?.drivenEfficiencySource)) note('motorDriven', label);
      const head = row.operatingPoint?.pumpHead;
      if (head?.missing.length || head?.warnings.length) note('pumpReadings', label);
      const flow = row.operatingPoint?.pumpFlow;
      if (flow && flow.confidence !== 'high') note('pumpFlow', label);
      if (row.operatingPoint?.pumpCurve?.mismatch) note('pumpCurve', label);
      if (row.operatingPoint?.ratedClass) note('motorLimit', label, row.operatingPoint.ratedClass);
      if (row.method === 'utilization' && row.checkFactors)
        note('over', label, l.utilization + '% × ' + Number(l.maxFactor.toFixed(5)));
      if (row.start?.factor && l.start !== 'custom') assumed++;
      if (row.start && row.startS + 1e-8 < Math.hypot(row.localP, row.localQ) * electrical.distortion(l))
        note('lowStart', label);
      if ((l.type === 'ups' || l.start === 'vfd') && l.thdi === undefined) note('unknownTHD', label);
      if (l.type === 'ups' && row.rechargeKw > 0 && row.rechargeKw > row.inputKw - row.rechargeKw)
        note('ups', label);
      if (g.pathP < 1 && !l.motorPoint && row.method === 'demand' && l.demand < 100)
        note('demandPath', label, (g.pathP * l.demand).toFixed(2) + '%');
      if (g.pathP < 1 && isArea(l)) note('areaPath', label, (g.pathP * 100).toFixed(2) + '%');
    }
    for (const list of buckets.values())
      if (list.length > 1) note('duplicate', list[0].load.name, '× ' + list.length);
    for (const [zone, list] of zones)
      if (list.length > 1 && list.some((row) => isArea(row.load)))
        note('zone', zone, list.map((row) => row.load.name).join(' / '));
    for (const g of r.levels) {
      if (!g.beforeP) continue;
      const label = g.path.join(' / ');
      if (g.util?.fallback) note('fallback', label);
      if (g.util && g.util.factor * g.util.ku > 100 + 1e-9) note('groupOver', label);
      if ((g.kp < 100 || g.kq < 100 || (g.mode === 'manual' && g.util)) && !g.source) note('noSource', label);
      if ((g.kp < 100 && g.pathP < g.kp / 100 - 1e-10) || (g.kq < 100 && g.pathQ < g.kq / 100 - 1e-10))
        note(
          'stack',
          label,
          'Kp ' + (g.pathP * 100).toFixed(2) + '% · Kq ' + (g.pathQ * 100).toFixed(2) + '%',
        );
      if (g.direct.some(isArea) && g.direct.some(isEquipment) && g.direct.some((l) => !l.zone))
        note('mixed', label);
    }
    for (const s of r.steps)
      if (s.timed && r.rows.some((x) => x.load.step === s.step && x.start && !x.load.startSeconds))
        note('untimed', String(s.step));
    const example = [
      p.name,
      p.network?.parameters.matrix?.source,
      ...r.levels.map((g) => g.source),
      ...r.rows.flatMap((x) => [x.load.source, ...(x.load.references ?? []).map((e) => e.source)]),
    ].some((v) => v && /教学|示例|非规范|demo|example|illustrative/i.test(v));
    const status = !r.rows.length
      ? 'empty'
      : issues.length || example
        ? 'review'
        : missing.length || assumed
          ? 'partial'
          : 'recorded';
    return { issues, traced, assumed, missing, status, example };
  }
  // Relative engineering assumptions, not accuracy guarantees. Unlisted
  // sources have no assigned interval. The process allowance excludes the
  // pump/fan efficiency, which is varied in a separate trial.
  const shaftPct = { torque: 2, slip: 15, input: 10, current: 30 };
  const drivenPct = { manufacturer: 3, estimated: 10 };
  const motorPct = { manufacturer: 1, curve: 3, ratedLimit: 5 };
  const thresholdPct = 15;
  function span(nominal, low, high) {
    if (low === null) return { nominal, low, high, width: null, deviationPct: null, sensitive: false };
    if (nominal === 0) return { nominal, low, high, width: high - low, deviationPct: null, sensitive: false };
    const deviation = Math.max(nominal - low, high - nominal) / nominal * 100;
    // An exactly 15% slip trial can round to 15.00000000000001%.
    const deviationPct = Math.abs(deviation - thresholdPct) <= 32 * Number.EPSILON * 100
      ? thresholdPct : deviation;
    return { nominal, low, high, width: high - low, deviationPct, sensitive: deviationPct > thresholdPct };
  }
  function envelope(nominal, trials, local) {
    const lows = trials.map(t => local ? t.rowLow : t.low);
    const highs = trials.map(t => local ? t.rowHigh : t.high);
    return {
      ...span(nominal, trials.length ? Math.min(...lows) : null, trials.length ? Math.max(...highs) : null),
      limited: trials.some(t => t.limited),
      dominant: highs[0] > lows[0] ? trials[0] : null,
    };
  }
  // Explicit tags only. A citation, numerical match in the library or a
  // phrase such as "not measured" cannot establish a provenance class.
  const grades = new Map([
    ['实测', 'measured'], ['measured', 'measured'], ['厂家', 'manufacturer'], ['manufacturer', 'manufacturer'],
    ['规范', 'standard'], ['规范表值', 'standard'], ['standard', 'standard'],
    ['经验', 'experience'], ['经验值', 'experience'], ['experience', 'experience'],
  ]);
  const buildings = new Map([
    ['办公', 'office'], ['office', 'office'], ['住宅', 'residential'], ['residential', 'residential'],
    ['商业', 'commercial'], ['commercial', 'commercial'], ['工业', 'industrial'], ['industrial', 'industrial'],
  ]);
  const coefficientTags = { demand: 'kd', utilization: 'ku', maxFactor: 'kmax', density: 'density' };
  const coefficientPct = { measured: 5, manufacturer: 5, standard: 10, experience: 20 };
  const variableDensityPct = { ...coefficientPct, standard: 15, experience: 25 };
  function tags(text = '') {
    const value = text.normalize('NFKC').trim().toLowerCase();
    const tagged = [...value.matchAll(/[\[【]([^\]】]+)[\]】]/g)].map(m => m[1].trim());
    return tagged.length ? tagged : [value];
  }
  function unique(values) {
    const set = new Set(values);
    return set.size === 1 ? values[0] : undefined;
  }
  function coefficientBand(item, key) {
    const ref = item.references?.find(e => e.key === key && e.value === item[key]);
    const reference = ref?.source ?? item.source;
    const labels = tags(reference);
    const specific = labels.filter(s => s.split(':', 1)[0].trim() === coefficientTags[key] && s.includes(':'));
    const source = specific.length
      ? unique(specific.map(s => grades.get(s.slice(s.indexOf(':') + 1).trim())))
      : unique(labels.map(s => grades.get(s)).filter(Boolean));
    if (!source) return null;
    if (key !== 'density') return { source, reference, pct: coefficientPct[source] };
    const building = unique([...labels, ...tags(item.source)].map(s => buildings.get(s)).filter(Boolean));
    if (!building) return null;
    const pct = building === 'industrial' || building === 'commercial' ? variableDensityPct : coefficientPct;
    return { source, reference, building, pct: pct[source] };
  }

  // The motor-only API and the whole-project report use the same envelope.
  // A node Kmax is a single input even when it controls multiple loads.
  function inputRanges(result, entries, fields, atShaftInput, electrical, project) {
    const groups = new Map(result.levels.map(g => [g.id, g]));
    const active = entries.filter(e => e.row).sort((a, b) => a.load.step - b.load.step);
    const members = new Map();
    for (const e of entries) {
      if (!project || e.row?.method !== 'utilization') continue;
      if (!members.has(e.nodeId)) members.set(e.nodeId, []);
      members.get(e.nodeId).push(e);
    }
    const rows = [], trials = [];
    const total = result.runP;
    function projectKw(changes) {
      // Reproduce the normal phase and step order. Only changed rows need Kp.
      const lines = electrical.blank(result.supply.phases);
      for (const e of active) {
        const p = changes.has(e) ? changes.get(e) * groups.get(e.nodeId).pathP : e.row.p;
        electrical.add(lines, e.load, p, 0);
      }
      return lines.reduce((sum, line) => sum + line.p, 0);
    }
    function collect(subject, nominal, define) {
      const local = [], missing = [];
      function vary(key, base, band, evaluate, range = fields[key]) {
        if (!band?.pct && !band?.absoluteKpa) {
          missing.push(key);
          return;
        }
        function endpoint(sign) {
          const requested = band.absoluteKpa ? base + sign * band.absoluteKpa : base * (1 + sign * band.pct / 100);
          const bounded = Math.min(range.max, Math.max(range.min, requested));
          const trial = evaluate(bounded);
          const value = trial.value ?? bounded;
          const totalKw = projectKw(trial.changes);
          return { value, low: trial.low ?? trial.kw, high: trial.high ?? trial.kw,
            totalLow: trial.totalLow ?? totalKw, totalHigh: trial.totalHigh ?? totalKw,
            limited: value !== requested, switched: trial.switched };
        }
        const a = endpoint(-1), b = endpoint(1);
        // Efficiency can reverse the endpoints. A table lookup can change
        // other rows, so sort row and mode powers independently.
        local.push({
          ...subject, key, ...band, base, inputLow: a.value, inputHigh: b.value,
          limited: a.limited || b.limited, switched: !!(a.switched || b.switched),
          rowLow: Math.min(a.low, b.low, nominal), rowNominal: nominal, rowHigh: Math.max(a.high, b.high, nominal),
          ...span(total, Math.min(total, a.totalLow, b.totalLow), Math.max(total, a.totalHigh, b.totalHigh)),
        });
      }
      define(vary, missing);
      local.sort((a, b) => (b.rowHigh - b.rowLow) - (a.rowHigh - a.rowLow));
      trials.push(...local);
      rows.push({ ...subject, ...envelope(nominal, local, true), missing, partial: missing.length > 0,
        switched: local.some(t => t.switched) });
    }
    function motor(entry, subject) {
      const { load, row: { operatingPoint: point } } = entry;
      const { shaftSource, shaftLoad, drivenEfficiencySource: driven, pointEfficiency, p } = point;
      if (point.pumpHead?.velocityM != null) subject.velocityUnrated = true;
      collect({ ...subject, shaftSource, reference: load.source }, p, (vary, missing) => {
        if (shaftLoad === 0) {
          missing.push('noLoadKw');
          return;
        }
        function shaft(key, source, base, pct, absoluteKpa) {
          const band = absoluteKpa ? { source, absoluteKpa } : { source, pct };
          if (key === 'flowM3h') {
            band.flowConfidence = point.pumpFlow.confidence;
            const pipes = point.pumpHead?.pumpPressure;
            if (pipes?.inDiameterMm && pipes.inDiameterMm !== pipes.outDiameterMm)
              band.velocityConfidence = point.pumpHead.velocityConfidence;
          }
          vary(key, base, band, value => {
            const trial = atShaftInput(load, point, key, value);
            // The flow band can span multiple curve knots and interior extrema.
            if (trial.low < trial.kw && trial.low < p) trial.totalLow = projectKw(new Map([[entry, trial.low]]));
            if (trial.high > trial.kw && trial.high > p) trial.totalHigh = projectKw(new Map([[entry, trial.high]]));
            return { ...trial, changes: new Map([[entry, trial.kw]]) };
          }, absoluteKpa ? { min: -1e9, max: 1e9 } : fields[key === 'pumpInterpolation' ? 'drivenEfficiency' : key]);
        }
        const processPct = driven === 'manufacturer' || driven === 'measured' ? 10 : 20;
        if (point.pumpFlow) {
          const { source } = point.pumpFlow;
          const pct = { measured: 10, balance: 10, estimated: 20, affinity: 20 }[source];
          if (pct) shaft('flowM3h', source, point.shaftInputs.flowM3h, pct);
          else if (!point.pumpHead) missing.push('flowSource');
        } else shaft('shaftLoad', shaftSource, shaftLoad, driven ? processPct : shaftPct[shaftSource]);
        if (point.pumpHead) {
          const { pumpPressure: readings, missing: gaps } = point.pumpHead;
          missing.push(...gaps);
          for (const side of ['in', 'out']) {
            if (gaps.includes(side + 'Gauge')) continue;
            const delta = readings[side + 'ClassPct'] * readings[side + 'SpanKpa'] / 100;
            shaft(side + 'Gauge', 'gaugeClass', readings[side + 'Kpa'], undefined, delta);
          }
        }
        if (driven) shaft('drivenEfficiency', driven, point.shaftInputs.drivenEfficiency, drivenPct[driven]);
        if (point.pumpCurve?.interpolated) shaft('pumpInterpolation', driven, point.shaftInputs.drivenEfficiency, 5);
        const source = point.ratedClass && point.method === 'motorMaster' ? 'ratedLimit' : point.efficiencySource;
        vary('pointEfficiency', pointEfficiency, { source, pct: motorPct[source] }, value => {
          const kw = point.shaftKw / (value / 100);
          return { kw, changes: new Map([[entry, kw]]) };
        }, point.method === 'direct' ? fields.pointEfficiency : { min: 0, max: 100 });
      });
    }
    function localKw(load) {
      return project.loadPower(load, result.supply).p;
    }
    function groupTrial(group, factor, changed, value) {
      const changes = new Map();
      let kw = 0;
      for (const e of members.get(group.id)) {
        const x = localKw({ ...e.load, utilization: e === changed ? value : e.load.utilization,
          maxFactor: factor ?? e.load.maxFactor });
        changes.set(e, x);
        kw += x;
      }
      return { kw: changed ? changes.get(changed) : kw, changes };
    }
    for (const [index, entry] of entries.entries()) {
      const { load, nodeId, row } = entry;
      if (!row) continue;
      const subject = { subjectType: 'load', subjectId: load.id, name: load.name + ' · #' + (index + 1) };
      if (row.operatingPoint) {
        motor(entry, subject);
        continue;
      }
      if (!project) continue;
      if (!['demand', 'utilization', 'area'].includes(row.method)) {
        // Registered formulas contribute to the nominal total but have no built-in uncertainty band.
        collect({ ...subject, method: row.method }, row.localP, (_, missing) => missing.push('method'));
        continue;
      }
      const group = groups.get(nodeId);
      const util = row.method === 'utilization' ? group.util : null;
      collect({ ...subject, fallback: !!util?.fallback }, row.localP, vary => {
        function single(key) {
          vary(key, load[key], coefficientBand(load, key), value => {
            const kw = localKw({ ...load, [key]: value });
            return { kw, changes: new Map([[entry, kw]]) };
          });
        }
        if (!util) return single(row.method === 'area' ? 'density' : 'demand');
        vary('utilization', load.utilization, coefficientBand(load, 'utilization'), value => {
          if (group.mode !== 'table') {
            const kw = localKw({ ...row.load, utilization: value });
            return { kw, changes: new Map([[entry, kw]]) };
          }
          // Recompute the weighted mean and lookup for all direct peers.
          // Fallback always restores each original Kmax, never the overwritten one.
          const loads = members.get(nodeId).map(e => e === entry ? { ...load, utilization: value } : e.load);
          const next = project.network.utilization(loads, group, project.matrix);
          return { ...groupTrial(group, next.factor, entry, value), switched: next.fallback !== util.fallback };
        });
        if (util.factor === null) single('maxFactor');
      });
    }
    const pathCounts = new Map();
    for (const id of members.keys()) {
      const path = groups.get(id).path.join(' / ');
      pathCounts.set(path, (pathCounts.get(path) ?? 0) + 1);
    }
    for (const [id, direct] of members) {
      const group = groups.get(id);
      const { ne, ku, factor } = group.util;
      if (factor === null) continue;
      const table = group.mode === 'table';
      const band = coefficientBand(table ? project.matrix : group, 'maxFactor');
      const nominal = direct.reduce((sum, e) => sum + e.row.localP, 0);
      const path = group.path.join(' / ');
      const subject = { subjectType: 'node', subjectId: id, name: pathCounts.get(path) > 1 ? path + ' · ' + id : path };
      collect(subject, nominal, vary => {
        const run = value => groupTrial(group, value);
        vary('maxFactor', factor, band, run);
        if (table && project.network.points(project.matrix, ne, ku).length > 1)
          vary('interpolation', factor, band && { ...band, pct: 5 }, run, fields.maxFactor);
      });
    }
    if (!rows.length) return null;
    trials.sort((a, b) => b.width - a.width);
    return { ...envelope(total, trials, false), thresholdPct, rows, trials,
      partial: rows.some(r => r.partial), switched: trials.some(t => t.switched) };
  }

  // Re-run one operating mode per trial. Do not mutate user inputs or mix maxima across cases.
  function sensitivity(p, r, { fields, motorKeys, shaftFields, network, methods, entries, calculateCase }) {
    const net = p.network ?? network.empty(),
      scenario = net.cases.find((c) => c.id === net.active);
    const trials = [],
      groups = new Map(r.levels.map((g) => [g.id, g]));
    const paths = new Map();
    for (const g of r.levels) {
      const path = g.path.join(' / ');
      paths.set(path, (paths.get(path) ?? 0) + 1);
    }
    const fallback = r.levels
      .filter((g) => g.util?.fallback)
      .map((g) => g.id)
      .join('|');
    function test(subject, key, base, run, range = fields[key], bounds = {}) {
      const min = Math.max(range.min, bounds.min ?? -Infinity),
        max = Math.min(range.max, bounds.max ?? Infinity);
      for (const multiplier of [0.9, 1.1]) {
        const value = Math.min(max, Math.max(min, base * multiplier));
        if (Math.abs(value - base) < 1e-10) continue;
        // Some trial directions would require efficiency > 100% or negative load-dependent losses.
        // Only discard physically impossible trial points, never the user's actual operating point.
        let x;
        try {
          x = run(value);
        } catch (error) {
          if (['motorLoss', 'motorCurveRange', 'motorCopper', 'motorInverseRange', 'motorSlip', 'pumpLowDuty'].includes(error.code) ||
              (error.code === 'range' && ['shaftLoad', 'headM'].includes(error.field))) continue;
          throw error;
        }
        const changes = ['runP', 'runS', 'peakS', 'runA'].map((k) => x[k] - r[k]);
        const relative = changes.map((d, i) => Math.abs(d) / ([r.runP, r.runS, r.peakS, r.runA][i] || 1));
        const impact = Math.max(...relative);
        if (impact < 1e-10) continue;
        trials.push({
          ...subject,
          key,
          base,
          value,
          changes,
          impact,
          impactIndex: relative.indexOf(impact),
          switched:
            x.levels
              .filter((g) => g.util?.fallback)
              .map((g) => g.id)
              .join('|') !== fallback,
        });
      }
    }
    for (const [index, { load: l, row }] of entries.entries()) {
      if (!row) continue;
      const subject = { subjectType: 'load', subjectId: l.id, name: l.name + ' · #' + (index + 1) };
      const change = (patch) => {
        const loads = p.loads.slice();
        const candidate = { ...l, ...patch };
        // A changed load fraction may move the trial into or out of the light-load range.
        if (candidate.motorPoint) {
          candidate.motorPoint = { ...candidate.motorPoint };
          delete candidate.motorPoint.confidence;
          delete candidate.motorPoint.method;
          delete candidate.motorPoint.shaftConfidence;
          delete candidate.motorPoint.dutySelection;
        }
        loads[index] = candidate;
        return calculateCase({ ...p, loads }, net, scenario);
      };
      const keys = l.motorPoint ? [] : [...methods[row.method].trialKeys(groups.get(row.nodeId))];
      if (l.motorPoint) {
        const shaft = shaftFields[l.motorPoint.shaftSource] ?? [];
        for (const k of new Set([...motorKeys, 'noLoadKw', ...shaft])) {
          if (k === 'syncRpm' || k === 'slipDuty') continue;
          if (k === 'flowM3h' && row.operatingPoint?.shaftSource === 'pump') {
            const { pumpCurve: curve, minFlowM3h } = l.motorPoint;
            const range = { min: Math.max(minFlowM3h ?? fields.flowM3h.min, curve?.[0][0] ?? fields.flowM3h.min),
              max: curve?.at(-1)[0] ?? fields.flowM3h.max };
            test(subject, k, row.operatingPoint.shaftInputs.flowM3h, flowM3h =>
              change({ motorPoint: { ...l.motorPoint, pumpFlow: undefined, flowM3h } }), range);
            continue;
          }
          if (k === 'drivenEfficiency' && l.motorPoint.pumpCurve) {
            test(subject, k, row.operatingPoint.pumpCurve.efficiency, drivenEfficiency =>
              change({ motorPoint: { ...l.motorPoint, pumpCurve: undefined, drivenEfficiency } }));
            continue;
          }
          if (l.motorPoint[k] === undefined) continue;
          if (k === 'fluidDensity' && row.operatingPoint?.pumpHead?.missing.includes('fluidDensity')) continue;
          if (k === 'shaftLoad' && l.motorPoint[k] === 0) continue;
          if (k === 'rpm' && l.motorPoint.shaftSource === 'slip') {
            // A ±10% speed trial could cross synchronous speed in one direction
            // and exceed rated torque in the other. Vary running slip instead.
            const { syncRpm, rpm } = l.motorPoint;
            test(subject, 'runningSlip', (syncRpm - rpm) / syncRpm * 100, (v) =>
              change({ motorPoint: { ...l.motorPoint, rpm: Math.max(fields.rpm.min, syncRpm * (1 - v / 100)) } }),
              { min: 0, max: 100 * (1 - fields.rpm.min / syncRpm) });
            continue;
          }
          test(subject, k, l.motorPoint[k], (v) => change({ motorPoint: { ...l.motorPoint, [k]: v } }));
        }
      }
      if (l.rechargeKw) keys.push('rechargeKw');
      if (l.thdi) keys.push('thdi');
      if (l.startAmps) keys.push('startAmps');
      if (l.secondAmps) keys.push('secondAmps', 'secondPf', 'secondSeconds');
      if (l.startSeconds) keys.push('startSeconds');
      if (l.startDelay) keys.push('startDelay');
      if (l.efficiency < 100 && !l.motorPoint?.ratedClass) keys.push('efficiency');
      keys.push('pf');
      for (const k of keys) {
        const bounds = {};
        if (l.pfBasis === 'true') {
          if (k === 'pf') bounds.max = 1 / Math.hypot(1, l.thdi / 100);
          if (k === 'thdi') bounds.max = Math.sqrt(1 / l.pf ** 2 - 1) * 100;
        }
        test(subject, k, l[k], (v) => change({ [k]: v }), fields[k], bounds);
      }
      if (row.start?.factor) {
        const patch = {
          start: 'custom',
          customStart: 'Trial',
          startPf: row.start.pf,
          startFactor: row.start.factor,
        };
        for (const k of ['startFactor', 'startPf'])
          test(subject, k, patch[k], (v) => change({ ...patch, [k]: v }));
      } else if (row.start) test(subject, 'startPf', l.startPf, (v) => change({ startPf: v }));
    }
    for (const g of r.levels) {
      if (!g.beforeP) continue;
      const node = net.nodes.find((n) => n.id === g.id);
      const run = (patch) =>
        calculateCase(
          p,
          { ...net, nodes: net.nodes.map((n) => (n === node ? { ...n, ...patch } : n)) },
          scenario,
        );
      const path = g.path.join(' / ');
      const subject = {
        subjectType: 'node',
        subjectId: g.id,
        name: paths.get(path) > 1 ? path + ' · ' + g.id : path,
      };
      for (const key of ['kp', 'kq'])
        if (g[key] < 100) test(subject, key, g[key], (v) => run({ [key]: v }), { min: 0.01, max: 100 });
      if (g.util?.factor)
        test(subject, 'maxFactor', g.util.factor, (v) => run({ mode: 'manual', maxFactor: v }));
    }
    const seen = new Set();
    return trials
      .sort((a, b) => {
        if (a.impact !== b.impact) return b.impact - a.impact;
        // Keep the visible shortlist stable when equally influential panels move in the tree.
        if (a.subjectType !== b.subjectType) return a.subjectType === 'load' ? -1 : 1;
        if (a.subjectType !== 'node' || a.subjectId === b.subjectId) return 0;
        return a.subjectId < b.subjectId ? -1 : 1;
      })
      .filter((t) => {
        const k = JSON.stringify([t.subjectType, t.subjectId, t.key]);
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
  }
  return { audit, sensitivity, inputRanges };
});
