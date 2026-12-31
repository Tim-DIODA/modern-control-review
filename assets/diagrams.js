'use strict';

/* 控制理论交互图解：秩、极点、Lyapunov 方程都在浏览器内现场计算。 */
function createDiagrams(main, esc) {
  const route = id => '#/finals/diagrams?id=' + id;
  const shortName = { rank: '秩判据图解', pole: '极点配置图解', lyap: 'Lyapunov 图解' };
  let items = [];
  let active = null;
  let state = null;

  // ────────────────────────────── small linear algebra ──────────────────────────────
  const fmt = (n, digits = 2) => {
    if (Math.abs(n) < 1e-9) return '0';
    const p = 10 ** digits;
    const v = Math.round(n * p) / p;
    return String(v).replace('-', '−');
  };
  const mul = (A, B) => A.map(row => B[0].map((_, j) => row.reduce((s, v, k) => s + v * B[k][j], 0)));
  const mv = (A, v) => A.map(row => row.reduce((s, x, k) => s + x * v[k], 0));
  const matT = A => A[0].map((_, j) => A.map(row => row[j]));
  function rank(A) {
    const M = A.map(row => row.slice());
    let r = 0;
    for (let c = 0; c < M[0].length && r < M.length; c++) {
      let pivot = r;
      for (let i = r + 1; i < M.length; i++) if (Math.abs(M[i][c]) > Math.abs(M[pivot][c])) pivot = i;
      if (Math.abs(M[pivot][c]) < 1e-9) continue;
      [M[r], M[pivot]] = [M[pivot], M[r]];
      const div = M[r][c];
      for (let j = c; j < M[0].length; j++) M[r][j] /= div;
      for (let i = 0; i < M.length; i++) {
        if (i === r) continue;
        const factor = M[i][c];
        for (let j = c; j < M[0].length; j++) M[i][j] -= factor * M[r][j];
      }
      r++;
    }
    return r;
  }
  function solve3(M, b) {
    const A = M.map((row, i) => [...row, b[i]]);
    for (let c = 0; c < 3; c++) {
      let pivot = c;
      for (let i = c + 1; i < 3; i++) if (Math.abs(A[i][c]) > Math.abs(A[pivot][c])) pivot = i;
      if (Math.abs(A[pivot][c]) < 1e-9) return null;
      [A[c], A[pivot]] = [A[pivot], A[c]];
      const div = A[c][c];
      for (let j = c; j < 4; j++) A[c][j] /= div;
      for (let i = 0; i < 3; i++) {
        if (i === c) continue;
        const factor = A[i][c];
        for (let j = c; j < 4; j++) A[i][j] -= factor * A[c][j];
      }
    }
    return [A[0][3], A[1][3], A[2][3]];
  }
  function eigenvalues2(A) {
    const [[a, b], [c, d]] = A;
    const tr = a + d, det = a * d - b * c, disc = tr * tr - 4 * det;
    if (disc >= -1e-9) {
      const s = Math.sqrt(Math.max(0, disc));
      return [[(tr + s) / 2, 0], [(tr - s) / 2, 0]];
    }
    const s = Math.sqrt(-disc);
    return [[tr / 2, s / 2], [tr / 2, -s / 2]];
  }
  const eigText = eig => eig
    .map(([re, im]) => Math.abs(im) < 1e-9 ? fmt(re, 3) : `${fmt(re, 3)} ${im > 0 ? '+' : '−'} ${fmt(Math.abs(im), 3)}j`)
    .join('、');
  function matrixHtml(M, label = '') {
    const title = label ? `<caption>${esc(label)}</caption>` : '';
    const rows = M.map(row => `<tr>${row.map(v => `<td>${esc(Array.isArray(v) ? '[' + v.map(x => fmt(x, 3)).join(', ') + ']' : fmt(v, 3))}</td>`).join('')}</tr>`).join('');
    return `<table class="ctl-matrix">${title}<tbody>${rows}</tbody></table>`;
  }

  // ────────────────────────────── search / links ──────────────────────────────
  function links(filter) {
    return items.filter(filter).map(d =>
      `<a class="btn btn--outline btn--small" href="${route(d.id)}">${esc(shortName[d.id] || d.title)}</a>`).join('');
  }
  function search(add) {
    for (const d of items) {
      const fields = d.presets || [];
      add({
        type: 'finals', title: d.title, context: `交互图解 · 第 ${d.chapter} 章`,
        text: [d.intro, ...fields.map(p => `${p.name} ${p.memo || ''}`), d.plant ? `a0=${d.plant.a0}, a1=${d.plant.a1}` : ''].join(' '),
        route: route(d.id), weight: 18,
      });
    }
  }

  // ────────────────────────────── rank diagram ──────────────────────────────
  function rankHtml(d) {
    const i = state.preset;
    const p = d.presets[i];
    const A = p.A, B = p.B, C = p.C;
    const AB = mv(A, [B[0][0], B[1][0]]);
    const Qc = [[B[0][0], AB[0]], [B[1][0], AB[1]]];
    const CA = mul(C, A)[0];
    const Qo = [C[0], CA];
    const rc = rank(Qc), ro = rank(Qo);
    const presets = d.presets.map((item, index) =>
      `<button type="button" class="ctl-chip${index === i ? ' is-active' : ''}" data-ctl-preset="${index}" aria-pressed="${index === i}">${esc(item.name)}</button>`).join('');
    return `<p class="diagram-intro">${esc(d.intro)}</p>
      <div class="ctl-presets" role="group" aria-label="选择示例系统">${presets}</div>
      <div class="ctl-matrix-grid">
        <div class="ctl-card"><h3>被控系统</h3><div class="ctl-equations">
          ${matrixHtml(A, 'A')} ${matrixHtml(B, 'B')} ${matrixHtml(C, 'C')}
        </div><p class="ctl-muted">${esc(p.memo)}</p></div>
        <div class="ctl-card"><h3>能控性矩阵 Q<sub>c</sub> = [B &nbsp; AB]</h3>
          ${matrixHtml(Qc, 'Qc')}
          <p class="ctl-rank">rank(Q<sub>c</sub>) = <b>${rc}</b> / 2</p>
          <p class="ctl-verdict ${rc === 2 ? 'is-ok' : 'is-warn'}">${rc === 2 ? '完全可控' : '不完全可控'}</p>
        </div>
        <div class="ctl-card"><h3>能观性矩阵 Q<sub>o</sub> = [C; CA]</h3>
          ${matrixHtml(Qo, 'Qo')}
          <p class="ctl-rank">rank(Q<sub>o</sub>) = <b>${ro}</b> / 2</p>
          <p class="ctl-verdict ${ro === 2 ? 'is-ok' : 'is-warn'}">${ro === 2 ? '完全可观' : '不完全可观'}</p>
        </div>
        <div class="ctl-card ctl-card--note"><h3>怎么读</h3>
          <p class="ctl-muted">Q<sub>c</sub> 的列张成“输入能推动的状态方向”；Q<sub>o</sub> 的行张成“输出能看到的状态组合”。秩小于 2 时，有一个状态方向既推不动或看不见。</p>
          <p class="ctl-muted">切换示例时注意：只改变 C 或 B，就可能让同一个 A 从“不可观/不可控”变成“完全可观/可控”。</p>
        </div>
      </div>`;
  }

  // ────────────────────────────── pole diagram ──────────────────────────────
  function roots(B, C) {
    const disc = B * B - 4 * C;
    if (disc >= -1e-9) {
      const s = Math.sqrt(Math.max(0, disc));
      return [[(-B + s) / 2, 0], [(-B - s) / 2, 0]];
    }
    const s = Math.sqrt(-disc);
    return [[-B / 2, s / 2], [-B / 2, -s / 2]];
  }
  function poleSvg(k) {
    const W = 400, H = 270, left = 36, right = 378, top = 22, bottom = 242;
    const B = active.plant.a1 + k[1], C = active.plant.a0 + k[0];
    const ps = roots(B, C);
    const reMin = Math.min(-5, Math.floor(Math.min(...ps.map(p => p[0])) - 0.5));
    const reMax = Math.max(1, Math.ceil(Math.max(...ps.map(p => p[0])) + 0.5));
    const imMax = Math.max(3, Math.ceil(Math.abs(ps[0][1]) + 0.5)), imMin = -imMax;
    const x = re => left + (re - reMin) / (reMax - reMin) * (right - left);
    const y = im => top + (imMax - im) / (imMax - imMin) * (bottom - top);
    const grid = [];
    for (let re = reMin; re <= reMax; re++) grid.push(`<line x1="${x(re)}" y1="${top}" x2="${x(re)}" y2="${bottom}" class="ctl-grid-line${re === 0 ? ' is-axis' : ''}"/>`);
    for (let im = imMin; im <= imMax; im++) grid.push(`<line x1="${left}" y1="${y(im)}" x2="${right}" y2="${y(im)}" class="ctl-grid-line${im === 0 ? ' is-axis' : ''}"/>`);
    const repeated = B * B === 4 * C;
    const dots = ps.map(([re, im]) => `<circle cx="${x(re)}" cy="${y(im)}" r="6" class="ctl-pole-dot"/>`).join('');
    const labels = (repeated ? ps.slice(0, 1) : ps).map(([re, im], i) => `<text x="${x(re) + 10}" y="${y(im) - 9}" class="ctl-pole-label">${repeated ? 's₁=s₂' : 's' + (i + 1)}</text>`).join('');
    return `<svg viewBox="0 0 ${W} ${H}" class="pole-svg" role="img" aria-label="闭环极点在复平面上的位置">
      <rect x="${left}" y="${top}" width="${right - left}" height="${bottom - top}" class="ctl-plot-bg"/>
      <rect x="${left}" y="${top}" width="${x(0) - left}" height="${bottom - top}" class="ctl-stable-bg"/>
      ${grid.join('')}
      <text x="${left + 8}" y="${top + 20}" class="ctl-zone-label">左半平面 · 稳定</text>
      <text x="${right - 22}" y="${y(0) - 8}" class="ctl-axis-label">Re</text>
      <text x="${x(0) + 8}" y="${top + 12}" class="ctl-axis-label">Im</text>
      ${dots}${labels}
    </svg>`;
  }
  function poleResult(d, k) {
    const a0 = d.plant.a0, a1 = d.plant.a1;
    const B = a1 + k[1], C = a0 + k[0];
    const ps = roots(B, C);
    const stable = ps.every(([re]) => re < -1e-9);
    const boundary = !stable && ps.every(([re]) => re <= 0) && (B !== 0 || C !== 0);
    const polynomial = 's²' + (B ? (B < 0 ? ' − ' : ' + ') + fmt(Math.abs(B), 2) + 's' : '')
      + (C ? (C < 0 ? ' − ' : ' + ') + fmt(Math.abs(C), 2) : '');
    return `<div class="ctlr-readout">
        <p class="ctl-kicker">当前增益 K = [${fmt(k[0], 2)}, ${fmt(k[1], 2)}]</p>
        <p class="ctl-big">${polynomial}</p>
        <p class="ctl-poles">闭环极点：s = ${esc(eigText(ps))}</p>
        <p class="ctl-verdict ${stable ? 'is-ok' : boundary ? 'is-warn' : 'is-bad'}">${stable ? '两个极点都在左半平面：渐近稳定' : boundary ? '虚轴极点均为单根：稳定但非渐近稳定' : '${B === 0 && C === 0 ? "零点处二重极点形成二阶约当块" : "存在右半平面极点"}：不稳定'}</p>
        <p class="ctl-muted">期望多项式比较：s²+(a₁+k₂)s+(a₀+k₁)。当前 a₀=${fmt(a0)}, a₁=${fmt(a1)}。</p>
      </div>`;
  }
  function updatePole() {
    const root = main.querySelector('.diagram');
    if (!root || !active || active.kind !== 'pole') return;
    const k = state.k;
    const map = root.querySelector('[data-pole-map]');
    if (map) map.innerHTML = poleSvg(k);
    const result = root.querySelector('[data-pole-result]');
    if (result) result.innerHTML = poleResult(active, k);
    const o1 = root.querySelector('[data-out-k1]'), o2 = root.querySelector('[data-out-k2]');
    if (o1) o1.textContent = fmt(k[0], 2);
    if (o2) o2.textContent = fmt(k[1], 2);
  }
  function poleHtml(d) {
    const k = state.k;
    const i = state.preset;
    const presets = d.presets.map((item, index) =>
      `<button type="button" class="ctl-chip${index === i ? ' is-active' : ''}" data-ctl-preset="${index}" aria-pressed="${index === i}">${esc(item.name)}</button>`).join('');
    return `<p class="diagram-intro">${esc(d.intro)}</p>
      <div class="ctl-presets" role="group" aria-label="选择极点配置方案">${presets}</div>
      <div class="pole-layout">
        <div class="ctl-card">
          <h3>复平面上的极点</h3>
          <div class="pole-map" data-pole-map>${poleSvg(k)}</div>
          <p class="ctl-muted">实轴向左表示衰减更快；虚部的绝对值表示振荡角频率。两个极点越靠左，理论响应越快，但增益通常也越大。</p>
        </div>
        <div class="ctl-card">
          <h3>拖动增益，看极点移动</h3>
          <label class="ctl-slider"><span>k₁ <output data-out-k1>${fmt(k[0], 2)}</output></span><input type="range" data-pole-k="0" min="${d.ranges.k1[0]}" max="${d.ranges.k1[1]}" step="0.5" value="${k[0]}"></label>
          <label class="ctl-slider"><span>k₂ <output data-out-k2>${fmt(k[1], 2)}</output></span><input type="range" data-pole-k="1" min="${d.ranges.k2[0]}" max="${d.ranges.k2[1]}" step="0.5" value="${k[1]}"></label>
          <p class="ctl-muted">这里只移动两个实数增益；闭环矩阵 A−bK = [[0,1],[−(a₀+k₁),−(a₁+k₂)]]。</p>
          <div class="pole-result" data-pole-result>${poleResult(d, k)}</div>
        </div>
      </div>`;
  }

  // ────────────────────────────── Lyapunov diagram ──────────────────────────────
  function lyapHtml(d) {
    const i = state.preset;
    const p = d.presets[i];
    const A = p.A;
    const [[a, b], [c, d2]] = A;
    const M = [[2 * a, 2 * c, 0], [b, a + d2, c], [0, 2 * b, 2 * d2]];
    const solved = solve3(M, [-1, 0, -1]);
    const eig = eigenvalues2(A);
    const presets = d.presets.map((item, index) =>
      `<button type="button" class="ctl-chip${index === i ? ' is-active' : ''}" data-ctl-preset="${index}" aria-pressed="${index === i}">${esc(item.name)}</button>`).join('');
    let matrix, verdict, detail;
    if (!solved) {
      matrix = '<p class="ctl-unsolved">方程奇异：取 Q=I 时没有唯一解。</p>';
      verdict = '原点稳定但非渐近稳定。';
      detail = '此例要求 −2p₁₂=−1 且 2p₁₂=−1，方程无解。特征值为 ±j，能量 x₁²+x₂² 恒定。';
    } else {
      const [p11, p12, p22] = solved;
      const det = p11 * p22 - p12 * p12;
      const pd = p11 > 1e-9 && det > 1e-9;
      matrix = matrixHtml([[p11, p12], [p12, p22]], 'P') + `<p class="ctl-rank">Δ₁ = ${fmt(p11, 3)}，Δ₂ = ${fmt(det, 3)}</p>`;
      if (pd) {
        verdict = 'P 正定：A 的所有特征值具有负实部，原点渐近稳定。';
        detail = 'V(x)=xᵀPx 正定，V̇(x)=−xᵀQx=−(x₁²+x₂²) 负定，满足 Lyapunov 渐近稳定定理。';
      } else {
        verdict = 'P 不定：存在正实部特征值，原点不稳定。';
        detail = 'V̇=−x₁²−x₂² 仍为负定，但 V 在部分方向取负值。沿不稳定模态，V 从负值继续下降。';
      }
    }
    return `<p class="diagram-intro">${esc(d.intro)}</p>
      <div class="ctl-presets" role="group" aria-label="选择系统矩阵">${presets}</div>
      <div class="ctl-matrix-grid">
        <div class="ctl-card"><h3>系统矩阵 A 与特征值</h3>${matrixHtml(A, 'A')}
          <p class="ctl-poles">eig(A) = ${esc(eigText(eig))}</p>
          <p class="ctl-muted">${esc(p.memo)}</p></div>
        <div class="ctl-card"><h3>取 Q=I，解 AᵀP+PA=−Q</h3>${matrix}
          <p class="ctl-muted">P 必须对称；这里直接求解 p、q、r 三个未知量。</p></div>
        <div class="ctl-card ctl-card--note"><h3>结论</h3>
          <p class="ctl-verdict ${solved && solved[0] > 1e-9 && solved[0] * solved[2] - solved[1] * solved[1] > 1e-9 ? 'is-ok' : 'is-warn'}">${esc(verdict)}</p>
          <p class="ctl-muted">${esc(detail)}</p>
          <p class="ctl-muted">若取 V=xᵀPx，则 V̇=xᵀ(AᵀP+PA)x。注意：Q 必须正定；本题固定 Q=I。</p>
        </div>
      </div>`;
  }

  // ────────────────────────────── shell / router ──────────────────────────────
  function html(d) {
    const nav = items.map(item =>
      `<a href="${route(item.id)}" ${item === d ? 'aria-current="page"' : ''}>${esc(shortName[item.id] || item.title)}</a>`).join('');
    const body = d.kind === 'rank' ? rankHtml(d) : d.kind === 'pole' ? poleHtml(d) : lyapHtml(d);
    const sourceLink = d.kind === 'rank' ? '#/chapter/4' : d.kind === 'pole' ? '#/chapter/6' : '#/chapter/5';
    return `<section class="diagram final-panel">
      <nav class="diagram-nav" aria-label="选择图解">${nav}</nav>
      <div class="final-title"><h1>${esc(d.title)}</h1><span class="ctl-tag">交互图解</span></div>
      ${body}
      <div class="diagram-foot">
        <a href="${sourceLink}">回到第 ${d.chapter} 章笔记 ↗</a>
        <a href="#/finals/topic?id=${d.topic}">回看考点 ↗</a>
      </div>
    </section>`;
  }
  function redraw() {
    const root = main.querySelector('.diagram');
    if (root && active) root.outerHTML = html(active);
  }
  function render(id) {
    const d = items.find(item => item.id === id) || items[0];
    if (!state || state.id !== d.id) {
      state = { id: d.id, preset: 0, k: d.kind === 'pole' ? [...d.presets[0].k] : [0, 0] };
    }
    active = d;
    return html(d);
  }

  main.addEventListener('click', event => {
    const btn = event.target.closest('.diagram [data-ctl-preset]');
    if (!btn || !active) return;
    const index = Number(btn.dataset.ctlPreset);
    state.preset = index;
    if (active.kind === 'pole') state.k = [...active.presets[index].k];
    redraw();
  });
  main.addEventListener('input', event => {
    const slider = event.target.closest('[data-pole-k]');
    if (!slider || !active || active.kind !== 'pole') return;
    state.k[Number(slider.dataset.poleK)] = Number(slider.value);
    updatePole();
  });

  return {
    open: data => { items = data || []; active = null; state = null; },
    close: () => { items = []; active = null; state = null; },
    render, search, links,
    afterRender: () => {},
  };
}
