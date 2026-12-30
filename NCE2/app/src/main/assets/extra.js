(function () {
  'use strict';

  function A() { return window.NCEApp; }

  function fmtLesson(c) { return A().lessonLabel(c.id); }

  /* ================= 练习中心 ================= */
  function renderHub(root) {
    var app = A();
    app.setTitle('练习中心', false);
    var best = loadBest();
    var bestLine = Object.keys(best).length
      ? '最高分 ' + Math.max.apply(null, Object.keys(best).map(function (k) { return best[k].score || 0; })) + ' 分'
      : '尚未开局';
    var html = '<div class="card hero"><h1>练习中心</h1>' +
      '<p>听页（Tingye）同款训练闭环：精听 → 听写 → 互译 → 开口 → 复盘，全部离线可用。</p></div>' +
      '<div class="card hub-card" data-go="/racing">' +
      '<div class="hub-ico">🏎️</div><div class="hub-main"><div class="hub-t">单词飞车</div>' +
      '<div class="note-small">用本课单词答题竞速，选对加速、选错减速 · ' + bestLine + '</div></div>' +
      '<div class="hub-go">开始 ›</div></div>' +
      '<div class="card hub-card" data-go="/speak">' +
      '<div class="hub-ico">🗣️</div><div class="hub-main"><div class="hub-t">口语陪练</div>' +
      '<div class="note-small">按当前课生成 20 分钟 AI 语音陪练指令，一键复制去练口语</div></div>' +
      '<div class="hub-go">生成 ›</div></div>' +
      '<div class="card hub-card" data-go="/review">' +
      '<div class="hub-ico">📊</div><div class="hub-main"><div class="hub-t">学习复盘</div>' +
      '<div class="note-small">汇总本机学习记录与错题分布，生成一份复盘指令</div></div>' +
      '<div class="hub-go">查看 ›</div></div>' +
      '<div class="card note-small">每一课的「精听与练习」标签里还有：逐句定位、单句循环、0.5×–2× 变速、逐句听写、中译英、英译中。</div>';
    root.innerHTML = html;
    root.querySelectorAll('.hub-card').forEach(function (c) {
      c.onclick = function () { app.go(c.dataset.go); };
    });
  }

  function fmtLessonById(id) { return A().lessonLabel(id); }
  function firstLessonId() {
    var bk = (A().state.index && A().state.index.book) || {};
    return (bk.idOffset || 1) + 1;
  }
  function bookTitle() { return (A().state.index && A().state.index.book && A().state.index.book.title) || '新概念英语第二册'; }

  /* ================= 口语陪练 ================= */
  function renderSpeak(root) {
    var app = A();
    app.setTitle('口语陪练', true);
    var lessons = app.state.index.catalog.filter(function (c) { return app.lessonNo(c.id) > 0; });
    var cur = app.lastLesson() || firstLessonId();
    if (app.lessonNo(cur) <= 0) cur = firstLessonId();
    var html = '<div class="card"><div class="section-title">20 分钟口语陪练指令</div>' +
      '<div class="note-small">选一课，生成一段中文指令；复制后发给支持语音对话的 AI（例如豆包语音通话），它就会按热身 → 情景对话 → 纠错的节奏陪你练。</div>' +
      '<div class="ptools" style="margin-top:10px"><select id="spkLesson">' +
      lessons.map(function (c) {
        return '<option value="' + c.id + '"' + (c.id === cur ? ' selected' : '') + '>第 ' + fmtLesson(c) + ' 课 · ' + esc(c.title.replace(/^Lesson [\d&]+ /, '')) + '</option>';
      }).join('') + '</select></div></div>' +
      '<div class="card" id="spkCard"><div class="empty">选择课次后生成…</div></div>' +
      '<div class="card note-small"><strong>怎么用</strong><br>① 点「复制指令」→ ② 打开 AI 语音对话，把指令粘贴发送 → ③ 等 AI 先开口提问，你再用英文回答；一次只说一句话，不要抢答。</div>';
    root.innerHTML = html;
    var sel = document.getElementById('spkLesson');
    sel.onchange = function () { draw(parseInt(sel.value, 10)); };
    draw(cur);

    function draw(id) {
      app.loadLesson(id).then(function (d) {
        var words = (d.words || []).filter(function (w) { return w.key; }).slice(0, 6).map(function (w) { return w.w; });
        if (words.length < 3) words = (d.words || []).slice(0, 6).map(function (w) { return w.w; });
        var tags = (d.tags || []).slice(0, 3).join('、');
        var ch = d.chinese || '';
        var prompt =
          '我刚学完《' + bookTitle() + '》Lesson ' + fmtLesson(d) + '《' + d.title.replace(/^Lesson [\d&]+ /, '') + '》' +
          (ch ? '（' + ch + '）' : '') + '。\n' +
          '本课语法重点：' + (tags || '课文句型') + '。\n' +
          '本课重点单词：' + (words.join('、') || '见课文') + '。\n\n' +
          '请带我练 20 分钟口语，严格按下面节奏：\n' +
          '① 前 3 分钟：用今天的小事热身，一次只问一个问题，等我回答。\n' +
          '② 中间 12 分钟：扮演我的同学，围绕「' + (ch || d.title.replace(/^Lesson [\d&]+ /, '')) + '」和我做情景对话，尽量用上本课的单词和句型。\n' +
          '③ 最后 5 分钟：挑出我三句不自然的表达，说明地道的说法，让我重新说一遍。\n\n' +
          '要求：全程用英文，语速放慢；我说错时不要打断，等我把一句话说完再纠正；我停顿超过 3 秒你再提示。';
        var c = document.getElementById('spkCard');
        c.innerHTML = '<div class="section-title">第 ' + fmtLesson(d) + ' 课 · 陪练指令</div>' +
          '<textarea id="spkText" class="wb-input" rows="9" readonly>' + esc(prompt) + '</textarea>' +
          '<div class="actions" style="margin-top:10px"><button class="btn primary" id="spkCopy">复制指令</button>' +
          '<button class="btn" id="spkOpen">去这一课</button><span id="spkTip" class="note-small"></span></div>';
        document.getElementById('spkCopy').onclick = function () {
          app.copy(prompt).then(function (ok) {
            document.getElementById('spkTip').textContent = ok ? '已复制，去语音对话里粘贴吧' : '复制失败，请长按文本框手动复制';
          });
        };
        document.getElementById('spkOpen').onclick = function () { app.go('/lesson/' + d.id); };
      });
    }
  }

  /* ================= 学习复盘 ================= */
  function collectStats() {
    var app = A();
    var s = app.state;
    var done = s.done ? s.done.size : 0;
    var wrongMap = (window.NCEPractice && window.NCEPractice.wrong) || {};
    var answers = {};
    try { answers = JSON.parse(localStorage.getItem('nce1_practice_answers') || '{}'); } catch (e) { answers = {}; }
    var cats = { '精听听写': 0, '单词飞车': 0, '其他': 0 };
    var items = [];
    Object.keys(wrongMap).forEach(function (k) {
      var w = wrongMap[k];
      var t = w.t || '';
      var c = '其他';
      if (t.indexOf('听写') >= 0 || t.indexOf('中译英') >= 0 || t.indexOf('英译中') >= 0) c = '精听听写';
      else if (t.indexOf('单词飞车') === 0) c = '单词飞车';
      cats[c]++;
      items.push({ t: t, a: w.a || '', l: w.l || 0, ts: w.ts || 0, c: c });
    });
    items.sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });
    var today = new Date(); today.setHours(0, 0, 0, 0);
    var todayWrong = items.filter(function (x) { return (x.ts || 0) >= today.getTime(); }).length;
    return {
      done: done, wrong: items.length, cats: cats, items: items,
      answers: Object.keys(answers).length, todayWrong: todayWrong,
      last: app.lastLesson() || firstLessonId()
    };
  }

  function renderReview(root) {
    var app = A();
    app.setTitle('学习复盘', true);
    var st = collectStats();
    var lessonsTotal = app.state.index.catalog.filter(function (c) { return app.lessonNo(c.id) > 0; }).length;
    var pct = Math.round(st.done / lessonsTotal * 100);
    var catRows = Object.keys(st.cats).filter(function (k) { return st.cats[k] > 0; })
      .map(function (k) { return '<span class="badge">' + esc(k) + ' ' + st.cats[k] + '</span>'; }).join(' ') || '<span class="note-small">暂无错题</span>';

    var h = '<div class="card"><div class="section-title">今天卡在哪</div><div class="stat-row">' +
      '<div class="stat"><div class="num">' + st.done + '</div><div class="lbl">已学课</div></div>' +
      '<div class="stat"><div class="num">' + st.wrong + '</div><div class="lbl">错题总数</div></div>' +
      '<div class="stat"><div class="num">' + st.todayWrong + '</div><div class="lbl">今天新增</div></div>' +
      '</div><div class="progress-bar" style="margin-top:12px"><div class="progress-fill" style="width:' + pct + '%"></div></div>' +
      '<div class="note-small" style="margin-top:8px">已学进度 ' + pct + '% · 已作答题目 ' + st.answers + ' 道</div>' +
      '<div style="margin-top:10px">' + catRows + '</div></div>';

    h += '<div class="card"><div class="section-title">复盘指令</div>' +
      '<div class="note-small">把这段指令发给 AI，让它用 10 分钟针对你的错题做一次复盘。</div>' +
      '<textarea id="revText" class="wb-input" rows="10" readonly style="margin-top:8px">' + esc(buildReviewPrompt(st)) + '</textarea>' +
      '<div class="actions" style="margin-top:10px"><button class="btn primary" id="revCopy">复制复盘指令</button>' +
      '<span id="revTip" class="note-small"></span></div></div>';

    h += '<div class="card"><div class="section-title">最近的错题（' + Math.min(10, st.items.length) + '/' + st.items.length + '）</div>';
    if (!st.items.length) {
      h += '<div class="note-small">还没有错题。去「精听与练习」或「单词飞车」做几题，错题会自动收进来。</div>';
    } else {
      st.items.slice(0, 10).forEach(function (w) {
        h += '<div class="word-card" data-wl="' + w.l + '"><div class="word-w" style="min-width:0">' + esc(w.t) + '</div>' +
          '<div><div class="word-m">' + esc(w.a || '') + '</div></div></div>';
      });
    }
    h += '</div>';
    root.innerHTML = h;

    document.getElementById('revCopy').onclick = function () {
      app.copy(buildReviewPrompt(st)).then(function (ok) {
        document.getElementById('revTip').textContent = ok ? '已复制' : '复制失败，请长按文本框手动复制';
      });
    };
    root.querySelectorAll('.word-card[data-wl]').forEach(function (r) {
      r.onclick = function () { if (r.dataset.wl && r.dataset.wl !== '0') { app.state.lessonTab = 'practice'; app.go('/lesson/' + r.dataset.wl + '?tab=practice'); } };
    });
  }

  function buildReviewPrompt(st) {
    var cats = Object.keys(st.cats).filter(function (k) { return st.cats[k] > 0; })
      .map(function (k) { return k + ' ' + st.cats[k] + ' 道'; }).join('、');
    var samples = st.items.slice(0, 5).map(function (w, i) {
      return '  ' + (i + 1) + '. ' + w.t + (w.a ? '（参考：' + w.a + '）' : '');
    }).join('\n');
    return '我在学《' + bookTitle() + '》，已学 ' + st.done + ' 课，目前错题 ' + st.wrong + ' 道' +
      (cats ? '，分布：' + cats : '') + '。\n' +
      (samples ? '最近错题：\n' + samples + '\n' : '') +
      '\n请用 10 分钟帮我复盘：\n' +
      '① 先用 3 道题考我上面错题对应的知识点，每次只出一道，等我回答后再判分并讲解；\n' +
      '② 再给我 3 道同类新题（换了词和场景），确认我是真掌握了；\n' +
      '③ 最后用 2 句话总结我今天的薄弱点，并告诉我明天该练什么、怎么练。';
  }

  /* ================= 公共 ================= */
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function loadBest() {
    try { return JSON.parse(localStorage.getItem('nce1_race_best') || '{}'); } catch (e) { return {}; }
  }

  window.NCEExtra = {
    renderHub: renderHub,
    renderSpeak: renderSpeak,
    renderReview: renderReview,
    esc: esc,
    loadBest: loadBest
  };
})();