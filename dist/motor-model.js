'use strict';
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.LoadCalcMotorModel = factory;
})(globalThis, function ({ fail, validateField }) {
  // EnergyPlus 24.1, Air System Fans, Table 7. MotorMaster+ example curves.
  // [poles, rated shaft hp, maximum efficiency, a, b, c]. The maximum is NOT the rated efficiency.
  const curves = [
    [8, 1, 0.6675, 1.096694, 0.097126, 0.002011],
    [4, 1, 0.7787, 1.092165, 0.08206, -0.0072],
    [4, 5, 0.8400, 1.223684, 0.08467, -0.135186],
    [4, 10, 0.8745, 1.146258, 0.045766, -0.110367],
    [4, 25, 0.8991, 1.137209, 0.050236, -0.08915],
    [4, 50, 0.9129, 1.088803, 0.029753, -0.064058],
    [4, 75, 0.9259, 1.07714, 0.029005, -0.04935],
    [4, 100, 0.9499, 1.035294, 0.012948, -0.024708],
    [4, 125, 0.9527, 1.030968, 0.010696, -0.023514],
  ];
  // EU 2019/1781 Annex I, Tables 1-3. Exact 4-pole 50 Hz rating rows only, percentages.
  const limits = [
    [0.75, 79.6, 82.5, 85.7], [1.1, 81.4, 84.1, 87.2], [1.5, 82.8, 85.3, 88.2],
    [2.2, 84.3, 86.7, 89.5], [3, 85.5, 87.7, 90.4], [4, 86.6, 88.6, 91.1],
    [5.5, 87.7, 89.6, 91.9], [7.5, 88.7, 90.4, 92.6], [11, 89.8, 91.4, 93.3],
    [15, 90.6, 92.1, 93.9], [18.5, 91.2, 92.6, 94.2], [22, 91.6, 93, 94.5],
    [30, 92.3, 93.6, 94.9], [37, 92.7, 93.9, 95.2], [45, 93.1, 94.2, 95.4],
    [55, 93.5, 94.6, 95.7], [75, 94, 95, 96], [90, 94.2, 95.2, 96.1],
  ];
  function ratedLimit(kw, ratedClass, poles, frequency, phases) {
    const index = ['IE2', 'IE3', 'IE4'].indexOf(ratedClass);
    const row = limits.find(([k]) => k === kw);
    if (!row || index < 0 || poles !== 4 || frequency !== 50 || phases !== 3)
      fail('motorRating', 'ratedClass');
    return row[index + 1];
  }
  function coefficients(kw, poles) {
    const hp = kw / 0.7457;
    const rows = curves.filter(([n]) => n === poles);
    // Only absorb the round-off of converting hp to kW and back.
    const same = rows.find((r) => Math.abs(r[1] - hp) <= 4 * Number.EPSILON * hp);
    if (same) return { curveHp: [same[1]], abc: same.slice(3) };
    const index = rows.findIndex((r) => r[1] > hp);
    if (index <= 0) return null;
    const lo = rows[index - 1], hi = rows[index];
    const t = Math.log(hp / lo[1]) / Math.log(hi[1] / lo[1]);
    return { curveHp: [lo[1], hi[1]], abc: [3, 4, 5].map((i) => lo[i] + t * (hi[i] - lo[i])) };
  }
  function curveAt(kw, poles, rated, fraction, selected = coefficients(kw, poles)) {
    if (!selected) return null;
    const { abc: [a, b, c], curveHp } = selected;
    const f = (x) => a * x / (b + x) + c * x;
    // Anchor the example shape at the actual full-load point, not at the efficiency maximum.
    const eta = fraction === 1 ? rated : rated * (f(fraction) / f(1));
    return { eta, curveHp };
  }
  // The evidence inputs describe one motor. Only the final powers are multiplied by qty.
  const shaftFields = Object.freeze({
    torque: Object.freeze(['torqueNm', 'rpm']),
    pump: Object.freeze(['flowM3h', 'headM', 'fluidDensity', 'drivenEfficiency']),
    fan: Object.freeze(['flowM3h', 'pressurePa', 'drivenEfficiency']),
    slip: Object.freeze(['syncRpm', 'rpm', 'fullSlip', 'slipDuty']),
    input: Object.freeze(['measuredKw']),
    current: Object.freeze(['runAmps', 'ratedAmps']),
    design: Object.freeze(['shaftLoad']),
  });
  const shaftKeys = Object.freeze([...new Set(Object.values(shaftFields).flat())]);
  const confidenceBySource = { torque: 'high', pump: 'mediumHigh', fan: 'mediumHigh',
    slip: 'medium', input: 'mediumLow', current: 'low', design: 'low' };
  function checkSlipSpeed(point, frequency) {
    if (point?.shaftSource !== 'slip' || frequency === undefined) return;
    const poles = point.poles ?? (point.efficiencySource === 'curve' ? 4 : undefined);
    const pairs = 60 * frequency / point.syncRpm;
    if (!(pairs >= 1 && Math.abs(pairs - Math.round(pairs)) <= 4 * Number.EPSILON * pairs) ||
        (poles !== undefined && Math.round(pairs) * 2 !== poles)) fail('motorSync', 'syncRpm');
  }
  const splitLoss = (p0, fullLoss, fraction) => p0 + (fullLoss - p0) * fraction ** 2;
  function inverseLoad(v, rated, poles, curve, split) {
    if (!curve && !split) fail('motorInverse', 'efficiencySource');
    validateField({ efficiency: rated }, 'efficiency');
    const fullLoss = v.kw / (rated / 100) - v.kw;
    const selected = curve && coefficients(v.kw, poles);
    if (curve && !selected) fail('motorCurveScope', 'poles');
    if (curve) {
      // The inversion needs monotone input kW, not monotone efficiency. For x > 0,
      // input is proportional to 1 / (a/(b+x)+c). Check the whole supported interval.
      const [a, b, c] = selected.abc;
      if (!(a > 0 && b > 0 && a / (b + 1) + c > 0)) fail('motorInverseShape', 'efficiencySource');
    }
    if (split) {
      const p0 = validateField(v, 'noLoadKw');
      if (p0 > fullLoss) fail('motorLoss', 'noLoadKw');
      if (v.measuredKw === p0) return 0;
    }
    // Both supported shapes have strictly increasing input power. The caller checks
    // the resulting operating efficiency and applies the ordinary forward calculation.
    const power = (x) => curve
      ? v.kw * x / (curveAt(v.kw, poles, rated, x, selected).eta / 100)
      : v.kw * x + splitLoss(v.noLoadKw, fullLoss, x);
    let lo = 0.0001, hi = 1;
    const min = power(lo), max = power(hi);
    if (!(Number.isFinite(min) && Number.isFinite(max) && min < max))
      fail('motorInverseShape', 'efficiencySource');
    if (v.measuredKw < min || v.measuredKw > max) fail('motorInverseRange', 'measuredKw');
    if (v.measuredKw === min) return 0.01;
    if (v.measuredKw === max) return 100;
    for (let i = 0; i < 56; i++) {
      const mid = (lo + hi) / 2;
      if (power(mid) < v.measuredKw) lo = mid;
      else hi = mid;
    }
    return 100 * ((lo + hi) / 2);
  }
  const g = 9.80665;
  const flowGrades = { measured: 'high', estimated: 'low', unsynced: 'low', unknown: 'unknown',
    balance: 'medium', affinity: 'low' };
  // The minimum is supplied for this pump and duty. A missing limit is not zero.
  function checkPumpDuty(q, minFlowM3h) {
    if (q === 0) fail('pumpShutoff', 'flowM3h');
    if (minFlowM3h !== undefined) validateField({ minFlowM3h }, 'minFlowM3h');
    if (q === undefined) return; // Pressure-only head preview.
    validateField({ flowM3h: q }, 'flowM3h');
    if (minFlowM3h !== undefined && q < minFlowM3h) fail('pumpMinFlow', 'flowM3h');
  }
  function pumpFlow(v) {
    const spec = v?.pumpFlow;
    if (!v || typeof v !== 'object' || (spec !== undefined &&
        (!spec || typeof spec !== 'object' || Array.isArray(spec) || v.pumpPressure?.flowSource !== undefined)))
      fail('pumpFlow', 'flowSource');
    const source = spec === undefined
      ? (v.pumpPressure?.flowSource === undefined ? 'unknown' : v.pumpPressure.flowSource) : spec.source;
    if (typeof source !== 'string' || !Object.hasOwn(flowGrades, source)) fail('pumpFlow', 'flowSource');
    const derived = source === 'balance' || source === 'affinity';
    if (derived && (!spec || v.flowM3h !== undefined)) fail('pumpFlow', 'flowM3h');
    const data = { source };
    function positive(key) {
      const value = spec[key];
      if (!Number.isFinite(value) || value <= 0) fail('pumpFlow', key);
      data[key] = value;
      return value;
    }
    let q = v.flowM3h;
    if (source === 'balance') {
      if (spec.volumeM3 === 0) fail('pumpShutoff', 'volumeM3');
      q = 3600 * positive('volumeM3') / positive('elapsedSeconds');
    } else if (source === 'affinity') {
      if (spec.similar !== true) fail('pumpSimilarity', 'similar');
      const ref = positive('referenceFlowM3h'), rpm = positive('referenceRpm');
      q = ref * positive('actualRpm') / rpm;
      data.similar = true;
    }
    if (spec && Object.keys(spec).some(k => !Object.hasOwn(data, k))) fail('pumpFlow', 'flowSource');
    checkPumpDuty(q, v.minFlowM3h);
    return { ...data, flowM3h: q, confidence: flowGrades[source] };
  }
  function checkCurve(rows) {
    if (!Array.isArray(rows) || rows.length < 2 || rows.length > 64) fail('pumpCurve', 'pumpCurve');
    let previous = 0;
    for (const row of rows) {
      if (!Array.isArray(row) || row.length !== 3) fail('pumpCurve', 'pumpCurve');
      const [q, h, eta] = row;
      if (![q,h,eta].every(Number.isFinite) || q <= previous || q < 1e-6 || q > 1e9 ||
          h < 1e-6 || h > 1e6 || eta < 0.01 || eta > 100) fail('pumpCurve', 'pumpCurve');
      previous = q;
    }
    return rows;
  }
  function parsePumpCurve(text) {
    if (typeof text !== 'string' || text.length > 16384) fail('pumpCurve', 'pumpCurve');
    const lines = text.replace(/^\uFEFF/, '').split(/\r\n?|\n/, 66);
    if (lines.at(-1) === '') lines.pop();
    return checkCurve(lines.map(line => line.split(/[,\t，]/, 4).map(cell =>
      /^[+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(cell.trim()) ? Number(cell) : NaN)));
  }
  // The measured head drives the hydraulic power. Catalog head is a cross-check only.
  function pumpCurveAt(rows, flowM3h, siteHeadM) {
    checkCurve(rows);
    if (siteHeadM !== undefined) validateField({headM:siteHeadM}, 'headM');
    const i = rows.findIndex(row => row[0] >= flowM3h);
    if (!Number.isFinite(flowM3h) || i < 0 || flowM3h < rows[0][0]) fail('pumpCurveRange', 'flowM3h');
    const hi = rows[i], lo = hi[0] === flowM3h ? hi : rows[i - 1];
    const t = lo === hi ? 0 : (flowM3h - lo[0]) / (hi[0] - lo[0]);
    const headM = lo[1] + t * (hi[1] - lo[1]), efficiency = lo[2] + t * (hi[2] - lo[2]);
    const deviationPct = siteHeadM === undefined ? null : 100 * (siteHeadM / headM - 1);
    return { flowM3h, headM, efficiency, interpolated: lo !== hi, lowQ: lo[0], highQ: hi[0],
      deviationPct, mismatch: Math.abs(deviationPct) > 15 + 32 * Number.EPSILON * 100 };
  }
  const gaugeFields = ['inType', 'outType', 'inKpa', 'outKpa', 'atmosphereKpa', 'basis',
    'sectionRiseM', 'inOffsetM', 'outOffsetM', 'lossM', 'densitySource', 'flowSource', 'velocitySource',
    'inDiameterMm', 'outDiameterMm', 'inVelocityMs', 'outVelocityMs', 'designHeadM',
    'inClassPct', 'inSpanKpa', 'outClassPct', 'outSpanKpa', 'acceptPartial'];
  // A head preview does not require a motor or a flow reading. A missing velocity
  // term has unknown sign. Preserve it separately from a confirmed zero.
  function pumpHead(v) {
    const raw = v?.pumpPressure;
    if (v?.headM !== undefined || (v?.shaftSource !== undefined && v.shaftSource !== 'pump'))
      fail('pumpMixed', 'pumpPressure');
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) ||
        Object.keys(raw).some(k => !gaugeFields.includes(k))) fail('pumpHead', 'pumpPressure');
    const p = { densitySource: 'assumedWater', flowSource: 'unknown' }, missing = [], warnings = [];
    for (const key of gaugeFields) if (Object.hasOwn(raw, key) && raw[key] !== undefined) p[key] = raw[key];
    function numeric(key, min = -1e9, max = 1e9, code = 'pumpHead') {
      const n = p[key];
      if (!Number.isFinite(n) || n < min || n > max) fail(code, key);
      return n;
    }
    if (!['flange', 'other'].includes(p.basis)) fail('pumpHead', 'basis');
    if (p.acceptPartial !== undefined && typeof p.acceptPartial !== 'boolean') fail('pumpHead', 'acceptPartial');
    const flow = pumpFlow(v);
    if (v.pumpFlow !== undefined) delete p.flowSource;
    if (!['assumedWater', 'water', 'other'].includes(p.densitySource)) fail('pumpHead', 'densitySource');
    const assumed = p.densitySource === 'assumedWater';
    if (assumed && v.fluidDensity !== undefined && v.fluidDensity !== 1000) fail('pumpHead', 'fluidDensity');
    const fluidDensity = assumed ? 1000 : validateField(v, 'fluidDensity');
    if (assumed) missing.push('fluidDensity');
    if (p.densitySource === 'other' && fluidDensity === 1000) warnings.push('waterDensity');
    const mixed = (p.inType === 'absolute') !== (p.outType === 'absolute');
    const atm = mixed || p.atmosphereKpa !== undefined
      ? numeric('atmosphereKpa', Number.MIN_VALUE, 1e9, 'pumpAtmosphere') : undefined;
    const metres = 1000 / (fluidDensity * g);
    function pressure(side) {
      const type = p[side + 'Type'];
      if (!['absolute', 'gauge', 'vacuum'].includes(type)) fail('pumpHead', side + 'Type');
      const value = numeric(side + 'Kpa', type === 'gauge' ? -1e9 : type === 'vacuum' ? 0 : Number.MIN_VALUE);
      if (type === 'absolute') return mixed ? value - atm : value;
      const gauge = type === 'vacuum' ? -value : value;
      if (side === 'in' && gauge > 0) warnings.push('positiveInlet');
      if (gauge < 0 && atm === undefined && !warnings.includes('uncheckedVacuum')) warnings.push('uncheckedVacuum');
      if (atm !== undefined && gauge <= -atm) fail('pumpAtmosphere', side + 'Kpa');
      return gauge;
    }
    const outPressure = pressure('out'), inPressure = pressure('in');
    const pressureM = (outPressure - inPressure) * metres;
    function height(key) {
      if (p[key] !== undefined) return numeric(key, -1e6, 1e6);
      missing.push(key);
      return 0;
    }
    // Offsets are instrument minus section. Add the section rise exactly once.
    const staticM = height('sectionRiseM') + height('outOffsetM') - height('inOffsetM');
    let lossM = 0;
    if (p.lossM !== undefined) lossM = numeric('lossM', 0, p.basis === 'flange' ? 0 : 1e6);
    else if (p.basis === 'other') missing.push('lossM');
    const diameters = p.inDiameterMm !== undefined || p.outDiameterMm !== undefined;
    const velocities = p.inVelocityMs !== undefined || p.outVelocityMs !== undefined;
    const q = flow.flowM3h;
    if (p.velocitySource !== undefined && (!(diameters || velocities) ||
        !['measured','estimated','unsynced'].includes(p.velocitySource))) fail('pumpVelocity', 'velocitySource');
    let velocityM = null;
    if (diameters && velocities) fail('pumpVelocity', 'inDiameterMm');
    if (diameters) {
      const a = numeric('inDiameterMm', 1e-6, 1e6, 'pumpVelocity');
      const b = numeric('outDiameterMm', 1e-6, 1e6, 'pumpVelocity');
      const speed = d => (q / 3600) / (Math.PI * (d / 2000) ** 2);
      if (a === b) velocityM = 0;
      else if (q !== undefined) velocityM = (speed(b) ** 2 - speed(a) ** 2) / (2 * g);
    } else if (velocities) {
      const a = numeric('inVelocityMs', 0, 1e6, 'pumpVelocity');
      const b = numeric('outVelocityMs', 0, 1e6, 'pumpVelocity');
      velocityM = (b ** 2 - a ** 2) / (2 * g);
    }
    if (velocityM === null) missing.push('velocityM');
    // The flow evidence only affects velocities computed from Q/A. Direct velocity
    // readings have their own provenance. Neither inherits the pressure gauge class.
    const dependsOnFlow = diameters && p.inDiameterMm !== p.outDiameterMm;
    const velocityConfidence = velocityM === null ? 'unknown'
      : (dependsOnFlow && flow.confidence === 'low') || (p.velocitySource && p.velocitySource !== 'measured') ? 'low'
      : !p.velocitySource ? 'unknown' : dependsOnFlow ? flow.confidence : 'high';
    const headM = pressureM + staticM + (velocityM ?? 0) + lossM;
    const partial = missing.length > 0;
    if (['unknown','unsynced'].includes(flow.source)) missing.push('flowSource');
    function error(side) {
      const grade = side + 'ClassPct', span = side + 'SpanKpa';
      if (p[grade] === undefined && p[span] === undefined) {
        missing.push(side + 'Gauge');
        return null;
      }
      const width = numeric(span, 1e-6, 1e9, 'pumpGauge');
      const errorKpa = numeric(grade, 1e-6, 100, 'pumpGauge') * width / 100;
      const reading = Math.abs(p[side + 'Kpa']);
      if ((errorKpa >= 0.1 * reading || reading > width) && !warnings.includes('checkRange')) warnings.push('checkRange');
      return errorKpa * metres;
    }
    const inErrorM = error('in'), outErrorM = error('out');
    const gaugeErrorM = inErrorM === null || outErrorM === null ? null : inErrorM + outErrorM;
    const designDeviationPct = p.designHeadM === undefined ? null
      : 100 * (headM / numeric('designHeadM', 1e-6, 1e6) - 1);
    if (Math.abs(designDeviationPct) > 15 + 32 * Number.EPSILON * 100) warnings.push('designMismatch');
    return { pumpPressure: p, pressureM, staticM, velocityM, lossM, headM, partial, missing, warnings,
      ...(mixed ? { inGaugeKpa: inPressure, outGaugeKpa: outPressure } : {}),
      flowSource: flow.source, velocityConfidence,
      fluidDensity, inErrorM, outErrorM, gaugeErrorM, designDeviationPct };
  }
  // Save row references, not the sample table. Never attach an exclusion log
  // to derived flow, pressure-derived head or a different selected pair.
  function dutySelection(v) {
    const d = v.dutySelection;
    const invalid = () => fail('dutySelection', 'flowM3h');
    if (v.shaftSource !== 'pump' || v.pumpPressure !== undefined ||
        !d || typeof d !== 'object' || Array.isArray(d) ||
        Object.keys(d).some(k => !['line','total','zeroLines','flowM3h','headM'].includes(k)) ||
        d.flowM3h !== v.flowM3h || d.headM !== v.headM || !Number.isFinite(v.flowM3h) ||
        !Number.isInteger(d.total) || d.total < 3 || d.total > 10000 ||
        !Number.isInteger(d.line) || d.line < 1 || d.line > d.total ||
        !Array.isArray(d.zeroLines) || !d.zeroLines.length || d.zeroLines.length > d.total - 2) invalid();
    let last = 0;
    for (const line of d.zeroLines) {
      if (!Number.isInteger(line) || line <= last || line > d.total || line === d.line) invalid();
      last = line;
    }
    return { total: d.total, line: d.line, zeroLines: d.zeroLines.slice(), flowM3h: d.flowM3h, headM: d.headM };
  }
  function shaftPoint(v, rated, poles, curve, split) {
    const selection = v.dutySelection === undefined ? null : dutySelection(v);
    const manual = v.shaftSource === undefined;
    const source = manual ? 'design' : v.shaftSource;
    if (typeof source !== 'string' || !Object.hasOwn(shaftFields, source)) fail('choice', 'shaftSource');
    const keys = shaftFields[source];
    const driven = source === 'pump' || source === 'fan';
    if (v.drivenCondition !== undefined &&
        (!driven || !['new', 'inService', 'serviced', 'aged'].includes(v.drivenCondition)))
      fail('choice', 'drivenCondition');
    if (v.minFlowM3h !== undefined && source !== 'pump') fail('motorShaftMixed', 'minFlowM3h');
    let head, flow, pumpCurve;
    if (v.pumpFlow !== undefined || v.pumpCurve !== undefined || v.pumpPressure !== undefined) {
      if (source !== 'pump') fail('pumpMixed', 'shaftSource');
      flow = pumpFlow(v);
    } else if (source === 'pump') checkPumpDuty(v.flowM3h, v.minFlowM3h);
    if (v.pumpPressure !== undefined) {
      head = pumpHead(v);
      if (head.partial && !head.pumpPressure.acceptPartial) fail('pumpPartial', 'acceptPartial');
      v = { ...v, headM: head.headM, fluidDensity: head.fluidDensity };
    }
    if (flow) v = { ...v, flowM3h: flow.flowM3h };
    if (v.pumpCurve !== undefined) {
      if (v.drivenEfficiency !== undefined) fail('pumpCurve', 'drivenEfficiency');
      if (!['manufacturer','measured','estimated'].includes(v.drivenEfficiencySource))
        fail('pumpCurveSource', 'drivenEfficiencySource');
      pumpCurve = pumpCurveAt(v.pumpCurve, v.flowM3h, v.headM);
      v = { ...v, drivenEfficiency: pumpCurve.efficiency };
    }
    if (shaftKeys.some((k) => v[k] !== undefined && !keys.includes(k))) fail('motorShaftMixed', 'shaftSource');
    if (v.drivenEfficiencySource !== undefined &&
        (!driven || !['measured', 'manufacturer', 'estimated'].includes(v.drivenEfficiencySource)))
      fail('choice', 'drivenEfficiencySource');
    const shaftInputs = {};
    for (const k of keys) {
      if (k === 'slipDuty') continue;
      shaftInputs[k] = k === 'shaftLoad' && split && v[k] === 0 ? 0 : validateField(v, k);
    }
    let shaftLoad;
    switch (source) {
      case 'torque':
        shaftLoad = 100 * (2 * Math.PI * v.torqueNm * v.rpm / 60000) / v.kw;
        break;
      case 'pump':
      case 'fan': {
        const pressure = source === 'pump' ? v.fluidDensity * g * v.headM : v.pressurePa;
        const shaft = (v.flowM3h / 3600) * pressure / 1000 / (v.drivenEfficiency / 100);
        shaftLoad = 100 * shaft / v.kw;
        break;
      }
      case 'slip': {
        if (v.slipDuty !== 'fixedCage' || v.start === 'vfd' || v.rpm >= v.syncRpm)
          fail('motorSlip', 'slipDuty');
        checkSlipSpeed({ ...v, poles }, v.frequency);
        const ratedDrop = v.syncRpm * (v.fullSlip / 100);
        // Compare in rpm before subtracting nearly equal speeds (e.g. 1500 and 1484.85).
        const atRated = Math.abs(v.rpm - (v.syncRpm - ratedDrop)) <= Number.EPSILON * v.syncRpm;
        shaftLoad = atRated ? 100 : (v.syncRpm - v.rpm) / ratedDrop * 100;
        break;
      }
      case 'input':
        shaftLoad = inverseLoad(v, rated, poles, curve, split);
        break;
      case 'current':
        shaftLoad = (v.runAmps / v.ratedAmps) * 100;
        break;
      case 'design':
        shaftLoad = v.shaftLoad;
        break;
    }
    // Resolve floating-point roundoff at the domain edges and light-load warning only.
    // Never round a manually entered percentage or map an overloaded point to the rating.
    if (source !== 'design') {
      for (const edge of [0.01, 30, 100])
        if (Math.abs(shaftLoad - edge) <= 4 * Number.EPSILON * edge) shaftLoad = edge;
    }
    // Keep the existing motor domain. Bare-motor P0 does not model a spinning pump at shutoff.
    if (source === 'pump' && shaftLoad < 0.01) fail('pumpLowDuty', 'flowM3h');
    if (!(split && shaftLoad === 0)) validateField({ shaftLoad }, 'shaftLoad');
    const low = head?.partial || flow?.confidence === 'unknown' || flow?.source === 'unsynced' ||
      flow?.source === 'affinity' || pumpCurve?.mismatch || head?.pumpPressure.velocitySource === 'unsynced';
    const shaftConfidence = manual ? 'unknown' : low
      ? 'low' : v.drivenEfficiencySource === 'estimated' || ['estimated','balance'].includes(flow?.source) ||
        head?.pumpPressure.velocitySource === 'estimated'
        ? 'medium' : confidenceBySource[source];
    return { shaftLoad, shaftInputs, shaftConfidence, shaftSource: manual ? 'unknown' : source,
      ...(selection ? { dutySelection: selection } : {}),
      ...(driven ? { drivenEfficiencySource: v.drivenEfficiencySource ?? 'unknown' } : {}),
      ...(v.drivenCondition !== undefined ? { drivenCondition: v.drivenCondition } : {}),
      ...(v.minFlowM3h !== undefined ? { minFlowM3h: v.minFlowM3h } : {}),
      ...(flow ? { pumpFlow: flow } : {}), ...(pumpCurve ? { pumpCurve } : {}),
      ...(head ? { pumpHead: head } : {}) };
  }
  const tests = ['noLoadKw', 'noLoadAmps', 'lineResistance'];
  function input(v) {
    if (!v || typeof v !== 'object') fail('format', 'motorPoint');
    const kw = validateField(v, 'kw'), qty = validateField(v, 'qty');
    const source = v.efficiencySource === undefined
      ? v.pointEfficiency !== undefined ? 'unknown' : v.noLoadKw !== undefined ? 'noLoad' : 'curve'
      : v.efficiencySource;
    const split = source === 'noLoad', curve = source === 'curve';
    if (![undefined, 2, 4, 6, 8].includes(v.poles)) fail('choice', 'poles');
    if (!split && tests.some((k) => v[k] !== undefined)) fail('motorTest', 'noLoadKw');
    if ((split || curve) && v.pointEfficiency !== undefined) fail('motorMixed', 'pointEfficiency');
    const warnings = [];
    const out = { efficiencySource: source, method: 'direct', warnings, confidence: 'unknown' };
    const assumedPoles = curve && v.poles === undefined;
    if (assumedPoles) warnings.push('assumedPoles');
    const poles = assumedPoles ? 4 : v.poles;
    if (poles !== undefined) out.poles = poles;
    if (poles && poles !== 4) warnings.push('poles');
    if (v.start === 'vfd') warnings.push('vfd');
    let rated = v.efficiency;
    if (v.ratedClass !== undefined) {
      const limit = ratedLimit(kw, v.ratedClass, v.poles, v.frequency, v.phases);
      if (rated !== undefined && rated !== limit) fail('motorRating', 'efficiency');
      rated = limit;
      out.ratedClass = v.ratedClass;
      warnings.push('ratedLimit');
      if (v.ratedClass !== 'IE2') warnings.push('highEfficiency');
    }
    Object.assign(out, shaftPoint(v, rated, poles, curve, split));
    const fraction = out.shaftLoad / 100;
    const shaftKw = kw * qty * fraction;
    out.shaftKw = shaftKw;
    if (fraction > 0 && fraction < 0.3) warnings.push('lowLoad');
    if (out.shaftSource === 'current') {
      warnings.push('currentEstimate');
      if (v.runAmps < v.ratedAmps / 2) warnings.push('reviewBelowHalf');
    }
    if (out.shaftSource === 'slip') {
      warnings.push('slipEstimate');
      // Compare speeds directly to avoid magnifying subtraction error at exactly half load.
      const halfSpeed = v.syncRpm - v.syncRpm * (v.fullSlip / 200);
      if (v.rpm - halfSpeed > Number.EPSILON * v.syncRpm) warnings.push('reviewBelowHalf');
    }
    if (out.drivenEfficiencySource === 'unknown') warnings.push('drivenUnknown');
    if (out.shaftSource === 'pump' && out.minFlowM3h === undefined) warnings.push('pumpLimitUnknown');
    if (out.drivenEfficiencySource === 'manufacturer' && ['inService', 'serviced', 'aged'].includes(out.drivenCondition))
      warnings.push('drivenService');
    if (out.shaftSource === 'input') warnings.push('inverseEstimate');
    if (!curve && !split) {
      if (!['unknown', 'manufacturer', 'measured', 'nameplate'].includes(source))
        fail('choice', 'efficiencySource');
      out.pointEfficiency = validateField(v, 'pointEfficiency');
      out.p = shaftKw / (out.pointEfficiency / 100);
      if (source !== 'unknown') out.confidence = source === 'nameplate' ? 'medium' : 'high';
    } else {
      if (fraction > 0 && rated === undefined) fail('motorRated', 'efficiency');
      if (fraction > 0) validateField({ efficiency: rated }, 'efficiency');
      const fullLoss = fraction > 0 ? kw / (rated / 100) - kw : null;
      out.confidence = v.ratedClass || v.start === 'vfd' || (curve && (fraction < 0.3 || poles !== 4 || assumedPoles))
        ? 'low' : 'medium';
      // Engineering review line for estimates only. Do not round the power or change measured P0.
      const belowQuarter = out.shaftSource === 'design' || out.shaftSource === 'unknown'
        ? fraction < 0.25 : 0.25 - fraction > Number.EPSILON;
      if (fraction > 0 && belowQuarter) {
        warnings.push('lightLoadEfficiency');
        out.confidence = 'low';
      }
      // A screening assumption for conventional 4-pole motors only. Never an input to the calculation.
      if (v.poles === 4 && v.start !== 'vfd' && !v.ratedClass && fraction > 0)
        out.checkKw = [0.25 * fullLoss, 0.31 * fullLoss];
      if (curve) {
        const fitted = curveAt(kw, poles, rated, fraction);
        if (!fitted) fail('motorCurveScope', 'poles');
        const { eta, curveHp } = fitted;
        out.method = 'motorMaster';
        out.curveHp = curveHp;
        out.assumedPoles = assumedPoles;
        if (curveHp.length > 1) warnings.push('interpolated');
        if (!(eta > 0 && eta <= 100)) fail('motorCurveRange', 'efficiency');
        out.pointEfficiency = eta;
        out.p = shaftKw / (eta / 100);
      } else {
        // Use measured total P0 for the zero-load intercept. Copper subtraction is diagnostic only.
        const p0 = validateField(v, 'noLoadKw');
        if (fraction > 0 && p0 > fullLoss) fail('motorLoss', 'noLoadKw');
        out.method = 'lossSplit';
        out.noLoadKw = p0;
        if (v.noLoadAmps !== undefined || v.lineResistance !== undefined) {
          if (v.noLoadAmps === undefined || v.lineResistance === undefined || (v.phases !== undefined && v.phases !== 3))
            fail('motorTest', 'lineResistance');
          const amps = validateField(v, 'noLoadAmps'), ohms = validateField(v, 'lineResistance');
          out.copperKw = 1.5 * amps ** 2 * ohms / 1000;
          if (out.copperKw >= p0) fail('motorCopper', 'lineResistance');
          out.constantKw = p0 - out.copperKw;
        }
        out.p = fraction === 0 ? qty * p0 : shaftKw + qty * splitLoss(p0, fullLoss, fraction);
        out.pointEfficiency = fraction === 0 ? null : (100 * shaftKw) / out.p;
        // Independent shape check only. It cannot change the selected P0-based result.
        if (poles && fraction > 0 && fraction < 1 && v.start !== 'vfd') {
          const check = curveAt(kw, poles, rated, fraction);
          if (check && check.eta > 0 && check.eta <= 100) {
            out.curveCheckKw = shaftKw / (check.eta / 100);
            out.curveHp = check.curveHp;
          }
        }
      }
    }
    out.lossKw = out.p - shaftKw;
    return out;
  }
  // Evaluate a derived load fraction in the forward direction, even when the
  // nominal fraction came from a meter. Keep the original efficiency model.
  function atShaftInput(load, point, key, target) {
    const { kw, qty, efficiency } = load;
    const { poles, shaftLoad, method, noLoadKw, shaftInputs, shaftSource } = point;
    const motor = { kw, qty, efficiency, poles, noLoadKw,
      pointEfficiency: method === 'direct' ? point.pointEfficiency : undefined };
    const driven = key === 'drivenEfficiency' || key === 'pumpInterpolation';
    const flow = key === 'flowM3h';
    const gauge = key === 'inGauge' ? 'inKpa' : key === 'outGauge' ? 'outKpa' : null;
    const pressure = point.pumpHead?.pumpPressure;
    const base = gauge ? pressure[gauge] : flow ? shaftInputs.flowM3h : driven ? shaftInputs.drivenEfficiency : shaftLoad;
    const curve = flow ? load.motorPoint.pumpCurve : undefined;
    if (flow && point.minFlowM3h !== undefined) target = Math.max(point.minFlowM3h, target);
    if (curve) target = Math.max(curve[0][0], Math.min(curve.at(-1)[0], target));
    const selected = method === 'motorMaster' && coefficients(kw, poles);
    let forbiddenPeak;
    if (selected) {
      const [a, b, c] = selected.abc;
      // At unusually high rated efficiencies the curve can cross 100% twice.
      // Stop at the first crossing, even if the far endpoint is valid again.
      const peak = c < 0 ? Math.sqrt(-a * b / c) - b : 1;
      if (peak > 0 && peak < 1 && curveAt(kw, poles, efficiency, peak, selected).eta > 100)
        forbiddenPeak = 100 * peak;
    }
    function evaluate(value) {
      try {
        let trial;
        if (gauge || flow) {
          // Recompute the head from raw readings. Never feed derived headM back as a second input.
          const q = flow ? value : shaftInputs.flowM3h;
          const eta = curve ? pumpCurveAt(curve, q).efficiency : shaftInputs.drivenEfficiency;
          trial = input({ ...motor, shaftSource, drivenEfficiency: eta,
            fluidDensity: shaftInputs.fluidDensity, flowM3h: flow ? value : shaftInputs.flowM3h,
            headM: pressure ? undefined : shaftInputs.headM,
            pumpPressure: gauge ? { ...pressure, [gauge]: value } : pressure });
        } else {
          trial = input(driven
            ? { ...motor, ...shaftInputs, shaftSource, drivenEfficiency: value }
            : { ...motor, shaftLoad: value });
        }
        if (forbiddenPeak !== undefined &&
            (shaftLoad - forbiddenPeak) * (trial.shaftLoad - forbiddenPeak) <= 0) return null;
        // Near 100%, the equivalent ratio x' = x · η / η' can round to the
        // other side of the curve boundary. Keep both forward forms usable.
        if (driven && forbiddenPeak !== undefined) {
          const x = Math.min(100, shaftLoad * shaftInputs.drivenEfficiency / value);
          if (curveAt(kw, poles, efficiency, x / 100, selected).eta > 100) return null;
        }
        return { value, kw: trial.p };
      } catch (e) {
        if (e.code === 'motorCurveRange' || e.code === 'pumpLowDuty' ||
            (e.code === 'range' && ['shaftLoad', 'headM'].includes(e.field)) ||
            (gauge && ['pumpAtmosphere', 'pumpHead'].includes(e.code))) return null;
        throw e;
      }
    }
    const stops = [target];
    if (flow) {
      const lo = Math.min(base, target), hi = Math.max(base, target);
      const nodes = [lo, ...(curve ?? []).map(r => r[0]).filter(q => lo < q && q < hi), hi];
      stops.push(...nodes.slice(1, -1));
      // Each segment has shaft power proportional to Q(a+bQ²)/η(Q), η linear.
      // The numerator of its derivative has derivative 6bQη(Q), so at most
      // one interior turn per segment. Check knots and turns in travel order.
      const b = pressure?.inDiameterMm ? point.pumpHead.velocityM / base ** 2 : 0;
      if (b && lo < hi) {
        const a = shaftInputs.headM - point.pumpHead.velocityM;
        const eta = q => curve ? pumpCurveAt(curve, q).efficiency : shaftInputs.drivenEfficiency;
        for (let i = 1; i < nodes.length; i++) {
          let left = nodes[i - 1], right = nodes[i];
          const x = left, y = eta(left), slope = (eta(right) - y) / (right - left);
          const sign = q => Math.sign((a + 3 * b * q ** 2) * (y + slope * (q - x)) -
            (a + b * q ** 2) * q * slope);
          const start = sign(left);
          if (start * sign(right) >= 0) continue;
          for (let j = 0; j < 56; j++) {
            const mid = (left + right) / 2;
            if (sign(mid) === start) left = mid;
            else right = mid;
          }
          stops.push((left + right) / 2);
        }
      }
      stops.sort((a,b) => target > base ? a-b : b-a);
    }
    let valid = { value: base, kw: point.p }, low = point.p, high = point.p;
    for (let end of stops) {
      const next = evaluate(end);
      if (!next) {
        // Stop at the first model boundary, including an overload inside the band.
        for (let i = 0; i < 56; i++) {
          const mid = (valid.value + end) / 2;
          if (mid === valid.value || mid === end) break;
          const trial = evaluate(mid);
          if (trial) valid = trial;
          else end = mid;
        }
        break;
      }
      valid = next;
      low = Math.min(low, valid.kw);
      high = Math.max(high, valid.kw);
    }
    return { ...valid, low: Math.min(low, valid.kw), high: Math.max(high, valid.kw) };
  }
  return { input, ratedLimit, shaftFields, shaftKeys, checkSlipSpeed, atShaftInput, pumpHead,
    pumpFlow, parsePumpCurve, pumpCurveAt };
});
