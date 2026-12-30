'use strict';
// Both report formats and the interactive analysis render the same ordered data.
globalThis.LoadCalcReportTables = function (
  { project, result, view, lang, data, show },
  ui,
  { loadBasis, coefficients },
) {
  const { E, L, esc, fmt, types, methodName, typeName, startName, factorWarning } = ui;
  function loadTable(head, rows, cls = '') {
    return `<div class="table-wrap">
        <table class="analysis-table ${cls}"><thead>
        <tr>${head.map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead>
        <tbody>${rows.map((row) => `<tr>${row.map((cell, i) => `<td data-label="${esc(head[i])}">${cell}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  }
  const { comparison, levels } = result;
  const net = project.network;
  const { factor, ref } = ui.distribution;
  const describeLoad = (load) => !show.motor && load.motorPoint
    ? `${load.kw} kW × ${load.qty}`
    : loadBasis(load);
  const describeInputs = (load, point) => !show.motor && load.motorPoint
    ? `PF ${load.pf}`
    : coefficients(load, point);
  const note = (t) => `<p class="net-note">${t}</p>`;
  const heading = (t) => `<h3>${t}</h3>`;
  const num = (x) => fmt(x, 2);
  const best = (r, key) =>
    r[key] > 0 && data.maxima[key].modes.some((mode) => mode.id === r.id)
      ? `<b class="net-best">${num(r[key])} *</b>`
      : num(r[key]);
  const name = (g) => esc(g.path.length > 1 ? g.path.slice(1).join(' / ') : g.name);
  function modeComparison() {
    if (comparison.length < 2) return '';
    return (
      heading(L('Operating modes', '多工况对比')) +
      loadTable(
        [
          L('Mode', '工况'),
          L('Active', '投入项'),
          'kW',
          'kvar',
          'kVA',
          L('Max A', '最大相 A'),
          L('Start kW', '启动 kW'),
          L('Start kVA', '启动 kVA'),
          ...(show.starting ? [L('Peak kVA step', '峰值步骤')] : []),
        ],
        comparison.map((c) => [
          `${esc(c.scenario)}${c.id === net.active ? ' · ' + L('Current', '当前') : ''}${c.fallback ? `<small class="net-alert">${L('Kmax fallback', 'Kmax 回退')}</small>` : ''}${c.over ? `<small>${factorWarning()}</small>` : ''}`,
          c.count,
          best(c, 'runP'),
          num(c.runQ),
          best(c, 'runS'),
          best(c, 'runA'),
          best(c, 'peakP'),
          best(c, 'peakS'),
          ...(show.starting ? [c.step ?? '—'] : []),
        ]),
      ) +
      note(
        show.starting ? L(
          '* Each marked maximum is independent. Startup kW and kVA may peak at different steps. The following details are for the current mode.',
          '* 表示各列独立最大值。启动有功与视在峰值可能出现在不同步骤。以下计算明细对应当前工况。',
        ) : L('* Each marked maximum is independent.', '* 表示各列独立最大值。'),
      )
    );
  }
  function primaryNodes(full) {
    const primary = levels.filter((g) => g.path.length <= 2);
    const nodesTable = (list) =>
      loadTable(
        [L('Node', '节点'), 'Kp / Kq', 'kW', 'kvar', 'kVA', L('Max A', '最大相 A')],
        list.map((g) => [name(g), `${g.kp}% / ${g.kq}%`, num(g.p), num(g.q), num(g.s), num(g.amps)]),
      );
    return levels.length > 1 && !(view === 'report' && full)
      ? heading(L('Main distribution nodes', '主要配电节点')) + nodesTable(primary)
      : '';
  }
  function distributionTotals() {
    return (
      heading(L('Distribution totals', '分层负载计算')) +
      loadTable(
        [
          L('Node / source', '节点 / 依据'),
          L('Input kW', '折算前 kW'),
          L('Input kvar', '折算前 kvar'),
          'Kp / Kq',
          'kW',
          'kvar',
          'kVA',
          'A',
        ],
        levels.map((g) => [
          `<b>${name(g)}</b><small>${ref(g.source)}</small>`,
          num(g.beforeP),
          num(g.beforeQ),
          `${g.kp}% / ${g.kq}%`,
          num(g.p),
          num(g.q),
          num(g.s),
          num(g.amps),
        ]),
      ) +
      note(
        L(
          'At each node sum direct loads and child outputs. P = Kp × ΣP, Q = Kq × ΣQ. Steady contributions include every factor up to the project. Explicit starting demand is kept in full.',
          '每层合计直属负载与下级输出，P = Kp × ΣP，Q = Kq × ΣQ。稳态贡献沿路径逐层折算至项目，明确指定的启动冲击不折减。',
        ),
      )
    );
  }
  function utilizationGroups(groups, matrix) {
    if (!groups.length) return '';
    let out =
      heading(L('Utilization groups', '利用系数法分组')) +
      loadTable(
        [
          L('Direct group', '直属组'),
          L('Units', '台数'),
          'Pe kW',
          L('Mean kW', '平均 kW'),
          'ne',
          'KuΣ',
          'Kmax',
        ],
        groups.map((g) => [
          name(g),
          g.util.units,
          num(g.util.pe),
          num(g.util.mean),
          fmt(g.util.ne, 4),
          fmt(g.util.ku, 4) + '%',
          factor(g),
        ]),
      ) +
      note(
        L(
          'For directly assigned utilization loads only, pi = full electrical kW per unit, n = quantity. Exclude recharge. Group Kmax replaces individual inputs.',
          '仅统计直属利用系数法设备。pi 为单台满载电输入，n 为台数，不含回充。整组 Kmax 替代逐行值。',
        ) + ' ne = (Σn·pi)² / Σ(n·pi²)　KuΣ = Σ(n·pi·Ku) / Σ(n·pi)',
      );
    if (groups.some((g) => g.mode === 'table') && matrix) {
      out += note(
        L(
          'Kmax from bilinear interpolation within the matrix only. Source',
          'Kmax 在矩阵范围内双线性插值，依据',
        ) +
          ' · ' +
          esc(matrix.source),
      );
    }

    return out;
  }
  function loadTrace() {
    const byNode = new Map(levels.map((g) => [g.id, g]));
    return (
      heading(L('Load paths and inputs', '负载归属与参数追溯')) +
      loadTable(
        [
          L('Entry / path', '条目 / 路径'),
          L('Local kW / kvar', '本地 kW / kvar'),
          L('Path Kp / Kq', '累计 Kp / Kq'),
          L('Project kW / kvar', '项目 kW / kvar'),
          L('Input / source', '原始参数 / 依据'),
        ],
        data.schedule.map(({ load: l, row: r, nodeId }) => {
          const g = byNode.get(nodeId);
          return [
            `<b>${esc(l.name)}</b><small>${name(g)}</small>`,
            r ? num(r.localP) + ' / ' + num(r.localQ) : L('Off', '未投入'),
            fmt(g.pathP, 5) + ' / ' + fmt(g.pathQ, 5),
            r ? num(r.p) + ' / ' + num(r.q) : '—',
            `${!r ? describeLoad(l) + ' · ' : ''}${describeInputs(l, r?.operatingPoint)}<small>${ui.distribution.sources(l)}</small>`,
          ];
        }),
      )
    );
  }
  function modeSchedule() {
    if (!net.cases.length) return '';
    let out = heading(L('Active load schedule by mode', '工况投入清单'));
    for (let i = 0; i < net.cases.length; i += 6) {
      const subset = net.cases.slice(i, i + 6);
      const plans = subset.map((c) => E.network.stepNumbers(E.network.modeSteps(project.loads, c)));
      out += loadTable(
        [L('Load / starting step', '负载 / 启动步骤'), ...subset.map((c) => esc(c.name))],
        data.loads.map((l) => [esc(l.name), ...plans.map((plan) => plan.get(l.id) ?? '—')]),
      );
    }

    return out;
  }
  function lookupDetails(groups, matrix) {
    if (!matrix) return '';
    const matched = groups.filter((g) => g.mode === 'table' && !g.util.fallback);
    if (!matched.length) return '';
    return (
      heading(L('Kmax lookup detail', 'Kmax 查表明细')) +
      loadTable(
        [
          L('Group', '设备组'),
          'ne',
          'KuΣ (%)',
          L('Grid points (ne, Ku%, Kmax)', '插值点 (ne, Ku%, Kmax)'),
          'Kmax',
        ],
        matched.map((g) => [
          name(g),
          fmt(g.util.ne, 5),
          fmt(g.util.ku, 5),
          E.network
            .points(matrix, g.util.ne, g.util.ku)
            .map((p) => '(' + p.join(', ') + ')')
            .join(' · '),
          fmt(g.util.factor, 6),
        ]),
      )
    );
  }
  function networkDetails(full) {
    const groups = levels.filter((g) => g.util);
    if (!net && !groups.length) return {};
    const modes = modeComparison();
    const nodes = primaryNodes(full);
    if (!full) return { modes, nodes };
    const matrix = net?.parameters.matrix;
    const trace = [
      net ? distributionTotals() : '',
      utilizationGroups(groups, matrix),
      net && show.schedule && data.loads.length ? loadTrace() + (show.starting ? modeSchedule() : '') : '',
      lookupDetails(groups, matrix),
    ].join('');
    return { modes, nodes, trace };
  }

  function stepTable() {
    const r = result;
    const names = (step) => {
      if (step.names.join(', ').length <= 82) return step.names.map(esc).join(lang === 'zh' ? '、' : ', ');
      const count = step.names.length;
      return show.schedule
        ? L(`${count} items • see schedule`, `${count} 项，详见清单`)
        : L(`${count} items`, `${count} 项`);
    };
    return loadTable(
      [
        L('Step / newly connected loads', '步骤 / 本步投入设备'),
        L('Before', '投入前') + ' kVA',
        L('Max added', '最大新增') + ' kW',
        L('At peak kVA', '峰值时合计') + ' kW',
        L('Step peak', '步内峰值') + ' kVA',
        L('At peak kVA', '峰值时最大相') + ' A',
        L('Running', '稳态合计') + ' kW',
        L('Running', '稳态合计') + ' kVA',
      ],
      r.steps.map((s) => [
        `<b>${s.step}</b> · ${names(s)}`,
        fmt(s.beforeS, 2),
        fmt(s.startP, 2),
        fmt(s.transientP, 2),
        s === r.peak ? `<strong class="peak-value">${fmt(s.transientS, 2)}</strong>` : fmt(s.transientS, 2),
        fmt(s.transientA, 2),
        fmt(s.runP, 2),
        fmt(s.runS, 2),
      ]),
    );
  }
  function motorInputs(x, point) {
    if (!point) return '';
    return (
      `<small>${L('Rated input', '额定电输入')} ${num(x.inputKw)} kW</small>` +
      `<small>${L('Running shaft', '运行轴功率')} ${num(point.shaftKw)} kW</small>` +
      `<small>${net ? L('Local running input', '本地运行电输入') : L('Running input', '运行电输入')} ${num(point.p)} kW</small>` +
      `<small>${L('Motor losses', '电机损耗')} ${num(point.lossKw)} kW</small>`
    );
  }
  function harmonics(l) {
    if (l.thdi === undefined) return '';
    if (l.motorPoint) return `<small>${L('Running THDi', '运行 THDi')} ${l.thdi}%</small>`;
    return `<small>${l.pfBasis === 'true' ? L('True PF', '真实 PF') : L('Displacement PF', '位移 PF')} · THDi ${l.thdi}%</small>`;
  }
  function detailTable(rows) {
    const motorLabels = show.motor ? LoadCalcMotorLabels(ui) : null;
    // Keep shaft inputs, curve selections and scope warnings outside the narrow print columns.
    const motorNotes = new Map();
    const table = loadTable(
      [
        L('Load / method', '负载 / 算法'),
        L('Input data', '输入数据'),
        L('PF / parameters', 'PF / 计算系数'),
        (project.network ? L('Contribution', '项目贡献') : L('Running', '运行')) + ' kW',
        (project.network ? L('Contribution', '项目贡献') : L('Running', '运行')) + ' kvar',
        (project.network ? L('Contribution', '项目贡献') : L('Running', '运行')) + ' kVA',
        ...(show.starting ? [L('Starting method', '启动方式'), L('Initial', '首段') + ' kVA', L('Step', '步骤')] : []),
      ],
      rows.map((x) => {
        const l = x.load;
        const point = show.motor && l.motorPoint ? x.operatingPoint ?? E.motorOperatingPoint(l) : undefined;
        if (point) {
          const detail = motorLabels.details(point);
          if (!motorNotes.has(detail)) motorNotes.set(detail, []);
          motorNotes.get(detail).push(esc(l.itemCode || l.name));
        }
        return [
          `<b>${esc(l.name)}</b><small>${[l.itemCode, l.zone, l.phase].filter(Boolean).map(esc).join(' · ')}</small><small>${methodName(l)}</small>${!E.methods[x.method].equipment ? '' : `<small>${esc(typeName(l))}</small>`}${x.rechargeKw ? `<small>${L('Recharge per unit', '单台回充')} +${l.rechargeKw} kW</small>` : ''}`,
          describeLoad(l) +
            motorInputs(x, point) +
            (!project.network && (l.source || l.references)
              ? `<small>${ui.distribution.sources(l)}</small>`
              : ''),
          describeInputs(x.method === 'utilization' ? { ...l, maxFactor: fmt(l.maxFactor, 5) } : l, point) +
            harmonics(l) +
            (x.averageKw === null ? '' : `<small>${L('Mean', '平均')} ${fmt(x.averageKw, 2)} kW</small>`) +
            (x.checkFactors ? `<small><b>${factorWarning()}</b></small>` : ''),
          fmt(x.p, 2),
          fmt(x.q, 2),
          fmt(x.s, 2),
          ...(show.starting ? [
            esc(startName(l)) +
              (x.start
                ? `<small>${x.start.amps !== undefined ? x.start.amps + L(' A/unit', ' A/台') : x.start.factor + '×'} · PF ${x.start.pf}</small>`
                : ''),
            fmt(x.startS, 2),
            l.step,
          ] : []),
        ];
      }),
      'equipment-table',
    );
    return table + [...motorNotes].map(([detail, names]) =>
      note(`<b>${names.join(lang === 'zh' ? '、' : ', ')}</b> · ${esc(detail)}`),
    ).join('');
  }
  function composition() {
    return loadTable(
      [L('Type', '负载类型'), L('Count', '数量'), 'kW', 'kvar', 'kVA', L('Running kW share', '运行有功占比')],
      data.statistics.groups.map((g) => {
        const rule = E.methods[g.type];
        let key, unit;
        if (rule?.areaEstimate) {
          key = L('Area estimate', '区域估算');
          unit = L(g.units === 1 ? 'zone' : 'zones', '个区域');
        } else if (rule && !rule.equipment) {
          key = methodName({ method: g.type });
          unit = L(g.units === 1 ? 'entry' : 'entries', '项');
        } else {
          key = g.type === 'custom' ? L('Custom · ', '自定义 · ') + g.customType : L(...types[g.type]);
          unit = L(g.units === 1 ? 'unit' : 'units', '台');
        }
        const share = g.share;
        return [
          esc(key),
          `${g.units} ${unit}`,
          fmt(g.p, 2),
          fmt(g.q, 2),
          fmt(g.s, 2),
          `<span class="share-bar"><i style="width:${share}%"></i></span> ${fmt(share)}%`,
        ];
      }),
      'composition',
    );
  }

  return { loadTable, networkDetails, stepTable, detailTable, composition };
};
