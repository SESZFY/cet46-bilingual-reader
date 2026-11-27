'use strict';

(function () {
  const datasets = {
    cet6: {
      code: 'CET-6',
      name: '六级',
      catalog: window.CET6_CATALOG || [],
      exams: window.CET6_EXAMS || {},
      writing: window.CET6_WRITING || {},
      translation: window.CET6_TRANSLATION || {},
      listening: window.CET6_LISTENING || {},
      glosses: window.CET6_GLOSSES || {}
    },
    cet4: {
      code: 'CET-4',
      name: '四级',
      catalog: window.CET4_CATALOG || [],
      exams: window.CET4_EXAMS || {},
      writing: window.CET4_WRITING || {},
      translation: window.CET4_TRANSLATION || {},
      listening: window.CET4_LISTENING || {},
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
  function fmtTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) sec = 0;
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
  }

  let mode = restore('mode', 'cet6');
  if (!datasets[mode] || !datasets[mode].catalog.length) {
    mode = datasets.cet6.catalog.length ? 'cet6' : 'cet4';
  }
  const lastPapers = restore('lastPapers', {
    cet6: restore('lastPaper', datasets.cet6.catalog[0]?.key || '2026-06-1'),
    cet4: datasets.cet4.catalog[0]?.key || '2026-06-1'
  });

  function currentDataset() { return datasets[mode]; }
  function currentCatalog() { return currentDataset().catalog; }

  const defaultLayout = window.innerWidth <= 820 ? 'stack' : 'split';
  let selected = lastPapers[mode] || currentCatalog()[0]?.key || '2026-06-1';
  if (!currentCatalog().some((e) => e.key === selected)) {
    selected = currentCatalog()[0]?.key || '2026-06-1';
  }
  let mainPart = restore('mainPart', 'reading'); // 'writing' | 'listening' | 'reading' | 'translation'
  let selectedPart = restore('lastPart', 'a');   // reading sub-tab
  let listenFilter = 'all';                      // 'all' | 'a' | 'b' | 'c'
  let showListenScript = false;
  let showWritingRef = false;
  let showTransRef = false;
  let saved = restore('saved', []);
  let imported = restore('imported', []);
  let selections = restore('answers', {});
  let drafts = restore('drafts', {});
  let showingAnswers = false;
  let selectedWord = null;
  let layout = restore('layout', defaultLayout);
  let theme = restore('theme', 'light');
  let fontSize = restore('fontSize', 'md');

  const fontNames = { sm: '偏小', md: '标准', lg: '较大', xl: '特大' };
  const themeBars = {
    light: { cet6: ['#073b32', '#fffdf9', true], cet4: ['#0a3a4f', '#fffdf9', true] },
    sepia: { cet6: ['#1b4d3f', '#fcf6e8', true], cet4: ['#154659', '#fcf6e8', true] },
    dark:  { cet6: ['#09201c', '#0d1312', false], cet4: ['#0a1f29', '#0d1312', false] }
  };

  // ==================== Audio Controller (Native MediaPlayer + HTML5 fallback) ====================
  const useNativeAudio = Boolean(window.AndroidAudio && typeof window.AndroidAudio.load === 'function');
  const speeds = [0.8, 1.0, 1.2, 1.5];
  const audioState = {
    path: '',
    playing: false,
    positionMs: 0,
    durationMs: 0,
    speed: 1.0,
    scrubbing: false,
    timer: null,
    htmlAudio: null,
    error: ''
  };

  function stopAudio() {
    if (audioState.timer) { clearInterval(audioState.timer); audioState.timer = null; }
    if (useNativeAudio) {
      try { window.AndroidAudio.stop(); } catch {}
    } else if (audioState.htmlAudio) {
      try { audioState.htmlAudio.pause(); audioState.htmlAudio.src = ''; } catch {}
      audioState.htmlAudio = null;
    }
    audioState.path = '';
    audioState.playing = false;
    audioState.positionMs = 0;
    audioState.durationMs = 0;
    audioState.error = '';
  }

  function loadAudioTrack(assetPath) {
    if (assetPath === audioState.path && audioState.durationMs > 0) {
      syncAudioDOM();
      return;
    }
    stopAudio();
    if (!assetPath) return;
    audioState.path = assetPath;
    if (useNativeAudio) {
      try {
        const res = JSON.parse(window.AndroidAudio.load(assetPath));
        if (res && res.ok) {
          audioState.durationMs = res.duration || 0;
          audioState.error = '';
        } else {
          audioState.error = '音频加载失败';
        }
      } catch {
        audioState.error = '音频加载失败';
      }
      syncAudioDOM();
    } else {
      const a = new Audio(assetPath);
      a.preload = 'metadata';
      a.playbackRate = audioState.speed;
      a.addEventListener('loadedmetadata', () => {
        audioState.durationMs = Math.floor((a.duration || 0) * 1000);
        syncAudioDOM();
      });
      a.addEventListener('timeupdate', () => {
        if (!audioState.scrubbing) {
          audioState.positionMs = Math.floor((a.currentTime || 0) * 1000);
          syncAudioDOM();
        }
      });
      a.addEventListener('ended', () => {
        audioState.playing = false;
        syncAudioDOM();
      });
      a.addEventListener('error', () => {
        audioState.error = '浏览器离线 HTML 需在 APK 或本地目录播放音频';
        syncAudioDOM();
      });
      audioState.htmlAudio = a;
      syncAudioDOM();
    }
  }

  function startPollTimer() {
    if (audioState.timer || !useNativeAudio) return;
    audioState.timer = setInterval(() => {
      if (!audioState.path || audioState.scrubbing) return;
      try {
        const st = JSON.parse(window.AndroidAudio.getState());
        audioState.playing = Boolean(st.playing);
        audioState.positionMs = st.position || 0;
        if (st.duration) audioState.durationMs = st.duration;
        syncAudioDOM();
        if (!audioState.playing) {
          clearInterval(audioState.timer);
          audioState.timer = null;
        }
      } catch {}
    }, 250);
  }

  function togglePlay() {
    if (!audioState.path) return;
    if (useNativeAudio) {
      if (audioState.playing) {
        window.AndroidAudio.pause();
        audioState.playing = false;
      } else {
        window.AndroidAudio.play();
        audioState.playing = true;
        startPollTimer();
      }
      syncAudioDOM();
    } else if (audioState.htmlAudio) {
      if (audioState.playing) {
        audioState.htmlAudio.pause();
        audioState.playing = false;
      } else {
        audioState.htmlAudio.play().then(() => {
          audioState.playing = true;
          syncAudioDOM();
        }).catch(() => {
          audioState.error = '音频无法播放';
          syncAudioDOM();
        });
      }
      syncAudioDOM();
    }
  }

  function seekAudioMs(targetMs) {
    const clamped = Math.max(0, Math.min(targetMs, audioState.durationMs || 0));
    audioState.positionMs = clamped;
    if (useNativeAudio) {
      window.AndroidAudio.seekTo(Math.floor(clamped));
    } else if (audioState.htmlAudio) {
      audioState.htmlAudio.currentTime = clamped / 1000;
    }
    syncAudioDOM();
  }

  function cycleSpeed() {
    const idx = speeds.indexOf(audioState.speed);
    audioState.speed = speeds[(idx + 1) % speeds.length];
    if (useNativeAudio) {
      window.AndroidAudio.setSpeed(audioState.speed);
    } else if (audioState.htmlAudio) {
      audioState.htmlAudio.playbackRate = audioState.speed;
    }
    syncAudioDOM();
  }

  window.__onAudioEnded = function () {
    audioState.playing = false;
    audioState.positionMs = audioState.durationMs;
    if (audioState.timer) { clearInterval(audioState.timer); audioState.timer = null; }
    syncAudioDOM();
  };

  function syncAudioDOM() {
    const playBtn = $('audio-play-btn');
    const slider = $('audio-slider');
    const timeEl = $('audio-time');
    const speedBtn = $('audio-speed-btn');
    if (!playBtn || !slider || !timeEl) return;
    playBtn.innerHTML = audioState.playing
      ? '<svg viewBox="0 0 24 24"><rect x="6" y="5" width="4" height="14" rx="1.2" fill="currentColor"/><rect x="14" y="5" width="4" height="14" rx="1.2" fill="currentColor"/></svg>'
      : '<svg viewBox="0 0 24 24"><path d="M8 5.5v13l11-6.5z" fill="currentColor"/></svg>';
    playBtn.setAttribute('aria-label', audioState.playing ? '暂停' : '播放');
    const dur = audioState.durationMs || 0;
    const pos = audioState.positionMs || 0;
    const pct = dur > 0 ? Math.min(100, (pos / dur) * 100) : 0;
    if (!audioState.scrubbing) {
      slider.max = String(dur || 100);
      slider.value = String(pos);
    }
    slider.style.setProperty('--pct', pct.toFixed(2) + '%');
    timeEl.textContent = audioState.error ? audioState.error : (fmtTime(pos / 1000) + ' / ' + fmtTime(dur / 1000));
    if (speedBtn) speedBtn.textContent = audioState.speed.toFixed(1).replace('.0', '') + 'x 倍速';
  }

  // ==================== Helpers ====================
  function getPaperEntry(key) { return currentCatalog().find((e) => e.key === key); }
  function getReadingSections(key) {
    const ds = currentDataset();
    const entry = getPaperEntry(key);
    if (!entry) return null;
    if (entry.sharedWith && ds.exams[entry.sharedWith]) return ds.exams[entry.sharedWith];
    return ds.exams[key] || null;
  }
  function getListeningData(key) {
    const ds = currentDataset();
    const entry = getPaperEntry(key);
    const ref = (entry && entry.listenSharedWith) || key;
    return { data: ds.listening[ref] || null, sharedFrom: ref !== key ? ref : null };
  }
  function answerKey(qNum) { return mode + ':' + selected + ':' + qNum; }
  function getSavedAnswer(qNum) {
    const v = selections[answerKey(qNum)];
    if (v !== undefined) return v;
    if (mode === 'cet6') return selections[selected + ':' + qNum] || '';
    return '';
  }

  function syncSystemBars() {
    if (window.AndroidApp && typeof window.AndroidApp.setSystemBars === 'function') {
      const [s, n, l] = (themeBars[theme] && themeBars[theme][mode]) || themeBars.light.cet6;
      window.AndroidApp.setSystemBars(s, n, l);
    }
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
    document.documentElement.dataset.mode = mode;
    const otherName = mode === 'cet6' ? '四级' : '六级';
    $('brand-level').textContent = ds.code;
    $('hero-level-chip').textContent = '英语' + ds.name + ' · ' + ds.code;
    $('sidebar-title').textContent = '历年' + ds.name + '真题';
    $('quick-mode-toggle').textContent = '切到' + otherName;
    document.querySelectorAll('[data-mode-choice]').forEach((el) => {
      el.setAttribute('aria-pressed', String(el.dataset.modeChoice === mode));
    });
    rebuildYearOptions();
    syncSystemBars();
  }

  function setMode(nextMode, keepSameYearKey = true) {
    if (!datasets[nextMode] || !datasets[nextMode].catalog.length || nextMode === mode) return;
    stopAudio();
    const prevKey = selected;
    mode = nextMode;
    remember('mode', mode);
    const cat = currentCatalog();
    if (keepSameYearKey && !prevKey.startsWith('import-') && cat.some((e) => e.key === prevKey)) {
      selected = prevKey;
    } else if (lastPapers[mode] && cat.some((e) => e.key === lastPapers[mode])) {
      selected = lastPapers[mode];
    } else {
      selected = cat[0].key;
    }
    lastPapers[mode] = selected;
    remember('lastPapers', lastPapers);
    showingAnswers = false;
    showListenScript = false;
    showWritingRef = false;
    showTransRef = false;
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
    syncSystemBars();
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
    $('sidebar').classList.toggle('open', open);
    $('drawer-backdrop').hidden = !open;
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

  function updateCatalog() {
    const list = $('catalog');
    list.replaceChildren();
    const year = $('year').value;
    const query = ($('search-paper').value || '').trim().toLowerCase();
    let lastGroup = '';
    let group = null;

    for (const entry of currentCatalog()) {
      if (year !== 'all' && !entry.key.startsWith(year + '-')) continue;
      if (query) {
        const hay = (entry.key + ' ' + label(entry.key) + ' ' + (entry.titles || '')).toLowerCase();
        if (!hay.includes(query)) continue;
      }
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
      route.append(node('small', '', '听读译写全卷'));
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
    stopAudio();
    selected = key;
    showingAnswers = false;
    showListenScript = false;
    showWritingRef = false;
    showTransRef = false;
    if (!key.startsWith('import-')) {
      lastPapers[mode] = selected;
      remember('lastPapers', lastPapers);
    }
    updateCatalog();
    closeWord();
    renderReader();
    openDrawer(false);
    if (scroll) window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function updatePrevNext() {
    const cat = currentCatalog();
    const idx = cat.findIndex((e) => e.key === selected);
    const nav = $('paper-nav');
    if (idx === -1) { nav.hidden = true; return; }
    nav.hidden = false;
    $('prev-paper').disabled = idx <= 0;
    $('next-paper').disabled = idx >= cat.length - 1;
  }

  // ==================== Renderers ====================
  function renderReader() {
    const parent = $('reading-content');
    const tabs = $('section-tabs');
    const audioSlot = $('audio-bar-slot');
    parent.replaceChildren();
    tabs.replaceChildren();
    audioSlot.replaceChildren();

    const ds = currentDataset();
    const importedArticle = imported.find((item) => item.key === selected);
    $('exam-title').textContent = importedArticle ? importedArticle.title : label(selected);
    $('header-paper').textContent = importedArticle ? importedArticle.title : label(selected);
    updatePrevNext();

    const banner = $('exam-banner');
    $('part-nav').hidden = Boolean(importedArticle);

    if (importedArticle) {
      stopAudio();
      banner.hidden = true;
      $('reader-tools').hidden = false;
      $('layout-options').hidden = false;
      const sheet = node('article', 'sheet');
      sheet.append(columnLabels(), ...importedArticle.paragraphs.map(({ en, zh }, i) => pair(en, zh, String(i + 1))));
      parent.append(sheet);
      return;
    }

    document.querySelectorAll('[data-main-part]').forEach((el) => {
      el.setAttribute('aria-pressed', String(el.dataset.mainPart === mainPart));
    });

    if (mainPart !== 'listening') {
      stopAudio();
    }

    if (mainPart === 'writing') {
      banner.hidden = true;
      $('reader-tools').hidden = true;
      renderWriting(parent, ds.writing[selected]);
    } else if (mainPart === 'listening') {
      renderListening(parent, audioSlot, tabs, banner);
    } else if (mainPart === 'translation') {
      banner.hidden = true;
      $('reader-tools').hidden = true;
      renderTranslation(parent, ds.translation[selected]);
    } else {
      renderReading(parent, tabs, banner);
    }
  }

  function renderWriting(parent, w) {
    if (!w) {
      parent.append(node('p', 'dialog-tip', '本套卷暂无写作数据。'));
      return;
    }
    const ds = currentDataset();
    const sheet = node('article', 'sheet');
    const head = node('div', 'sheet-heading');
    head.append(node('p', 'kicker', ds.code + ' · Part I Writing · 30 分钟'), node('h3', '', w.title || '英语写作真题'));
    sheet.append(head);

    const body = node('div', 'wt-card-body');
    const promptBox = node('div', 'wt-prompt');
    promptBox.lang = 'en';
    addWords(promptBox, w.directions || '');
    body.append(promptBox);

    if (w.task) {
      const tip = node('div', 'wt-outline-item');
      tip.append(node('strong', '', '审题核心'), document.createTextNode(w.task));
      body.append(tip);
    }

    // Interactive writing draft pad with live word counter
    const draftKey = mode + ':w:' + selected;
    const draftWrap = node('div', 'draft-box');
    const draftHead = node('div', 'draft-head');
    const wcSpan = node('span', '', '已写 0 词');
    draftHead.append(node('span', '', '我的写作草稿（自动保存本机）'), wcSpan);
    const ta = node('textarea', 'draft-area');
    ta.lang = 'en';
    ta.placeholder = '在此练习写作（支持离线自动保存）…';
    ta.value = drafts[draftKey] || '';
    const updateWc = () => {
      const words = ta.value.trim() ? ta.value.trim().split(/\s+/).length : 0;
      wcSpan.textContent = '已写 ' + words + ' 词（建议 ' + (mode === 'cet6' ? '150–200' : '120–180') + ' 词）';
    };
    updateWc();
    ta.addEventListener('input', () => {
      drafts[draftKey] = ta.value;
      remember('drafts', drafts);
      updateWc();
    });
    draftWrap.append(draftHead, ta);
    body.append(draftWrap);

    const actions = node('div', 'wt-actions');
    const refBtn = button(showWritingRef ? '隐藏参考范文与解析' : '查看参考范文与解析', 'btn primary');
    refBtn.addEventListener('click', () => { showWritingRef = !showWritingRef; renderReader(); });
    actions.append(refBtn);
    body.append(actions);
    sheet.append(body);

    if (showWritingRef) {
      const refSheet = node('article', 'sheet');
      const rHead = node('div', 'sheet-heading');
      rHead.append(node('p', 'kicker', '高分参考范文 · 双语点词'), node('h3', '', '参考范文与译文'));
      refSheet.append(rHead);
      const essayEn = w.essay || [];
      const essayZh = w.essayZh || [];
      const maxLen = Math.max(essayEn.length, essayZh.length);
      for (let i = 0; i < maxLen; i++) {
        refSheet.append(pair(essayEn[i] || '', essayZh[i] || '', 'P' + (i + 1)));
      }
      if (w.outline && w.outline.length) {
        const block = node('div', 'wt-block');
        block.append(node('h4', '', '谋篇结构与写作思路'));
        const ul = node('ul', 'wt-outline-list');
        for (const it of w.outline) {
          const li = node('li', 'wt-outline-item');
          li.append(node('strong', '', it.title), document.createTextNode(it.detail));
          ul.append(li);
        }
        block.append(ul);
        refSheet.append(block);
      }
      parent.append(sheet, refSheet);
    } else {
      parent.append(sheet);
    }
  }

  function renderTranslation(parent, tr) {
    if (!tr) {
      parent.append(node('p', 'dialog-tip', '本套卷暂无翻译数据。'));
      return;
    }
    const ds = currentDataset();
    const sheet = node('article', 'sheet');
    const head = node('div', 'sheet-heading');
    head.append(node('p', 'kicker', ds.code + ' · Part IV Translation · 30 分钟'), node('h3', '', tr.title || '汉译英段落翻译'));
    sheet.append(head);

    const body = node('div', 'wt-card-body');
    const stemBox = node('div', 'wt-prompt is-zh');
    stemBox.textContent = tr.stem || '';
    body.append(stemBox);

    const draftKey = mode + ':t:' + selected;
    const draftWrap = node('div', 'draft-box');
    const draftHead = node('div', 'draft-head');
    draftHead.append(node('span', '', '我的翻译练习（自动保存本机）'));
    const ta = node('textarea', 'draft-area');
    ta.lang = 'en';
    ta.placeholder = '在此输入英文译文…';
    ta.value = drafts[draftKey] || '';
    ta.addEventListener('input', () => {
      drafts[draftKey] = ta.value;
      remember('drafts', drafts);
    });
    draftWrap.append(draftHead, ta);
    body.append(draftWrap);

    const actions = node('div', 'wt-actions');
    const refBtn = button(showTransRef ? '隐藏参考译文与解析' : '查看参考译文与逐句精讲', 'btn primary');
    refBtn.addEventListener('click', () => { showTransRef = !showTransRef; renderReader(); });
    actions.append(refBtn);
    body.append(actions);
    sheet.append(body);

    if (showTransRef) {
      const refSheet = node('article', 'sheet');
      const rHead = node('div', 'sheet-heading');
      rHead.append(node('p', 'kicker', '高分参考译文 · 点词查义'), node('h3', '', '整篇参考译文与精讲'));
      refSheet.append(rHead);
      refSheet.append(pair(tr.translation || '', tr.stem || '', '译'));
      if (tr.global) {
        const gBlock = node('div', 'wt-block');
        gBlock.append(node('h4', '', '全篇时态与翻译策略'));
        const p = node('div', 'wt-outline-item');
        p.style.whiteSpace = 'pre-line';
        p.textContent = tr.global;
        gBlock.append(p);
        refSheet.append(gBlock);
      }
      if (tr.sentences && tr.sentences.length) {
        const sBlock = node('div', 'wt-block');
        sBlock.append(node('h4', '', '逐句拆解与语法要点'));
        for (const s of tr.sentences) {
          const card = node('div', 'wt-sent-card');
          card.append(node('div', 'sent-zh', s.zh), node('div', 'sent-note', s.note));
          sBlock.append(card);
        }
        refSheet.append(sBlock);
      }
      parent.append(sheet, refSheet);
    } else {
      parent.append(sheet);
    }
  }

  function renderListening(parent, audioSlot, tabs, banner) {
    const ds = currentDataset();
    const { data: lis, sharedFrom } = getListeningData(selected);
    if (sharedFrom) {
      banner.hidden = false;
      banner.textContent = '说明：本套' + ds.name + '听力官方与 ' + label(sharedFrom) + ' 同卷，已直接内置对应音频、原文与解析。';
    } else {
      banner.hidden = true;
    }

    if (!lis) {
      $('reader-tools').hidden = true;
      parent.append(node('p', 'dialog-tip', '本套卷暂无听力数据。'));
      return;
    }

    $('reader-tools').hidden = false;
    $('layout-options').hidden = !showListenScript;

    // Sub-tabs: All / Section A / Section B / Section C
    const filters = [
      ['all', '全部 25 题'],
      ['a', 'Section A'],
      ['b', 'Section B'],
      ['c', 'Section C']
    ];
    for (const [fid, fname] of filters) {
      const b = button(fname);
      b.dataset.listenFilter = fid;
      b.setAttribute('aria-pressed', String(listenFilter === fid));
      tabs.append(b);
    }

    // Build Sticky Audio Player
    const player = node('section', 'audio-player');
    player.setAttribute('aria-label', '听力音频播放器');
    const mainRow = node('div', 'audio-main');
    const playBtn = button('', 'audio-play-btn');
    playBtn.id = 'audio-play-btn';
    playBtn.addEventListener('click', togglePlay);

    const trackArea = node('div', 'audio-track-area');
    const titleRow = node('div', 'audio-title-row');
    titleRow.append(
      node('span', 'audio-title', ds.code + ' 听力真题原声录音'),
      (() => { const t = node('span', 'audio-time', '00:00 / 00:00'); t.id = 'audio-time'; return t; })()
    );
    const slider = node('input', 'audio-slider');
    slider.type = 'range';
    slider.id = 'audio-slider';
    slider.min = '0';
    slider.max = '100';
    slider.value = '0';
    slider.step = '200';
    slider.setAttribute('aria-label', '听力播放进度条');
    slider.addEventListener('input', () => {
      audioState.scrubbing = true;
      const v = Number(slider.value);
      const dur = audioState.durationMs || 1;
      slider.style.setProperty('--pct', Math.min(100, (v / dur) * 100).toFixed(2) + '%');
      const timeEl = $('audio-time');
      if (timeEl) timeEl.textContent = fmtTime(v / 1000) + ' / ' + fmtTime(dur / 1000);
    });
    const finishScrub = () => {
      if (!audioState.scrubbing) return;
      audioState.scrubbing = false;
      seekAudioMs(Number(slider.value));
    };
    slider.addEventListener('change', finishScrub);
    slider.addEventListener('pointerup', finishScrub);
    slider.addEventListener('touchend', finishScrub);
    trackArea.append(titleRow, slider);
    mainRow.append(playBtn, trackArea);

    const ctrlRow = node('div', 'audio-controls-row');
    const leftCtrls = node('div', 'audio-ctrl-group');
    const back5 = button('-5s', 'audio-chip');
    back5.addEventListener('click', () => seekAudioMs(audioState.positionMs - 5000));
    const fwd5 = button('+5s', 'audio-chip');
    fwd5.addEventListener('click', () => seekAudioMs(audioState.positionMs + 5000));
    const spdBtn = button('1x 倍速', 'audio-chip');
    spdBtn.id = 'audio-speed-btn';
    spdBtn.addEventListener('click', cycleSpeed);
    leftCtrls.append(back5, fwd5, spdBtn);

    const scriptBtn = button(showListenScript ? '隐藏听力原文' : '显示双语原文', 'audio-chip' + (showListenScript ? ' is-on' : ''));
    scriptBtn.addEventListener('click', () => {
      showListenScript = !showListenScript;
      renderReader();
    });
    ctrlRow.append(leftCtrls, scriptBtn);
    player.append(mainRow, ctrlRow);
    audioSlot.append(player);

    if (lis.audio) {
      loadAudioTrack(lis.audio);
    }

    // Header actions for listening answers
    const qHead = node('div', 'questions-head');
    const actions = node('div', 'questions-actions');
    const clearBtn = button('清空听力作答', 'btn small-btn');
    clearBtn.id = 'clear-listen-answers';
    const ansToggle = button(showingAnswers ? '隐藏答案与解析' : '核对听力答案', 'btn primary');
    ansToggle.id = 'listen-answer-toggle';
    actions.append(clearBtn, ansToggle);
    qHead.append(node('h3', '', '听力题目（1–25 题）'), actions);
    const scoreEl = node('p', 'score');
    scoreEl.id = 'score';
    scoreEl.hidden = !showingAnswers;
    parent.append(qHead, scoreEl);

    const secs = (lis.sections || []).filter((s) => listenFilter === 'all' || s.id === listenFilter);
    for (const sec of secs) {
      for (const unit of sec.units || []) {
        const sheet = node('article', 'sheet listen-unit');
        const uHead = node('div', 'listen-unit-head');
        uHead.append(
          node('strong', '', sec.label + ' · ' + unit.title),
          node('span', 'listen-unit-sub', unit.heading || '')
        );
        sheet.append(uHead);

        if (showListenScript && unit.lines && unit.lines.length) {
          const scriptBox = node('div', 'listen-script');
          scriptBox.append(columnLabels());
          for (const [i, ln] of unit.lines.entries()) {
            scriptBox.append(pair(ln.en, ln.zh, String(i + 1)));
          }
          sheet.append(scriptBox);
        }

        const qWrap = node('div', 'listen-q-wrap');
        for (const q of unit.questions || []) {
          const card = node('section', 'question');
          card.id = 'q-' + q.number;
          if (showingAnswers || showListenScript) {
            if (q.en || q.zh) {
              const stemBar = node('div', 'listen-stem-bar');
              const enS = node('div', 'en-stem');
              enS.lang = 'en';
              enS.append(node('span', 'marker', q.number + '.'));
              addWords(enS, q.en || '');
              stemBar.append(enS);
              if (q.zh) stemBar.append(node('div', 'zh-stem', q.zh));
              card.append(stemBar);
            }
          } else {
            const qh = node('div', 'simple-head');
            qh.append(node('h4', '', '第 ' + q.number + ' 题'));
            card.append(qh);
          }

          const savedVal = getSavedAnswer(q.number);
          const options = node('div', 'q-options');
          for (const opt of q.options || []) {
            const showZhOpt = showingAnswers || showListenScript;
            const row = pair(opt.en, showZhOpt ? (opt.zh || '') : '');
            if (!showZhOpt) row.lastElementChild.hidden = true;
            const toggle = node('label', 'option-toggle');
            const radio = node('input');
            radio.type = 'radio';
            radio.name = 'answer-' + q.number;
            radio.value = opt.letter;
            radio.dataset.answer = String(q.number);
            radio.checked = savedVal === opt.letter;
            toggle.append(radio, opt.letter + '.');
            row.firstElementChild.prepend(toggle);
            if (showZhOpt) row.lastElementChild.prepend(node('span', 'marker', opt.letter + '.'));
            options.append(row);
          }
          card.append(options);

          const note = node('p', 'q-note');
          note.id = 'note-' + q.number;
          note.hidden = !showingAnswers;
          card.append(note);
          qWrap.append(card);
        }
        sheet.append(qWrap);
        parent.append(sheet);
      }
    }
    if (showingAnswers) updateListeningAnswers(lis);
  }

  function updateListeningAnswers(lis) {
    const score = $('score');
    if (!score || !lis) return;
    score.hidden = !showingAnswers;
    let correct = 0, answered = 0, total = 0;
    for (const sec of lis.sections || []) {
      for (const unit of sec.units || []) {
        for (const q of unit.questions || []) {
          total++;
          const chosen = getSavedAnswer(q.number);
          if (chosen) answered++;
          if (chosen === q.key) correct++;
          const note = $('note-' + q.number);
          if (!note) continue;
          note.hidden = !showingAnswers;
          if (!showingAnswers) continue;
          note.dataset.wrong = String(Boolean(chosen) && chosen !== q.key);
          let prefix = '参考答案 ' + q.key;
          if (chosen) prefix += chosen === q.key ? ' ✓' : '（你的选择：' + chosen + '）';
          note.textContent = prefix + (q.note ? '\n' + q.note : '');
        }
      }
    }
    score.textContent = answered
      ? '答对 ' + correct + ' / ' + answered + ' 道已答题 · 共 ' + total + ' 题'
      : '已显示本套听力参考答案（共 ' + total + ' 题）。';
  }

  function renderReading(parent, tabs, banner) {
    const ds = currentDataset();
    const entry = getPaperEntry(selected);
    const sections = getReadingSections(selected);
    if (!sections || !sections.length) {
      banner.hidden = true;
      $('reader-tools').hidden = true;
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
    $('layout-options').hidden = false;
    if (!sections.some((p) => p.id === selectedPart)) selectedPart = sections[0].id;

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
    if (section.sharedNote) heading.append(node('p', 'sheet-shared-note', section.sharedNote));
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
    if (showingAnswers) updateReadingAnswers();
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
    const paraLetters = Array.from({ length: section.paragraphs.length }, (_, i) => String.fromCharCode(65 + i));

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

  function updateReadingAnswers() {
    const sections = getReadingSections(selected);
    const section = sections && sections.find((p) => p.id === selectedPart);
    if (!section) return;
    const toggle = $('answer-toggle');
    if (toggle) {
      toggle.textContent = showingAnswers ? '隐藏答案' : '核对答案';
      toggle.setAttribute('aria-expanded', String(showingAnswers));
    }
    const score = $('score');
    if (!score) return;
    score.hidden = !showingAnswers;
    let correct = 0, answered = 0;
    for (const q of section.questions) {
      const note = $('note-' + q.number);
      if (!note) continue;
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
      if (chosen) prefix += chosen === q.key ? ' ✓' : '（你的选择：' + chosen + '）';
      note.textContent = prefix + (q.note ? '\n' + q.note : '');
    }
    score.textContent = answered
      ? '答对 ' + correct + ' / ' + answered + ' 道已答题 · 共 ' + section.questions.length + ' 题'
      : '已显示本节参考答案（共 ' + section.questions.length + ' 题）。';
  }

  // ==================== Offline Dictionary ====================
  function lookup(key) {
    const ds = currentDataset();
    if (mainPart === 'reading') {
      const entry = getPaperEntry(selected);
      const eff = entry && entry.sharedWith ? entry.sharedWith : selected;
      const paperGloss = ds.glosses[eff] && ds.glosses[eff][selectedPart];
      const ctx = getWord(paperGloss, key);
      if (ctx) return { meaning: ctx, detail: '本篇语境' };
    }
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
      if (a && getWord(dictionary, a)) return { meaning: getWord(dictionary, a), detail: '参考词形 · ' + a };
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
    if (!selectedWord || window.innerWidth <= 820) return;
    const anchor = selectedWord.anchor.getBoundingClientRect();
    if (anchor.bottom < 0 || anchor.top > innerHeight) { closeWord(); return; }
    const pop = $('word-pop');
    const x = Math.max(10, Math.min(anchor.left, innerWidth - pop.offsetWidth - 10));
    const below = anchor.bottom + 8;
    const y = Math.max(8, Math.min(below + pop.offsetHeight > innerHeight ? anchor.top - pop.offsetHeight - 8 : below, innerHeight - pop.offsetHeight - 8));
    Object.assign(pop.style, { left: x + 'px', top: y + 'px', bottom: 'auto' });
  }

  function openWord(anchor) {
    if (selectedWord && selectedWord.anchor === anchor) { closeWord(); return; }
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
    return value.trim().split(/\n[^\S\n]*\n+/).map((p) => p.trim().replace(/\s*\n\s*/g, ' ')).filter(Boolean);
  }

  window.__handleAndroidBack = function () {
    for (const id of ['donate-dialog', 'settings-dialog', 'import-dialog', 'saved-dialog']) {
      const dlg = $(id);
      if (dlg && dlg.open) { dlg.close(); return true; }
    }
    if (selectedWord) { closeWord(); return true; }
    if ($('sidebar').classList.contains('open')) { openDrawer(false); return true; }
    return false;
  };

  // ==================== Events ====================
  document.addEventListener('click', (event) => {
    const target = event.target;
    const word = target.closest('.word');
    if (word) return openWord(word);
    if (!$('word-pop').contains(target)) closeWord();

    const modeOpt = target.closest('[data-mode-choice]');
    if (modeOpt) setMode(modeOpt.dataset.modeChoice);

    const mpBtn = target.closest('[data-main-part]');
    if (mpBtn) {
      const next = mpBtn.dataset.mainPart;
      if (next !== mainPart) {
        mainPart = next;
        showingAnswers = false;
        remember('mainPart', mainPart);
        closeWord();
        renderReader();
      }
    }

    const lfBtn = target.closest('[data-listen-filter]');
    if (lfBtn) {
      listenFilter = lfBtn.dataset.listenFilter;
      renderReader();
    }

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
      updateReadingAnswers();
    }
    if (target.id === 'listen-answer-toggle') {
      showingAnswers = !showingAnswers;
      renderReader();
    }
    if (target.id === 'clear-section-answers') {
      const sections = getReadingSections(selected);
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
    if (target.id === 'clear-listen-answers') {
      for (let qn = 1; qn <= 25; qn++) delete selections[answerKey(qn)];
      remember('answers', selections);
      showingAnswers = false;
      renderReader();
    }

    const close = target.closest('[data-close]');
    if (close) $(close.dataset.close).close();
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') { closeWord(true); openDrawer(false); }
  });

  document.addEventListener('change', (event) => {
    const field = event.target;
    if (!field.dataset.answer) return;
    if (field.value) selections[answerKey(field.dataset.answer)] = field.value;
    else delete selections[answerKey(field.dataset.answer)];
    remember('answers', selections);
    if (mainPart === 'reading') {
      const sections = getReadingSections(selected);
      const section = sections && sections.find((p) => p.id === selectedPart);
      refreshBlanksAndBank(section);
      if (showingAnswers) updateReadingAnswers();
    } else if (mainPart === 'listening' && showingAnswers) {
      updateListeningAnswers(getListeningData(selected).data);
    }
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
  $('clear-saved').addEventListener('click', () => { saved = []; remember('saved', saved); updateSaved(); });

  $('catalog-toggle').addEventListener('click', () => openDrawer(!$('sidebar').classList.contains('open')));
  $('close-sidebar').addEventListener('click', () => openDrawer(false));
  $('drawer-backdrop').addEventListener('click', () => openDrawer(false));

  $('quick-mode-toggle').addEventListener('click', () => setMode(mode === 'cet6' ? 'cet4' : 'cet6'));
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
  $('open-donate').addEventListener('click', () => { $('settings-dialog').close(); $('donate-dialog').showModal(); });
  $('open-import').addEventListener('click', () => { openDrawer(false); $('import-dialog').showModal(); });
  $('settings-open-import').addEventListener('click', () => { $('settings-dialog').close(); $('import-dialog').showModal(); });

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
    const article = { key: 'import-' + Date.now(), title, paragraphs: english.map((en, i) => ({ en, zh: chinese[i] })) };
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
