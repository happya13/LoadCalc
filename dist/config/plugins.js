'use strict';
// Local, trusted extensions only. Omit profiles to enable a tool in every profile.
globalThis.LoadCalcSettings.plugins = [
  {
    id: 'capacity',
    profiles: ['generator'],
    version: 1,
    title: ['Capacity check', '容量初筛'],
    shortTitle: ['Capacity', '初筛'],
    description: [
      'Compare a proposed rating with steady demand. Check starting and derating separately.',
      '将候选容量与稳态规划值比较。启动和环境降额需另行校核。',
    ],
    scripts: ['./plugins/capacity.js'],
    entry: 'HappyHCapacity',
    requires: ['rows', 'steadyKva', 'runS'],
  },
];

globalThis.LoadCalcSettings.reportSections = [
  // {
  //   id: 'site',
  //   title: ['Site', '现场资料'],
  //   rows: ({ project, lang }) => [[lang === 'zh' ? '地点' : 'Location', project.location || '—']],
  // },
];
