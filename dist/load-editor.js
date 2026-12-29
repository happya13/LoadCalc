'use strict';
globalThis.LoadCalcEditor = function (
  {
    E,
    L,
    esc,
    distribution,
    engineering,
    fmt,
    btn,
    label,
    methods,
    methodHints,
    fieldHint,
    motorError,
    types,
    starts,
    input,
    textInput,
    select,
    factorWarning,
  },
  { $, modal, getState },
) {
  // UI-only choice. The file stores a motorPoint in place of the generic row coefficient.
  const pointMethod = '_motorPoint';
  const testFields = ['noLoadKw', 'noLoadAmps', 'lineResistance'];
  const derivedFlow = source => source === 'balance' || source === 'affinity';
  const percent = n => (n < 0 ? '−' : n > 0 ? '+' : '') + fmt(Math.abs(n), 3) + '%';
  function pumpReading(key, unit, value, required = false) {
    return `<div class="field">
      <label for="f-${key}">${label(key)}</label>
      <div class="unit-field"><input type="number" id="f-${key}" name="${key}" value="${esc(value)}"
        step="any" ${required ? 'required' : ''}><span>${unit}</span></div></div>`;
  }
  function flowFields(l) {
    const saved = l.motorPoint?.pumpFlow ?? {};
    const source = l.flowSource ?? saved.source ?? l.motorPoint?.pumpPressure?.flowSource ?? 'unknown';
    const reading = (key, unit) => pumpReading(key, unit, l[key] ?? saved[key] ?? '', true);
    return `${select('flowSource', source, [
      ['unknown', L('Source unspecified', '来源未注明')],
      ['measured', L('Synchronous field reading (representativeness unchecked)', '同步现场读数（代表性未核）')],
      ['balance', L('Net volume and time', '物料衡算 · 净体积与时间')],
      ['affinity', L('Speed ratio at similar duty', '相似工况 · 转速比推算')],
      ['estimated', L('Estimate', '估算')],
      ['unsynced', L('Non-synchronous reading', '非同步读数')],
    ])}
    <p class="full net-note" id="flow-representative" hidden>${L(
      '±10% is an engineering assumption about representativeness. Check meter accuracy separately against the calibration certificate.',
      '±10% 是时段代表性的工程假设。仪表精度另按校准证书复核。',
    )}</p>
    <p class="full notice" id="flow-review" hidden>${L(
      'Check flow and head timing before calculating velocity head or looking up efficiency. No flow range assigned.',
      '流量未同步，缺少区间依据。计算动压差或查效率前请核对采样时段。',
    )}</p>
    <section class="full eng-box" id="pump-flow" hidden>
      <div data-flow="balance">
        <p class="net-note">${L(
          'Q = 3600 × net volume / seconds. Account for other inflows, branches and recirculation. Use one pump and the same steady interval as head.',
          'Q = 3600 × 单泵净体积 / 秒数。扣除其他进水，计及分流和回流。扬程取同一稳定时段。',
        )}</p>
        <div class="form-grid">${reading('volumeM3', 'm³')}${reading('elapsedSeconds', 's')}</div>
      </div>
      <div data-flow="affinity">
        <p class="net-note">${L(
          'Q = Q₁ × n / n₁. Use actual rpm. Speed alone cannot establish duty. Check static lift, throttling and bypass changes.',
          'Q = Q₁ × n / n₁。填实际转速。仅凭转速无法确定工况，请复核静扬程、节流和旁路。',
        )}</p>
        <div class="form-grid">${reading('referenceFlowM3h', 'm³/h')}${reading('referenceRpm', 'r/min')}${reading('actualRpm', 'r/min')}
          <div class="full net-checks"><label for="f-similar">
            <input id="f-similar" name="similar" type="checkbox" required
              ${(getState().modalState.similar ?? saved.similar) ? 'checked' : ''}>
            ${L('I confirm comparable operating points, the same pump and impeller, similar fluid properties and no cavitation.',
                '确认两工况相似，使用同一台泵、相同叶轮，介质性质相近且无汽蚀。')}
          </label></div>
        </div>
      </div>
      <output id="flow-preview" aria-live="polite"></output>
    </section>`;
  }
  function curveFields(l) {
    const rows = l.motorPoint?.pumpCurve;
    const raw = l.curveReadings ?? rows?.map(row => row.join(',')).join('\n') ?? '';
    return `<section class="full eng-box" id="pump-curve" hidden>
      <label for="f-pumpCurve">${L('Flow (m³/h), head (m), pump efficiency (%)', '单泵流量 (m³/h)，扬程 (m)，泵效率 (%)')}</label>
      <textarea id="f-pumpCurve" name="curveReadings" rows="4" required autocomplete="off" spellcheck="false"
        aria-describedby="curve-format curve-preview" placeholder="60,28,71&#10;90,24,78&#10;120,18,73">${esc(raw)}</textarea>
      <p class="net-note" id="curve-format">${L(
        '2–64 rows, no header, commas or tabs. Flow must increase strictly. Match speed, impeller diameter and fluid. No extrapolation. Head is for reference. The project saves this table.',
        '2–64 行，无表头，逗号或制表符分列，流量严格递增。转速、叶轮直径和介质须匹配。效率不外推，扬程仅对照。原表随项目保存。',
      )}</p>
      <output id="curve-preview" aria-live="polite"></output>
    </section>`;
  }
  function pressureFields(l) {
    const saved = l.motorPoint?.pumpPressure ?? {};
    const value = (key) => l[key] ?? saved[key] ?? '';
    const reading = (key, unit, required) => pumpReading(key, unit, value(key), required);
    const types = [
      ['', L('Select pressure type', '请选择压力类型')],
      ['gauge', L('Gauge · signed', '表压 · 保留正负号')],
      ['absolute', L('Absolute', '绝对压力')],
      ['vacuum', L('Vacuum · positive magnitude', '真空度 · 填正值')],
    ];
    const velocity = saved.inDiameterMm != null ? 'diameter' : saved.inVelocityMs != null ? 'velocity' : 'none';
    const density = l.fluidDensity ?? l.motorPoint?.fluidDensity;
    const instruments = ['inClassPct', 'inSpanKpa', 'outClassPct', 'outSpanKpa'];
    return `<section class="full pump-pressure eng-box" hidden>
      <details>
        <summary>${L('Simultaneous pressure readings · installation checks', '进出口同步测压 · 安装检查')}</summary>
        <p class="net-note">${L(
          'Fill both sensing lines with the pumped liquid, vent and check for blockage. Use straight runs away from bends, valves, reducers and tees.',
          '两侧引压管须充满泵送介质，排气并确认畅通。取压点选直管段，避开弯头、阀门、变径和三通。',
        )}</p>
      </details>
      <div class="form-grid">
        ${select('densitySource', value('densitySource') || (density && Number(density) !== 1000 ? 'other' : 'assumedWater'), [
          ['assumedWater', L('Assume water · 1,000 kg/m³', '假设清水 · 1,000 kg/m³')],
          ['water', L('Water · actual density', '确认是水 · 填实际密度')],
          ['other', L('Other fluid · actual density', '其他介质 · 填实际密度')],
        ])}
        ${reading('atmosphereKpa', 'kPa')}
        ${select('inType', value('inType'), types)}
        ${select('outType', value('outType'), types)}
        ${reading('inKpa', 'kPa', true)}${reading('outKpa', 'kPa', true)}
        <p class="full net-note">${L(
          'For suction lift use negative gauge or positive vacuum. Enter local atmosphere to check vacuum or whenever pressure bases differ (absolute vs relative).',
          '吸上时表压填负、真空度填正。当地大气压用于核验负压，绝压与相对压力混用时必填。',
        )}</p>
        ${select('basis', value('basis'), [
          ['', L('Select measurement sections', '请选择测量截面')],
          ['flange', L('Pump flange centrelines', '泵进出口法兰中心线')],
          ['other', L('Other sections', '其他测量截面')],
        ])}
        ${reading('sectionRiseM', 'm')}
        ${reading('inOffsetM', 'm')}${reading('outOffsetM', 'm')}
        <p class="full net-note">${L(
          'Elevation = outlet − inlet. Gauge offset is positive above the section, negative below. Blank assumes equal heights. Enter 0 to confirm.',
          '截面高差 = 出口 − 进口。表高于截面填正，低于填负。留空假设等高，确认等高填 0。',
        )}</p>
        ${reading('lossM', 'm')}
        <p class="net-note" id="loss-note">${L(
          'Include only section-to-flange losses on both sides.',
          '只计两侧测量截面至泵法兰段损失。',
        )}</p>
        ${select('velocityMode', l.velocityMode ?? velocity, [
          ['none', L('Unknown · omit velocity head', '未知 · 动压差未计入')],
          ['diameter', L('Flow and inside diameters', '流量与管内径')],
          ['velocity', L('Section velocities', '截面平均流速')],
        ], L('Velocity head correction', '动压差修正'))}
        ${reading('designHeadM', 'm')}
        ${reading('inDiameterMm', 'mm', true)}${reading('outDiameterMm', 'mm', true)}
        ${reading('inVelocityMs', 'm/s', true)}${reading('outVelocityMs', 'm/s', true)}
        ${select('velocitySource', value('velocitySource'), [
          ['', L('Source unspecified', '来源未注明')],
          ['measured', L('Measured at the sections', '取压截面实测')],
          ['estimated', L('Estimated', '估算')],
          ['unsynced', L('Non-synchronous reading', '非同步读数')],
        ])}
        <details class="full" ${instruments.some(k => value(k) !== '') ? 'open' : ''}>
          <summary>${L('Gauge accuracy and span (optional)', '压力表精度与量程（选填）')}</summary>
          <p class="net-note">${L(
            'For each gauge, pair the accuracy class (% of span) with upper minus lower scale limits. Relative error can grow when readings are small.',
            '各表按精度等级（量程百分比）与量程跨度（上限减下限）成对填写。小读数时相对误差可能放大。',
          )}</p>
          <div class="form-grid">${instruments.map(k => reading(k, k.endsWith('Pct') ? '%' : 'kPa')).join('')}</div>
        </details>
        <output class="full" id="head-preview" aria-live="polite"></output>
        <div class="full net-checks" hidden><label for="f-acceptPartial">
          <input id="f-acceptPartial" name="acceptPartial" type="checkbox" required disabled
            ${(getState().modalState.acceptPartial ?? saved.acceptPartial) ? 'checked' : ''}>
          ${L('I accept using an incomplete head estimate for power. Missing corrections can raise or lower the result.',
              '确认用不完整扬程估算功率。缺失修正项可能使实际扬程更高或更低。')}
        </label></div>
      </div></section>`;
  }
  function shaftHint(source) {
    switch (source) {
      case 'torque': return L('Use simultaneous motor torque and speed readings.', '填同一时刻、同一台电机轴的扭矩与转速。');
      case 'pump':
      case 'fan': return L('Direct coupling only. Use both efficiencies at the same duty point. Errors can compound.', '仅限直联。设备与电机效率取同一工况，估算误差会叠加。');
      case 'slip': return L('Verify full-load slip and nameplate speed. Review estimates below 50%. Excludes VFDs, wound rotors and synchronous motors.', '核准满载滑差与铭牌转速。估值低于 50% 请复核。变频、绕线转子及同步电机不适用。');
      case 'input': return L('Requires MotorMaster+ or measured P₀. Light load can amplify errors. Validate with separate readings.', '依赖 MotorMaster+ 或实测 P₀。轻载可能放大误差，反推读数不能用于独立验证。');
      case 'current': return L('Low confidence. Current ratio is unreliable at light load. Even ratios above 50% can hide light loading.', '低置信度粗估。励磁电流会使轻载估值严重偏高，即使电流比达到 50% 也不能排除轻载。');
      case 'design': return L('Check the assumed load against operating data.', '请用运行数据复核假定负载率。');
      default: return '';
    }
  }
  function pointFields(l) {
    const value = (k) => l[k] ?? l.motorPoint?.[k] ?? '';
    return `<div class="full point-options" hidden><div class="form-grid">
      ${select('shaftSource', value('shaftSource'), [
        ['', L('Manual · unspecified', '手填 · 来源未注明')],
        ['torque', L('A · Torque and speed', 'A · 实测扭矩与转速')],
        ['pump', L('B · Pump duty point', 'B · 泵工艺参数')],
        ['fan', L('B · Fan duty point', 'B · 风机工艺参数')],
        ['slip', L('C · Slip estimate', 'C · 滑差估算')],
        ['input', L('D · Infer from input kW', 'D · 电输入反推')],
        ['current', L('E · Current ratio (rough)', 'E · 电流比粗估')],
        ['design', L('F · Design or experience', 'F · 设计或经验值')],
      ])}
      ${input('shaftLoad', value('shaftLoad'), fieldHint('shaftLoad'))}
      <p class="full notice blue" id="shaft-hint" role="status" hidden></p>
      ${select('headMode', l.headMode ?? (l.motorPoint?.pumpPressure ? 'pressure' : 'manual'), [
        ['manual', L('Enter total head', '直接填写总扬程')],
        ['pressure', L('From pressure readings', '按进出口压力表读数计算')],
      ], L('Pump head method', '泵扬程确定方法'))}
      ${flowFields(l)}
      <details class="full eng-box" id="duty-picker" hidden></details>
      <p class="full notice" id="duty-review" role="status" hidden>${L(
        'Before saving, check both efficiencies and their sources at the new duty point. Record the sampling period with the source.',
        '保存前请按新工况复核设备效率、电机效率及各自来源，建议在参数依据中注明采样时段。',
      )}</p>
      ${input('torqueNm', value('torqueNm'))}
      ${input('flowM3h', value('flowM3h'))}
      ${input('minFlowM3h', value('minFlowM3h'), L(
        'Use a limit supported by the manufacturer or a test at this speed. Leave blank if unknown.',
        '按厂家或试验给出的当前转速适用下限填写。无依据时留空。',
      ), false)}
      <p class="full notice" id="pump-boundary" role="alert" hidden></p>
      ${input('headM', value('headM'))}
      ${input('fluidDensity', value('fluidDensity'))}
      ${pressureFields(l)}
      ${input('pressurePa', value('pressurePa'), L('Match total or static pressure to the efficiency basis.', '全压或静压须与风机效率口径一致。'))}
      ${select('curveMode', l.curveMode ?? (l.motorPoint?.pumpCurve ? 'curve' : 'manual'), [
        ['manual', L('Enter efficiency', '直接填写工作点效率')],
        ['curve', L('From a Q–H–η table', '按 Q–H–η 曲线查取')],
      ], L('Pump efficiency method', '泵效率确定方法'))}
      ${input('drivenEfficiency', value('drivenEfficiency'))}
      ${select('drivenEfficiencySource', value('drivenEfficiencySource'), [
        ['', L('Source unspecified', '来源未注明')],
        ['manufacturer', L('Manufacturer at this duty point', '厂家工作点数据')],
        ['measured', L('Measured at this duty point', '工作点实测')],
        ['estimated', L('Estimated or transferred', '估算或借用其他工况')],
      ])}
      ${select('drivenCondition', value('drivenCondition'), LoadCalcMotorLabels({ L, fmt }).conditions)}
      ${curveFields(l)}
      ${select('slipDuty', value('slipDuty'), [
        ['', L('Confirm applicability', '请确认适用条件')],
        ['fixedCage', L('Fixed frequency, constant torque, cage induction', '工频恒转矩笼型感应电机')],
      ])}
      ${input('syncRpm', value('syncRpm'))}
      ${input('rpm', value('rpm'))}
      ${input('fullSlip', value('fullSlip'), L('Enter 3 for 3%.', '3% 填 3。'))}
      ${input('measuredKw', value('measuredKw'))}
      ${input('runAmps', value('runAmps'))}
      ${input('ratedAmps', value('ratedAmps'), L('Same motor, voltage and connection.', '使用同一台电机、相同电压及接法。'))}
      ${select('efficiencySource', value('efficiencySource'), [
        ['', L('Auto · enter η or estimate', '自动 · 有值用输入，留空估算')],
        ['manufacturer', L('Manufacturer at this load', '厂家工作点数据')],
        ['measured', L('Measured at this load', '工作点实测')],
        ['nameplate', L('Nameplate at this load', '铭牌明确列出该负载点')],
        ['curve', L('MotorMaster+ estimate', 'MotorMaster+ 曲线估算')],
        ['noLoad', L('Estimate from measured no-load input', '用实测空载输入估算')],
      ])}
      ${select('poles', value('poles'), [
        ['', L('Unknown · assume 4 for curve', '未知 · 曲线按 4 极估算')],
        ...[2, 4, 6, 8].map((n) => [n, String(n)]),
      ])}
      ${select('ratedClass', value('ratedClass'), [
        ['', L('Enter rated efficiency', '自行填写额定效率')],
        ...['IE2', 'IE3', 'IE4'].map((c) => [c, c + L(' minimum · 50 Hz, 4 poles', ' 下限 · 50 Hz 四极')]),
      ])}
      ${input('pointEfficiency', value('pointEfficiency'), fieldHint('pointEfficiency'), false)}
      ${input('ratedPf', value('ratedPf'), fieldHint('ratedPf'))}
      ${input('noLoadKw', value('noLoadKw'), L('At rated voltage and frequency, uncoupled. Include all motor losses.', '额定电压、频率下脱开负载，填电机总输入。'))}
      ${input('noLoadAmps', value('noLoadAmps'), L('Optional pair for a balanced three-phase motor.', '选填，限平衡三相，与端子间电阻成对填写。'), false)}
      ${input('lineResistance', value('lineResistance'), L('DC resistance between line terminals at test temperature.', '试验温度下两线端间直流电阻。'), false)}
    </div></div>`;
  }
  function syncDutyPicker(f, kind) {
    const picker = f.querySelector('#duty-picker');
    const review = f.querySelector('#duty-review');
    const { modalState } = getState();
    const pump = kind === 'pump';
    picker.hidden = !pump && kind !== 'fan';
    if (modalState.duty?.kind !== kind) delete modalState.duty;
    if (picker.hidden) {
      picker.ontoggle = null;
      picker.replaceChildren();
      picker.open = false;
      review.hidden = true;
      return;
    }
    // The unnamed textarea never enters FormData. Only this dialog retains
    // its contents for language changes, separately from the load draft.
    const state = modalState.duty ??= { kind, raw: '', open: false };
    if (picker.dataset.kind === kind && picker.firstChild) return;
    picker.dataset.kind = kind;
    const key = pump ? 'headM' : 'pressurePa';
    const product = pump ? 'Q × H' : 'Q × Δp';
    const columns = pump ? L('Flow (m³/h), total head (m)', '流量 (m³/h)，总扬程 (m)')
      : L('Flow (m³/h), pressure rise (Pa) on the efficiency basis', '风量 (m³/h)，与效率口径一致的压升 (Pa)');
    picker.innerHTML = `<summary>${L('Choose a representative duty point from readings', '从现场读数选取代表工况')}</summary>
      <p class="net-note">${L(
        'One direct-coupled unit, one steady operating state and stable density. Sample both values together at equal intervals.',
        '同一台直联设备、同一稳定工况、密度稳定。两项读数等间隔同步采样。',
      )}</p>
      <label for="duty-readings">${columns}</label>
      <textarea id="duty-readings" rows="4" spellcheck="false" autocomplete="off" aria-describedby="duty-format duty-preview"></textarea>
      <p class="net-note" id="duty-format">${L(
        `2–10,000 rows, no header, commas or tabs. Selects the row nearest mean ${product}. Only fluid power deviation is known. Electrical error and peaks are unknown. Samples are discarded on close.`,
        `2–10,000 行，无表头，逗号或制表符分列。选取 ${product} 最接近均值的原始行。偏差仅反映流体功率，不能推断电输入误差或峰值。采样表不保存。`,
      )}</p>
      ${pump ? `<div class="net-checks"><label for="duty-zero"><input type="checkbox" id="duty-zero" ${state.excludeZeroFlow ? 'checked' : ''}>
        ${L('Exclude zero-flow rows for this pump. Select normal duty only and save the excluded row numbers.',
          '本台泵仅选正常工况，批量排除零流量行并记录原行号。')}</label></div>` : ''}
      <p id="duty-preview" role="status"></p>
      <button id="duty-apply" class="btn small" type="button" disabled>${L('Use this pair in draft', '将这组读数带入草稿')}</button>`;
    const readings = picker.querySelector('#duty-readings');
    const exclude = picker.querySelector('#duty-zero');
    const preview = picker.querySelector('#duty-preview');
    const apply = picker.querySelector('#duty-apply');
    function suggest() {
      state.raw = readings.value;
      state.excludeZeroFlow = !!exclude?.checked;
      apply.disabled = true;
      preview.textContent = '';
      readings.removeAttribute('aria-invalid');
      if (!state.raw) return;
      try {
        const min = f.elements.minFlowM3h;
        const row = E.representativeDuty(kind, state.raw, pump && min.value ? min.valueAsNumber : undefined,
          { excludeZeroFlow: state.excludeZeroFlow });
        const pair = `${fmt(row.flowM3h, 3)} m³/h · ${fmt(row[key], 3)} ${pump ? 'm' : 'Pa'}`;
        const relative = x => percent((x / row.meanProduct - 1) * 100);
        const spread = `${relative(row.minProduct)} – ${relative(row.maxProduct)}`;
        preview.textContent = row.dutySelection
          ? LoadCalcMotorLabels({ L, fmt }).selectionNote(row.dutySelection) + '\n' + pair +
            L(` · ${product} vs. included mean ${percent(row.deviationPct)} · Included rows ${spread}`,
              ` · ${product} 相对纳入行均值偏差 ${percent(row.deviationPct)} · 纳入样本 ${spread}`)
          : L(
            `Row ${row.line} of ${row.count} · ${pair}\n${product} vs. mean ${percent(row.deviationPct)} · All rows ${spread}`,
            `第 ${row.line} 行（共 ${row.count} 行） · ${pair}\n${product} 相对均值偏差 ${percent(row.deviationPct)} · 全部样本 ${spread}`,
          );
        apply.disabled = false;
        return row;
      } catch (e) {
        if (!(e instanceof E.ValidationError)) throw e;
        readings.setAttribute('aria-invalid', 'true');
        if (e.code === 'dutyRemaining') {
          preview.textContent = L('At least two positive-flow rows must remain. No duty selected.',
            '排除后至少需要两行正流量记录，未选取工况。');
          return;
        }
        if (e.reason) {
          preview.textContent = L(`Row ${e.line} · `, `第 ${e.line} 行 · `) + motorError({ code: e.reason });
          return;
        }
        if (e.field === 'minFlowM3h') {
          preview.textContent = L('Check the minimum flow.', '请核对单泵最低适用流量。');
          return;
        }
        const field = ['flowM3h', key].includes(e.field) ? label(e.field) : columns;
        preview.textContent = e.code === 'dutyRow' ? L(
          `Check row ${e.line} · ${field}. Enter two positive values within the allowed limits.`,
          `请核对第 ${e.line} 行的${field}。每行须有两项有效范围内的正数。`,
        ) : L('Supply 2–10,000 rows and at most 1,048,576 characters.', '请提供 2–10,000 行，总计不超过 1,048,576 个字符。');
      }
    }
    picker.open = state.open;
    picker.ontoggle = () => { state.open = picker.open; };
    readings.value = state.raw;
    readings.oninput = suggest;
    if (exclude) exclude.onchange = suggest;
    review.hidden = !state.applied;
    suggest();
    apply.onclick = () => {
      const row = suggest();
      if (!row) return;
      f.elements.flowM3h.value = row.flowM3h;
      f.elements[key].value = row[key];
      modalState.dutySelection = row.dutySelection ?? null;
      state.applied = true;
      review.hidden = false;
      previewLoad(f);
    };
  }
  function syncPump(f, pump, curve) {
    const el = f.elements;
    const source = el.flowSource.value;
    f.querySelector('#flow-review').hidden = !pump || source !== 'unsynced';
    f.querySelector('#flow-representative').hidden = !pump || source !== 'measured';
    const group = f.querySelector('#pump-flow');
    group.hidden = !pump || !derivedFlow(source);
    for (const part of group.querySelectorAll('[data-flow]')) {
      part.hidden = !pump || part.dataset.flow !== source;
      for (const field of part.querySelectorAll('input')) field.disabled = part.hidden;
    }
    if (el.similar.disabled) el.similar.checked = getState().modalState.similar = false;
    f.querySelector('#pump-curve').hidden = el.curveReadings.disabled = !curve;
    el.drivenEfficiencySource.required = curve;
  }
  function readPumpFlow(el) {
    const source = el.flowSource.value;
    if (source === 'balance') return { source, volumeM3: el.volumeM3.valueAsNumber, elapsedSeconds: el.elapsedSeconds.valueAsNumber };
    if (source === 'affinity') return { source, referenceFlowM3h: el.referenceFlowM3h.valueAsNumber,
      referenceRpm: el.referenceRpm.valueAsNumber, actualRpm: el.actualRpm.valueAsNumber, similar: el.similar.checked };
    // Direct readings retain the v12 pressure metadata, or no provenance on earlier manual projects.
    const saved = getState().modalState.draft.motorPoint;
    const legacy = saved?.shaftSource === 'pump' && !saved.pumpFlow && !saved.pumpPressure && !saved.pumpCurve;
    if (el.headMode.value === 'manual' && (source !== 'unknown' || !legacy || el.curveMode.value === 'curve'))
      return { source };
  }
  function previewFlow(f) {
    const el = f.elements;
    const derived = derivedFlow(el.flowSource.value);
    const output = f.querySelector('#flow-preview');
    const boundary = f.querySelector('#pump-boundary');
    boundary.hidden = true;
    const min = el.minFlowM3h;
    const minFlowM3h = min.value || min.validity.badInput ? min.valueAsNumber : undefined;
    const value = el.flowM3h;
    const flowM3h = !derived && (value.value || value.validity.badInput) ? value.valueAsNumber : undefined;
    const pumpFlow = derived ? readPumpFlow(el) : undefined;
    try {
      const q = E.pumpFlow({ pumpFlow, flowM3h, minFlowM3h }).flowM3h;
      if (!derived) return { q };
      output.dataset.review = 'false';
      output.textContent = L(`Estimated flow per pump · ${fmt(q, 4)} m³/h`, `单泵流量推算值 · ${fmt(q, 4)} m³/h`);
      return { q, pumpFlow };
    } catch (error) {
      if (!(error instanceof E.ValidationError)) throw error;
      output.textContent = '';
      boundary.hidden = false;
      boundary.textContent = motorError(error) || L('Check the flow and minimum flow.', '请核对流量和最低适用流量。');
      return { blocked: boundary.textContent };
    }
  }
  function previewCurve(f, q, headM) {
    const output = f.querySelector('#curve-preview');
    const field = f.elements.curveReadings;
    output.dataset.review = 'true';
    field.removeAttribute('aria-invalid');
    try {
      const curve = E.parsePumpCurve(field.value);
      if (!Number.isFinite(q) || q <= 0) {
        output.textContent = L('Enter a valid flow to look up efficiency.', '确定单泵流量后可查取效率。');
        return { blocked: output.textContent };
      }
      const result = E.pumpCurveAt(curve, q, headM > 0 ? headM : undefined);
      const how = result.interpolated
        ? L(`Interpolated between ${result.lowQ} and ${result.highQ} m³/h`, `在 ${result.lowQ}–${result.highQ} m³/h 间插值`)
        : L('Exact table point', '命中原表点');
      const notes = [L(`Pump efficiency ${fmt(result.efficiency, 3)}% · ${how}`, `泵效率 ${fmt(result.efficiency, 3)}% · ${how}`),
        L(`Curve head ${fmt(result.headM, 3)} m. Power uses operating head.`,
          `曲线扬程 ${fmt(result.headM, 3)} m，功率按工作点扬程计算。`)];
      if (Number.isFinite(result.deviationPct))
        notes[1] += L(' Head deviation ', ' 扬程偏差 ') + percent(result.deviationPct);
      if (result.interpolated) notes.push(L(
        '±5% is an engineering assumption. Sparse or sharply curved sections may have larger errors.',
        '插值 ±5% 为工程假设，表点稀疏或曲率大时误差可能更大。',
      ));
      if (result.mismatch) notes.push(L(
        'Head deviation exceeds the 15% engineering threshold. Check speed, impeller and duty point.',
        '扬程偏差超过 15% 工程提示线，请复核转速、叶轮和工况。',
      ));
      const missingSource = !f.elements.drivenEfficiencySource.value;
      if (missingSource) notes.push(motorError({ code: 'pumpCurveSource' }));
      output.dataset.review = String(!!result.mismatch || missingSource);
      output.textContent = notes.join('\n');
      return { curve };
    } catch (error) {
      if (!(error instanceof E.ValidationError)) throw error;
      if (error.code === 'pumpCurve' && field.value) field.setAttribute('aria-invalid', 'true');
      const row = error.line ? L(`Row ${error.line} · `, `第 ${error.line} 行 · `) : '';
      output.textContent = row + (motorError(error) || L('Check the Q–H–η table.', '请核对 Q–H–η 曲线表。'));
      return { blocked: output.textContent };
    }
  }
  function syncPressure(f, active) {
    const el = f.elements;
    const group = f.querySelector('.pump-pressure');
    group.hidden = !active;
    const diameter = el.velocityMode.value === 'diameter';
    const velocity = el.velocityMode.value === 'velocity';
    const absoluteIn = el.inType.value === 'absolute', absoluteOut = el.outType.value === 'absolute';
    const visible = {
      inDiameterMm: diameter, outDiameterMm: diameter,
      inVelocityMs: velocity, outVelocityMs: velocity,
      velocitySource: diameter || velocity,
      lossM: el.basis.value === 'other',
    };
    group.querySelector('#loss-note').hidden = !visible.lossM;
    el.atmosphereKpa.required = absoluteIn !== absoluteOut;
    el.inType.required = el.outType.required = el.basis.required = true;
    for (const field of group.querySelectorAll('input,select')) {
      if (field === el.acceptPartial) continue;
      field.disabled = !active || visible[field.name] === false;
      field.closest('.field').hidden = field.disabled;
    }
    if (!active) {
      el.acceptPartial.disabled = true;
      el.acceptPartial.checked = getState().modalState.acceptPartial = false;
    }
  }
  function readPressure(f) {
    const result = {};
    for (const field of f.querySelectorAll('.pump-pressure [name]')) {
      if (field.disabled || field.name === 'velocityMode' || field.type === 'checkbox') continue;
      if (field.name === 'velocitySource' && !field.value) continue;
      if (field.type === 'number') {
        if (field.value !== '' || field.required || field.validity.badInput) result[field.name] = field.valueAsNumber;
      } else result[field.name] = field.value;
    }
    const el = f.elements;
    if (!derivedFlow(el.flowSource.value)) result.flowSource = el.flowSource.value;
    // On reopening, the first preview reads saved consent before enabling the checkbox.
    if (el.acceptPartial.checked) result.acceptPartial = true;
    return result;
  }
  function previewHead(f, { q, pumpFlow }) {
    const el = f.elements;
    const preview = f.querySelector('#head-preview');
    const check = el.acceptPartial;
    const hasFlow = q !== undefined;
    let partial = false, blocked = '', headM;
    try {
      const input = { pumpPressure: readPressure(f) };
      if (!el.fluidDensity.disabled) input.fluidDensity = el.fluidDensity.valueAsNumber;
      if (pumpFlow) input.pumpFlow = pumpFlow;
      else if (hasFlow) input.flowM3h = q;
      const head = E.pumpHead(input);
      headM = head.headM;
      const supported = head.headM >= E.fields.headM.min && head.headM <= E.fields.headM.max;
      partial = head.partial && hasFlow && supported;
      if (!supported) blocked = L(
        'Head outside the supported range. Check signs and units before calculating power.',
        '扬程超出泵功率计算范围。请核对压力与高差的符号、单位。',
      );
      else if (!hasFlow) blocked = L(
        'Head preview only. Enter flow per pump to calculate shaft and electrical power.',
        '当前仅预览扬程。填写单台流量后才能计算轴功率与电输入。',
      );
      preview.textContent = LoadCalcMotorLabels({ L, fmt }).headDetails(head, true) + (blocked ? '\n' + blocked : '');
      preview.dataset.partial = String(head.partial || !supported);
      preview.dataset.review = String(head.warnings.length > 0);
    } catch (error) {
      if (!(error instanceof E.ValidationError)) throw error;
      blocked = [L('Check or complete ', '请核对或补齐') + label(error.field), motorError(error)].filter(Boolean).join(' · ');
      preview.textContent = blocked;
      preview.dataset.partial = 'true';
    }
    check.closest('.net-checks').hidden = check.disabled = !partial;
    if (!partial) check.checked = false;
    getState().modalState.acceptPartial = check.checked;
    return { headM, blocked: partial && !check.checked ? motorError({ code: 'pumpPartial' }) : blocked };
  }
  function syncPoint(f, active) {
    const el = f.elements;
    const box = f.querySelector('.point-options');
    box.hidden = !active;
    const split = el.efficiencySource.value === 'noLoad';
    const source = el.shaftSource.value;
    const keys = E.shaftFields[source || 'design'];
    const hint = f.querySelector('#shaft-hint');
    hint.textContent = shaftHint(source);
    hint.hidden = !active || !hint.textContent;
    const pump = active && source === 'pump';
    const pressure = pump && el.headMode.value === 'pressure';
    const derived = pump && derivedFlow(el.flowSource.value);
    const curve = pump && el.curveMode.value === 'curve';
    // Route zero through the pump-specific error instead of a generic browser range error.
    el.flowM3h.min = pump ? 0 : E.fields.flowM3h.min;
    f.querySelector('#pump-boundary').hidden = true;
    syncDutyPicker(f, active && !pressure && !derived ? source : '');
    syncPump(f, pump, curve);
    syncPressure(f, pressure);
    for (const input of box.querySelectorAll('input,select')) {
      if (input.closest('.pump-pressure, #pump-flow, #duty-picker')) continue;
      const visible = active && (['headMode', 'flowSource', 'curveMode', 'minFlowM3h'].includes(input.name) ? pump :
        input.name === 'headM' ? pump && !pressure :
        input.name === 'flowM3h' ? !derived && keys.includes(input.name) :
        input.name === 'drivenEfficiency' ? !curve && keys.includes(input.name) :
        input.name === 'fluidDensity' ? pump && !(pressure && el.densitySource.value === 'assumedWater') :
        E.shaftKeys.includes(input.name) ? keys.includes(input.name) :
        ['drivenEfficiencySource', 'drivenCondition'].includes(input.name) ? keys.includes('drivenEfficiency') :
        testFields.includes(input.name) ? split :
        input.name !== 'pointEfficiency' || (!split && el.efficiencySource.value !== 'curve'));
      input.closest('.field').hidden = !visible;
      input.disabled = !visible;
    }
    el.shaftLoad.min = split ? 0 : E.fields.shaftLoad.min;
    el.pointEfficiency.required = !!el.efficiencySource.value && !el.pointEfficiency.disabled;
    if (active && el.ratedClass.value) {
      el.efficiency.disabled = true;
      el.efficiency.closest('.field').hidden = true;
    }
  }
  const kwHint = () => L('For electrical input, set efficiency to 100%.', '填电输入时，效率设为 100%。');
  function loadFormData(form, curve) {
    const { modalState } = getState();
    const data = Object.fromEntries(new FormData(form));
    const pressure = data.headMode === 'pressure' ? readPressure(form) : null;
    delete data.headMode;
    const pump = data.method === pointMethod && data.shaftSource === 'pump';
    const flow = pump && readPumpFlow(form.elements);
    const table = pump && data.curveMode === 'curve' && (curve ?? E.parsePumpCurve(data.curveReadings));
    if (pump) {
      for (const field of form.querySelectorAll('#pump-flow [name]')) delete data[field.name];
      delete data.flowSource;
      delete data.curveMode;
      delete data.curveReadings;
    }
    if (pressure) {
      for (const field of form.querySelectorAll('.pump-pressure [name]')) delete data[field.name];
      if (pressure.densitySource === 'assumedWater') data.fluidDensity = 1000;
    }
    for (const k of ['thdi', 'phase', 'zone', 'itemCode']) {
      if (typeof data[k] === 'string') data[k] = data[k].trim();
      if (data[k] === '') delete data[k];
    }
    if (data.thdi === undefined && data.pfBasis === 'displacement') delete data.pfBasis;
    if (modalState?.draft?.references) data.references = modalState.draft.references;
    if (data.source) data.source = data.source.trim();
    if (data.start === 'current' && data.ratedPf === '') delete data.ratedPf;
    if (data.method === pointMethod) {
      for (const k of ['shaftSource', 'drivenEfficiencySource', 'drivenCondition', 'minFlowM3h',
        'ratedClass', 'poles', 'pointEfficiency', ...testFields])
        if (data[k] === '') delete data[k];
      if (data.poles !== undefined) data.poles = Number(data.poles);
      if (!data.efficiencySource) {
        if (data.pointEfficiency === undefined) data.efficiencySource = 'curve';
        else if (data.ratedClass || data.poles) data.efficiencySource = 'unknown';
        else delete data.efficiencySource;
      }
      if (data.ratedClass) {
        const { project } = getState();
        data.efficiency = E.ratedLimit(+data.kw, data.ratedClass, data.poles, project.frequency,
          data.phase ? 1 : project.phases);
      }
    }
    for (const k of Object.keys(E.fields)) if (k in data) data[k] = data[k] === '' ? NaN : Number(data[k]);
    if (data.method === pointMethod) {
      data.method = 'demand';
      data.motorPoint = {};
      for (const key of E.pointKeys) {
        if (key in data) data.motorPoint[key] = data[key];
        delete data[key];
      }
      if (pressure) data.motorPoint.pumpPressure = pressure;
      if (flow) data.motorPoint.pumpFlow = flow;
      if (table) data.motorPoint.pumpCurve = table;
      const selection = modalState.dutySelection === undefined
        ? modalState.draft.motorPoint?.dutySelection : modalState.dutySelection;
      if (pump && selection && !pressure && selection.flowM3h === data.motorPoint.flowM3h &&
          selection.headM === data.motorPoint.headM) data.motorPoint.dutySelection = selection;
      delete data.references;
    }
    return data;
  }
  function renderLoadModal() {
    const { project, modalState } = getState();
    const s = modalState,
      l = s.draft;
    const steps = E.sequenceSteps(project);
    if (!steps.length) steps.push(1);
    modal(
      s.templateMode
        ? L('Save a reusable template', '保存可复用模板')
        : s.id
          ? L('Edit load', '编辑负载')
          : L('Add load', '添加负载'),
      `<form id="load-form" novalidate>
        <div class="modal-body">
        <div class="form-grid">${s.templateMode ? textInput('templateName', s.templateName, label('templateName'), true, true, 100) : ''}
      ${textInput('name', l.name, label('name'), true, true, 100)}
      ${select(
        'type',
        l.type ?? 'general',
        Object.entries(types).map(([v, t]) => [v, L(...t)]),
      )}
      ${select(
        'method',
        s.editorMethod ?? (l.motorPoint ? pointMethod : E.methodOf(l)),
        [...Object.entries(E.methods).map(([key, rule]) => [key, L(...methods[rule.labelKey])]),
          [pointMethod, label('motorPoint')]],
      )}
      <p class="full net-note" id="method-hint"></p>
      <div class="custom-type-fields full" hidden><div class="form-grid">${textInput('customType', l.customType || '', label('customType'), false, true, 60)}${select(
        'behavior',
        l.behavior || 'general',
        [
          ['general', L('General / no motor inrush', '普通负载 / 无电机浪涌')],
          ['motor', L('Motor / apply starting current', '电机 / 计算启动电流')],
        ],
      )}</div></div>
      ${distribution.editor(l, s.templateMode)}
      ${input('kw', l.kw ?? '', kwHint())}
      ${input('qty', l.qty ?? 1)}
      ${input('efficiency', l.motorPoint?.ratedClass && !s.editorMethod ? '' : l.efficiency ?? 100)}
      ${E.methodKeys.map((key) => input(key, l[key] ?? (key === 'demand' ? 100 : ''), fieldHint(key))).join('')}
      ${pointFields(l)}
      ${input('pf', l.pf)}
      ${select(
        'start',
        l.start ?? 'direct',
        Object.entries(starts).map(([v, t]) => [v, L(...t)]),
      )}
      ${
        s.templateMode || s.inactive
          ? '<input name="step" type="hidden" value="1">'
          : select(
              'step',
              l.step,
              steps.map((step) => [step, L('Step', '步骤') + ' ' + step]),
            )
      }
      ${engineering.phaseField(l, project, s.templateMode)}
      <div class="ups-fields full" hidden>${input('rechargeKw', l.rechargeKw ?? 0, L('Extra AC input per UPS at the same PF, after demand and efficiency adjustments. Enter 0 if included.', '单台额外回充交流输入，沿用输入功率因数，不再折算系数和效率。已计入填 0。'))}</div>
      <div class="custom-start-fields full" hidden>${textInput('customStart', l.customStart || '', label('customStart'), true, true, 60)}${input('startFactor', l.startFactor ?? 3)}</div>
      <div class="current-fields full" hidden>${input('startAmps', l.startAmps ?? '', L('Use one motor’s line current at its actual connection voltage. Verify template data.', '请按实际接线电压填单台线电流。L–N 使用相电压，复用模板时请核对。'))}</div>
      <div class="start-pf-fields full" hidden>${input('startPf', l.startPf ?? '')}</div>
      <output id="method-preview" class="full" aria-live="polite"></output>
      <details class="full motor-explanation" hidden>
        <summary>${L('Starting current and multipliers', '启动电流与倍数说明')}</summary>
        <p class="net-note">${L(
          'Use known starting current and PF when available. Standard multipliers are estimates. Custom multipliers apply to full-load input kVA.',
          '优先填实测或厂家启动电流与启动功率因数。标准倍数为经验值，自定义倍数按满载输入 kVA 计算。',
        )}</p>
      </details>
      ${engineering.fields(l, s.templateMode)}
      ${distribution.sourceField(l)}</div></div>
        <div class="modal-footer"><div id="modal-error" class="modal-error" role="alert"></div>${btn(L('Cancel', '取消'), 'close-modal')}<button type="submit" class="btn primary">${s.templateMode ? L('Save template', '保存模板') : L('Save load', '保存负载')}</button></div></form>`,
    );
    syncCustomFields();
  }
  function pointPreview(x) {
    const labels = LoadCalcMotorLabels({ L, fmt });
    return `${labels.summary(x)}\n${L('Shaft output', '轴输出')} ${fmt(x.shaftKw, 2)} kW · ${L('Losses', '损耗')} ${fmt(x.lossKw, 2)} kW · ${L('Running input', '运行电输入')} ${fmt(x.p, 2)} kW`;
  }
  function previewLoad(f) {
    const { project } = getState();
    distribution.refreshRefs(f);
    const preview = f.querySelector('#method-preview');
    preview.removeAttribute?.('data-estimate');
    let curve;
    if (f.elements.headMode && !f.elements.headMode.disabled) {
      const flow = previewFlow(f);
      const head = f.elements.headMode.value === 'pressure' ? previewHead(f, flow) : { headM: f.elements.headM.valueAsNumber };
      const lookup = f.elements.curveMode.value === 'curve' ? previewCurve(f, flow.q, head.headM) : {};
      const blocked = flow.blocked || head.blocked || lookup.blocked;
      if (blocked) {
        preview.setAttribute('data-estimate', 'true');
        preview.textContent = blocked;
        return;
      }
      curve = lookup.curve;
    }
    let data, point;
    const notes = () => '\n' + LoadCalcMotorLabels({ L, fmt }).editorNotes(point) +
      (point.ratedClass ? ` · ${L('Rated efficiency', '额定效率')} ${data.efficiency}%` : '');
    try {
      data = loadFormData(f, curve);
      if (data.motorPoint) {
        point = E.motorOperatingPoint(data, project);
        if (point.method !== 'direct' || point.ratedClass || !['unknown', 'torque'].includes(point.shaftSource))
          preview.setAttribute?.('data-estimate', 'true');
      }
      const load = E.cleanLoad({ ...data, name: 'Preview' });
      const x = E.loadPower(load, project);
      const average = x.averageKw == null ? '' : `${L('Mean', '平均有功')} ${fmt(x.averageKw, 2)} kW · `;
      const power = load.motorPoint
        ? pointPreview(point)
        : `${L('Calculated load', '计算负荷')} ${fmt(x.p, 2)} kW`;
      const warning = x.checkFactors ? ' · ' + factorWarning() : '';
      preview.textContent = `${project.network ? L('Row preview before group adjustments · ', '逐行预览（整组及同时系数调整前） · ') : ''}${average}${power} · ${fmt(x.q, 2)} kvar · ${fmt(x.s, 2)} kVA${warning}`;
      if (load.thdi !== undefined)
        preview.textContent += ` · ${L('True PF', '真实 PF')} ${fmt(x.p / x.s, 4)}`;
      if (x.start) preview.textContent += ` · ${L('Initial start', '首段启动')} ${fmt(x.startS, 2)} kVA`;
      const contribution = distribution.preview(load, data.nodeId);
      if (contribution) preview.textContent += '\n' + contribution;
      if (point) preview.textContent += notes();
    } catch (e) {
      if (!(e instanceof E.ValidationError)) throw e;
      if (motorError(e)) {
        preview.textContent = motorError(e);
        return;
      }
      if (e.code === 'inconsistent' || e.field === 'pfBasis') {
        preview.textContent = L(
          'Check THDi and the PF convention. True PF × √(1+THDi²) must be ≤ 1.',
          '请核对 THDi 和 PF 定义，真实 PF × √(1+THDi²) 须 ≤ 1。',
        );
        return;
      }
      if (point) {
        preview.textContent = pointPreview(point) +
          L(' · Row only. Complete the electrical and starting data to save.', ' · 仅预览本行有功，补齐电气和启动参数后可保存。') + notes();
        return;
      }
      if (data?.motorPoint && e.field) {
        preview.textContent = L('Check or complete ', '请核对或补齐') + label(e.field);
        return;
      }
      preview.textContent = L('Complete the load inputs for a preview.', '填齐参数后预览负荷。');
    }
  }
  function syncCustomFields() {
    const f = $('#load-form');
    if (!f) return;
    const motor =
      f.elements.type.value === 'motor' ||
      (f.elements.type.value === 'custom' && f.elements.behavior.value === 'motor');
    const method = f.elements.method;
    const option = method.querySelector(`option[value="${pointMethod}"]`);
    option.disabled = !motor;
    if (!motor && method.value === pointMethod) method.value = 'demand';
    const point = method.value === pointMethod;
    const rule = point ? { equipment: true, keys: [], labelKey: pointMethod } : E.methods[method.value];
    const areaMode = !rule.equipment;
    const hint = f.querySelector('#method-hint');
    hint.hidden = ['demand', 'utilization'].includes(method.value);
    hint.textContent = hint.hidden ? '' : L(...methodHints[rule.labelKey]);
    const activeKeys = new Set([...rule.keys, ...(rule.equipment ? E.equipmentKeys : [])]);
    for (const key of [...E.equipmentKeys, ...E.methodKeys]) {
      const field = f.elements[key];
      const active = activeKeys.has(key);
      field.closest('.field').hidden = !active;
      field.disabled = !active;
    }
    syncPoint(f, point);
    for (const [key, title] of [
      ['kw', L('Rated shaft output per motor', '单机额定轴功率')],
      ['qty', L('Running motors', '运行台数')],
      ['efficiency', L('Rated efficiency', '额定效率')],
      ['pf', L('PF at this load', '工作点运行功率因数')],
    ]) f.querySelector(`label[for="f-${key}"]`).textContent = point ? title : label(key);
    const powerHint = f.elements.kw.closest('.field').querySelector('.hint');
    if (point) powerHint.textContent = L('Group identical ratings and duties only.', '仅合并同额定参数、同工况的电机。');
    else if (motor) powerHint.textContent = L('Enter shaft output. ', '填轴功率。') + kwHint();
    else if (f.elements.type.value === 'ups') powerHint.textContent = L('Enter UPS output. ', '填 UPS 输出。') + kwHint();
    else powerHint.textContent = kwHint();
    if (f.elements.parameter) {
      f.elements.parameter.disabled = point;
      f.elements.parameter.closest('.field').hidden = point;
    }
    f.querySelector('.motor-explanation').hidden = areaMode || !motor;
    const select = f.elements.start;
    for (const option of select.options)
      option.hidden = !motor && !['direct', 'custom'].includes(option.value);
    select.options[0].textContent = motor ? L(...starts.direct) : L('Normal connection', '常规投入');
    if (!motor && select.value !== 'custom') select.value = 'direct';
    f.elements.ratedPf.required = point && select.value !== 'current';
    f.elements.ratedPf.closest('.field').querySelector('.hint').textContent =
      select.value === 'current'
        ? L('Optional with known starting current.', '已知启动电流时可留空。')
        : fieldHint('ratedPf');
    for (const [selector, active] of [
      ['.custom-type-fields', f.elements.type.value === 'custom'],
      ['.ups-fields', f.elements.type.value === 'ups'],
      ['.custom-start-fields', select.value === 'custom'],
      ['.current-fields', select.value === 'current'],
      ['.start-pf-fields', ['current', 'custom'].includes(select.value)],
    ]) {
      const area = f.querySelector(selector);
      area.hidden = areaMode || !active;
      area.querySelectorAll('input,select').forEach((el) => (el.disabled = area.hidden));
    }
    engineering.sync(f, motor && !areaMode);
    previewLoad(f);
  }

  function onInput(field) {
    const { modalState } = getState();
    if (['flowM3h', 'headM', 'minFlowM3h'].includes(field.name)) modalState.dutySelection = null;
    if (field.name === 'curveReadings') return previewLoad(field.form);
    if (field.tagName === 'INPUT') {
      if (field.name === 'minFlowM3h') field.form.querySelector('#duty-readings')?.oninput?.();
      if (field.closest('#pump-flow')) {
        const el = field.form.elements;
        if (field.name !== 'similar') el.similar.checked = false;
        modalState.similar = el.similar.checked;
      }
      if (field.name !== 'acceptPartial' && (field.closest('.pump-pressure, #pump-flow') || ['flowM3h', 'fluidDensity'].includes(field.name)))
        field.form.elements.acceptPartial.checked = false;
      previewLoad(field.form);
    }
    if (field.name === 'pf') modalState.pfEdited = true;
    if (field.name === 'efficiency') modalState.effEdited = true;
  }
  function onChange(field) {
    const { modalState } = getState();
    if (['shaftSource', 'headMode', 'method', 'flowSource'].includes(field.name)) modalState.dutySelection = null;
    if (['nodeId', 'step', 'pfBasis', 'phase', 'drivenEfficiencySource', 'drivenCondition'].includes(field.name)) return previewLoad(field.form);
    if (field.tagName === 'SELECT' && (field.closest('.pump-pressure') || field.name === 'flowSource')) {
      field.form.elements.acceptPartial.checked = false;
      if (field.name === 'velocityMode') field.form.elements.velocitySource.value = '';
      return syncCustomFields();
    }
    if (field.name === 'curveMode') {
      // A single efficiency and a table can have different origins.
      field.form.elements.drivenEfficiencySource.value = '';
      return syncCustomFields();
    }
    if (field.name === 'headMode' && field.value === 'pressure') {
      const el = field.form.elements;
      if (el.densitySource.value === 'assumedWater' && el.fluidDensity.value && el.fluidDensity.valueAsNumber !== 1000)
        el.densitySource.value = 'other';
    }
    if (field.name === 'shaftSource' && ['pump', 'fan'].includes(field.value)) {
      // Require a fresh attribution when moving between equipment types.
      const controls = field.form.elements;
      const previous = !controls.headMode.disabled ? 'pump' : !controls.pressurePa.disabled ? 'fan' : null;
      if (previous !== field.value) {
        controls.drivenCondition.value = '';
        controls.minFlowM3h.value = '';
        if (controls.drivenEfficiencySource.value) {
          controls.drivenEfficiency.value = '';
          controls.drivenEfficiencySource.value = '';
        }
      }
    }
    if (field.name === 'parameter') distribution.applyRef(field.form);
    else if (!['method', 'type', 'start', 'behavior', 'timing', 'efficiencySource', 'poles', 'ratedClass', 'shaftSource', 'slipDuty', 'headMode'].includes(field.name)) return;
    // Do not silently reuse generic defaults as measurements of a new operating point.
    if (['type', 'method'].includes(field.name) && !modalState.id && !modalState.templateId) {
      const inputs = field.form.elements;
      const defaults = field.value === pointMethod ? null : E.equipmentDefaults[inputs.type.value];
      if (!modalState.effEdited) inputs.efficiency.value = defaults?.efficiency ?? '';
      if (!modalState.pfEdited) inputs.pf.value = defaults?.pf ?? '';
    }
    syncCustomFields();
  }
  return { renderLoadModal, onInput, onChange, read: loadFormData };
};
