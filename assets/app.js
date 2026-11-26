'use strict';

(function () {
  const datasets = {
    cet6: {
      code: 'CET-6',
      name: '六级',
      catalog: window.CET6_CATALOG || [],
      exams: window.CET6_EXAMS || {},
      glosses: window.CET6_GLOSSES || {}
    },
    cet4: {
      code: 'CET-4',
      name: '四级',
      catalog: window.CET4_CATALOG || [],
      exams: window.CET4_EXAMS || {},
      glosses: window.CET4_GLOSSES || {}
    }
  };

  const dictionary = window.CET_DICT || window.CET6_DICT || {};
  const aliases = window.CET_ALIASES || window.CET6_ALIASES || {};

  const $ = (id) => document.getElementById(id);
  const getWord = (map, key) => (map && Object.prototype.hasOwnProperty.call(map, key) ? map[key] : undefined);
  const wordPattern = /\[\[\d+\]\]|(?:non-)?G-20\b|[A-Za-zÀ-ÖØ-öø-ÿ]+(?:[’'-][A-Za-zÀ-ÖØ-öø-ÿ]+)*/gi;

  function restore(key, defaultValue) {
    try {
      const raw = localStorage.getItem('cet6.apk.' + key);
      return raw === null ? defaultValue : JSON.parse(raw);
    } catch {
      return defaultValue;
    }
  }
  function remember(key, value) {
    try {
      localStorage.setItem('cet6.apk.' + key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  }
  function node(tag, className = '', value = '') {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (value !== '') el.textContent = value;
    return el;
  }
  function button(value, className = 'btn') {
    const el = node('button', className, value);
    el.type = 'button';
    return el;
  }
  function label(key) {
    const [year, month, set] = key.split('-');
    return year + ' 年 ' + Number(month) + ' 月 · 第 ' + set + ' 套';
  }
  function plainKey(word) {
    return word.toLowerCase().replace(/’/g, "'");
  }

  let mode = restore('mode', 'cet6');
  if (!datasets[mode] || !datasets[mode].catalog.length) {
    mode = datasets.cet6.catalog.length ? 'cet6' : 'cet4';
  }
  const lastPapers = restore('lastPapers', {
    cet6: restore('lastPaper', datasets.cet6.catalog[0]?.key || '2026-06-1'),
    cet4: datasets.cet4.catalog[0]?.key || '2026-06-1'
  });

  function currentDataset() {
    return datasets[mode];
  }
  function currentCatalog() {
    return currentDataset().catalog;
  }

  const defaultLayout = window.innerWidth <= 820 ? 'stack' : 'split';
  let selected = lastPapers[mode] || currentCatalog()[0]?.key || '2026-06-1';
  if (!currentCatalog().some((e) => e.key === selected)) {
    selected = currentCatalog()[0]?.key || '2026-06-1';
  }
  let selectedPart = restore('lastPart', 'a');
  let saved = restore('saved', []);
  let imported = restore('imported', []);
  let selections = restore('answers', {});
  let showingAnswers = false;
  let selectedWord = null;
  let layout = restore('layout', defaultLayout);
  let theme = restore('theme', 'light');
  let fontSize = restore('fontSize', 'md');

  const fontNames = { sm: '偏小', md: '标准', lg: '较大', xl: '特大' };
  const themeBars = {
    light: ['#093c34', '#fffefb', true],
    sepia: ['#1f4d40', '#faf4e6', true],
    dark: ['#0b2520', '#0f1413', false]
  };

  function getPaperEntry(key) {
    return currentCatalog().find((e) => e.key === key);
  }
  function getExamSections(key) {
    const ds = currentDataset();
    const entry = getPaperEntry(key);
    if (!entry) return null;
    if (entry.sharedWith && ds.exams[entry.sharedWith]) return ds.exams[entry.sharedWith];
    return ds.exams[key] || null;
  }
  function answerKey(qNum) {
    return mode + ':' + selected + ':' + qNum;
  }
  function getSavedAnswer(qNum) {
    const v = selections[answerKey(qNum)];
    if (v !== undefined) return v;
    if (mode === 'cet6') return selections[selected + ':' + qNum] || '';
    return '';
  }

  function rebuildYearOptions() {
    const yearEl = $('year');
    const prev = yearEl.value;
    yearEl.replaceChildren(new Option('全部年份', 'all'));
    const years = [...new Set(currentCatalog().map((e) => e.key.slice(0, 4)))];
    for (const y of years) yearEl.append(new Option(y + ' 年', y));
    if (years.includes(prev)) yearEl.value = prev;
  }

  function syncModeUI() {
    const ds = currentDataset();
    const otherName = mode === 'cet6' ? '四级' : '六级';
    $('brand-level').textContent = ds.code;
    $('sidebar-title').textContent = '历年' + ds.name + '真题';
    $('quick-mode-toggle').textContent = '切到' + otherName;
    document.querySelectorAll('[data-mode-choice]').forEach((el) => {
      el.setAttribute('aria-pressed', String(el.dataset.modeChoice === mode));
    });
    rebuildYearOptions();
  }

  function setMode(nextMode, keepSameYearKey = true) {
    if (!datasets[nextMode] || !datasets[nextMode].catalog.length) return;
    if (nextMode === mode) return;
    const prevKey = selected;
    mode = nextMode;
    remember('mode', mode);
    const cat = currentCatalog();
    // Try to stay on the exact same exam paper (e.g. 2025-12-1) if user switches between CET-6 and CET-4!
    if (keepSameYearKey && !prevKey.startsWith('import-') && cat.some((e) => e.key === prevKey)) {
      selected = prevKey;
    } else if (lastPapers[mode] && cat.some((e) => e.key === lastPapers[mode])) {
      selected = lastPapers[mode];
    } else {
      selected = cat[0].key;
    }
    lastPapers[mode] = selected;
    remember('lastPapers', lastPapers);
    selectedPart = 'a';
    showingAnswers = false;
    closeWord();
    syncModeUI();
    updateCatalog();
    renderReader();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function setTheme(value) {
    if (!['light', 'sepia', 'dark'].includes(value)) value = 'light';
    theme = value;
    document.documentElement.dataset.theme = theme;
    document.querySelectorAll('[data-theme-choice]').forEach((el) => {
      el.setAttribute('aria-pressed', String(el.dataset.themeChoice === theme));
    });
    remember('theme', theme);
    if (window.AndroidApp && typeof window.AndroidApp.setSystemBars === 'function') {
      const [s, n, l] = themeBars[theme];
      window.AndroidApp.setSystemBars(s, n, l);
    }
  }

  function setFontSize(value) {
    if (!fontNames[value]) value = 'md';
    fontSize = value;
    document.documentElement.dataset.font = fontSize;
    $('font-label').textContent = fontNames[fontSize];
    document.querySelectorAll('[data-font-choice]').forEach((el) => {
      el.setAttribute('aria-pressed', String(el.dataset.fontChoice === fontSize));
    });
    remember('fontSize', fontSize);
  }

  function setLayout(value) {
    if (!['split', 'stack', 'en'].includes(value)) value = defaultLayout;
    layout = value;
    document.documentElement.dataset.layout = layout;
    document.querySelectorAll('[data-layout-choice]').forEach((el) => {
      el.setAttribute('aria-pressed', String(el.dataset.layoutChoice === layout));
    });
    closeWord();
    remember('layout', layout);
  }

  function openDrawer(open) {
    const sb = $('sidebar');
    const bd = $('drawer-backdrop');
    sb.classList.toggle('open', open);
    bd.hidden = !open;
    $('catalog-toggle').setAttribute('aria-expanded', String(open));
  }

  function addWords(container, content, section) {
    let cursor = 0;
    for (const match of content.matchAll(wordPattern)) {
      const token = match[0];
      container.append(content.slice(cursor, match.index));
      if (token.startsWith('[[')) {
        const num = token.slice(2, -2);
        const chosen = getSavedAnswer(num);
        let badgeText = num;
        if (chosen && section && section.bank) {
          const item = section.bank.find((b) => b.letter === chosen);
          if (item) badgeText = num + ' ' + item.en;
        }
        const blank = button(badgeText, 'blank' + (chosen ? ' is-filled' : ''));
        blank.dataset.question = num;
        blank.setAttribute('aria-label', '定位第 ' + num + ' 题');
        container.append(blank);
      } else {
        const word = button(token, 'word');
        word.dataset.word = plainKey(token);
        word.tabIndex = -1;
        container.append(word);
      }
      cursor = match.index + token.length;
    }
    container.append(content.slice(cursor));
    const first = container.querySelector('.word');
    if (first) first.tabIndex = 0;
  }

  function addChinese(container, content) {
    let cursor = 0;
    for (const match of content.matchAll(/\[\[(\d+)\]\]/g)) {
      container.append(content.slice(cursor, match.index));
      container.append(node('span', 'blank', match[1]));
      cursor = match.index + match[0].length;
    }
    container.append(content.slice(cursor));
  }

  function pair(en, zh, marker = '', className = '', section = null) {
    const row = node('div', ('row ' + className).trim());
    const left = node('div', 'en');
    left.lang = 'en';
    const right = node('div', 'zh');
    if (marker) {
      left.append(node('span', 'marker', marker));
      right.append(node('span', 'marker', marker));
    }
    addWords(left, en || '', section);
    addChinese(right, zh || '');
    row.append(left, right);
    return row;
  }

  function columnLabels() {
    const labels = node('div', 'column-label');
    labels.append(node('div', 'en', '英文原文'), node('div', 'zh', '中文译文'));
    return labels;
  }

  function paperMatchesQuery(entry, q) {
    if (!q) return true;
    const hay = (entry.key + ' ' + label(entry.key) + ' ' + (entry.titles || '')).toLowerCase();
    return hay.includes(q);
  }

  function updateCatalog() {
    const list = $('catalog');
    list.replaceChildren();
    const year = $('year').value;
    const query = ($('search-paper').value || '').trim().toLowerCase();
    let lastGroup = '';
    let group = null;

    for (const entry of currentCatalog()) {
      if (year !== 'all' && !entry.key.startsWith(year + '-')) continue;
      if (!paperMatchesQuery(entry, query)) continue;
      const [y, m, set] = entry.key.split('-');
      const month = y + '-' + m;
      if (month !== lastGroup) {
        group = node('div', 'catalog-group');
        const postponed = ['2022-09', '2023-03'].includes(month);
        group.append(node('div', 'group-name', y + ' 年 ' + Number(m) + ' 月' + (postponed ? ' · 延期场' : '')));
        list.append(group);
        lastGroup = month;
      }
      const route = button('第 ' + set + ' 套', 'catalog-item');
      const tag = entry.sharedWith ? '同第1套阅读' : '全4篇内置';
      route.append(node('small', '', tag));
      if (entry.key === selected) route.setAttribute('aria-current', 'true');
      route.dataset.exam = entry.key;
      group.append(route);
    }

    if (!list.childElementCount) {
      list.append(node('p', 'group-name', '没有找到匹配的套卷。'));
    }

    const personal = $('imports');
    personal.replaceChildren();
    personal.hidden = imported.length === 0;
    if (!personal.hidden) personal.append(node('div', 'group-name', '已导入双语文章'));
    for (const item of imported) {
      const route = button(item.title, 'catalog-item');
      if (selected === item.key) route.setAttribute('aria-current', 'true');
      route.dataset.exam = item.key;
      personal.append(route);
    }
  }

  function showPaper(key, scroll = true) {
    selected = key;
    selectedPart = 'a';
    showingAnswers = false;
    if (!key.startsWith('import-')) {
      lastPapers[mode] = selected;
      remember('lastPapers', lastPapers);
      remember('lastPart', selectedPart);
    }
    updateCatalog();
    closeWord();
    renderReader();
    openDrawer(false);
    if (scroll) {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  }

  function updatePrevNext() {
    const cat = currentCatalog();
    const idx = cat.findIndex((e) => e.key === selected);
    const nav = $('paper-nav');
    if (idx === -1) {
      nav.hidden = true;
      return;
    }
    nav.hidden = false;
    $('prev-paper').disabled = idx <= 0;
    $('next-paper').disabled = idx >= cat.length - 1;
  }

  function renderReader() {
    const parent = $('reading-content');
    const tabs = $('section-tabs');
    parent.replaceChildren();
    tabs.replaceChildren();

    const ds = currentDataset();
    const importedArticle = imported.find((item) => item.key === selected);
    const titleText = importedArticle ? importedArticle.title : ds.name + ' · ' + label(selected);
    $('exam-title').textContent = titleText;
    $('header-paper').textContent = importedArticle ? importedArticle.title : label(selected);
    updatePrevNext();

    const banner = $('exam-banner');
    if (importedArticle) {
      banner.hidden = true;
      $('reader-tools').hidden = false;
      const sheet = node('article', 'sheet');
      sheet.append(columnLabels(), ...importedArticle.paragraphs.map(({ en, zh }, i) => pair(en, zh, String(i + 1))));
      parent.append(sheet);
      return;
    }

    const entry = getPaperEntry(selected);
    const sections = getExamSections(selected);
    if (!sections || !sections.length) {
      banner.hidden = true;
      parent.append(node('p', 'dialog-tip', '该套卷暂未加载。'));
      return;
    }

    if (entry && entry.sharedWith) {
      banner.hidden = false;
      banner.textContent = '说明：本套' + ds.name + '阅读官方与 ' + label(entry.sharedWith) + ' 同卷，已直接内置全文与解析。';
    } else {
      banner.hidden = true;
    }

    $('reader-tools').hidden = false;
    if (!sections.some((p) => p.id === selectedPart)) {
      selectedPart = sections[0].id;
    }

    for (const part of sections) {
      const toggle = button(part.label);
      toggle.dataset.part = part.id;
      toggle.setAttribute('aria-pressed', String(selectedPart === part.id));
      tabs.append(toggle);
    }

    const section = sections.find((p) => p.id === selectedPart) || sections[0];
    const sheet = node('article', 'sheet');
    const heading = node('div', 'sheet-heading');
    heading.append(
      node('p', 'kicker', ds.code + ' · ' + section.part + ' · ' + section.range + ' 题'),
      node('h3', '', section.title)
    );
    if (section.sharedNote) {
      heading.append(node('p', 'sheet-shared-note', section.sharedNote));
    }
    sheet.append(heading);

    if (section.directionEn) {
      const directions = node('details', 'directions');
      directions.append(node('summary', '', '作答说明'), pair(section.directionEn, section.directions));
      sheet.append(directions);
    }

    sheet.append(columnLabels());
    if (section.heading) {
      sheet.append(pair(section.heading, section.headingZh || section.title, '', 'body-title'));
    }
    for (const [i, paragraph] of section.paragraphs.entries()) {
      const marker = section.id === 'b' ? String.fromCharCode(65 + i) + '.' : String(i + 1);
      sheet.append(pair(paragraph.en, paragraph.zh, marker, '', section));
    }
    if (section.bank) sheet.append(renderBank(section.bank));
    parent.append(sheet, renderQuestions(section));
  }

  function renderBank(bank) {
    const box = node('details', 'word-bank');
    box.open = true;
    box.append(node('summary', '', '词库 A–O'));
    const usedLetters = new Set();
    for (let qn = 26; qn <= 35; qn++) {
      const v = getSavedAnswer(qn);
      if (v) usedLetters.add(v);
    }
    const grid = node('div', 'bank-grid');
    for (const item of bank) {
      const term = node('div', 'bank-term' + (usedLetters.has(item.letter) ? ' is-used' : ''));
      term.dataset.bankLetter = item.letter;
      term.append(node('span', 'marker', item.letter + '.'));
      addWords(term, item.en);
      term.append(node('span', 'bank-zh', (item.pos ? '[' + item.pos + '] ' : '') + item.zh));
      grid.append(term);
    }
    box.append(grid);
    return box;
  }

  function renderQuestions(section) {
    const area = node('section', 'questions');
    area.dataset.simple = String(section.id === 'a');
    const head = node('div', 'questions-head');
    const actions = node('div', 'questions-actions');
    const clearBtn = button('清空作答', 'btn small-btn');
    clearBtn.id = 'clear-section-answers';
    const answerToggle = button(showingAnswers ? '隐藏答案' : '核对答案', 'btn primary');
    answerToggle.id = 'answer-toggle';
    answerToggle.setAttribute('aria-expanded', String(showingAnswers));
    actions.append(clearBtn, answerToggle);
    head.append(node('h3', '', section.id === 'a' ? '答题区' : '题目与作答'), actions);

    const score = node('p', 'score');
    score.id = 'score';
    score.hidden = !showingAnswers;
    score.setAttribute('aria-live', 'polite');

    const list = node('div', 'question-list');
    const paraCount = section.paragraphs.length;
    const paraLetters = Array.from({ length: paraCount }, (_, i) => String.fromCharCode(65 + i));

    for (const q of section.questions) {
      const card = node('section', 'question');
      card.id = 'q-' + q.number;
      if (q.en) {
        card.append(pair(q.en, q.zh || '', String(q.number) + '.'));
      } else {
        const qHead = node('div', 'simple-head');
        qHead.append(node('h4', '', '第 ' + q.number + ' 题'));
        card.append(qHead);
      }
      const savedVal = getSavedAnswer(q.number);
      if (q.options) {
        const options = node('div', 'q-options');
        for (const opt of q.options) {
          const row = pair(opt.en, opt.zh || '');
          const toggle = node('label', 'option-toggle');
          const radio = node('input');
          radio.type = 'radio';
          radio.name = 'answer-' + q.number;
          radio.value = opt.letter;
          radio.dataset.answer = String(q.number);
          radio.checked = savedVal === opt.letter;
          radio.setAttribute('aria-label', '第 ' + q.number + ' 题选 ' + opt.letter);
          toggle.append(radio, opt.letter + '.');
          row.firstElementChild.prepend(toggle);
          row.lastElementChild.prepend(node('span', 'marker', opt.letter + '.'));
          options.append(row);
        }
        card.append(options);
      } else {
        const inputRow = node('label', 'select-answer', section.id === 'a' ? '选择词项' : '匹配段落');
        const select = node('select');
        select.dataset.answer = String(q.number);
        select.append(new Option('请选择', ''));
        const choices = section.bank
          ? section.bank.map((item) => [item.letter, item.letter + ' · ' + item.en])
          : paraLetters.map((letter) => [letter, letter + ' 段']);
        for (const [value, name] of choices) select.append(new Option(name, value));
        select.value = savedVal;
        inputRow.append(select);
        card.append(inputRow);
      }
      const note = node('p', 'q-note');
      note.id = 'note-' + q.number;
      note.hidden = true;
      card.append(note);
      list.append(card);
    }
    area.append(head, score, list);
    return area;
  }

  function refreshBlanksAndBank(section) {
    if (!section || section.id !== 'a' || !section.bank) return;
    const used = new Set();
    for (const q of section.questions) {
      const chosen = getSavedAnswer(q.number);
      if (chosen) used.add(chosen);
      const btn = document.querySelector('.blank[data-question="' + q.number + '"]');
      if (btn) {
        const item = section.bank.find((b) => b.letter === chosen);
        btn.textContent = item ? q.number + ' ' + item.en : String(q.number);
        btn.classList.toggle('is-filled', Boolean(item));
      }
    }
    document.querySelectorAll('.bank-term[data-bank-letter]').forEach((el) => {
      el.classList.toggle('is-used', used.has(el.dataset.bankLetter));
    });
  }

  function updateAnswers() {
    const sections = getExamSections(selected);
    const section = sections && sections.find((p) => p.id === selectedPart);
    if (!section) return;
    const toggle = $('answer-toggle');
    toggle.textContent = showingAnswers ? '隐藏答案' : '核对答案';
    toggle.setAttribute('aria-expanded', String(showingAnswers));
    const score = $('score');
    score.hidden = !showingAnswers;
    let correct = 0;
    let answered = 0;
    for (const q of section.questions) {
      const note = $('note-' + q.number);
      note.hidden = !showingAnswers;
      const chosen = getSavedAnswer(q.number);
      if (chosen) answered++;
      if (chosen === q.key) correct++;
      if (!showingAnswers) continue;
      note.dataset.wrong = String(Boolean(chosen) && chosen !== q.key);
      let prefix = '参考答案 ' + q.key;
      if (section.bank) {
        const item = section.bank.find((b) => b.letter === q.key);
        if (item) prefix += ') ' + item.en;
      }
      if (chosen) {
        prefix += chosen === q.key ? ' ✓' : '（你的选择：' + chosen + '）';
      }
      note.textContent = prefix + (q.note ? '\n' + q.note : '');
    }
    score.textContent = answered
      ? '答对 ' + correct + ' / ' + answered + ' 道已答题 · 共 ' + section.questions.length + ' 题'
      : '已显示本节参考答案（共 ' + section.questions.length + ' 题）。';
  }

  function lookup(key) {
    const ds = currentDataset();
    const entry = getPaperEntry(selected);
    const effectiveKey = entry && entry.sharedWith ? entry.sharedWith : selected;
    const paperGloss = ds.glosses[effectiveKey] && ds.glosses[effectiveKey][selectedPart];
    const contextMeaning = getWord(paperGloss, key);
    if (contextMeaning) return { meaning: contextMeaning, detail: '本篇语境' };

    const clean = key.replace(/'s$/, '');
    const direct = getWord(dictionary, key);
    if (direct) return { meaning: direct, detail: '离线词典' };

    const candidates = [
      getWord(aliases, key),
      clean !== key ? clean : '',
      clean !== key ? getWord(aliases, clean) : '',
      key.replace(/ise$/, 'ize'),
      key.replace(/ised$/, 'ized'),
      key.replace(/ising$/, 'izing'),
      key.replace(/isation$/, 'ization'),
      key.replace(/our$/, 'or'),
      key.replace(/ies$/, 'y'),
      key.replace(/ied$/, 'y'),
      key.replace(/ves$/, 'f'),
      key.replace(/ves$/, 'fe'),
      key.replace(/ing$/, ''),
      key.replace(/ing$/, 'e'),
      key.replace(/ed$/, ''),
      key.replace(/ed$/, 'e'),
      key.replace(/es$/, ''),
      key.replace(/s$/, ''),
      key.replace(/ier$/, 'y'),
      key.replace(/iest$/, 'y'),
      key.replace(/er$/, ''),
      key.replace(/er$/, 'e'),
      key.replace(/est$/, ''),
      key.replace(/est$/, 'e'),
      key.replace(/ly$/, ''),
      key.replace(/ily$/, 'y'),
      key.replace(/([a-z])\1(ed|ing|er|est)$/, '$1'),
      ...key.split('-').filter((p) => p.length > 2)
    ];

    for (const c of candidates) {
      if (!c || c === key) continue;
      const m = getWord(dictionary, c);
      if (m) return { meaning: m, detail: '参考词形 · ' + c };
      const a = getWord(aliases, c);
      if (a && getWord(dictionary, a)) {
        return { meaning: getWord(dictionary, a), detail: '参考词形 · ' + a };
      }
    }
    return { meaning: '离线词典暂未收录该专有名词或生僻词形。', detail: '未收录', missing: true };
  }

  function closeWord(focus = false) {
    if (!selectedWord) return;
    selectedWord.anchor.classList.remove('is-active');
    if (focus && selectedWord.anchor.isConnected) selectedWord.anchor.focus();
    selectedWord = null;
    $('word-pop').hidden = true;
  }

  function positionWord() {
    if (!selectedWord) return;
    if (window.innerWidth <= 820) return;
    const anchor = selectedWord.anchor.getBoundingClientRect();
    if (anchor.bottom < 0 || anchor.top > innerHeight) {
      closeWord();
      return;
    }
    const pop = $('word-pop');
    const x = Math.max(10, Math.min(anchor.left, innerWidth - pop.offsetWidth - 10));
    const below = anchor.bottom + 8;
    const y = Math.max(
      8,
      Math.min(
        below + pop.offsetHeight > innerHeight ? anchor.top - pop.offsetHeight - 8 : below,
        innerHeight - pop.offsetHeight - 8
      )
    );
    Object.assign(pop.style, { left: x + 'px', top: y + 'px', bottom: 'auto' });
  }

  function openWord(anchor) {
    if (selectedWord && selectedWord.anchor === anchor) {
      closeWord();
      return;
    }
    closeWord();
    const word = anchor.dataset.word;
    const result = lookup(word);
    const display = anchor.textContent;
    selectedWord = { word, display, anchor, ...result };
    anchor.classList.add('is-active');
    $('pop-title').textContent = display;
    $('pop-meta').textContent = result.detail;
    $('pop-meaning').textContent = result.meaning;
    const isSaved = saved.some((item) => item.word === word && item.meaning === result.meaning);
    $('save-word').hidden = Boolean(result.missing);
    $('save-word').textContent = isSaved ? '已加入生词本 ✓' : '加入生词本';
    $('word-pop').hidden = false;
    positionWord();
  }

  function updateSaved() {
    $('saved-count').textContent = String(saved.length);
    $('saved-tools').hidden = saved.length === 0;
    const list = $('saved-list');
    list.replaceChildren();
    if (!saved.length) {
      list.append(node('p', 'dialog-tip', '点击任意英文单词，在释义卡片中点“加入生词本”即可收藏。'));
      return;
    }
    for (const [i, item] of saved.entries()) {
      const entry = node('div', 'saved-item');
      const content = node('div');
      content.append(node('strong', '', item.display), node('p', '', item.meaning));
      const remove = button('移除', 'btn small-btn');
      remove.dataset.remove = String(i);
      entry.append(content, remove);
      list.append(entry);
    }
  }

  function splitParagraphs(value) {
    return value
      .trim()
      .split(/\n[^\S\n]*\n+/)
      .map((p) => p.trim().replace(/\s*\n\s*/g, ' '))
      .filter(Boolean);
  }

  window.__handleAndroidBack = function () {
    for (const id of ['donate-dialog', 'settings-dialog', 'import-dialog', 'saved-dialog']) {
      const dlg = $(id);
      if (dlg && dlg.open) {
        dlg.close();
        return true;
      }
    }
    if (selectedWord) {
      closeWord();
      return true;
    }
    if ($('sidebar').classList.contains('open')) {
      openDrawer(false);
      return true;
    }
    return false;
  };

  document.addEventListener('click', (event) => {
    const target = event.target;
    const word = target.closest('.word');
    if (word) return openWord(word);
    if (!$('word-pop').contains(target)) closeWord();

    const modeOpt = target.closest('[data-mode-choice]');
    if (modeOpt) setMode(modeOpt.dataset.modeChoice);

    const layoutOpt = target.closest('[data-layout-choice]');
    if (layoutOpt) setLayout(layoutOpt.dataset.layoutChoice);

    const themeOpt = target.closest('[data-theme-choice]');
    if (themeOpt) setTheme(themeOpt.dataset.themeChoice);

    const fontOpt = target.closest('[data-font-choice]');
    if (fontOpt) setFontSize(fontOpt.dataset.fontChoice);

    const route = target.closest('[data-exam]');
    if (route) showPaper(route.dataset.exam);

    const part = target.closest('[data-part]');
    if (part) {
      selectedPart = part.dataset.part;
      showingAnswers = false;
      remember('lastPart', selectedPart);
      renderReader();
      window.scrollTo({ top: 0, behavior: 'instant' });
    }

    const blank = target.closest('[data-question]');
    if (blank) {
      const qEl = $('q-' + blank.dataset.question);
      if (qEl) {
        qEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        qEl.querySelector('select')?.focus();
      }
    }

    if (target.id === 'answer-toggle') {
      showingAnswers = !showingAnswers;
      updateAnswers();
    }

    if (target.id === 'clear-section-answers') {
      const sections = getExamSections(selected);
      const section = sections && sections.find((p) => p.id === selectedPart);
      if (section) {
        for (const q of section.questions) {
          delete selections[answerKey(q.number)];
          if (mode === 'cet6') delete selections[selected + ':' + q.number];
        }
        remember('answers', selections);
        showingAnswers = false;
        renderReader();
      }
    }

    const close = target.closest('[data-close]');
    if (close) $(close.dataset.close).close();
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      closeWord(true);
      openDrawer(false);
    }
  });

  document.addEventListener('change', (event) => {
    const field = event.target;
    if (!field.dataset.answer) return;
    if (field.value) selections[answerKey(field.dataset.answer)] = field.value;
    else delete selections[answerKey(field.dataset.answer)];
    remember('answers', selections);
    const sections = getExamSections(selected);
    const section = sections && sections.find((p) => p.id === selectedPart);
    refreshBlanksAndBank(section);
    if (showingAnswers) updateAnswers();
  });

  window.addEventListener('scroll', positionWord, { passive: true });
  window.addEventListener('resize', positionWord);

  $('close-word').addEventListener('click', () => closeWord(true));
  $('save-word').addEventListener('click', () => {
    if (!selectedWord || selectedWord.missing) return;
    const { word, display, meaning } = selectedWord;
    if (!saved.some((item) => item.word === word && item.meaning === meaning)) {
      saved = [{ word, display, meaning }, ...saved];
      remember('saved', saved);
      updateSaved();
    }
    $('save-word').textContent = '已加入生词本 ✓';
  });

  $('saved-list').addEventListener('click', (event) => {
    const remove = event.target.closest('[data-remove]');
    if (!remove) return;
    saved = saved.filter((_, i) => i !== Number(remove.dataset.remove));
    remember('saved', saved);
    updateSaved();
  });

  $('clear-saved').addEventListener('click', () => {
    saved = [];
    remember('saved', saved);
    updateSaved();
  });

  $('catalog-toggle').addEventListener('click', () => {
    openDrawer(!$('sidebar').classList.contains('open'));
  });
  $('close-sidebar').addEventListener('click', () => openDrawer(false));
  $('drawer-backdrop').addEventListener('click', () => openDrawer(false));

  $('quick-mode-toggle').addEventListener('click', () => {
    setMode(mode === 'cet6' ? 'cet4' : 'cet6');
  });

  $('prev-paper').addEventListener('click', () => {
    const cat = currentCatalog();
    const idx = cat.findIndex((e) => e.key === selected);
    if (idx > 0) showPaper(cat[idx - 1].key);
  });
  $('next-paper').addEventListener('click', () => {
    const cat = currentCatalog();
    const idx = cat.findIndex((e) => e.key === selected);
    if (idx >= 0 && idx < cat.length - 1) showPaper(cat[idx + 1].key);
  });

  $('open-saved').addEventListener('click', () => $('saved-dialog').showModal());
  $('open-settings').addEventListener('click', () => $('settings-dialog').showModal());
  $('open-donate').addEventListener('click', () => {
    $('settings-dialog').close();
    $('donate-dialog').showModal();
  });
  $('open-import').addEventListener('click', () => {
    openDrawer(false);
    $('import-dialog').showModal();
  });
  $('settings-open-import').addEventListener('click', () => {
    $('settings-dialog').close();
    $('import-dialog').showModal();
  });

  $('import-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const title = $('import-name').value.trim();
    const english = splitParagraphs($('import-en').value);
    const chinese = splitParagraphs($('import-zh').value);
    const error = $('import-error');
    if (!title || !english.length || english.length !== chinese.length) {
      error.hidden = false;
      error.textContent = '请填写标题并核对段数。当前英文 ' + english.length + ' 段，中文 ' + chinese.length + ' 段。';
      return;
    }
    const article = {
      key: 'import-' + Date.now(),
      title,
      paragraphs: english.map((en, i) => ({ en, zh: chinese[i] }))
    };
    const next = [article, ...imported];
    if (!remember('imported', next)) {
      error.hidden = false;
      error.textContent = '本机存储空间不足，无法保存。';
      return;
    }
    imported = next;
    error.hidden = true;
    event.target.reset();
    $('import-dialog').close();
    showPaper(article.key);
  });

  $('year').addEventListener('change', updateCatalog);
  $('search-paper').addEventListener('input', updateCatalog);

  syncModeUI();
  setTheme(theme);
  setFontSize(fontSize);
  setLayout(layout);
  updateCatalog();
  renderReader();
  updateSaved();
})();
