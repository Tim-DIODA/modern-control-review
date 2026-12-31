/* 期末复习中心。题目和解析只在解锁后读取，浏览器进度仅保留编号与分数。 */
'use strict';
function createFinals({ state, main, esc, mdToHtml, chapterByNum, navigateHash, handleRoute, showToast, saveProgress }) {
  const base = '#/finals';
  const tabs = { overview: '考点总览', diagrams: '交互图解', practice: '专项练习', mock: '模拟考试' };
  const diagrams = createDiagrams(main, esc);
  let data, progress, drafts, clock, current;

  function open() {
    data = state.vault.finals;
    diagrams.open(data.diagrams);
    progress = state.progress.finals ??= { checked: [], scores: {}, mock: null };
    drafts = {};
    clock = setInterval(tick, 1000);
  }

  function close() {
    diagrams.close();
    clearInterval(clock);
    data = progress = drafts = current = null;
  }

  const topicFor = id => data.topics.find(t => t.id === id);
  const questionFor = id => data.questions.find(q => q.id === id);
  const points = q => data.paper[q.kind].points;
  const tried = q => progress.scores[q.id] !== undefined;
  const wrong = q => tried(q) && progress.scores[q.id] < points(q);
  const link = (href, text, style = 'outline') =>
    `<a class="btn btn--${style} btn--small" href="${href}">${esc(text)}</a>`;
  const button = (action, text, style = 'outline') =>
    `<button class="btn btn--${style} btn--small" type="button" data-final="${action}">${esc(text)}</button>`;
  const topicLink = t => `${base}/topic?id=${t.id}`;
  const checked = flag => flag ? ' checked' : '';
  const selected = flag => flag ? ' selected' : '';

  function dashboard() {
    const missed = data.questions.filter(wrong).length;
    return `<section class="final-shortcuts" aria-label="期末复习快捷入口">
      <a href="${base}"><b>考点总览</b><span>${data.topics.length} 个专题 · ${progress.checked.length}/${data.checklist.length} 项自查</span></a>
      <a href="${base}/practice?filter=wrong"><b>错题回练</b><span>${missed} 道待巩固</span></a>
      <a href="${base}/mock"><b>模拟考试</b><span>${data.mockTotal} 分 · ${data.mockMinutes} 分钟</span></a>
      <a href="${base}/diagrams"><b>交互图解</b><span>秩判据 · 极点配置 · Lyapunov</span></a>
    </section>`;
  }

  function chapterLinks(num) {
    const topics = data.topics.filter(t => t.chapters.includes(num));
    if (!topics.length) return '';
    return `<div class="final-chapter"><b>期末复习</b>${topics.map(topic =>
      link(topicLink(topic), topic.title) + link(`${base}/practice?topic=${topic.id}`, topics.length === 1 ? '本章练习' : topic.id === 'discrete' ? '离散练习' : '连续练习')).join('')}
      ${diagrams.links(d => d.chapter === num)}</div>`;
  }

  function search(add) {
    diagrams.search(add);
    for (const t of data.topics) {
      add({ type: 'finals', title: t.title, context: '期末 · 考点', text: t.md, route: topicLink(t), weight: 10 });
    }
    for (const q of data.questions) {
      add({ type: 'finals', title: q.prompt, context: data.paper[q.kind].title,
        text: [q.code, q.options?.join(' '), q.explanation, q.rubric?.join(' ')].join(' '),
        route: `${base}/practice?q=${q.id}`, weight: 6 });
    }
  }

  function overview() {
    const completed = data.questions.filter(tried).length;
    const missed = data.questions.filter(wrong).length;
    const next = data.questions.find(q => !tried(q));
    return `<header class="final-hero">
      <div><p>自动控制原理下 · 闭卷考试</p><h1>期末复习中心</h1>
        <p>${esc(data.schedule)} <span>·</span> <span class="final-location">${esc(data.location)}</span></p>
        <p>覆盖 15 份课件。教学大纲第 7 章「非线性系统分析导论」另列，本站未收录。</p>
        <div class="final-actions">
          ${link(`${base}/practice${next ? '?q=' + next.id : ''}`, completed ? '继续练习' : '开始练习', 'lime')}
          ${link(`${base}/mock`, '模拟考试', 'ghost')}
          ${link(`${base}/diagrams`, '交互图解', 'ghost')}
        </div>
      </div>
      <div class="final-meter">
        <div>练习进度 <b>${completed} / ${data.questions.length}</b></div>
        <progress value="${completed}" max="${data.questions.length}"></progress>
        <a href="${base}/practice?filter=wrong">错题回练 <b>${missed} 题 →</b></a>
      </div>
    </header>
    <div class="final-columns">
      <section class="final-panel">
        <div class="final-title"><h2>模拟卷题型</h2><small>${data.mockTotal} 分 · ${data.mockMinutes} 分钟</small></div>
        <div class="final-bars">${data.paper.map((p, index) => `
          <a href="${base}/practice?kind=${index}">
            <b>${p.title}</b><span>${p.count} 题</span>
            <span class="final-bar"><i style="width:${p.points * p.count / data.mockTotal * 100}%"></i></span>
            <strong>${p.points * p.count} 分</strong><span>${p.minutes} 分钟</span>
          </a>`).join('')}</div>
        <p class="final-caption">按建议用时练习；点击题型开始练习。</p>
      </section>
      <section class="final-panel final-checks">
        <div class="final-title"><h2>考前自查</h2><small id="check-count">${progress.checked.length} / ${data.checklist.length}</small></div>
        ${data.checklist.map((item, i) => `<label><input type="checkbox" data-check="${i}"${checked(progress.checked.includes(i))}>${esc(item)}</label>`).join('')}
      </section>
    </div>
    <div class="final-title"><h2>按知识主线查考点</h2><small>点击查看专题笔记、练习与图解</small></div>
    <div class="final-panel final-topics">
      ${data.topics.map(t => `<a href="${topicLink(t)}">
        <b>${esc(t.title)}</b>
        <span>${t.types.map(k => data.paper[k].title).join(' · ')}</span>
        <small>${data.questions.filter(q => q.topic === t.id && tried(q)).length} / ${data.questions.filter(q => q.topic === t.id).length} 题</small>
        <span aria-hidden="true">→</span></a>`).join('')}
    </div>`;
  }

  function topicView(id) {
    const t = topicFor(id) || data.topics[0];
    return `<article class="final-panel final-note">
      <div class="final-title"><h1>${esc(t.title)}</h1>${link(`${base}/practice?topic=${t.id}`, '练习本专题', 'dark')}</div>
      <p class="final-caption">${t.types.map(k => data.paper[k].title).join(' · ')}</p>
      <div class="final-actions">${t.sourceNotes.map(note => `<span class="chip">${esc(note)}</span>`).join('')}</div>
      <div class="final-actions diagram-links">${diagrams.links(d => d.topic === t.id)}</div>
      <div class="md">${mdToHtml(t.md)}</div>
      <div class="final-actions">
        ${t.chapters.map(n => link(`#/chapter/${n}`, `站内第 ${n} 章 · ${chapterByNum(n).title}`)).join('')}
      </div>
    </article>`;
  }

  function practice(query) {
    const topic = topicFor(query.topic);
    const kind = data.paper.find((_, i) => String(i) === query.kind);
    const missed = query.filter === 'wrong';
    const list = data.questions.filter(q =>
      (!topic || q.topic === topic.id) && (!kind || q.kind === Number(query.kind)) && (!missed || wrong(q)));
    const url = base + '/practice';
    const params = new URLSearchParams();
    if (topic) params.set('topic', topic.id);
    if (kind) params.set('kind', query.kind);
    if (missed) params.set('filter', 'wrong');
    const route = id => {
      params.set('q', id);
      return url + '?' + params;
    };
    const filters = `<div class="final-filters">
      <select aria-label="练习专题" data-topic>
        <option value="">全部专题</option>
        ${data.topics.map(t => `<option value="${t.id}"${selected(t === topic)}>${esc(t.title)}</option>`).join('')}
      </select>
      <select aria-label="练习题型" data-kind>
        <option value="">全部题型</option>
        ${data.paper.map((p, i) => `<option value="${i}"${selected(p === kind)}>${p.title}</option>`).join('')}
      </select>
      <label><input type="checkbox" data-missed${checked(missed)}> 只看错题</label>
    </div>`;
    if (!list.length) return filters + `<div class="final-panel"><p>${missed ? '当前范围没有待巩固的题目。' : '当前专题没有这种题型。'}</p>${link(url, '全部练习')}</div>`;
    const q = list.find(q => q.id === query.q) || list.find(q => !tried(q)) || list[0];
    const idx = list.indexOf(q);
    current = { q, list, idx, route, mock: false };
    return filters + questionCard(q, idx, list, route);
  }

  function mockView(query) {
    const mock = progress.mock;
    const list = data.exam.map(questionFor);
    if (!mock) {
      return `<section class="final-panel">
        <h1>期末模拟卷</h1>
        <p>本站自编 · ${data.exam.length} 题 · ${data.mockTotal} 分 · ${data.mockMinutes} 分钟。覆盖建模、求解、能控能观、稳定性与反馈设计；主观题按参考要点自评。</p>
        <div class="final-bars">${data.paper.map(p => `<div><b>${p.title}</b><span>${p.count} 题</span>
          <span>每题 ${p.points} 分</span><strong>${p.count * p.points} 分</strong><span>${p.minutes} 分钟</span></div>`).join('')}</div>
        <p>开始后连续计时，到时自动交卷。作答时可切换题目，交卷后查看解析。</p>
        <p class="final-caption">选项和进度保存在本机。文字草稿只保留在本次解锁期间，请在纸上保留主观题答案与计算过程。</p>
        ${button('start', '开始计时', 'dark')}
      </section>`;
    }
    const route = id => base + '/mock?q=' + id;
    const q = list.find(item => item.id === query.q) ||
      (mock.submitted ? null : list.find(item => mock.answers[item.id] === undefined) || list[0]);
    const answered = list.filter(item => mock.answers[item.id] !== undefined).length;
    const score = list.reduce((total, item) => total + (mock.scores[item.id] || 0), 0);
    const pending = list.filter(item => item.rubric && mock.scores[item.id] === undefined).length;
    const header = `<div class="final-panel final-exam">
      <div class="final-title">
        ${mock.submitted
          ? `<h2>模拟成绩 · ${score} / 100 分</h2><small>${pending ? '还有 ' + pending + ' 道主观题待自评' : '已完成自评'}</small>`
          : `<h2>已答 ${answered} / ${list.length}</h2><strong id="final-clock">${remaining()}</strong>`}
        ${mock.submitted ? button('restart', '重新模拟') : button('submit', '交卷', 'dark')}
      </div>
      <div class="final-numbers">${list.map((item, i) => {
        const grade = mock.scores[item.id];
        const status = mock.submitted
          ? (grade === undefined ? 'pending' : grade === points(item) ? 'right' : 'wrong')
          : (mock.answers[item.id] === undefined ? '' : 'answered');
        return `<a class="${status}" href="${route(item.id)}" aria-label="第 ${i + 1} 题${grade === undefined ? '' : '，得分 ' + grade}"${item === q ? ' aria-current="step"' : ''}>${i + 1}</a>`;
      }).join('')}</div>
      ${mock.submitted ? '<p class="final-caption">绿色为满分，橙色为失分，灰色为待自评。点击题号查看解析。</p>' : ''}
    </div>`;
    if (!q && mock.submitted) {
      return header + `<section class="final-panel"><h2>分题型得分</h2>
        ${data.paper.map((p, i) => {
          const group = list.filter(item => item.kind === i);
          const earned = group.reduce((sum, item) => sum + (mock.scores[item.id] || 0), 0);
          return `<div class="final-title"><b>${p.title}</b><span>${earned} / ${p.count * p.points} 分</span>
            ${link(route(group[0].id), i < 2 ? '查看解析' : '自评与解析')}</div>`;
        }).join('')}</section>`;
    }
    current = { q, list, idx: list.indexOf(q), route, mock: true };
    return header + questionCard(q, current.idx, list, route);
  }

  function questionCard(q, idx, list, route) {
    const mock = current.mock ? progress.mock : null;
    const review = mock?.submitted || false;
    const revealed = review || (!mock && current.revealed);
    const draft = draftForQuestion();
    if (q.rubric && !draft.points) draft.points = (mock || progress).marks?.[q.id] || [];
    const answer = mock ? mock.answers[q.id] : draft.answer;
    const paper = data.paper[q.kind];
    const topic = topicFor(q.topic);
    const scores = mock ? mock.scores : progress.scores;
    const result = scores[q.id];
    const option = (text, i) => `<label class="final-choice ${revealed && i === q.correct ? 'right' : ''} ${revealed && i === answer && i !== q.correct ? 'wrong' : ''}">
      <input type="radio" name="answer" value="${i}"${checked(answer === i)}${revealed ? ' disabled' : ''}>
      <span>${q.kind === 0 ? 'ABCD'[i] + ' · ' : ''}${esc(text)}</span></label>`;
    const answerArea = q.options
      ? q.options.map(option).join('')
      : `<textarea aria-label="作答草稿" placeholder="在这里写答案，或在纸上作答" ${revealed ? 'readonly' : ''}>${esc(draft.text || '')}</textarea>`;
    const rubric = q.rubric?.map((text, i) => `<label class="final-point">
      <input type="checkbox" data-point="${i}"${checked(draft.points?.includes(i))}>${esc(text)}</label>`).join('');
    return `<section class="final-panel final-question">
      <div class="final-title"><h2>${paper.title} · ${idx + 1} / ${list.length}</h2>
        <small>${points(q)} 分${!mock && tried(q) ? ' · 上次 ' + result + ' 分' : ''}</small></div>
      ${!mock ? `<p class="final-caption">${esc(paper.method)}</p>` : ''}
      <h3>${esc(q.prompt)}</h3>
      ${q.code ? `<pre class="code-block"><code>${esc(q.code)}</code></pre>` : ''}
      ${answerArea}
      ${revealed ? `<div class="final-explanation">
        ${q.options ? `<b>${answer === q.correct ? '回答正确' : answer === undefined ? '未作答' : '回答有误'} · 正确答案 ${esc(q.options[q.correct])}</b>
          <p>${esc(q.explanation)}</p>` : `<b>参考要点 · 每项 1 分</b>
          <p>勾选已答出的要点，保存自评分数。上次得分 ${result ?? '待评'}。</p>
          ${rubric}${button('grade', '保存自评', 'dark')}`}
        ${link(topicLink(topic), '回看考点')}
      </div>` : ''}
      <div class="final-actions">
        ${!mock && !revealed ? button('answer', q.options ? '核对答案' : '查看参考要点', 'dark') : ''}
        ${!mock && revealed ? button('retry', '重做本题') : ''}
        ${idx ? link(route(list[idx - 1].id), '上一题') : ''}
        ${idx + 1 < list.length ? link(route(list[idx + 1].id), '下一题', 'dark') : ''}
        ${mock && review ? link(base + '/mock', '成绩总览') : ''}
        ${mock && !review && q.rubric ? button('written', answer ? '取消已作答' : '标记纸上已答') : ''}
        ${!mock && idx + 1 === list.length ? link(base, '回到总览') : ''}
      </div>
    </section>`;
  }

  function remaining() {
    const seconds = Math.max(0, Math.ceil((progress.mock.end - Date.now()) / 1000));
    return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
      .map(n => String(n).padStart(2, '0')).join(':');
  }

  function tick() {
    if (!progress?.mock || progress.mock.submitted) return;
    const display = main.querySelector('#final-clock');
    if (display) display.textContent = remaining();
    if (Date.now() >= progress.mock.end) submit();
  }

  function submit() {
    const mock = progress.mock;
    if (mock.submitted) return;
    mock.submitted = true;
    for (const id of data.exam) {
      const q = questionFor(id);
      if (q.options) {
        mock.scores[id] = mock.answers[id] === q.correct ? points(q) : 0;
        progress.scores[id] = mock.scores[id];
      }
    }
    saveProgress();
    if (location.hash.startsWith(base + '/mock')) navigateHash(base + '/mock');
    showToast('模拟卷已交卷，可查看成绩和解析。');
  }

  function render(tab, query) {
    current = null;
    const active = tab === 'topic' ? 'overview' : Object.hasOwn(tabs, tab) ? tab : 'overview';
    const views = {
      overview, practice: () => practice(query), mock: () => mockView(query),
      topic: () => topicView(query.id),
      diagrams: () => diagrams.render(query.id),
    };
    const nav = Object.entries(tabs).map(([key, title]) =>
      `<a href="${key === 'overview' ? base : base + '/' + key}"${key === active ? ' aria-current="page"' : ''}>${title}</a>`).join('');
    return {
      html: `<div class="page finals"><nav class="final-nav" aria-label="期末复习">${nav}</nav>${views[tab === 'topic' ? tab : active]()}</div>`,
      activeNav: 'finals', crumb: tabs[active], title: tabs[active],
      after: active === 'diagrams' ? diagrams.afterRender : null,
    };
  }

  function changeFilter() {
    const params = new URLSearchParams();
    const topic = main.querySelector('[data-topic]').value;
    const kind = main.querySelector('[data-kind]').value;
    if (topic) params.set('topic', topic);
    if (kind) params.set('kind', kind);
    if (main.querySelector('[data-missed]').checked) params.set('filter', 'wrong');
    navigateHash(base + '/practice' + (params.size ? '?' + params : ''));
  }

  function refreshQuestion() {
    const { q, idx, list, route } = current;
    main.querySelector('.final-question').outerHTML = questionCard(q, idx, list, route);
    main.querySelector('.final-question h2').scrollIntoView({ block: 'start', behavior: 'instant' });
  }

  function draftForQuestion() {
    const key = (current.mock ? 'mock' : 'practice') + current.q.id;
    return drafts[key] ??= {};
  }

  main.addEventListener('input', event => {
    const el = event.target;
    if (el.closest('.final-calc')) calculate();
    if (!current || !el.closest('.final-question')) return;
    const draft = draftForQuestion();
    if (el.matches('textarea')) draft.text = el.value;
    if (el.matches('[name="answer"]')) draft.answer = Number(el.value);
    if (el.matches('[data-point]')) {
      draft.points = [...main.querySelectorAll('[data-point]:checked')].map(input => Number(input.dataset.point));
    }
    if (current.mock && !progress.mock.submitted) {
      const mock = progress.mock;
      const value = current.q.options ? draft.answer : draft.text.trim() ? 1 : undefined;
      if (value === undefined) delete mock.answers[current.q.id];
      else mock.answers[current.q.id] = value;
      saveProgress();
      main.querySelector('.final-exam h2').textContent = '已答 ' + Object.keys(mock.answers).length + ' / ' + data.exam.length;
      main.querySelector('.final-numbers a[aria-current]').classList.toggle('answered', value !== undefined);
    }
  });

  main.addEventListener('change', event => {
    const el = event.target;
    if (el.matches('[data-topic],[data-kind],[data-missed]')) changeFilter();
    if (el.matches('[data-page]')) navigateHash(el.value);
    if (el.matches('[data-check]')) {
      progress.checked = [...main.querySelectorAll('[data-check]:checked')].map(input => Number(input.dataset.check));
      main.querySelector('#check-count').textContent = progress.checked.length + ' / ' + data.checklist.length;
      saveProgress();
    }
  });

  main.addEventListener('click', event => {
    const el = event.target.closest('[data-final],[data-preset]');
    if (!el) return;
    if (el.dataset.preset) {
      const form = main.querySelector('.final-calc').elements;
      const [mhz, mode, duration] = el.dataset.preset.split(',');
      form.mhz.value = mhz;
      form.mode.selectedIndex = Number(mode);
      form.duration.value = duration;
      calculate();
      return;
    }
    const action = el.dataset.final;
    if (action === 'start' || action === 'restart') {
      if (action === 'restart' && !confirm('重新计时并清空本次模拟卷的作答和分数？')) return;
      progress.mock = { end: Date.now() + data.mockMinutes * 60000, answers: {}, scores: {}, submitted: false };
      for (const id of data.exam) delete drafts['mock' + id];
      saveProgress();
      navigateHash(base + '/mock?q=' + data.exam[0]);
      return;
    }
    if (action === 'submit') {
      const blank = data.exam.length - Object.keys(progress.mock.answers).length;
      if (confirm((blank ? '还有 ' + blank + ' 道未作答。' : '') + '确认交卷并查看解析？')) submit();
      return;
    }
    const { q } = current;
    const draft = draftForQuestion();
    if (action === 'written') {
      const answers = progress.mock.answers;
      if (answers[q.id]) delete answers[q.id]; else answers[q.id] = 1;
      saveProgress();
      handleRoute();
    } else if (action === 'answer') {
      if (q.options && draft.answer === undefined) return showToast('请先选择一个答案。');
      if (q.options) progress.scores[q.id] = draft.answer === q.correct ? points(q) : 0;
      current.revealed = true;
      saveProgress();
      refreshQuestion();
    } else if (action === 'retry') {
      delete drafts['practice' + q.id];
      current.revealed = false;
      refreshQuestion();
    } else if (action === 'grade') {
      const score = draft.points?.length || 0;
      progress.scores[q.id] = score;
      const grades = current.mock ? progress.mock : progress;
      grades.marks ??= {};
      grades.marks[q.id] = draft.points || [];
      if (current.mock) progress.mock.scores[q.id] = score;
      saveProgress();
      showToast('已保存自评 · ' + score + ' / ' + points(q) + ' 分');
      if (current.mock) {
        const top = window.scrollY;
        handleRoute();
        window.scrollTo({ top, behavior: 'instant' });
      } else refreshQuestion();
    }
  });

  return { open, close, dashboard, chapterLinks, search, render };
}
