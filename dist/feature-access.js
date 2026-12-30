'use strict';
// Visibility and dispatch must agree, including keyboard shortcuts and history entries.
globalThis.LoadCalcAccess = function ({ features, steps, edition }) {
  const views = new Set([...steps, ...edition.devices.map((device) => device.id)]);
  const tools = { network: 'distribution', simulation: 'simulation', library: 'projects', templates: 'templates', guide: 'guide' };
  for (const [view, feature] of Object.entries(tools)) {
    if (features[feature]) views.add(view);
  }

  const groups = {
    distribution: ['locate-node', 'scope-loads', 'network-example', 'quality-example'],
    simulation: ['time-example'],
    sequencing: ['add-step', 'delete-step', 'step-up', 'step-down', 'merge-step'],
    reporting: ['print', 'report-format'],
    analysis: ['retry-trials'],
    projects: [
      'save', 'save-copy', 'open-project', 'download-project', 'recover-draft', 'recover-snapshot',
      'restore-version', 'discard-draft', 'remove-project', 'recover-raw',
    ],
    templates: [
      'templates', 'backup', 'import-templates', 'export-templates', 'create-template', 'edit-template',
      'template-from-load', 'delete-template', 'use-template', 'builtin-template', 'restore-templates',
      'recover-template-raw', 'template-import',
    ],
  };
  const disabled = new Set();
  for (const [feature, actions] of Object.entries(groups)) {
    if (!features[feature]) for (const action of actions) disabled.add(action);
  }
  function action(id) {
    if (id.startsWith('net-')) return features.distribution;
    if (id.startsWith('sim-')) return features.simulation;
    return !disabled.has(id);
  }
  return { action, view: (id) => views.has(id) };
};
