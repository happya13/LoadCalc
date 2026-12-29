// A reading is the mean active power over one complete simulation interval.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LoadCalcMeasurements = factory();
})(globalThis, function () {
  'use strict';
  const limits = Object.freeze({ rows: 100000, bytes: 10 * 1024 * 1024 });
  const sourceLines = new WeakMap();
  const messages = {
    csvSize: 'The measurement file exceeds 10 MiB.',
    csvHeader: 'Expected a start_s,kw header.',
    csvRow: 'Expected an integer start time in seconds and a nonnegative kW reading.',
    csvDuplicate: 'Duplicate measurement start time.',
    csvCount: 'Provide 1 to 100000 measurements.',
    csvAlignment: 'The reading must start at a complete simulation window.',
    invalidSimulation: 'The simulation windows or their values are invalid.',
    staleComparison: 'Recompute the comparison for this simulation.',
    numericRange: 'The measurements or calibration exceed the numeric range.',
  };
  function fail(code, line = null) {
    const error = new Error((line === null ? '' : `Line ${line}: `) + messages[code]);
    error.code = code;
    error.line = line;
    throw error;
  }
  const power = (x) => Number.isFinite(x) && x >= 0;
  const second = (x) => Number.isSafeInteger(x) && x >= 0;
  function checkPoint(point, seen, line) {
    if (!second(point?.start) || !power(point.kw)) fail('csvRow', line);
    if (seen.has(point.start)) fail('csvDuplicate', line);
    seen.add(point.start);
  }

  // Valid cells contain no embedded delimiters, escapes or line breaks.
  function unquote(cell) {
    const s = cell.trim();
    return s.startsWith('"') && s.endsWith('"') ? s.slice(1, -1).trim() : s;
  }
  function readPair(raw, separator, line, errorCode) {
    const cells = raw.split(separator, 3);
    if (cells.length !== 2) fail(errorCode, line);
    return cells.map(unquote);
  }
  const wholeSeconds = /^\+?\d+(?:\.0+)?$/;
  const decimalPower = /^\+?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
  function parsePoint(raw, separator, line) {
    const [start, kw] = readPair(raw, separator, line, 'csvRow');
    if (!wholeSeconds.test(start) || !decimalPower.test(kw)) fail('csvRow', line);
    const point = { start: Number(start), kw: Number(kw) };
    // A nonzero significand can underflow to zero during conversion.
    if (point.kw === 0 && /[1-9]/.test(kw.split(/e/i)[0])) fail('csvRow', line);
    return point;
  }
  function parseCsv(text) {
    if (typeof text !== 'string') fail('csvHeader');
    if (text.length > limits.bytes || new TextEncoder().encode(text).length > limits.bytes) fail('csvSize');
    const points = [];
    const seen = new Set();
    let separator;
    let line = 0;
    for (const [, raw] of text.matchAll(/([^\r\n]*)(?:\r\n?|\n|$)/g)) {
      line++;
      // A tab separates two empty cells in TSV, even when the entire line is whitespace.
      const hasTabSeparator = separator === '\t' && raw.includes('\t');
      if (!hasTabSeparator && !raw.trim()) continue;
      if (!separator) {
        separator = raw.match(/[,，;\t]/)?.[0];
        const [start, kw] = readPair(raw, separator, line, 'csvHeader');
        if (start.toLowerCase() !== 'start_s' || kw.toLowerCase() !== 'kw') fail('csvHeader', line);
        continue;
      }
      if (points.length >= limits.rows) fail('csvCount', line);
      const point = parsePoint(raw, separator, line);
      checkPoint(point, seen, line);
      sourceLines.set(point, line);
      points.push(point);
    }
    if (!separator) fail('csvHeader', 1);
    if (!points.length) fail('csvCount');
    return points;
  }

  function checkSimulation(simulation) {
    const { duration, interval, bins } = simulation ?? {};
    if (
      !second(duration) ||
      !second(interval) ||
      !interval ||
      interval > duration ||
      !Array.isArray(bins) ||
      bins.length > limits.rows ||
      bins.length !== Math.ceil(duration / interval)
    )
      fail('invalidSimulation');
    for (const [i, bin] of bins.entries()) {
      const start = i * interval;
      if (
        bin?.start !== start ||
        bin.end !== Math.min(start + interval, duration) ||
        !power(bin.kw) ||
        (bin.kvar !== undefined && !power(bin.kvar)) ||
        (bin.peakKw !== undefined && (!power(bin.peakKw) || bin.peakKw < bin.kw))
      )
        fail('invalidSimulation');
    }
  }
  function checked(x) {
    if (!Number.isFinite(x)) fail('numericRange');
    return x;
  }
  // Signed differences are model minus meter. Peaks are maxima of interval means.
  function metrics(rows, field, from = 0) {
    let measured = 0,
      absolute = 0,
      signed = 0,
      peak = 0,
      meterPeak = 0;
    for (let i = from; i < rows.length; i++) {
      const row = rows[i],
        diff = row[field] - row.measuredKw;
      measured += row.measuredKw;
      absolute += Math.abs(diff);
      signed += diff;
      peak = Math.max(peak, row[field]);
      meterPeak = Math.max(meterPeak, row.measuredKw);
    }
    const n = rows.length - from;
    return {
      wapePct: checked(measured) === 0 ? null : checked((absolute / measured) * 100),
      biasKw: checked(signed / n),
      maeKw: checked(absolute / n),
      peakErrorKw: peak - meterPeak,
    };
  }
  function calibrate(rows) {
    if (rows.length < 4) return null;
    const trainingCount = Math.floor((rows.length * 7) / 10);
    // Equal durations cancel in the energy ratio. Never use validation data in the fit.
    let predicted = 0,
      measured = 0;
    for (let i = 0; i < trainingCount; i++) {
      predicted += rows[i].predictedKw;
      measured += rows[i].measuredKw;
    }
    if (predicted === 0 || measured === 0) return null;
    const factor = checked(measured / checked(predicted));
    if (factor === 0) fail('numericRange');
    for (const row of rows) {
      row.adjustedKw = checked(row.predictedKw * factor);
      if (row.predictedKw > 0 && row.adjustedKw === 0) fail('numericRange');
    }
    return {
      factor,
      trainingCount,
      validationCount: rows.length - trainingCount,
      before: metrics(rows, 'predictedKw', trainingCount),
      after: metrics(rows, 'adjustedKw', trainingCount),
    };
  }
  function compare(simulation, measurements) {
    checkSimulation(simulation);
    return buildComparison(simulation, measurements);
  }
  function buildComparison(simulation, measurements) {
    const { duration, interval, bins } = simulation;
    if (!Array.isArray(measurements) || !measurements.length || measurements.length > limits.rows)
      fail('csvCount');
    const rows = [],
      seen = new Set();
    for (const point of measurements) {
      const line = sourceLines.get(point);
      checkPoint(point, seen, line);
      const { start, kw } = point;
      if (start % interval || start + interval > duration) fail('csvAlignment', line);
      rows.push({ start, predictedKw: bins[start / interval].kw, measuredKw: kw, adjustedKw: null });
    }
    rows.sort((a, b) => a.start - b.start);
    return {
      duration,
      interval,
      count: rows.length,
      coveragePct: (rows.length * 100) / Math.floor(duration / interval),
      rows,
      raw: metrics(rows, 'predictedKw'),
      calibration: calibrate(rows),
    };
  }

  // Check every field produced by compare, including null metrics and row order.
  // Walk only the known result shape so caller metadata and key order do not matter.
  function matches(actual, expected) {
    if (expected === null || typeof expected !== 'object') return actual === expected;
    if (actual === null || typeof actual !== 'object') return false;
    if (Array.isArray(expected))
      return (
        Array.isArray(actual) &&
        actual.length === expected.length &&
        expected.every((row, i) => matches(actual[i], row))
      );
    return Object.keys(expected).every((key) => matches(actual[key], expected[key]));
  }
  function verifiedComparison(simulation, comparison) {
    const { rows } = comparison;
    if (!Array.isArray(rows) || !rows.length || rows.length > limits.rows) fail('staleComparison');
    let expected;
    try {
      const readings = rows.map((row) => ({ start: row?.start, kw: row?.measuredKw }));
      expected = buildComparison(simulation, readings);
    } catch (error) {
      if (!Object.hasOwn(messages, error.code)) throw error;
      fail('staleComparison');
    }
    if (!matches(comparison, expected)) fail('staleComparison');
    return expected;
  }
  function exportCsv(simulation, comparison) {
    checkSimulation(simulation);
    const verified = comparison == null ? null : verifiedComparison(simulation, comparison);
    const rows = verified?.rows ?? [];
    const lines = ['start_s,end_s,kw,kvar,peak_kw,measured_kw,adjusted_kw,split'];
    let index = 0;
    for (const { start, end, kw, kvar, peakKw } of simulation.bins) {
      const row = rows[index]?.start === start ? rows[index] : null;
      let split = '';
      if (row) {
        if (verified.calibration)
          split = index < verified.calibration.trainingCount ? 'training' : 'validation';
        index++;
      }
      lines.push([start, end, kw, kvar, peakKw, row?.measuredKw, row?.adjustedKw, split].join(','));
    }
    return lines.join('\r\n') + '\r\n';
  }
  return { limits, parseCsv, checkSimulation, compare, exportCsv };
});
