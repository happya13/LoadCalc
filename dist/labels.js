'use strict';
globalThis.LoadCalcLabels = function ({ E, L, esc, edition, stages = E.stages }) {
  const labels = {
    name: ['Load name', '负载名称'],
    projectName: ['Project name', '项目名称'],
    templateName: ['Template name', '模板名称'],
    type: ['Load type', '负载类型'],
    customType: ['Custom load type', '自定义负载类型'],
    behavior: ['Calculation behavior', '计算方式'],
    kw: ['Rated power per unit', '单机额定功率'],
    qty: ['Quantity', '设备数量'],
    pf: ['Running power factor', '运行功率因数'],
    efficiency: ['Efficiency', '效率'],
    motorPoint: ['Motor operating point', '电机工作点法'],
    shaftLoad: ['Shaft load', '轴负载率'],
    shaftSource: ['Shaft load source', '轴负载率来源'],
    torqueNm: ['Measured motor shaft torque', '电机轴实测扭矩'],
    rpm: ['Measured speed', '实测转速'],
    flowM3h: ['Flow per unit', '单台流量'],
    minFlowM3h: ['Minimum applicable flow per pump (optional)', '单泵最低适用流量（可选）'],
    drivenCondition: ['Pump or fan condition', '泵或风机设备状态'],
    pumpFlow: ['Pump flow basis', '单泵流量依据'],
    volumeM3: ['Net volume per pump', '单泵净输送体积'],
    elapsedSeconds: ['Elapsed time', '对应时长'],
    referenceFlowM3h: ['Reference flow per pump', '参考工况单泵流量'],
    referenceRpm: ['Reference speed', '参考转速'],
    actualRpm: ['Actual speed', '实际转速'],
    similar: ['Confirm similar operation', '确认相似工况'],
    pumpCurve: ['Pump Q–H–η curve', '泵 Q–H–η 曲线'],
    pumpInterpolation: ['Pump efficiency interpolation', '泵效率插值'],
    headM: ['Pump head', '泵扬程'],
    fluidDensity: ['Fluid density', '介质密度'],
    pumpPressure: ['Pump pressure readings', '泵进出口压力读数'],
    inKpa: ['Inlet reading', '进口压力读数'],
    outKpa: ['Outlet reading', '出口压力读数'],
    inType: ['Inlet pressure type', '进口压力类型'],
    outType: ['Outlet pressure type', '出口压力类型'],
    atmosphereKpa: ['Local atmospheric pressure', '当地大气压'],
    basis: ['Measuring sections', '测量截面基准'],
    sectionRiseM: ['Section elevation, outlet − inlet', '截面高程差（出口减进口）'],
    inOffsetM: ['Inlet gauge height above section', '进口表高减进口截面高'],
    outOffsetM: ['Outlet gauge height above section', '出口表高减出口截面高'],
    lossM: ['Both sections to pump flanges · total loss', '测量截面至泵法兰段损失（两侧合计）'],
    densitySource: ['Fluid density basis', '介质密度依据'],
    flowSource: ['Flow source', '流量来源'],
    velocitySource: ['Bore or velocity source', '管内径或流速来源'],
    inDiameterMm: ['Inlet inside diameter', '进口管内径'],
    outDiameterMm: ['Outlet inside diameter', '出口管内径'],
    inVelocityMs: ['Inlet velocity', '进口流速'],
    outVelocityMs: ['Outlet velocity', '出口流速'],
    designHeadM: ['Design head (optional)', '设计或目录扬程（可选）'],
    inClassPct: ['Inlet accuracy class (±% of span)', '进口表精度等级（±% 量程）'],
    outClassPct: ['Outlet accuracy class (±% of span)', '出口表精度等级（±% 量程）'],
    inSpanKpa: ['Inlet gauge span', '进口表量程跨度'],
    outSpanKpa: ['Outlet gauge span', '出口表量程跨度'],
    inGauge: ['Inlet pressure gauge', '进口压力表'],
    outGauge: ['Outlet pressure gauge', '出口压力表'],
    velocityM: ['Velocity head difference', '动压差'],
    pressurePa: ['Fan pressure rise', '风机压升'],
    drivenEfficiency: ['Pump or fan efficiency at this load', '泵或风机工作点效率'],
    drivenEfficiencySource: ['Pump or fan efficiency source', '泵或风机效率来源'],
    syncRpm: ['Synchronous speed', '同步转速'],
    fullSlip: ['Full-load slip', '满载滑差率'],
    runningSlip: ['Operating slip', '运行滑差率'],
    slipDuty: ['Motor and duty confirmation', '电机及工况确认'],
    measuredKw: ['Measured input per motor', '单台电机端实测有功输入'],
    runAmps: ['Running line current', '运行线电流'],
    ratedAmps: ['Rated line current', '额定线电流'],
    pointEfficiency: ['Efficiency at this load', '工作点效率'],
    efficiencySource: ['Operating efficiency source', '工作点效率来源'],
    ratedClass: ['Rated efficiency basis', '额定效率依据'],
    poles: ['Motor poles', '电机极数'],
    noLoadKw: ['Measured no-load input per motor', '单台实测空载输入 P₀'],
    noLoadAmps: ['No-load line current', '空载线电流'],
    lineResistance: ['Line-to-line DC resistance', '端子间直流电阻'],
    ratedPf: ['Rated true power factor', '额定真实功率因数'],
    method: ['Calculation method', '负载计算方法'],
    demand: ['Demand factor Kd', '需要系数 Kd'],
    utilization: ['Utilization factor Ku', '利用系数 Ku'],
    maxFactor: ['Maximum factor Kmax', '最大系数 Kmax'],
    area: ['Floor area', '计算面积'],
    density: ['Active load density', '单位面积有功功率'],

    step: ['Starting step', '启动步骤'],
    stepCount: ['Starting steps', '启动步骤数'],
    start: ['Starting method', '启动方式'],
    customStart: ['Custom starting method', '自定义启动方式'],
    rechargeKw: ['AC recharge input per UPS', '单台 UPS 回充输入功率'],
    startAmps: ['Starting current per motor', '单台电机启动电流'],
    startFactor: ['Starting current multiplier', '启动电流倍数'],
    startPf: ['Starting power factor', '启动功率因数'],
    frequency: ['Rated frequency', '额定频率'],
    voltage: ['Rated voltage', '额定电压'],
    altitude: ['Altitude', '海拔高度'],
    temperature: ['Ambient temperature', '环境温度'],
    targetLoad: ['Target maximum utilization', '目标最大负载率'],
    phases: ['Supply phases', '供电相制'],
    voltageDip: ['Allowable voltage dip', '允许电压骤降'],
    duty: ['Supply use', '供电用途'],
    loads: ['Loads', '负载'],
    templates: ['Templates', '模板'],
    project: ['Project', '项目'],
    load: ['Load', '负载'],
    id: ['ID', '编号'],
    phase: ['Connection', '接相方式'],
    zone: ['Coverage area (optional)', '覆盖范围（可选）'],
    itemCode: ['Unique equipment ID (optional)', '唯一设备编号（可选）'],
    timing: ['Motor startup profile', '电机启动过程'],
    timeSeries: ['Time-series simulation', '时序仿真'],
    startDelay: ['Delay in step', '步内延时'],
    startSeconds: ['Stage 1 duration', '首段时长'],
    secondSeconds: ['Stage 2 duration', '次段时长'],
    secondAmps: ['Stage 2 line current / unit', '次段单台线电流'],
    secondPf: ['Stage 2 PF', '次段功率因数'],
    thdi: ['Current THD (THDi)', '电流总谐波畸变率 THDi'],
    pfBasis: ['PF convention', '上方 PF 定义'],
    matrix: ['Kmax matrix (ascending axes and complete rows)', 'Kmax 矩阵（坐标须递增且数据完整）'],
    parameters: ['Reference library', '工程参数库'],
    kp: ['Active coincidence Kp', '有功同时系数 Kp'],
    kq: ['Reactive coincidence Kq', '无功同时系数 Kq'],
    cases: ['Operating modes', '运行工况'],
    source: ['Source and revision', '依据及版本'],
    parent: ['Parent node', '上级节点'],
    network: ['Distribution structure', '配电结构'],
  };
  const logo = edition.logo ? `<img src="${esc(edition.logo)}" alt="">` : '';
  const wordmark = () => `<strong class="loadcalc-name">${logo}${esc(edition.name)}</strong>`;
  const label = (k) => (labels[k] ? L(...labels[k]) : k);
  const methods = {
    demand: ['Demand factor', '需要系数法'],
    utilization: ['Utilization factor', '利用系数法'],
    area: ['Power per unit area', '单位面积功率法'],
  };
  const methodHints = {
    _motorPoint: [
      'Check efficiency and PF at the same load.',
      '效率和功率因数须对应同一工作点。',
    ],
    demand: ['P = full electrical input × Kd', '计算有功 = 设备组满载输入 × Kd'],
    utilization: ['P = full electrical input × Ku × Kmax', '计算有功 = 设备组满载输入 × Ku × Kmax'],
    area: [
      'Avoid double counting equipment. No extra inrush assumed.',
      '已计入的设备勿重复添加。此方法不另计启动冲击。',
    ],
  };
  const methodBasis = {
    demand: [
      'Demand factor method · P = Pe × Kd. Use one demand factor per group.',
      '需要系数法 · P = Pe × Kd。每组设备的需要系数只应用一次。',
    ],
    utilization: [
      'Utilization factor method · Mean P = Pe × Ku. Design P = mean P × Kmax. PF refers to design load.',
      '利用系数法 · 平均有功 = Pe × Ku，计算有功 = 平均有功 × Kmax。PF 取计算负荷下的功率因数。',
    ],
    area: [
      'Power per unit area · P (kW) = area (m²) × design density (W/m²) ÷ 1000. Area entries add no extra inrush and do not count as equipment.',
      '单位面积功率法 · P（kW）= 面积（m²）× 计算功率密度（W/m²）÷ 1000。区域按计算值投入，不额外估算启动冲击，不计入设备台数。',
    ],
  };
  for (const { labelKey, display } of Object.values(E.methods)) {
    if (!display) continue;
    methods[labelKey] = display.name;
    methodHints[labelKey] = display.hint;
    methodBasis[labelKey] = display.formula;
  }
  const fieldHints = {
    shaftLoad: ['0% requires measured no-load input.', '填 0 须提供实测空载输入。'],
    pointEfficiency: ['In Auto, leave blank to estimate.', '自动模式留空则估算。'],
    ratedPf: ['For starting current estimates.', '用于估算启动电流。'],
    maxFactor: ['Fallback if group lookup fails.', '整组查表失败时用此值。'],
    demand: ['For Kd = 0.8, enter 80.', 'Kd = 0.8 时填 80。'],
  };
  const fieldHint = (key) => (fieldHints[key] ? L(...fieldHints[key]) : '');
  const motorErrors = {
    dutySelection: ['The saved zero-flow exclusion record does not match this pump duty.', '零流量排除记录无效或与当前泵工况不符。'],
    pumpHead: ['Check pump readings, signs, units and head. Enter vacuum as a positive magnitude.', '请核对泵的压力读数、符号、单位和扬程。真空度填正值。'],
    pumpPartial: ['Complete the missing head inputs or confirm use of the partial estimate.', '请补齐扬程修正项，或确认采用有缺项的扬程估算。'],
    pumpMixed: ['Choose either direct head or pressure readings.', '直接填写扬程和压力表换算只能选一种。'],
    pumpAtmosphere: ['Enter local atmospheric pressure for mixed references. All absolute pressures must be positive.', '绝压与表压或真空度并用时须填当地大气压。换算后的绝压须为正。'],
    pumpVelocity: ['Enter both inside diameters or both velocities. Use one pair only.', '请成对填写进出口管内径或流速，只能选一组。'],
    pumpGauge: ['For each gauge, enter accuracy class and span together.', '每只压力表的精度等级与量程跨度须成对填写。'],
    pumpFlow: ['Check the selected pump flow method, units and required inputs. Use one method per pump.', '请核对单泵流量的取值方法、单位和必填数据，每台泵仅选一种方法。'],
    pumpShutoff: ['Zero flow or shutoff. A running pump may still draw power. Q × H cannot capture recirculation losses. Use shaft power for this duty or measured electrical input.', '零流量或关阀时，运行中的泵仍可能耗电。Q × H 无法反映回流损耗。请改用该工况的轴功率或实测电输入。'],
    pumpMinFlow: ['Below the specified minimum flow for this pump. Check bypass flow and use shaft power or measured electrical input at this duty.', '流量低于该泵最低适用流量，停止工艺推算。请核对旁路流量，改用该工况的轴功率或实测电输入。'],
    pumpLowDuty: ['Calculated shaft load is below 0.01%. Check flow, head and units. Near shutoff, use measured pump shaft power or electrical input. Bare motor P0 does not include pump losses.', '推算的轴负载率低于 0.01%，请核对流量、扬程与单位。近关阀请改用实测轴功率或电输入，电机空载 P₀ 不含泵损耗。'],
    pumpSimilarity: ['Confirm comparable operating points on the same pump, similar liquid properties and adequate cavitation margin.', '请确认同一台泵的相似工况、介质性质相近且汽蚀裕度充足。'],
    pumpCurve: ['Check the Q–H–η rows and units. Flow must increase strictly. Leave direct pump efficiency blank.', '请核对 Q–H–η 各行及单位。流量须严格递增，直接填写的泵效率须留空。'],
    pumpCurveRange: ['Flow is outside the pump curve. Check the operating point or supply a curve covering this flow. No extrapolation.', '流量超出泵曲线范围，不外推。请复核工况或补充覆盖该流量的曲线。'],
    pumpCurveSource: ['Select a source for the pump curve (manufacturer, measured or estimated).', '请选择泵曲线来源（厂家、实测或估算）。'],
    motorShaftSource: ['Stored confidence conflicts with the shaft load source.', '保存的置信标记与轴负载率来源不符。'],
    motorShaftMixed: ['Use only the inputs for the selected shaft load source.', '仅可填写所选轴负载率来源的参数。'],
    motorSlip: ['Confirm fixed-frequency, constant-torque cage induction operation and speed below synchronous speed. Exclude VFDs.', '请确认工频恒转矩笼型感应电机，实测转速须低于同步转速。变频不适用。'],
    motorSync: ['Check synchronous speed against supply frequency and pole count, including the 4-pole curve default.', '同步转速与供电频率或极数不符，请核对。未选极数时曲线按 4 极估算。'],
    motorInverse: ['To infer shaft load, select MotorMaster+ or measured P0. A single efficiency point cannot define the curve.', '反推轴负载率请选择 MotorMaster+ 或实测 P₀ 模型。单个效率点无法确定曲线。'],
    motorInverseRange: ['Input outside the supported range. Check kW per motor and model selection.', '实测电输入超出模型范围。请核对单台 kW 和所选效率模型。'],
    motorInverseShape: ['Cannot establish a unique shaft load. Check the input power curve.', '无法确认唯一轴负载率，请复核电输入曲线。'],
    motorSource: ['The stored method or confidence does not match the efficiency inputs.', '保存的效率方法或置信标记与输入条件不符。'],
    motorCurveScope: ['No matching curve. Use 4 poles at 1–125 hp or 8 poles at 1 hp, or supply efficiency or measured P0.', '该规格没有对应曲线。支持 4 极 1–125 hp 或 8 极 1 hp。请改填工作点效率或实测空载输入。'],
    motorRated: ['Enter rated efficiency or select a verified class and pole count.', '请填写额定效率，或选择已核实的能效等级和极数。'],
    motorRating: ['Class minima require 50 Hz, three phases, 4 poles and a listed rating (0.75–90 kW). Check the rated efficiency.', '等级下限只支持三相 50 Hz、明确选定 4 极且功率与表列档位相符（0.75–90 kW）。请核对额定效率。'],
    motorCurveRange: ['Estimated efficiency falls outside physical limits. Use motor-specific data.', '估算效率超出物理范围，请使用该电机的工作点数据。'],
    motorMixed: ['Choose either an operating efficiency or an estimate.', '工作点效率和估算方法不能同时输入。'],
    motorLoss: ['No-load input exceeds rated losses. Check kW, units and rated efficiency.', '空载输入超过满载损耗，二次损耗模型不适用。请核对单台 kW 和额定效率。'],
    motorTest: ['Enter measured P0. For a balanced three-phase motor, optionally supply both line current and terminal resistance.', '请填写实测空载输入。平衡三相电机可成对补充空载线电流和端子间电阻。'],
    motorCopper: ['Calculated copper loss reaches or exceeds measured P0. Check resistance and current.', '空载铜耗达到或超过实测空载输入，请核对电阻口径与电流。'],
  };
  const motorError = (error) => {
    if (error.code === 'pumpShutoff' && error.field === 'volumeM3') return L(
      'Zero net volume. Check other inflows and recirculation. Zero flow does not imply zero power. Use measured shaft power or electrical input.',
      '净体积为零，请核对分流和回流。零流量也不能推定零功耗，请改用实测轴功率或电输入。',
    );
    if (Object.hasOwn(motorErrors, error.code)) return L(...motorErrors[error.code]);
    if (error.field === 'shaftLoad') return L('Check shaft load. Overload is outside the model. Zero requires measured P0.', '请复核轴负载率。超过 100% 不外推，0% 须选实测空载输入。');
    return '';
  };
  const coefficientSymbols = { demand: 'Kd', utilization: 'Ku', maxFactor: 'Kmax' };
  const methodName = (l) => l.motorPoint ? label('motorPoint') : L(...methods[E.methods[E.methodOf(l)].labelKey]);
  const types = {
    lighting: ['Lighting', '照明负载'],
    general: ['General load', '通用负载'],
    motor: ['Motor', '电动机'],
    ups: ['UPS / rectifier', 'UPS / 整流负载'],
    custom: ['Custom…', '自定义…'],
  };
  const starts = {
    direct: ['Direct-on-line', '直接启动'],
    star: ['Star-delta', '星三角启动'],
    soft: ['Soft starter', '软启动'],
    vfd: ['Variable frequency drive', '变频启动'],
    current: ['Known starting current', '已知启动电流'],
    custom: ['Custom…', '自定义…'],
  };
  const typeName = (l) =>
    !E.methods[E.methodOf(l)].equipment
      ? methodName(l)
      : l.type === 'custom'
        ? l.customType
        : L(...types[l.type]);
  function startName(l) {
    if (!E.methods[E.methodOf(l)].equipment) return L('No inrush assumed', '按运行值投入');
    if (l.start === 'custom') return l.customStart;
    if (E.electrical.motor(l)) return L(...starts[l.start]);
    return L('Normal connection', '常规投入');
  }
  const steps = () => {
    const titles = {
      project: L('Project & supply', '项目与供电'),
      loads: L('Load schedule', '负载清单'),
      sequence: L('Starting sequence', '启动顺序'),
      results: L('Load analysis', '负载分析'),
      report: L('Load report', '负载报告'),
    };
    return stages.map((id) => [id, titles[id]]);
  };
  const factorWarning = () =>
    L('Ku × Kmax exceeds 1. Check the coefficients.', 'Ku × Kmax 大于 1，请核对系数。');

  return {
    wordmark,
    label,
    methods,
    methodHints,
    methodBasis,
    fieldHint,
    motorError,
    coefficientSymbols,
    methodName,
    types,
    starts,
    typeName,
    startName,
    steps,
    factorWarning,
  };
};
