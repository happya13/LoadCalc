'use strict';
// Only engine codes and numeric results are rendered. Keep both strings safe for textContent.
globalThis.LoadCalcMotorLabels = ({ L, fmt }) => {
  const sources = new Map([
    ['manufacturer', L('Manufacturer', '厂家数据')],
    ['measured', L('Measured', '实测')],
    ['nameplate', L('Nameplate', '铭牌')],
    ['curve', L('MotorMaster+ estimate', 'MotorMaster+ 曲线估算')],
    ['noLoad', L('Loss estimate from measured P0', '实测 P0 锚定估算')],
  ]);
  const shaftSources = new Map([
    ['torque', L('A · Torque and speed', 'A · 扭矩与转速')],
    ['pump', L('B · Pump duty point', 'B · 泵工况')],
    ['fan', L('B · Fan duty point', 'B · 风机工况')],
    ['slip', L('C · Slip estimate', 'C · 转差率估算')],
    ['input', L('D · Inferred from measured input', 'D · 实测电输入反算')],
    ['current', L('E · Rough current-ratio estimate', 'E · 电流比粗估')],
    ['design', L('F · Design or experience', 'F · 设计或经验值')],
  ]);
  const confidence = new Map([
    ['high', L('High confidence', '高置信度')],
    ['mediumHigh', L('Medium-high confidence', '中高置信度')],
    ['medium', L('Medium confidence', '中置信度')],
    ['mediumLow', L('Medium-low confidence', '中低置信度')],
    ['low', L('Low confidence', '低置信度')],
  ]);
  const manual = L('Manual · source unspecified', '手填·来源未注明');
  const conditions = new Map([
    ['', L('Unspecified', '未注明')],
    ['new', L('New', '新装')],
    ['inService', L('In service, no overhaul', '在役未检修')],
    ['serviced', L('In service after overhaul', '在役已检修')],
    ['aged', L('Aged', '老化')],
  ]);
  const drivenSources = new Map([
    ['manufacturer', L('Manufacturer', '厂家数据')],
    ['measured', L('Measured', '实测')],
    ['estimated', L('Estimated', '估算')],
  ]);
  const flowSources = new Map([
    ...drivenSources,
    ['measured', L('Synchronous field reading (representativeness unchecked)', '同步现场读数（代表性未核）')],
    ['balance', L('Volume balance', '物料衡算')],
    ['affinity', L('Affinity law estimate', '相似工况推算')],
    ['unsynced', L('Nonconcurrent reading', '非同步读数')],
  ]);
  const flowSource = code => flowSources.get(code) ?? L('Source unspecified', '来源未注明');
  const grade = (code) => confidence.get(code) ?? L('Confidence unknown', '置信度未定');
  function selectionNote(d) {
    const runs = [];
    for (let i = 0; i < d.zeroLines.length; i++) {
      const first = d.zeroLines[i];
      while (d.zeroLines[i+1] === d.zeroLines[i] + 1) i++;
      runs.push(first === d.zeroLines[i] ? first : first + '–' + d.zeroLines[i]);
    }
    const count = d.zeroLines.length, used = d.total - count;
    return L(
      `Normal duty only. Used ${used}/${d.total} rows, selected row ${d.line}. Excluded ${count} zero-flow rows (${runs.join(', ')}). Their energy use is unknown.`,
      `仅正常工况。纳入 ${used}/${d.total} 行，选取原第 ${d.line} 行。排除 ${count} 行零流量记录（原第 ${runs.join('、')} 行），排除时段耗电量未知。`,
    );
  }
  const number = (n) => Number.isFinite(n) ? String(n) : '—';
  const rounded = (n, digits = 4) => Number.isFinite(n)
    ? (n < 0 ? '-' : '') + fmt(Math.abs(n), digits) : '—';
  const headSummary = (h) => h.partial
    ? L(`Partial head estimate ${rounded(h.headM)} m · low confidence`, `扬程部分估算 ${rounded(h.headM)} m · 低置信度`)
    : L(`Head from pressure readings ${rounded(h.headM)} m`, `压力表换算扬程 ${rounded(h.headM)} m`);
  const pressureTypes = new Map([
    ['gauge', L('gauge', '表压')],
    ['absolute', L('absolute', '绝压')],
    ['vacuum', L('vacuum magnitude (negative gauge)', '真空度（按负表压计）')],
  ]);
  // List only the assumptions covered by acceptPartial. Missing instrument
  // uncertainty or an unknown flow source do not require this confirmation.
  const partialInputs = new Map([
    ['velocityM', L('velocity head omitted', '动压差未计入')],
    ['sectionRiseM', L('equal section elevations assumed', '两截面假设等高')],
    ['inOffsetM', L('inlet gauge assumed level with its section', '进口表与截面假设等高')],
    ['outOffsetM', L('outlet gauge assumed level with its section', '出口表与截面假设等高')],
    ['fluidDensity', L('water density assumed', '采用清水密度假设')],
    ['lossM', L('section-to-flange losses omitted', '测量截面至泵法兰段损失未计入')],
  ]);
  const headWarnings = new Map([
    ['positiveInlet', L('Positive inlet pressure can be valid. For suction lift, verify the sign.', '进口正压可能正常。吸上工况请核对负号。')],
    ['waterDensity', L('Non-water fluid at 1,000 kg/m³. Verify density at operating temperature.', '其他介质填了 1,000 kg/m³，请核对工作温度下的实际密度。')],
    ['designMismatch', L('Head differs from design by over 15%. Check installation and readings. This threshold is an engineering assumption.', '扬程与设计值偏差超过 15%，请复核压力表安装及读数。提示线为工程假设。')],
    ['checkRange', L('Review gauge scales. A gauge limit is at least 10% of the absolute reading, or the reading magnitude exceeds the span. Span alone does not specify the upper limit.', '请复核仪表刻度。误差限达到读数绝对值的 10% 或以上，或读数绝对值超过量程跨度。仅凭跨度无法确定量程上限。')],
    ['uncheckedVacuum', L('Without local atmospheric pressure, positive absolute pressure cannot be confirmed.', '当地大气压未填，无法确认负表压或真空度对应的绝压为正。')],
  ]);
  function headDetails(h, preview = false) {
    const p = h.pumpPressure;
    const missing = new Set(h.missing);
    const notes = [headSummary(h)];
    if (h.partial && p.acceptPartial) {
      const accepted = [...partialInputs].filter(([key]) => missing.has(key)).map(([, text]) => text);
      notes.push(L(
        `Use of partial head for power confirmed in project (${accepted.join(', ')}).`,
        `项目已确认按部分扬程估算功率（${accepted.join('、')}）。`,
      ));
    }
    const reading = (side, title) => {
      const type = pressureTypes.get(p[side + 'Type']) ?? '—';
      const value = `${title}${type} ${number(p[side + 'Kpa'])} kPa`;
      const span = p[side + 'SpanKpa'];
      return Number.isFinite(span)
        ? `${value} (±${number(p[side + 'ClassPct'])}% × ${span} kPa)`
        : value + L(' (accuracy unknown)', '（仪表误差缺项）');
    };
    notes.push([reading('in', L('Inlet ', '进口')), reading('out', L('Outlet ', '出口'))].join(' · '));
    if (Number.isFinite(p.atmosphereKpa))
      notes.push(`${L('Local atmosphere', '当地大气压')} ${p.atmosphereKpa} kPa`);
    if ((p.inType === 'absolute') !== (p.outType === 'absolute')) notes.push(L(
      `Subtract local atmospheric pressure from absolute pressure first. Inlet / outlet gauge pressures ${rounded(h.inGaugeKpa)} / ${rounded(h.outGaugeKpa)} kPa.`,
      `绝压先减当地大气压，统一为表压后再相减。进口 / 出口表压 ${rounded(h.inGaugeKpa)} / ${rounded(h.outGaugeKpa)} kPa。`,
    ));
    const density = missing.has('fluidDensity') ? L('Assumed water density', '假设清水密度')
      : p.densitySource === 'water' ? L('Water density', '水的密度') : L('Fluid density', '介质密度');
    const flow = flowSource(h.flowSource ?? p.flowSource);
    notes.push(`${density} ${number(h.fluidDensity)} kg/m³`);
    if (!(Number.isFinite(p.inDiameterMm) && p.inDiameterMm !== p.outDiameterMm))
      notes.push(L(`Flow source · ${flow}`, `流量来源 · ${flow}`));
    notes.push(`${L('Pressure head difference', '压差项')} ${rounded(h.pressureM)} m`);
    if (Number.isFinite(h.gaugeErrorM)) notes.push(L(
      `Gauge limits alone sum to ±${rounded(h.gaugeErrorM)} m. Other errors excluded.`,
      `两表误差限合计 ±${rounded(h.gaugeErrorM)} m，仅计仪表误差。`,
    ));
    const basis = p.basis === 'flange' ? L('Flanges', '泵法兰') : L('Other sections', '其他测量截面');
    const height = (key) => missing.has(key) ? L('0 m assumed', '假设 0 m') : `${number(p[key])} m`;
    notes.push(L(
      `${basis} · Elevation correction ${rounded(h.staticM)} m (section rise ${height('sectionRiseM')}, outlet gauge offset ${height('outOffsetM')}, inlet gauge offset ${height('inOffsetM')})`,
      `${basis} · 高差修正 ${rounded(h.staticM)} m（截面高程差 ${height('sectionRiseM')}、出口表相对截面 ${height('outOffsetM')}、进口表相对截面 ${height('inOffsetM')}）`,
    ));
    if (Number.isFinite(p.inDiameterMm)) {
      const source = drivenSources.get(p.velocitySource) ?? flowSource(p.velocitySource);
      notes.push(`${L('Inlet / outlet inside diameters', '进口 / 出口管内径')} ${p.inDiameterMm} / ${number(p.outDiameterMm)} mm · ${source}`);
      if (p.inDiameterMm !== p.outDiameterMm)
        notes.push(L(`Flow for velocity head · ${flow}`, `动压差所用流量 · ${flow}`));
    }
    if (Number.isFinite(p.inVelocityMs)) notes.push(
      `${L('Inlet / outlet velocities', '进口 / 出口流速')} ${p.inVelocityMs} / ${number(p.outVelocityMs)} m/s · ${drivenSources.get(p.velocitySource) ?? flowSource(p.velocitySource)}`,
    );
    notes.push(Number.isFinite(h.velocityM)
      ? `${L('Velocity head difference', '动压差')} ${rounded(h.velocityM)} m · ${grade(h.velocityConfidence)}`
      : L('Velocity head omitted. Faster outlet flow raises head, slower outlet flow lowers it. No guaranteed lower bound.',
        '动压差未计入。出口流速较高时会低估扬程，较低时会高估，不能保证下界。'));
    if (p.basis === 'other') notes.push(missing.has('lossM')
      ? L('Losses from measuring sections to pump flanges omitted. Head may be underestimated.', '测量截面至泵法兰段损失未计入，扬程可能低估。')
      : L(`Loss added from both measuring sections to pump flanges only · ${rounded(h.lossM)} m. Exclude the rest of the system.`,
        `测量截面至泵法兰段损失合计 ${rounded(h.lossM)} m，不含其余系统管损。`));
    if (Number.isFinite(h.designDeviationPct))
      notes.push(`${L('Design head', '设计扬程')} ${number(p.designHeadM)} m · ${L('Deviation', '偏差')} ${rounded(h.designDeviationPct, 2)}%`);
    for (const flag of h.warnings ?? []) if (headWarnings.has(flag)) notes.push(headWarnings.get(flag));
    return preview ? notes.join('\n') : notes.join(' · ').replaceAll('。 · ', '。').replaceAll('. · ', '. ');
  }
  const flowSummary = f => [`${L('Flow', '流量')} ${rounded(f.flowM3h)} m³/h`, flowSource(f.source), grade(f.confidence)].join(' · ');
  const curveMethod = c => c.interpolated
    ? L('Linear interpolation estimate', '线性插值估算') : L('Exact curve point', '按曲线表点取值');
  function flowDetails(f) {
    const summary = L(`Flow source · ${flowSource(f.source)}`, `流量来源 · ${flowSource(f.source)}`);
    if (f.source === 'measured') return summary + L(
      '. The ±10% engineering scenario covers representativeness. Check meter accuracy separately.',
      '。±10% 为时段代表性工程假设，流量计精度须另核。',
    );
    if (f.source === 'balance') return summary + L(
      ` · ${number(f.volumeM3)} m³ net in ${number(f.elapsedSeconds)} s per pump. Check the balance for other inflows, withdrawals and recirculation.`,
      ` · 单泵 ${number(f.elapsedSeconds)} s 内净输送 ${number(f.volumeM3)} m³。请核实是否已计及其他进水、取水和回流。`,
    );
    if (f.source === 'affinity') return summary + L(
      ` · ${number(f.referenceFlowM3h)} m³/h × ${number(f.actualRpm)} / ${number(f.referenceRpm)} (actual / reference rpm). Similar operation confirmed for the same pump. Check fluid properties, cavitation margin and changes in system head.`,
      ` · ${number(f.referenceFlowM3h)} m³/h × ${number(f.actualRpm)} / ${number(f.referenceRpm)}（实际转速 / 参考转速）。已确认同泵相似工况，请复核介质性质、汽蚀裕度和系统扬程变化。`,
    );
    if (f.source === 'unsynced') return summary + L(
      '. Verify with simultaneous flow and head readings. No uncertainty band assigned.',
      '。请补充流量与扬程的同步读数。非同步流量缺少区间依据。',
    );
    return '';
  }
  function curveDetails(c) {
    const interval = c.interpolated ? ` · ${number(c.lowQ)}–${number(c.highQ)} m³/h` : '';
    const method = curveMethod(c);
    const review = c.mismatch ? L(
      ' Head deviation exceeds 15%. Check speed, impeller and curve suitability. The threshold is an engineering assumption.',
      '扬程偏差超过 15%，请复核转速、叶轮和曲线适用性。提示线为工程假设。',
    ) : '';
    return L(
      `Pump Q–H–η · ${method}${interval}. At ${rounded(c.flowM3h)} m³/h, η = ${rounded(c.efficiency)}%. Curve head ${rounded(c.headM)} m, operating head deviation ${rounded(c.deviationPct, 2)}% relative to the curve. Power uses operating head.`,
      `泵 Q–H–η · ${method}${interval}。流量 ${rounded(c.flowM3h)} m³/h 时，η = ${rounded(c.efficiency)}%。曲线扬程 ${rounded(c.headM)} m，工作点扬程相对曲线偏差 ${rounded(c.deviationPct, 2)}%。功率按工作点扬程计算。`,
    ) + review + (c.interpolated ? L(
      ' The separate ±5% efficiency scenario is an engineering assumption. Sparse points or strong curvature can produce larger errors.',
      '插值按泵效率相对 ±5% 单独试算，属统一工程假设。表点稀疏或曲率大时误差可能更大。',
    ) : '');
  }
  function summary(x) {
    const unloaded = x.pointEfficiency === null;
    const percent = Number.isFinite(x.pointEfficiency) ? fmt(x.pointEfficiency, 2) + '%' : '—';
    const efficiency = unloaded
      ? L('No load · efficiency N/A', '空载·效率不适用')
      : `${L('Operating efficiency', '工作点效率')} ${percent}`;
    const source = unloaded && x.efficiencySource === 'noLoad'
      ? L('Measured P0', '实测 P0')
      : sources.get(x.efficiencySource) ?? manual;
    const efficiencyText = [efficiency, source, grade(x.confidence)].join(' · ');
    if (!Number.isFinite(x.shaftLoad)) return efficiencyText;
    const below = x.warnings?.includes('reviewBelowHalf');
    const shaftGrade = x.shaftSource !== 'slip' ? grade(x.shaftConfidence) : below
      ? L('Below 50% · verify with torque or process data', '低于 50% · 请用扭矩或工艺数据复核')
      : L('Medium only for fixed-frequency, constant-torque cage motors with accurate full-load slip and estimated load ≥50%',
          '中置信度仅限工频恒转矩笼型感应机、满载滑差准确且估值 ≥50%');
    const light = x.warnings?.includes('lightLoadEfficiency');
    const loadText = below && x.shaftLoad >= 49.995 ? '<50' :
      light && x.shaftLoad >= 24.995 ? '<25' : fmt(x.shaftLoad, 2);
    const shaftText = [
      `${L('Shaft load', '轴负载率')} ${loadText}%`,
      shaftSources.get(x.shaftSource) ?? manual,
      shaftGrade,
      ...(below && x.shaftSource === 'current' ? [L('Below 50% · review required', '低于 50% · 请复核')] : []),
    ].join(' · ');
    const parts = [shaftText];
    if (x.pumpFlow) parts.push(flowSummary(x.pumpFlow));
    if (x.dutySelection) parts.push(L('Normal duty only · zero-flow rows excluded', '仅正常工况 · 已排除零流量行'));
    if (x.pumpHead) parts.push(headSummary(x.pumpHead));
    if (x.drivenEfficiencySource) {
      const title = x.shaftSource === 'pump' ? L('Pump efficiency', '泵效率') : L('Fan efficiency', '风机效率');
      const basis = drivenSources.get(x.drivenEfficiencySource) ?? L('Source unspecified · verify', '来源未注明 · 请复核');
      const origin = x.pumpCurve ? `${L('Curve source', '曲线来源')} · ${basis} · ${curveMethod(x.pumpCurve)}` : basis;
      parts.push(`${title} ${fmt(x.shaftInputs.drivenEfficiency, 2)}% · ${origin}`);
      const condition = conditions.get(x.drivenCondition ?? '');
      parts.push(L(`Equipment condition · ${condition}`, `设备状态 · ${condition}`));
      if (x.warnings?.includes('drivenService'))
        parts.push(L('No allowance for in-service changes', '厂家效率未计在役偏离'));
      if (x.shaftSource === 'pump') parts.push(x.minFlowM3h === undefined
        ? L('Minimum flow unknown · check near shutoff', '最低适用流量未注明 · 近关阀请复核')
        : L(`Minimum flow ${number(x.minFlowM3h)} m³/h`, `最低适用流量 ${number(x.minFlowM3h)} m³/h`));
    }
    if (light) parts.push(L('Light load · verify estimated efficiency', '轻载 · 请复核估算效率'));
    return [...parts, efficiencyText].join(' | ');
  }

  function shaftDetails(x) {
    const inputs = x.shaftInputs ?? {};
    const value = (key) => Number.isFinite(inputs[key]) ? String(inputs[key]) : '—';
    switch (x.shaftSource) {
      case 'torque':
        return L(
          `Per motor · ${value('torqueNm')} N·m at ${value('rpm')} rpm`,
          `单台扭矩 ${value('torqueNm')} N·m，转速 ${value('rpm')} r/min`,
        );
      case 'pump':
        if (x.pumpHead) return L(
          `Per pump · ${value('flowM3h')} m³/h, pump efficiency ${value('drivenEfficiency')}%. Direct coupling only. Enter motor efficiency separately.`,
          `单泵流量 ${value('flowM3h')} m³/h，泵效率 ${value('drivenEfficiency')}%。仅限直联，泵效率与电机效率分别取值。`,
        );
        return L(
          `Per pump · ${value('flowM3h')} m³/h, head ${value('headM')} m, density ${value('fluidDensity')} kg/m³, pump efficiency ${value('drivenEfficiency')}%. Direct coupling only. Enter motor efficiency separately.`,
          `单泵流量 ${value('flowM3h')} m³/h，扬程 ${value('headM')} m，密度 ${value('fluidDensity')} kg/m³，泵效率 ${value('drivenEfficiency')}%。仅限直联，泵效率与电机效率分别取值。`,
        );
      case 'fan':
        return L(
          `Per fan · ${value('flowM3h')} m³/h, pressure ${value('pressurePa')} Pa, fan efficiency ${value('drivenEfficiency')}%. Direct coupling only. Enter motor efficiency separately.`,
          `单台风机风量 ${value('flowM3h')} m³/h，风压 ${value('pressurePa')} Pa，风机效率 ${value('drivenEfficiency')}%。仅限直联，风机效率与电机效率分别取值。`,
        );
      case 'slip':
        return L(
          `Synchronous speed ${value('syncRpm')} rpm, measured speed ${value('rpm')} rpm, full-load slip ${value('fullSlip')}%. Requires fixed-frequency, constant-torque operation of a squirrel-cage induction motor. Verify full-load slip and nameplate speed.`,
          `同步转速 ${value('syncRpm')} r/min，实测转速 ${value('rpm')} r/min，满载转差率 ${value('fullSlip')}%。仅限工频恒转矩笼型感应机，须核实满载转差率及铭牌转速。`,
        );
      case 'input':
        return L(
          `Measured input ${value('measuredKw')} kW/motor. This reading was used to infer load and cannot independently validate the result. Relative errors can grow at light load.`,
          `单台实测电输入 ${value('measuredKw')} kW。该读数已用于反算，不可用于独立验证。轻载时相对误差可能放大。`,
        );
      case 'current':
        return L(
          `Running current ${value('runAmps')} A, rated current ${value('ratedAmps')} A per motor. Rough estimate only, unreliable at low load. Even a ratio ≥50% can hide light loading.`,
          `单台运行电流 ${value('runAmps')} A，额定电流 ${value('ratedAmps')} A。仅供粗估，低负载不可信。电流比 ≥50% 仍不能排除轻载。`,
        );
      case 'design':
        return L(
          `Assumed shaft load ${value('shaftLoad')}%. Check against operating data.`,
          `设计或经验轴负载率 ${value('shaftLoad')}%，请用运行数据复核。`,
        );
      default:
        return '';
    }
  }

  const warnings = new Map([
    ['lowLoad', L('Check at light load', '轻载需复核')],
    ['lightLoadEfficiency', L(
      'Below the 25% shaft-load review line, estimated efficiency has low confidence. Iron losses may account for more of the losses. Check measured efficiency at this load.',
      '轴负载率低于 25% 工程提示线，轻载效率估算置信度低。铁耗占比可能上升，建议复核或使用该工作点的实测效率。',
    )],
    ['drivenService', L(
      'If actual efficiency is lower than catalog efficiency, input power may be higher. Check measurements at the current duty.',
      '若在役效率低于厂家值，实际电输入可能更高。请按当前工况复测。',
    )],
    ['vfd', L('Account for drive losses separately', '变频器损耗另计')],
    ['poles', L('Check suitability for this pole count', '复核该极数的适用性')],
    ['ratedLimit', L('Rated efficiency uses the class minimum', '额定效率取等级下限')],
    ['highEfficiency', L('Check the manufacturer’s high-efficiency curve', '高效电机请核对厂家曲线')],
  ]);
  function details(x, includeHead = true) {
    const notes = [];
    const shaft = shaftDetails(x);
    if (shaft) notes.push(shaft);
    if (x.dutySelection) notes.push(selectionNote(x.dutySelection));
    const flow = x.pumpFlow && flowDetails(x.pumpFlow);
    if (flow) notes.push(flow);
    if (x.pumpCurve) notes.push(curveDetails(x.pumpCurve));
    if (includeHead && x.pumpHead) notes.push(headDetails(x.pumpHead), L(
      'Check that sensing lines are filled with the pumped liquid, vented and clear. Use straight runs away from elbows, valves, reducers and tees.',
      '确认引压管充满泵送介质，已排气且畅通。取压点选直管段，避开弯头、阀门、变径和三通。',
    ));
    return motorNotes(x, notes);
  }
  // The editor already shows shaft inputs and pump checks beside their fields.
  function editorNotes(x) {
    return motorNotes(x, x.dutySelection ? [selectionNote(x.dutySelection)] : []);
  }
  function motorNotes(x, notes) {
    const flags = new Set(x.warnings);
    if (flags.has('lightLoadEfficiency')) flags.delete('lowLoad');
    if (['IE2', 'IE3', 'IE4'].includes(x.ratedClass)) notes.push(x.ratedClass);
    if (Number.isInteger(x.poles)) {
      const poles = L(`${x.poles}-pole`, `${x.poles} 极`);
      notes.push(x.assumedPoles || flags.has('assumedPoles') ? L(`Assumed ${poles}`, `假设 ${poles}`) : poles);
    }
    if (Array.isArray(x.curveHp) && x.curveHp.length && x.curveHp.every(Number.isFinite)) {
      if (Number.isFinite(x.curveCheckKw)) notes.push(L(
        `MotorMaster+ cross-check only · ${fmt(x.curveCheckKw, 3)} kW for the row`,
        `MotorMaster+ 另算整行输入 ${fmt(x.curveCheckKw, 3)} kW，仅作对照`,
      ));
      const hp = x.curveHp.map((n) => fmt(n, 2)).join('–') + ' hp';
      notes.push(x.curveHp.length > 1
        ? L(`${hp} log interpolation`, `${hp} 对数插值`)
        : L(`${hp} curve`, `${hp} 曲线`));
    }
    const unit = (n) => `${fmt(n, 4)} ${L('kW/motor', 'kW/台')}`;
    if (Number.isFinite(x.noLoadKw)) notes.push(`${L('Measured no-load input P0', '实测空载输入 P0')} ${unit(x.noLoadKw)}`);
    if (Number.isFinite(x.copperKw) && Number.isFinite(x.constantKw))
      notes.push(L(
        `No-load copper loss ${unit(x.copperKw)}, remainder ${unit(x.constantKw)} for reference`,
        `空载铜耗 ${unit(x.copperKw)}，扣铜后合计 ${unit(x.constantKw)}，仅供参考`,
      ));
    if (Array.isArray(x.checkKw) && x.checkKw.length === 2 && x.checkKw.every(Number.isFinite)) {
      const range = `${fmt(x.checkKw[0], 4)}–${unit(x.checkKw[1])}`;
      notes.push(L(
        `Check only. Assuming 25–31% of full-load losses gives ${range} for iron and mechanical losses. Measure P0 separately.`,
        `按满载损耗的 25–31% 假设校核，铁耗与机械损耗合计约 ${range}，不可替代 P0`,
      ));
    }
    notes.push(L('Motor input for the whole row', '电机端输入按整行计'));
    for (const flag of flags) if (warnings.has(flag)) notes.push(warnings.get(flag));
    return notes.join(' · ').replaceAll('。 · ', '。').replaceAll('. · ', '. ');
  }
  return { summary, details, editorNotes, headDetails, grade, flowSource, selectionNote, conditions: [...conditions] };
};
