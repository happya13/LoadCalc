'use strict';
// Build a runnable static site from the public source tree. Never copy dist/ wholesale.
const { execFileSync } = require('node:child_process');
const { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } = require('node:fs');
const { dirname, join, sep } = require('node:path');
const vm = require('node:vm');

function publicSource(root) {
  const stage = join(root, 'scripts', 'stage-open-source.cjs');
  if (!existsSync(stage)) return root;
  return execFileSync(process.execPath, [stage], { encoding: 'utf8' }).trim();
}

function readSettings(dist, html) {
  const context = vm.createContext({});
  for (const [, file] of html.matchAll(/<script src="(config\/[\w-]+\.js)"><\/script>/g)) {
    vm.runInContext(readFileSync(join(dist, file), 'utf8'), context, { filename: file, timeout: 2000 });
  }
  return context.LoadCalcSettings;
}

// HTML owns load order and the feature that needs each UI module. Workers and
// examples are loaded on demand, so they have no corresponding script/link.
const runtimeFiles = {
  distribution: ['load-network-example.json', 'load-quality-example.json'],
  analysis: ['trial-worker.js'],
  simulation: ['time-example.json', 'simulation-worker.js', 'meter-worker.js'],
  measurements: ['time-example.csv'],
};

function collectAssets(html, { features, edition }) {
  const assets = new Set(['LICENSE.txt', 'THIRD_PARTY.txt']);
  const omitted = [];
  function add(file) {
    if (!file) return;
    const path = file.replace(/^\.\//, '');
    if (!/^[\w-]+(\/[\w-]+)*\.[\w-]+$/.test(path)) throw new Error('Invalid asset path · ' + file);
    assets.add(path);
  }
  const tags = /<script\b[^>]*>\s*<\/script>|<link\b[^>]*>/gi;
  const index = html.replace(tags, (tag) => {
    const file = tag.match(/\s(?:src|href)=["']([^"']+)["']/)?.[1];
    if (!file) return tag;
    const flag = tag.match(/\sdata-feature=["']([^"']*)["']/)?.[1];
    if (flag !== undefined) {
      if (!Object.hasOwn(features, flag)) throw new Error('Unknown data-feature · ' + flag + ' · ' + file);
      if (!features[flag]) {
        omitted.push(file);
        return '';
      }
    }
    add(file);
    return tag;
  });
  for (const [feature, files] of Object.entries(runtimeFiles)) {
    if (features[feature]) files.forEach(add);
    else omitted.push(...files);
  }
  add(edition.logo);
  for (const tool of edition.devices) [...tool.scripts, tool.style, tool.data].forEach(add);
  return { index, assets, omitted };
}

function plan(source, profile) {
  const dist = realpathSync(join(source, 'dist'));
  const html = readFileSync(join(dist, 'index.html'), 'utf8');
  const settings = readSettings(dist, html);
  if (profile !== undefined) settings.app.profile = profile;
  const { create } = require(join(dist, 'configuration.js'));
  const { engine } = require(join(dist, 'engine-runtime.js'));
  const config = create(require(join(dist, 'edition.js')), settings, engine);
  require(join(dist, 'devices.js')).create(config.edition.devices, {});
  const site = collectAssets(html, config);
  for (const file of site.assets) {
    const path = join(dist, file);
    if (!existsSync(path)) throw new Error('Missing profile asset · ' + file);
    if (!realpathSync(path).startsWith(dist + sep)) throw new Error('Invalid asset path · ' + file);
  }
  return { ...site, dist, config, app: settings.app };
}

function describe({ config, assets, omitted }) {
  const { edition, features, steps } = config;
  const flags = (enabled) => Object.keys(features).filter((key) => features[key] === enabled).join(', ') || '—';
  return [
    edition.name + ' · ' + edition.profile,
    'Workflow · ' + steps.join(' → '),
    'Enabled · ' + flags(true),
    'Disabled · ' + flags(false),
    'Tools · ' + (edition.devices.map((tool) => tool.id).join(', ') || '—'),
    'Assets · ' + assets.size,
    'Omitted · ' + (omitted.join(', ') || '—'),
  ].join('\n');
}

function build(source, destination, profile) {
  const { dist, index, assets, app } = plan(source, profile);
  mkdirSync(destination, { recursive: true });
  const output = mkdtempSync(join(destination, 'loadcalc-' + app.profile + '-'));
  for (const file of ['server.cjs', 'LICENSE', 'THIRD_PARTY.md'])
    copyFileSync(join(source, file), join(output, file));
  for (const file of assets) {
    const target = join(output, 'dist', file);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(join(dist, file), target);
  }
  writeFileSync(join(output, 'dist', 'index.html'), index);
  const config = "'use strict';\nglobalThis.LoadCalcSettings = " + JSON.stringify({ app }, null, 2) + ';\n';
  writeFileSync(join(output, 'dist', 'config', 'app.js'), config);
  return output;
}

if (require.main === module) {
  const root = join(__dirname, '..');
  try {
    const args = process.argv.slice(2);
    const checking = args[0] === '--check';
    if (checking) args.shift();
    if (args.length > 1) throw new Error('Usage · node scripts/build-profile.cjs [--check] [profile]');
    const source = publicSource(root);
    console.log(checking ? describe(plan(source, args[0])) : build(source, join(root, 'output'), args[0]));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
module.exports = { build, plan, publicSource, readSettings, collectAssets, describe };
