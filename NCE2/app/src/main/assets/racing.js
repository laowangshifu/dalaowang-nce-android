(function () {
  'use strict';

  var raf = null;
  var game = null;
  var ctx = null;
  var W = 0, H = 0;

  function A() { return window.NCEApp; }
  function esc(s) { return window.NCEExtra.esc(s); }
  function shuffle(a) {
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function fmtLesson(id) { return A().lessonLabel(id); }
  function firstLessonId() {
    var bk = (A().state.index && A().state.index.book) || {};
    return (bk.idOffset || 1) + 1;
  }

  function wordsOfLesson(id) {
    var all = A().state.index.words || [];
    return all.filter(function (w) { return w.l === id; });
  }

  function makeQuestions(words, allWords, mode, count) {
    var pool = shuffle(words.slice());
    var qs = [];
    var n = Math.min(count, Math.max(pool.length, 1));
    for (var i = 0; i < n; i++) {
      var w = pool[i % pool.length];
      if (!w) continue;
      var dir = mode === 'mix' ? (Math.random() < 0.5 ? 'e2c' : 'c2e') : mode;
      var others = shuffle(allWords.filter(function (x) {
        return x.w !== w.w && x.m !== w.m && (dir === 'e2c' ? x.m !== w.m : x.w !== w.w);
      })).slice(0, 3);
      var texts = dir === 'e2c' ? [w.m] : [w.w];
      others.forEach(function (x) { texts.push(dir === 'e2c' ? x.m : x.w); });
      texts = texts.filter(function (t, idx, arr) { return t && arr.indexOf(t) === idx; });
      if (texts.length < 2) continue;
      var opts = shuffle(texts.map(function (t) { return { text: t, ok: t === (dir === 'e2c' ? w.m : w.w) }; }));
      qs.push({
        w: w, dir: dir,
        prompt: dir === 'e2c' ? w.w : w.m,
        sub: dir === 'e2c' ? (w.p || '') + '  ·  选出中文意思' : '选出对应的英文单词',
        opts: opts, answer: dir === 'e2c' ? w.m : w.w
      });
    }
    return qs;
  }

  /* ================= 入口 ================= */
  function render(root) {
    var app = A();
    app.setTitle('单词飞车', true);
    stop();
    var lessons = app.state.index.catalog.filter(function (c) { return app.lessonNo(c.id) > 0; });
    var cur = app.lastLesson() || firstLessonId();
    if (app.lessonNo(cur) <= 0) cur = firstLessonId();
    var best = window.NCEExtra.loadBest();
    var bc = best[cur];
    root.innerHTML =
      '<div class="card hero"><h1>单词飞车</h1><p>用本课单词答题竞速：答对加速，答错减速，冲过终点看正确率。</p></div>' +
      '<div class="card"><div class="section-title">选课</div>' +
      '<select id="rcLesson" class="race-select">' + lessons.map(function (c) {
        return '<option value="' + c.id + '"' + (c.id === cur ? ' selected' : '') + '>第 ' + fmtLesson(c.id) + ' 课 · ' + esc(c.title.replace(/^Lesson [\d&]+ /, '')) + '</option>';
      }).join('') + '</select>' +
      '<div class="section-title" style="margin-top:14px">题型</div>' +
      '<div class="chips" id="rcMode">' +
      '<button class="chip on" data-mode="e2c">英 → 中</button>' +
      '<button class="chip" data-mode="c2e">中 → 英</button>' +
      '<button class="chip" data-mode="mix">混合</button></div>' +
      '<div class="section-title">题量</div>' +
      '<div class="chips" id="rcCount">' +
      '<button class="chip" data-count="10">10 题</button>' +
      '<button class="chip on" data-count="15">15 题</button>' +
      '<button class="chip" data-count="20">20 题</button></div>' +
      '<div class="note-small" id="rcInfo" style="margin:6px 0 12px"></div>' +
      '<button class="btn primary" id="rcStart" style="width:100%;padding:12px;font-size:1em">开始比赛 🏁</button></div>' +
      '<div class="card note-small">玩法：每题 4 个选项，选对速度 +18 km/h 并加分，选错减速回落。做错的单词会自动收进「我的 → 错题本」。</div>';

    var mode = 'e2c', count = 15;
    function refreshInfo() {
      var id = parseInt(document.getElementById('rcLesson').value, 10);
      var ws = wordsOfLesson(id);
      var b = window.NCEExtra.loadBest()[id];
      document.getElementById('rcInfo').textContent = '本课有 ' + ws.length + ' 个单词可出题' +
        (b ? ' · 本课最高分 ' + b.score + '（正确率 ' + b.acc + '%）' : '');
    }
    refreshInfo();
    document.getElementById('rcLesson').onchange = refreshInfo;
    root.querySelectorAll('#rcMode .chip').forEach(function (b) {
      b.onclick = function () {
        mode = b.dataset.mode;
        root.querySelectorAll('#rcMode .chip').forEach(function (x) { x.classList.toggle('on', x === b); });
      };
    });
    root.querySelectorAll('#rcCount .chip').forEach(function (b) {
      b.onclick = function () {
        count = parseInt(b.dataset.count, 10);
        root.querySelectorAll('#rcCount .chip').forEach(function (x) { x.classList.toggle('on', x === b); });
      };
    });
    document.getElementById('rcStart').onclick = function () {
      var id = parseInt(document.getElementById('rcLesson').value, 10);
      start(root, id, mode, count);
    };
  }

  /* ================= 比赛 ================= */
  function start(root, lessonId, mode, count) {
    stop();
    var words = wordsOfLesson(lessonId);
    var all = A().state.index.words || [];
    if (words.length < 4) { alert('这一课的单词太少，换一课试试'); return; }
    var qs = makeQuestions(words, all, mode, count);
    if (!qs.length) { alert('题目生成失败，换一课试试'); return; }

    game = {
      lessonId: lessonId, qs: qs, idx: 0,
      score: 0, combo: 0, maxCombo: 0, correct: 0, wrong: [],
      speed: 60, target: 60, dist: 0, last: 0,
      boost: 0, flash: 0, lock: false, particles: [], msgs: []
    };

    root.innerHTML =
      '<div class="race-hud">' +
      '<div class="hud-cell"><b id="rSpeed">60</b><small>km/h</small></div>' +
      '<div class="hud-cell"><b id="rScore">0</b><small>得分</small></div>' +
      '<div class="hud-cell"><b id="rCombo">0</b><small>连击</small></div>' +
      '<div class="hud-cell"><b id="rIdx">1/' + qs.length + '</b><small>题目</small></div>' +
      '</div>' +
      '<div class="race-canvas-wrap"><canvas id="raceCanvas"></canvas></div>' +
      '<div class="card race-q">' +
      '<div class="race-prompt" id="rPrompt"></div>' +
      '<div class="note-small" id="rSub"></div>' +
      '<div class="race-opts" id="rOpts"></div>' +
      '<div class="race-fb" id="rFb"></div></div>';

    var cv = document.getElementById('raceCanvas');
    ctx = cv.getContext('2d');
    fit();
    window.addEventListener('resize', fit);
    drawQuestion();
    game.last = performance.now();
    raf = requestAnimationFrame(loop);
  }

  function fit() {
    var cv = document.getElementById('raceCanvas');
    if (!cv || !ctx) return;
    var rect = cv.parentElement.getBoundingClientRect();
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    W = Math.max(200, Math.round(rect.width));
    H = Math.max(160, Math.round(rect.height));
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    cv.style.width = W + 'px'; cv.style.height = H + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function drawQuestion() {
    var g = game, q = g.qs[g.idx];
    document.getElementById('rIdx').textContent = (g.idx + 1) + '/' + g.qs.length;
    document.getElementById('rPrompt').textContent = q.prompt;
    document.getElementById('rSub').textContent = q.sub;
    document.getElementById('rFb').textContent = '';
    var letters = 'ABCD';
    var box = document.getElementById('rOpts');
    box.innerHTML = q.opts.map(function (o, i) {
      return '<button class="race-opt" data-i="' + i + '"><span class="race-letter">' + letters[i] + '</span>' + esc(o.text) + '</button>';
    }).join('');
    box.querySelectorAll('.race-opt').forEach(function (b) {
      b.onclick = function () { answer(parseInt(b.dataset.i, 10)); };
    });
  }

  function answer(i) {
    var g = game;
    if (!g || g.lock) return;
    g.lock = true;
    var q = g.qs[g.idx];
    var ok = q.opts[i] && q.opts[i].ok;
    var box = document.getElementById('rOpts');
    box.querySelectorAll('.race-opt').forEach(function (b, k) {
      b.disabled = true;
      if (q.opts[k].ok) b.classList.add('ok');
      else if (k === i) b.classList.add('bad');
    });
    var fb = document.getElementById('rFb');
    if (ok) {
      g.correct++; g.combo++; g.maxCombo = Math.max(g.maxCombo, g.combo);
      g.score += 10 + (g.combo - 1) * 2;
      g.speed = Math.min(240, g.speed + 18);
      g.target = Math.min(240, g.speed + 18);
      g.boost = 1; g.flash = 1;
      g.msgs.push({ text: '+' + (10 + (g.combo - 1) * 2) + '  加速!', t: 0, color: '#58e08a' });
      fb.innerHTML = '<span class="pt-ok">✓ 正确</span>' + (q.w.p ? ' <span class="note-small">' + esc(q.w.p) + '</span>' : '');
      document.getElementById('rScore').textContent = g.score;
      document.getElementById('rCombo').textContent = g.combo;
      setTimeout(next, 620);
    } else {
      g.combo = 0;
      g.target = Math.max(40, Math.round(g.speed * 0.45));
      g.speed = g.target;
      g.flash = 0.6;
      g.wrong.push(q);
      g.msgs.push({ text: '减速 ✗', t: 0, color: '#ef8d7e' });
      fb.innerHTML = '<span class="pt-bad">✗ 正确答案：</span>' + esc(q.answer);
      document.getElementById('rCombo').textContent = 0;
      if (window.NCEPractice) {
        window.NCEPractice.setWrong('race:' + g.lessonId + ':' + q.w.w, g.lessonId,
          '单词飞车 · ' + q.w.w, q.answer);
      }
      setTimeout(next, 1300);
    }
  }

  function next() {
    var g = game;
    if (!g) return;
    g.lock = false;
    g.idx++;
    if (g.idx >= g.qs.length) { finish(); return; }
    drawQuestion();
  }

  function finish() {
    var g = game;
    if (raf) { cancelAnimationFrame(raf); raf = null; }
    var root = A().$( 'content');
    var acc = Math.round(g.correct / g.qs.length * 100);
    var best = window.NCEExtra.loadBest();
    var prev = best[g.lessonId];
    var isBest = !prev || g.score > prev.score;
    if (isBest) { best[g.lessonId] = { score: g.score, acc: acc, ts: Date.now() }; localStorage.setItem('nce1_race_best', JSON.stringify(best)); }
    var wrongHtml = g.wrong.length
      ? g.wrong.map(function (q) {
          return '<div class="word-card"><div class="word-w">' + esc(q.w.w) + '</div><div><div class="word-p">' +
            esc(q.w.p || '') + '</div><div class="word-m">' + esc(q.w.m) + '</div></div></div>';
        }).join('')
      : '<div class="note-small">全部答对，没有错词 🎉</div>';
    root.innerHTML =
      '<div class="card hero"><h1>' + (acc >= 90 ? '🏆 冠军车手' : acc >= 70 ? '🏁 稳稳到终点' : '🚗 再跑一圈会更快') + '</h1>' +
      '<p>第 ' + fmtLesson(g.lessonId) + ' 课 · ' + g.qs.length + ' 题 · 正确率 ' + acc + '%' + (isBest ? ' · 新纪录！' : '') + '</p></div>' +
      '<div class="card"><div class="stat-row">' +
      '<div class="stat"><div class="num">' + g.score + '</div><div class="lbl">得分</div></div>' +
      '<div class="stat"><div class="num">' + acc + '%</div><div class="lbl">正确率</div></div>' +
      '<div class="stat"><div class="num">' + g.maxCombo + '</div><div class="lbl">最高连击</div></div>' +
      '</div><div class="actions" style="margin-top:14px">' +
      '<button class="btn primary" id="rfAgain">再来一局</button>' +
      '<button class="btn" id="rfBack">换一课</button>' +
      '<button class="btn" id="rfMe">去错题本</button></div></div>' +
      '<div class="card"><div class="section-title">本局错词（' + g.wrong.length + '）</div>' + wrongHtml + '</div>';
    document.getElementById('rfAgain').onclick = function () { render(A().$('content')); };
    document.getElementById('rfBack').onclick = function () { render(A().$('content')); };
    document.getElementById('rfMe').onclick = function () { A().go('/me'); };
    var l = g.lessonId;
    game = null;
  }

  /* ================= 画面 ================= */
  function loop(ts) {
    var g = game;
    if (!g) return;
    var dt = Math.min(0.05, (ts - g.last) / 1000);
    if (dt < 0) dt = 0.016;
    g.last = ts;
    g.speed += (g.target - g.speed) * Math.min(1, dt * 2.4);
    if (g.target > 70) g.target -= dt * 1.6;          // 自然回落
    if (g.target < 60) g.target = 60;
    g.dist += g.speed * dt * 0.9;
    if (g.boost > 0) g.boost = Math.max(0, g.boost - dt * 1.6);
    if (g.flash > 0) g.flash = Math.max(0, g.flash - dt * 1.2);
    g.msgs.forEach(function (m) { m.t += dt; });
    g.msgs = g.msgs.filter(function (m) { return m.t < 1.1; });
    var sp = document.getElementById('rSpeed');
    if (sp) sp.textContent = Math.round(g.speed);
    draw(dt, g);
    raf = requestAnimationFrame(loop);
  }

  function draw(dt, g) {
    if (!ctx) return;
    var w = W, h = H;
    var roadL = w * 0.16, roadR = w * 0.84, roadW = roadR - roadL;

    // 草地
    var grd = ctx.createLinearGradient(0, 0, 0, h);
    grd.addColorStop(0, '#16221c'); grd.addColorStop(1, '#1d3327');
    ctx.fillStyle = grd; ctx.fillRect(0, 0, w, h);

    // 两侧移动的路肩
    var per = 90;
    var off = (g.dist * 14) % per;
    ctx.fillStyle = '#243a2c';
    for (var y = -per + off; y < h + per; y += per) {
      ctx.fillRect(0, y, roadL - 10, per / 2);
      ctx.fillRect(roadR + 10, y, w - roadR - 10, per / 2);
    }

    // 路面
    ctx.fillStyle = '#343a42';
    ctx.fillRect(roadL, 0, roadW, h);

    // 边线
    ctx.fillStyle = '#e9edf2';
    ctx.fillRect(roadL + 3, 0, 4, h);
    ctx.fillRect(roadR - 7, 0, 4, h);

    // 车道虚线
    var dash = 60, gap = 44, cyc = dash + gap;
    var scroll = (g.dist * 26) % cyc;
    ctx.fillStyle = 'rgba(245,213,110,.9)';
    for (var yy = -cyc + scroll; yy < h + cyc; yy += cyc) {
      ctx.fillRect(w / 2 - 3, yy, 6, dash);
      ctx.fillStyle = 'rgba(233,237,242,.45)';
      ctx.fillRect(roadL + roadW * 0.25 - 2, yy + 20, 4, dash * 0.6);
      ctx.fillRect(roadL + roadW * 0.75 - 2, yy + 20, 4, dash * 0.6);
      ctx.fillStyle = 'rgba(245,213,110,.9)';
    }

    // 速度线
    if (g.speed > 110) {
      if (Math.random() < Math.min(1, (g.speed - 110) / 120)) {
        g.particles.push({ x: roadL + Math.random() * roadW, y: -20, len: 30 + Math.random() * 60, sp: 600 + g.speed * 4 });
      }
    }
    ctx.strokeStyle = 'rgba(255,255,255,.28)';
    ctx.lineWidth = 2;
    g.particles = g.particles.filter(function (p) {
      p.y += p.sp * dt;
      if (p.y > h + 40) return false;
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x, p.y + p.len); ctx.stroke();
      return true;
    });

    // 车
    var cx = w / 2;
    var cy = h * 0.70;
    var cw = Math.min(74, Math.max(46, w * 0.13));
    var ch = cw * 1.7;
    var tilt = g.flash > 0.3 ? (g.flash - 0.3) * 0.3 : 0;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(tilt);
    // 尾焰
    if (g.boost > 0.05) {
      ctx.globalAlpha = g.boost * 0.8;
      var fg = ctx.createLinearGradient(0, ch / 2, 0, ch / 2 + 46);
      fg.addColorStop(0, 'rgba(255,170,60,.95)'); fg.addColorStop(1, 'rgba(255,90,30,0)');
      ctx.fillStyle = fg;
      ctx.beginPath(); ctx.moveTo(-cw * 0.3, ch / 2); ctx.lineTo(cw * 0.3, ch / 2); ctx.lineTo(cw * 0.12, ch / 2 + 46); ctx.lineTo(-cw * 0.12, ch / 2 + 46); ctx.closePath(); ctx.fill();
      ctx.globalAlpha = 1;
    }
    // 阴影
    ctx.fillStyle = 'rgba(0,0,0,.35)';
    ctx.beginPath(); ctx.ellipse(2, ch * 0.48, cw * 0.52, ch * 0.2, 0, 0, Math.PI * 2); ctx.fill();
    // 车轮
    ctx.fillStyle = '#111';
    ctx.fillRect(-cw / 2 - 4, -ch * 0.36, 8, ch * 0.24);
    ctx.fillRect(cw / 2 - 4, -ch * 0.36, 8, ch * 0.24);
    ctx.fillRect(-cw / 2 - 4, ch * 0.12, 8, ch * 0.26);
    ctx.fillRect(cw / 2 - 4, ch * 0.12, 8, ch * 0.26);
    // 车身
    var bg = ctx.createLinearGradient(-cw / 2, 0, cw / 2, 0);
    bg.addColorStop(0, '#c3352a'); bg.addColorStop(0.5, '#ef5a48'); bg.addColorStop(1, '#b02c22');
    ctx.fillStyle = bg;
    roundRect(ctx, -cw / 2, -ch / 2, cw, ch, cw * 0.2); ctx.fill();
    // 车顶/风挡
    ctx.fillStyle = '#1c2530';
    roundRect(ctx, -cw * 0.32, -ch * 0.20, cw * 0.64, ch * 0.30, 6); ctx.fill();
    ctx.fillStyle = 'rgba(140,200,255,.35)';
    roundRect(ctx, -cw * 0.28, -ch * 0.34, cw * 0.56, ch * 0.13, 5); ctx.fill();
    // 尾灯
    ctx.fillStyle = '#ffd25e';
    ctx.fillRect(-cw * 0.40, -ch * 0.47, cw * 0.18, 6);
    ctx.fillRect(cw * 0.22, -ch * 0.47, cw * 0.18, 6);
    ctx.restore();

    // 浮动提示
    g.msgs.forEach(function (m) {
      var a = 1 - m.t / 1.1;
      ctx.globalAlpha = Math.max(0, a);
      ctx.fillStyle = m.color;
      ctx.font = 'bold 20px -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(m.text, w / 2, h * 0.70 - ch * 0.9 - m.t * 46);
      ctx.globalAlpha = 1;
    });

    // 速度表
    ctx.fillStyle = 'rgba(0,0,0,.35)';
    roundRect(ctx, 12, h - 46, 128, 34, 8); ctx.fill();
    ctx.fillStyle = '#eaf2f8';
    ctx.font = 'bold 18px -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(Math.round(g.speed) + ' km/h', 22, h - 22);
  }

  function roundRect(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }

  function stop() {
    if (raf) { cancelAnimationFrame(raf); raf = null; }
    game = null;
    window.removeEventListener('resize', fit);
  }

  window.NCERacing = { render: render, stop: stop };
})();