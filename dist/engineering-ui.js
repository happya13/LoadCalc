'use strict';
globalThis.LoadCalcEngineering = function (ui) {
  const { E, L, esc, fmt, select, input, textInput, label } = ui;
  const num = (n) => fmt(Math.abs(n) < 1e-9 ? 0 : n, 2);
  const line = (t) => `<p class="net-note">${t}</p>`;
  function phaseField(l, p, template) {
    return p.phases === 3 || template || l.phase
      ? select('phase', l.phase ?? '', [
          ['', L('Balanced / follow supply', '三相均分 / 跟随供电')],
          ...['L1', 'L2', 'L3'].map((k) => [k, k + '–N']),
        ])
      : '';
  }
  function fields(l, template) {
    const timing = l.timing ?? (l.secondSeconds ? 'two' : l.startSeconds ? 'one' : 'instant');
    return `${!template ? textInput('itemCode', l.itemCode ?? '', label('itemCode'), false, false, 60) + textInput('zone', l.zone ?? '', label('zone'), false, false, 60) : ''}
   <details class="full eng-box eng-thd" ${l.thdi !== undefined || l.type === 'ups' || l.start === 'vfd' ? 'open' : ''}><summary>${L('Nonlinear load · THDi and PF', '非线性负载 · THDi 与功率因数')}</summary>
   <div class="form-grid">${input('thdi', l.thdi ?? '', L('Blank if unknown. Enter 0 only when negligible.', '未知请留空，可忽略时填 0。'), false)}
   ${select('pfBasis', l.pfBasis ?? 'displacement', [
     ['displacement', L('Displacement PF · cos φ', '位移功率因数 cos φ')],
     ['true', L('True PF including harmonics', '真实功率因数（含谐波）')],
   ])}</div>
   ${line(L('True PF requires THDi. For UPS and drives use the AC input.', '真实 PF 须填 THDi。UPS 和变频器取交流输入侧。'))}</details>
   <div class="full eng-box eng-motor">${select('timing', timing, [
     ['instant', L('Instant estimate', '瞬时估算')],
     ['one', L('One stage with delay', '单段启动，可延时')],
     ['two', L('Two stages with delay', '两段启动，可延时')],
   ])}
   <div class="form-grid eng-first">${input('startDelay', l.startDelay ?? 0)}${input('startSeconds', l.startSeconds ?? '')}</div>
   <div class="form-grid eng-second">${input('secondAmps', l.secondAmps ?? '')}${input('secondPf', l.secondPf ?? '')}${input('secondSeconds', l.secondSeconds ?? '')}</div>
   ${line(L('Delay starts with the step. Stage 1 uses the selected start method. Split batches into separate rows.', '延时从本步开始计，首段用所选启动方式。分批启动请拆行。'))}</div>`;
  }
  function sync(f, motor) {
    function show(cls, visible) {
      const block = f.querySelector(cls);
      block.hidden = !visible;
      for (const el of block.querySelectorAll('select,input')) el.disabled = !visible;
    }
    show('.eng-motor', motor);
    const thd = f.querySelector('.eng-thd');
    const nonlinear =
      !f.elements.type.disabled &&
      (f.elements.type.value === 'ups' || f.elements.start.value === 'vfd');
    if (nonlinear && thd.dataset.nonlinear !== 'true') thd.open = true;
    thd.dataset.nonlinear = String(nonlinear);
    f.querySelector('.eng-motor .net-note').hidden = f.elements.timing.value === 'instant';
    show('.eng-first', motor && f.elements.timing.value !== 'instant');
    show('.eng-second', motor && f.elements.timing.value === 'two');
  }
  function message(issue) {
    const messages = {
      motorCurve: L('Example efficiency curve. Verify against motor data.', '效率取示例曲线估算，请用同型号数据复核。'),
      motorSplit: L('Measured no-load input. Loaded losses are estimated.', '空载输入为实测，带载损耗按模型估算。'),
      motorCurrent: L('Current ratio is a rough estimate. Magnetizing current can greatly overstate light loads.', '电流比仅供粗估，励磁电流会使轻载结果严重偏高。'),
      motorInverse: L('Shaft load inferred from input kW depends on the model. Use separate data for validation.', '轴负载率由电输入反推，依赖效率模型。验证请另用独立数据。'),
      motorSlip: L('Check rated slip, actual speed and voltage. Small speed errors can distort slip.', '请核对满载滑差、实际转速和端电压。转速的小偏差可明显影响滑差估算。'),
      motorBelowHalf: L('Estimate below the 50% review line. Check torque or process data.', '估值低于 50% 复核提示线，请核对扭矩或工艺数据。'),
      lightLoadEfficiency: L('Estimated motor efficiency has low confidence below 25% shaft load. Check measured losses.', '轴负载率低于 25%，电机效率估算置信度低，请复核实测损耗。'),
      drivenService: L('Catalog efficiency used. Verify present pump or fan performance at this duty.', '沿用厂家效率，未计在役偏离，请复核当前工况的泵或风机效率。'),
      motorDriven: L('Check pump or fan efficiency at this duty point separately from motor efficiency.', '泵或风机效率采用估算值或缺少来源，请按实际工况单独核对。'),
      pumpReadings: L('Check the pressure readings, assumptions and missing inputs in the pump head calculation.', '请按扬程分项复核压力读数、现场假设和缺失的测量资料。'),
      pumpFlow: L('Check how flow was obtained and whether it matches the head measurement interval.', '请复核流量依据及其与扬程读数是否属于同一时段。'),
      pumpCurve: L('Operating head differs from the pump curve by over 15%. Review speed, impeller and fluid.', '工作点扬程与泵曲线偏差超过 15%，请复核转速、叶轮和介质。'),
      motorLimit: L('Class minimum used. Check rated and starting data.', '采用能效等级下限，请复核额定和启动参数。'),
      duplicate: L(
        'Same name and inputs. Check split entries.',
        '同名同规格，请核对是否重复录入或分批启动。',
      ),
      zone: L(
        'Shared area coverage. Exclude overlapping equipment.',
        '同一范围存在面积估算与其他条目，请剔除重叠部分。',
      ),
      mixed: L(
        'Area and equipment share a node. Fill in coverage to check overlap.',
        '同节点混用面积与设备，补充覆盖范围以核对重复计入。',
      ),
      stack: L(
        'Multiple coincidence reductions. Verify the cumulative factors.',
        '多级同时系数叠乘，请核实各层依据。',
      ),
      demandPath: L(
        'Kd and Kp both applied. Review combined fraction.',
        '需要系数与同时系数均折减，请核对累计有功比例。',
      ),
      areaPath: L(
        'Area demand reduced again. Verify design density.',
        '面积负荷再次折减，请确认密度是否已含同时率。',
      ),
      over: ui.factorWarning(),
      groupOver: L('Group Ku × Kmax exceeds 1.', '整组 KuΣ × Kmax 大于 1。'),
      fallback: L('Kmax unavailable. Using row coefficients.', '查表缺失或越界，已采用逐行 Kmax。'),
      noSource: L('Record the basis for group coefficients.', '请补充节点系数依据。'),
      unknownTHD: L('No THDi supplied. Harmonic current excluded.', '未提供 THDi，未计该项谐波电流。'),
      untimed: L(
        'Step includes untimed starts. Their inrush is held throughout.',
        '同一步含未设时长的启动负载，按全程保持启动值估算。',
      ),
      ups: L('Recharge exceeds full input. Check per-unit values.', '回充功率超过满载输入，请核实单台数值。'),
      lowStart: L(
        'Starting kVA below local running kVA. Check voltage and current.',
        '启动 kVA 低于本地运行 kVA，请核对电压和电流。',
      ),
    };
    return messages[issue.key];
  }
  function reviewBlock(p, r, table, compact, a) {
    if (ui.features?.analysis === false || !r.rows.length) return '';
    a ??= E.audit(p, r);
    const status = {
      review: L('Review required', '需要复核'),
      partial: L('Incomplete evidence', '依据待补'),
      recorded: L('Sources recorded', '已记录依据'),
    }[a.status];
    const head = `<div class="eng-status"><strong>${L('Input review', '计算复核')} · ${status}</strong><span>${L('Sources', '已记录来源')} ${a.traced} / ${r.rows.length}　${L('Preset starts', '经验启动参数')} ${a.assumed}　${L('Checks', '复核项')} ${a.issues.length}</span></div>`;
    const caveat = a.example ? line(L('Illustrative data. Verify before use.', '含示例参数，使用前须核实。')) : '';
    if (compact) {
      const checks = a.issues.map((x) =>
        line([esc(x.subject), message(x), esc(x.detail)].filter(Boolean).join(' · ')),
      );
      return caveat || checks.length
        ? `<details class="eng-checks"><summary>${head}</summary>${caveat}${checks.join('')}</details>`
        : head;
    }
    const rows = a.issues.map((x) => [esc(x.subject), message(x), esc(x.detail) || '—']);

    const grouped = new Map();
    for (const x of a.issues) {
      if (!grouped.has(x.key)) grouped.set(x.key, []);
      grouped.get(x.key).push(x.subject);
    }
    const brief = [...grouped].map(([key, subjects]) => {
      const names = subjects
        .slice(0, 2)
        .map((name) => esc(name.replace(p.name + ' / ', '')))
        .join(' / ');
      const more = subjects.length > 2 ? L(` + ${subjects.length - 2}`, ` 等 ${subjects.length} 项`) : '';
      return `<li><b>${names}${more}</b> · ${message({ key })}</li>`;
    });
    const summary =
      head +
      caveat +
      (brief.length ? `<ul class="review-list">${brief.join('')}</ul>` : '');
    const details =
      (rows.length
        ? table([L('Object', '对象'), L('Review', '复核建议'), L('Detail', '关联值')], rows, 'eng-issues')
        : '') +
      (a.missing.length ? line(L('Missing sources · ', '缺少依据 · ') + a.missing.map(esc).join(' / ')) : '');
    return { summary, details };
  }
  function inputRanges(r, table, full) {
    const motor = LoadCalcMotorLabels(ui);
    const parameter = (key, shaftSource) => {
      if (key === 'interpolation') return L('Kmax interpolation', 'Kmax 插值');
      if (key === 'pointEfficiency') return L('Motor efficiency', '电机工作点效率');
      if (key === 'drivenEfficiency')
        return shaftSource === 'pump' ? L('Pump efficiency', '泵效率') : L('Fan efficiency', '风机效率');
      return label(key);
    };
    const sources = {
      torque: L('Torque and speed', '扭矩与转速'),
      pump: L('Pump duty', '泵工艺推算'),
      fan: L('Fan duty', '风机工艺推算'),
      slip: L('Slip', '滑差估算'),
      input: L('Inferred from input', '电输入反推'),
      current: L('Current ratio', '电流比粗估'),
      manufacturer: L('Manufacturer', '厂家数据'),
      measured: L('Measured', '实测'),
      gaugeClass: L('Gauge accuracy class', '仪表精度等级'),
      unknown: L('Source unspecified', '来源未注明'),
      standard: L('Standard', '规范表值'),
      experience: L('Experience', '经验值'),
      estimated: L('Estimated', '估算'),
      curve: L('MotorMaster+ estimate', 'MotorMaster+ 曲线估算'),
      ratedLimit: L('IE class minimum', 'IE 等级下限'),
    };
    const buildings = {
      office: L('Office', '办公'),
      residential: L('Residential', '住宅'),
      commercial: L('Commercial', '商业'),
      industrial: L('Industrial', '工业'),
    };
    const source = (t) => {
      if (t.key === 'flowM3h') {
        const confidence = t.flowConfidence ? ' · ' + motor.grade(t.flowConfidence) : '';
        return L('Flow · ', '流量 · ') + motor.flowSource(t.source) + confidence;
      }
      if (t.key === 'pumpInterpolation') return L('Curve source · ', '曲线来源 · ') + sources[t.source];
      return [sources[t.source] ?? L('Source unspecified', '来源未注明'), buildings[t.building]]
        .filter(Boolean).join(' · ');
    };
    // The flow band applies to Q. Velocity head has a separate evidence grade.
    const velocityGrade = t => t.velocityConfidence
      ? `<small>${L('Velocity head', '动压差')} · ${motor.grade(t.velocityConfidence)}</small>` : '';
    const gauge = (t) => t.key === 'inGauge' || t.key === 'outGauge';
    const assumption = (t) => {
      if (gauge(t)) return L('Gauge limit = class (%) × span', '仪表误差限 = 精度等级（%）× 量程跨度');
      if (t.key === 'flowM3h') return t.source === 'measured'
        ? L('Assumed variation in how well the reading represents the interval.',
          '时段代表性工程假设，非实测统计。')
        : L('Assumed flow variation without measured statistics.', '流量估算工程假设，非实测统计。');
      if (t.key === 'pumpInterpolation') return L(
        'Assumed relative change in pump efficiency. Sparse points or strong curvature can increase errors.',
        '泵效率相对变化的工程假设，非实测统计。表点稀疏或曲率大时误差可能更大。',
      );
      return L('Engineering assumption without measured statistics or external source', '工程假设，非实测统计，无外部出处');
    };
    const band = (t) => {
      const value = gauge(t) ? `${fmt(t.absoluteKpa, 5)} kPa` : `${t.pct}%`;
      return `±${value}${t.limited ? L(' · Limited', ' · 已截断') : ''}`;
    };
    const kw = (n) => fmt(n, 3);
    const bounds = (a) => a.low == null ? L('Unavailable', '暂无法估算') : `${kw(a.low)} – ${kw(a.high)} kW`;
    const driver = (t) => t ? parameter(t.key, t.shaftSource) : '—';
    const alert = (s) => `<span class="net-alert">${s}</span>`;
    const d = r.dominant;
    const lead = d ? `${esc(d.name)} · ${driver(d)}<small>${source(d)} · ${band(d)}</small>${velocityGrade(d)}${gauge(d) || d.key === 'pumpInterpolation' ? `<small>${assumption(d)}</small>` : ''}` : '—';
    const velocityUnrated = r.rows.some(row => row.velocityUnrated);
    const scope = r.partial ? L(' · Incomplete', ' · 有缺项')
      : velocityUnrated ? L(' · Some effects unquantified', ' · 有未量化项') : '';
    const stats = `<div class="range-summary">
      <div>${L('Nominal running power', '工况标称有功')}<strong>${kw(r.nominal)} kW</strong></div>
      <div>${L('Theoretical range', '理论范围')}${scope}<strong>${bounds(r)}</strong></div>
      <div>${L('Dominant input', '主导不确定参数')}<strong>${lead}</strong></div>
    </div>`;
    const notes = [];
    const flagged = r.rows.filter((row) => row.sensitive)
      .sort((a, b) => b.dominant.width - a.dominant.width);
    if (r.sensitive && d) notes.push(alert(L(
      `Running power may vary by over ${r.thresholdPct}%. Check ${driver(d)} for ${esc(d.name)} first.`,
      `工况有功偏离标称值可超过 ${r.thresholdPct}%，请先复核「${esc(d.name)}」的${driver(d)}来源。`,
    )));
    if (flagged.length && (!r.sensitive || flagged.length > 1)) {
      const row = flagged[0];
      notes.push(alert(L(
        `${flagged.length} ${flagged.length === 1 ? 'entry exceeds' : 'entries exceed'} the ${r.thresholdPct}% review threshold before distribution factors. Check ${driver(row.dominant)} for ${esc(row.name)}.`,
        `${flagged.length} 项折算前有功偏离标称值可超过 ${r.thresholdPct}%。请复核「${esc(row.name)}」的${driver(row.dominant)}来源。`,
      )));
    }
    if (r.partial) notes.push(L(
      'Check missing input bands. Their error is unknown.',
      '请核对缺项来源。缺项不代表误差为零。',
    ));
    if (r.limited) notes.push(L(
      'Some bounds reached model limits. Review the operating conditions.',
      '部分区间已按模型边界截断，请复核实际工况。',
    ));
    if (r.switched) notes.push(alert(L(
      'A Ku trial switches between the Kmax matrix and row values. Check the table limits and row factors.',
      'Ku 试算触发查表与逐行 Kmax 切换，请复核表格边界和逐行系数。',
    )));
    if (r.rows.some((row) => row.shaftSource === 'input')) notes.push(L(
      'Loads inferred from measured kW give conditional estimates. Use independent data for validation.',
      '电输入反推只给出条件估算。验证须另用独立数据。',
    ));
    const hasFlow = r.trials.some(t => t.key === 'flowM3h');
    if (r.trials.some(t => t.key === 'flowM3h' && t.source === 'measured')) notes.push(L(
      'The ±10% flow trial covers interval representativeness. Check meter accuracy separately.',
      '同步流量 ±10% 仅评估时段代表性，流量计精度另核。',
    ));
    if (velocityUnrated) notes.push(L(
      'Pipe diameter or entered velocity errors are unquantified. Check them separately from gauge accuracy.',
      '管内径或所填流速误差未量化，须与压力表精度分开复核。',
    ));
    if (r.trials.length) {
      notes.push(r.trials.some(gauge) ? L(
        'Each gauge uses its own error limit. Other bands are engineering assumptions without measured statistics.',
        '压力表按各自误差限试算，其余区间为工程假设，非实测统计。',
      ) : L('Input bands are engineering assumptions without measured statistics.', '输入区间为工程假设，非实测统计。'));
      notes.push(L(
        'Only one input varies at a time. Combined changes may exceed this range. It gives no confidence interval or production accuracy guarantee.',
        '仅算单参数包络，多项同时变化可能超出范围。该范围不代表统计置信区间，也不承诺生产精度。',
      ));
    }
    const summary = stats + line(notes.join(' '));
    if (!full) return { summary, details: '' };
    const lowHigh = L('Low / nominal / high', '低 / 标称 / 高');
    const triple = (lo, mid, hi, digits = 3) => [lo, mid, hi].map(n => fmt(n, digits)).join(' / ');
    const title = (s) => esc(s.name) + (s.subjectType === 'node' ? L(' · Group', ' · 整组') : '');
    const groups = r.switched || r.rows.some(row => row.subjectType === 'node');
    const rows = table(
      [L('Entry', '对象'), L('Nominal kW', '标称 kW'), L('Before distribution', '折算前有功范围'),
        L('Dominant input', '主导参数'), L('Review', '复核提示')],
      r.rows.map((row) => {
        const flags = [];
        if (row.sensitive) flags.push(alert(L(`Over ${r.thresholdPct}%`, `偏差超过 ${r.thresholdPct}%`)));
        if (row.limited) flags.push(L('At model limit', '边界截断'));
        if (row.fallback) flags.push(L('Row Kmax fallback', '已回退至逐行 Kmax'));
        if (row.switched) flags.push(L('Kmax fallback changed', '查表回退状态变化'));
        if (row.missing.length) flags.push(L('No band for ', '缺少区间 · ') +
          row.missing.map((k) => parameter(k, row.shaftSource)).join(' / '));
        if (row.missing.includes('density')) flags.push(L('Check source and building type', '核对来源与建筑类型'));
        if (row.velocityUnrated) flags.push(L('Diameter or velocity uncertainty unquantified', '管内径或流速误差未量化'));
        return [title(row), kw(row.nominal), bounds(row), driver(row.dominant), flags.join(' · ') || '—'];
      }),
      'range-rows',
    );
    const groupNote = groups ? line(L(
      'Each group Kmax applies once to the utilization rows directly assigned to that node. Do not add group and row kW. A Ku trial shows the changed row locally and includes any change for its peers in mode kW.',
      '整组 Kmax 只对节点直属的利用系数法各行统一试算一次。整组与逐行有功不可相加。Ku 试算的折算前有功仅列本行，工况有功计入查表对同组其他行的影响。',
    )) : '';
    if (!r.trials.length) return { summary, details: groupNote + rows };
    const note = L(
      'Ranked by mode range width, including distribution factors. Each triplet is sorted separately. The range includes nominal and endpoint results.',
      '按计入配电系数后的工况范围宽度降序排列。各列独立排序，范围含标称值与端点试算值。',
    );
    const process = r.rows.some((row) => row.shaftSource === 'pump' || row.shaftSource === 'fan') ? L(
      ' Pump and fan efficiency uncertainty is tested separately from other duty inputs.',
      '泵和风机效率自身的不确定度单独试算。',
    ) : '';
    const flow = hasFlow ? L(
      ' The flow band replaces the shaft load band and includes interior power extremes. Flow changes update velocity head from diameters and pump efficiency within the curve limits. Entered velocities stay fixed.',
      '流量区间替代轴负载率区间，计入区间内功率极值。按管径换算的动压差和查表泵效率随流量更新，超出曲线时截断。直接填写的流速保持不变。',
    ) : '';
    const details = groupNote + rows + line(note + process + flow) + table(
      [L('Review priority', '复核优先级'), L('Source and band', '来源与假设幅度'),
        L('Input', '参数') + ' · ' + lowHigh,
        L('Local kW', '折算前 kW') + ' · ' + lowHigh,
        L('Mode kW', '工况 kW') + ' · ' + lowHigh,
        L('Width kW', '宽度 kW')],
      r.trials.map((t, i) => {
        const unit = gauge(t) ? 'kPa' : t.key === 'interpolation' ? '×'
          : E.fields[t.key === 'pumpInterpolation' ? 'drivenEfficiency' : t.key].unit;
        const reference = t.reference ? `<small>${esc(t.reference)}</small>` : '';
        const switched = t.switched ? alert(L('Kmax fallback changed', '查表回退状态变化')) : '';
        return [
          `${i + 1}. ${title(t)}<small>${driver(t)}</small>${switched}`,
          `${source(t)}${reference}<b>${band(t)}</b><small>${assumption(t)}</small>${velocityGrade(t)}`,
          `${triple(t.inputLow, t.base, t.inputHigh, 5)} ${unit}`,
          triple(t.rowLow, t.rowNominal, t.rowHigh),
          triple(t.low, t.nominal, t.high),
          `<b>${kw(t.width)}</b>`,
        ];
      }),
      'range-trials',
    );
    return { summary, details };
  }
  function sensitivity(p, trials, table) {
    if (!trials.length)
      return { summary: line(L('No measurable change.', '试算未见明显变化。')), details: '' };
    const signed = (n) => (n < -1e-9 ? '−' : n > 1e-9 ? '+' : '') + num(Math.abs(n));
    const outputs = [
      L('Active power', '运行有功'),
      L('Apparent power', '运行视在功率'),
      L('Starting peak', '启动峰值'),
      L('Max running current', '最大运行电流'),
    ];
    const unit = ['kW', 'kVA', 'kVA', 'A'];
    const param = (t) => `${fmt(t.base, 4)} → ${fmt(t.value, 4)} ${E.fields[t.key]?.unit ?? '%'}`;
    const fallback = (t) => (t.switched ? L(' · Kmax fallback changed', ' · 查表回退状态变化') : '');
    const summary = `<ol class="trial-list">${trials
      .slice(0, 3)
      .map((t) => {
        const i = t.impactIndex;
        return `<li><div><b>${esc(t.name.replace(p.name + ' / ', ''))} · ${label(t.key)}</b><small>${param(t)}${fallback(t)}</small></div><div>${outputs[i]} <b>${signed(t.changes[i])} ${unit[i]}</b><small>${signed(Math.sign(t.changes[i]) * t.impact * 100)}%</small></div></li>`;
      })
      .join('')}</ol>`;
    const details =
      line(
        L(
          'Vary one input by ±10% within bounds. Rank by largest relative output change, keeping the stronger direction per input. Δ denotes change from baseline.',
          '逐项试算 ±10%，超限时取边界。按四项输出中最大的相对变化排序，每项只列影响较大的方向。Δ 为相对基准的增减量。',
        ),
      ) +
      table(
        [
          L('Input', '对象 / 参数'),
          L('Trial', '原值 → 试算'),
          L('Impact', '最大变化'),
          'Δ kW',
          'Δ kVA',
          L('Δ peak kVA', 'Δ 启动 kVA'),
          L('Δ max A', 'Δ 运行最大相 A'),
        ],
        trials.map((t) => [
          `${esc(t.name)}<small>${label(t.key)}${fallback(t)}</small>`,
          param(t),
          `<b>${num(t.impact * 100)}%</b>`,
          ...t.changes.map(signed),
        ]),
      );
    return { summary, details };
  }
  function analysis(p, data, table, show = {}) {
    const { result: r, rows, phase } = data;
    const { assigned, thdiCount, high: peakPhase, low } = phase;
    const m = r.phaseData,
      three = p.phases === 3;
    const scope = [];
    if (phase.splitEvenly)
      scope.push(
        assigned
          ? L('Unassigned loads split evenly', '未指定相别的负载按三相均分')
          : L('Balanced three-phase estimate', '按三相均分估算'),
      );
    if (!thdiCount) scope.push(L('THDi unavailable, harmonics excluded', '未提供 THDi，未计谐波'));
    else if (thdiCount < r.rows.length)
      scope.push(
        L(
          `THDi supplied for ${thdiCount}/${r.rows.length} entries only`,
          `仅计入 ${thdiCount}/${r.rows.length} 项已提供的 THDi`,
        ),
      );
    const imbalance =
      assigned && m.imbalance > 1e-8
        ? `${peakPhase.name} ${num(peakPhase.amps)} A · ${low.name} ${num(low.amps)} A · ${L('Max deviation / mean', '电流幅值不平衡率')} <b>${num(m.imbalance)}%</b>${L('. Review phase allocation.', '，请复核单相回路分配。')}`
        : '';
    let body = '';
    if (show.phases !== false && (assigned || thdiCount)) {
      body = table(
        [
          L('Phase', '相别'),
          'kW',
          'kvar',
          'kVA',
          L('RMS A', '有效值 A'),
          L('Start max A', '启动最大 A'),
          ...(thdiCount ? [L('Fundamental A', '基波 A'), L('Harmonic A', '谐波 A'), 'THDi'] : []),
        ],
        phase.phases.map((v) => [
          v.name,
          num(v.p),
          num(v.q),
          num(v.s),
          num(v.amps),
          num(v.peakA),
          ...(thdiCount
            ? [
                num(v.baseA),
                v.hasTHDi ? num(v.harmonicA) : '—',
                v.hasTHDi && v.amps ? num(v.thdi) + '%' : '—',
              ]
            : []),
        ]),
      );
      if (three && assigned)
        body += line(
          `${L('Mean current', '平均相电流')} ${num(m.mean)} A · ${L('Max deviation / mean', '最大偏差 / 均值')} ${num(m.imbalance)}% · ${L('Fundamental neutral', '基波中性线电流')} ${num(m.neutral)} A`,
        );
      if (thdiCount)
        body += line(
          `${L('Modeled harmonic increase', '已计谐波使视在功率增加')} ${num(m.s - m.base)} kVA · ${L('Same-phase magnitudes added. Unknowns excluded.', '同相谐波按幅值叠加，未知项未计。')}`,
        );
    }
    const phaseTable = body;
    body = '';
    const inputs = show.phases === false ? [] : rows.filter((x) => x.load.phase || x.load.thdi !== undefined);
    if (inputs.length)
      body += table(
        [
          L('Entry', '条目'),
          L('Phase', '接相'),
          'THDi',
          L('Displacement PF', '位移 PF'),
          L('True PF', '真实 PF'),
          L('Project kVA', '项目 kVA'),
        ],
        inputs.map((x) => [
          esc(x.load.name),
          x.load.phase ?? (three ? '3φ' : '1φ'),
          x.load.thdi === undefined ? '—' : x.load.thdi + '%',
          fmt(x.dpf, 4),
          x.load.thdi === undefined ? '—' : fmt(x.dpf / E.electrical.distortion(x.load), 4),
          num(x.s),
        ]),
      );
    if (show.phases !== false && thdiCount)
      body += line(
        L(
          'Assume sinusoidal voltage. True PF = displacement PF / √(1 + THDi²). Add harmonic RMS magnitudes within a phase as an upper estimate. Unknown THDi excluded. No harmonic neutral estimate or sequence-component analysis.',
          '假定电压正弦。真实 PF = 位移 PF / √(1 + THDi²)，THDi 取小数。同相各项谐波有效值按幅值相加估算上界，未知项未计。中性线仅计基波矢量和，不含三次等谐波，电流偏差率不代表负序分量。',
        ),
      );
    const phaseInputs = body;
    body = '';
    const timed = show.starting === false ? [] : r.steps.filter((s) => s.timed);
    if (timed.length) {
      body += table(
        [
          L('Motor', '电机'),
          L('Delay s', '延时 s'),
          L('Stage 1 s', '首段 s'),
          L('Stage 2 A/unit', '次段 A/台'),
          L('Stage 2 PF', '次段 PF'),
          L('Stage 2 s', '次段 s'),
        ],
        rows
          .filter((x) => x.load.startSeconds)
          .map(({ load: l }) => [
            esc(l.name),
            l.startDelay ?? 0,
            l.startSeconds,
            l.secondAmps ?? '—',
            l.secondPf ?? '—',
            l.secondSeconds ?? '—',
          ]),
      );
      body += table(
        [
          L('Step / seconds', '步骤 / 秒'),
          L('Starting motors', '启动中电机'),
          'kW',
          'kVA',
          L('Max phase A', '最大相 A'),
        ],
        timed.flatMap((s) =>
          s.timeline.map((t) => [
            `${s.step} · ${t.time} – ${t.end ?? '…'}`,
            t.motors.map(esc).join(' / ') || '—',
            num(t.p),
            t.time === s.peakTime ? `<b>${num(t.s)} *</b>` : num(t.s),
            num(t.amps),
          ]),
        ),
      );
      body += line(
        L(
          '* Step kVA peak. (2) marks stage two. Constant RMS per stage. Steps start after prior motors settle. No acceleration or voltage dynamics.',
          '* 为本步 kVA 峰值，(2) 表示第二段。段内有效值恒定，每步待上一步稳定后投入。未模拟加速曲线及电压动态。',
        ),
      );
    }
    return { scope, imbalance, phase: phaseTable, phaseInputs, motor: body, harmonics: thdiCount > 0 };
  }
  return { phaseField, fields, sync, analysis, inputRanges, sensitivity, reviewBlock };
};
