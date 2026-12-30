'use strict';
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.LoadCalcMethodRegistry = factory;
})(globalThis, function ({ extensions, equipmentDefaults, hasPoint, motorOperatingPoint }) {
  const methodOf = (l) => (l.method === undefined ? 'demand' : l.method);
  // The same registry drives validation, editor fields, references, trials and report formulas.
  function strategy({
    labelKey,
    display,
    keys,
    parameters = keys,
    equipment = true,
    areaEstimate = false,
    basis,
    calculate,
    trialKeys,
  }) {
    const referenceKeys = Object.freeze([...parameters]);
    return Object.freeze({
      labelKey,
      display,
      equipment,
      areaEstimate,
      basis,
      calculate,
      keys: Object.freeze([...keys]),
      parameters: referenceKeys,
      trialKeys: trialKeys ?? (() => referenceKeys),
    });
  }
  const builtins = {
    demand: strategy({
      labelKey: 'demand',
      keys: ['demand'],
      calculate(load, base) {
        if (hasPoint(load)) return motorOperatingPoint(load);
        return { p: (base * load.demand) / 100, averageKw: null };
      },
    }),
    utilization: strategy({
      labelKey: 'utilization',
      keys: ['utilization', 'maxFactor'],
      calculate(load, base) {
        const averageKw = (base * load.utilization) / 100;
        return {
          p: averageKw * load.maxFactor,
          averageKw,
          checkFactors: load.utilization * load.maxFactor > 100,
        };
      },
      trialKeys: (group) => (group.util.factor === null ? ['utilization', 'maxFactor'] : ['utilization']),
    }),
    area: strategy({
      labelKey: 'area',
      keys: ['area', 'density'],
      parameters: ['density'],
      equipment: false,
      areaEstimate: true,
      basis: (l) => `${l.area} m² × ${l.density} W/m²`,
      calculate: (load) => ({ p: (load.area * load.density) / 1000, averageKw: null }),
    }),
  };
  // Only method-specific controls are rendered from keys. Shared fields already
  // have their own editor controls and must not be registered a second time.
  const methodFields = new Set(Object.values(builtins).flatMap((rule) => rule.keys));
  const additions = Object.entries(extensions ?? {}).map(([id, rule]) => {
    if (
      !/^[a-z][a-z0-9_]*$/i.test(id) ||
      id in builtins ||
      id in equipmentDefaults ||
      typeof rule?.calculate !== 'function' ||
      (rule.basis !== undefined && typeof rule.basis !== 'function') ||
      (rule.trialKeys !== undefined && typeof rule.trialKeys !== 'function') ||
      (rule.parameters !== undefined && !Array.isArray(rule.parameters)) ||
      (rule.equipment !== undefined && typeof rule.equipment !== 'boolean') ||
      (rule.areaEstimate !== undefined && typeof rule.areaEstimate !== 'boolean') ||
      !Array.isArray(rule.keys) ||
      new Set(rule.keys).size !== rule.keys.length ||
      rule.keys.some((key) => !methodFields.has(key)) ||
      (rule.areaEstimate && rule.equipment !== false)
    )
      throw new TypeError('Invalid method: ' + id);
    const display = {};
    for (const key of ['name', 'hint', 'formula']) {
      const pair = rule.display?.[key] ?? display.name ?? [id, id];
      if (!Array.isArray(pair) || pair.length !== 2 || pair.some((v) => typeof v !== 'string' || !v.trim()))
        throw new TypeError('Invalid method label: ' + id);
      display[key] = Object.freeze([...pair]);
    }
    return [id, strategy({ ...rule, labelKey: id, display: Object.freeze(display) })];
  });
  const methods = Object.freeze({ ...builtins, ...Object.fromEntries(additions) });
  const methodKeys = Object.freeze([...new Set(Object.values(methods).flatMap((rule) => rule.keys))]);
  const parameterMethods = Object.create(null);
  for (const [id, rule] of Object.entries(methods)) {
    for (const key of rule.parameters) {
      if (Object.hasOwn(parameterMethods, key) || !rule.keys.includes(key))
        throw new Error('Invalid reference parameter: ' + key);
      parameterMethods[key] = id;
    }
  }
  Object.freeze(parameterMethods);
  const isBuiltInMethod = (id) => Object.hasOwn(builtins, id);
  const usesExtensions = (project) =>
    additions.length > 0 && project.loads.some((load) => !isBuiltInMethod(methodOf(load)));
  return { methods, methodKeys, parameterMethods, methodOf, isBuiltInMethod, usesExtensions };
});
