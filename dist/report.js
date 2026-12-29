'use strict';
// Analysis and print layouts share the same metrics and numerical results.
globalThis.LoadCalcReport = function (
  { project, result, view, lang, fullReport = false, trials, data },
  ui,
  parts,
) {
  const { E, L, esc, fmt, wordmark, label, starts, dutyOptions, reportTitle, systemLine, devices } = ui;
  const { chart, countSummary, inputSummary } = parts;
  const { loadTable, networkDetails, stepTable, detailTable, composition } = LoadCalcReportTables(
    { project, result, view, lang, data },
    ui,
    parts,
  );
  function modeLabel() {
    return `<p class="net-note">${L('Current mode', '当前工况')} · <b>${esc(ui.distribution.current())}</b>　${result.rows.length} / ${project.loads.length} ${L('entries active', '项投入')}${data.assumptions.fallbackNodeIds.length ? ` <b class="net-alert">${L('Review Kmax fallback', 'Kmax 已回退，请复核')}</b>` : ''}</p>`;
  }
  function metrics() {
    const r = result;
    const columns = [
      ['runP', L('Running active power', '运行有功功率')],
      ['runS', L('Running apparent power', '运行视在功率')],
      ['runA', L('Max running current', '最大运行线电流')],
      ['peakS', L('Starting peak', '启动期间峰值')],
    ];
    const multiple = r.comparison.length > 1;
    const cards = columns.map(([key, title]) => {
      const { value: max, modes, unit } = data.maxima[key];
      let highest = '';
      if (multiple) {
        const more = modes.length > 1 ? L(` + ${modes.length - 1}`, ` 等 ${modes.length} 个工况`) : '';
        highest = `<div class="mode-max">${L('Max across modes', '跨工况最大')} <b>${fmt(max, 2)} ${unit}</b><span>${esc(modes[0].scenario)}${more}</span></div>`;
      }
      return `<div><span>${title}</span><strong>${fmt(r[key], 2)} <small>${unit}</small></strong>${highest}</div>`;
    });
    return `<div class="load-metrics">${cards.join('')}</div>
      <div class="metric-foot">${inputSummary(r)
        .map(([title, value]) => `${title} <b>${value}</b>`)
        .join(
          ' · ',
        )} · ${L('Reactive power', '运行无功')} <b>${fmt(r.runQ, 2)} kvar</b> · PF <b>${r.runS ? fmt(r.pf, 3) : '—'}</b> · ${countSummary(r)}</div>`;
  }
  function profile() {
    return `<div class="chart-header"><span><i class="legend-dot dark"></i>${L('Running after step', '投入后稳态')}</span><span><i class="legend-dot"></i>${L('Step peak', '步内峰值')}</span></div>${chart()}`;
  }
  function findings(e) {
    const r = result,
      s = r.peak;
    if (!s) return `<p class="net-note">${L('No active loads in this mode.', '当前工况无负载投入。')}</p>`;
    const row = (title, value) => `<div><b>${title}</b><span>${value}</span></div>`;
    const { largest, largestShare } = data.statistics;
    const t = data.peak;
    const time = s.timed ? ` · ${t.time}${t.end === null ? '+' : '–' + t.end} s` : '';
    const { names } = t;
    const items =
      names.slice(0, 3).map(esc).join(' / ') +
      (names.length > 3 ? L(` + ${names.length - 3}`, ` 等 ${names.length} 项`) : '');
    const overlap = t.overlap ? L(' overlap. Check start delays.', ' 启动重叠，请核对延时。') : '';
    const notes = [
      row(
        L('Largest running load', '最大运行负载'),
        `${esc(largest.load.name)} · ${fmt(largest.p, 2)} kW · ${L('Share of active power', '占运行有功')} <strong>${fmt(largestShare)}%</strong>`,
      ),
      row(
        L('Peak interval', '启动峰值时段'),
        `<strong>${L('Step', '步骤')} ${s.step}${time}</strong> · ${items}${overlap}`,
      ),
      e.imbalance ? row(L('Phase allocation', '分相负载'), e.imbalance) : '',
      startingComparison(),
      row(
        L('Starting power', '启动有功需求'),
        `${L('Max step increase', '最大单步增量')} <strong>${fmt(r.maxStepP, 2)} kW</strong> · ${L('System peak', '系统峰值')} <strong>${fmt(r.peakP, 2)} kW</strong> · ${L('Max current', '最大电流')} ${fmt(r.peakA, 2)} A`,
      ),
      row(
        L('Steady reference', '稳态规划参考'),
        `${L('Target utilization', '目标负载率')} ${project.targetLoad}% · <strong>${fmt(r.steadyKw, 2)} kW / ${fmt(r.steadyKva, 2)} kVA</strong>${L(' before derating', '，未计环境降额')}`,
      ),
      r.rechargeKw
        ? row(
            L('UPS charging', 'UPS 回充'),
            `${fmt(r.rechargeKw, 2)} kW · ${L('Included in input', '已计入运行输入功率')}`,
          )
        : '',
    ];
    const limit =
      project.voltageDip === null
        ? ''
        : L(`Voltage dip limit ${project.voltageDip}%. `, `允许电压骤降 ${project.voltageDip}%。`);
    const scope = [
      ...e.scope,
      L('Nominal voltage assumed. Starting peak is short-term. ', '按额定电压估算，启动峰值仅表示短时需求。'),
    ].join(' · ');
    return `<div class="findings">${notes.join('')}</div><p class="scope-note">${scope}${limit}${L('Voltage and frequency transients not assessed.', '未校核电压骤降及频率响应。')}</p>`;
  }
  function startingComparison() {
    const r = result;
    if (r.steps.length < 2 && !r.rows.some((x) => x.load.startDelay)) return '';
    const { difference, reductionPercent } = data.statistics;
    const percent = fmt(Math.abs(reductionPercent), 1);
    const change =
      Math.abs(difference) < 1e-8
        ? L('Same peak', '峰值相同')
        : difference > 0
          ? L(`${percent}% lower`, `峰值降低 ${percent}%`)
          : L(`${percent}% higher`, `峰值升高 ${percent}%`);
    return `<div><b>${L('Starting comparison', '启动顺序对比')}</b><span>${L('Simultaneous peak', '全部同时启动峰值')} ${fmt(r.simultaneousS, 2)} kVA · ${L('Current sequence', '当前顺序')} ${fmt(r.peakS, 2)} kVA · <strong>${change}</strong></span></div>`;
  }
  function motorBasis() {
    const guide = view === 'guide';
    const methods = new Set();
    if (!guide) {
      for (const row of data.rows) {
        if (row.load.motorPoint) methods.add((row.operatingPoint ?? E.motorOperatingPoint(row.load)).method);
      }
      if (!methods.size) return '';
    }
    const lines = [
      L(
        'Motor operating point · For n motors rated at Pn shaft kW each, total shaft output = n × Pn × shaft load fraction x. For x > 0, running input = shaft output ÷ η(x). Motor losses = running input − shaft output. Pe uses rated efficiency ηFL. For multiplier starts, full input kVA = Pe ÷ rated true PF.',
        '电机工作点法 · n 为台数，Pn 为单台额定轴功率，整行轴功率 = n × Pn × 轴负载率 x。x 大于零时，运行电输入 = 整行轴功率 ÷ 工作点效率 η(x)。电机损耗 = 运行电输入 − 整行轴功率。Pe 按额定效率 ηFL 计算。倍率启动时，满载输入 kVA = Pe ÷ 额定真实 PF。',
      ),
      L(
        'Shaft load and efficiency have separate confidence grades. Verify accuracy with independent site readings. If no curve applies, the calculator requests operating data or a different method. It never substitutes rated efficiency automatically.',
        '轴负载率与工作点效率分别标注来源和置信度，精度需用独立现场读数验证。无适用曲线时，系统提示补充工作点数据或换用其他方法，不自动以额定效率代替。',
      ),
    ];
    if (guide || data.rows.some(({ load }) => load.motorPoint?.pumpPressure)) {
      lines.push(L(
        'Pump head from pressure readings · H = Δp/(ρg) + Δz + Δδ + (v²out − v²in)/(2g) + hL. Each difference is outlet minus inlet. Use a common pressure reference in Pa. z is section elevation and δ is gauge height above its section. Add only losses between each measuring section and its pump flange to hL. Exclude the rest of the system. For the same liquid in both sensing lines, count each height once. Section velocity v = Q/A with Q in m³/s. Missing velocity head can have either sign.',
        '压力表换算泵扬程 · H = Δp/(ρg) + Δz + Δδ + (v²出口 − v²进口)/(2g) + hL。各差值取出口减进口。压力统一基准并换算为 Pa，z 为测量截面高程，δ 为表高减本侧截面高。hL 仅计两侧测量截面至对应泵法兰段损失，排除系统其余管损。两侧引压管充满同种介质时，高差各计一次。截面流速 v = Q/A，Q 取 m³/s。未计入的动压差可能为正或负。',
      ));
      lines.push(L(
        'Mixed pressure example · At local atmospheric pressure of 91.39 kPa, 71.39 kPa absolute at the inlet gives 71.39 − 91.39 = −20 kPa gauge. With 180 kPa gauge at the outlet, Δp = 180 − (−20) = 200 kPa. At 1,000 kg/m³ the pressure term alone is 20.3943 m.',
        '混合基准算例 · 当地大气压为 91.39 kPa，进口绝压为 71.39 kPa，先换为表压 71.39 − 91.39 = −20 kPa。出口表压为 180 kPa，压差为 180 − (−20) = 200 kPa。密度取 1,000 kg/m³ 时，仅压差项为 20.3943 m。',
      ));
    }
    if (guide || data.rows.some(({ load }) => load.motorPoint?.pumpFlow))
      lines.push(L(
        'Flow per pump · For a volume balance, Q (m³/h) = 3600 × net volume (m³) / elapsed seconds. For corresponding operating points, Q = Q₁ × n/n₁. Confirm the same pump and impeller, similar liquid and adequate cavitation margin. Speed alone cannot establish the operating point. Use simultaneous readings or a balance over the same steady interval.',
        '单泵流量 · 物料衡算按 Q（m³/h）= 3600 × 净输送体积（m³）/ 秒数。相似工况按 Q = Q₁ × n/n₁ 推算，须确认同泵同叶轮、介质性质相近且汽蚀裕度充足。仅凭转速无法确定实际工况，优先采用同步读数或同一稳定时段的衡算值。',
      ));
    if (guide || data.rows.some(({ load }) => load.motorPoint?.pumpCurve))
      lines.push(L(
        'Pump Q–H–η curve · Use a table matching speed, impeller and fluid. Interpolate head and efficiency linearly between adjacent flows, without extrapolation. Use curve head for comparison only. Interpolated efficiency has its own ±5% relative trial, an engineering assumption separate from the source band. Exact table points omit this trial.',
        '泵 Q–H–η 曲线 · 采用同转速、同叶轮、同介质的表格。按相邻流量点线性插值扬程与泵效率，不外推。曲线扬程仅作对照。插值得到的泵效率另按相对 ±5% 试算，属工程假设，与来源区间分开。命中表点时不做插值试算。',
      ));
    if (guide || methods.has('motorMaster'))
      lines.push(L(
        'MotorMaster+ estimate · η(x) = ηFL × f(x) ÷ f(1), f(x) = ax ÷ (b + x) + cx. Between ratings with the same pole count, interpolate a, b and c linearly in ln(hp).',
        'MotorMaster+ 曲线估算 · η(x) = ηFL × f(x) ÷ f(1)，f(x) = ax ÷ (b + x) + cx。同极数相邻功率档之间，按 ln(hp) 对 a、b、c 线性插值。',
      ));
    if (guide || methods.has('lossSplit'))
      lines.push(L(
        'Loss estimate · P0 is the measured no-load input per motor at rated conditions. Full-load loss D = Pn ÷ ηFL − Pn. Running input = n × [Pn × x + P0 + (D − P0) × x²]. At zero load use n × P0. Copper loss subtraction is for review only. Measured P0 alone cannot confirm loaded accuracy. Check against an independent operating point.',
        '损耗估算 · P0 为额定条件下单台实测空载总电输入，单台满载损耗 D = Pn ÷ ηFL − Pn。运行电输入 = n × [Pn × x + P0 + (D − P0) × x²]。空载时取 n × P0，扣铜后的损耗仅供复核。实测 P0 不能保证带载估算更准，请用独立带载点核对。',
      ));
    return lines.map((line) => `<p>${line}</p>`).join('');
  }
  function basis() {
    const formulas = Object.entries(E.methods)
      .filter(
        ([id]) => view === 'guide' || data.rows.some(({ method, load }) => method === id && !load.motorPoint),
      )
      .map(([, rule]) => `<p>${L(...ui.methodBasis[rule.labelKey])}</p>`)
      .join('');
    return `<div class="basis">
    ${view === 'guide' || result.units ? `<p>${L('Equipment input Pe = unit kW × quantity ÷ efficiency.', '设备组满载输入 Pe = 单机功率 × 台数 ÷ 效率。')}</p>` : ''}
    ${formulas}
    ${motorBasis()}
    <p>${L('Assume lagging displacement PF. Sum phase kVA.', '位移功率因数按滞后估算，各相视在功率相加。')} Q = P × tan(arccos DPF) · Iφ = √(I₁² + Ih²) · Sφ = Uφ × Iφ / 1000 · PF = ΣP / ΣSφ${L('. ', '。')}${L('Steady reference = running demand ÷ target utilization.', '稳态规划参考值 = 运行需求 ÷ 目标负载率。')}</p>
    <p>${L('The simultaneous reference removes steps and delays, retaining all motor stages. Prior loads stay on. Multiplier-based starts use full input kVA × current multiplier and starting PF. Other loads connect at running demand.', '同时启动对比取消全部分步和延时，保留各段时长及电流，比较全过程峰值。前序设备保持运行。倍率法启动按满载输入 kVA × 启动电流倍数和启动 PF 计算，其他负载按运行值投入。')}</p>
    ${view === 'guide' || result.rechargeKw ? `<p>${L('UPS AC recharge input is added after the group calculation. Both use the same input PF.', 'UPS 回充交流输入功率按台数另加在折算后的运行输入上，采用相同输入功率因数。')}</p>` : ''}
    ${view === 'guide' || result.rows.some((x) => x.start?.amps) ? `<p>${L('Known motor line current overrides the multiplier. Starting kVA = per-unit A × quantity × V × phase factor / 1000. Use phase voltage for L–N and √3 × line voltage for balanced motors.', '已知电机启动电流时，启动 kVA = 单台启动线电流 × 数量 × 电压 × 相制系数 ÷ 1000。单相用相电压，三相均分用 √3 × 线电压。')}</p>` : ''}
    <p>${L('Currents assume nominal voltage. Values are rounded after aggregation. No voltage transients, harmonic spectra or neutral harmonic currents are simulated. Starting kVA is a short-duration demand, not a continuous rating.', '电流按额定电压估算，合计后再取舍显示精度。未模拟电压瞬态、谐波频谱及中性线谐波电流。启动 kVA 为短时需求，不能直接作为设备持续额定容量。')}</p>
  </div>`;
  }

  const print = view === 'report';
  const block = (title, body, extra = '') =>
    body
      ? `<section class="net-results eng-analysis ${print ? '' : 'card'} ${extra}">${title ? `<h3>${title}</h3>` : ''}${body}</section>`
      : '';
  const detail = (title, body) =>
    !body
      ? ''
      : print
        ? block(title, body)
        : `<details class="card net-results eng-analysis report-detail"><summary>${title}</summary>${body}</details>`;
  function trialSection(immediate = false) {
    const values = trials.get(project, result, immediate);
    if (trials.error)
      return `<section class="eng-status" role="alert">${L(
        'Sensitivity results unavailable. This report omits the ±10% trials.',
        '敏感性分析失败，本报告缺少 ±10% 试算结果。',
      )}<button type="button" class="btn small" data-action="retry-trials">${L('Retry', '重试')}</button></section>`;
    if (!values)
      return `<section id="trial-pending" class="eng-status" role="status" aria-busy="true">${L('Calculating sensitivity…', '正在计算敏感性…')}</section>`;
    const output = ui.engineering.sensitivity(project, values, loadTable);
    return (
      block(
        L('Sensitivity · current mode ±10%', '敏感性分析 · 当前工况 ±10%'),
        print ? output.details || output.summary : output.summary,
        'keep',
      ) + (print ? '' : detail(L('Sensitivity trials', '敏感性试算明细'), output.details))
    );
  }
  function content() {
    const r = result;
    const full = !print || fullReport;
    const net = networkDetails(full);
    const { rows } = data;
    const e = r.peak ? ui.engineering.analysis(project, data, loadTable) : {};
    const review = r.peak ? ui.engineering.reviewBlock(project, r, loadTable, false, data.review) : {};
    const highlights = `${print ? modeLabel() : ''}${metrics()}${r.peak ? `<h3>${L('Load highlights', '负载特征')}</h3>` : ''}${findings(e)}${review.summary || ''}`;
    const parts = [block('', highlights, 'overview'), block('', net.modes, 'keep')];
    if (r.peak) {
      parts.push(
        block(
          L('Starting demand by step', '分步启动分析'),
          `<div class="keep">${profile()}</div>${stepTable()}`,
        ),
        block(L('Load composition', '负载构成'), composition(), 'keep'),
        block(
          e.harmonics ? L('Phase currents and harmonics', '分相电流与谐波') : L('Phase currents', '分相电流'),
          e.phase,
          'keep',
        ),
      );
      if (net.nodes) parts.push(block('', net.nodes));
      if (data.inputRanges) {
        const output = ui.engineering.inputRanges(data.inputRanges, loadTable, full);
        const motorsOnly = data.inputRanges.rows.every(row => row.shaftSource);
        parts.push(
          block(motorsOnly ? L('Motor operating points · theoretical power range', '电机工作点 · 理论有功范围')
            : L('Active mode · theoretical power range', '当前工况 · 理论有功范围'),
            output.summary, 'motor-ranges keep'),
          detail(motorsOnly ? L('Motor input ranges and review priorities', '电机电输入范围与复核优先级')
            : L('Load ranges and review priorities', '负载范围与复核优先级'), output.details),
        );
      }
      if (full) parts.push(trialSection());
      const schedule = L('Load schedule and calculations', '负载清单与逐项计算');
      parts.push(detail(schedule, detailTable(rows)));
      if (full) {
        parts.push(
          detail(L('Review details', '复核明细'), review.details),
          detail(L('Motor starting intervals', '电机分段启动'), e.motor),
          detail(L('Connection and PF inputs', '相别与功率因数明细'), e.phaseInputs),
        );
      }
    }
    if (full) {
      parts.push(detail(print ? '' : L('Distribution and inputs', '配电明细与参数追溯'), net.trace));
      if (r.peak) parts.push(detail(L('Calculation basis and scope', '计算依据与适用范围'), basis()));
    }
    if (project.timeSeries)
      parts.unshift(`<p class="net-note">${print ? L(
        'These results cover steady demand and starting steps. Operating cycles and meter comparisons are available separately under Load profiles.',
        '以下为稳态需求和分步启动计算。运行周期及实测对比请另见「时序仿真」。',
      ) : L('Steady and starting loads only. See Load profiles for cycles.', '仅含稳态与启动。周期负载见「时序仿真」。')}</p>`);
    return parts.join('');
  }
  function resultsPage() {
    return `<div class="stack analysis">${content()}</div>`;
  }
  function reportPage() {
    const p = project;
    const date = new Date().toLocaleDateString(lang === 'zh' ? 'zh-CN' : 'en-GB');
    const formats = [L('Standard report', '标准报告'), L('Full report', '完整报告')];
    const controls = `<div class="report-options"><div role="group" aria-label="${L('Report scope', '报告范围')}">${formats
      .map(
        (title, i) =>
          `<button type="button" data-action="report-format" data-id="${i ? 'full' : 'standard'}" aria-pressed="${fullReport === Boolean(i)}">${title}</button>`,
      )
      .join('')}</div>
      <span>${fullReport ? L('Includes trial results, sources and formulas', '含试算、参数追溯及计算依据') : L('Findings, checks and load schedule', '含主要结论、复核提示与负载清单')}</span></div>`;
    // Print margin boxes take CSS strings. Encode user input, including HTML delimiters.
    const caption = (s) => {
      const chars = Array.from(s);
      const short = chars.length > 24 ? [...chars.slice(0, 23), '…'] : chars;
      return short.map((c) => '\\' + c.codePointAt(0).toString(16) + ' ').join('');
    };
    const running = `<style media="print">@page {
      @top-left { content: "${caption(p.code || p.name)} · ${reportTitle()}"; }
      @top-right { content: "${L('Mode', '工况')} · ${caption(ui.distribution.current())}    ${date}"; }
    }</style>`;
    return `${controls}${running}<article class="report">
    <header class="report-head"><div class="report-brand">${wordmark()}</div>
      <div><h2>${reportTitle()}</h2><p>${formats[Number(fullReport)]} · ${date}</p></div></header>
    <div class="report-project">
        <h2>${esc(p.name)}</h2><p>${[p.code, p.location, dutyOptions().find(([v]) => v === p.duty)[1], systemLine(), p.altitude + ' m', p.temperature + ' °C'].filter(Boolean).map(esc).join(' · ')}</p></div>
    ${content()}
    <p class="sign-off">${L('Prepared by', '编制')} ______________　${L('Reviewed by', '复核')} ______________　${L('Date', '日期')} ______________</p>
    </article>`;
  }
  function guidePage() {
    return `<section class="card"><div class="card-body doc">
  <details><summary>${L('Project, supply and starting sequence', '项目、供电与启动顺序')}</summary>
  <p>${L('Use a separate project for each supply or voltage. Enter line-to-line voltage for three phases. Altitude and temperature are recorded without automatic derating. The voltage dip is a limit only.', '不同电压或独立供电点请分项目计算。三相填线电压，单相填实际供电电压。海拔与温度仅记录，不自动降额。电压骤降仅记录限值。')}</p>
  <p>${L('Drag cards between steps or use Move to. Hold a card outside all steps for two seconds to create a step. Split a quantity into separate entries to stagger starts. Up to 200 entries and 20 steps per project.', '拖动设备卡片或使用“移至”更换步骤，拖到步骤框外停留两秒可新增步骤。相同设备分批投入时请分行填写。每项目最多 200 项、20 步。')}</p>
  </details><details><summary>${ui.distribution.title()}</summary>
  <p>${L('Project contribution = local active power × cumulative Kp. Select a node path in the schedule to locate it.', '项目贡献 = 折算前有功 × 累计 Kp。点击清单中的节点路径可定位到配电树。')}</p>
  <p>${L('Assign loads to nodes. At each level multiply the sums of child outputs and local demand by Kp and Kq respectively. Each mode combines only its enabled loads. New entries are on in every mode. Each mode keeps its own starting sequence and removes empty steps.', '在配电树中分配负载。各层汇总直属负载及下级输出后，有功、无功分别乘 Kp、Kq。每个工况只计入勾选的负载，新增条目默认在所有工况中投入。各工况独立保存启动顺序，空步骤自动删除，后续步骤依次前移。')}</p>
  <p>${L('For utilization loads directly on the same node, use unit input p and count n. Group Kmax replaces row values. Matrix lookup uses bilinear interpolation and reverts to row values outside the table.', '同一节点直属利用系数法设备按单台满载电输入 p 和数量 n 统计，整组 Kmax 覆盖逐行值。矩阵采用双线性插值，越界时退回逐行值。')} ne = (Σnp)² / Σ(np²) · KuΣ = Σ(npKu) / Σ(np)</p>
  </details><details><summary>${L('Load profiles and meter comparison', '时序仿真与实测对比')}</summary>
  <p>${L('Set a first start and a repeating sequence of states per load. Enter total input kW and displacement PF for the whole row. Unscheduled loads keep their static contribution. Include startup as a separate state if needed.', '为设备设置首次投入时间和循环状态，每个状态填写整行总输入 kW 和位移功率因数。未设周期的设备保持稳态贡献。如需模拟启动，请单独添加启动状态。')}</p>
  <p>${L('Import start_s,kw from the same metering point, with average kW for each complete window. WAPE is total absolute error divided by total measured kW. A trial multiplier uses the first 70% of matches. Compare errors on the remaining windows before applying any changes.', '在同一计量点采集各完整窗口平均有功，按 start_s,kw 导入。WAPE 为绝对误差之和除以实测值之和。用前 70% 的匹配窗口试算倍率，在剩余窗口对比调整前后的误差。')}</p>
  </details><details><summary>${L('Engineering checks', '精算与校验')}</summary>
  <p>${L('The theoretical range ranks single-input trials by their effect on active power in the current mode. For Kd, Ku, Kmax and W/m², tag the parameter source. A group Kmax uses the group or matrix source. Include a building type for W/m². Check missing bands before using the ranking. Joint deviations can exceed the displayed range.', '理论有功范围按单参数试算引起的当前工况有功范围宽度排序。请在 Kd、Ku、Kmax、W/m² 的参数依据中标明来源，整组 Kmax 请标在节点或矩阵依据中。W/m² 还需标明建筑类型。使用排序前请检查缺项。多个参数同时偏离时，结果可能超出所示范围。')}</p>
  <p>${L('Use unique equipment IDs. Enter a common coverage label for area estimates and equipment serving the same zone. Suspected duplicates are flagged for review. Sensitivity varies one input at a time. Source coverage is not measured accuracy.', '同一设备编号不得重复。将面积估算与可能已含在内的设备填写相同覆盖范围，系统会提示核对。敏感性试算每次只改变一项参数。来源记录仅供复核，精度需用实测数据验证。')}</p>
  <p>${L('Use L1–N, L2–N or L3–N for a single-phase branch. Split equipment across rows to assign different phases. Enter input-side THDi with displacement or true PF. Harmonic RMS magnitudes add within each phase. Neutral current includes the fundamental only.', '三相系统内，单相回路可指定 L1–N、L2–N、L3–N，跨相设备请拆行。填交流输入侧 THDi 时选择位移或真实 PF。相内谐波有效值按幅值相加，中性线仅计算基波。')}</p>
  <p>${L('Each motor may start at a specified offset within its step and have one or two constant-current stages. All rows in that step start after the previous step has settled.', '电机可设置步内延时、首段时长和第二段电流、功率因数、时长。按恒定有效值分段叠加，待上一步稳定后进入下一步。')}</p>
  </details><details><summary>${L('Load and motor calculations', '负载与电机工作点计算')}</summary>${basis()}
  </details><details><summary>${L('Default starting assumptions', '默认电机启动假设')}</summary>
  ${loadTable(
    [label('start'), label('startFactor'), label('startPf')],
    Object.entries(E.starts).map(([k, v]) => [L(...starts[k]), v.factor + '×', v.pf]),
  )}
  <p>${L('Use custom starting data to override these estimates with equipment data.', '选择自定义启动方式，可用设备实际参数替代经验值。')}</p>
  </details>${devices.guide()}
  </div></section>`;
  }

  return { resultsPage, reportPage, guidePage, trialSection };
};
