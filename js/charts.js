(function (global) {
  'use strict';

  const Kishitan = (global.Kishitan = global.Kishitan || {});
  const C = Kishitan.Constants;

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /**
   * Render VP progression line chart as responsive dark-gold SVG
   */
  function renderVpChartSvg(state) {
    const history = state.vpHistory || [];
    const players = state.players || [];
    const targetVp = state.config.targetVp || 13;

    const width = 620;
    const height = 240;
    const pad = { top: 22, right: 24, bottom: 34, left: 36 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;

    let maxScore = targetVp;
    history.forEach((h) => {
      players.forEach((p) => {
        const s = h.scores[p.id] || 0;
        if (s > maxScore) maxScore = s;
      });
    });
    const yMax = Math.max(targetVp + 1, maxScore + 1);
    const pointCount = Math.max(2, history.length);

    const xAt = (idx) => {
      if (history.length <= 1) return pad.left;
      return pad.left + (idx / (pointCount - 1)) * plotW;
    };
    const yAt = (val) => pad.top + plotH - (val / yMax) * plotH;

    // Horizontal grid lines
    let gridHtml = '';
    const step = yMax <= 16 ? 2 : 3;
    for (let v = 0; v <= yMax; v += step) {
      const y = yAt(v).toFixed(1);
      gridHtml += `<line x1="${pad.left}" y1="${y}" x2="${width - pad.right}" y2="${y}" stroke="rgba(212,168,83,0.12)" stroke-width="1"/>`;
      gridHtml += `<text x="${pad.left - 8}" y="${Number(y) + 4}" fill="#8b95a7" font-size="10" text-anchor="end">${v}</text>`;
    }

    // Target VP dashed golden line
    const targetY = yAt(targetVp).toFixed(1);
    gridHtml += `
      <line x1="${pad.left}" y1="${targetY}" x2="${width - pad.right}" y2="${targetY}" stroke="#d4a853" stroke-width="1.4" stroke-dasharray="5 4" opacity="0.8"/>
      <text x="${width - pad.right}" y="${Number(targetY) - 5}" fill="#f0cd7e" font-size="10" font-weight="700" text-anchor="end">勝利目標 ${targetVp}VP</text>
    `;

    // X axis labels (sampled so it never crowds)
    let xLabelsHtml = '';
    const maxLabels = 8;
    const labelStride = Math.max(1, Math.ceil(history.length / maxLabels));
    history.forEach((h, i) => {
      if (i === 0 || i === history.length - 1 || i % labelStride === 0) {
        const x = xAt(i).toFixed(1);
        xLabelsHtml += `<text x="${x}" y="${height - 10}" fill="#8b95a7" font-size="10" text-anchor="middle">${escapeHtml(h.label)}</text>`;
      }
    });

    // Player lines & dots
    let linesHtml = '';
    players.forEach((p, pIdx) => {
      const color = C.getColorById(p.colorId);
      // Tiny vertical offset to keep overlapping lines readable
      const jitter = (pIdx - (players.length - 1) / 2) * 1.1;
      const coords = history.map((h, i) => {
        const val = h.scores[p.id] ?? 3;
        return { x: xAt(i), y: yAt(val) + jitter, val };
      });
      if (coords.length === 1) {
        coords.push({ x: pad.left + plotW * 0.15, y: coords[0].y, val: coords[0].val });
      }
      const d = coords.map((pt, i) => `${i === 0 ? 'M' : 'L'}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(' ');
      linesHtml += `<path d="${d}" fill="none" stroke="${color.hex}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" opacity="0.92"/>`;
      const last = coords[coords.length - 1];
      linesHtml += `<circle cx="${last.x.toFixed(1)}" cy="${last.y.toFixed(1)}" r="4.2" fill="${color.hex}" stroke="#0f1218" stroke-width="1.5"/>`;
    });

    const legendHtml = players.map((p) => {
      const color = C.getColorById(p.colorId);
      return `<span class="chart-legend-item"><i style="background:${color.hex}"></i>${escapeHtml(p.name)}</span>`;
    }).join('');

    return `
      <div class="chart-legend">${legendHtml}</div>
      <svg viewBox="0 0 ${width} ${height}" class="svg-chart" role="img" aria-label="勝利点推移グラフ">
        ${gridHtml}
        ${xLabelsHtml}
        ${linesHtml}
      </svg>
    `;
  }

  /**
   * Render 2d6 histogram with theoretical bell curve overlay
   */
  function renderDiceChartSvg(state) {
    const counts = state.dice.sumCounts || {};
    const total = state.dice.totalRolls || 0;

    const width = 560;
    const height = 210;
    const pad = { top: 24, right: 16, bottom: 32, left: 32 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;

    const nums = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
    const maxActual = Math.max(1, ...nums.map((n) => counts[n] || 0));
    const maxExpected = total > 0 ? total * (6 / 36) : 1;
    const yMax = Math.max(3, Math.ceil(Math.max(maxActual, maxExpected) * 1.18));

    const slotW = plotW / nums.length;
    const barW = slotW * 0.62;
    const yAt = (v) => pad.top + plotH - (v / yMax) * plotH;

    let barsHtml = '';
    const curvePts = [];

    nums.forEach((n, i) => {
      const val = counts[n] || 0;
      const cx = pad.left + slotW * i + slotW / 2;
      const x = cx - barW / 2;
      const y = yAt(val);
      const h = Math.max(0, pad.top + plotH - y);
      const isHot = n === 6 || n === 8;
      const isSeven = n === 7;
      const fill = isSeven ? '#ef4444' : (isHot ? '#f0cd7e' : '#7b8aa5');

      barsHtml += `
        <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="3" fill="${fill}" opacity="${val > 0 ? 0.9 : 0.2}"/>
        ${val > 0 ? `<text x="${cx.toFixed(1)}" y="${(y - 5).toFixed(1)}" fill="#e2e8f0" font-size="10" font-weight="700" text-anchor="middle">${val}</text>` : ''}
        <text x="${cx.toFixed(1)}" y="${height - 10}" fill="${isSeven ? '#fca5a5' : (isHot ? '#f0cd7e' : '#94a3b8')}" font-size="11" font-weight="${isHot || isSeven ? '700' : '500'}" text-anchor="middle">${n}</text>
      `;

      if (total > 0) {
        const expVal = total * C.DICE_THEORETICAL_PROB[n];
        curvePts.push(`${cx.toFixed(1)},${yAt(expVal).toFixed(1)}`);
      }
    });

    const curveHtml = curvePts.length > 0
      ? `<polyline points="${curvePts.join(' ')}" fill="none" stroke="#d4a853" stroke-width="2" stroke-dasharray="4 3" opacity="0.9"/>`
      : '';

    const baseLineY = (pad.top + plotH).toFixed(1);
    return `
      <svg viewBox="0 0 ${width} ${height}" class="svg-chart" role="img" aria-label="出目統計ヒストグラム">
        <line x1="${pad.left}" y1="${baseLineY}" x2="${width - pad.right}" y2="${baseLineY}" stroke="rgba(212,168,83,0.28)" stroke-width="1"/>
        ${barsHtml}
        ${curveHtml}
      </svg>
    `;
  }

  /**
   * Gold & royal confetti particle animation on victory
   */
  class ConfettiRunner {
    constructor() {
      this.canvas = null;
      this.ctx = null;
      this.particles = [];
      this.rafId = null;
      this.running = false;
    }

    start(canvasEl, durationMs = 5500) {
      if (!canvasEl || typeof window === 'undefined') return;
      this.stop();
      this.canvas = canvasEl;
      this.ctx = canvasEl.getContext('2d');
      this.resize();

      const palette = ['#f0cd7e', '#d4a853', '#ef4444', '#3b82f6', '#22c55e', '#f8fafc', '#f59e0b'];
      this.particles = [];
      for (let i = 0; i < 140; i++) {
        this.particles.push({
          x: Math.random() * this.canvas.width,
          y: -20 - Math.random() * this.canvas.height * 0.6,
          vx: (Math.random() - 0.5) * 4.2,
          vy: 2.2 + Math.random() * 4.5,
          w: 6 + Math.random() * 7,
          h: 4 + Math.random() * 6,
          rot: Math.random() * Math.PI * 2,
          vrot: (Math.random() - 0.5) * 0.22,
          color: palette[i % palette.length]
        });
      }

      this.running = true;
      this.canvas.classList.add('active');
      const endAt = performance.now() + durationMs;

      const tick = (now) => {
        if (!this.running) return;
        const ctx = this.ctx;
        ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

        let alive = 0;
        for (const pt of this.particles) {
          pt.x += pt.vx;
          pt.y += pt.vy;
          pt.vy += 0.05;
          pt.rot += pt.vrot;
          if (pt.y < this.canvas.height + 30) alive++;

          ctx.save();
          ctx.translate(pt.x, pt.y);
          ctx.rotate(pt.rot);
          ctx.fillStyle = pt.color;
          ctx.fillRect(-pt.w / 2, -pt.h / 2, pt.w, pt.h);
          ctx.restore();
        }

        if (now < endAt && alive > 0) {
          this.rafId = requestAnimationFrame(tick);
        } else {
          this.stop();
        }
      };

      this.rafId = requestAnimationFrame(tick);
    }

    resize() {
      if (!this.canvas || typeof window === 'undefined') return;
      this.canvas.width = window.innerWidth;
      this.canvas.height = window.innerHeight;
    }

    stop() {
      this.running = false;
      if (this.rafId) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
      if (this.ctx && this.canvas) {
        this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
        this.canvas.classList.remove('active');
      }
    }
  }

  Kishitan.Charts = {
    renderVpChartSvg,
    renderDiceChartSvg,
    Confetti: new ConfettiRunner()
  };
})(typeof window !== 'undefined' ? window : globalThis);
