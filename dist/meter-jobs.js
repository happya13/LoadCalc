'use strict';
// Shared with meter-worker.js via importScripts. Only fresh arrays are transferred,
// so cancellation cannot detach data used by the chart or a later export.
const meterTransfer = (() => {
  const binWidth = 5;
  const rowWidth = 4;
  function storage(records, width, code) {
    if (!Array.isArray(records) || !records.length || records.length > LoadCalcMeasurements.limits.rows)
      throw { code, line: null };
    return new Float64Array(records.length * width);
  }
  function count(data, width) {
    const size = data?.length / width;
    if (!(data instanceof Float64Array) || !Number.isInteger(size) || size < 1 ||
        size > LoadCalcMeasurements.limits.rows) throw new Error('Invalid meter data length');
    return size;
  }
  // Float64Array assignment would silently convert strings, booleans and null.
  // Reserve NaN only for absent optional powers and explicitly uncalibrated rows.
  function number(value, code) {
    if (!Number.isFinite(value)) throw { code, line: null };
    return value;
  }
  function packBins(bins) {
    const code = 'invalidSimulation';
    const data = storage(bins, binWidth, code);
    let i = 0;
    for (const bin of bins) {
      data[i++] = number(bin?.start, code);
      data[i++] = number(bin.end, code);
      data[i++] = number(bin.kw, code);
      data[i++] = bin.kvar === undefined ? NaN : number(bin.kvar, code);
      data[i++] = bin.peakKw === undefined ? NaN : number(bin.peakKw, code);
    }
    return data;
  }
  function unpackBins(data) {
    const bins = new Array(count(data, binWidth));
    for (let i = 0, j = 0; i < bins.length; i++, j += binWidth) {
      const kvar = data[j + 3], peakKw = data[j + 4];
      bins[i] = { start: data[j], end: data[j + 1], kw: data[j + 2],
        kvar: Number.isNaN(kvar) ? undefined : kvar, peakKw: Number.isNaN(peakKw) ? undefined : peakKw };
    }
    return bins;
  }
  function packRows(rows) {
    const code = 'staleComparison';
    const data = storage(rows, rowWidth, code);
    let i = 0;
    for (const row of rows) {
      data[i++] = number(row?.start, code);
      data[i++] = number(row.predictedKw, code);
      data[i++] = number(row.measuredKw, code);
      data[i++] = row.adjustedKw === null ? NaN : number(row.adjustedKw, code);
    }
    return data;
  }
  function unpackRows(data) {
    const rows = new Array(count(data, rowWidth));
    for (let i = 0, j = 0; i < rows.length; i++, j += rowWidth) {
      const adjustedKw = data[j + 3];
      rows[i] = { start: data[j], predictedKw: data[j + 1], measuredKw: data[j + 2],
        adjustedKw: Number.isNaN(adjustedKw) ? null : adjustedKw };
    }
    return rows;
  }
  return { packBins, unpackBins, packRows, unpackRows };
})();

// The worker and the small-file path use the same parser and export validation.
globalThis.LoadCalcMeterJobs = (() => {
  const M = LoadCalcMeasurements;
  function calculate({ operation, simulation, text, comparison }) {
    if (operation === 'compare') return M.compare(simulation, M.parseCsv(text));
    if (operation === 'export') return M.exportCsv(simulation, comparison);
    throw new Error('Unsupported meter operation');
  }
  function postJob(worker, { operation, simulation, comparison, text }) {
    const bins = meterTransfer.packBins(simulation.bins);
    const buffers = [bins.buffer];
    const job = { operation, simulation: { duration: simulation.duration, interval: simulation.interval, bins } };
    if (operation === 'compare') job.text = text;
    else if (comparison != null) {
      const rows = meterTransfer.packRows(comparison.rows);
      job.comparison = { ...comparison, rows };
      buffers.push(rows.buffer);
    }
    worker.postMessage(job, buffers);
  }
  function validCsv(csv, windows) {
    const header = 'start_s,end_s,kw,kvar,peak_kw,measured_kw,adjusted_kw,split\r\n';
    if (typeof csv !== 'string' || !csv.startsWith(header)) return false;
    let start = header.length;
    for (let i = 0; i < windows; i++) {
      const end = csv.indexOf('\n', start);
      if (end <= start + 1 || csv[end - 1] !== '\r') return false;
      start = end + 1;
    }
    return start === csv.length;
  }
  const nonnegative = (x) => Number.isFinite(x) && x >= 0;
  function validMetrics(m) {
    return m && Number.isFinite(m.biasKw) && nonnegative(m.maeKw) && Number.isFinite(m.peakErrorKw) &&
      (m.wapePct === null || nonnegative(m.wapePct));
  }
  function validResponse({ operation, simulation }, value) {
    const { duration, interval, bins } = simulation;
    if (operation === 'export') return validCsv(value, bins.length);
    const { count, rows, raw, calibration, coveragePct } = value;
    const windows = Math.floor(duration / interval);
    if (count !== rows.length || count > windows || coveragePct !== count * 100 / windows ||
        !validMetrics(raw)) return false;
    if (calibration !== null && !(count >= 4 && Number.isFinite(calibration?.factor) && calibration.factor > 0 &&
        calibration.trainingCount === Math.floor(count * 7 / 10) &&
        calibration.validationCount === count - calibration.trainingCount &&
        validMetrics(calibration.before) && validMetrics(calibration.after))) return false;
    let previous = -1;
    for (const { start, measuredKw, predictedKw, adjustedKw } of rows) {
      if (!Number.isSafeInteger(start) || start <= previous || start % interval || start + interval > duration ||
          !nonnegative(measuredKw) || !nonnegative(predictedKw) || predictedKw !== bins[start / interval]?.kw)
        return false;
      if (calibration ? !nonnegative(adjustedKw) || adjustedKw !== predictedKw * calibration.factor
                      : adjustedKw !== null) return false;
      previous = start;
    }
    return true;
  }
  async function run(input, signal) {
    if (signal?.aborted) throw { code: 'cancelled' };
    // A small file can still require checking all 100,000 simulation windows.
    const large = input.simulation.bins.length >= 5000 || input.text?.length >= 65536;
    if (!large || typeof Worker === 'undefined') return calculate(input);
    let worker;
    try {
      worker = new Worker('meter-worker.js');
    } catch {
      return calculate(input);
    }
    let timeout, cancel;
    try {
      return await new Promise((resolve, reject) => {
        cancel = () => reject({ code: 'cancelled' });
        signal?.addEventListener('abort', cancel, { once: true });
        timeout = setTimeout(() => reject({ code: 'meterTimeout' }), 15000);
        worker.onmessage = ({ data }) => {
          if (data?.error?.code) return reject(data.error);
          try {
            const value = data.value;
            if (input.operation === 'compare') value.rows = meterTransfer.unpackRows(value.rows);
            if (validResponse(input, value)) return resolve(value);
          } catch {
            // A malformed transfer must settle the job instead of waiting for timeout.
          }
          reject({ code: 'meterFailure' });
        };
        worker.onerror = worker.onmessageerror = (event) => {
          event.preventDefault();
          reject({ code: 'meterFailure' });
        };
        postJob(worker, input);
      });
    } finally {
      clearTimeout(timeout);
      worker.terminate();
      signal?.removeEventListener('abort', cancel);
    }
  }
  return { calculate, run };
})();
