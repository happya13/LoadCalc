const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

// Reviewed MIT body, from "Permission is hereby granted" through the liability disclaimer.
// Ignore line wrapping. Comparing the copies alone would miss a clause lost from both.
const mitBodySha256 = 'fe2a9817987f862eaced948f0468c7f51d2fedfc48c5c505b246a49a3870e9a5';

test('source and static distributions carry the same MIT notice', () => {
  assert.equal(require('../package.json').license, 'MIT');
  const source = readFileSync(join(__dirname, '..', 'LICENSE'), 'utf8');
  const deployed = readFileSync(join(__dirname, '..', 'dist', 'LICENSE.txt'), 'utf8');
  assert.equal(deployed, source);
  const notice = source.replace(/\s+/g, ' ').trim();
  const header = 'MIT License Copyright (c) 2026 happya13 Copyright (c) 2026 happyH ';
  assert.ok(notice.startsWith(header), 'Missing MIT title or copyright notices');
  const body = notice.slice(header.length);
  assert.equal(createHash('sha256').update(body).digest('hex'), mitBodySha256, 'The MIT terms changed');
});

test('the standalone site keeps third-party notices, engineering sources and upstream terms', () => {
  const source = readFileSync(join(__dirname, '..', 'THIRD_PARTY.md'), 'utf8');
  assert.equal(readFileSync(join(__dirname, '..', 'dist', 'THIRD_PARTY.txt'), 'utf8'), source);
  assert.match(source, /2019\/1781/);
  assert.match(source, /Open Government Licence v3\.0/);
  const start = source.indexOf('EnergyPlus, Copyright');
  assert.ok(start > 0);
  const upstream = source.slice(start).replace(/\r\n/g, '\n');
  assert.equal(createHash('sha256').update(upstream).digest('hex'),
    '7c199d0a33091409f1b5a7a3f4eb0e11f6fefd100bf57e49f6eaf1ce3c7f1bc9');
});
