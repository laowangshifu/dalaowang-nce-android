(function () {
  'use strict';

  var state = {
    index: null,
    searchIndex: {},
    cache: {},
    done: loadSet('nce1_done'),
    fav: loadSet('nce1_fav'),
    tag: '',
    query: '',
    lessonTab: 'text',
    wordQuery: '',
    searchQuery: '',
    lastId: parseInt(localStorage.getItem('nce1_last') || '76', 10) || 76
  };

  function loadSet(key) {
    try { return new Set(JSON.parse(localStorage.getItem(key) || '[]')); } catch (e) { return new Set(); }
  }
  function saveSet(key, set) { localStorage.setItem(key, JSON.stringify(Array.from(set))); }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function $(id) { return document.getElementById(id); }
  function bridge() { return window.NativeBridge || null; }
  function openExternal(url) {
    if (bridge() && bridge().openExternal) bridge().openExternal(url);
    else window.open(url, '_blank');
  }
  function zhVisible() { return localStorage.getItem('nce1_show_zh') === '1'; }
  function syncZhBtns() {
    document.querySelectorAll('.zh-toggle').forEach(function (b) {
      b.textContent = zhVisible() ? '隐藏译文' : '显示译文';
      b.classList.toggle('on', zhVisible());
    });
  }
  function applyPrefs() {
    var dark = localStorage.getItem('nce1_theme') === 'dark';
    document.body.classList.toggle('dark', dark);
    document.body.classList.toggle('hide-zh', !zhVisible());
    var scale = parseFloat(localStorage.getItem('nce1_font') || '1');
    document.documentElement.style.setProperty('--font-scale', scale);
  }
  applyPrefs();

  function parseHash() {
    var h = location.hash.replace(/^#/, '') || '/catalog';
    var m = h.match(/^\/lesson\/(\d+)(?:\?tab=(\w+))?$/);
    if (m) return { page: 'lesson', id: parseInt(m[1], 10), tab: m[2] || state.lessonTab };
    return { page: h.replace(/^\//, '').split('?')[0] || 'catalog' };
  }
  function go(hash) { location.hash = hash; }
  var PRACTICE_PAGES = { practice: 1, racing: 1, speak: 1, review: 1 };
  function setActiveNav(page) {
    if (PRACTICE_PAGES[page]) page = 'practice';
    document.querySelectorAll('.nav-btn').forEach(function (b) {
      b.classList.toggle('active', b.dataset.tab === page);
    });
  }

  function lessonText(id) { return state.searchIndex[String(id)] || ''; }
  function stars(n) { return '★'.repeat(Math.max(1, Math.min(5, n || 1))); }
  function idOffset() { return (state.index && state.index.book && state.index.book.idOffset) || 1; }
  function lessonNo(id) { return id - idOffset(); }
  function perUnit() { return (state.index && state.index.book && state.index.book.lessonsPerUnit) || 2; }
  function lessonLabel(id) {
    var u = lessonNo(id);
    if (u <= 0) return '序';
    if (perUnit() === 2) return ((u - 1) * 2 + 1) + '&' + ((u - 1) * 2 + 2);
    return String(u);
  }
  function bookShort() { return (state.index && state.index.book && state.index.book.short) || '第二册'; }
  function bookTitle() { return (state.index && state.index.book && state.index.book.title) || '新概念英语第二册'; }
  function firstLessonId() { return idOffset() + 1; }

  function renderCatalog() {
    setActiveNav('catalog');
    $('topTitle').textContent = bookTitle();
    $('backBtn').style.visibility = 'hidden';
    $('topMore').style.visibility = 'visible';
    var cat = state.index.catalog;
    var lessons = cat.filter(function (c) { return lessonNo(c.id) > 0; });
    var learned = lessons.filter(function (c) { return state.done.has(c.id); }).length;
    var pct = Math.round(learned / lessons.length * 100);
    var html = '<div class="card hero"><h1>' + esc(state.index.book.title) + '</h1>' +
      '<div class="sub">' + esc(state.index.book.en) + ' · 全册 ' + lessons.length + ' 课</div>' +
      '<p>' + esc(state.index.book.intro) + '</p>' +
      '<div class="progress-bar"><div class="progress-fill" style="width:' + pct + '%"></div></div>' +
      '<div class="note-small" style="margin-top:6px">已学 ' + learned + ' / ' + lessons.length + ' 单元（' + pct + '%） · 收藏 ' + state.fav.size + '</div></div>';

    html += '<input id="catalogSearch" class="search-input" type="search" placeholder="搜索课次、标题、中文或语法标签" value="' + esc(state.query) + '">';
    html += '<div class="chips"><button class="chip' + (state.tag === '' ? ' on' : '') + '" data-tag="">全部</button>';
    state.index.tags.forEach(function (t) {
      html += '<button class="chip' + (state.tag === t ? ' on' : '') + '" data-tag="' + esc(t) + '">' + esc(t) + '</button>';
    });
    html += '</div><div class="lesson-list">';

    var q = state.query.trim().toLowerCase();
    var shown = cat.filter(function (c) {
      if (state.tag && c.tags.indexOf(state.tag) < 0) return false;
      if (!q) return true;
      return (c.title + ' ' + c.chinese + ' ' + c.tags.join(' ') + ' ' + lessonText(c.id)).toLowerCase().indexOf(q) >= 0;
    });
    if (!shown.length) html += '<div class="empty">没有匹配的课程</div>';
    shown.forEach(function (c) {
      var num = lessonLabel(c.id);
      html += '<div class="lesson-row' + (state.done.has(c.id) ? ' done' : '') + '" data-id="' + c.id + '">' +
        '<div class="lesson-num">' + num + '</div>' +
        '<div class="lesson-main"><div class="lesson-en">' + esc(c.title) + '</div>' +
        (c.chinese ? '<div class="lesson-cn">' + esc(c.chinese) + '</div>' : '') +
        '<div class="lesson-tags">' + c.tags.map(function (t) { return '<span class="tag">' + esc(t) + '</span>'; }).join('') +
        '<span class="star">' + stars(c.difficulty) + '</span></div></div>' +
        '<div>' + (state.fav.has(c.id) ? '<span class="fav">★</span> ' : '') +
        (state.done.has(c.id) ? '<span class="check">✓</span>' : '') + '</div></div>';
    });
    html += '</div>';
    $('content').innerHTML = html;
    $('content').scrollTop = 0;

    $('catalogSearch').addEventListener('input', function (e) {
      state.query = e.target.value;
      var pos = e.target.selectionStart;
      renderCatalog();
      var el = $('catalogSearch');
      el.focus();
      el.setSelectionRange(pos, pos);
    });
    document.querySelectorAll('[data-tag]').forEach(function (b) {
      b.addEventListener('click', function () { state.tag = b.dataset.tag; renderCatalog(); });
    });
    document.querySelectorAll('.lesson-row').forEach(function (r) {
      r.addEventListener('click', function () { state.lessonTab = 'text'; go('/lesson/' + r.dataset.id); });
    });
  }

  function loadLesson(id) {
    if (state.cache[id]) return Promise.resolve(state.cache[id]);
    return fetch('data/lessons/' + id + '.json').then(function (r) { return r.json(); })
      .then(function (d) { state.cache[id] = d; return d; });
  }

  function secondsOf(ts) {
    if (!ts) return 0;
    var m = String(ts).match(/^(?:(\d+):)?(\d+(?:\.\d+)?)$/);
    if (!m) return 0;
    return (parseInt(m[1] || '0', 10) * 60) + parseFloat(m[2]);
  }

  function renderLesson(route) {
    setActiveNav('catalog');
    state.lastId = route.id;
    try { localStorage.setItem('nce1_last', String(route.id)); } catch (e) {}
    $('backBtn').style.visibility = 'visible';
    $('topMore').style.visibility = 'visible';
    $('content').innerHTML = '<div class="empty">加载中…</div>';
    loadLesson(route.id).then(function (d) {
      var item = state.index.catalog.find(function (c) { return c.id === d.id; }) || d;
      $('topTitle').textContent = d.title;
      var audio = d.courseware && d.courseware.audio;
      var h = '<div class="card">' +
        '<div style="font-weight:700;font-size:1.08em">' + esc(d.title) + '</div>' +
        (d.chinese ? '<div class="note-small">' + esc(d.chinese) + '</div>' : '') +
        '<div class="lesson-tags" style="margin-top:6px">' +
        (d.tags || []).map(function (t) { return '<span class="tag">' + esc(t) + '</span>'; }).join('') +
        '<span class="star">' + stars(d.difficulty) + '</span></div>' +
        '<div class="actions" style="margin-top:12px;margin-bottom:0">' +
        '<button class="btn' + (state.done.has(d.id) ? ' primary' : '') + '" id="doneBtn">' + (state.done.has(d.id) ? '✓ 已学' : '标记为已学') + '</button>' +
        '<button class="btn' + (state.fav.has(d.id) ? ' on' : '') + '" id="favBtn">' + (state.fav.has(d.id) ? '★ 已收藏' : '☆ 收藏') + '</button>' +
        (d.courseware && d.courseware.videoUrl ? '<button class="btn" id="videoBtn">视频讲解 ↗</button>' : '') +
        '<button class="btn zh-toggle' + (zhVisible() ? ' on' : '') + '" id="zhBtn">' + (zhVisible() ? '隐藏译文' : '显示译文') + '</button>' +
        '</div></div>';

      if (audio) {
        h += '<div class="card audio-box"><audio id="lessonAudio" controls preload="metadata" src="' + esc(audio) + '"></audio>' +
          '<div class="note-small">课文音频已内置，可离线播放；点击字幕可跳转</div></div>';
      }

      var hasCw = !!(d.courseware && d.courseware.html);
      var tabs = hasCw
        ? [['text', '课文'], ['notes', '讲义笔记'], ['words', '重点词汇'], ['sub', '字幕 / 复述'], ['practice', '精听与练习']]
        : [['notes', '课程介绍'], ['words', '重点词汇']];
      if (!hasCw || !tabs.some(function (t) { return t[0] === route.tab; })) route.tab = tabs[0][0];
      h += '<div class="tabs">' + tabs.map(function (t) {
        return '<button class="tab' + (route.tab === t[0] ? ' on' : '') + '" data-tab="' + t[0] + '">' + t[1] + '</button>';
      }).join('') + '</div>';
      h += '<div class="card" id="tabBody"></div>';
      $('content').innerHTML = h;

      $('doneBtn').addEventListener('click', function () {
        if (state.done.has(d.id)) state.done.delete(d.id); else state.done.add(d.id);
        saveSet('nce1_done', state.done);
        renderLesson(route);
      });
      $('favBtn').addEventListener('click', function () {
        if (state.fav.has(d.id)) state.fav.delete(d.id); else state.fav.add(d.id);
        saveSet('nce1_fav', state.fav);
        renderLesson(route);
      });
      if ($('videoBtn')) $('videoBtn').addEventListener('click', function () { openExternal(d.courseware.videoUrl); });
      $('zhBtn').addEventListener('click', function () {
        localStorage.setItem('nce1_show_zh', zhVisible() ? '0' : '1');
        applyPrefs(); syncZhBtns();
      });
      document.querySelectorAll('.tab').forEach(function (b) {
        b.addEventListener('click', function () { state.lessonTab = b.dataset.tab; go('/lesson/' + d.id + '?tab=' + b.dataset.tab); });
      });

      var body = $('tabBody');
      if (route.tab === 'notes') {
        body.className = 'card notes';
        body.innerHTML = d.notes || '<div class="empty">本单元暂无笔记</div>';
      } else if (route.tab === 'words') {
        body.className = 'card';
        body.innerHTML = '<h3 class="section-title">本课重点词汇（' + (d.words || []).length + '）</h3>' +
          (d.words || []).map(function (w) {
            return '<div class="word-card"><div class="word-w">' + (w.key ? '<span class="key-dot">*</span> ' : '') + esc(w.w) + '</div>' +
              '<div><div class="word-p">' + esc(w.p) + '</div><div class="word-m">' + esc(w.m) + '</div></div></div>';
          }).join('') || '<div class="empty">暂无词汇</div>';
      } else if (route.tab === 'sub') {
        body.className = 'card';
        var subs = (d.courseware && d.courseware.subtitles) || [];
        var sh = '<h3 class="section-title">逐句字幕（' + subs.length + '）</h3>';
        subs.forEach(function (s, i) {
          sh += '<div class="sub-row" data-sec="' + secondsOf(s.t) + '">' +
            '<span class="sub-t">' + esc(s.t) + '</span><span class="sub-en">' + esc(s.en) + '</span>' +
            '<div class="sub-zh">' + esc(s.zh) + '</div></div>';
        });
        if (d.summary) sh += '<div class="zh-only"><h3 class="section-title" style="margin-top:18px">复述本文</h3><div class="notes">' + d.summary + '</div></div>';
        body.innerHTML = sh;
        body.querySelectorAll('.sub-row').forEach(function (r) {
          r.addEventListener('click', function () {
            var a = $('lessonAudio');
            if (a) { a.currentTime = parseFloat(r.dataset.sec); a.play().catch(function () {}); }
          });
        });
      } else if (route.tab === 'practice') {
        body.className = 'card';
        window.NCEPractice.render(body, d);
      } else {
        body.className = 'card';
        var cwHtml = (d.courseware && d.courseware.html) || '';
        if (cwHtml) {
          body.innerHTML = '<h3 class="section-title">课文</h3><div class="dialogue">' + cwHtml + '</div>';
        } else {
          body.innerHTML = '<h3 class="section-title">课程介绍</h3><div class="notes">' + (d.notes || '') + '</div>';
        }
      }
      $('content').scrollTop = 0;
    }).catch(function (e) {
      $('content').innerHTML = '<div class="empty">加载失败：' + esc(e.message) + '</div>';
    });
  }

  function renderWords() {
    setActiveNav('words');
    $('backBtn').style.visibility = 'hidden';
    $('topTitle').textContent = bookShort() + '单词表';
    $('topMore').style.visibility = 'visible';
    var q = state.wordQuery.trim().toLowerCase();
    var words = state.index.words.filter(function (w) {
      return !q || (w.w + ' ' + w.m + ' ' + w.p).toLowerCase().indexOf(q) >= 0;
    });
    var h = '<input id="wordSearch" class="search-input" type="search" placeholder="搜索单词、音标或释义" value="' + esc(state.wordQuery) + '">' +
      '<div class="note-small" style="margin:8px 2px 12px">共 ' + words.length + ' 条（含课文重复词），点击跳转对应课程</div><div class="card">';
    words.slice(0, 500).forEach(function (w) {
      h += '<div class="word-card" data-l="' + w.l + '"><div class="word-w">' + esc(w.w) + '</div>' +
        '<div><div class="word-p">' + esc(w.p) + '</div><div class="word-m">' + esc(w.m) + '</div>' +
        '<div class="note-small">Lesson ' + lessonLabel(w.l) + '</div></div></div>';
    });
    if (words.length > 500) h += '<div class="note-small" style="padding:10px">仅显示前 500 条，请输入关键词缩小范围</div>';
    h += '</div>';
    $('content').innerHTML = h;
    $('wordSearch').addEventListener('input', function (e) {
      state.wordQuery = e.target.value;
      var pos = e.target.selectionStart;
      renderWords();
      var el = $('wordSearch'); el.focus(); el.setSelectionRange(pos, pos);
    });
    document.querySelectorAll('.word-card[data-l]').forEach(function (r) {
      r.addEventListener('click', function () { state.lessonTab = 'words'; go('/lesson/' + r.dataset.l + '?tab=words'); });
    });
  }

  function renderSearch() {
    setActiveNav('search');
    $('backBtn').style.visibility = 'hidden';
    $('topTitle').textContent = '全文搜索';
    $('topMore').style.visibility = 'visible';
    var q = state.searchQuery.trim().toLowerCase();
    var h = '<input id="fullSearch" class="search-input" type="search" placeholder="搜索课文、笔记、语法、单词…" value="' + esc(state.searchQuery) + '">';
    if (q) {
      var hits = state.index.catalog.filter(function (c) {
        return (c.title + ' ' + c.chinese + ' ' + c.tags.join(' ') + ' ' + lessonText(c.id)).toLowerCase().indexOf(q) >= 0;
      });
      h += '<div class="note-small" style="margin:8px 2px">命中 ' + hits.length + ' 个单元</div><div class="lesson-list">';
      hits.forEach(function (c) {
        var text = lessonText(c.id);
        var idx = text.toLowerCase().indexOf(q);
        var snip = idx >= 0 ? text.slice(Math.max(0, idx - 25), idx + 75) : c.title;
        h += '<div class="lesson-row" data-id="' + c.id + '"><div class="lesson-main">' +
          '<div class="lesson-en">' + esc(c.title) + '</div>' +
          '<div class="lesson-cn">' + esc(c.chinese) + '</div>' +
          '<div class="note-small">' + esc(snip) + '</div></div></div>';
      });
      h += '</div>';
    } else {
      var quick = ['private', '一般过去时', '现在完成时', '被动语态', '宾语从句', '虚拟语气'];
      h += '<div class="card"><div class="empty" style="padding:18px 10px 8px">输入关键词，可搜索全部 ' + state.index.catalog.filter(function (c) { return lessonNo(c.id) > 0; }).length + ' 课的课文、讲义与词汇</div>' +
        '<div class="chips" style="justify-content:center;margin-top:6px">' +
        quick.map(function (k) { return '<button class="chip" data-q="' + esc(k) + '">' + esc(k) + '</button>'; }).join('') +
        '</div></div>';
    }
    $('content').innerHTML = h;
    $('fullSearch').addEventListener('input', function (e) {
      state.searchQuery = e.target.value;
      var pos = e.target.selectionStart;
      renderSearch();
      var el = $('fullSearch'); el.focus(); el.setSelectionRange(pos, pos);
    });
    document.querySelectorAll('[data-q]').forEach(function (b) {
      b.addEventListener('click', function () {
        state.searchQuery = b.dataset.q;
        renderSearch();
      });
    });
    document.querySelectorAll('.lesson-row[data-id]').forEach(function (r) {
      r.addEventListener('click', function () { state.lessonTab = 'notes'; go('/lesson/' + r.dataset.id + '?tab=notes'); });
    });
  }

  function renderMe() {
    setActiveNav('me');
    $('backBtn').style.visibility = 'hidden';
    $('topTitle').textContent = '我的学习';
    $('topMore').style.visibility = 'visible';
    var lessons = state.index.catalog.filter(function (c) { return lessonNo(c.id) > 0; });
    var learned = lessons.filter(function (c) { return state.done.has(c.id); }).length;
    var favLessons = lessons.filter(function (c) { return state.fav.has(c.id); });
    var font = parseFloat(localStorage.getItem('nce1_font') || '1');
    var dark = localStorage.getItem('nce1_theme') === 'dark';
    var h = '<div class="card"><div class="stat-row">' +
      '<div class="stat"><div class="num">' + learned + '</div><div class="lbl">已学单元</div></div>' +
      '<div class="stat"><div class="num">' + state.fav.size + '</div><div class="lbl">收藏</div></div>' +
      '<div class="stat"><div class="num">' + learned * perUnit() + '</div><div class="lbl">已学课次</div></div>' +
      '</div></div>';
    h += '<div class="card"><div class="setting-row"><span>正文字号</span><div>' +
      '<button class="btn" id="fontDown">A-</button> <span style="padding:0 8px">' + Math.round(font * 100) + '%</span> ' +
      '<button class="btn" id="fontUp">A+</button></div></div>' +
      '<div class="setting-row"><span>深色模式</span><button class="btn' + (dark ? ' primary' : '') + '" id="themeBtn">' + (dark ? '已开启' : '已关闭') + '</button></div>' +
      '<div class="setting-row"><span>显示译文<br><span class="note-small">关闭后课文与字幕只显示英文原文</span></span><button class="btn' + (zhVisible() ? ' primary' : '') + '" id="zhPrefBtn">' + (zhVisible() ? '已显示' : '仅英文') + '</button></div>' +
      '<div class="setting-row"><span>学习记录</span><button class="btn" id="resetBtn">清空进度</button></div></div>';
    if (favLessons.length) {
      h += '<div class="card"><div class="section-title">收藏的课程</div><div class="lesson-list">';
      favLessons.forEach(function (c) {
        h += '<div class="lesson-row" data-id="' + c.id + '"><div class="lesson-main"><div class="lesson-en">' + esc(c.title) + '</div>' +
          '<div class="lesson-cn">' + esc(c.chinese) + '</div></div></div>';
      });
      h += '</div></div>';
    }
    var wrongs = Object.keys(window.NCEPractice.wrong || {});
    h += '<div class="card"><div class="section-title">错题本（' + wrongs.length + '）</div>';
    if (!wrongs.length) {
      h += '<div class="note-small">在「精听与练习」里做错的句子或题目会自动收进这里。</div>';
    } else {
      wrongs.slice(-30).reverse().forEach(function (k) {
        var w = window.NCEPractice.wrong[k];
        h += '<div class="word-card" data-wl="' + w.l + '"><div class="word-w" style="min-width:0">' +
          esc(w.t) + '</div><div><div class="word-m">' + esc(w.a || '') + '</div></div></div>';
      });
      if (wrongs.length > 30) h += '<div class="note-small" style="padding:8px 0">仅显示最近 30 条</div>';
      h += '<button class="btn" id="clearWrongBtn" style="margin-top:10px">清空错题本</button>';
    }
    h += '</div>';
    h += '<div class="card note-small"><strong>关于本应用</strong><br>' +
      esc(state.index.book.title) + '离线学习包。课文双语字幕与音频整理自夸克英语笔记（ncego.com），精听、单词飞车与口语陪练参考听页（tingye）。<br>' +
      '全部核心内容离线可用；视频讲解为外链，需联网打开。<br>' +
      '学习进度、收藏与偏好仅保存在本机。<br><br>' +
      '<a href="#" id="sourceLink">访问 ncego.com 课程主页 ↗</a></div>';
    $('content').innerHTML = h;
    $('fontDown').addEventListener('click', function () {
      localStorage.setItem('nce1_font', Math.max(0.8, font - 0.1)); applyPrefs(); renderMe();
    });
    $('fontUp').addEventListener('click', function () {
      localStorage.setItem('nce1_font', Math.min(1.5, font + 0.1)); applyPrefs(); renderMe();
    });
    $('themeBtn').addEventListener('click', function () {
      localStorage.setItem('nce1_theme', dark ? 'light' : 'dark'); applyPrefs(); renderMe();
    });
    $('zhPrefBtn').addEventListener('click', function () {
      localStorage.setItem('nce1_show_zh', zhVisible() ? '0' : '1'); applyPrefs(); renderMe();
    });
    $('resetBtn').addEventListener('click', function () {
      if (confirm('确定清空全部已学与收藏记录？')) {
        state.done.clear(); state.fav.clear(); saveSet('nce1_done', state.done); saveSet('nce1_fav', state.fav); renderMe();
      }
    });
    $('sourceLink').addEventListener('click', function (e) {
      e.preventDefault(); openExternal(state.index.book.source);
    });
    if ($('clearWrongBtn')) $('clearWrongBtn').addEventListener('click', function () {
      if (confirm('确定清空全部错题记录？')) { window.NCEPractice.clearWrong(); renderMe(); }
    });
    document.querySelectorAll('.word-card[data-wl]').forEach(function (r) {
      r.addEventListener('click', function () { state.lessonTab = 'practice'; go('/lesson/' + r.dataset.wl + '?tab=practice'); });
    });
    document.querySelectorAll('.lesson-row[data-id]').forEach(function (r) {
      r.addEventListener('click', function () { state.lessonTab = 'text'; go('/lesson/' + r.dataset.id); });
    });
  }

  function route() {
    var r = parseHash();
    if (window.NCERacing) window.NCERacing.stop();
    if (!state.index) {
      setActiveNav(PRACTICE_PAGES[r.page] ? 'practice' : (r.page === 'words' || r.page === 'search' || r.page === 'me' ? r.page : 'catalog'));
      $('content').innerHTML = '<div class="empty">正在加载课程数据…</div>';
      return;
    }
    if (r.page === 'lesson') { renderLesson(r); return; }
    if (r.page === 'words') { setActiveNav('words'); $('topTitle').textContent = bookShort() + '单词表'; $('backBtn').style.visibility = 'hidden'; renderWords(); }
    else if (r.page === 'search') { setActiveNav('search'); $('topTitle').textContent = '全文搜索'; $('backBtn').style.visibility = 'hidden'; renderSearch(); }
    else if (r.page === 'me') { setActiveNav('me'); $('topTitle').textContent = '我的学习'; $('backBtn').style.visibility = 'hidden'; renderMe(); }
    else if (r.page === 'practice') { setActiveNav('practice'); $('topTitle').textContent = '练习中心'; $('backBtn').style.visibility = 'hidden'; window.NCEExtra.renderHub($('content')); $('content').scrollTop = 0; }
    else if (r.page === 'racing') { setActiveNav('practice'); window.NCERacing.render($('content')); $('content').scrollTop = 0; }
    else if (r.page === 'speak') { setActiveNav('practice'); window.NCEExtra.renderSpeak($('content')); $('content').scrollTop = 0; }
    else if (r.page === 'review') { setActiveNav('practice'); window.NCEExtra.renderReview($('content')); $('content').scrollTop = 0; }
    else { setActiveNav('catalog'); $('topTitle').textContent = bookTitle(); $('backBtn').style.visibility = 'hidden'; renderCatalog(); }
  }

  $('backBtn').addEventListener('click', function () {
    var r = parseHash();
    if (PRACTICE_PAGES[r.page] && r.page !== 'practice') go('/practice');
    else if (r.page === 'practice') go('/catalog');
    else go('/catalog');
  });
  $('topMore').addEventListener('click', function () {
    var r = parseHash();
    if (r.page !== 'lesson' && r.page !== 'catalog') go('/me');
    else go('/catalog');
  });
  document.querySelectorAll('.nav-btn').forEach(function (b) {
    b.addEventListener('click', function () { go('/' + b.dataset.tab); });
  });
  window.addEventListener('hashchange', route);

  function boot() {
    route();
    Promise.all([
      fetch('data/index.json').then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      }),
      fetch('data/search.json').then(function (r) { return r.json(); }).catch(function () { return {}; })
    ]).then(function (res) {
      state.index = res[0];
      state.searchIndex = res[1];
      if (!state.index.catalog.some(function (c) { return c.id === state.lastId; })) state.lastId = firstLessonId();
      route();
    }).catch(function (e) {
      $('content').innerHTML = '<div class="card"><div class="empty">课程数据加载失败：' + esc(e.message) +
        '<br><button class="btn primary" id="retryBtn" style="margin-top:12px">重新加载</button></div></div>';
      $('retryBtn').addEventListener('click', boot);
    });
  }
  function copyText(text) {
    return new Promise(function (resolve) {
      function bridgeCopy() {
        try {
          if (bridge() && bridge().copy) { bridge().copy(text); return true; }
        } catch (e) {}
        try {
          var ta = document.createElement('textarea');
          ta.value = text;
          ta.setAttribute('readonly', '');
          ta.style.position = 'fixed'; ta.style.left = '-9999px'; ta.style.top = '0';
          document.body.appendChild(ta);
          ta.select(); ta.setSelectionRange(0, text.length);
          var ok = document.execCommand('copy');
          document.body.removeChild(ta);
          return ok;
        } catch (e2) { return false; }
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { resolve(true); }).catch(function () { resolve(bridgeCopy()); });
      } else {
        resolve(bridgeCopy());
      }
    });
  }

  function setTitle(title, showBack) {
    $('topTitle').textContent = title;
    $('backBtn').style.visibility = showBack ? 'visible' : 'hidden';
  }

  window.NCEApp = {
    lessonLabel: lessonLabel,
    lessonNo: lessonNo,
    bookShort: bookShort,
    state: state,
    go: go,
    esc: esc,
    $: $,
    loadLesson: loadLesson,
    openExternal: openExternal,
    copy: copyText,
    setTitle: setTitle,
    lastLesson: function () { return state.lastId || firstLessonId(); }
  };

  boot();
})();
