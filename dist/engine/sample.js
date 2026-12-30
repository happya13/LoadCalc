'use strict';
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.LoadCalcSample = factory;
})(globalThis, function (fileVersion, lang) {
  const project = {
    version: fileVersion,
    name: 'Industrial Park · Standby Power',
    code: 'LC-2026-001',
    location: 'Shanghai, China',
    duty: 'standby',
    phases: 3,
    frequency: 50,
    voltage: 400,
    altitude: 100,
    temperature: 40,
    targetLoad: 80,
    voltageDip: 20,
    stepCount: 4,
    loads: [
      {
        id: 'l1',
        name: 'Essential lighting',
        type: 'lighting',
        kw: 24,
        qty: 1,
        pf: 0.95,
        efficiency: 100,
        demand: 100,
        step: 1,
        start: 'direct',
      },
      {
        id: 'l2',
        name: 'Office & control systems',
        type: 'general',
        kw: 18,
        qty: 1,
        pf: 0.9,
        efficiency: 100,
        demand: 100,
        step: 1,
        start: 'direct',
      },
      {
        id: 'l3',
        name: 'Fire pump',
        type: 'motor',
        kw: 37,
        qty: 1,
        pf: 0.85,
        efficiency: 92,
        demand: 100,
        step: 2,
        start: 'star',
      },
      {
        id: 'l4',
        name: 'Ventilation fans',
        type: 'motor',
        kw: 15,
        qty: 2,
        pf: 0.85,
        efficiency: 90,
        demand: 100,
        step: 3,
        start: 'soft',
      },
      {
        id: 'l5',
        name: 'UPS system',
        type: 'ups',
        kw: 30,
        qty: 1,
        pf: 0.95,
        efficiency: 95,
        demand: 80,
        step: 4,
        start: 'direct',
      },
    ],
  };
  if (lang === 'zh') {
    project.name = '工业园区备用供电 · 示例';
    project.location = '中国上海';
    const names = {
      l1: '应急照明',
      l2: '办公及控制系统',
      l3: '消防泵',
      l4: '通风风机',
      l5: 'UPS 电源',
    };
    for (const load of project.loads) {
      if (Object.hasOwn(names, load.id)) load.name = names[load.id];
    }
  }
  return project;
});
