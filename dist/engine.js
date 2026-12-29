(function (root, factory) {
  if (typeof module === 'object' && module.exports)
    module.exports = factory(
      require('./network.js'),
      require('./electrical.js'),
      require('./review.js'),
      require('./motor-model.js'),
      () => require('./time-series.js'),
    );
  else
    root.LoadCalc = factory(
      root.LoadCalcNetwork,
      root.LoadCalcElectrical,
      root.LoadCalcReview,
      root.LoadCalcMotorModel,
      () => root.LoadCalcTimeSeries,
    );
})(globalThis, function createEngine(createNetwork, electrical, review, createMotor, getTimeSeries, extensions) {
  'use strict';
  const projectFormat = 'loadcalc-project';
  const projectVersion = 3;
  const advancedVersion = 5;
  const modeVersion = 6;
  const timeVersion = 7;
  const conditionVersion = 14;
  const { input: motorInput, ratedLimit, shaftFields, shaftKeys, checkSlipSpeed, atShaftInput, pumpHead,
    pumpFlow, parsePumpCurve, pumpCurveAt } =
    createMotor({ validateField, fail });
  const motorKeys = Object.freeze(['shaftLoad', 'pointEfficiency', 'ratedPf']);
  const efficiencyKeys = [...motorKeys, 'efficiencySource', 'poles', 'ratedClass',
    'noLoadKw', 'noLoadAmps', 'lineResistance'];
  const conditionKeys = ['drivenCondition', 'minFlowM3h'];
  const pumpKeys = ['pumpPressure', 'pumpFlow', 'pumpCurve'];
  const shaftInputKeys = ['shaftSource', 'drivenEfficiencySource', ...pumpKeys, ...conditionKeys, ...shaftKeys];
  const pointKeys = Object.freeze([...new Set([...efficiencyKeys, ...shaftInputKeys])]);
  const storedPointKeys = [...efficiencyKeys, 'method', 'confidence'];
  const shaftPointKeys = [...shaftInputKeys, 'shaftConfidence', 'dutySelection'];
  const hasCondition = (load) => conditionKeys.some((key) => load?.motorPoint?.[key] !== undefined);
  const hasSelection = (load) => load?.motorPoint?.dutySelection !== undefined;
  function hasPumpData(load) {
    const point = load?.motorPoint;
    return (
      point?.pumpFlow !== undefined ||
      point?.pumpCurve !== undefined ||
      point?.pumpPressure?.velocitySource !== undefined ||
      point?.pumpPressure?.flowSource === 'unsynced'
    );
  }
  const hasPoint = (load) => load?.motorPoint !== undefined;
  const hasSource = (load) => load?.motorPoint?.efficiencySource !== undefined;
  const hasShaft = (load) => load?.motorPoint?.shaftSource !== undefined;
  const limits = Object.freeze({ steps: 20, loads: 200, templates: 100 });
  const stages = Object.freeze(['project', 'loads', 'sequence', 'results', 'report']);
  const field = (unit, min, max, integer = false) => Object.freeze({ unit, min, max, integer });
  const fields = Object.freeze({
    voltage: field('V', 100, 33000),
    frequency: field('Hz', 1, 400),
    altitude: field('m', 0, 5000),
    temperature: field('°C', -20, 60),
    targetLoad: field('%', 30, 100),
    voltageDip: field('%', 0, 100),
    kw: field('kW', 0.01, 100000),
    qty: field('', 1, 1000, true),
    efficiency: field('%', 10, 100),
    shaftLoad: field('%', 0.01, 100),
    torqueNm: field('N·m', 0.000001, 1e9),
    rpm: field('rpm', 0.000001, 1e6),
    flowM3h: field('m³/h', 0.000001, 1e9),
    minFlowM3h: field('m³/h', 0.000001, 1e9),
    headM: field('m', 0.000001, 1e6),
    fluidDensity: field('kg/m³', 0.000001, 1e5),
    pressurePa: field('Pa', 0.000001, 1e9),
    drivenEfficiency: field('%', 0.01, 100),
    syncRpm: field('rpm', 0.000001, 1e6),
    fullSlip: field('%', 0.000001, 99.999999),
    measuredKw: field('kW', 0.000001, 1e6),
    runAmps: field('A', 0.000001, 1e6),
    ratedAmps: field('A', 0.000001, 1e6),
    pointEfficiency: field('%', 0.01, 100),
    ratedPf: field('PF', 0.1, 1),
    noLoadKw: field('kW', 0.000001, 100000),
    noLoadAmps: field('A', 0.000001, 1000000),
    lineResistance: field('Ω', 0.000000001, 1000000),
    area: field('m²', 0.01, 1e9),
    density: field('W/m²', 0.01, 1e6),
    utilization: field('%', 0.01, 100),
    maxFactor: field('×', 1, 10000),
    demand: field('%', 0.01, 100),
    pf: field('PF', 0.1, 1),
    rechargeKw: field('kW', 0, 100000),
    startFactor: field('×', 1, 15),
    startAmps: field('A', 0.01, 1000000),
    thdi: field('%', 0, 1000),
    startDelay: field('s', 0, 86400),
    startSeconds: field('s', 0.001, 86400),
    secondSeconds: field('s', 0.001, 86400),
    secondAmps: field('A', 0.01, 1000000),
    secondPf: field('PF', 0.1, 1),
    startPf: field('PF', 0.1, 1),
    step: field('', 1, limits.steps, true),
    stepCount: field('', 1, limits.steps, true),
  });
  const siteKeys = Object.freeze([
    'voltage',
    'frequency',
    'altitude',
    'temperature',
    'targetLoad',
    'voltageDip',
  ]);
  function validateField(record, key) {
    const { min, max, integer } = fields[key];
    return number(record[key], min, max, key, integer);
  }
  const starts = Object.freeze({
    direct: Object.freeze({ factor: 6, pf: 0.3 }),
    star: Object.freeze({ factor: 2, pf: 0.45 }),
    soft: Object.freeze({ factor: 3, pf: 0.6 }),
    vfd: Object.freeze({ factor: 1.2, pf: 0.95 }),
  });
  const equipmentDefaults = Object.freeze({
    motor: Object.freeze({ kw: 15, pf: 0.85, efficiency: 92 }),
    lighting: Object.freeze({ kw: 10, pf: 0.95, efficiency: 100 }),
    ups: Object.freeze({ kw: 20, pf: 0.95, efficiency: 95 }),
    general: Object.freeze({ kw: 10, pf: 0.9, efficiency: 100 }),
    custom: Object.freeze({ kw: 10, pf: 0.95, efficiency: 100 }),
  });
  const defaults = () => ({
    version: projectVersion,
    name: 'Industrial Park · Standby Power',
    code: 'LC-2026-001',
    location: 'Shanghai, China',
    duty: 'standby',
    phases: 3,
    frequency: 50,
    voltage: 400,
    altitude: 100,
    temperature: 40,
    targetLoad: 80,
    voltageDip: 20,
    stepCount: 4,
    loads: [
      {
        id: 'l1',
        name: 'Essential lighting',
        type: 'lighting',
        kw: 24,
        qty: 1,
        pf: 0.95,
        efficiency: 100,
        demand: 100,
        step: 1,
        start: 'direct',
      },
      {
        id: 'l2',
        name: 'Office & control systems',
        type: 'general',
        kw: 18,
        qty: 1,
        pf: 0.9,
        efficiency: 100,
        demand: 100,
        step: 1,
        start: 'direct',
      },
      {
        id: 'l3',
        name: 'Fire pump',
        type: 'motor',
        kw: 37,
        qty: 1,
        pf: 0.85,
        efficiency: 92,
        demand: 100,
        step: 2,
        start: 'star',
      },
      {
        id: 'l4',
        name: 'Ventilation fans',
        type: 'motor',
        kw: 15,
        qty: 2,
        pf: 0.85,
        efficiency: 90,
        demand: 100,
        step: 3,
        start: 'soft',
      },
      {
        id: 'l5',
        name: 'UPS system',
        type: 'ups',
        kw: 30,
        qty: 1,
        pf: 0.95,
        efficiency: 95,
        demand: 80,
        step: 4,
        start: 'direct',
      },
    ],
  });
  class ValidationError extends Error {
    constructor(code, field = '', min, max) {
      super(`${code}: ${field}${min !== undefined ? ` (${min}–${max})` : ''}`);
      this.code = code;
      this.field = field;
      this.min = min;
      this.max = max;
    }
  }
  function fail(code, field, min, max) {
    throw new ValidationError(code, field, min, max);
  }
  function number(v, min, max, field, integer = false) {
    if (
      typeof v !== 'number' ||
      !Number.isFinite(v) ||
      v < min ||
      v > max ||
      (integer && !Number.isInteger(v))
    )
      fail(integer ? 'integer' : 'range', field, min, max);
    return v;
  }
  function text(v, field, max = 120) {
    if (typeof v !== 'string' || !v.trim() || v.length > max) fail('text', field, 1, max);
    return v;
  }
  // Missing method means the original demand-factor calculation (v1–v3).
  const methodOf = (l) => (l.method === undefined ? 'demand' : l.method);
  // The same registry drives validation, editor fields, references, trials and report formulas.
  function strategy({
    labelKey,
    display,
    keys,
    parameters = keys,
    equipment = true,
    areaEstimate = false,
    basis,
    calculate,
    trialKeys,
  }) {
    const referenceKeys = Object.freeze([...parameters]);
    return Object.freeze({
      labelKey,
      display,
      equipment,
      areaEstimate,
      basis,
      calculate,
      keys: Object.freeze([...keys]),
      parameters: referenceKeys,
      trialKeys: trialKeys ?? (() => referenceKeys),
    });
  }
  const builtins = {
    demand: strategy({
      labelKey: 'demand',
      keys: ['demand'],
      calculate(load, base) {
        if (hasPoint(load)) return motorOperatingPoint(load);
        return { p: (base * load.demand) / 100, averageKw: null };
      },
    }),
    utilization: strategy({
      labelKey: 'utilization',
      keys: ['utilization', 'maxFactor'],
      calculate(load, base) {
        const averageKw = (base * load.utilization) / 100;
        return {
          p: averageKw * load.maxFactor,
          averageKw,
          checkFactors: load.utilization * load.maxFactor > 100,
        };
      },
      trialKeys: (group) => (group.util.factor === null ? ['utilization', 'maxFactor'] : ['utilization']),
    }),
    area: strategy({
      labelKey: 'area',
      keys: ['area', 'density'],
      parameters: ['density'],
      equipment: false,
      areaEstimate: true,
      basis: (l) => `${l.area} m² × ${l.density} W/m²`,
      calculate: (load) => ({ p: (load.area * load.density) / 1000, averageKw: null }),
    }),
  };
  // Only method-specific controls are rendered from keys. Shared fields already
  // have their own editor controls and must not be registered a second time.
  const methodFields = new Set(Object.values(builtins).flatMap((rule) => rule.keys));
  const additions = Object.entries(extensions ?? {}).map(([id, rule]) => {
    if (
      !/^[a-z][a-z0-9_]*$/i.test(id) ||
      id in builtins ||
      id in equipmentDefaults ||
      typeof rule?.calculate !== 'function' ||
      (rule.basis !== undefined && typeof rule.basis !== 'function') ||
      (rule.trialKeys !== undefined && typeof rule.trialKeys !== 'function') ||
      (rule.parameters !== undefined && !Array.isArray(rule.parameters)) ||
      (rule.equipment !== undefined && typeof rule.equipment !== 'boolean') ||
      (rule.areaEstimate !== undefined && typeof rule.areaEstimate !== 'boolean') ||
      !Array.isArray(rule.keys) ||
      new Set(rule.keys).size !== rule.keys.length ||
      rule.keys.some((key) => !methodFields.has(key)) ||
      (rule.areaEstimate && rule.equipment !== false)
    )
      throw new TypeError('Invalid method: ' + id);
    const display = {};
    for (const key of ['name', 'hint', 'formula']) {
      const pair = rule.display?.[key] ?? display.name ?? [id, id];
      if (!Array.isArray(pair) || pair.length !== 2 || pair.some((v) => typeof v !== 'string' || !v.trim()))
        throw new TypeError('Invalid method label: ' + id);
      display[key] = Object.freeze([...pair]);
    }
    return [id, strategy({ ...rule, labelKey: id, display: Object.freeze(display) })];
  });
  const methods = Object.freeze({ ...builtins, ...Object.fromEntries(additions) });
  const methodKeys = Object.freeze([...new Set(Object.values(methods).flatMap((rule) => rule.keys))]);
  const parameterMethods = Object.create(null);
  for (const [id, rule] of Object.entries(methods)) {
    for (const key of rule.parameters) {
      if (Object.hasOwn(parameterMethods, key) || !rule.keys.includes(key))
        throw new Error('Invalid reference parameter: ' + key);
      parameterMethods[key] = id;
    }
  }
  Object.freeze(parameterMethods);
  // Line breaks and NUL cannot round-trip through HTML form values used for node membership.
  const validLoadId = (id) =>
    typeof id === 'string' && id.trim().length > 0 && id.length <= 256 && !/[\r\n\0]/.test(id);
  function loadIds(loads) {
    const ids = new Set();
    for (const load of loads) {
      if (!validLoadId(load?.id)) fail('text', 'id', 1, 256);
      if (ids.has(load.id)) fail('duplicate', 'id');
      ids.add(load.id);
    }
    return ids;
  }
  const network = createNetwork({ fail, number, text, validateField, parameterMethods, loadIds, limits });
  const equipmentKeys = Object.freeze(['type', 'kw', 'qty', 'efficiency', 'start']);
  // One steady operating mode, equally spaced pairs. With constant density
  // the useful fluid power is proportional to Q*H or Q*pressure. Select an
  // observed pair, without fitting to electrical readings or assuming efficiency.
  function representativeDuty(kind, text, minFlowM3h, options = {}) {
    if (kind !== 'pump' && kind !== 'fan') fail('choice', 'shaftSource');
    if (!options || typeof options !== 'object' || Array.isArray(options) ||
        Object.keys(options).some(k => k !== 'excludeZeroFlow') ||
        (options.excludeZeroFlow !== undefined && typeof options.excludeZeroFlow !== 'boolean') ||
        (kind !== 'pump' && options.excludeZeroFlow)) fail('choice', 'flowM3h');
    if (minFlowM3h !== undefined) {
      if (kind !== 'pump') fail('motorShaftMixed', 'minFlowM3h');
      validateField({ minFlowM3h }, 'minFlowM3h');
    }
    const second = kind === 'pump' ? 'headM' : 'pressurePa';
    if (typeof text !== 'string' || text.length > 1048576) fail('dutyCount');
    const lines = text.replace(/^\uFEFF/, '').split(/\r\n?|\n/, 10002);
    if (lines.at(-1) === '') lines.pop();
    if (lines.length < 2 || lines.length > 10000) fail('dutyCount');
    const decimal = /^[+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
    let sum = 0, correction = 0, minProduct = Infinity, maxProduct = 0;
    const zeroLines = [], pairs = [];
    lines.forEach((line, i) => {
      const cells = line.split(/[,\t，]/, 3);
      function invalid(field, reason) {
        const error = new ValidationError('dutyRow', field);
        error.line = i + 1;
        if (reason) error.reason = reason;
        throw error;
      }
      if (cells.length !== 2) invalid('dutyRow');
      function read(index, key, allowZero = false) {
        const cell = cells[index].trim();
        const value = Number(cell);
        if (!decimal.test(cell) || !Number.isFinite(value)) invalid(key);
        // Reject underflow (e.g. 1e-999). Only an explicit zero is excludable.
        if (value === 0 && /[1-9]/.test(cell.split(/[eE]/)[0])) invalid(key);
        if (allowZero && value === 0) return 0;
        if (kind === 'pump' && key === 'flowM3h') {
          if (value === 0) invalid(key, 'pumpShutoff');
          if (minFlowM3h !== undefined && value < minFlowM3h) invalid(key, 'pumpMinFlow');
        }
        if (!(value >= fields[key].min && value <= fields[key].max)) invalid(key);
        return value;
      }
      const flowM3h = read(0, 'flowM3h', options.excludeZeroFlow === true);
      const other = read(1, second, flowM3h === 0);
      if (flowM3h === 0) {
        zeroLines.push(i + 1);
        return;
      }
      const product = flowM3h * other;
      const adjusted = product - correction;
      const next = sum + adjusted;
      correction = (next - sum) - adjusted;
      sum = next;
      minProduct = Math.min(minProduct, product);
      maxProduct = Math.max(maxProduct, product);
      pairs.push({ line: i + 1, flowM3h, [second]: other, product });
    });
    if (pairs.length < 2) fail('dutyRemaining', 'flowM3h');
    const meanProduct = sum / pairs.length;
    // Preserve the earliest row for equal distances, including decimal roundoff.
    const distance = pair => Math.abs(pair.product - meanProduct);
    const best = pairs.reduce((a, b) =>
      distance(a) - distance(b) > 4 * Number.EPSILON * meanProduct ? b : a);
    return { count: pairs.length, line: best.line, flowM3h: best.flowM3h, [second]: best[second],
      ...(zeroLines.length ? { dutySelection: { total: lines.length, line: best.line, zeroLines,
        flowM3h: best.flowM3h, headM: best.headM } } : {}),
      meanProduct, minProduct, maxProduct, deviationPct: 100 * (best.product - meanProduct) / meanProduct };
  }
  function motorOperatingPoint(l, supply) {
    // A standalone template uses the IE reference supply. Projects must match that supply.
    if (supply) validateSupply(l, supply);
    return motorInput({ ...l.motorPoint, kw: l.kw, qty: l.qty, efficiency: l.efficiency,
      start: l.start, frequency: supply?.frequency ?? (l.motorPoint?.ratedClass ? 50 : undefined),
      phases: l.phase ? 1 : supply?.phases ?? 3 });
  }
  function validateSupply(l, p) {
    checkSlipSpeed(l.motorPoint, p.frequency);
    if (l.motorPoint?.ratedClass !== undefined && (p.frequency !== 50 || p.phases !== 3 || l.phase))
      fail('motorRating', 'ratedClass');
    if (l.motorPoint?.lineResistance !== undefined && (p.phases !== 3 || l.phase))
      fail('motorTest', 'lineResistance');
  }
  function validatePoint(l, method) {
    const point = l.motorPoint;
    if (method !== 'demand' || !electrical.motor(l) || (l.demand !== undefined && l.demand !== 100))
      fail('motorBasis', 'motorPoint');
    if (
      !point || typeof point !== 'object' || Array.isArray(point) ||
      Object.keys(point).some((k) => !(hasSource(l) ? storedPointKeys : motorKeys).includes(k) &&
        !(hasShaft(l) && shaftPointKeys.includes(k)))
    ) fail('format', 'motorPoint');
    if (!hasSource(l)) validateField(point, 'pointEfficiency');
    if (l.start !== 'current' || point.ratedPf !== undefined) validateField(point, 'ratedPf');
    const calculated = motorOperatingPoint(l);
    if (point.shaftConfidence !== undefined && point.shaftConfidence !== calculated.shaftConfidence)
      fail('motorShaftSource', 'shaftSource');
    if (point.method !== undefined || point.confidence !== undefined) {
      if (point.method !== calculated.method || point.confidence !== calculated.confidence)
        fail('motorSource', 'efficiencySource');
    }
  }
  function validateLoad(l) {
    if (!l || typeof l !== 'object') fail('format', 'load');
    if (l.source !== undefined && l.source !== '') text(l.source, 'source', 240);
    text(l.name, 'name', 100);
    const method = methodOf(l);
    if (typeof method !== 'string' || !Object.hasOwn(methods, method)) fail('choice', 'method');
    validateField(l, 'pf');
    validateField(l, 'step');
    electrical.validate(l, { fail, validateField, text });
    const rule = methods[method];
    if (hasPoint(l)) validatePoint(l, method);
    else for (const key of rule.keys) validateField(l, key);
    if (!rule.equipment) return l;
    if (typeof l.type !== 'string' || !Object.hasOwn(equipmentDefaults, l.type)) fail('choice', 'type');
    if (l.type === 'custom') {
      text(l.customType, 'customType', 60);
      if (!['general', 'motor'].includes(l.behavior)) fail('choice', 'behavior');
    }
    validateField(l, 'kw');
    validateField(l, 'qty');
    validateField(l, 'efficiency');
    if (l.type === 'ups' && l.rechargeKw !== undefined) validateField(l, 'rechargeKw');
    if (l.start === 'current') {
      if (!electrical.motor(l)) fail('choice', 'start');
      validateField(l, 'startAmps');
      validateField(l, 'startPf');
    } else if (typeof l.start !== 'string' || (!Object.hasOwn(starts, l.start) && l.start !== 'custom'))
      fail('choice', 'start');
    if (l.start === 'custom') {
      text(l.customStart, 'customStart', 60);
      validateField(l, 'startFactor');
      validateField(l, 'startPf');
    }
    return l;
  }

  function cleanTimeSeries(config, p) {
    // A profile refers to a load by ID even in projects without distribution nodes.
    loadIds(p.loads);
    try {
      return getTimeSeries().normalize(config, p);
    } catch (error) {
      if (!error.code?.startsWith('time')) throw error;
      fail(error.code, 'timeSeries');
    }
  }
  function validate(p) {
    if (!p || typeof p !== 'object') fail('format', 'project');
    text(p.name, 'projectName');
    for (const key of ['code', 'location'])
      if (p[key] != null && (typeof p[key] !== 'string' || p[key].length > 120)) fail('format', key);
    if (!['general', 'prime', 'standby'].includes(p.duty)) fail('choice', 'duty');
    if (![1, 3].includes(p.phases)) fail('choice', 'phases');
    for (const key of siteKeys) {
      if (key !== 'voltageDip' || p[key] !== null) validateField(p, key);
    }
    if (!Array.isArray(p.loads) || p.loads.length > limits.loads) fail('count', 'loads', 0, limits.loads);
    const unique = new Set();
    for (const l of p.loads) {
      validateLoad(l);
      validateSupply(l, p);
      if (p.phases === 1 && l.phase) fail('inconsistent', 'phase');
      if (l.itemCode) {
        const code = electrical.code(l.itemCode);
        if (unique.has(code)) fail('duplicate', 'itemCode');
        unique.add(code);
      }
    }
    if (p.network !== undefined) network.clean(p.network, p.loads, p.version >= modeVersion);
    if (p.timeSeries !== undefined) cleanTimeSeries(p.timeSeries, p);
    if (p.stepCount !== undefined) {
      validateField(p, 'stepCount');
      if (p.loads.some((l) => l.step > p.stepCount)) fail('choice', 'step');
    }
    return p;
  }

  // Allowlist project and load fields so older exports cannot carry a product database forward.
  function cleanLoad(l) {
    const { id, name, pf, step, type, start } = validateLoad(l);
    const rule = methods[methodOf(l)];
    const load = { id, name, pf, step };
    for (const k of electrical.extra) if (l[k] !== undefined) load[k] = l[k];
    if (l.source) load.source = l.source;
    if (l.references !== undefined) {
      const entries = network.parameters({ entries: l.references, matrix: null }).entries;
      const refs = entries.filter((e) => !hasPoint(l) && rule.keys.includes(e.key) && l[e.key] === e.value);
      if (new Set(refs.map((e) => e.key)).size !== refs.length) fail('duplicate', 'parameters');
      if (refs.length) load.references = refs;
    }
    if (l.method !== undefined) load.method = l.method;
    if (hasPoint(l)) {
      load.motorPoint = {};
      const calculated = hasSource(l) || hasShaft(l) ? motorOperatingPoint(l) : null;
      const head = calculated?.pumpHead;
      // Store the same explicit defaults as the editor, never the derived total head.
      const point = head ? { ...l.motorPoint, pumpPressure: head.pumpPressure, fluidDensity: head.fluidDensity } : l.motorPoint;
      if (head && (!head.partial || !head.pumpPressure.acceptPartial)) delete point.pumpPressure.acceptPartial;
      for (const k of pointKeys) if (point[k] !== undefined) load.motorPoint[k] = point[k];
      if (hasSelection(l)) load.motorPoint.dutySelection = calculated.dutySelection;
      if (point.pumpFlow) {
        const { flowM3h, confidence, ...evidence } = calculated.pumpFlow;
        load.motorPoint.pumpFlow = evidence;
      }
      if (point.pumpCurve) load.motorPoint.pumpCurve = point.pumpCurve.map(row => row.slice());
      if (hasSource(l)) Object.assign(load.motorPoint, { method: calculated.method, confidence: calculated.confidence });
      if (hasShaft(l)) load.motorPoint.shaftConfidence = calculated.shaftConfidence;
    } else for (const key of rule.keys) load[key] = l[key];
    if (!rule.equipment) return load;
    for (const key of equipmentKeys) load[key] = l[key];
    if (type === 'custom') Object.assign(load, { customType: l.customType, behavior: l.behavior });
    if (type === 'ups' && l.rechargeKw !== undefined) load.rechargeKw = l.rechargeKw;
    if (start === 'current') Object.assign(load, { startAmps: l.startAmps, startPf: l.startPf });
    if (start === 'custom')
      Object.assign(load, { customStart: l.customStart, startFactor: l.startFactor, startPf: l.startPf });
    return load;
  }
  // Newest first. Each feature has one pair of project and standalone template versions.
  const motorFormats = [
    { project: 15, template: 10, matches: hasSelection },
    { project: conditionVersion, template: 9, matches: hasCondition },
    { project: 13, template: 8, matches: hasPumpData },
    { project: 12, template: 7, matches: (load) => load?.motorPoint?.pumpPressure !== undefined },
    { project: 11, template: 6, matches: (load) => load?.motorPoint?.drivenEfficiencySource !== undefined },
    { project: 10, template: 5, matches: hasShaft },
    { project: 9, template: 4, matches: hasSource },
    { project: 8, template: 3, matches: hasPoint },
  ];
  const latestFormat = motorFormats[0];
  function motorFormat(loads) {
    return motorFormats.find(({ matches }) => loads.some(matches));
  }
  function versionOf(p) {
    const loads = Array.isArray(p?.loads) ? p.loads : [];
    const motor = motorFormat(loads);
    if (motor) return motor.project;
    if (p?.timeSeries !== undefined) return timeVersion;
    if (p?.network?.cases?.length) return modeVersion;
    if (loads.some(electrical.advanced)) return advancedVersion;
    return p?.network !== undefined ? 4 : projectVersion;
  }
  function templateVersion(templates) {
    const loads = templates.map((template) => template.load);
    return motorFormat(loads)?.template ?? (loads.some(electrical.advanced) ? 2 : 1);
  }
  function backupMinimum(templates) {
    // Before v14, bundled templates never raised the outer project version.
    if (!Array.isArray(templates)) return 0;
    const format = motorFormat(templates.map((template) => template?.load));
    return format && format.project >= conditionVersion ? format.project : 0;
  }
  function checkVersion(version, maximum) {
    if (version !== undefined && (!Number.isInteger(version) || version < 1 || version > maximum))
      fail('version', 'project');
  }
  // Earlier P0 files stored medium confidence even at light load. Regrade only
  // that legacy combination on read. Keep ordinary point validation strict.
  function regradeLegacyLoss(l) {
    const point = l?.motorPoint;
    if (point?.method !== 'lossSplit' || point.efficiencySource !== 'noLoad' || point.confidence !== 'medium' ||
        hasCondition(l) || l.start === 'vfd' || point.ratedClass !== undefined) return l;
    if (!motorOperatingPoint(l).warnings.includes('lightLoadEfficiency')) return l;
    return { ...l, motorPoint: { ...point, confidence: 'low' } };
  }
  function normalize(raw) {
    if (!raw || typeof raw !== 'object') fail('format', 'project');
    const version = versionOf(raw);
    checkVersion(raw.version, version);
    const {
      name,
      code = '',
      location = '',
      duty = 'general',
      phases = 3,
      frequency,
      voltage,
      altitude,
      temperature,
      targetLoad = 100,
      voltageDip = null,
      stepCount,
      loads: rawLoads,
    } = raw;
    const loads = Array.isArray(rawLoads) && version < conditionVersion
      ? rawLoads.map(regradeLegacyLoss) : rawLoads;
    const p = validate({
      version,
      name,
      code,
      location,
      duty,
      phases,
      frequency,
      voltage,
      altitude,
      temperature,
      targetLoad,
      voltageDip,
      stepCount,
      loads,
    });
    p.stepCount ??= Math.max(1, ...loads.map((l) => l.step));
    if (raw.network !== undefined) p.network = network.clean(raw.network, loads, raw.version >= modeVersion);
    if (raw.timeSeries !== undefined) p.timeSeries = cleanTimeSeries(raw.timeSeries, p);
    p.loads = p.network || p.timeSeries ? loads.map(cleanLoad) : migrateLoads(loads);
    return p;
  }
  // Only unlinked legacy projects can receive new IDs without breaking references.
  function migrateLoads(loads) {
    const reserved = new Set(loads.map((l) => l.id).filter(validLoadId));
    const ids = new Set();
    return loads.map((l, i) => {
      let id = l.id;
      if (!validLoadId(id) || ids.has(id)) {
        id = `load-${i}`;
        while (reserved.has(id) || ids.has(id)) id += 'x';
      }
      ids.add(id);
      return { ...cleanLoad(l), id };
    });
  }
  function validateTemplates(items) {
    if (!Array.isArray(items) || items.length > limits.templates)
      fail('count', 'templates', 0, limits.templates);
    const ids = new Set();
    return Array.from(items, (t) => {
      if (!t) fail('format', 'templates');
      text(t.id, 'id');
      if (ids.has(t.id)) fail('duplicate', 'id');
      ids.add(t.id);
      text(t.name, 'templateName', 100);
      return { id: t.id, name: t.name, load: cleanLoad(regradeLegacyLoss(t.load)) };
    });
  }
  function checkFileVersions(data, project, wrapped) {
    const expected = versionOf(project);
    const minimum = backupMinimum(data.templates);
    // Time profiles and motor data never existed in legacy files. A lower version
    // would let missing mode steps be regenerated before the user sees the project.
    if (minimum || expected >= timeVersion) {
      if ((minimum && !wrapped) || project?.version !== expected || data.version !== Math.max(expected, minimum))
        fail('version', 'project');
      return;
    }
    // v4/v5 files may contain operating modes with or without explicit steps.
    checkVersion(data.version, expected);
    const hasModeVersion = data.version >= modeVersion || project?.version >= modeVersion;
    if (wrapped && hasModeVersion && data.version !== project?.version) fail('version', 'project');
  }
  function readProject(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) fail('format', 'project');
    // Legacy envelopes use a product-specific *-project name. Validate their payload with the same schema.
    const wrapped = Object.hasOwn(data, 'format');
    if (
      wrapped &&
      data.format !== projectFormat &&
      (typeof data.format !== 'string' || !/^[a-z][a-z0-9-]*-project$/.test(data.format))
    )
      fail('format', 'project');
    const project = wrapped ? data.project : data;
    checkFileVersions(data, project, wrapped);
    return {
      project: normalize(project),
      templates: data.templates == null ? null : validateTemplates(data.templates),
    };
  }
  function exportTemplates(items) {
    const templates = validateTemplates(items);
    return {
      format: 'loadcalc-templates',
      version: templateVersion(templates),
      templates,
    };
  }
  function readTemplates(data) {
    if (data?.format === projectFormat) return readProject(data).templates ?? [];
    if (
      data?.format !== 'loadcalc-templates' ||
      !Number.isInteger(data.version) ||
      data.version < 1 ||
      data.version > latestFormat.template
    )
      fail('format', 'templates');
    const templates = validateTemplates(data.templates);
    const expected = templateVersion(templates);
    if (expected !== data.version && (data.version !== 1 || expected >= 3))
      fail('version', 'templates');
    return templates;
  }
  function exportProject(project, templates) {
    const normalized = normalize(project);
    const library = templates === undefined ? undefined : validateTemplates(templates);
    return {
      format: projectFormat,
      version: Math.max(normalized.version, backupMinimum(library)),
      project: normalized,
      ...(library === undefined ? {} : { templates: library }),
    };
  }
  function startingModel(l, rule) {
    if (!rule.equipment) return null;
    if (l.start === 'current') return { amps: l.startAmps, pf: l.startPf };
    if (l.start === 'custom') return { factor: l.startFactor, pf: l.startPf };
    return electrical.motor(l) ? { ...starts[l.start] } : null;
  }
  function loadPower(l, supply) {
    validateLoad(l);
    if (supply) validateSupply(l, supply);
    const method = methodOf(l);
    const rule = methods[method];
    // Mains-side recharge is added after applying the load coefficients.
    const rechargeKw = rule.equipment && l.type === 'ups' ? (l.rechargeKw ?? 0) * l.qty : 0;
    const baseKw = rule.equipment ? (l.kw * l.qty) / (l.efficiency / 100) : null;
    const inputKw = rule.equipment ? baseKw + rechargeKw : null;
    // A shaft operating point replaces Kd. The connected and starting bases remain rated.
    const point = l.motorPoint;
    const demand = rule.calculate(l, baseKw);
    const { averageKw = null, checkFactors = false } = demand;
    if (!Number.isFinite(demand.p) || demand.p < 0) fail('format', 'method');
    if (typeof checkFactors !== 'boolean' || (checkFactors && method !== 'utilization'))
      fail('format', 'method');
    const p = demand.p + rechargeKw;
    const dpf = Math.min(1, electrical.displacement(l));
    const q = p * Math.tan(Math.acos(dpf)),
      h = ((p / dpf) * (l.thdi ?? 0)) / 100;
    const s = Math.hypot(p, q, h);
    const start = startingModel(l, rule);
    let startS = s;
    if (start?.amps !== undefined) {
      if (!supply || ![1, 3].includes(supply.phases)) fail('choice', 'phases');
      validateField(supply, 'voltage');
      startS = (electrical.voltage(supply, l) * start.amps * l.qty) / 1000;
    } else if (start) {
      // Rated true PF already includes distortion. Running THDi is not a rated current multiplier.
      const ratedKva = point ? inputKw / point.ratedPf : (inputKw / dpf) * electrical.distortion(l);
      startS = ratedKva * start.factor;
    }
    const startP = start ? startS * start.pf : p;
    const startQ = start ? Math.sqrt(Math.max(0, startS ** 2 - startP ** 2)) : q;
    return {
      method,
      inputKw,
      ...(point ? { shaftKw: demand.shaftKw, lossKw: demand.lossKw, operatingPoint: demand } : {}),
      averageKw,
      rechargeKw,
      dpf,
      h,
      p,
      q,
      s,
      start,
      startP,
      startQ,
      startS,
      checkFactors,
    };
  }
  function requireUniqueLoad(p, id) {
    const matches = p.loads.filter((l) => l.id === id);
    if (!validLoadId(id) || !matches.length) fail('missing', 'load');
    if (matches.length > 1) fail('duplicate', 'id');
  }
  // data.step is the base assignment. Only an explicit modeStep moves an existing
  // load in a mode, so a property-only edit can safely use project.loads.
  function upsertLoad(p, data, { id, nodeId, create, modeStep }) {
    // Validate the source format before the edited fields determine the next version.
    checkVersion(p?.version, latestFormat.project);
    if (!validLoadId(id)) fail('format', 'id');
    if (create) {
      if (p.loads.some((l) => l.id === id)) fail('duplicate', 'id');
    } else requireUniqueLoad(p, id);
    const load = cleanLoad({ ...data, id });
    const mode = activeMode(p);
    // Migrate all legacy modes before changing any membership. normalize also
    // isolates the draft, including the inactive modes and distribution tree.
    const next = mode ? normalize(p) : { ...p };
    if (!mode && nodeId !== undefined) next.network = structuredClone(p.network ?? network.empty());
    if (nodeId !== undefined) network.assign(next.network, id, nodeId);
    if (mode) {
      if (!create) load.step = p.loads.find((l) => l.id === id).step;
      if (modeStep !== undefined) {
        if (mode.off.includes(id)) fail('choice', 'load');
        const groups = activeMode(next).steps;
        if (!groups.length && create) groups.push([]);
        number(modeStep, 1, groups.length, 'step', true);
        if (create) {
          const peer = groups[modeStep - 1][0];
          load.step = p.loads.find((l) => l.id === peer)?.step ?? 1;
        }
        placeLoad(groups, id, modeStep);
        activeMode(next).steps = groups.filter((group) => group.length);
      }
    } else if (modeStep !== undefined) fail('choice', 'cases');
    next.loads = create ? [...p.loads, load] : p.loads.map((l) => (l.id === id ? load : l));
    if (create && mode) {
      for (const c of next.network.cases) {
        if (c.id !== mode.id || modeStep === undefined) c.steps = network.syncSteps(next.loads, c);
      }
    }
    next.version = versionOf(next);
    return validate(next);
  }
  function removeLoad(p, id) {
    checkVersion(p?.version, latestFormat.project);
    requireUniqueLoad(p, id);
    const next = normalize(p);
    next.loads = next.loads.filter((l) => l.id !== id);
    if (next.timeSeries)
      next.timeSeries.profiles = next.timeSeries.profiles.filter((profile) => profile.id !== id);
    if (next.network) {
      network.assign(next.network, id, 'root');
      for (const c of next.network.cases) {
        c.off = c.off.filter((key) => key !== id);
        c.steps = network.syncSteps(next.loads, c);
      }
    }
    next.version = versionOf(next);
    return validate(next);
  }
  function activeMode(p) {
    if (!p.network?.cases.length) return null;
    const mode = p.network.cases.find((c) => c.id === p.network.active);
    if (!mode) fail('choice', 'cases');
    return mode;
  }
  function sequenceGroups(p) {
    checkVersion(p?.version, latestFormat.project);
    const mode = activeMode(p);
    if (mode) return network.modeSteps(p.loads, mode, p.version >= modeVersion);
    const count = p.stepCount ?? Math.max(1, ...p.loads.map((l) => l.step));
    number(count, 1, limits.steps, 'stepCount', true);
    const groups = Array.from({ length: count }, () => []);
    for (const l of p.loads) {
      number(l.step, 1, count, 'step', true);
      groups[l.step - 1].push(l.id);
    }
    return groups;
  }
  function sequenceSteps(p) {
    return sequenceGroups(p).map((_, i) => i + 1);
  }
  function saveSequence(p, groups) {
    const mode = activeMode(p);
    if (mode) {
      const steps = groups.filter((group) => group.length);
      const cases = p.network.cases.map((c) => (c === mode ? { ...c, steps } : c));
      return normalize({ ...p, network: { ...p.network, cases } });
    }
    loadIds(p.loads);
    const numbers = network.stepNumbers(groups);
    return validate({
      ...p,
      stepCount: groups.length,
      loads: p.loads.map((l) => ({ ...l, step: numbers.get(l.id) })),
    });
  }
  function placeLoad(groups, id, target) {
    const source = groups.find((group) => group.includes(id));
    if (source === groups[target - 1]) return false;
    if (source) source.splice(source.indexOf(id), 1);
    groups[target - 1].push(id);
    return true;
  }
  function moveLoad(p, id, target) {
    requireUniqueLoad(p, id);
    const groups = sequenceGroups(p);
    number(target, 1, groups.length, 'step', true);
    if (activeMode(p)?.off.includes(id)) fail('choice', 'load');
    if (!placeLoad(groups, id, target)) return p;
    return saveSequence(p, groups);
  }
  function moveStep(p, from, to) {
    const groups = sequenceGroups(p);
    number(from, 1, groups.length, 'step', true);
    number(to, 1, groups.length, 'step', true);
    const [moved] = groups.splice(from - 1, 1);
    groups.splice(to - 1, 0, moved);
    return saveSequence(p, groups);
  }
  function addStepWithLoad(p, id) {
    requireUniqueLoad(p, id);
    if (activeMode(p)?.off.includes(id)) fail('choice', 'load');
    const groups = sequenceGroups(p);
    const last = groups.at(-1);
    if (activeMode(p) && last?.length === 1 && last[0] === id) return p;
    if (groups.length >= limits.steps) fail('count', 'stepCount', 1, limits.steps);
    groups.push([]);
    placeLoad(groups, id, groups.length);
    return saveSequence(p, groups);
  }
  function deleteStep(p, target) {
    const groups = sequenceGroups(p);
    number(target, 1, groups.length, 'step', true);
    if (groups.length <= 1) fail('count', 'stepCount', 1, limits.steps);
    const [removed] = groups.splice(target - 1, 1);
    groups[Math.max(0, target - 2)].push(...removed);
    return saveSequence(p, groups);
  }

  // Include screening inputs even when they do not change the electrical totals.
  function inputSnapshot({ name, phases, voltage, frequency, duty, targetLoad, stepCount, loads, network }) {
    return JSON.stringify({ name, phases, voltage, frequency, duty, targetLoad, stepCount, loads, network });
  }
  // Two engines can register different formulas under the same name. The token
  // follows in-memory object spreads but deliberately does not survive JSON.
  const calculationOwner = Symbol('custom calculation engine');
  const usesExtensions = (p) => additions.length && p.loads.some((l) => !Object.hasOwn(builtins, methodOf(l)));
  function verifySnapshot(project, result) {
    if (result?.inputSnapshot !== inputSnapshot(project)) fail('format', 'project');
    if (usesExtensions(project) && !result[calculationOwner]) fail('format', 'method');
  }
  // Join in input order, including inactive loads. Only presentation code sorts by step.
  function matchRows(project, result) {
    return matchNormalizedRows(normalize(project), result);
  }
  function matchNormalizedRows(project, result) {
    verifySnapshot(project, result);
    const net = project.network ?? network.empty();
    if (result?.modeId !== net.active) fail('format', 'cases');
    if (!Array.isArray(result.rows) || !Array.isArray(result.levels)) fail('format', 'loads');
    const ids = loadIds(project.loads);
    const mode = activeMode(project);
    const numbers = mode ? network.stepNumbers(mode.steps) : null;
    const off = new Set(mode?.off);
    const nodes = new Set(result.levels.map((g) => g?.id));
    if (nodes.size !== net.nodes.length || nodes.size !== result.levels.length) fail('format', 'network');
    if (result.supply?.voltage !== project.voltage || result.supply?.phases !== project.phases)
      fail('format', 'project');
    const owners = new Map();
    for (const node of net.nodes) {
      if (!nodes.has(node.id)) fail('missing', 'network');
      for (const id of node.members) owners.set(id, node.id);
    }
    const rows = new Map();
    for (const row of result.rows) {
      const id = row?.load?.id;
      if (!ids.has(id) || off.has(id)) fail('format', 'loads');
      if (rows.has(id)) fail('duplicate', 'id');
      rows.set(id, row);
    }
    return project.loads.map((load) => {
      const nodeId = owners.get(load.id) ?? 'root';
      const row = rows.get(load.id);
      if (!off.has(load.id) && !row) fail('missing', 'load');
      if (
        row &&
        (row.nodeId !== nodeId ||
          row.method !== methodOf(load) ||
          row.method !== methodOf(row.load) ||
          row.load.step !== (numbers?.get(load.id) ?? load.step))
      )
        fail('format', 'loads');
      return { load: numbers ? { ...load, step: numbers.get(load.id) ?? null } : load, nodeId, row };
    });
  }
  function previewCalculate(p) {
    // Only the editor may have removed the last advanced field before saving.
    checkVersion(p?.version, latestFormat.project);
    return calculate({ ...p, version: versionOf(p) });
  }
  function calculate(p) {
    p = normalize(p);
    const net = p.network ?? network.empty();
    const cases = net.cases.length ? net.cases : [null];
    const results = cases.map((c) => calculateCase(p, net, c));
    const current = results[cases.findIndex((c) => (c?.id ?? null) === net.active)];
    current.modeId = net.active;
    current.inputSnapshot = inputSnapshot(p);
    if (usesExtensions(p)) current[calculationOwner] = true;
    current.comparison = results.map(
      ({ scenario, rows, runP, runQ, runS, runA, peakP, peakS, peak, levels }, i) => ({
        id: cases[i]?.id ?? null,
        scenario,
        count: rows.length,
        runP,
        runQ,
        runS,
        runA,
        peakP,
        peakS,
        step: peak?.step ?? null,
        fallback: levels.some((g) => g.util?.fallback),
        over: rows.some((r) => r.checkFactors),
      }),
    );
    return current;
  }
  // Library summaries need only the active mode, without any startup simulation.
  function runningKw(p) {
    p = normalize(p);
    const net = p.network ?? network.empty();
    const scenario = net.cases.find((c) => c.id === net.active);
    const { rows } = network.prepare(p, net, scenario, loadPower, () => 0, electrical, true);
    return rows.reduce((sum, row) => sum + row.p, 0);
  }
  function calculateCase(p, net, scenario, trialPower = null) {
    const amps = (kva) => (kva * 1000) / (p.voltage * Math.sqrt(p.phases));
    const { rows, levels } = network.prepare(
      p,
      net,
      scenario,
      trialPower ?? loadPower,
      amps,
      electrical,
      !!trialPower,
    );
    if (trialPower) return { levels, ...electrical.trialMetrics(rows, p) };
    const { steps, final, peak, simultaneous } = electrical.sequence(rows, p);
    const { p: runP, q: runQ, s: runS } = final;
    const simultaneousS = simultaneous.s;
    const connectedKw = rows.reduce((a, r) => a + (r.inputKw ?? 0), 0);
    const units = rows.reduce((a, r) => a + (methods[r.method].equipment ? r.load.qty : 0), 0);
    const areas = rows.filter((row) => methods[row.method].areaEstimate);
    const peakS = peak?.transientS ?? 0;
    const steadyKw = runP / (p.targetLoad / 100),
      steadyKva = runS / (p.targetLoad / 100);
    return {
      rows,
      levels,
      scenario: scenario?.name ?? null,
      steps,
      connectedKw,
      areaCount: areas.length,
      areaKw: areas.reduce((sum, row) => sum + row.p, 0),
      rechargeKw: rows.reduce((sum, row) => sum + row.rechargeKw, 0),
      simultaneousS,
      simultaneousA: simultaneous.amps,
      units,
      runP,
      runQ,
      runS,
      pf: runS ? runP / runS : 0,
      runA: final.amps,
      phaseData: final,
      supply: { phases: p.phases, voltage: p.voltage },
      peak,
      peakS,
      peakA: Math.max(0, ...steps.map((s) => s.maxA)),
      peakP: Math.max(0, ...steps.map((s) => s.maxP)),
      maxStepP: Math.max(0, ...steps.map((s) => s.startP)),
      steadyKw,
      steadyKva,
    };
  }
  // Aggregates are language-independent. Power units: p in kW, q in kvar, s in kVA.
  function summarize(result) {
    const groups = new Map();
    let largest = null;
    for (const row of result.rows) {
      const { load, p, q, method } = row;
      const equipment = methods[method].equipment;
      const type = equipment ? load.type : method;
      const customType = type === 'custom' ? load.customType : null;
      const id = customType === null ? type : 'custom/' + customType;
      const group = groups.get(id) ?? { type, customType, units: 0, p: 0, q: 0, rows: [] };
      group.rows.push(row);
      group.units += equipment ? load.qty : 1;
      group.p += p;
      group.q += q;
      groups.set(id, group);
      if (!largest || p > largest.p) largest = row;
    }
    const share = (p) => (result.runP ? (100 * p) / result.runP : 0);
    const difference = result.simultaneousS - result.peakS;
    return {
      groups: [...groups.values()]
        .sort((a, b) => b.p - a.p)
        .map(({ rows, ...g }) => ({ ...g, s: electrical.running(rows, result.supply).s, share: share(g.p) })),
      largest,
      largestShare: largest ? share(largest.p) : 0,
      maxStartStep: result.steps.find((s) => s.startP === result.maxStepP) ?? null,
      difference,
      reductionPercent: result.simultaneousS ? (100 * difference) / result.simultaneousS : 0,
    };
  }

  function validateStage(p, stage) {
    validate(p);
    if (!stages.includes(stage)) fail('choice', 'stage');
    if (['sequence', 'results', 'report'].includes(stage) && !p.loads.length)
      fail('emptyLoads', 'loads', 1, limits.loads);
    return p;
  }

  return {
    createEngine: (rules) => createEngine(createNetwork, electrical, review, createMotor, getTimeSeries, rules),
    defaults,
    equipmentDefaults,
    runningKw,
    versionOf,
    electrical,
    audit(p, r) {
      if (r) verifySnapshot(normalize(p), r);
      return review.audit(p, r ?? calculate(p), electrical, methods, methodOf);
    },
    inputRanges(p, r) {
      p = normalize(p);
      r ??= calculate(p);
      return review.inputRanges(r, matchNormalizedRows(p, r), fields, atShaftInput, electrical);
    },
    projectRanges(p, r) {
      p = normalize(p);
      r ??= calculate(p);
      return review.inputRanges(r, matchNormalizedRows(p, r), fields, atShaftInput, electrical, {
        network, matrix: p.network?.parameters.matrix, loadPower,
      });
    },
    sensitivity(p, r) {
      p = normalize(p);
      r ??= calculate(p);
      const entries = matchNormalizedRows(p, r);
      // Reuse the same effective steps in every trial, including unmodified peer loads.
      const loads = entries.map(({ load, row }, i) => row ? load : p.loads[i]);
      // Trials share the supply and unchanged load objects. Patched inputs and group
      // overrides are fresh objects so their electrical values are never reused.
      const cache = new WeakMap();
      function trialPower(load, supply) {
        if (!cache.has(load)) cache.set(load, loadPower(load, supply));
        return cache.get(load);
      }
      return review.sensitivity({ ...p, loads }, r, {
        fields,
        motorKeys,
        shaftFields,
        network,
        methods,
        entries,
        calculateCase: (p, n, c) => calculateCase(p, n, c, trialPower),
      });
    },
    network,
    limits,
    fields,
    methods,
    methodKeys,
    motorInput,
    pumpHead,
    pumpFlow,
    parsePumpCurve,
    pumpCurveAt,
    representativeDuty,
    motorOperatingPoint,
    ratedLimit,
    pointKeys,
    shaftFields,
    shaftKeys,
    motorKeys,
    parameterMethods,
    equipmentKeys,
    siteKeys,
    stages,
    summarize,
    starts,
    validate,
    validateStage,
    normalize,
    readProject,
    projectFormat,
    exportProject,
    exportTemplates,
    readTemplates,
    validateLoad,
    methodOf,
    isBuiltInMethod: (id) => Object.hasOwn(builtins, id),
    matchRows,
    cleanLoad,
    loadPower,
    calculate,
    previewCalculate,
    validateTemplates,
    upsertLoad,
    removeLoad,
    moveLoad,
    sequenceSteps,
    moveStep,
    addStepWithLoad,
    deleteStep,
    ValidationError,
  };
});
