'use strict';
// Analysis and print layouts share the same metrics and numerical results.
globalThis.LoadCalcReport = function (
  { project, result, view, lang, fullReport, trials, data },
  ui,
  parts,
) {
  const { L, esc, fmt, features = {} } = ui;
  const { chart, countSummary, inputSummary } = parts;
  const print = view === 'report';
  const settings = ui.config?.report ?? {};
  const analysis = features.analysis !== false;
  const full = print ? (fullReport ?? settings.defaultFormat === 'full') : analysis;
  // Report settings affect print only. Feature switches also apply to results and help.
  const include = (key) => !print || settings.sections?.[key] !== false;
  const show = {
    distribution: features.distribution !== false && include('distribution'),
    starting: features.sequencing !== false && include('starting'),
    motor: features.motorCalculation !== false,
    composition: include('composition'),
    phases: analysis && include('phases'),
    ranges: analysis && include('ranges'),
    sensitivity: analysis && include('sensitivity'),
    schedule: include('schedule'),
    review: analysis && include('review'),
    basis: full && include('basis'),
    signOff: print && include('signOff'),
  };
  const { loadTable, networkDetails, stepTable, detailTable, composition } = LoadCalcReportTables(
    { project, result, view, lang, data, show },
    ui,
    parts,
  );
  function modeLabel() {
    if (!show.distribution && !project.network) return '';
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
    const multiple = show.distribution && r.comparison.length > 1;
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
      show.starting && row(
        L('Peak interval', '启动峰值时段'),
        `<strong>${L('Step', '步骤')} ${s.step}${time}</strong> · ${items}${overlap}`,
      ),
      show.phases && e.imbalance ? row(L('Phase allocation', '分相负载'), e.imbalance) : '',
      show.starting && startingComparison(),
      row(
        L('Starting power', '启动有功需求'),
        (show.starting ? `${L('Max step increase', '最大单步增量')} <strong>${fmt(r.maxStepP, 2)} kW</strong> · ` : '') +
        `${L('System peak', '系统峰值')} <strong>${fmt(r.peakP, 2)} kW</strong> · ${L('Max current', '最大电流')} ${fmt(r.peakA, 2)} A`,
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
    return `<div class="findings">${notes.filter(Boolean).join('')}</div><p class="scope-note">${scope}${limit}${L('Voltage and frequency transients not assessed.', '未校核电压骤降及频率响应。')}</p>`;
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
    if (!show.sensitivity || (print && features.reporting === false)) return '';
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
  function scopeNotes() {
    const notes = [];
    if (project.timeSeries) {
      if (features.simulation === false)
        notes.push(L('Steady and starting loads only. Operating cycles are excluded.', '仅含稳态与启动计算，未计运行周期。'));
      else if (print && features.measurements !== false)
        notes.push(L(
          'These results cover steady demand and starting steps. Operating cycles and meter comparisons are available separately under Load profiles.',
          '以下为稳态需求和分步启动计算。运行周期及实测对比请另见「时序仿真」。',
        ));
      else notes.push(L('Steady and starting loads only. See Load profiles for cycles.', '仅含稳态与启动。周期负载见「时序仿真」。'));
    }
    if (!show.distribution && project.network)
      notes.push(L('Totals include the active mode and distribution factors.', '合计值已计入当前工况及各层配电系数。'));
    if (!show.starting && result.steps.length)
      notes.push(L('Starting peaks use the stored sequence and delays.', '启动峰值已按项目保存的顺序和延时计算。'));
    if (!show.motor && data.rows.some(({ load }) => load.motorPoint))
      notes.push(L('Running demand includes the stored motor operating points.', '运行负荷已计入项目保存的电机工作点。'));
    if (!show.review && data.review.example)
      notes.push(L('Illustrative data. Verify before use.', '含示例参数，使用前须核实。'));
    return notes.length ? `<p class="net-note">${notes.join(' ')}</p>` : '';
  }
  function content() {
    const r = result;
    const net = show.distribution ? networkDetails(full) : {};
    const { rows } = data;
    const e = r.peak ? ui.engineering.analysis(project, data, loadTable, show) : {};
    const review = r.peak && show.review ? ui.engineering.reviewBlock(project, r, loadTable, false, data.review) : {};
    const highlights = `${print || !show.distribution ? modeLabel() : ''}${metrics()}${r.peak ? `<h3>${L('Load highlights', '负载特征')}</h3>` : ''}${findings(e)}${review.summary || ''}`;
    const parts = [scopeNotes(), block('', highlights, 'overview'), block('', net.modes, 'keep')];
    if (r.peak) {
      if (show.starting)
        parts.push(block(
          L('Starting demand by step', '分步启动分析'),
          `<div class="keep">${profile()}</div>${stepTable()}`,
        ));
      if (show.composition) parts.push(block(L('Load composition', '负载构成'), composition(), 'keep'));
      if (show.phases)
        parts.push(block(
          e.harmonics ? L('Phase currents and harmonics', '分相电流与谐波') : L('Phase currents', '分相电流'),
          e.phase,
          'keep',
        ));
      if (net.nodes) parts.push(block('', net.nodes));
      if (show.ranges && data.inputRanges) {
        // Keep the complete range and its caveats. Do not recompute a narrower
        // range by dropping inputs whose editors are disabled.
        const rows = data.inputRanges.rows;
        const hiddenInputs = rows.some(row =>
          (!show.motor && row.shaftSource) || (!show.distribution && row.subjectType === 'node'));
        const output = ui.engineering.inputRanges(data.inputRanges, loadTable, full && !hiddenInputs);
        const motorsOnly = show.motor && rows.every(row => row.shaftSource);
        parts.push(
          block(motorsOnly ? L('Motor operating points · theoretical power range', '电机工作点 · 理论有功范围')
            : L('Active mode · theoretical power range', '当前工况 · 理论有功范围'),
            output.summary, 'motor-ranges keep'),
          detail(motorsOnly ? L('Motor input ranges and review priorities', '电机电输入范围与复核优先级')
            : L('Load ranges and review priorities', '负载范围与复核优先级'), output.details),
        );
      }
      if (full && show.sensitivity) parts.push(trialSection());
      const schedule = L('Load schedule and calculations', '负载清单与逐项计算');
      if (show.schedule) parts.push(detail(schedule, detailTable(rows)));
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
      if (show.basis && r.peak) {
        const basis = LoadCalcReportBasis({ result, rows, show }, ui);
        parts.push(detail(L('Calculation basis and scope', '计算依据与适用范围'), basis));
      }
    }
    return parts.join('');
  }
  function resultsPage() {
    return `<div class="stack analysis">${content()}</div>`;
  }
  // Reduced builds omit the disabled view scripts entirely.
  function reportPage() {
    if (!print || features.reporting === false) return '';
    return LoadCalcReportPrint({ project, result, lang, full, show }, ui, { content, block, loadTable });
  }
  function guidePage() {
    if (features.guide === false) return '';
    return LoadCalcReportGuide(show, ui, loadTable);
  }

  return { resultsPage, reportPage, guidePage, trialSection };
};
