'use strict';
// Divide first so scaling a large numerator cannot overflow a representable percentage.
function percentage(numerator, reference) {
  if (reference === 0) return null;
  const result = (numerator / reference) * 100;
  if (!Number.isFinite(result)) throw new RangeError('Percentage exceeds the numeric range');
  return result;
}

// Paired nonnegative reference values in the same units. Compare signs before rounding.
// Only an independently specified directional hypothesis can receive a consistency verdict.
function scorePairs(rows, hypothesis) {
  if (!Array.isArray(rows) || !rows.length) throw new RangeError('No paired observations');
  if (hypothesis && (!['positive', 'negative'].includes(hypothesis.direction) ||
      typeof hypothesis.reason !== 'string' || !hypothesis.reason.trim()))
    throw new TypeError('Specify a predicted sign and a physical reason');
  let positive = 0, negative = 0, zero = 0, total = 0, signed = 0, absolute = 0, worst = 0;
  for (const { estimate, reference } of rows) {
    if (!Number.isFinite(estimate) || !Number.isFinite(reference) || reference < 0)
      throw new RangeError('Invalid pair: expected finite values and nonnegative reference');
    const e = estimate - reference;
    if (e > 0) positive++;
    else if (e < 0) negative++;
    else zero++;
    total += reference;
    signed += e;
    absolute += Math.abs(e);
    if (reference) worst = Math.max(worst, percentage(Math.abs(e), reference));
  }
  if (![total, signed, absolute].every(Number.isFinite)) throw new RangeError('Non-finite total');
  const direction = positive && negative ? 'mixed' : positive ? 'positive' : negative ? 'negative' : 'zero';
  const consistency = !hypothesis || !total || direction === 'zero' ? 'undetermined'
    : direction === hypothesis.direction ? 'consistent' : 'inconsistent';
  return { n: rows.length, total, signed, absolute, wape: percentage(absolute, total),
    bias: percentage(signed, total), maxAbsPct: rows.every(r => r.reference > 0) ? worst : null,
    positive, negative, zero, direction, consistency, hypothesis: hypothesis ?? null };
}
function directionFields(s) {
  return ['direction=' + s.direction, '+/-/0=' + [s.positive, s.negative, s.zero].join('/'),
    'mechanism=' + s.consistency, s.hypothesis
      ? 'expected=' + s.hypothesis.direction + ' (' + s.hypothesis.reason + ')'
      : 'no independent sign prediction'];
}

// One comparison boundary at a time. Exclude curve-building rows BEFORE calling.
// Bands use reported P1 (kW) and the shaft load (%) supplied to this prediction.
const POWER_BANDS = ['[0,1)', '[1,5)', '[5,10)', '[10,100)', '[100,200)', '[200,+inf)'];
const LOAD_BANDS = ['[0,25)', '[25,50)', '[50,75)', '[75,100]', '(100,+inf)'];
const FLOW_BANDS = ['Q=0', 'Q>0'];
function scorePowerBands(rows, postHoc) {
  if (!Array.isArray(rows)) throw new TypeError('Expected candidate records');
  if (postHoc && (!['positive', 'negative'].includes(postHoc.direction) ||
      typeof postHoc.applies !== 'function' || !postHoc.reason?.trim()))
    throw new TypeError('Specify a post-hoc sign, reason and applicability test');
  for (const row of rows) {
    for (const key of ['estimate', 'reference', 'loadPct', 'flow']) {
      const x = row[key];
      if (x != null && (!Number.isFinite(x) || x < 0))
        throw new RangeError('Expected a nonnegative value or missing ' + key);
    }
  }
  const groups = [];
  function add(axis, band, candidates) {
    const paired = candidates.filter(r => r.estimate != null && r.reference != null);
    const score = paired.length ? scorePairs(paired) : null;
    // Keep retrospective sign checks separate from scorePairs' independent hypothesis.
    // A single nonzero residual can describe a point but cannot establish a repeated sign.
    let compatibility = 'undetermined';
    if (postHoc && score?.total > 0 && score.positive + score.negative >= 2 &&
        paired.every(postHoc.applies)) {
      compatibility = score.direction === postHoc.direction ? 'compatible' : 'counterexample';
    }
    groups.push({ axis, band, candidates: candidates.length, paired: paired.length, score,
      meanDeltaKw: score ? score.signed / score.n : null, compatibility });
  }
  function partition(axis, key, labels, index) {
    const buckets = labels.map(() => []), missing = [];
    for (const row of rows) {
      const x = row[key];
      (x == null ? missing : buckets[index(x)]).push(row);
    }
    labels.forEach((label, i) => add(axis, label, buckets[i]));
    if (missing.length) add(axis, 'unknown', missing);
  }
  add('all', 'all', rows);
  partition('P1_kW', 'reference', POWER_BANDS, p =>
    p < 1 ? 0 : p < 5 ? 1 : p < 10 ? 2 : p < 100 ? 3 : p < 200 ? 4 : 5);
  partition('shaft_pct', 'loadPct', LOAD_BANDS, x =>
    x < 25 ? 0 : x < 50 ? 1 : x < 75 ? 2 : x <= 100 ? 3 : 4);
  partition('flow', 'flow', FLOW_BANDS, q => q === 0 ? 0 : 1);
  return groups;
}
module.exports = { scorePairs, directionFields, scorePowerBands };
