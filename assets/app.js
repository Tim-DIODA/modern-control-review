/* 状态空间研习室 · 自动控制原理下
 * 所有内容都来自 vault/vault.json。解锁之前，页面里没有章节、题目或公式明文。
 */
(() => {
  'use strict';

  const VAULT_URL = './vault/vault.json';
  const LS_PROGRESS = 'state-space-review.progress.v1';
  const LS_LAST = 'state-space-review.last.v1';
  const IDLE_MS = 30 * 60 * 1000;
  const enc = new TextEncoder();
  const dec = new TextDecoder();

  const state = {
    key: null,
    vault: null,
    progress: loadProgress(),
    last: loadLast(),
    searchIndex: [],
    searchType: 'all',
    resourceFilter: 'all',
    searchResults: [],
    searchActive: 0,
    searchBuilt: false,
    lockBusy: false,
    lockFailures: 0,
    lastActivity: Date.now(),
    scrollObserver: null,
  };

  const els = {
    lockScreen: document.getElementById('lock-screen'),
    appShell: document.getElementById('app-shell'),
    unlockForm: document.getElementById('unlock-form'),
    passphrase: document.getElementById('passphrase'),
    togglePass: document.getElementById('toggle-pass'),
    unlockBtn: document.getElementById('unlock-btn'),
    unlockError: document.getElementById('unlock-error'),
    lockStatus: document.getElementById('lock-status'),
    main: document.getElementById('main'),
    crumb: document.getElementById('crumb-current'),
    navLinks: Array.from(document.querySelectorAll('.nav-link')),
    sidebar: document.getElementById('sidebar'),
    sidebarBackdrop: document.getElementById('sidebar-backdrop'),
    sidebarClose: document.getElementById('sidebar-close'),
    menuBtn: document.getElementById('menu-btn'),
    lockBtn: document.getElementById('lock-btn'),
    searchOpen: document.getElementById('search-open'),
    searchDialog: document.getElementById('search-dialog'),
    searchInput: document.getElementById('search-input'),
    searchClose: document.getElementById('search-close'),
    searchFilters: document.getElementById('search-filters'),
    searchMeta: document.getElementById('search-meta'),
    searchResults: document.getElementById('search-results'),
    sideCount: document.getElementById('side-progress-count'),
    sideBar: document.getElementById('side-progress-bar'),
    sideNote: document.getElementById('side-progress-note'),
    navFormulaCount: document.getElementById('nav-formula-count'),
    navResourceCount: document.getElementById('nav-resource-count'),
    toast: document.getElementById('toast'),
  };

  let toastTimer = null;
  let searchTimer = null;

  // ────────────────────────────── Storage & misc ──────────────────────────────
  function loadProgress() {
    try {
      const raw = JSON.parse(localStorage.getItem(LS_PROGRESS) || '{}');
      return raw && typeof raw === 'object' ? raw : {};
    } catch (_) { return {}; }
  }
  function saveProgress() {
    try { localStorage.setItem(LS_PROGRESS, JSON.stringify(state.progress)); } catch (_) { /* ignore */ }
  }
  function loadLast() {
    try {
      const raw = JSON.parse(localStorage.getItem(LS_LAST) || 'null');
      return raw && typeof raw === 'object' ? raw : null;
    } catch (_) { return null; }
  }
  function saveLast(value) {
    state.last = value;
    try { localStorage.setItem(LS_LAST, JSON.stringify(value)); } catch (_) { /* ignore */ }
  }
  function isDone(id) { return Boolean(state.progress[id] && state.progress[id].done); }
  function recordVisit(hash) {
    saveLast({ hash, at: Date.now() });
  }

  function esc(value) {
    return String(value).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }
  function escapeRegExp(value) { return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function formatBytes(bytes) {
    if (!Number.isFinite(bytes)) return '—';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  }
  function pad2(n) { return String(n).padStart(2, '0'); }
  function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }
  function iconArrow() { return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>'; }
  function iconChevron() { return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>'; }
  function iconCheck() { return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>'; }

  function showToast(message, isError = false) {
    els.toast.textContent = message;
    els.toast.classList.toggle('is-error', Boolean(isError));
    els.toast.classList.add('is-show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.remove('is-show'), 3200);
  }

  // ────────────────────────────── Crypto / unlock ──────────────────────────────
  function b64ToBytes(b64) {
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  async function openVault(passphrase, envelope) {
    const salt = b64ToBytes(envelope.kdf.salt);
    const baseKey = await crypto.subtle.importKey(
      'raw', enc.encode(passphrase.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']
    );
    const key = await crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt, iterations: envelope.kdf.iterations, hash: envelope.kdf.hash },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['decrypt']
    );
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: b64ToBytes(envelope.cipher.iv) },
      key,
      b64ToBytes(envelope.payload)
    );
    return { key, bytes: new Uint8Array(plain) };
  }

  async function decryptResource(resource) {
    if (!state.key) throw new Error('locked');
    const response = await fetch(new URL(`./${resource.file}`, document.baseURI), { cache: 'no-store' });
    if (!response.ok) throw new Error('download');
    const cipher = await response.arrayBuffer();
    try {
      return await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: b64ToBytes(resource.iv) },
        state.key,
        cipher
      );
    } catch (_) {
      throw new Error('decrypt');
    }
  }

  function setLockError(message) {
    if (!message) {
      els.unlockError.hidden = true;
      els.unlockError.textContent = '';
      return;
    }
    els.unlockError.textContent = message;
    els.unlockError.hidden = false;
  }

  function setUnlockBusy(busy, label) {
    state.lockBusy = busy;
    els.unlockBtn.disabled = busy;
    els.unlockBtn.querySelector('.btn-label').textContent = busy ? (label || '正在解密') : '解锁复习库';
    els.passphrase.disabled = busy;
    els.togglePass.disabled = busy;
  }

  async function handleUnlock(event) {
    event.preventDefault();
    if (state.lockBusy) return;
    let unlocked = false;
    const pass = els.passphrase.value.trim();
    setLockError('');
    if (!pass) {
      setLockError('请先输入访问口令。');
      els.passphrase.focus();
      return;
    }
    if (!window.crypto || !window.crypto.subtle) {
      setLockError('当前页面不是安全上下文，浏览器没有提供解密 API。请使用 HTTPS 或 localhost 打开。');
      return;
    }
    setUnlockBusy(true, '正在解密');
    try {
      const response = await fetch(VAULT_URL, { cache: 'no-store' });
      if (!response.ok) throw new Error('network');
      const envelope = await response.json();
      if (!envelope || !envelope.kdf || !envelope.cipher || !envelope.payload) throw new Error('format');
      const opened = await openVault(pass, envelope);
      const payload = JSON.parse(dec.decode(opened.bytes));
      if (!payload || !payload.meta || !Array.isArray(payload.chapters)) throw new Error('payload');
      state.key = opened.key;
      state.vault = payload;
      state.progress = loadProgress();
      finals.open();
      state.last = loadLast();
      state.searchIndex = [];
      state.searchBuilt = false;
      state.lockFailures = 0;
      state.lastActivity = Date.now();
      els.passphrase.value = '';
      unlocked = true;
      showApp();
      updateSidebarProgress();
      if (!location.hash || location.hash === '#') history.replaceState(null, '', '#/');
      handleRoute();
      els.main.focus({ preventScroll: true });
    } catch (err) {
      state.lockFailures += 1;
      const isFormat = err && ['network', 'format', 'payload'].includes(err.message);
      setLockError(isFormat
        ? '无法读取加密资料包。请检查网络或文件是否完整后重试。'
        : '口令不正确，或资料包无法通过完整性校验。请再试一次。');
      if (state.lockFailures >= 2) await sleep(Math.min(1800, state.lockFailures * 350));
    } finally {
      setUnlockBusy(false);
      if (!unlocked) els.passphrase.focus();
    }
  }

  function showApp() {
    els.lockScreen.hidden = true;
    els.appShell.hidden = false;
    setLockError('');
    document.title = '学习总览 · 状态空间研习室';
  }

  function lockApp(reason) {
    if (!state.vault) return;
    else if (els.searchDialog.open) els.searchDialog.close();
    closeSidebar();
    if (state.scrollObserver) { state.scrollObserver.disconnect(); state.scrollObserver = null; }
    state.key = null;
    finals.close();
    state.vault = null;
    state.searchIndex = [];
    state.searchBuilt = false;
    state.searchResults = [];
    state.searchType = 'all';
    els.searchInput.value = '';
    els.searchResults.replaceChildren();
    els.searchFilters.replaceChildren();
    els.searchMeta.textContent = '输入关键词开始搜索';
    els.toast.textContent = '';
    els.toast.classList.remove('is-show');
    state.lastActivity = Date.now();
    els.main.querySelector('.slide-reader')?.close();
    els.main.innerHTML = '';
    els.appShell.hidden = true;
    els.lockScreen.hidden = false;
    els.passphrase.value = '';
    els.lockStatus.lastChild.textContent = ' 已锁定';
    history.replaceState(null, '', '#/');
    document.title = '状态空间研习室 · 自动控制原理下';
    window.scrollTo(0, 0);
    if (reason === 'idle') showToast('已因 30 分钟无操作自动上锁。');
    if (window.matchMedia('(pointer:fine)').matches) els.passphrase.focus();
  }

  // ────────────────────────────── Markdown + C highlighting ──────────────────────────────
  function inlineMd(text) {
    let s = esc(text);
    const codes = [];
    s = s.replace(/`([^`]+)`/g, (_, code) => {
      codes.push(code);
      return `\u0000${codes.length - 1}\u0000`;
    });
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/(^|[\s（(])\*([^*\n]+)\*(?=$|[\s）),，。；;:])/g, '$1<em>$2</em>');
    s = s.replace(/\u0000(\d+)\u0000/g, (_, n) => `<code>${codes[Number(n)]}</code>`);
    return s;
  }

  function mdToHtml(md) {
    const lines = String(md).replace(/\r\n/g, '\n').split('\n');
    const out = [];
    let para = [];
    let listType = null;
    let listItems = [];
    let inCode = false;
    let codeLines = [];
    function flushPara() {
      if (para.length) { out.push(`<p>${inlineMd(para.join(' '))}</p>`); para = []; }
    }
    function flushList() {
      if (listItems.length) {
        out.push(`<${listType}>${listItems.map((item) => `<li>${inlineMd(item)}</li>`).join('')}</${listType}>`);
        listItems = []; listType = null;
      }
    }
    function isTableRow(line) { return /^\s*\|.*\|\s*$/.test(line); }
    function isTableSep(line) { return /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)+\|?\s*$/.test(line); }
    function cells(line) {
      return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim());
    }

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const trimmed = line.trim();

      if (inCode) {
        if (/^```/.test(trimmed)) {
          out.push(`<pre class="code-block"><code>${esc(codeLines.join('\n'))}</code></pre>`);
          inCode = false; codeLines = [];
        } else {
          codeLines.push(line);
        }
        continue;
      }

      if (/^```/.test(trimmed)) {
        flushPara(); flushList(); inCode = true; codeLines = [];
        continue;
      }
      if (!trimmed) { flushPara(); flushList(); continue; }

      if (isTableRow(line) && i + 1 < lines.length && isTableSep(lines[i + 1])) {
        flushPara(); flushList();
        const header = cells(line);
        i += 1;
        const rows = [];
        while (i + 1 < lines.length && isTableRow(lines[i + 1])) rows.push(cells(lines[++i]));
        out.push(`<div class="table-wrap"><table><thead><tr>${header.map((c) => `<th>${inlineMd(c)}</th>`).join('')}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((c) => `<td>${inlineMd(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
        continue;
      }

      if (/^>\s?/.test(line)) {
        flushPara(); flushList();
        const quotes = [];
        while (i < lines.length && /^>\s?/.test(lines[i])) {
          quotes.push(lines[i].replace(/^>\s?/, ''));
          i++;
        }
        i--;
        out.push(`<blockquote><p>${inlineMd(quotes.join(' '))}</p></blockquote>`);
        continue;
      }

      const ulMatch = line.match(/^\s*[-*]\s+(.*)$/);
      const olMatch = line.match(/^\s*\d+\.\s+(.*)$/);
      if (ulMatch || olMatch) {
        flushPara();
        const nextType = ulMatch ? 'ul' : 'ol';
        if (listType && listType !== nextType) flushList();
        listType = nextType;
        listItems.push((ulMatch || olMatch)[1]);
        continue;
      }
      if (listType) flushList();
      para.push(line);
    }
    if (inCode) out.push(`<pre class="code-block"><code>${esc(codeLines.join('\n'))}</code></pre>`);
    flushPara(); flushList();
    return out.join('\n');
  }

  function plainMd(md) {
    return String(md)
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/`([^`]*)`/g, '$1')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/^\s*[-*]\s+/gm, ' ')
      .replace(/^\s*\d+\.\s+/gm, ' ')
      .replace(/^\s*>\s?/gm, ' ')
      .replace(/\|/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  // ────────────────────────────── Small view helpers ──────────────────────────────
  function groupById(id) { return state.vault.meta.groups.find((g) => g.id === id); }
  function chapterByNum(num) { return state.vault.chapters.find((c) => c.num === Number(num)); }
  function resourceById(id) { return state.vault.resources.find((r) => r.id === id); }
  function groupDone(groupId) {
    const group = groupById(groupId);
    const all = state.vault.chapters.filter((c) => c.group === groupId);
    return { done: all.filter((c) => isDone(c.id)).length, total: all.length, group };
  }

  function updateSidebarProgress() {
    const total = state.vault.chapters.length;
    const done = state.vault.chapters.filter((c) => isDone(c.id)).length;
    const pct = total ? Math.round((done / total) * 100) : 0;
    els.sideCount.textContent = `${done} / ${total}`;
    els.sideBar.style.width = `${pct}%`;
    els.sideNote.textContent = done === total ? '全部学完，给自己一点掌声。' : '只保存在当前浏览器';
    els.navFormulaCount.textContent = String(state.vault.meta.stats.formulas ?? state.vault.formulas.length);
    els.navResourceCount.textContent = String(state.vault.meta.stats.resources ?? state.vault.resources.length);
  }

  function setActiveNav(name) {
    for (const link of els.navLinks) {
      const active = link.dataset.nav === name;
      link.classList.toggle('is-active', active);
      if (active) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current');
    }
  }

  function setChrome(activeNav, crumb, title) {
    setActiveNav(activeNav);
    els.crumb.textContent = crumb;
    document.title = `${title} · 状态空间研习室`;
  }

  function labelForHash(hash) {
    const match = String(hash).match(/^#\/chapter\/(\d+)/);
    if (match) {
      const ch = chapterByNum(match[1]);
      if (ch) return `第 ${ch.num} 章 · ${ch.title}`;
    }
    return '';
  }
  function lastTarget() {
    const last = state.last;
    if (last && typeof last.hash === 'string' && /^#\/chapter\/\d+(\?|$)/.test(last.hash)) {
      const label = labelForHash(last.hash);
      if (label) return { hash: last.hash, label, at: last.at };
    }
    return null;
  }
  function recommendedTarget() {
    const last = lastTarget();
    if (last) return last;
    const first = state.vault.chapters.find((c) => !isDone(c.id)) || state.vault.chapters[0];
    return { hash: `#/chapter/${first.num}`, label: `第 ${first.num} 章 · ${first.title}` };
  }
  function chapterStatus(ch) {
    if (isDone(ch.id)) return '已学完';
    const last = lastTarget();
    if (last && last.hash.startsWith(`#/chapter/${ch.num}`)) return '上次停留';
    return '未开始';
  }

  // ────────────────────────────── Dashboard ──────────────────────────────
  function greeting() {
    const h = new Date().getHours();
    if (h < 5) return '夜深了';
    if (h < 11) return '早上好';
    if (h < 14) return '中午好';
    if (h < 18) return '下午好';
    return '晚上好';
  }

  function pathCardHtml(group) {
    const { done, total } = groupDone(group.id);
    const pct = total ? Math.round((done / total) * 100) : 0;
    return `<a class="path-card" href="#/chapters/${esc(group.id)}">
      <div class="path-card__top"><span class="path-index">${esc(group.index)}</span><span class="path-card__range">${esc(group.range)}</span></div>
      <h3>${esc(group.name)}</h3>
      <p>${esc(group.desc)}</p>
      <div class="path-card__foot">
        <span class="path-progress"><span style="--p:${pct}%"></span>${done} / ${total}</span>
        <span class="path-card__arrow">↗</span>
      </div>
    </a>`;
  }

  function renderDashboard() {
    const meta = state.vault.meta;
    const chapters = state.vault.chapters;
    const total = chapters.length;
    const done = chapters.filter((c) => isDone(c.id)).length;
    const pct = total ? done / total : 0;
    const radius = 66;
    const circumference = 2 * Math.PI * radius;
    const offset = circumference * (1 - pct);
    const last = lastTarget();
    const targetHash = last ? last.hash : '#/chapter/1';
    const targetLabel = last ? last.label : `第 1 章 · ${chapters[0].title}`;
    const dateLabel = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' }).format(new Date());
    return `<div class="page">
      <section class="dash-hero">
        <div class="dash-hero__copy">
          <p class="eyebrow eyebrow--light">STUDY DESK <span>/</span> ${esc(dateLabel)}</p>
          <h1>${esc(greeting())}，${esc(meta.owner)}。<br><em>从状态空间出发。</em></h1>
          <p class="dash-hero__lede">${esc(state.vault.finals.schedule)} · ${esc(state.vault.finals.location)} · 先建模，再做判据与设计。</p>
          <div class="hero-actions">
            <a class="btn btn--lime" href="#/finals">期末复习中心 ${iconArrow()}</a>
            <a class="btn btn--ghost" href="#/finals/practice">分题型练习</a>
            <a class="btn btn--ghost" href="#/finals/diagrams">交互图解</a>
          </div>
        </div>
        <div class="dash-hero__progress">
          <div class="progress-ring" role="img" aria-label="已学完 ${done} / ${total} 章">
            <svg viewBox="0 0 160 160" aria-hidden="true">
              <circle class="ring-base" cx="80" cy="80" r="${radius}"></circle>
              <circle class="ring-value" cx="80" cy="80" r="${radius}" stroke-dasharray="${circumference} ${circumference}" stroke-dashoffset="${offset}"></circle>
            </svg>
            <div class="progress-ring__center"><strong>${done}</strong><span>/ ${total} CHAPTERS</span></div>
          </div>
          <div class="progress-caption"><strong>${esc(targetLabel)}</strong><span>本机已学完 ${done} 章 · 共 ${total} 章</span></div>
        </div>
      </section>

      ${finals.dashboard()}
      <div class="dashboard-grid">
        <div>
          <div class="section-head">
            <div><span class="section-label">LEARNING PATH</span><h2>课程进度</h2></div>
            <a class="text-link" href="#/chapters">全部 ${total} 章 ${iconArrow()}</a>
          </div>
          <div class="path-grid">
            ${meta.groups.map(pathCardHtml).join('')}
          </div>

          <div class="section-head">
            <div><span class="section-label">NEXT UP</span><h2>接着上次，往下读</h2></div>
            <span class="chip chip--green">本机进度</span>
          </div>
          <a class="pager-link" href="${esc(targetHash)}" style="flex-direction:row;align-items:center;justify-content:space-between;">
            <span><small>继续阅读</small><strong>${esc(targetLabel)}</strong></span>
            <span class="text-link">打开 ${iconArrow()}</span>
          </a>
        </div>

        <aside class="dash-side">
          <div class="side-card side-card--project">
            <span class="chip chip--dark">REVIEW MAP</span>
            <h3>六个章节，一条主线</h3>
            <p>建模 → 坐标 → 求解 → 结构 → 稳定 → 综合。每章都有速览、关键词、避坑、课件原页与章节练习。</p>
            <div class="matrix-pattern" aria-hidden="true"><span>01</span><span>02</span><span>03</span><span>04</span><span>05</span><span>06</span></div>
            <a class="text-link" href="#/chapters">打开课程章节 ${iconArrow()}</a>
          </div>
          <div class="side-card side-card--plain">
            <h4>快捷入口</h4>
            <div class="quick-links">
              <a href="#/chapters">课程章节 <span>${chapters.length} 章</span></a>
              <a href="#/formulas">公式速查 <span>${state.vault.formulas.length} 张卡</span></a>
              <a href="#/resources">资料匣 <span>${state.vault.resources.length} 份资料</span></a>
            </div>
          </div>
          <div class="side-card side-quote">
            <p>“先问资格，再谈设计。”</p>
            <small>能控性决定 K，能观性决定 H。</small>
          </div>
        </aside>
      </div>
    </div>`;
  }

  // ────────────────────────────── Chapters index ──────────────────────────────
  function chapterCardHtml(ch) {
    const done = isDone(ch.id);
    const status = chapterStatus(ch);
    return `<a class="chapter-card ${done ? 'is-done' : ''}" href="#/chapter/${ch.num}" data-num="${pad2(ch.num)}">
      <div class="chapter-card__top">
        <span class="chapter-card__no">CHAPTER ${pad2(ch.num)}</span>
        <span class="chapter-card__status"><i></i>${esc(status)}</span>
      </div>
      <h3>${esc(ch.title)}</h3>
      <p>${esc(ch.short)}</p>
      <div class="chapter-card__foot">
        <span>约 ${ch.minutes} 分钟</span><span class="dot"></span><span>${ch.slides.length} 页课件</span>
        <span class="go">↗</span>
      </div>
    </a>`;
  }

  function renderChapters(groupFilter) {
    const groups = state.vault.meta.groups;
    const filter = groups.some((g) => g.id === groupFilter) ? groupFilter : null;
    const chapters = state.vault.chapters;
    const tabs = [
      `<a class="filter-tab ${!filter ? 'is-active' : ''}" href="#/chapters">全部 <span>${chapters.length}</span></a>`,
      ...groups.map((g) => {
        const count = chapters.filter((c) => c.group === g.id).length;
        return `<a class="filter-tab ${filter === g.id ? 'is-active' : ''}" href="#/chapters/${esc(g.id)}">${esc(g.short)} <span>${count}</span></a>`;
      }),
    ].join('');
    const visible = filter ? groups.filter((g) => g.id === filter) : groups;
    return `<div class="page">
      <header class="page-head">
        <div>
          <p class="eyebrow">CURRICULUM <span>/</span> ${chapters.length} CHAPTERS</p>
          <h1><em>${chapters.length}</em> 章，一条完整的学习路径</h1>
          <p>从状态空间建模到状态反馈与观测器，每章都有一页速览、关键概念、避坑提示、课件原页和章节练习。按自己的节奏读，进度只留在这个浏览器。</p>
        </div>
        <span class="chip chip--lime">${chapters.filter((c) => isDone(c.id)).length} / ${chapters.length} 已学完</span>
      </header>
      <nav class="filter-tabs" aria-label="按阶段筛选">${tabs}</nav>
      ${visible.map((group) => `<section class="chapter-group" id="group-${esc(group.id)}">
        <div class="group-head">
          <span class="group-head__index">${esc(group.index)}</span>
          <div class="group-head__text"><h2>${esc(group.name)}</h2><p>${esc(group.desc)}</p></div>
          <span class="group-head__range">${esc(group.range)}</span>
        </div>
        <div class="chapter-grid">${chapters.filter((c) => c.group === group.id).map(chapterCardHtml).join('')}</div>
      </section>`).join('')}
      <div class="project-footer-card">
        <div><h3>读完章节，回到题里用一遍。</h3><p>${state.vault.finals.topics.length} 个专题、${state.vault.finals.questions.length} 道练习和一套 ${state.vault.finals.mockTotal} 分模拟卷，把“看懂”变成“会做”。</p></div>
        <div class="project-footer-card__actions"><a class="btn btn--lime" href="#/finals">进入期末复习中心 ${iconArrow()}</a></div>
      </div>
    </div>`;
  }

  // ────────────────────────────── Chapter detail ──────────────────────────────
  function slideButton(deck, page, label) {
    return `<button type="button" class="slide-item" data-deck="${esc(deck)}" data-page="${page}">${esc(label)}</button>`;
  }

  function renderProseSlides(slides) {
    const decks = new Map();
    for (const slide of slides) {
      if (!decks.has(slide.deck)) decks.set(slide.deck, []);
      decks.get(slide.deck).push(slide);
    }
    return [...decks.values()].map(pages => `<details class="slide-list">
      <summary>${esc(pages[0].deckTitle)} <span>${pages.length} 页</span></summary>
      <div class="page-grid">${pages.map(s => slideButton(s.deck, s.source_n, s.source_n)).join('')}</div>
    </details>`).join('');
  }

  function openSlide(deck, page) {
    const preview = state.vault.previews[deck];
    const slides = state.vault.chapters.flatMap(ch => ch.slides).filter(s => s.deck === deck);
    if (!preview || !slides[page - 1]) return;
    const dialog = document.createElement('dialog');
    dialog.className = 'slide-reader';
    dialog.setAttribute('aria-labelledby', 'slide-heading');
    dialog.innerHTML = `<header><h2 id="slide-heading">${esc(preview.title)}</h2>
      <button type="button" data-close autofocus>关闭</button></header>
      <div class="reader-tools">
        <button type="button" data-step="-1">上一页</button>
        <span aria-live="polite"></span>
        <button type="button" data-step="1">下一页</button>
        <button type="button" data-zoom aria-pressed="false">放大</button>
      </div>
      <div class="reader-image" tabindex="0"><img alt=""><p role="status"></p></div>
      <details><summary>提取文字</summary><div class="slide-body"></div></details>`;
    els.main.append(dialog);
    const image = dialog.querySelector('img');
    const status = dialog.querySelector('[role="status"]');
    const zoom = dialog.querySelector('[data-zoom]');
    const previous = dialog.querySelector('[data-step="-1"]');
    const next = dialog.querySelector('[data-step="1"]');
    let url;
    function showPage(number) {
      if (!slides[number - 1]) return;
      page = number;
      previous.disabled = page === 1;
      next.disabled = page === slides.length;
      dialog.querySelector('[aria-live]').textContent = `${page} / ${slides.length}`;
      dialog.querySelector('.slide-body').textContent = slides[page - 1].text || '此页以图示或公式为主。';
      image.alt = `${preview.title} 第 ${page} 页`;
      image.parentElement.scrollTo(0, 0);
      if (!data) return;
      if (url) URL.revokeObjectURL(url);
      const bytes = data.slice(preview.offsets[page - 1], preview.offsets[page]);
      url = URL.createObjectURL(new Blob([bytes], { type: 'image/webp' }));
      image.src = url;
    }
    let data;
    dialog.querySelector('[data-close]').onclick = () => dialog.close();
    previous.onclick = () => showPage(page - 1);
    next.onclick = () => showPage(page + 1);
    zoom.onclick = () => {
      const enlarged = image.classList.toggle('enlarged');
      zoom.setAttribute('aria-pressed', String(enlarged));
      zoom.textContent = enlarged ? '适应宽度' : '放大';
    };
    dialog.onkeydown = event => {
      if (image.classList.contains('enlarged')) return;
      if (event.key === 'ArrowLeft') showPage(page - 1);
      if (event.key === 'ArrowRight') showPage(page + 1);
    };
    dialog.onclose = () => {
      if (url) URL.revokeObjectURL(url);
      dialog.remove();
    };
    dialog.showModal();
    showPage(page);
    status.textContent = '正在加载课件…';
    decryptResource(preview).then(bytes => {
      if (!dialog.open || !dialog.isConnected) return;
      data = bytes;
      status.textContent = '';
      showPage(page);
    }).catch(() => {
      status.textContent = '预览加载失败，请重新打开或在资料匣下载课件。';
    });
  }

  function renderChapter(num, query) {
    const ch = chapterByNum(num);
    if (!ch) return notFoundView('找不到这一章');
    const group = groupById(ch.group);
    const idx = state.vault.chapters.findIndex((c) => c.num === ch.num);
    const prev = state.vault.chapters[idx - 1];
    const next = state.vault.chapters[idx + 1];
    const done = isDone(ch.id);
    const sectionsHtml = ch.sections.map((section, i) => `<section class="note-section" id="sec-${i + 1}" data-sec>
      <div class="note-section__head"><span class="note-section__no">${pad2(i + 1)}</span><h2>${esc(section.title)}</h2></div>
      <div class="md">${mdToHtml(section.md)}</div>
      <div class="source-pages">${section.pages.map(({deck, page}) =>
        slideButton(deck, page, state.vault.previews[deck].title + ' · 第 ' + page + ' 页')).join('')}</div>
    </section>`).join('');
    const termsHtml = ch.terms.map((t) => `<div class="term-card"><strong>${esc(t.term)}</strong><p>${esc(t.def)}</p></div>`).join('');
    const tocHtml = ch.sections.map((section, i) => `<button type="button" class="toc-link" data-scroll="sec-${i + 1}"><span>${pad2(i + 1)}</span>${esc(section.title)}</button>`).join('')
      + `<button type="button" class="toc-link" data-scroll="slides"><span>▤</span>课件原页</button>`;

    recordVisit(`#/chapter/${ch.num}`);

    const html = `<div class="page">
      <header class="chapter-hero">
        <div class="chapter-hero__number"><strong>${pad2(ch.num)}</strong><span>CHAPTER</span></div>
        <div class="chapter-hero__copy">
          <div class="chapter-hero__meta">
            <span class="chip chip--green">${esc(group ? group.short : '')}</span>
            <span>第 ${ch.num} 章</span><span class="dot"></span><span>约 ${ch.minutes} 分钟</span><span class="dot"></span><span>${ch.slides.length} 页课件</span>
          </div>
          <h1>${esc(ch.title)}</h1>
          <p class="chapter-hero__overview">${esc(ch.overview)}</p>
        </div>
        <div class="chapter-hero__actions">
          <button type="button" class="btn btn--dark btn--small complete-btn ${done ? 'is-done' : ''}" data-action="toggle-complete" data-chapter="${ch.id}">${iconCheck()}<span class="btn-label">${done ? '已学完 · 点击撤销' : '标记为已学完'}</span></button>
          <span class="chip">${esc(ch.kicker)}</span>
        </div>
      </header>

      <div class="chapter-layout">
        <div class="chapter-content">
          ${finals.chapterLinks(ch.num)}
          <section class="objective-card" aria-label="学习目标">
            <h2>读完这一章，你应该能</h2>
            <ul class="objective-list">${ch.objectives.map((o) => `<li>${esc(o)}</li>`).join('')}</ul>
          </section>

          <section class="terms-block">
            <h2 class="block-eyebrow">关键词</h2>
            <div class="terms-grid">${termsHtml}</div>
          </section>

          <article class="chapter-article">${sectionsHtml}</article>

          <section class="pitfalls-block" style="margin-top:16px;">
            <div class="pitfall-card">
              <h2><span>!</span>常见错误</h2>
              <ul>${ch.pitfalls.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>
            </div>
          </section>

          <section class="project-link-block">
            <div class="project-link-card">
              <span class="project-link-icon">Σ</span>
              <div class="project-link-card__text"><small>章节联系</small><p>${esc(ch.projectLink)}</p></div>
              <a class="text-link" href="#/finals">看考点 ${iconArrow()}</a>
            </div>
          </section>

          <section class="slides-block" id="slides">
            <div class="slides-card">
              <div class="slides-card__head">
                <div><h2>课件原页</h2><p>展开课件后选择页码，可翻页或放大查看公式。</p></div>
                <div class="slides-tools">
                  <button type="button" class="slides-tool" data-action="slides-toggle" data-mode="open">展开全部</button>
                  <button type="button" class="slides-tool" data-action="slides-toggle" data-mode="close">收起全部</button>
                </div>
              </div>
              ${renderProseSlides(ch.slides)}
            </div>
          </section>

          <nav class="chapter-pager" aria-label="上一章与下一章">
            ${prev ? `<a class="pager-link" href="#/chapter/${prev.num}"><small>← 上一章</small><strong>${esc(prev.title)}</strong></a>` : '<span></span>'}
            ${next ? `<a class="pager-link pager-link--next" href="#/chapter/${next.num}"><small>下一章 →</small><strong>${esc(next.title)}</strong></a>` : '<span></span>'}
          </nav>
        </div>

        <aside class="chapter-toc" aria-label="本页目录">
          <p class="toc-title">本章目录</p>
          <p class="toc-sub">${esc(ch.title)}</p>
          <div class="toc-links">${tocHtml}</div>
          <div class="toc-divider"></div>
          <div class="toc-meta"><span>阅读时间 <b>约 ${ch.minutes} 分钟</b></span><span>课件原页 <b>${ch.slides.length} 页</b></span><span>章节进度 <b>${done ? '已学完' : '未完成'}</b></span></div>
        </aside>
      </div>
    </div>`;

    return {
      html,
      activeNav: 'chapters',
      crumb: `第 ${ch.num} 章 · ${ch.title}`,
      title: `第 ${ch.num} 章 ${ch.title}`,
      after: () => {
        initScrollSpy();
        if (query && query.slide) {
          const slide = ch.slides[Number(query.slide) - 1];
          if (slide) openSlide(slide.deck, slide.source_n);
        } else if (query && query.sec) {
          const target = document.getElementById(String(query.sec).replace(/[^a-zA-Z0-9_-]/g, ''));
          if (target) setTimeout(() => target.scrollIntoView({ block: 'start', behavior: 'smooth' }), 120);
        }
      },
    };
  }

  function initScrollSpy() {
    if (state.scrollObserver) state.scrollObserver.disconnect();
    const links = Array.from(document.querySelectorAll('.toc-link[data-scroll]'));
    const targets = links.map((link) => document.getElementById(link.dataset.scroll)).filter(Boolean);
    if (!targets.length || !('IntersectionObserver' in window)) return;
    const byId = new Map(links.map((link) => [link.dataset.scroll, link]));
    const visible = new Map();
    function activate(id) {
      links.forEach((link) => link.classList.toggle('is-current', link.dataset.scroll === id));
    }
    state.scrollObserver = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) visible.set(entry.target.id, entry.boundingClientRect.top);
        else visible.delete(entry.target.id);
      }
      if (visible.size) {
        const winner = Array.from(visible.entries()).sort((a, b) => Math.abs(a[1] - 110) - Math.abs(b[1] - 110))[0][0];
        activate(winner);
      }
    }, { rootMargin: '-90px 0px -65% 0px', threshold: 0 });
    targets.forEach((target) => state.scrollObserver.observe(target));
    const first = targets[0];
    if (first) activate(first.id);
  }

  function renderFormulas(formulaId) {
    const formulas = state.vault.formulas || [];
    let current = formulaId ? formulas.find((f) => f.id === formulaId) : null;
    if (!current) current = formulas.find((f) => f.id === 'lti-model') || formulas[0];
    if (!current) {
      return {
        html: `<div class="page"><header class="page-head"><div><p class="eyebrow">FORMULA SHEET</p><h1>公式速查</h1><p>没有可显示的公式。</p></div></header></div>`,
        activeNav: 'formulas', crumb: '公式速查', title: '公式速查', after: null,
      };
    }
    const groups = (state.vault.meta.formulaGroups || []).map((group) => ({
      ...group,
      items: formulas.filter((f) => f.group === group.id),
    })).filter((group) => group.items.length);
    const navHtml = groups.map((group) => `<div class="code-group">
      <div class="code-group__label">${esc(group.short)} · ${esc(group.label)}</div>
      ${group.items.map((item) => `<button type="button" class="formula-file-btn ${item.id === current.id ? 'is-active' : ''}" data-href="#/formulas/${encodeURIComponent(item.id)}" title="${esc(item.desc)}">${esc(item.role)}</button>`).join('')}
    </div>`).join('');
    const group = (state.vault.meta.formulaGroups || []).find((g) => g.id === current.group);
    const missing = formulaId && formulaId !== current.id;
    return {
      html: `<div class="page">
        <header class="page-head">
          <div>
            <p class="eyebrow">${formulas.length} 张公式卡</p>
            <h1>公式速查</h1>
            <p class="formula-intro">按分组选公式，查看适用条件与易错点。</p>
          </div>
          <a class="btn btn--outline btn--small" href="#/chapters">回到课程章节</a>
        </header>
        <div class="formula-picker"><label for="formula-select">选择公式</label>
          <select id="formula-select">${groups.map(g => `<optgroup label="${esc(g.label)}">${g.items.map(item =>
            `<option value="${esc(item.id)}" ${item === current ? 'selected' : ''}>${esc(item.role)}</option>`).join('')}</optgroup>`).join('')}</select>
        </div>
        <div class="code-layout">
          <aside class="code-nav" aria-label="公式分组">
            <div class="code-nav__head"><h2>分组目录</h2><p>${formulas.length} 张公式卡 · ${groups.length} 组</p></div>
            ${navHtml}
          </aside>
          <section class="code-viewer" aria-label="公式内容">
            <div class="code-head">
              <span class="code-head__icon">ƒ</span>
              <div class="code-head__text">
                <h1>${esc(current.role)}</h1>
                <p class="code-head__file">${esc(group ? group.label : current.group)} · ${esc(current.desc)}</p>

              </div>
              <button type="button" class="code-copy" data-action="copy-formula" data-id="${esc(current.id)}">
                <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="11" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>
                <span>复制公式</span>
              </button>
            </div>
            <div class="formula-scroll" tabindex="0" aria-label="${esc(current.role)} 公式">
              <pre class="formula-text">${current.formula.split('\n').map(line => {
                const aligned = /\[\s+|\s{2,}/.test(line.trim());
                return aligned ? `<span class="aligned">${esc(line)}</span>` : esc(line);
              }).join('\n')}</pre>
            </div>
            <div class="formula-footnotes">
              <div class="formula-note"><h3>使用条件</h3><p>${esc(current.use)}</p></div>
              <div class="formula-note formula-note--warn"><h3>易错点</h3><p>${esc(current.pitfall)}</p></div>
            </div>
            <div class="code-foot">
              <span>${missing ? `没有找到 ${esc(formulaId)}，已显示第一张公式卡。` : '查看推导与例题'}</span>
              <span><a href="#/chapter/${current.chapter}?sec=sec-${current.section}">第 ${current.chapter} 章 · ${esc(chapterByNum(current.chapter).sections[current.section - 1].title)} →</a></span>
            </div>
          </section>
        </div>
      </div>`,
      activeNav: 'formulas',
      crumb: `公式速查 · ${current.role}`,
      title: '公式速查',
      after: () => {
        document.getElementById('formula-select').onchange = event => navigateHash('#/formulas/' + event.target.value);
      },
    };
  }

  // ────────────────────────────── Resources page ──────────────────────────────
  function resourceCardHtml(r, iconLabel) {
    const isLarge = (r.size || 0) > 50 * 1024 * 1024;
    return `<article class="resource-card ${isLarge ? 'is-large' : ''}" data-kind="${esc(r.kind)}" data-resource-group="${esc(r.group || '')}" data-resource-card>
      <div class="resource-card__top">
        <span class="resource-icon">${esc(iconLabel[r.kind] || 'FILE')}</span>
        <span class="resource-tag">${esc(r.tag)}</span>
      </div>
      <p class="resource-card__eyebrow">${esc(r.eyebrow)}</p>
      <h2>${esc(r.title)}</h2>
      <p>${esc(r.desc)}</p>
      <div class="resource-card__foot"><span class="resource-card__size">${formatBytes(r.size)} · 解锁后本地解密</span><button type="button" class="btn btn--outline btn--small" data-download="${esc(r.id)}">解密下载</button></div>
    </article>`;
  }

  function applyResourceFilter() {
    const filter = state.resourceFilter || 'all';
    for (const btn of document.querySelectorAll('[data-resource-filter]')) {
      const active = btn.dataset.resourceFilter === filter;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
    for (const group of document.querySelectorAll('[data-resource-group]')) {
      group.hidden = filter !== 'all' && group.dataset.resourceGroup !== filter;
    }
  }

  function renderResources() {
    const resources = state.vault.resources;
    const groups = state.vault.meta.resourceGroups || [];
    const iconLabel = { pdf: 'PDF', doc: 'DOC', zip: 'ZIP', ppt: 'PPT', pptx: 'PPT', xlsx: 'XLS' };
    const totalBytes = resources.reduce((sum, r) => sum + (Number(r.size) || 0), 0);
    const filterTabs = [
      `<button type="button" class="filter-tab ${state.resourceFilter === 'all' ? 'is-active' : ''}" data-resource-filter="all" aria-pressed="${state.resourceFilter === 'all'}">全部 <span>${resources.length}</span></button>`,
      ...groups.map((g) => {
        const count = resources.filter((r) => r.group === g.id).length;
        return `<button type="button" class="filter-tab ${state.resourceFilter === g.id ? 'is-active' : ''}" data-resource-filter="${esc(g.id)}" aria-pressed="${state.resourceFilter === g.id}">${esc(g.short)} <span>${count}</span></button>`;
      }),
    ].join('');
    const sections = groups.map((g) => {
      const items = resources
        .filter((r) => r.group === g.id)
        .sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));
      return `<section class="resource-group" data-resource-group="${esc(g.id)}">
        <div class="group-head">
          <span class="group-head__index">${esc(g.index)}</span>
          <div class="group-head__text"><h2>${esc(g.label)}</h2><p>${esc(g.desc)}</p></div>
          <span class="group-head__range">${items.length} FILES</span>
        </div>
        <div class="resource-grid">${items.map((r) => resourceCardHtml(r, iconLabel)).join('')}</div>
      </section>`;
    }).join('');
    const local = state.vault.localOnly.map((item) => `<li><strong>${esc(item.name)}</strong><span>${esc(item.note)}</span></li>`).join('');
    return {
      html: `<div class="page">
        <section class="resources-hero">
          <div>
            <p class="eyebrow eyebrow--light">LIBRARY <span>/</span> DOWNLOADABLE</p>
            <h1>把原始资料，<br>放进<em>资料匣。</em></h1>
            <p>去重后的 15 份原始课件，加上知识点关系体系总结、关系图谱、现代控制理论知识图谱与 2024 版教学大纲，按主题整理在同一个地方。它们和笔记、题库一起加密，只有解锁之后，才会在浏览器里还原成可下载的文件。</p>
            <span class="resources-hero__note"><i></i>${resources.length} 份资料 · ${formatBytes(totalBytes)} · 先解密后下载</span>
          </div>
          <div class="resource-hero-icon"><span>↓</span></div>
        </section>

        <div class="section-head section-head--tight">
          <div><span class="section-label">COURSE MATERIALS</span><h2>把文件夹里的资料，变成可检索的资料库</h2></div>
          <span class="chip chip--lime">全部随密文保存</span>
        </div>
        <nav class="filter-tabs resource-filters" aria-label="按资料类型筛选">${filterTabs}</nav>
        <div class="resource-groups">${sections}</div>

        <div class="resource-info">
          <section class="info-card">
            <h2>还留在本地</h2>
            <p>同主题旧版、完全重复的副本和未提供的章节没有上传；原始资料目录保持不动。</p>
            <ul class="local-list">${local}</ul>
          </section>
          <section class="info-card privacy-card">
            <h2>为什么可以放心放到网上？</h2>
            <p>站点目录里只有一把“锁”：笔记、课件索引和每一个下载文件都用了 AES-256-GCM 加密。密钥由你输入的口令经 PBKDF2（600,000 次）派生，只在当前标签页的内存里存在。</p>
            <p>没有口令，拿到网址和全部静态文件也读不出正文。刷新或关闭标签页后需要重新解锁。想再加一层“连登录页都看不到”，可以把站点放到 Cloudflare Access 后面。</p>
          </section>
        </div>
      </div>`,
      activeNav: 'resources',
      crumb: '资料匣',
      title: '资料匣',
      after: () => applyResourceFilter(),
    };
  }

  // ────────────────────────────── Not found / errors ──────────────────────────────
  function notFoundView(message) {
    return {
      html: `<div class="page">
        <header class="page-head"><div><p class="eyebrow">404 / NOT FOUND</p><h1>${esc(message || '这里还没有内容')}</h1><p>可能是链接写错了，或者资料包被更新过。回到学习总览再找找看。</p></div></header>
        <div class="chapter-empty"><p>没有找到你要找的页面。</p><a class="btn btn--dark" href="#/">回到学习总览 ${iconArrow()}</a></div>
      </div>`,
      activeNav: '', crumb: '未找到', title: '未找到', after: null,
    };
  }

  function errorView(err) {
    return {
      html: `<div class="page">
        <header class="page-head"><div><p class="eyebrow">ERROR</p><h1>页面没有渲染成功</h1><p>这通常是资料包版本不匹配或浏览器 API 不可用。可以先重新载入页面再试一次。</p></div></header>
        <div class="chapter-empty"><p>${esc(err && err.message ? err.message : '未知错误')}</p><button type="button" class="btn btn--dark" data-action="reload">重新载入</button></div>
      </div>`,
      activeNav: '', crumb: '出错了', title: '出错了', after: null,
    };
  }

  // ────────────────────────────── Router ──────────────────────────────
  function parseHash() {
    const raw = (location.hash || '#/').replace(/^#/, '') || '/';
    const [pathPart, queryPart = ''] = raw.split('?');
    const parts = pathPart.split('/').filter(Boolean).map((part) => {
      try { return decodeURIComponent(part); } catch (_) { return part; }
    });
    const query = {};
    for (const [key, value] of new URLSearchParams(queryPart)) query[key] = value;
    return { parts, query };
  }

  function handleRoute() {
    if (!state.vault) return;
    const { parts, query } = parseHash();
    closeSidebar();
    let view;
    try {
      if (!parts.length) view = renderDashView();
      else if (parts[0] === 'finals') view = finals.render(parts[1], query);
      else if (parts[0] === 'chapters') view = renderChaptersView(parts[1]);
      else if (parts[0] === 'chapter') view = renderChapter(Number(parts[1]), query);
      else if (parts[0] === 'formulas') view = renderFormulas(parts.length > 1 ? parts.slice(1).join('/') : null);
      else if (parts[0] === 'resources') { state.resourceFilter = 'all'; view = renderResources(); }
      else view = notFoundView('找不到这个页面');
    } catch (err) {
      console.error(err);
      view = errorView(err);
    }
    els.main.querySelector('.slide-reader')?.close();
    els.main.innerHTML = view.html;
    setChrome(view.activeNav, view.crumb, view.title);
    if (view.after) {
      try { view.after(); } catch (err) { console.error(err); }
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function renderDashView() {
    return {
      html: renderDashboard(),
      activeNav: 'dashboard',
      crumb: '学习总览',
      title: '学习总览',
      after: null,
    };
  }
  function renderChaptersView(group) {
    return {
      html: renderChapters(group),
      activeNav: 'chapters',
      crumb: '课程章节',
      title: '课程章节',
      after: null,
    };
  }

  function navigateHash(hash) {
    if (location.hash === hash) handleRoute();
    else location.hash = hash;
  }

  // ────────────────────────────── Progress / copies / downloads ──────────────────────────────
  function toggleChapterDone(chapterId) {
    const ch = state.vault.chapters.find((c) => c.id === chapterId);
    if (!ch) return;
    if (isDone(chapterId)) delete state.progress[chapterId];
    else state.progress[chapterId] = { done: true, at: Date.now() };
    saveProgress();
    updateSidebarProgress();
    const btn = document.querySelector(`[data-action="toggle-complete"][data-chapter="${chapterId}"]`);
    if (btn) {
      const done = isDone(chapterId);
      btn.classList.toggle('is-done', done);
      const label = btn.querySelector('.btn-label');
      if (label) label.textContent = done ? '已学完 · 点击撤销' : '标记为已学完';
    }
    const tocProgress = document.querySelector('.toc-meta span:last-child b');
    if (tocProgress) tocProgress.textContent = isDone(chapterId) ? '已学完' : '未完成';
    showToast(isDone(chapterId) ? `已标记：${ch.title} 学完` : `已取消完成标记：${ch.title}`);
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
      throw new Error('clipboard');
    } catch (_) {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        ta.remove();
        return ok;
      } catch (_) { return false; }
    }
  }

  async function handleCopyFormula(button) {
    const formula = (state.vault.formulas || []).find((f) => f.id === button.dataset.id);
    if (!formula) return;
    const ok = await copyText(formula.formula);
    if (ok) {
      const label = button.querySelector('span');
      if (label) label.textContent = '已复制';
      showToast(`已复制公式卡：${formula.role}`);
      setTimeout(() => { if (label) label.textContent = '复制公式'; }, 1600);
    } else {
      showToast('复制失败，请手动选中公式。', true);
    }
  }

  async function downloadResource(buttonOrId) {
    const button = typeof buttonOrId === 'string' ? null : buttonOrId;
    const id = typeof buttonOrId === 'string' ? buttonOrId : buttonOrId.dataset.download;
    const res = resourceById(id);
    if (!res) return;
    if (button) {
      if (button.disabled) return;
      button.disabled = true;
      button.dataset.label = button.textContent;
      button.textContent = '解密中…';
    }
    try {
      const plain = await decryptResource(res);
      const blob = new Blob([plain], { type: res.mime || 'application/octet-stream' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = res.filename || 'download.bin';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      showToast(`已解密并开始下载：${res.title}`);
    } catch (err) {
      console.error(err);
      showToast('下载失败：资料包无法解密或文件缺失。', true);
    } finally {
      if (button) {
        button.disabled = false;
        button.textContent = button.dataset.label || '解密下载';
      }
    }
  }

  // ────────────────────────────── Search ──────────────────────────────
  const SEARCH_TYPES = [
    { id: 'all', label: '全部' },
    { id: 'finals', label: '期末' },
    { id: 'chapter', label: '章节' },
    { id: 'section', label: '笔记' },
    { id: 'slide', label: '课件' },
    { id: 'formula', label: '公式' },
    { id: 'resource', label: '资料' },
  ];
  const TYPE_LABEL = Object.fromEntries(SEARCH_TYPES.map((t) => [t.id, t.label]));

  function addIndex(items, item) {
    const haystack = `${item.title} ${item.context || ''} ${item.text || ''}`.normalize('NFKC').toLowerCase();
    items.push({ ...item, haystack });
  }

  function buildSearchIndex() {
    if (state.searchBuilt) return;
    const items = [];
    const v = state.vault;
    finals.search(item => addIndex(items, item));

    for (const ch of v.chapters) {
      const chapterText = [
        ch.overview,
        ch.objectives.join(' '),
        ch.terms.map((t) => `${t.term} ${t.def}`).join(' '),
        ch.pitfalls.join(' '),
        ch.projectLink,
        ch.sections.map((s) => s.md).map(plainMd).join(' '),
      ].join(' ');
      addIndex(items, {
        type: 'chapter', title: `第 ${ch.num} 章 ${ch.title}`, context: ch.short,
        text: plainMd(chapterText), route: `#/chapter/${ch.num}`, weight: 8,
      });
      ch.sections.forEach((section, i) => addIndex(items, {
        type: 'section', title: section.title, context: `第 ${ch.num} 章 · ${ch.title}`,
        text: plainMd(section.md), route: `#/chapter/${ch.num}?sec=sec-${i + 1}`, weight: 6.5,
      }));
      for (const slide of ch.slides) {
        if (!slide.text) continue;
        const first = (slide.text.split('\n').find((l) => l.trim()) || `第 ${slide.n} 页`).slice(0, 60);
        addIndex(items, {
          type: 'slide', title: `第 ${ch.num} 章 · ${slide.deckTitle || '课件'} 第 ${slide.source_n || slide.n} 页`,
          context: first, text: slide.text,
          route: `#/chapter/${ch.num}?slide=${slide.n}`, weight: 0.6,
        });
      }
    }

    const formulaGroupLabels = Object.fromEntries((v.meta.formulaGroups || []).map((group) => [group.id, group.label]));
    for (const formula of v.formulas || []) {
      addIndex(items, {
        type: 'formula', title: formula.role, context: `公式 · ${formulaGroupLabels[formula.group] || formula.group}`,
        text: `${formula.desc} ${formula.formula} ${formula.use} ${formula.pitfall}`,
        route: `#/formulas/${encodeURIComponent(formula.id)}`, weight: 5.2,
      });
    }
    const resourceGroupLabels = Object.fromEntries((v.meta.resourceGroups || []).map((group) => [group.id, group.label]));
    for (const r of v.resources) {
      addIndex(items, {
        type: 'resource', title: r.title, context: `资料 · ${resourceGroupLabels[r.group] || r.tag}`,
        text: `${r.desc} ${r.filename}`, route: '#/resources', weight: 3.5,
      });
    }
    state.searchIndex = items;
    state.searchBuilt = true;
    buildSearchFilters();
  }

  function typeCount(type) {
    if (type === 'all') return state.searchIndex.length;
    return state.searchIndex.filter((item) => item.type === type).length;
  }

  function buildSearchFilters() {
    els.searchFilters.innerHTML = SEARCH_TYPES.map((t) => `<button type="button" class="search-filter ${state.searchType === t.id ? 'is-active' : ''}" data-search-type="${t.id}">${t.label}<span>${typeCount(t.id)}</span></button>`).join('');
  }

  function updateSearchFilterActive() {
    Array.from(els.searchFilters.querySelectorAll('[data-search-type]')).forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.searchType === state.searchType);
    });
  }

  function markSnippet(text, tokens) {
    const lower = text.toLowerCase();
    const marks = [];
    for (const token of tokens) {
      let from = 0;
      while (from <= lower.length) {
        const at = lower.indexOf(token, from);
        if (at < 0) break;
        marks.push([at, at + token.length]);
        from = at + Math.max(1, token.length);
        if (marks.length > 80) break;
      }
    }
    if (!marks.length) return esc(text);
    marks.sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const m of marks) {
      const prev = merged[merged.length - 1];
      if (prev && m[0] <= prev[1]) prev[1] = Math.max(prev[1], m[1]);
      else merged.push([...m]);
    }
    let out = '';
    let pos = 0;
    for (const [s, e] of merged) {
      out += esc(text.slice(pos, s));
      out += `<mark>${esc(text.slice(s, e))}</mark>`;
      pos = e;
    }
    out += esc(text.slice(pos));
    return out;
  }

  function snippetFor(item, tokens) {
    const text = String(item.text || '').replace(/\s+/g, ' ').trim();
    if (!text) return esc(item.context || '');
    const lower = text.toLowerCase();
    let first = -1;
    for (const token of tokens) {
      const at = lower.indexOf(token);
      if (at >= 0 && (first < 0 || at < first)) first = at;
    }
    let start = Math.max(0, first >= 0 ? first - 42 : 0);
    let end = Math.min(text.length, start + 154);
    if (start > 0) start = Math.max(0, start - 8);
    if (end < text.length) end = Math.min(text.length, end + 8);
    let snippet = text.slice(start, end);
    if (start > 0) snippet = `…${snippet}`;
    if (end < text.length) snippet = `${snippet}…`;
    return markSnippet(snippet, tokens);
  }

  function emptySearchHtml() {
    const filterNote = state.searchType === 'all' ? '' : `在“${TYPE_LABEL[state.searchType]}”里没有找到`;
    const suggestions = state.vault.chapters.map((chapter) => chapter.title);
    return `<div class="search-empty">
      <strong>${filterNote ? esc(filterNote) : '从一个关键词开始'}</strong>
      <span>可以搜知识点、课件文字、公式名称、题目关键词或资料标题。点一下下面的章节名，也能快速开始。</span>
      <div class="search-suggestions">
        ${suggestions.map((word) => `<button type="button" class="search-suggestion" data-search-suggest="${esc(word)}">${esc(word)}</button>`).join('')}
      </div>
    </div>`;
  }

  function runSearch(rawQuery) {
    const q = String(rawQuery || '').trim().normalize('NFKC').toLowerCase();
    if (!q) {
      state.searchResults = [];
      state.searchActive = 0;
      els.searchMeta.textContent = state.searchType === 'all' ? '输入关键词开始搜索' : `当前筛选：${TYPE_LABEL[state.searchType]}`;
      els.searchResults.innerHTML = emptySearchHtml();
      return;
    }
    const tokens = q.split(/\s+/).filter(Boolean);
    const scored = [];
    for (const item of state.searchIndex) {
      if (state.searchType !== 'all' && item.type !== state.searchType) continue;
      if (!tokens.every((token) => item.haystack.includes(token))) continue;
      const title = item.title.normalize('NFKC').toLowerCase();
      let score = item.weight || 1;
      if (title === q) score += 70;
      else if (title.startsWith(q)) score += 42;
      else if (title.includes(q)) score += 28;
      for (const token of tokens) {
        if (title.includes(token)) score += 15;
        let count = 0;
        let at = 0;
        while ((at = item.haystack.indexOf(token, at)) >= 0 && count < 12) { count++; at += token.length || 1; }
        score += count * 2.2;
      }
      scored.push({ item, score });
    }
    scored.sort((a, b) => b.score - a.score || (b.item.weight || 0) - (a.item.weight || 0) || a.item.title.length - b.item.title.length);
    const total = scored.length;
    state.searchResults = scored.slice(0, 36).map((entry) => entry.item);
    state.searchActive = 0;
    if (!total) {
      els.searchMeta.textContent = `没有找到与“${rawQuery.trim()}”相符的内容`;
      els.searchResults.innerHTML = emptySearchHtml();
      return;
    }
    const scope = state.searchType === 'all' ? '' : `（${TYPE_LABEL[state.searchType]}）`;
    els.searchMeta.textContent = `找到 ${total} 条相关内容${scope} · 显示前 ${state.searchResults.length} 条`;
    els.searchResults.innerHTML = state.searchResults.map((item, index) => `<button type="button" class="search-result ${index === 0 ? 'is-active' : ''}" data-index="${index}" role="option" aria-selected="${index === 0}">
      <span class="result-tag" data-type="${item.type}">${TYPE_LABEL[item.type] || '内容'}</span>
      <span class="result-body"><span class="result-title">${esc(item.title)}</span><span class="result-context">${esc(item.context || '')}</span><span class="result-snippet">${snippetFor(item, tokens)}</span></span>
    </button>`).join('');
    els.searchResults.scrollTop = 0;
  }

  function setSearchActive(index) {
    if (!state.searchResults.length) return;
    const n = state.searchResults.length;
    state.searchActive = ((index % n) + n) % n;
    const nodes = Array.from(els.searchResults.querySelectorAll('.search-result'));
    nodes.forEach((node, i) => {
      node.classList.toggle('is-active', i === state.searchActive);
      node.setAttribute('aria-selected', String(i === state.searchActive));
    });
    const active = nodes[state.searchActive];
    if (active) active.scrollIntoView({ block: 'nearest' });
  }

  function openSearchResult(index) {
    const item = state.searchResults[index];
    if (!item) return;
    els.searchDialog.close();
    navigateHash(item.route);
  }

  function openSearch() {
    if (!state.vault) return;
    if (!state.searchBuilt) buildSearchIndex();
    els.searchDialog.showModal();
    els.searchInput.value = '';
    state.searchType = 'all';
    updateSearchFilterActive();
    runSearch('');
    setTimeout(() => els.searchInput.focus(), 60);
  }

  function closeSearch() {
    if (els.searchDialog.open) els.searchDialog.close();
  }

  // ────────────────────────────── Sidebar mobile ──────────────────────────────
  function openSidebar() {
    els.sidebar.classList.add('is-open');
    els.sidebarBackdrop.classList.add('is-open');
    els.menuBtn.setAttribute('aria-expanded', 'true');
  }
  function closeSidebar() {
    els.sidebar.classList.remove('is-open');
    els.sidebarBackdrop.classList.remove('is-open');
    els.menuBtn.setAttribute('aria-expanded', 'false');
  }

  // ────────────────────────────── Events ──────────────────────────────
  function bindEvents() {
    els.unlockForm.addEventListener('submit', handleUnlock);
    els.passphrase.addEventListener('input', () => { if (!els.unlockError.hidden) setLockError(''); });
    els.togglePass.addEventListener('click', () => {
      const show = els.passphrase.type === 'password';
      els.passphrase.type = show ? 'text' : 'password';
      els.togglePass.textContent = show ? '隐藏' : '显示';
      els.togglePass.setAttribute('aria-label', show ? '隐藏口令' : '显示口令');
      els.passphrase.focus();
    });
    els.lockBtn.addEventListener('click', () => lockApp('manual'));
    els.menuBtn.addEventListener('click', openSidebar);
    els.sidebarClose.addEventListener('click', closeSidebar);
    els.sidebarBackdrop.addEventListener('click', closeSidebar);
    els.searchOpen.addEventListener('click', openSearch);
    els.searchClose.addEventListener('click', closeSearch);

    window.addEventListener('hashchange', () => { if (state.vault) handleRoute(); });

    // top-level activity resets the idle timer
    for (const name of ['pointerdown', 'keydown', 'wheel', 'touchstart']) {
      window.addEventListener(name, () => { state.lastActivity = Date.now(); }, { passive: true, capture: true });
    }
    window.addEventListener('scroll', () => { state.lastActivity = Date.now(); }, { passive: true, capture: true });

    // slide scrollspy links and other main actions
    els.main.addEventListener('click', (event) => {
      const slide = event.target.closest('button[data-deck][data-page]');
      if (slide) return openSlide(slide.dataset.deck, Number(slide.dataset.page));
      const resourceTab = event.target.closest('[data-resource-filter]');
      if (resourceTab) {
        state.resourceFilter = resourceTab.dataset.resourceFilter;
        applyResourceFilter();
        return;
      }
      const scrollBtn = event.target.closest('[data-scroll]');
      if (scrollBtn) {
        event.preventDefault();
        const target = document.getElementById(scrollBtn.dataset.scroll);
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      const actionEl = event.target.closest('[data-action]');
      if (actionEl) {
        const action = actionEl.dataset.action;
        if (action === 'toggle-complete') {
          toggleChapterDone(actionEl.dataset.chapter);
        } else if (action === 'copy-formula') {
          handleCopyFormula(actionEl);
        } else if (action === 'slides-toggle') {
          const open = actionEl.dataset.mode === 'open';
          document.querySelectorAll('.slide-list').forEach((detail) => { detail.open = open; });
        } else if (action === 'reload') {
          location.reload();
        }
        return;
      }
      const fileBtn = event.target.closest('[data-href]');
      if (fileBtn && fileBtn.classList.contains('formula-file-btn')) {
        navigateHash(fileBtn.dataset.href);
        return;
      }
    });

    // Use a dedicated capture listener for all download buttons (source, project, resources).
    els.main.addEventListener('click', (event) => {
      const downloadBtn = event.target.closest('[data-download]');
      if (downloadBtn) downloadResource(downloadBtn);
    });

    // search interactions
    els.searchInput.addEventListener('input', () => {
      clearTimeout(searchTimer);
      const value = els.searchInput.value;
      searchTimer = setTimeout(() => runSearch(value), 90);
    });
    els.searchDialog.addEventListener('click', (event) => {
      if (event.target === els.searchDialog) closeSearch();
      const typeBtn = event.target.closest('[data-search-type]');
      if (typeBtn) {
        state.searchType = typeBtn.dataset.searchType;
        updateSearchFilterActive();
        runSearch(els.searchInput.value);
        els.searchInput.focus();
        return;
      }
      const suggestion = event.target.closest('[data-search-suggest]');
      if (suggestion) {
        els.searchInput.value = suggestion.dataset.searchSuggest;
        runSearch(els.searchInput.value);
        els.searchInput.focus();
        return;
      }
      const result = event.target.closest('.search-result');
      if (result) openSearchResult(Number(result.dataset.index));
    });
    els.searchResults.addEventListener('mousemove', (event) => {
      const result = event.target.closest('.search-result');
      if (!result) return;
      const index = Number(result.dataset.index);
      if (index !== state.searchActive) setSearchActive(index);
    });
    els.searchDialog.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') { event.preventDefault(); closeSearch(); }
      else if (event.key === 'ArrowDown') { event.preventDefault(); setSearchActive(state.searchActive + 1); }
      else if (event.key === 'ArrowUp') { event.preventDefault(); setSearchActive(state.searchActive - 1); }
      else if (event.key === 'Enter') {
        if (state.searchResults.length && document.activeElement === els.searchInput) {
          event.preventDefault();
          openSearchResult(state.searchActive);
        }
      }
    });

    document.addEventListener('keydown', (event) => {
      const target = event.target;
      const editing = target instanceof HTMLElement && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        if (!state.vault) return;
        event.preventDefault();
        if (els.searchDialog.open) els.searchInput.focus();
        else openSearch();
        return;
      }
      if (event.key === '/' && !editing && state.vault && !els.searchDialog.open) {
        event.preventDefault();
        openSearch();
        return;
      }
      if (event.key === 'Escape' && els.sidebar.classList.contains('is-open')) closeSidebar();
    });
  }

  function startIdleWatch() {
    setInterval(() => {
      if (state.vault && Date.now() - state.lastActivity > IDLE_MS) lockApp('idle');
    }, 15000);
  }

  const finals = createFinals({ state, main: els.main, esc, mdToHtml, chapterByNum, navigateHash, handleRoute, showToast, saveProgress });

  function init() {
    if (!els.lockScreen || !els.appShell) return;
    bindEvents();
    startIdleWatch();
    if (window.matchMedia('(pointer:fine)').matches) els.passphrase.focus();
    if (!window.crypto || !window.crypto.subtle) {
      setLockError('当前页面不是安全上下文，浏览器没有提供解密 API。请使用 HTTPS 或 localhost 打开。');
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
