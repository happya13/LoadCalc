// Resolve and validate a deployment before opening storage or binding UI events.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LoadCalcConfiguration = factory();
})(globalThis, function () {
  'use strict';
  const featureNames = [
    'distribution', 'sequencing', 'motorCalculation', 'simulation', 'measurements',
    'templates', 'reporting', 'analysis', 'projects', 'guide', 'editionDevices',
  ];
  const sectionNames = [
    'distribution', 'starting', 'composition', 'phases', 'ranges', 'sensitivity',
    'schedule', 'review', 'basis', 'signOff',
  ];
  const identifier = /^[a-z][a-z0-9-]*$/;

  function check(ok, path) {
    if (!ok) throw new Error('Invalid LoadCalc configuration · ' + path);
  }
  function fields(value, path, allowed) {
    check(value && typeof value === 'object' && !Array.isArray(value), path);
    if (allowed)
      for (const key of Object.keys(value)) check(allowed.includes(key), path + '.' + key);
  }
  function switches(value, path, names) {
    fields(value, path, names);
    for (const [key, flag] of Object.entries(value)) check(typeof flag === 'boolean', path + '.' + key);
  }
  function text(value, path, optional = false) {
    check(typeof value === 'string' && value.length <= 120 && (optional || value.trim()), path);
  }
  function localAsset(path, extensions, field) {
    check(typeof path === 'string' && /^(\.\/)?[\w-]+(\/[\w-]+)*[.][\w-]+$/.test(path)
      && extensions.includes(path.split('.').pop()), field);
  }

  function resolveFeatures({ app, profiles, features }) {
    fields(profiles, 'profiles');
    for (const [name, flags] of Object.entries(profiles)) {
      check(identifier.test(name), 'profiles.' + name);
      switches(flags, 'profiles.' + name, featureNames);
    }
    check(typeof app.profile === 'string' && Object.hasOwn(profiles, app.profile), 'app.profile');
    switches(features, 'features', featureNames);
    const overrides = { ...profiles[app.profile], ...features };
    const active = Object.fromEntries(featureNames.map((key) => [key, overrides[key] ?? true]));
    if (!active.simulation) {
      check(overrides.measurements !== true, 'measurements requires simulation');
      active.measurements = false;
    }
    return Object.freeze(active);
  }

  function resolveSteps(workflow, features, E) {
    check(Array.isArray(workflow) && new Set(workflow).size === workflow.length, 'workflow');
    check(workflow[0] === 'project' && workflow[1] === 'loads', 'workflow.project / loads');
    for (const id of workflow) check(E.stages.includes(id), 'workflow.' + id);
    const enabled = E.stages.filter((id) =>
      (id !== 'sequence' || features.sequencing) && (id !== 'report' || features.reporting));
    for (const id of enabled) check(workflow.includes(id), 'workflow missing ' + id);
    return Object.freeze(workflow.filter((id) => enabled.includes(id)));
  }

  function resolveDefaults(defaults, E) {
    fields(defaults, 'defaults', ['project', 'equipment', 'motorStart', 'demand']);
    const { project, equipment, motorStart, demand } = defaults;
    fields(project, 'defaults.project', ['duty', 'phases', ...E.siteKeys]);
    const sample = E.defaults();
    const supply = Object.fromEntries([...E.siteKeys, 'phases', 'duty'].map((key) => [key, sample[key]]));
    const newProject = (name) => ({
      version: E.fileVersion, name, code: '', location: '', ...supply, ...project, stepCount: 1, loads: [],
    });
    try {
      E.validate(newProject('Project'));
    } catch (error) {
      check(false, 'defaults.project.' + error.field);
    }
    fields(equipment, 'defaults.equipment', Object.keys(E.equipmentDefaults));
    const merged = { ...E.equipmentDefaults };
    const inRange = (key, value) => Number.isFinite(value) && value >= E.fields[key].min && value <= E.fields[key].max;
    for (const [type, values] of Object.entries(equipment)) {
      const path = 'defaults.equipment.' + type;
      fields(values, path, Object.keys(merged[type]));
      for (const [key, value] of Object.entries(values)) check(inRange(key, value), path + '.' + key);
      merged[type] = Object.freeze({ ...merged[type], ...values });
    }
    check(typeof motorStart === 'string' && Object.hasOwn(E.starts, motorStart), 'defaults.motorStart');
    check(inRange('demand', demand), 'defaults.demand');
    return { newProject, equipment: Object.freeze(merged), motorStart, demand };
  }

  function validateReport(report) {
    fields(report, 'report', ['defaultFormat', 'preparedBy', 'reviewedBy', 'sections']);
    check(['standard', 'full'].includes(report.defaultFormat), 'report.defaultFormat');
    text(report.preparedBy, 'report.preparedBy', true);
    text(report.reviewedBy, 'report.reviewedBy', true);
    switches(report.sections, 'report.sections', sectionNames);
  }

  function localized(value, path) {
    check(Array.isArray(value) && value.length === 2, path);
    for (const label of value) text(label, path);
  }
  function validatePlugins(entries, profiles, report = false) {
    const group = report ? 'reportSections' : 'plugins';
    check(Array.isArray(entries), group);
    const ids = new Set();
    for (const def of entries) {
      const path = group + '.' + def?.id;
      fields(def, path, report ? ['id', 'title', 'rows'] : [
        'id', 'title', 'shortTitle', 'version', 'description', 'scripts', 'style', 'data', 'entry', 'requires', 'profiles',
      ]);
      check(typeof def.id === 'string' && identifier.test(def.id) && !ids.has(def.id), path);
      ids.add(def.id);
      localized(def.title, path + '.title');
      if (report) {
        check(typeof def.rows === 'function', path + '.rows');
        continue;
      }
      localized(def.description, path + '.description');
      if (def.shortTitle !== undefined) localized(def.shortTitle, path + '.shortTitle');
      check(def.version === 1, path + '.version');
      check(typeof def.entry === 'string' && /^[a-zA-Z_$][\w$]*$/.test(def.entry), path + '.entry');
      check(Array.isArray(def.scripts) && def.scripts.length, path + '.scripts');
      for (const file of def.scripts) localAsset(file, ['js'], path + '.scripts');
      if (def.style !== undefined) localAsset(def.style, ['css'], path + '.style');
      if (def.data !== undefined) localAsset(def.data, ['json'], path + '.data');
      if (def.requires !== undefined)
        check(Array.isArray(def.requires) && def.requires.every((key) => typeof key === 'string' && key), path + '.requires');
      if (def.profiles !== undefined)
        check(Array.isArray(def.profiles) && def.profiles.every((id) => typeof id === 'string' && Object.hasOwn(profiles, id)),
          path + '.profiles');
    }
  }

  function create(base, settings, E) {
    fields(settings, 'config', ['app', 'profiles', 'features', 'workflow', 'defaults', 'plugins', 'reportSections', 'report']);
    const { app, profiles, report, reportSections, plugins } = settings;
    fields(app, 'app', ['profile', 'language', 'name', 'logo', 'storagePrefix']);
    check(['auto', 'zh', 'en'].includes(app.language), 'app.language');
    if (app.name !== undefined) text(app.name, 'app.name');
    if (app.logo !== undefined) localAsset(app.logo, ['svg', 'png', 'jpg', 'webp'], 'app.logo');
    if (app.storagePrefix !== undefined)
      check(typeof app.storagePrefix === 'string' && /^[a-zA-Z][\w-]{0,63}$/.test(app.storagePrefix), 'app.storagePrefix');
    const features = resolveFeatures(settings);
    const steps = resolveSteps(settings.workflow, features, E);
    const defaults = resolveDefaults(settings.defaults, E);
    validateReport(report);
    validatePlugins(reportSections, profiles, true);
    validatePlugins(plugins, profiles);
    const devices = [
      ...(features.editionDevices ? base.devices : []),
      ...plugins.filter((def) => !def.profiles || def.profiles.includes(app.profile)),
    ];
    const edition = { ...base, ...app, devices };
    // A fork with a new namespace must never inherit projects from another installation.
    if (edition.storagePrefix !== base.storagePrefix) edition.legacyStoragePrefix = edition.storagePrefix;
    return { edition, features, steps, defaults, report, reportSections };
  }
  return { create };
});
