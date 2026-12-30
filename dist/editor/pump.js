'use strict';
globalThis.LoadCalcPumpEditor = function (
  { E, L, fmt, label, motorError, esc, select, input },
  { savedPoint, percent },
) {
  // Language changes rebuild the controls. Keep confirmations local to this dialog.
  let similar = savedPoint?.pumpFlow?.similar ?? false;
  let acceptPartial = savedPoint?.pumpPressure?.acceptPartial ?? false;
  const manualOnly = savedPoint?.shaftSource === 'pump' && !savedPoint.pumpFlow &&
    !savedPoint.pumpPressure && !savedPoint.pumpCurve;

  const derivedFlow = source => source === 'balance' || source === 'affinity';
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
              ${similar ? 'checked' : ''}>
            ${L('I confirm comparable operating points, the same pump and impeller, similar fluid properties and no cavitation.',
                '确认两工况相似，使用同一台泵、相同叶轮，介质性质相近且无汽蚀。')}
          </label></div>
        </div>
      </div>
      <output id="flow-preview" aria-live="polite"></output>
    </section>`;
  }
  function headFields(l) {
    const value = (key) => l[key] ?? l.motorPoint?.[key] ?? '';
    return `${input('minFlowM3h', value('minFlowM3h'), L(
        'Use a limit supported by the manufacturer or a test at this speed. Leave blank if unknown.',
        '按厂家或试验给出的当前转速适用下限填写。无依据时留空。',
      ), false)}
      <p class="full notice" id="pump-boundary" role="alert" hidden></p>
      ${input('headM', value('headM'))}
      ${input('fluidDensity', value('fluidDensity'))}
      ${pressureFields(l)}`;
  }

  function flowControls(l) {
    return `${select('headMode', l.headMode ?? (l.motorPoint?.pumpPressure ? 'pressure' : 'manual'), [
        ['manual', L('Enter total head', '直接填写总扬程')],
        ['pressure', L('From pressure readings', '按进出口压力表读数计算')],
      ], L('Pump head method', '泵扬程确定方法'))}
      ${flowFields(l)}`;
  }

  function curveControl(l) {
    return `${select('curveMode', l.curveMode ?? (l.motorPoint?.pumpCurve ? 'curve' : 'manual'), [
        ['manual', L('Enter efficiency', '直接填写工作点效率')],
        ['curve', L('From a Q–H–η table', '按 Q–H–η 曲线查取')],
      ], L('Pump efficiency method', '泵效率确定方法'))}`;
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
            ${acceptPartial ? 'checked' : ''}>
          ${L('I accept using an incomplete head estimate for power. Missing corrections can raise or lower the result.',
              '确认用不完整扬程估算功率。缺失修正项可能使实际扬程更高或更低。')}
        </label></div>
      </div></section>`;
  }

  function syncFlow(f, pump, curve) {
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
    if (el.similar.disabled) el.similar.checked = similar = false;
    f.querySelector('#pump-curve').hidden = el.curveReadings.disabled = !curve;
    el.drivenEfficiencySource.required = curve;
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
      el.acceptPartial.checked = acceptPartial = false;
    }
  }

  function sync(form, active) {
    const el = form.elements;
    const pressure = active && el.headMode.value === 'pressure';
    const derived = active && derivedFlow(el.flowSource.value);
    const curve = active && el.curveMode.value === 'curve';
    // Let the pump model explain zero flow, instead of the generic browser range error.
    el.flowM3h.min = active ? 0 : E.fields.flowM3h.min;
    form.querySelector('#pump-boundary').hidden = true;
    syncFlow(form, active, curve);
    syncPressure(form, pressure);
    return {
      manualDuty: !pressure && !derived,
      visible: {
        headMode: active,
        flowSource: active,
        curveMode: active,
        minFlowM3h: active,
        headM: active && !pressure,
        fluidDensity: active && !(pressure && el.densitySource.value === 'assumedWater'),
        ...(active ? { flowM3h: !derived, drivenEfficiency: !curve } : {}),
      },
    };
  }

  function readPumpFlow(el) {
    const source = el.flowSource.value;
    if (source === 'balance') return { source, volumeM3: el.volumeM3.valueAsNumber, elapsedSeconds: el.elapsedSeconds.valueAsNumber };
    if (source === 'affinity') return { source, referenceFlowM3h: el.referenceFlowM3h.valueAsNumber,
      referenceRpm: el.referenceRpm.valueAsNumber, actualRpm: el.actualRpm.valueAsNumber, similar: el.similar.checked };
    // Preserve an unspecified source when editing a manual pump reading.
    if (el.headMode.value === 'manual' && (source !== 'unknown' || !manualOnly || el.curveMode.value === 'curve'))
      return { source };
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

  // Take the active pump controls out of the flat form and restore the engine's nested data.
  function read(form, data, curve) {
    const point = {};
    const flow = readPumpFlow(form.elements);
    if (flow) point.pumpFlow = flow;
    if (data.curveMode === 'curve') point.pumpCurve = curve ?? E.parsePumpCurve(data.curveReadings);
    if (data.headMode === 'pressure') {
      point.pumpPressure = readPressure(form);
      if (point.pumpPressure.densitySource === 'assumedWater') data.fluidDensity = 1000;
    }
    for (const field of form.querySelectorAll('#pump-flow [name], .pump-pressure [name]')) delete data[field.name];
    for (const key of ['headMode', 'flowSource', 'curveMode', 'curveReadings']) delete data[key];
    return point;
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
    acceptPartial = check.checked;
    return { headM, blocked: partial && !check.checked ? motorError({ code: 'pumpPartial' }) : blocked };
  }

  function preview(f) {
    if (!f.elements.headMode || f.elements.headMode.disabled) return {};
    const flow = previewFlow(f);
    const head = f.elements.headMode.value === 'pressure' ? previewHead(f, flow) : { headM: f.elements.headM.valueAsNumber };
    const lookup = f.elements.curveMode.value === 'curve' ? previewCurve(f, flow.q, head.headM) : {};
    return { blocked: flow.blocked || head.blocked || lookup.blocked, curve: lookup.curve };
  }

  function onInput(field) {
    const el = field.form.elements;
    if (field.closest('#pump-flow')) {
      if (field.name !== 'similar') el.similar.checked = false;
      similar = el.similar.checked;
    }
    if (field.name !== 'acceptPartial' &&
        (field.closest('.pump-pressure, #pump-flow') || ['flowM3h', 'fluidDensity'].includes(field.name)))
      el.acceptPartial.checked = false;
  }

  function onChange(field) {
    const el = field.form.elements;
    if (field.closest('.pump-pressure') || field.name === 'flowSource') {
      el.acceptPartial.checked = false;
      if (field.name === 'velocityMode') el.velocitySource.value = '';
    }
    // A single efficiency and a table can have different origins.
    if (field.name === 'curveMode') el.drivenEfficiencySource.value = '';
    if (field.name === 'headMode' && field.value === 'pressure' &&
        el.densitySource.value === 'assumedWater' && el.fluidDensity.value && el.fluidDensity.valueAsNumber !== 1000)
      el.densitySource.value = 'other';
  }

  return { flowControls, headFields, curveControl, curveFields, sync, read, preview, onInput, onChange };
};
