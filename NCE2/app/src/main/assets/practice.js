(function () {
  'use strict';

  var LS = localStorage;
  var answers = loadMap('nce1_practice_answers');
  var wrong = loadMap('nce1_practice_wrong');
  var sub = 'listen';

  function loadMap(k) {
    try { return JSON.parse(LS.getItem(k) || '{}'); } catch (e) { return {}; }
  }
  function saveMap(k, v) { LS.setItem(k, JSON.stringify(v)); }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function norm(s) {
    return String(s == null ? '' : s).normalize('NFKC').toLowerCase()
      .replace(/[’‘]/g, "'").replace(/[‐‑–—]/g, '-')
      .replace(/[.,!?;:"，。！？、/]+/g, ' ').replace(/\s+/g, ' ').trim();
  }
  function setWrong(key, lesson, label, answer) {
    if (!key) return;
    if (answer === undefined) delete wrong[key];
    else wrong[key] = { l: lesson, t: label, a: answer, ts: Date.now() };
    saveMap('nce1_practice_wrong', wrong);
  }
  function audio() { return document.getElementById('lessonAudio'); }
  function fmt(sec) {
    var s = Math.max(0, Math.floor(sec || 0));
    return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
  }
  function roman(i) { return ['Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ', 'Ⅴ', 'Ⅵ', 'Ⅶ', 'Ⅷ'][i] || (i + 1); }

  function render(root, d) {
    var p = d.practice;
    if (!p) { root.innerHTML = '<div class="empty">本课暂无练习</div>'; return; }
    var tabs = [['listen', '精听听写']];
    if ((p.grammar || []).length) tabs.push(['grammar', '剑桥练习']);
    if (p.wb) tabs.push(['wb', '一课一练']);
    if (!tabs.some(function (t) { return t[0] === sub; })) sub = 'listen';
    root.innerHTML = '<div class="ptabs">' +
      tabs.map(function (t) {
        return '<button class="ptab' + (sub === t[0] ? ' on' : '') + '" data-sub="' + t[0] + '">' + t[1] + '</button>';
      }).join('') + '</div><div id="pbody"></div>';
    root.querySelectorAll('.ptab').forEach(function (b) {
      b.addEventListener('click', function () {
        sub = b.dataset.sub;
        var a = audio(); if (a) a.pause();
        render(root, d);
      });
    });
    var body = document.getElementById('pbody');
    if (sub === 'listen') renderListen(body, d, p);
    else if (sub === 'grammar') renderGrammar(body, d, p);
    else renderWorkbook(body, d, p);
  }

  /* ---------------- 精听与听写 ---------------- */
  function renderListen(root, d, p) {
    var lines = p.lines || [];
    var cur = 0;
    var loop = true, rate = 1, showZh = (localStorage.getItem('nce1_show_zh') === '1'), mode = 'dict';
    var lessonLabel = (window.NCEApp && window.NCEApp.lessonLabel) ? window.NCEApp.lessonLabel(d.id) : ((d.id - 1) * 2 - 1 + '&' + (d.id - 1) * 2);
    var a = audio();

    function promptText(ln) {
      if (mode === 'zh2en') return ln.zh || ln.en;
      if (mode === 'en2zh') return ln.en;
      return '';
    }
    function answerText(ln) {
      if (mode === 'en2zh') return ln.zh || ln.en;
      return ln.en;
    }
    function isEnglish() { return mode !== 'en2zh'; }

    function draw() {
      var ln = lines[cur] || { s: 0, e: 0, en: '', zh: '' };
      var key = 'dict:' + d.id + ':' + cur + ':' + mode;
      var h = '<div class="card">' +
        '<div class="note-small">第 ' + (cur + 1) + ' / ' + lines.length + ' 句 · ' + fmt(ln.s) + '–' + fmt(ln.e) + '</div>' +
        '<div class="ptools">' +
        '<label><input type="checkbox" id="ptLoop"' + (loop ? ' checked' : '') + '> 单句循环</label>' +
        '<label><input type="checkbox" id="ptZh"' + (showZh ? ' checked' : '') + '> 显示译文</label>' +
        '<select id="ptRate">' + [0.5, 0.75, 1, 1.25, 1.5, 2].map(function (r) {
          return '<option value="' + r + '"' + (rate === r ? ' selected' : '') + '>' + r + '× 语速</option>';
        }).join('') + '</select>' +
        '<select id="ptMode">' +
        [['dict', '逐句听写'], ['zh2en', '中译英'], ['en2zh', '英译中']].map(function (m) {
          return '<option value="' + m[0] + '"' + (mode === m[0] ? ' selected' : '') + '>' + m[1] + '</option>';
        }).join('') + '</select></div>';
      if (promptText(ln)) h += '<div class="pt-prompt">' + esc(promptText(ln)) + '</div>';
      h += '<div class="actions" style="margin:10px 0">' +
        '<button class="btn primary" id="ptPlay">▶ 播放本句</button>' +
        '<button class="btn" id="ptReveal">显示答案</button>' +
        '<button class="btn" id="ptNext">下一句 →</button></div>' +
        '<input id="ptInput" class="search-input" autocomplete="off" spellcheck="false" placeholder="' +
        (isEnglish() ? '输入听到的英文句子…' : '输入中文意思…') + '" value="' + esc(answers[key] || '') + '">' +
        '<div class="actions" style="margin:10px 0 0"><button class="btn primary" id="ptCheck">核对</button>' +
        '<span id="ptFeedback" class="note-small"></span></div>' +
        '<div id="ptAnswer" class="pt-solution" hidden></div></div>';

      h += '<div class="card"><div class="section-title">逐句定位（' + lines.length + '）</div><div class="pt-lines">';
      lines.forEach(function (l, i) {
        h += '<div class="pt-line' + (i === cur ? ' on' : '') + '" data-i="' + i + '">' +
          '<span class="sub-t">' + fmt(l.s) + '</span><span class="sub-en">' + esc(l.en) + '</span>' +
          (showZh && l.zh ? '<div class="sub-zh">' + esc(l.zh) + '</div>' : '') + '</div>';
      });
      h += '</div></div>';
      root.innerHTML = h;

      document.getElementById('ptLoop').onchange = function (e) { loop = e.target.checked; };
      document.getElementById('ptZh').onchange = function (e) { showZh = e.target.checked; draw(); };
      document.getElementById('ptRate').onchange = function (e) { rate = parseFloat(e.target.value); if (a) a.playbackRate = rate; };
      document.getElementById('ptMode').onchange = function (e) { mode = e.target.value; draw(); };
      document.getElementById('ptPlay').onclick = function () { playLine(cur); };
      document.getElementById('ptNext').onclick = function () { cur = Math.min(lines.length - 1, cur + 1); draw(); };
      document.getElementById('ptReveal').onclick = function () {
        var el = document.getElementById('ptAnswer');
        el.innerHTML = '<strong>参考答案：</strong>' + esc(answerText(ln)) +
          (ln.zh && mode !== 'en2zh' ? '<br><span class="note-small">' + esc(ln.zh) + '</span>' : '');
        el.hidden = false;
      };
      var input = document.getElementById('ptInput');
      input.oninput = function () { answers[key] = input.value; saveMap('nce1_practice_answers', answers); };
      document.getElementById('ptCheck').onclick = function () {
        var given = input.value.trim();
        var ref = answerText(ln);
        var ok = norm(given) === norm(ref);
        if (!ok && mode === 'en2zh' && given && (norm(ref).indexOf(norm(given)) >= 0 || norm(given).indexOf(norm(ref)) >= 0)) ok = true;
        var fb = document.getElementById('ptFeedback');
        if (ok) {
          fb.innerHTML = '<span class="pt-ok">✓ 正确</span>';
          setWrong(key, d.id, 'Lesson ' + lessonLabel + ' 第 ' + (cur + 1) + ' 句', undefined);
        } else {
          fb.innerHTML = '<span class="pt-bad">✗ 再试试</span> 参考：' + esc(ref);
          setWrong(key, d.id, 'Lesson ' + lessonLabel + ' 第 ' + (cur + 1) + ' 句 · ' +
            ({ dict: '听写', zh2en: '中译英', en2zh: '英译中' }[mode]), ref);
        }
      };
      input.onkeydown = function (e) {
        if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); document.getElementById('ptCheck').click(); }
      };
      root.querySelectorAll('.pt-line').forEach(function (r) {
        r.onclick = function () { cur = parseInt(r.dataset.i, 10); draw(); playLine(cur); };
      });
    }

    function playLine(i) {
      if (!a || !lines[i]) return;
      a.playbackRate = rate;
      a.currentTime = lines[i].s;
      a.play().catch(function () {});
    }

    if (a) {
      a.ontimeupdate = function () {
        if (a.paused || !lines[cur]) return;
        var ln = lines[cur];
        if (a.currentTime >= ln.e) {
          if (loop) { a.currentTime = ln.s; }
          else if (cur + 1 < lines.length) {
            cur++;
            a.currentTime = lines[cur].s;
            draw();
          } else { a.pause(); }
        }
      };
    }
    draw();
  }

  /* ---------------- 剑桥练习（可复用渲染器） ---------------- */
  function renderGrammar(root, d, p) {
    renderGramLines(root, {
      lines: p.grammar || [],
      lessonId: d.id,
      prefix: 'gram:' + d.id,
      title: '剑桥练习 · Unit ' + p.unit[0] + (p.unit[0] === p.unit[1] ? '' : '–' + p.unit[1]),
      note: '在空格中填入答案，多空用 / 分隔；提交后自动批改。',
      label: '剑桥练习'
    });
  }

  /* 通用语法题库渲染：lines 为带 [答案|备选] 的题库行 */
  function renderGramLines(root, opt) {
    var lines = opt.lines || [];
    var prefix = opt.prefix || 'gram';
    var label = opt.label || '语法练习';
    var fields = [];
    var sec = '';
    var h = '<div class="card"><div class="section-title">' + esc(opt.title || '语法练习') + '</div>' +
      (opt.note ? '<div class="note-small">' + esc(opt.note) + '</div>' : '');
    lines.forEach(function (line) {
      if (line.startsWith('## ')) {
        sec = line.slice(3).split(' ')[0];
        h += '<h3 class="pt-h3">' + esc(line.slice(3)) + '</h3>';
        return;
      }
      if (line.startsWith('> ')) {
        h += '<p class="pt-prompt">' + esc(line.slice(2)) + '</p>';
        return;
      }
      if (line.startsWith('![')) {
        var m = line.match(/\]\(([^)]+)\)/);
        if (m) h += '<img class="pt-fig" src="' + esc(m[1]) + '" alt="练习配图">';
        return;
      }
      var nm = line.match(/^(\d+)\. (.*)$/);
      if (!nm) return;
      var num = nm[1], text = nm[2].replace(/^(第 \d+ 题 )/, '');
      var parts = text.split(/\[([^\]]+)\]/);
      h += '<div class="pt-item" data-item="' + esc(sec + ':' + num) + '"><span class="pt-num">' + num + '.</span> ';
      parts.forEach(function (part, idx) {
        if (idx % 2 === 0) { h += esc(part); return; }
        var alts = part.split('|');
        var key = prefix + ':' + sec + ':' + num + ':' + ((idx + 1) / 2);
        var free = alts.some(function (x) { return x.indexOf('…') >= 0; });
        var f = { key: key, alts: alts, free: free, label: label + ' ' + sec + ' 第 ' + num + ' 题', input: null, out: null };
        fields.push(f);
        h += '<input class="pt-blank" data-key="' + esc(key) + '" autocomplete="off" spellcheck="false" value="' +
          esc(answers[key] || '') + '" placeholder="' + (free ? '自由作答' : '') + '">';
      });
      h += '<div class="pt-feedback"></div></div>';
    });
    h += '<div class="actions" style="margin-top:14px"><button class="btn primary" id="gramSubmit">提交批改</button>' +
      '<span id="gramProgress" class="note-small"></span></div></div>';
    root.innerHTML = h;

    var inputs = root.querySelectorAll('.pt-blank');
    inputs.forEach(function (el, i) {
      fields[i].input = el;
      fields[i].out = el.closest('.pt-item').querySelector('.pt-feedback');
      el.oninput = function () {
        answers[el.dataset.key] = el.value;
        saveMap('nce1_practice_answers', answers);
        updateProgress();
      };
    });
    function updateProgress() {
      var done = fields.filter(function (f) { return f.input.value.trim(); }).length;
      document.getElementById('gramProgress').textContent = '已答 ' + done + ' / ' + fields.length;
    }
    updateProgress();
    document.getElementById('gramSubmit').onclick = function () {
      var ok = 0;
      fields.forEach(function (f) {
        var val = f.input.value.trim();
        if (f.free) { f.out.innerHTML = '<span class="note-small">开放题，请对照参考答案自行核对</span>'; return; }
        var good = !!val && f.alts.some(function (x) { return norm(x) === norm(val); });
        if (good) {
          ok++;
          f.input.classList.remove('pt-bad-input'); f.input.classList.add('pt-ok-input');
          f.out.innerHTML = '<span class="pt-ok">✓ 正确</span>';
          setWrong(f.key, opt.lessonId, f.label, undefined);
        } else {
          f.input.classList.remove('pt-ok-input'); f.input.classList.add('pt-bad-input');
          f.out.innerHTML = '<span class="pt-bad">' + (val ? '✗' : '未答') + '</span> 参考：' +
            esc(f.alts.join(' 或 '));
          setWrong(f.key, opt.lessonId, f.label, f.alts[0]);
        }
      });
      document.getElementById('gramProgress').textContent = '正确 ' + ok + ' / ' + fields.length;
    };
  }

  /* ---------------- 一课一练 ---------------- */
  function renderWorkbook(root, d, p) {
    var wb = p.wb;
    var lesson = (d.id - 1) * 2 - 1;
    var sheet = 'workbook/questions/' + lesson + '.png';
    var firstPage = wb.pages[0], lastPage = wb.pages[1];
    var sw = wb.size[0], sh = wb.size[1];
    var records = [];

    function scan(crop, name, page) {
      var top = crop[0], width = crop[1], height = crop[2];
      return '<button type="button" class="wb-scan" data-page="' + page + '" title="' + esc(name) + '" style="' +
        '--width:' + (width * 0.59) + 'px;--aspect:' + width + ' / ' + height + ';' +
        '--scale:' + (sw / width * 100) + '%;--top:' + (top / Math.max(1, sh - height) * 100) + '%;' +
        '--sheet:url(\'' + sheet + '\')"></button>';
    }
    function field(part, j, i) {
      var num = i + 1, gap = part.kind === 'D';
      var id = (j + 1) + '-' + num;
      var key = 'wb:' + lesson + ':' + id;
      var alts = part.answers[i].split('~');
      var val = answers[key] || '';
      var r = { key: key, alts: alts, label: '一课一练 第 ' + (j + 1) + ' 大题 第 ' + num + (gap ? ' 空' : ' 题'), val: val };
      records.push(r);
      if (part.kind === 'C') {
        var letters = part.prompts ? 'ABCDEFGH'.slice(0, part.answers.length) : 'ABCD';
        return '<div class="wb-choices" data-key="' + esc(key) + '">' + letters.split('').map(function (L) {
          return '<button type="button" class="wb-choice' + (val === L ? ' on' : '') + '" data-v="' + L + '">' + L + '</button>';
        }).join('') + '</div><div class="pt-feedback"></div>';
      }
      var multi = part.kind === 'S' || alts[0].length > 35;
      return (gap ? '<small>' + num + '</small>' : '') +
        (multi ? '<textarea class="wb-input" data-key="' + esc(key) + '" rows="2" placeholder="' +
          (part.title === '翻译句子' ? '写出英文译文' : '填写答案') + '">' + esc(val) + '</textarea>'
          : '<input class="wb-input" data-key="' + esc(key) + '" autocomplete="off" spellcheck="false" placeholder="' +
            (part.title === '翻译句子' ? '写出英文译文' : '填写答案') + '" value="' + esc(val) + '">') +
        '<div class="pt-feedback"></div>';
    }

    var h = '<div class="card"><div class="section-title">第 ' + lesson + '&' + (lesson + 1) + ' 课 · 一课一练</div>' +
      '<div class="actions" style="margin:10px 0"><button class="btn" id="wbOriginal">查看原书题目</button>' +
      '<button class="btn" id="wbKey">参考答案</button>' +
      '<button class="btn primary" id="wbSubmit">提交批改</button>' +
      '<span id="wbProgress" class="note-small"></span></div>' +
      '<div id="wbResults" class="note-small"></div>';
    wb.parts.forEach(function (part, j) {
      h += '<div class="wb-part"><h3 class="pt-h3"><span class="wb-roman">' + roman(j) + '</span>' + esc(part.title) + '</h3>';
      if (part.hint) h += '<div class="wb-hint">' + esc(part.hint) + '</div>';
      var wide = function (answer, i) {
        return part.kind === 'C' || part.kind === 'S' || answer.length > 35 || (part.crops && part.crops[i][1] > 820);
      };
      if (part.dialog) {
        h += '<div class="wb-passage">';
        part.dialog.split('\n').forEach(function (line) {
          var idx = 0;
          h += '<p>' + line.split('_').map(function (frag, k) {
            return (k ? '<span class="wb-gap">' + (idx < part.answers.length ? field(part, j, idx++) : '') + '</span>' : '') + esc(frag);
          }).join('') + '</p>';
        });
        h += '</div>';
      } else {
        if (part.figure) h += '<div style="margin:8px 0">' + scan(part.figure, part.title, part.pages[0]) + '</div>';
        if (part.crops) {
          part.answers.forEach(function (answer, i) {
            h += '<div class="wb-item' + (wide(answer, i) ? ' wb-wide' : '') + '">' +
              scan(part.crops[i], part.title + ' 第 ' + (i + 1) + ' 题', part.pages[i]) +
              field(part, j, i) + '</div>';
          });
        } else {
          part.answers.forEach(function (answer, i) {
            h += '<div class="wb-item' + (wide(answer, i) ? ' wb-wide' : '') + '">' +
              '<span class="wb-prompt">' + (i + 1) + '. ' + esc(part.prompts ? part.prompts[i] : '') + '</span>' +
              field(part, j, i) + '</div>';
          });
        }
      }
      h += '</div>';
    });
    h += '</div>';
    root.innerHTML = h;

    root.querySelectorAll('.wb-scan').forEach(function (b) {
      b.onclick = function () { showViewer(parseInt(b.dataset.page, 10), false); };
    });
    root.querySelectorAll('.wb-input').forEach(function (el) {
      el.oninput = function () {
        answers[el.dataset.key] = el.value;
        saveMap('nce1_practice_answers', answers);
        var r = records.find(function (x) { return x.key === el.dataset.key; });
        if (r) r.val = el.value;
        updateProgress();
      };
    });
    root.querySelectorAll('.wb-choices').forEach(function (box) {
      var key = box.dataset.key;
      var r = records.find(function (x) { return x.key === key; });
      box.querySelectorAll('.wb-choice').forEach(function (b) {
        b.onclick = function () {
          var val = r.val === b.dataset.v ? '' : b.dataset.v;
          r.val = val;
          if (val) answers[key] = val; else delete answers[key];
          saveMap('nce1_practice_answers', answers);
          box.querySelectorAll('.wb-choice').forEach(function (x) { x.classList.toggle('on', x.dataset.v === val); });
          updateProgress();
        };
      });
    });
    function updateProgress() {
      var done = records.filter(function (r) { return r.val && r.val.trim(); }).length;
      document.getElementById('wbProgress').textContent = '已答 ' + done + ' / ' + records.length;
    }
    updateProgress();
    document.getElementById('wbSubmit').onclick = function () {
      var ok = 0;
      records.forEach(function (r) {
        var val = (r.val || '').trim();
        var good = !!val && r.alts.some(function (x) { return norm(x) === norm(val); });
        var row = root.querySelector('[data-key="' + r.key.replace(/"/g, '\\"') + '"]');
        var fb = row ? (row.closest('.wb-item,.wb-gap,.wb-part').querySelector('.pt-feedback')) : null;
        if (good) {
          ok++;
          if (fb) fb.innerHTML = '<span class="pt-ok">✓ 正确</span>';
          setWrong(r.key, d.id, r.label, undefined);
        } else {
          if (fb) fb.innerHTML = '<span class="pt-bad">' + (val ? '✗' : '未答') + '</span> 参考：' + esc(r.alts.join(' 或 '));
          setWrong(r.key, d.id, r.label, r.alts[0]);
        }
      });
      document.getElementById('wbResults').textContent = '正确 ' + ok + ' / ' + records.length +
        '，错题已记入「我的 → 错题本」';
    };
    document.getElementById('wbOriginal').onclick = function () { showViewer(firstPage, false); };
    document.getElementById('wbKey').onclick = function () { showViewer(firstPage, true); };

    var viewer = null;
    function showViewer(page, isKey) {
      if (!viewer) {
        viewer = document.createElement('div');
        viewer.className = 'wb-modal';
        viewer.innerHTML = '<div class="wb-modal-box">' +
          '<div class="ptools"><span id="wbvTitle" style="flex:1;font-weight:700"></span>' +
          '<button class="btn" id="wbvPrev">上一页</button><button class="btn" id="wbvNext">下一页</button>' +
          '<button class="btn" id="wbvZoom">放大</button><button class="btn" id="wbvClose">关闭</button></div>' +
          '<div class="wb-modal-scroll"><img id="wbvImg" alt="练习页"></div></div>';
        document.body.appendChild(viewer);
        viewer.onclick = function (e) { if (e.target === viewer) viewer.hidden = true; };
        document.getElementById('wbvClose').onclick = function () { viewer.hidden = true; };
        document.getElementById('wbvZoom').onclick = function () {
          var img = document.getElementById('wbvImg');
          var z = img.classList.toggle('zoomed');
          document.getElementById('wbvZoom').textContent = z ? '适应宽度' : '放大';
        };
      }
      var curPage = page, curKey = isKey;
      function drawViewer() {
        document.getElementById('wbvTitle').textContent = curKey ? '参考答案' : '原书第 ' + curPage + ' 页';
        document.getElementById('wbvImg').src = curKey ? 'workbook/keys/' + lesson + '.png'
          : 'workbook/pages/' + curPage + '.png';
        document.getElementById('wbvPrev').disabled = curKey || curPage <= firstPage;
        document.getElementById('wbvNext').disabled = curKey || curPage >= lastPage;
        document.getElementById('wbvZoom').textContent = '放大';
        document.getElementById('wbvImg').classList.remove('zoomed');
        viewer.hidden = false;
      }
      document.getElementById('wbvPrev').onclick = function () { if (curPage > firstPage) { curPage--; drawViewer(); } };
      document.getElementById('wbvNext').onclick = function () { if (curPage < lastPage) { curPage++; drawViewer(); } };
      drawViewer();
    }
  }

  window.NCEPractice = {
    render: render,
    renderGramLines: renderGramLines,
    norm: norm,
    wrong: wrong,
    setWrong: setWrong,
    clearWrong: function () { wrong = {}; saveMap('nce1_practice_wrong', wrong); window.NCEPractice.wrong = wrong; }
  };
})();
