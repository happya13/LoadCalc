'use strict';
// Downsample only the drawing. Window inspection and CSV always use the full series.
globalThis.LoadCalcProfileChart = function ({ L, fmt }, root, simulation, comparison) {
  const { bins, duration, interval } = simulation;
  const points = new Map(comparison?.rows.map((r) => [r.start, r]));
  let top = simulation.peakKw;
  for (const r of points.values()) top = Math.max(top, r.measuredKw);
  const unit = 10 ** Math.floor(Math.log10(top || 1));
  const scale = (Math.ceil(((top || 1) / unit) * 2) / 2) * unit;
  const ceiling = Number.isFinite(scale) && scale > 0 ? scale : top || 1;
  const x = (t) => +((1000 * t) / duration).toFixed(3);
  const y = (p) => +(180 * (1 - p / ceiling)).toFixed(3);
  const stride = Math.ceil(bins.length / 1000);
  const number = (v) => fmt(v, 2);
  function time(t) {
    const pad = (n) => String(n).padStart(2, '0');
    return [Math.floor(t / 3600), Math.floor(t / 60) % 60, t % 60].map(pad).join(':');
  }
  let mean = '',
    peak = '',
    measured = '';
  for (let i = 0; i < bins.length; i += stride) {
    const endIndex = Math.min(i + stride, bins.length);
    const start = bins[i].start,
      end = bins[endIndex - 1].end;
    let sum = 0,
      max = 0,
      low = Infinity,
      high = -Infinity;
    for (let j = i; j < endIndex; j++) {
      const bin = bins[j],
        point = points.get(bin.start);
      sum += bin.kw * (bin.end - bin.start);
      max = Math.max(max, bin.peakKw);
      if (point) {
        low = Math.min(low, point.measuredKw);
        high = Math.max(high, point.measuredKw);
      }
    }
    const left = x(start),
      right = x(end);
    const step = (value) => (i === 0 ? 'M0 ' : 'V') + y(value) + 'H' + right;
    mean += step(sum / (end - start));
    peak += step(max);
    if (low !== Infinity) {
      measured += `M${left} ${y(low)}H${right}`;
      if (high !== low) measured += `V${y(high)}`;
    }
  }
  const legend = (color, title) => `<span class="sim-key ${color}">${title}</span>`;
  const ticks = [0, 0.25, 0.5, 0.75, 1]
    .map((t) => `<span>${duration < 4 && t > 0 && t < 1 ? '' : time(Math.round(t * duration))}</span>`)
    .join('');
  root.innerHTML = `<div class="sim-keys">
    ${legend('mean', L('Window mean', '窗口平均有功'))}
    ${legend('peak', L('Window peak', '窗口内峰值'))}
    ${comparison ? legend('sim-reading', L('Meter mean', '实测平均有功')) : ''}
    <span class="sim-unit">kW</span></div>
    <div class="sim-graph">
      <div class="sim-axis">${[1, 0.75, 0.5, 0.25, 0].map((n) => `<span>${number(ceiling * n)}</span>`).join('')}</div>
      <div class="sim-plot">
        <svg viewBox="0 0 1000 180" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 0H1000 M0 45H1000 M0 90H1000 M0 135H1000 M0 180H1000" stroke="#dce6ee"/>
          <path d="${mean}V180H0Z" fill="#e8f4fc"/>
          <path d="${mean}" class="mean"/><path d="${peak}" class="peak"/>
          <path d="${measured}" class="sim-reading"/>
        </svg><div class="sim-marker"></div>
      </div>
      <div class="sim-ticks">${ticks}</div>
      <input class="sim-range" type="range" min="0" max="${bins.length - 1}" step="1"
        aria-label="${L('Inspect window', '查看时间窗口')}" ${bins.length === 1 ? 'disabled' : ''}>
    </div>
    <output class="sim-readout"></output>
    ${stride > 1 ? `<small>${L(`Grouped by ${stride} windows`, `每 ${stride} 个窗口合并显示`)}</small>` : ''}`;
  const slider = root.querySelector('.sim-range'),
    plot = root.querySelector('.sim-plot');
  function inspect(index) {
    const b = bins[index],
      r = points.get(b.start);
    const span = time(b.start) + ' – ' + time(b.end);
    slider.value = index;
    slider.setAttribute('aria-valuetext', span);
    plot.querySelector('.sim-marker').style.left = ((b.start + b.end) * 50) / duration + '%';
    const pair = (k, v) => `<span>${k} <b>${v == null ? '—' : number(v) + ' kW'}</b></span>`;
    root.querySelector('output').innerHTML = `<b>${span}</b>
      ${pair(L('Mean', '平均'), b.kw)}${pair(L('Peak', '峰值'), b.peakKw)}
      ${comparison ? pair(L('Meter', '实测'), r?.measuredKw) : ''}
      ${comparison?.calibration ? pair(L('Trial', '校准试算'), r?.adjustedKw) : ''}`;
  }
  slider.oninput = () => inspect(slider.valueAsNumber);
  plot.onclick = (ev) => {
    const box = plot.getBoundingClientRect();
    const t = (duration * (ev.clientX - box.left)) / box.width;
    inspect(Math.max(0, Math.min(bins.length - 1, Math.floor(t / interval))));
  };
  inspect(Math.floor(simulation.demandAt / interval));
};
