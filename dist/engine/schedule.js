'use strict';
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.LoadCalcSchedule = factory;
})(globalThis, function ({
  checkVersion, validLoadId, loadIds, fail, number, limits, cleanLoad, normalize, validate, network,
}) {
  function requireUniqueLoad(p, id) {
    const matches = p.loads.filter((l) => l.id === id);
    if (!validLoadId(id) || !matches.length) fail('missing', 'load');
    if (matches.length > 1) fail('duplicate', 'id');
  }
  // data.step is the base assignment. Only an explicit modeStep moves an existing
  // load in a mode, so a property-only edit can safely use project.loads.
  function upsertLoad(p, data, { id, nodeId, create, modeStep }) {
    checkVersion(p?.version);
    if (!validLoadId(id)) fail('format', 'id');
    if (create) {
      if (p.loads.some((l) => l.id === id)) fail('duplicate', 'id');
    } else requireUniqueLoad(p, id);
    const load = cleanLoad({ ...data, id });
    const mode = activeMode(p);
    // Isolate the distribution tree and inactive modes before changing membership.
    const next = mode ? normalize(p) : { ...p };
    if (!mode && nodeId !== undefined) next.network = structuredClone(p.network ?? network.empty());
    if (nodeId !== undefined) network.assign(next.network, id, nodeId);
    if (mode) {
      if (!create) load.step = p.loads.find((l) => l.id === id).step;
      if (modeStep !== undefined) {
        if (mode.off.includes(id)) fail('choice', 'load');
        const groups = activeMode(next).steps;
        if (!groups.length && create) groups.push([]);
        number(modeStep, 1, groups.length, 'step', true);
        if (create) {
          const peer = groups[modeStep - 1][0];
          load.step = p.loads.find((l) => l.id === peer)?.step ?? 1;
        }
        placeLoad(groups, id, modeStep);
        activeMode(next).steps = groups.filter((group) => group.length);
      }
    } else if (modeStep !== undefined) fail('choice', 'cases');
    next.loads = create ? [...p.loads, load] : p.loads.map((l) => (l.id === id ? load : l));
    if (create && mode) {
      for (const c of next.network.cases) {
        if (c.id !== mode.id || modeStep === undefined) c.steps = network.syncSteps(next.loads, c);
      }
    }
    return validate(next);
  }
  function removeLoad(p, id) {
    checkVersion(p?.version);
    requireUniqueLoad(p, id);
    const next = normalize(p);
    next.loads = next.loads.filter((l) => l.id !== id);
    if (next.timeSeries)
      next.timeSeries.profiles = next.timeSeries.profiles.filter((profile) => profile.id !== id);
    if (next.network) {
      network.assign(next.network, id, 'root');
      for (const c of next.network.cases) {
        c.off = c.off.filter((key) => key !== id);
        c.steps = network.syncSteps(next.loads, c);
      }
    }
    return validate(next);
  }
  function activeMode(p) {
    if (!p.network?.cases.length) return null;
    const mode = p.network.cases.find((c) => c.id === p.network.active);
    if (!mode) fail('choice', 'cases');
    return mode;
  }
  function sequenceGroups(p) {
    checkVersion(p?.version);
    const mode = activeMode(p);
    if (mode) return network.modeSteps(p.loads, mode);
    const count = p.stepCount ?? Math.max(1, ...p.loads.map((l) => l.step));
    number(count, 1, limits.steps, 'stepCount', true);
    const groups = Array.from({ length: count }, () => []);
    for (const l of p.loads) {
      number(l.step, 1, count, 'step', true);
      groups[l.step - 1].push(l.id);
    }
    return groups;
  }
  function sequenceSteps(p) {
    return sequenceGroups(p).map((_, i) => i + 1);
  }
  function saveSequence(p, groups) {
    const mode = activeMode(p);
    if (mode) {
      const steps = groups.filter((group) => group.length);
      const cases = p.network.cases.map((c) => (c === mode ? { ...c, steps } : c));
      return normalize({ ...p, network: { ...p.network, cases } });
    }
    loadIds(p.loads);
    const numbers = network.stepNumbers(groups);
    return validate({
      ...p,
      stepCount: groups.length,
      loads: p.loads.map((l) => ({ ...l, step: numbers.get(l.id) })),
    });
  }
  function placeLoad(groups, id, target) {
    const source = groups.find((group) => group.includes(id));
    if (source === groups[target - 1]) return false;
    if (source) source.splice(source.indexOf(id), 1);
    groups[target - 1].push(id);
    return true;
  }
  function moveLoad(p, id, target) {
    requireUniqueLoad(p, id);
    const groups = sequenceGroups(p);
    number(target, 1, groups.length, 'step', true);
    if (activeMode(p)?.off.includes(id)) fail('choice', 'load');
    if (!placeLoad(groups, id, target)) return p;
    return saveSequence(p, groups);
  }
  function moveStep(p, from, to) {
    const groups = sequenceGroups(p);
    number(from, 1, groups.length, 'step', true);
    number(to, 1, groups.length, 'step', true);
    const [moved] = groups.splice(from - 1, 1);
    groups.splice(to - 1, 0, moved);
    return saveSequence(p, groups);
  }
  function addStepWithLoad(p, id) {
    requireUniqueLoad(p, id);
    if (activeMode(p)?.off.includes(id)) fail('choice', 'load');
    const groups = sequenceGroups(p);
    const last = groups.at(-1);
    if (activeMode(p) && last?.length === 1 && last[0] === id) return p;
    if (groups.length >= limits.steps) fail('count', 'stepCount', 1, limits.steps);
    groups.push([]);
    placeLoad(groups, id, groups.length);
    return saveSequence(p, groups);
  }
  function deleteStep(p, target) {
    const groups = sequenceGroups(p);
    number(target, 1, groups.length, 'step', true);
    if (groups.length <= 1) fail('count', 'stepCount', 1, limits.steps);
    const [removed] = groups.splice(target - 1, 1);
    groups[Math.max(0, target - 2)].push(...removed);
    return saveSequence(p, groups);
  }

  return { activeMode, upsertLoad, removeLoad, moveLoad, sequenceSteps, moveStep, addStepWithLoad, deleteStep };
});
