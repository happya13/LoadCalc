'use strict';
// Pure distribution and operating-mode calculations. Percentages are on a 0–100 scale.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.LoadCalcNetwork = factory;
})(globalThis, function ({ fail, number, text, validateField, parameterMethods, loadIds, limits }) {
  const baseNode = () => ({
    id: 'root',
    parent: null,
    kind: 'project',
    name: '',
    kp: 100,
    kq: 100,
    mode: 'row',
    source: '',
    members: [],
  });
  const empty = () => ({
    nodes: [baseNode()],
    cases: [],
    active: null,
    parameters: { entries: [], matrix: null },
  });
  const check = (ok, field = 'network') => {
    if (!ok) fail('format', field);
  };
  function list(items, max, field = 'network') {
    check(Array.isArray(items) && items.length <= max, field);
    // map/every skip holes, but JSON writes them as null and breaks the next import.
    check(!items.includes(undefined), field);
    return items;
  }
  function parameters(data) {
    check(data, 'parameters');
    const entries = list(data.entries, 500, 'parameters').map((e) => {
      check(e && typeof e.key === 'string' && Object.hasOwn(parameterMethods, e.key), 'parameters');
      return {
        key: e.key,
        value: validateField({ [e.key]: e.value }, e.key),
        name: text(e.name, 'name', 60),
        source: text(e.source, 'source', 140),
      };
    });
    const m = data.matrix;
    if (m === null) return { entries, matrix: null };
    check(m, 'matrix');
    function axis(a, min, max) {
      check(list(a, 100, 'matrix').length >= 2, 'matrix');
      return a.map((x, i) => {
        check(!i || x > a[i - 1], 'matrix');
        return number(x, min, max, 'matrix');
      });
    }
    const ne = axis(m.ne, 1, 200000),
      ku = axis(m.ku, 0, 100);
    check(list(m.values, 100, 'matrix').length === ne.length, 'matrix');
    const values = m.values.map((row) => {
      check(list(row, 100, 'matrix').length === ku.length, 'matrix');
      return row.map((v) => number(v, 1, 10000, 'matrix'));
    });
    return { entries, matrix: { ne, ku, values, source: text(m.source, 'source', 140) } };
  }
  function parseMatrix(csv, source) {
    check(typeof csv === 'string', 'matrix');
    const [head, ...rows] = csv
      .trim()
      .split(/\r?\n/)
      .map((s) => s.split(/[,，\t]/).map((t) => t.trim()));
    check(head[0].toLowerCase() === 'ne' && rows.every((row) => row.length === head.length), 'matrix');
    const value = (v) => (v === '' ? NaN : Number(v));
    const matrix = {
      source,
      ku: head.slice(1).map(value),
      ne: rows.map((row) => value(row[0])),
      values: rows.map((row) => row.slice(1).map(value)),
    };
    return parameters({ entries: [], matrix }).matrix;
  }
  function stepNumbers(steps) {
    const numbers = new Map();
    steps.forEach((group, i) => {
      for (const id of group) numbers.set(id, i + 1);
    });
    return numbers;
  }
  // Only explicit edits and legacy migration may add or remove plan members.
  function syncSteps(loads, mode) {
    const base = new Map(loads.map((l) => [l.id, l.step]));
    const off = new Set(mode.off);
    const steps = (mode.steps ?? [])
      .map((group) => group.filter((id) => base.has(id) && !off.has(id)))
      .filter((group) => group.length);
    const seen = new Set(steps.flat());
    const added = loads.filter((l) => !off.has(l.id) && !seen.has(l.id));
    for (const { id, step } of added.sort((a, b) => a.step - b.step)) {
      const peers = steps.find((group) => group.some((key) => base.get(key) === step));
      if (peers) peers.push(id);
      else {
        const next = steps.findIndex((group) => base.get(group[0]) > step);
        steps.splice(next < 0 ? steps.length : next, 0, [id]);
      }
    }
    if (steps.length > limits.steps) fail('count', 'stepCount', 0, limits.steps);
    return steps;
  }
  function modeSteps(loads, mode, required = false) {
    if (mode.steps === undefined && !required) return syncSteps(loads, mode);
    if (!Array.isArray(mode.steps)) fail('missingPlan', 'step');
    const ids = new Set(loads.map((l) => l.id));
    const off = new Set(mode.off);
    const seen = new Set();
    const steps = list(mode.steps, limits.steps, 'step').map((group) => {
      if (!list(group, limits.loads, 'step').length) fail('emptyStep', 'step');
      for (const id of group) {
        if (!ids.has(id)) fail('unknownStepLoad', 'step');
        if (off.has(id)) fail('inactiveStepLoad', 'step');
        if (seen.has(id)) fail('duplicateStepLoad', 'step');
        seen.add(id);
      }
      return [...group];
    });
    if (seen.size + off.size !== ids.size) fail('missingStepLoad', 'step');
    return steps;
  }
  function clean(net, loads, requireSteps = false) {
    check(net);
    const ids = loadIds(loads);
    const assigned = new Set(),
      names = new Set(),
      nodesById = new Map();
    const nodes = list(net.nodes, 201).map((n) => {
      check(n && ['project', 'building', 'panel', 'group'].includes(n.kind));
      const id = text(n.id, 'id');
      check(!nodesById.has(id) && (id === 'root') === (n.kind === 'project'));
      check(['row', 'manual', 'table'].includes(n.mode));
      const node = {
        id,
        kind: n.kind,
        name: id === 'root' ? '' : text(n.name, 'name', 80),
        parent: id === 'root' ? null : text(n.parent, 'parent'),
        kp: number(n.kp, 0.01, 100, 'kp'),
        kq: number(n.kq, 0.01, 100, 'kq'),
        mode: n.mode,
        source: n.source ? text(n.source, 'source', 140) : '',
        members: list(n.members, 200).map((key) => {
          check(id !== 'root' && ids.has(key) && !assigned.has(key));
          assigned.add(key);
          return key;
        }),
      };
      if (n.mode === 'manual') node.maxFactor = validateField(n, 'maxFactor');
      nodesById.set(id, node);
      return node;
    });
    check(nodesById.has('root') && net.nodes.find((n) => n.id === 'root').parent === null);
    for (const node of nodes) {
      const seen = new Set();
      let n = node;
      while (n.parent !== null) {
        check(!seen.has(n.id) && nodesById.has(n.parent), 'parent');
        seen.add(n.id);
        n = nodesById.get(n.parent);
      }
    }
    const caseIds = new Set();
    const cases = list(net.cases, 30, 'cases').map((c) => {
      check(c, 'cases');
      const id = text(c.id, 'id'),
        name = text(c.name, 'name', 60).trim();
      if (caseIds.has(id) || names.has(name)) fail('duplicate', 'cases');
      names.add(name);
      caseIds.add(id);
      const off = list(c.off, 200, 'cases');
      check(off.every((k) => ids.has(k)) && new Set(off).size === off.length, 'cases');
      return { id, name, off: [...off], steps: modeSteps(loads, c, requireSteps) };
    });
    check(cases.length ? caseIds.has(net.active) : net.active === null, 'cases');
    return { nodes, cases, active: net.active, parameters: parameters(net.parameters) };
  }
  function assign(net, id, target) {
    const nodes = new Map(net.nodes.map((node) => [node.id, node]));
    check(nodes.size === net.nodes.length && nodes.get('root')?.parent === null);
    const seen = new Set();
    for (let key = target; key !== 'root'; key = nodes.get(key).parent) {
      check(nodes.has(key) && !seen.has(key), 'parent');
      seen.add(key);
    }
    for (const node of net.nodes) {
      node.members = node.members.filter((x) => x !== id);
      if (node.id === target && target !== 'root') node.members.push(id);
    }
  }
  function owner(net, id) {
    return net.nodes.find((n) => n.members.includes(id))?.id ?? 'root';
  }
  // Interpolate only within the table, accepting rounding noise at a grid boundary.
  function bracket(axis, x) {
    const i = axis.findIndex((v) => v >= x - 1e-9);
    if (i < 0 || x < axis[0] - 1e-9) return null;
    if (Math.abs(x - axis[i]) <= 1e-9) return [i, i, 0];
    return [i - 1, i, (x - axis[i - 1]) / (axis[i] - axis[i - 1])];
  }
  function points(matrix, ne, ku) {
    if (!matrix) return [];
    const a = bracket(matrix.ne, ne),
      b = bracket(matrix.ku, ku);
    if (!a || !b) return [];
    const indices = (v) => [...new Set(v.slice(0, 2))];
    return indices(a).flatMap((i) =>
      indices(b).map((j) => [matrix.ne[i], matrix.ku[j], matrix.values[i][j]]),
    );
  }
  function lookup(matrix, ne, ku) {
    if (!matrix) return null;
    const a = bracket(matrix.ne, ne),
      b = bracket(matrix.ku, ku);
    if (!a || !b) return null;
    const mix = (v, w, r) => v + (w - v) * r;
    const row = (i) => mix(matrix.values[i][b[0]], matrix.values[i][b[1]], b[2]);
    return mix(row(a[0]), row(a[1]), a[2]);
  }
  // Used by the nominal calculation and Ku trials. Only direct, active
  // utilization loads participate in a node's effective count and mean.
  function utilization(loads, node, matrix) {
    let pe = 0, squared = 0, mean = 0, units = 0;
    for (const l of loads) {
      const unit = l.kw / (l.efficiency / 100);
      pe += unit * l.qty;
      squared += unit ** 2 * l.qty;
      mean += (unit * l.qty * l.utilization) / 100;
      units += l.qty;
    }
    const ne = pe ** 2 / squared, ku = (100 * mean) / pe;
    const factor = node.mode === 'manual' ? node.maxFactor :
      node.mode === 'table' ? lookup(matrix, ne, ku) : null;
    return { pe, mean, units, ne, ku, factor, fallback: node.mode === 'table' && factor === null };
  }
  function prepare(project, net, scenario, loadPower, amps, electrical, trial = false) {
    const numbers = scenario ? stepNumbers(scenario.steps ?? modeSteps(project.loads, scenario)) : null,
      groups = new Map(),
      levels = [],
      assigned = new Map();
    for (const node of net.nodes) {
      groups.set(node.id, {
        ...node,
        name: node.id === 'root' ? project.name : node.name,
        children: [],
        direct: [],
      });
      for (const id of node.members) assigned.set(id, node.id);
    }
    for (const g of groups.values()) if (g.parent) groups.get(g.parent).children.push(g.id);
    let loads = numbers ? project.loads.filter((l) => numbers.has(l.id)) : project.loads;
    // A method may use the effective step. Keep unchanged inputs stable for the trial cache.
    if (numbers) loads = loads.map((load) => {
      const step = numbers.get(load.id);
      return load.step === step ? load : { ...load, step };
    });
    for (const l of loads) groups.get(assigned.get(l.id) ?? 'root').direct.push(l);
    const byLoad = new Map();
    const detailed = !trial && loads.some((l) => l.phase || l.thdi);
    // Retain each row's local P and Q until its ancestors have been applied.
    // Distinct Kp/Kq require recomputing harmonic magnitude per row at each level.
    const local = [];
    function visit(id, path, kp, kq) {
      const g = groups.get(id);
      levels.push(g);
      const first = local.length;
      g.path = [...path, g.name];
      g.pathP = (kp * g.kp) / 100;
      g.pathQ = (kq * g.kq) / 100;
      const util = g.direct.filter((l) => l.method === 'utilization');
      if (util.length) g.util = utilization(util, g, net.parameters.matrix);
      let p = 0,
        q = 0;
      for (const load of g.direct) {
        const factor = load.method === 'utilization' ? g.util.factor : null;
        const effective = factor === null ? load : { ...load, maxFactor: factor };
        const x = loadPower(effective, project);
        p += x.p;
        q += x.q;
        const row = {
          ...x,
          load: { ...effective },
          nodeId: id,
          localP: x.p,
          localQ: x.q,
          p: x.p * g.pathP,
          q: x.q * g.pathQ,
        };
        row.h = (Math.hypot(row.p, row.q) * (load.thdi ?? 0)) / 100;
        row.s = Math.hypot(row.p, row.q, row.h);
        if (detailed) local.push({ load, p: x.p, q: x.q });
        // Ordinary connections enter at their steady contribution. Never discount an explicit start.
        if (!row.start) Object.assign(row, { startP: row.p, startQ: row.q, startS: row.s });
        byLoad.set(load, row);
      }
      for (const child of g.children) {
        const sub = visit(child, g.path, g.pathP, g.pathQ);
        p += sub.p;
        q += sub.q;
      }
      g.beforeP = p;
      g.beforeQ = q;
      g.p = (p * g.kp) / 100;
      g.q = (q * g.kq) / 100;
      g.s = Math.hypot(g.p, g.q);
      g.amps = amps(g.s);
      if (detailed) {
        const subtree = local.slice(first);
        for (const r of subtree) {
          r.p = (r.p * g.kp) / 100;
          r.q = (r.q * g.kq) / 100;
        }
        const output = electrical.running(subtree, project);
        g.s = output.s;
        g.amps = output.amps;
      }
      return g;
    }
    visit('root', [], 1, 1);
    return { levels, rows: loads.map((l) => byLoad.get(l)), scenario: scenario?.name ?? null };
  }
  return {
    empty,
    baseNode,
    clean,
    modeSteps,
    syncSteps,
    stepNumbers,
    parameters,
    parseMatrix,
    assign,
    owner,
    lookup,
    points,
    utilization,
    prepare,
  };
});
