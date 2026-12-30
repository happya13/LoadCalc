const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const E = require('../dist/engine.js');
const T = require('../dist/time-series.js');
const M = require('../dist/measurements.js');
const source = require('../dist/time-example.json');
const readings = () => M.parseCsv(readFileSync(join(__dirname, '../dist/time-example.csv'), 'utf8'));
const near = (x, expected) => assert.ok(Math.abs(x - expected) < 1e-8, x + ' vs ' + expected);

test('the teaching project distinguishes whole-shift energy, demand and a shorter coincident peak', () => {
  const { project } = E.readProject(source);
  assert.equal(source.version, 1);
  assert.equal(project.version, 1);
  assert.equal(project.code, 'LC-TIME-01');
  assert.equal(project.network.active, 'production');
  const staticResult = E.calculate(project);
  assert.equal(E.audit(project, staticResult).example, true);
  const s = T.simulate(project, project.timeSeries, staticResult);
  assert.equal(s.duration, 8 * 3600);
  assert.equal(s.interval, 15 * 60);
  assert.equal(s.bins.length, 32);
  // For the first window the compressor runs for 720 s and extraction for 300 s.
  near(s.bins[0].kw, 12 + (39 * 720 + 14 * 300) / 900);
  near(s.energyKwh, 796.22);
  near(s.averageKw, 796.22 / 8);
  near(s.maxDemandKw, 131.32);
  assert.equal(s.demandAt, 1800);
  near(s.peakKw, 12 + 39 + 14 + 74);
  assert.equal(s.peakAt, 1980);
});

test('maintenance retains only lighting and alternating half-hour workshop tasks', () => {
  const { project } = E.readProject(source);
  project.network.active = 'maintenance';
  const restored = E.readProject(E.exportProject(project)).project;
  const s = T.simulate(restored, restored.timeSeries);
  near(s.energyKwh, 12 * 8 + 7.2 * 4 + 0.4 * 4);
  for (const [i, bin] of s.bins.entries()) near(bin.kw, 12 + (i % 4 < 2 ? 7.2 : 0.4));
});

test('the synthetic meter sample covers every production window and leaves residual validation error', () => {
  const { project } = E.readProject(source);
  const s = T.simulate(project, project.timeSeries);
  const comparison = M.compare(s, readings());
  assert.equal(comparison.count, 32);
  assert.equal(comparison.coveragePct, 100);
  const { trainingCount, validationCount, before, after } = comparison.calibration;
  assert.equal(trainingCount, 22);
  assert.equal(validationCount, 10);
  assert.ok(after.wapePct > 0 && after.wapePct < before.wapePct);
  assert.equal(M.exportCsv(s, comparison).trim().split(/\r?\n/).length, 33);
});
