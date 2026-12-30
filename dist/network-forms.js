'use strict';
// Dialogs build a draft first. The project changes only after commit validates the complete network.
globalThis.LoadCalcNetworkForms = function (
  ui,
  { state, loadBasis, commit, modal, closeModal, uid },
  { getNet, kinds, modes, nodeOptions, index, action, sourceHint = () => '', readOnlyReason = () => '' },
) {
  const { E, L, esc, btn, select, textInput, input, label } = ui;
  const { distribution = true, sequencing = true } = ui.features ?? {};
  const N = E.network;
  const keys = Object.keys(E.parameterMethods);
  let dialog = null;
  const source = (value = '', required = true, forGroup = true) =>
    textInput('source', value, L('Source and revision', '依据及版本'), true, required, 140) + sourceHint(forGroup);
  const name = (value = '', max = 60) => textInput('name', value, L('Name', '名称'), true, true, max);
  function nodeForm(a, id, net) {
    const n =
      a === 'child'
        ? {
            ...N.baseNode(),
            parent: id,
            kind:
              { project: 'building', building: 'panel' }[net.nodes.find((x) => x.id === id).kind] ?? 'group',
          }
        : net.nodes.find((x) => x.id === id);
    const root = a === 'node' && id === 'root';
    const title =
      a === 'child' ? L('Add child node', '新增子节点') : L('Edit distribution node', '编辑配电节点');
    const forbidden = new Set([id]);
    if (a === 'node') for (const g of state().result.levels) if (forbidden.has(g.parent)) forbidden.add(g.id);
    const body = `${
      root
        ? ''
        : name(n.name, 80) +
          select('kind', n.kind, Object.entries(kinds()).slice(1), L('Node type', '节点类型')) +
          select(
            'parent',
            n.parent,
            nodeOptions().filter(([k]) => a === 'child' || !forbidden.has(k)),
            L('Parent', '上级节点'),
          )
    }
     ${['kp', 'kq'].map((k) => `<div class="field"><label for="net-${k}">${label(k)} (%)</label><input id="net-${k}" type="number" name="${k}" value="${n[k]}" min="0.01" max="100" step="any" required></div>`).join('')}
     ${select('mode', n.mode, Object.entries(modes()), L('Kmax policy', '最大系数 Kmax'))}${input('maxFactor', n.maxFactor ?? 1)}
     <p class="full net-note" id="group-kmax-note" hidden>${L('Group Kmax overrides only direct utilization loads.', '整组 Kmax 仅覆盖本节点直属的利用系数法负载。')}
       <span hidden>${L('Missing or out-of-range lookups use row values.', '缺表或越界时采用逐行值。')}</span></p>${source(n.source, false)}`;
    return { title, body };
  }
  function attachForm(id) {
    const { nodes } = index();
    const target = nodes.get(id);
    const title = L('Move existing loads', '移入已有负载');
    const ok = L('Move selected loads', '移入所选负载');
    const candidates = [...nodes.values()].filter((n) => n.id !== id)
      .flatMap((n) => n.items).filter(item => !readOnlyReason(item.load));
    const note = sequencing
      ? L('All modes use the new node. Start steps and active states stay unchanged. Group factors recalculate.', '所有工况按新节点重算，启动步骤和投入状态不变。')
      : L('All modes use the new node. Active states stay unchanged. Group factors recalculate.', '所有工况按新节点重算，投入状态不变。');
    const body = `<div class="full attach-list">
      <p class="net-note">${L('Destination', '目标节点')} · <strong>${esc(target.path.join(' / '))}</strong></p>
      <p class="net-note">${note}</p>
      <input type="search" id="attach-search" placeholder="${L('Search loads, IDs or nodes', '搜索负载、编号或节点')}" aria-label="${L('Search existing loads', '搜索已有负载')}">
      <div class="net-checks">${candidates.map(({ load: l, node: g }) => `<label><input type="checkbox" name="attach" value="${esc(l.id)}"><span><b>${esc(l.name)}</b> · ${l.itemCode ? esc(l.itemCode) + ' · ' : ''}${loadBasis(l)}<small>${esc(g.parent ? g.path.slice(1).join(' / ') : L('Project root', '项目直属'))}</small></span></label>`).join('')}</div>
      <p class="net-note" id="attach-count" aria-live="polite"></p></div>`;
    return { title, body, ok };
  }
  function moveForm(id, net) {
    const title = L('Move load', '移动负载');
    const body = select('nodeId', N.owner(net, id), nodeOptions(), L('Distribution node', '所属节点'));
    return { title, body };
  }
  function caseForm(a, id, net, project) {
    const c = a === 'preset' ? null : net.cases.find((x) => x.id === id);
    const title = L('Loads in operation', '工况投入清单');
    const body =
      name(a === 'preset' ? id : a === 'copy' ? c.name.slice(0, 50) + L(' copy', ' 副本') : c?.name) +
      `<div class="actions full">${action('all', '', L('All', '全选'))}${action('none', '', L('None', '全不选'))}</div><div class="net-checks full">${project.loads.map((l) => `<label><input type="checkbox" name="enabled" value="${esc(l.id)}" ${c?.off.includes(l.id) ? '' : 'checked'}>${esc(l.name)} · ${loadBasis(l)}</label>`).join('')}</div>`;
    return { title, body };
  }
  function parameterForm(id, net) {
    const e = net.parameters.entries[id];
    const title = L('Engineering parameter', '工程参数');
    const body =
      name(e?.name) +
      select(
        'key',
        e?.key ?? 'demand',
        keys.map((k) => [k, label(k) + ' (' + E.fields[k].unit + ')']),
        L('Parameter', '参数'),
      ) +
      `<div class="field"><label for="net-value">${L('Value', '数值')}</label><input id="net-value" name="value" type="number" step="any" required value="${e?.value ?? ''}"></div>` +
      source(e?.source, true, false);
    return { title, body };
  }
  function matrixForm(net) {
    const m = net.parameters.matrix;
    const title = L('Kmax matrix', '最大系数 Kmax 矩阵');
    const csv = m
      ? [['ne', ...m.ku], ...m.values.map((row, i) => [m.ne[i], ...row])].map((r) => r.join(',')).join('\n')
      : '';
    const body =
      `<div class="field full"><label for="net-csv">${L('CSV or spreadsheet · ne at top left, Ku (%) across, ne down. At least two increasing values per axis.', 'CSV 或表格 · 左上角填 ne，首行 Ku (%)，首列有效台数。两轴各至少 2 个递增值。')}</label><textarea id="net-csv" name="csv" rows="8" required placeholder="ne,20,60&#10;1,…,…&#10;10,…,…">${csv}</textarea></div>` +
      source(m?.source);
    return { title, body };
  }
  function confirmation(a) {
    const title =
      a === 'replace'
        ? L('Replace project references?', '替换本项目参数库？')
        : L('Confirm deletion', '确认删除');
    const ok = L('Confirm', '确认');
    const body = `<p class="full">${a === 'remove-node' ? L('Children and loads move up to the parent.', '子节点和负载将移至上级节点。') : a === 'remove-case' ? L('Removing the last mode restores all loads.', '删除最后一个工况将恢复全部投入。') : L('Existing row inputs stay unchanged. Matrix lookups will recalculate.', '既有逐行输入保持不变，查表组将重新计算。')}</p>`;
    return { title, body, ok };
  }
  function describe(a, id) {
    const net = getNet();
    switch (a) {
      case 'node':
      case 'child':
        return nodeForm(a, id, net);
      case 'attach':
        return attachForm(id);
      case 'move':
        return moveForm(id, net);
      case 'case':
      case 'preset':
      case 'copy':
        return caseForm(a, id, net, state().project);
      case 'entry':
        return parameterForm(id, net);
      case 'matrix':
        return matrixForm(net);
      default:
        return confirmation(a);
    }
  }
  function open(a, id, data) {
    if (!distribution) return;
    dialog = { a, id, data };
    const { title, body, ok = L('Save', '保存') } = describe(a, id);
    modal(
      title,
      `<form id="net-form"><div class="modal-body"><div class="form-grid">${body}</div><div id="modal-error" role="alert" class="modal-error"></div></div><div class="modal-footer">${btn(L('Cancel', '取消'), 'close-modal')}<button class="btn primary" type="submit">${ok}</button></div></form>`,
    );
    syncMode();
  }
  // A language switch rebuilds the labels, including the labels inside the open dialog.
  // Read controls directly so disabled Kmax and unchecked loads also survive the switch.
  function translateDialog() {
    const form = document.querySelector('#net-form');
    if (!dialog || !form) return;
    const values = new Map();
    const checked = new Set();
    for (const field of form.elements) {
      if (field.type === 'checkbox') {
        if (field.checked) checked.add(field.value);
      } else if (field.name || field.id) values.set(field.name || field.id, field.value);
    }
    open(dialog.a, dialog.id, dialog.data);
    for (const field of document.querySelector('#net-form').elements) {
      const key = field.name || field.id;
      if (field.type === 'checkbox') field.checked = checked.has(field.value);
      else if (values.has(key)) field.value = values.get(key);
    }
    syncMode();
  }
  function syncMode() {
    const f = document.querySelector('#net-form');
    if (!f) return;
    if (dialog?.a === 'attach') {
      const term = f.querySelector('#attach-search').value.trim().toLowerCase();
      const checks = Array.from(f.querySelectorAll('[name=attach]'));
      let shown = 0,
        count = 0;
      for (const x of checks) {
        const row = x.closest('label');
        row.hidden = !row.textContent.toLowerCase().includes(term);
        if (!row.hidden) shown++;
        if (x.checked) count++;
      }
      f.querySelector('#attach-count').textContent = L(
        `${shown} matches · ${count} selected`,
        `匹配 ${shown} 项 · 已选 ${count} 项`,
      );
      f.querySelector('[type=submit]').disabled = !count;
      return;
    }
    if (!f.elements.mode) return;
    const note = f.querySelector('#group-kmax-note');
    note.hidden = f.elements.mode.value === 'row';
    note.querySelector('span').hidden = f.elements.mode.value !== 'table';
    const max = f.elements.maxFactor;
    max.disabled = f.elements.mode.value !== 'manual';
    max.closest('.field').hidden = max.disabled;
  }
  function editNode({ a, net, node, d }) {
    const n = a === 'node' ? node : { ...N.baseNode(), id: uid() };
    if (a === 'child') net.nodes.push(n);
    if (n.id !== 'root') Object.assign(n, { parent: d.parent, kind: d.kind, name: d.name.trim() });
    Object.assign(n, {
      kp: +d.kp,
      kq: +d.kq,
      mode: d.mode,
      maxFactor: +d.maxFactor,
      source: d.source.trim(),
    });
  }
  function removeNode({ net, node, id }) {
    net.nodes = net.nodes.filter((n) => n.id !== id);
    for (const n of net.nodes) if (n.parent === id) n.parent = node.parent;
    if (node.parent !== 'root') net.nodes.find((n) => n.id === node.parent).members.push(...node.members);
  }
  function editCase({ net, fd, a, id, d }) {
    const enabled = new Set(fd.getAll('enabled'));
    const current = a === 'case' && id ? net.cases.find((x) => x.id === id) : null;
    const next = {
      id: current?.id ?? uid(),
      name: d.name.trim(),
      off: state()
        .project.loads.map((l) => l.id)
        .filter((k) => !enabled.has(k)),
    };
    const source = a === 'copy' ? net.cases.find((c) => c.id === id) : current;
    next.steps = N.syncSteps(state().project.loads, { ...next, steps: source?.steps });
    if (current) Object.assign(current, next);
    else net.cases.push(next);
    net.active = next.id;
  }
  const actions = {
    node: editNode,
    child: editNode,
    'remove-node': removeNode,
    case: editCase,
    preset: editCase,
    copy: editCase,
    attach({ net, id, moved }) {
      for (const key of moved) N.assign(net, key, id);
    },
    move({ net, id, d }) {
      N.assign(net, id, d.nodeId);
    },
    'remove-case'({ net, id }) {
      net.cases = net.cases.filter((c) => c.id !== id);
      if (net.active === id) net.active = net.cases[0]?.id ?? null;
    },
    entry({ net, id, d }) {
      const entries = net.parameters.entries;
      entries[id === '' ? entries.length : +id] = { ...d, value: +d.value };
    },
    'remove-entry'({ net, id }) {
      net.parameters.entries.splice(+id, 1);
    },
    'remove-matrix'({ net }) {
      net.parameters.matrix = null;
    },
    matrix({ net, d }) {
      net.parameters.matrix = N.parseMatrix(d.csv, d.source);
    },
    replace({ net, data }) {
      net.parameters = data;
    },
  };
  function submit(form) {
    if (!distribution) return;
    const { a, id } = dialog;
    if (!Object.hasOwn(actions, a)) throw new E.ValidationError('format', 'network');
    const net = structuredClone(getNet());
    const fd = new FormData(form);
    const d = Object.fromEntries(fd);
    const moved = fd.getAll('attach');
    if (a === 'attach' && !moved.length) return;
    if (a === 'attach' || a === 'move') {
      const ids = new Set(a === 'attach' ? moved : [id]);
      for (const load of state().project.loads) {
        if (!ids.has(load.id)) continue;
        const reason = readOnlyReason(load);
        if (reason) throw new Error(reason);
      }
    }
    const node = net.nodes.find((n) => n.id === id);
    actions[a]({ ...dialog, net, node, d, fd, moved });
    commit(net, {
      action: a,
      id,
      moved,
      target: d.nodeId ?? (a === 'child' ? net.nodes.at(-1).id : node?.parent),
    });
    closeModal();
  }
  return { open, syncMode, submit, translateDialog };
};
