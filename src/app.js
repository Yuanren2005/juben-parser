(function () {
  'use strict';

  var state = {
    data: null,
    selected: -1,
    focusChar: null,
    view: 'hub',
    zoom: 100,
    zoomMode: 'adaptive', // adaptive / manual / overview（滑块 0 档）
    adaptiveZoom: 100,
    page: 0,
    pageSize: 24,
    showAllScenes: false,
    placeFocus: '',
    fileName: '',
    rawText: ''
  };
  var PAGE_THRESHOLD = 40; // 场景数超过此值时启用分批显示

  var COLORS = [
    '#e0574f', '#4169e1', '#d99a2b', '#2f9e86', '#8e63cf',
    '#d46b9f', '#5b9138', '#c96c37', '#3f98c4', '#8a6f51',
    '#9b4d74', '#57739c', '#b58b2a', '#6f6fa8'
  ];

  var $ = function (id) { return document.getElementById(id); };

  /* ---------------- 内置示例 ---------------- */
  var SAMPLE = [
    '《夜巷回声》剧本',
    '人物：沈砚、陆知夏、周叔、陈默',
    '沈砚：28岁男性，调查记者，冷静执着。',
    '陆知夏：25岁女性，外卖骑手，热情莽撞。',
    '',
    '第一场 夜 老巷入口',
    '时间：深夜   地点：老巷入口',
    '沈砚：（环顾四周）这封信上写的就是这里。',
    '陆知夏：你确定？这地方连导航都搜不到。',
    '陆知夏把电动车停在巷口，雨水顺着头盔往下滴。',
    '',
    '第二场 夜 巷中裁缝铺',
    '时间：深夜   地点：裁缝铺',
    '周叔：（从阴影里站起）你们不该来。',
    '沈砚：那封信是你写的？',
    '周叔转身推开后门，缝纫机发出咔哒声。',
    '',
    '第三场 夜 裁缝铺后院',
    '时间：深夜   地点：后院',
    '陆知夏：门里有东西在动！',
    '陈默从墙头跃下，拦住两人去路。',
    '沈砚：（抬手示意）别动手，我们只是找人。',
    '',
    '第四场 凌晨 阁楼',
    '时间：凌晨   地点：阁楼',
    '沈砚发现一箱旧信件，上面全是同一个名字。',
    '陆知夏：原来失踪的人都来过这里。',
    '陈默突然冲进阁楼，一把夺走信箱。',
    '',
    '第五场 凌晨 楼梯间',
    '时间：凌晨   地点：楼梯间',
    '沈砚与陈默在楼梯间对峙，脚步声越来越近。',
    '陆知夏：（大喊）警察来了！',
    '陈默愣住，信箱从手中滑落。',
    '',
    '第六场 清晨 巷口',
    '时间：清晨   地点：老巷入口',
    '周叔带着众人走向巷口，晨雾正在散去。',
    '沈砚：真相终于能见光了。',
    '结局 A：真相大白，沈砚与陆知夏走出老巷。',
    '',
    '第七场 清晨 裁缝铺',
    '时间：清晨   地点：裁缝铺',
    '陆知夏独自返回裁缝铺，缝纫机仍在转动。',
    '周叔：（低声）你也要留下吗？',
    '结局 B：陆知夏选择留下，成为新的守巷人。'
  ].join('\n');

  /* ---------------- 通用工具 ---------------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function colorOf(i) { return COLORS[i % COLORS.length]; }
  function charColor(name) {
    if (!state.data) return '#888';
    var idx = state.data.characters.findIndex(function (c) { return c.name === name; });
    return idx < 0 ? '#888' : colorOf(idx);
  }
  function setStatus(msg) { $('statusText').textContent = msg; }

  /* ---------------- 文件读取 ---------------- */
  async function decodeText(buffer, name) {
    var bytes = new Uint8Array(buffer);
    var utf8 = new TextDecoder('utf-8').decode(bytes);
    if (utf8.indexOf('\ufffd') >= 0 && typeof TextDecoder !== 'undefined') {
      try { return new TextDecoder('gbk').decode(bytes); } catch (e) { /* ignore */ }
    }
    return utf8;
  }

  async function loadFile(file) {
    if (!file) return;
    var name = file.name || '未命名文件';
    var ext = (name.split('.').pop() || '').toLowerCase();
    if (['txt', 'md', 'docx', 'fountain', 'fdx', 'json'].indexOf(ext) < 0) {
      setStatus('不支持的格式：.' + ext + '（请用 txt / md / docx / fountain / fdx / json）');
      return;
    }
    setStatus('正在解析：' + name + ' …');
    try {
      var text = '';
      var filePath = (window.api && window.api.getPathForFile && window.api.getPathForFile(file)) || file.path;
      if (window.api && window.api.readFile && filePath) {
        text = await window.api.readFile(filePath);
      } else if (ext === 'docx') {
        setStatus('浏览器模式暂不支持 docx，请在桌面版中打开');
        return;
      } else {
        text = await decodeText(await file.arrayBuffer(), name);
        if (ext === 'fdx' && window.FdxReader) text = window.FdxReader.extractFdx(text);
      }
      ingest(text, name);
    } catch (err) {
      setStatus('读取失败：' + (err && err.message ? err.message : err));
    }
  }

  function ingest(text, name) {
    state.rawText = text;
    state.fileName = name;
    var trimmed = String(text || '').trim();
    if (!trimmed) { setStatus('文件内容为空'); return; }
    if (trimmed.charAt(0) === '{') {
      try {
        var obj = JSON.parse(trimmed);
        if (obj && obj.scenes && obj.characters) {
          state.data = obj;
          state.data.meta = state.data.meta || {};
          state.data.meta.fileName = name;
          finishLoad();
          return;
        }
      } catch (e) { /* 当作普通文本解析 */ }
    }
    state.data = window.Core ? Core.parse(text, name) : ScriptParser.parse(text, name);
    finishLoad();
  }

  function finishLoad() {
    state.selected = state.data.scenes.length ? 0 : -1;
    state.focusChar = null;
    state.page = 0;
    state.showAllScenes = false;
    state.placeFocus = '';
    if ($('btnAllScenes')) $('btnAllScenes').textContent = '全部';
    $('welcome').hidden = true;
    $('chartHolder').hidden = false;
    $('fileChip').textContent = state.data.meta.fileName || '未命名剧本';
    refreshProfiles();
    renderStats();
    renderChars();
    renderChart();
    renderSceneList();
    selectScene(state.selected, false);
    applyAdaptive(true);
    setStatus('解析完成：' + state.data.stats.sceneCount + ' 场 / ' + state.data.stats.characterCount + ' 角色 · 缩放自适应 ' + state.zoom + '%');
  }

  /* ---------------- 渲染：统计 / 角色 / 场景列表 ---------------- */
  function renderStats() {
    var d = state.data;
    $('statFormat').textContent = (d.meta && d.meta.formatLabel) || '自定义';
    $('statScenes').textContent = d.stats.sceneCount;
    $('statChars').textContent = d.stats.characterCount;
    $('statEvents').textContent = d.stats.eventCount;
    $('statClues').textContent = d.stats.clueCount || 0;
    $('statParsedAt').textContent = (d.meta && d.meta.parsedAt) || '';
    $('charCount').textContent = d.characters.length;
    $('sceneListCount').textContent = '(' + d.scenes.length + ')';
  }

  function renderChars() {
    var d = state.data;
    var q = ($('charSearch').value || '').trim().toLowerCase();
    var list = d.characters.filter(function (c) { return !q || c.name.toLowerCase().indexOf(q) >= 0; });
    var max = d.characters.length ? d.characters[0].score : 1;
    if (!list.length) {
      $('charList').innerHTML = '<div class="empty-mini">没有匹配的角色</div>';
      return;
    }
    $('charList').innerHTML = list.map(function (c) {
      var idx = d.characters.indexOf(c);
      var pct = Math.max(8, Math.round(c.score / max * 100));
      return '<div class="char-item' + (state.focusChar === c.name ? ' active' : '') + '" data-name="' + esc(c.name) + '">' +
        '<i class="char-dot" style="background:' + colorOf(idx) + '"></i>' +
        '<div class="char-info"><div class="char-name">' + esc(c.name) + '</div>' +
        '<div class="char-meta">' + c.scenes + ' 场 · ' + c.dialogues + ' 句对白</div>' +
        '<div class="char-bar"><i style="width:' + pct + '%;background:' + colorOf(idx) + '"></i></div></div>' +
        (c.isMain ? '<span class="main-badge">主线</span>' : '') +
        '</div>';
    }).join('');
    Array.prototype.forEach.call($('charList').querySelectorAll('.char-item'), function (el) {
      el.addEventListener('click', function () {
        var name = el.getAttribute('data-name');
        state.focusChar = state.focusChar === name ? null : name;
        renderChars();
        renderDetail();
        renderChart();
      });
    });
  }

  /* ---------------- 角色 Bible ---------------- */
  function refreshProfiles() {
    if (state.data && window.Core) Core.buildProfiles(state.data);
  }

  function renderProfile(name) {
    var d = state.data;
    var c = d.characters.find(function (x) { return x.name === name; });
    if (!c) { state.focusChar = null; renderDetail(); return; }
    $('detailTitle').textContent = '角色档案';
    $('sceneHint').textContent = c.isMain ? '主线角色' : '配角';
    $('btnBackScene').hidden = false;
    var ci = d.characters.indexOf(c);
    var p = c.profile || {};
    var scenes = p.sceneIndices || [];
    var html = '<div class="profile-top">' +
      '<div class="profile-avatar" style="background:' + colorOf(ci) + '">' + esc(c.name.charAt(0)) + '</div>' +
      '<div><div class="profile-name">' + esc(c.name) + '</div>' +
      '<div class="profile-role">第 ' + (c.rank || '?') + ' 位 · ' + (c.isMain ? '主线角色' : '配角') + '</div></div></div>' +
      '<div class="profile-stats">' +
      '<div class="profile-stat"><b>' + c.scenes + '</b><span>出场场次</span></div>' +
      '<div class="profile-stat"><b>' + c.dialogues + '</b><span>对白句数</span></div>' +
      '<div class="profile-stat"><b>' + ((p.partners || []).length) + '</b><span>关联角色</span></div></div>';

    html += '<div class="profile-section"><h4>出场场次 · 点击定位</h4><div class="profile-links">';
    if (!scenes.length) html += '<div class="empty-mini" style="padding:8px">未在任何场景出场</div>';
    scenes.forEach(function (i) {
      var s = d.scenes[i];
      html += '<div class="profile-link" data-goscene="' + i + '"><i>' + (i + 1) + '</i><span>' +
        esc([s.time, s.location].filter(Boolean).join(' · ') || s.heading || '场景') +
        (s.events && s.events[0] ? ' · ' + esc(s.events[0]) : '') + '</span></div>';
    });
    html += '</div></div>';

    if ((p.locations || []).length) {
      html += '<div class="profile-section"><h4>关联地点</h4><div class="profile-tags">' +
        p.locations.map(function (l) { return '<span class="profile-tag">' + esc(l) + '</span>'; }).join('') + '</div></div>';
    }
    if ((p.partners || []).length) {
      html += '<div class="profile-section"><h4>高频搭档 · 点击查看</h4><div class="profile-tags">' +
        p.partners.map(function (x) {
          return '<span class="profile-tag profile-link" style="display:inline-block" data-partner="' + esc(x.name) + '">' +
            esc(x.name) + ' ×' + x.count + '</span>';
        }).join('') + '</div></div>';
    }
    if ((p.events || []).length) {
      html += '<div class="profile-section"><h4>关键事件</h4><div class="profile-links">' +
        p.events.map(function (ev) { return '<div class="profile-link"><i>·</i><span>' + esc(ev) + '</span></div>'; }).join('') + '</div></div>';
    }
    var cs = (p.clues && p.clues.setup) || [], cp = (p.clues && p.clues.payoff) || [];
    if (cs.length || cp.length) {
      html += '<div class="profile-section"><h4>相关线索</h4><div class="profile-links">' +
        cs.map(function (x) { return '<div class="profile-link clue-setup"><i>◇埋</i><span>' + esc(x) + '</span></div>'; }).join('') +
        cp.map(function (x) { return '<div class="profile-link clue-payoff"><i>◆收</i><span>' + esc(x) + '</span></div>'; }).join('') + '</div></div>';
    }
    $('detail').innerHTML = html;
    Array.prototype.forEach.call($('detail').querySelectorAll('[data-goscene]'), function (el) {
      el.addEventListener('click', function () {
        state.focusChar = null;
        renderChars();
        selectScene(parseInt(el.getAttribute('data-goscene'), 10), true);
      });
    });
    Array.prototype.forEach.call($('detail').querySelectorAll('[data-partner]'), function (el) {
      el.addEventListener('click', function () {
        state.focusChar = el.getAttribute('data-partner');
        renderChars(); renderDetail(); renderChart();
      });
    });
  }

  function renderSceneList() {
    var d = state.data;
    $('sceneList').innerHTML = d.scenes.map(function (s, i) {
      var sub = [s.time, s.location].filter(Boolean).join(' · ') || s.heading;
      var names = s.characters.slice(0, 3).join('、');
      return '<div class="scene-item' + (state.selected === i ? ' active' : '') + '" data-i="' + i + '">' +
        '<span class="scene-no">' + (i + 1) + '</span>' +
        '<div class="scene-body"><div class="scene-title">' + esc(s.events[0] || sub || '未命名场景') + '</div>' +
        '<div class="scene-sub">' + esc(sub) + (names ? ' · ' + esc(names) : '') + '</div></div></div>';
    }).join('');
    Array.prototype.forEach.call($('sceneList').querySelectorAll('.scene-item'), function (el) {
      el.addEventListener('click', function () { selectScene(parseInt(el.getAttribute('data-i'), 10), true); });
    });
  }

  /* ---------------- 渲染：SVG 结构图 ---------------- */
  var SVG_STYLE = [
    '.bg{fill:#fcfdff}',
    '.lane{stroke:#e8ecf3;stroke-width:1;stroke-dasharray:4 5}',
    '.lane-focus{stroke:#cbd8f5;stroke-width:1.5;stroke-dasharray:none}',
    '.band{stroke:#eef1f6;stroke-width:1;stroke-dasharray:3 6}',
    '.axis{stroke:#d8dee9;stroke-width:1.2}',
    '.axis-text{fill:#7c879a;font-size:11px;font-family:"Microsoft YaHei",sans-serif}',
    '.axis-time{fill:#a0a9b8;font-size:9px;font-family:"Microsoft YaHei",sans-serif}',
    '.char-label{font-size:12px;font-weight:600;font-family:"Microsoft YaHei",sans-serif;fill:#394456}',
    '.char-sub{font-size:9px;font-family:"Microsoft YaHei",sans-serif;fill:#a0a9b8}',
    '.link{fill:none;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round;opacity:.82}',
    '.link-dim{opacity:.12}',
    '.presence{stroke:#fff;stroke-width:1;opacity:.95}',
    '.node{cursor:pointer}',
    '.node circle.hit{fill:transparent}',
    '.node circle.core{stroke-width:2.5;fill:#fff}',
    '.node.sel circle.core{fill:#4169e1;stroke:#4169e1}',
    '.node text{font-size:10px;font-weight:700;fill:#4169e1;font-family:"Microsoft YaHei",sans-serif;pointer-events:none}',
    '.node.sel text{fill:#fff}',
    '.endline{fill:none;stroke:#d99a2b;stroke-width:2;stroke-dasharray:5 4}',
    '.endcard{fill:#fff8e9;stroke:#e8c98a;stroke-width:1}',
    '.endtext{font-size:11px;fill:#996a1c;font-family:"Microsoft YaHei",sans-serif}',
    '.grid-title{font-size:11px;fill:#a0a9b8;font-family:"Microsoft YaHei",sans-serif}',
    '.lane-block{stroke:#fff;stroke-width:1}',
    '.lane-block-text{font-size:11px;font-weight:700;fill:#fff;font-family:"Microsoft YaHei",sans-serif;pointer-events:none}',
    '.clue-mark{fill:#e0a13c;stroke:#fff;stroke-width:1}'
  ].join('\n');

  function smoothPath(pts) {
    if (!pts.length) return '';
    if (pts.length === 1) return 'M ' + pts[0].x + ' ' + pts[0].y;
    var d = 'M ' + pts[0].x + ' ' + pts[0].y;
    for (var i = 0; i < pts.length - 1; i++) {
      var a = pts[i], b = pts[i + 1];
      var mx = (a.x + b.x) / 2;
      d += ' C ' + mx + ' ' + a.y + ', ' + mx + ' ' + b.y + ', ' + b.x + ' ' + b.y;
    }
    return d;
  }

  function renderChart() {
    if (state.view === 'lane') renderLaneChart();
    else if (state.view === 'place') renderPlaceChart();
    else renderHubChart();
    scheduleSync();
    if (state.syncScrollbars) state.syncScrollbars();
  }

  // 位置交点图：按地点层级包含关系排版，箭头表示场景间移动
  function renderPlaceChart() {
    if (!state.data) return;
    var out = window.PlaceChart
      ? PlaceChart.render(state.data, { focus: state.placeFocus, zoom: state.zoom })
      : { svg: '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500"><text x="20" y="30">位置图组件未加载</text></svg>' };
    $('chartHolder').innerHTML = out.svg;
    $('pageCtrl').hidden = true;
    if (!state.placeFocus && out.focus) state.placeFocus = out.focus;
    bindPlaceNodes();
  }

  function bindPlaceNodes() {
    var svg = $('chartHolder').querySelector('svg');
    if (!svg) return;
    Array.prototype.forEach.call(svg.querySelectorAll('[data-place]'), function (el) {
      el.addEventListener('click', function (e) {
        e.stopPropagation();
        state.placeFocus = el.getAttribute('data-place');
        renderChart();
        setStatus('位置图：' + state.placeFocus);
      });
    });
    Array.prototype.forEach.call(svg.querySelectorAll('[data-scene]'), function (el) {
      el.addEventListener('click', function (e) {
        e.stopPropagation();
        selectScene(parseInt(el.getAttribute('data-scene'), 10), true);
      });
    });
  }

  // 角色泳道视图：每角色一行，出场场景为色块，便于制片拆解
  function renderLaneChart() {
    var d = state.data;
    if (!d) return;
    var scenes = d.scenes, chars = d.characters;
    var n = Math.max(scenes.length, 1), m = Math.max(chars.length, 1);
    var rowH = 64, left = 158, right = 196, top = 62, bottom = 74;
    var plotW = Math.max(620, n * 116);
    var W = left + plotW + right;
    var H = Math.max(460, top + m * rowH + bottom);
    var cell = plotW / n;
    var xs = scenes.map(function (_, i) { return left + cell * (i + 0.5); });
    var ys = chars.map(function (_, i) { return top + rowH * (i + 0.5); });

    var parts = ['<svg xmlns="http://www.w3.org/2000/svg" width="' + Math.round(W * state.zoom / 100) +
      '" height="' + Math.round(H * state.zoom / 100) + '" viewBox="0 0 ' + W + ' ' + H + '">',
      '<style>' + SVG_STYLE + '</style>',
      '<rect class="bg" x="0" y="0" width="' + W + '" height="' + H + '"/>',
      '<text class="grid-title" x="18" y="26">角色</text>',
      '<text class="grid-title" x="' + (left + 6) + '" y="26">出场分布（每格一场） →</text>',
      '<text class="grid-title" x="' + (left + plotW + 16) + '" y="26">结局分支</text>'];

    scenes.forEach(function (_, i) {
      parts.push('<line class="band" x1="' + xs[i] + '" y1="' + top + '" x2="' + xs[i] + '" y2="' + (top + m * rowH) + '"/>');
    });

    chars.forEach(function (c, ci) {
      var dim = state.focusChar && state.focusChar !== c.name;
      parts.push('<line class="' + (state.focusChar === c.name ? 'lane-focus' : 'lane') + '" x1="' + left +
        '" y1="' + ys[ci] + '" x2="' + (left + plotW) + '" y2="' + ys[ci] + '" opacity="' + (dim ? .35 : 1) + '"/>');
      parts.push('<circle cx="14" cy="' + (ys[ci] - 4) + '" r="4.5" fill="' + colorOf(ci) + '" opacity="' + (dim ? .35 : 1) + '"/>');
      parts.push('<text class="char-label" x="25" y="' + (ys[ci] - 1) + '" opacity="' + (dim ? .35 : 1) + '">' + esc(c.name) + '</text>');
      parts.push('<text class="char-sub" x="25" y="' + (ys[ci] + 12) + '">' + c.scenes + '场 / ' + c.dialogues + '句</text>');
      scenes.forEach(function (s, i) {
        if ((s.characters || []).indexOf(c.name) < 0) return;
        var w = Math.min(92, cell - 14), x = xs[i] - w / 2, y = ys[ci] - 15, h = 30;
        var hasClue = s.clues && (s.clues.setup.length || s.clues.payoff.length);
        parts.push('<g class="node" data-i="' + i + '">' +
          '<rect class="lane-block" x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="8" fill="' + colorOf(ci) + '" opacity="' + (dim ? .16 : .85) + '"/>' +
          '<text class="lane-block-text" x="' + (x + w / 2) + '" y="' + (y + 17) + '" text-anchor="middle">' + (i + 1) + '</text>' +
          (hasClue ? '<path class="clue-mark" d="M ' + (x + w - 9) + ' ' + (y + 2) + ' l 5 5 l -5 5 l -5 -5 Z"/>' : '') +
          '<circle class="hit" cx="' + (x + w / 2) + '" cy="' + ys[ci] + '" r="' + (w / 2) + '"/></g>');
      });
    });

    var axisY = top + m * rowH + 24;
    parts.push('<line class="axis" x1="' + left + '" y1="' + axisY + '" x2="' + (left + plotW) + '" y2="' + axisY + '"/>');
    xs.forEach(function (x, i) {
      parts.push('<line class="axis" x1="' + x + '" y1="' + (axisY - 4) + '" x2="' + x + '" y2="' + (axisY + 4) + '"/>');
      parts.push('<text class="axis-text" x="' + x + '" y="' + (axisY + 19) + '" text-anchor="middle">' + String(i + 1).padStart(2, '0') + '</text>');
      if (scenes[i].time) {
        parts.push('<text class="axis-time" x="' + x + '" y="' + (axisY + 30) + '" text-anchor="middle">' + esc(scenes[i].time) + '</text>');
      }
    });

    var endings = scenes.map(function (s, i) { return { s: s, i: i }; }).filter(function (x) { return x.s.ending; });
    if (!endings.length && scenes.length) endings = [{ s: scenes[scenes.length - 1], i: scenes.length - 1 }];
    endings.forEach(function (x, k) {
      var ex = left + plotW + 24;
      var ey = top + rowH * (k + 0.5) + (m > 3 ? 0 : 12);
      ey = Math.min(ey, H - bottom - 16);
      var name = x.s.endingName || ('结局 ' + String.fromCharCode(65 + k % 26));
      var sx = xs[x.i], sy = top + m * rowH - 6;
      parts.push('<path class="endline" d="M ' + sx + ' ' + sy + ' C ' + (sx + 50) + ' ' + sy + ', ' +
        (ex - 40) + ' ' + ey + ', ' + ex + ' ' + ey + '"/>');
      parts.push('<rect class="endcard" x="' + ex + '" y="' + (ey - 13) + '" width="150" height="26" rx="6"/>');
      parts.push('<text class="endtext" x="' + (ex + 10) + '" y="' + (ey + 4) + '">' + esc(name.slice(0, 12)) + '</text>');
    });

    parts.push('</svg>');
    $('chartHolder').innerHTML = parts.join('');
    bindChartNodes();
  }

  function hubWindowInfo() {
    var d = state.data;
    var total = d ? d.scenes.length : 0;
    var paged = total > PAGE_THRESHOLD && !state.showAllScenes;
    var size = paged ? state.pageSize : Math.max(total, 1);
    var pageCount = paged ? Math.ceil(total / state.pageSize) : 1;
    if (state.page >= pageCount) state.page = pageCount - 1;
    if (state.page < 0) state.page = 0;
    var start = paged ? state.page * state.pageSize : 0;
    var end = paged ? Math.min(total, start + state.pageSize) : total;
    var visible = [];
    for (var i = start; i < end; i++) visible.push({ s: d.scenes[i], gi: i });
    return { paged: paged, total: total, size: Math.max(end - start, 1), page: state.page,
      pageCount: pageCount, start: start, end: end, visible: visible };
  }

  function renderHubChart() {
    var d = state.data;
    if (!d) return;
    var win = hubWindowInfo();
    var chars = d.characters;
    var scenes = win.visible;
    var m = Math.max(chars.length, 1);
    var rowH = 64, left = 158, right = 196, top = 62, bottom = 74;
    var plotW = Math.max(620, win.size * 116);
    var W = left + plotW + right;
    var H = Math.max(460, top + m * rowH + bottom);
    var xs = scenes.map(function (_, i) { return left + plotW * (i + 0.5) / win.size; });
    var ys = chars.map(function (_, i) { return top + rowH * (i + 0.5); });
    function yOf(name) {
      var i = chars.findIndex(function (c) { return c.name === name; });
      return i < 0 ? top + m * rowH / 2 : ys[i];
    }
    var hubs = scenes.map(function (v) {
      if (!v.s.characters.length) return top + m * rowH / 2;
      var sum = 0;
      v.s.characters.forEach(function (name) { sum += yOf(name); });
      return sum / v.s.characters.length;
    });

    var parts = ['<svg xmlns="http://www.w3.org/2000/svg" width="' + Math.round(W * state.zoom / 100) +
      '" height="' + Math.round(H * state.zoom / 100) + '" viewBox="0 0 ' + W + ' ' + H + '">',
      '<style>' + SVG_STYLE + '</style>',
      '<rect class="bg" x="0" y="0" width="' + W + '" height="' + H + '"/>',
      '<text class="grid-title" x="18" y="26">角色</text>',
      '<text class="grid-title" x="' + (left + 6) + '" y="26">时间 →</text>',
      '<text class="grid-title" x="' + (left + plotW + 16) + '" y="26">结局分支</text>'];
    if (win.paged) {
      parts.push('<text class="grid-title" x="' + (left + plotW / 2) + '" y="' + (top + m * rowH + 62) +
        '" text-anchor="middle">第 ' + (win.start + 1) + ' — ' + win.end + ' 场（共 ' + win.total + ' 场）</text>');
    }

    // 角色泳道与左侧标签
    chars.forEach(function (c, i) {
      var dim = state.focusChar && state.focusChar !== c.name;
      parts.push('<line class="' + (state.focusChar === c.name ? 'lane-focus' : 'lane') + '" x1="' + left +
        '" y1="' + ys[i] + '" x2="' + (left + plotW) + '" y2="' + ys[i] + '" opacity="' + (dim ? .35 : 1) + '"/>');
      parts.push('<circle cx="14" cy="' + (ys[i] - 4) + '" r="4.5" fill="' + colorOf(i) + '" opacity="' + (dim ? .35 : 1) + '"/>');
      parts.push('<text class="char-label" x="25" y="' + (ys[i] - 1) + '" opacity="' + (dim ? .35 : 1) + '">' + esc(c.name) + '</text>');
      parts.push('<text class="char-sub" x="25" y="' + (ys[i] + 12) + '">' + c.scenes + '场 / ' + c.dialogues + '句</text>');
    });

    // 场景时间轴
    var axisY = top + m * rowH + 24;
    parts.push('<line class="axis" x1="' + left + '" y1="' + axisY + '" x2="' + (left + plotW) + '" y2="' + axisY + '"/>');
    xs.forEach(function (x, i) {
      parts.push('<line class="axis" x1="' + x + '" y1="' + (axisY - 4) + '" x2="' + x + '" y2="' + (axisY + 4) + '"/>');
      parts.push('<text class="axis-text" x="' + x + '" y="' + (axisY + 19) + '" text-anchor="middle">' + String(scenes[i].gi + 1).padStart(2, '0') + '</text>');
      if (scenes[i].s.time) {
        parts.push('<text class="axis-time" x="' + x + '" y="' + (axisY + 30) + '" text-anchor="middle">' + esc(scenes[i].s.time) + '</text>');
      }
    });

    // 场景竖向交汇带
    scenes.forEach(function (v, i) {
      if (v.s.characters.length < 2) return;
      var ys2 = v.s.characters.map(yOf);
      var y1 = Math.min.apply(null, ys2) - 10, y2 = Math.max.apply(null, ys2) + 10;
      parts.push('<line class="band" x1="' + xs[i] + '" y1="' + y1 + '" x2="' + xs[i] + '" y2="' + y2 + '"/>');
    });

    // 角色轨迹
    chars.forEach(function (c, ci) {
      var idxs = [];
      scenes.forEach(function (v, i) { if (v.s.characters.indexOf(c.name) >= 0) idxs.push(i); });
      var pts = idxs.map(function (i) { return { x: xs[i], y: hubs[i] }; });
      if (pts.length) {
        pts[0] = { x: pts[0].x - 14, y: ys[ci] };
        pts[pts.length - 1] = { x: pts[pts.length - 1].x + 14, y: ys[ci] };
      }
      var dim = state.focusChar && state.focusChar !== c.name;
      parts.push('<path class="link' + (dim ? ' link-dim' : '') + '" d="' + smoothPath(pts) + '" stroke="' + colorOf(ci) + '"/>');
      idxs.forEach(function (i) {
        parts.push('<circle class="presence" cx="' + xs[i] + '" cy="' + ys[ci] + '" r="4" fill="' + colorOf(ci) + '" opacity="' + (dim ? .12 : .9) + '"/>');
      });
    });

    // 场景节点
    scenes.forEach(function (v, i) {
      var sel = state.selected === v.gi;
      parts.push('<g class="node' + (sel ? ' sel' : '') + '" data-i="' + v.gi + '">' +
        '<circle class="hit" cx="' + xs[i] + '" cy="' + hubs[i] + '" r="16"/>' +
        '<circle class="core" cx="' + xs[i] + '" cy="' + hubs[i] + '" r="9" stroke="' + (sel ? '#4169e1' : '#7b93d8') + '"/>' +
        '<text x="' + xs[i] + '" y="' + (hubs[i] + 3.5) + '" text-anchor="middle">' + (v.gi + 1) + '</text>' +
        '</g>');
    });

    // 结局分支（只显示当前窗口内的结局）
    var endings = scenes.map(function (v, i) { return { s: v.s, i: i, gi: v.gi }; }).filter(function (x) { return x.s.ending; });
    if (!endings.length && win.end === win.total && scenes.length) {
      var last = scenes[scenes.length - 1];
      endings = [{ s: last.s, i: scenes.length - 1, gi: last.gi }];
    }
    endings.forEach(function (x, k) {
      var ex = left + plotW + 24;
      var ey = top + rowH * (k + 0.5) + (m > 3 ? 0 : 12);
      ey = Math.min(ey, H - bottom - 16);
      var name = x.s.endingName || ('结局 ' + String.fromCharCode(65 + k % 26));
      parts.push('<path class="endline" d="M ' + xs[x.i] + ' ' + hubs[x.i] + ' C ' + (xs[x.i] + 50) + ' ' + hubs[x.i] + ', ' +
        (ex - 40) + ' ' + ey + ', ' + ex + ' ' + ey + '"/>');
      parts.push('<rect class="endcard" x="' + ex + '" y="' + (ey - 13) + '" width="150" height="26" rx="6"/>');
      parts.push('<text class="endtext" x="' + (ex + 10) + '" y="' + (ey + 4) + '">' + esc(name.slice(0, 12)) + '</text>');
    });

    parts.push('</svg>');
    $('chartHolder').innerHTML = parts.join('');
    bindChartNodes();
    updatePageControls(win);
  }

  function updatePageControls(win) {
    var ctrl = $('pageCtrl');
    if (!ctrl) return;
    ctrl.hidden = !win.paged;
    if (win.paged) $('pageLabel').textContent = (win.page + 1) + ' / ' + win.pageCount;
  }

  function bindChartNodes() {
    var svg = $('chartHolder').querySelector('svg');
    if (!svg) return;
    Array.prototype.forEach.call(svg.querySelectorAll('.node'), function (g) {
      var i = parseInt(g.getAttribute('data-i'), 10);
      g.addEventListener('click', function () { selectScene(i, true); });
      g.addEventListener('mousemove', function (e) { showTooltip(e, i); });
      g.addEventListener('mouseleave', hideTooltip);
    });
  }

  function showTooltip(e, i) {
    var s = state.data.scenes[i];
    var tip = $('tooltip');
    var rows = [];
    if (s.time) rows.push('<div class="tt-row"><b>时间</b> ' + esc(s.time) + '</div>');
    if (s.location) rows.push('<div class="tt-row"><b>地点</b> ' + esc(s.location) + '</div>');
    if (s.characters.length) rows.push('<div class="tt-row"><b>角色</b> ' + esc(s.characters.join('、')) + '</div>');
    s.events.forEach(function (ev) { rows.push('<div class="tt-row tt-event">· ' + esc(ev) + '</div>'); });
    if (s.clues) {
      s.clues.setup.forEach(function (x) { rows.push('<div class="tt-row clue-setup">◇ 埋：' + esc(x) + '</div>'); });
      s.clues.payoff.forEach(function (x) { rows.push('<div class="tt-row clue-payoff">◆ 收：' + esc(x) + '</div>'); });
    }
    tip.innerHTML = '<h4>第 ' + (i + 1) + ' 场' + (s.ending ? ' · 结局' : '') + '</h4>' + (rows.join('') || '<div class="tt-row">暂无细节</div>');
    tip.hidden = false;
    var panel = $('chartPanel').getBoundingClientRect();
    var x = e.clientX - panel.left + 14, y = e.clientY - panel.top + 14;
    if (x + 330 > panel.width) x = e.clientX - panel.left - 330;
    if (y + 180 > panel.height) y = Math.max(6, e.clientY - panel.top - 180);
    tip.style.left = x + 'px';
    tip.style.top = y + 'px';
  }
  function hideTooltip() { $('tooltip').hidden = true; }

  /* ---------------- 场景详情编辑 ---------------- */
  function selectScene(i, scroll) {
    if (state.focusChar) { state.focusChar = null; renderChars(); }
    // 若目标场景不在当前分页，自动跳到它所在的页
    if (i >= 0 && state.data && state.data.scenes.length > PAGE_THRESHOLD && !state.showAllScenes) {
      var targetPage = Math.floor(i / state.pageSize);
      if (targetPage !== state.page) { state.page = targetPage; $('chartScroll').scrollLeft = 0; }
    }
    state.selected = i;
    renderSceneList();
    renderChart();
    renderDetail();
    if (scroll && i >= 0) {
      var node = $('chartHolder').querySelector('.node[data-i="' + i + '"] circle.core');
      if (node) {
        var cx = parseFloat(node.getAttribute('cx'));
        var cy = parseFloat(node.getAttribute('cy'));
        var holder = $('chartScroll');
        holder.scrollLeft = Math.max(0, cx * state.zoom / 100 - holder.clientWidth / 2);
        holder.scrollTop = Math.max(0, cy * state.zoom / 100 - holder.clientHeight / 2);
      }
    }
  }

  function clueLines(s) {
    var out = [];
    (((s.clues || {}).setup) || []).forEach(function (x) { out.push('【埋】' + x); });
    (((s.clues || {}).payoff) || []).forEach(function (x) { out.push('【收】' + x); });
    return out.join('\n');
  }

  function renderDetail() {
    if (state.focusChar) { renderProfile(state.focusChar); return; }
    refreshProfiles();
    $('detailTitle').textContent = '场景详情';
    $('btnBackScene').hidden = true;
    var d = state.data;
    var i = state.selected;
    if (i < 0 || !d.scenes[i]) {
      $('detail').innerHTML = '<div class="empty-mini">点击图中的交汇点，或从下方列表选择一场</div>';
      $('sceneHint').textContent = '未选择';
      return;
    }
    var s = d.scenes[i];
    $('sceneHint').textContent = '第 ' + (i + 1) + ' 场';
    var chips = d.characters.map(function (c) {
      var on = s.characters.indexOf(c.name) >= 0;
      var ci = d.characters.indexOf(c);
      return '<span class="chip' + (on ? ' on' : '') + '" data-name="' + esc(c.name) + '"' +
        (on ? ' style="background:' + colorOf(ci) + '"' : '') + '>' + esc(c.name) + '</span>';
    }).join('');
    $('detail').innerHTML =
      '<div class="field-row">' +
      '<div class="field"><label>时间</label><input type="text" id="edTime" value="' + esc(s.time) + '" placeholder="如：深夜"></div>' +
      '<div class="field"><label>地点</label><input type="text" id="edLoc" value="' + esc(s.location) + '" placeholder="如：裁缝铺"></div>' +
      '</div>' +
      '<div class="field"><label>发生事件（每行一条）</label><textarea id="edEvents">' + esc(s.events.join('\n')) + '</textarea></div>' +
      '<div class="field"><label>出场角色（点选）</label><div class="chip-box" id="edChars">' + chips + '</div></div>' +
      '<div class="field"><label>结局分支</label>' +
      '<div class="check-row"><input type="checkbox" id="edEnding"' + (s.ending ? ' checked' : '') + '><span>标记为本场结局</span></div>' +
      '<input type="text" id="edEndName" style="margin-top:6px" value="' + esc(s.endingName) + '" placeholder="结局名称，如：结局 A · 真相大白"></div>' +
      '<div class="field"><label>线索 / 伏笔（每行一条，【埋】/【收】开头）</label>' +
      '<textarea id="edClues" placeholder="【埋】一封旧信件&#10;【收】真相大白">' + esc(clueLines(s)) + '</textarea>' +
      '<div class="clue-hint">图中带小菱形的节点表示该场含线索，会进入角色档案与制片报告</div></div>' +
      '<p class="detail-note">修改即时生效，可导出 JSON / SVG / PNG / 制片报告保存结果。</p>';

    $('edTime').addEventListener('input', function () { s.time = this.value; renderChart(); renderSceneList(); });
    $('edLoc').addEventListener('input', function () { s.location = this.value; renderChart(); renderSceneList(); });
    $('edEvents').addEventListener('input', function () {
      s.events = this.value.split('\n').map(function (x) { return x.trim(); }).filter(Boolean);
      renderChart(); renderSceneList();
    });
    Array.prototype.forEach.call($('edChars').querySelectorAll('.chip'), function (chip) {
      chip.addEventListener('click', function () {
        var name = chip.getAttribute('data-name');
        var at = s.characters.indexOf(name);
        if (at >= 0) s.characters.splice(at, 1); else s.characters.push(name);
        renderDetail(); renderChart(); renderSceneList();
      });
    });
    $('edEnding').addEventListener('change', function () { s.ending = this.checked; renderChart(); });
    $('edEndName').addEventListener('input', function () { s.endingName = this.value; renderChart(); });
    $('edClues').addEventListener('input', function () {
      var setup = [], payoff = [];
      this.value.split('\n').forEach(function (line) {
        var t = line.trim();
        if (!t) return;
        if (/^【收】/.test(t)) payoff.push(t.replace(/^【收】\s*/, ''));
        else if (/^【埋】/.test(t)) setup.push(t.replace(/^【埋】\s*/, ''));
        else setup.push(t);
      });
      s.clues = { setup: setup.slice(0, 6), payoff: payoff.slice(0, 6) };
      refreshProfiles();
      renderChart();
    });
  }

  /* ---------------- 导出 ---------------- */
  function download(blob, name) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
  }
  function baseName() {
    return (state.data && state.data.meta && state.data.meta.fileName || '剧本解析').replace(/\.[^.]+$/, '');
  }
  function svgString() {
    var svg = $('chartHolder').querySelector('svg');
    if (!svg) return null;
    return new XMLSerializer().serializeToString(svg);
  }
  function exportJson() {
    if (!state.data) return;
    download(new Blob([JSON.stringify(state.data, null, 2)], { type: 'application/json;charset=utf-8' }), baseName() + '_解析结果.json');
    setStatus('已导出 JSON');
  }
  function exportSvg() {
    var s = svgString();
    if (!s) return;
    download(new Blob([s], { type: 'image/svg+xml;charset=utf-8' }), baseName() + '_结构图.svg');
    setStatus('已导出 SVG');
  }
  function exportPng() {
    var s = svgString();
    if (!s) return;
    var svg = $('chartHolder').querySelector('svg');
    var w = parseFloat(svg.getAttribute('width')), h = parseFloat(svg.getAttribute('height'));
    var img = new Image();
    var url = URL.createObjectURL(new Blob([s], { type: 'image/svg+xml;charset=utf-8' }));
    img.onload = function () {
      var scale = 2;
      var canvas = document.createElement('canvas');
      canvas.width = Math.round(w * scale); canvas.height = Math.round(h * scale);
      var ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fcfdff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(function (blob) { if (blob) download(blob, baseName() + '_结构图.png'); }, 'image/png');
      URL.revokeObjectURL(url);
      setStatus('已导出 PNG');
    };
    img.onerror = function () { URL.revokeObjectURL(url); setStatus('PNG 导出失败'); };
    img.src = url;
  }

  function exportReport() {
    if (!state.data || !window.Core) return;
    var text = Core.buildReport(state.data);
    download(new Blob([text], { type: 'text/markdown;charset=utf-8' }), baseName() + '_制片报告.md');
    setStatus('已导出制片报告（角色 Bible / 场景清单 / 线索追踪）');
  }

  function exportCsv() {
    if (!state.data || !window.Core) return;
    download(new Blob([Core.buildCsv(state.data)], { type: 'text/csv;charset=utf-8' }), baseName() + '_场景清单.csv');
    setStatus('已导出场景 CSV');
  }

  /* ---------------- 事件绑定 ---------------- */
  /* ---------------- 本地 API / MCP 面板 ---------------- */
  var syncTimer = null;
  function scheduleSync() {
    if (!window.api || !window.api.setCurrent || !state.data) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(function () { window.api.setCurrent(state.data); }, 200);
  }

  function updateApiStatus(info) {
    if (!info) return;
    $('apiStatus').textContent = info.running ? ('接口 ' + info.port) : '接口已停';
  }

  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (e) { /* ignore */ }
    ta.remove();
  }

  function copyText(text) {
    if (!text) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).catch(function () { fallbackCopy(text); });
    } else fallbackCopy(text);
    setStatus('已复制地址');
  }

  async function openApiPanel() {
    var info = { running: false, base: '', mcp: '', port: 0 };
    if (window.api && window.api.getServerInfo) {
      try { info = await window.api.getServerInfo(); } catch (e) { /* ignore */ }
    }
    updateApiStatus(info);
    var base = info.base || 'http://127.0.0.1:8787';
    var mcp = info.mcp || (base + '/mcp');
    var mcpConfig = JSON.stringify({ mcpServers: { scriptParser: { type: 'streamable-http', url: mcp } } }, null, 2);
    var curl = 'curl -X POST ' + base + '/api/parse \\\n  -H "Content-Type: application/json" \\\n  -d \'{"text":"第一场 夜 巷口\\n甲：你来了。"}\'';
    $('apiBody').innerHTML =
      '<div class="api-row"><span>服务状态</span><code>' + (info.running ? '运行中 · 仅本机可访问' : '已停止') + '</code>' +
      '<button class="btn tiny" id="apiToggle">' + (info.running ? '停止服务' : '启动服务') + '</button></div>' +
      '<div class="api-row"><span>REST 地址</span><code>' + esc(base) + '</code><button class="btn tiny" data-copy="' + esc(base) + '">复制</button></div>' +
      '<div class="api-row"><span>MCP 地址</span><code>' + esc(mcp) + '</code><button class="btn tiny" data-copy="' + esc(mcp) + '">复制</button></div>' +
      '<h4>curl 调用示例</h4><pre>' + esc(curl) + '</pre>' +
      '<h4>MCP 客户端配置（Streamable HTTP）</h4><pre>' + esc(mcpConfig) + '</pre>' +
      '<p class="api-note">MCP 工具：parse_script_text、parse_script_file、get_current_analysis、generate_production_report、export_scenes_csv、load_into_app、list_supported_formats。<br>REST 端点：/health、/api/parse、/api/parse/file、/api/current、/api/report、/api/scenes.csv、/api/load。所有处理均在本机完成。</p>';
    $('apiToggle').addEventListener('click', async function () {
      if (!window.api || !window.api.toggleServer) { setStatus('桌面版才能控制服务'); return; }
      var next = await window.api.toggleServer();
      updateApiStatus(next);
      openApiPanel();
      setStatus(next.running ? ('接口已启动：' + next.port) : '接口已停止');
    });
    Array.prototype.forEach.call($('apiBody').querySelectorAll('[data-copy]'), function (el) {
      el.addEventListener('click', function () { copyText(el.getAttribute('data-copy')); });
    });
    $('apiModal').hidden = false;
  }

  function setView(v) {
    state.view = v;
    $('viewHub').classList.toggle('active', v === 'hub');
    $('viewLane').classList.toggle('active', v === 'lane');
    $('viewPlace').classList.toggle('active', v === 'place');
    renderChart();
    if (state.zoomMode === 'adaptive') applyAdaptive(true);
    setStatus(v === 'lane' ? '已切换到角色泳道视图' : v === 'place' ? '已切换到位置交点图' : '已切换到交汇图');
  }

  function setZoom(z, keepView, label) {
    var scroller = $('chartScroll');
    // 原本可滚动时保持视野中心；原本完整显示时缩放后从左上角开始
    var hadX = scroller.scrollWidth - scroller.clientWidth > 1;
    var hadY = scroller.scrollHeight - scroller.clientHeight > 1;
    var rx = hadX ? (scroller.scrollLeft + scroller.clientWidth / 2) / scroller.scrollWidth : 0;
    var ry = hadY ? (scroller.scrollTop + scroller.clientHeight / 2) / scroller.scrollHeight : 0;
    z = Math.max(1, Math.min(400, Math.round(z)));
    state.zoom = z;
    var overview = label === 'overview';
    $('zoom').value = overview ? 0 : z;
    $('zoomVal').textContent = overview ? '全览' : z + '%';
    renderChart();
    scroller.scrollLeft = keepView && hadX ? Math.max(0, rx * scroller.scrollWidth - scroller.clientWidth / 2) : 0;
    scroller.scrollTop = keepView && hadY ? Math.max(0, ry * scroller.scrollHeight - scroller.clientHeight / 2) : 0;
    if (state.syncScrollbars) state.syncScrollbars();
  }

  // 当前图完整装进视口所需的比例
  function fitRatio() {
    var svg = $('chartHolder').querySelector('svg');
    if (!svg) return null;
    var holder = $('chartScroll');
    var nw = parseFloat(svg.getAttribute('width')) * 100 / state.zoom;
    var nh = parseFloat(svg.getAttribute('height')) * 100 / state.zoom;
    if (!nw || !nh) return null;
    return Math.min((holder.clientWidth - 24) / nw, (holder.clientHeight - 24) / nh) * 100;
  }

  // 打开剧本时按图长自适应：短剧本保持原尺寸，长剧本缩到能看清大致结构
  function applyAdaptive(quiet) {
    if (!state.data) return;
    state.zoomMode = 'adaptive';
    state.showAllScenes = false;
    $('btnAllScenes').textContent = '全部';
    renderChart();
    var r = fitRatio();
    var z = r ? Math.floor(Math.min(100, Math.max(5, r >= 60 ? r : r * 1.6))) : 100;
    state.adaptiveZoom = z;
    setZoom(z, false);
    if (!quiet) setStatus('已按剧本长度自适应缩放至 ' + z + '%');
  }

  // 缩放滑块 0 档 / 全览按钮：显示全部场景并缩放到完整可见
  function applyOverview() {
    if (!state.data) return;
    state.zoomMode = 'overview';
    state.showAllScenes = true;
    state.page = 0;
    $('btnAllScenes').textContent = '分页';
    $('chartScroll').scrollLeft = 0;
    $('chartScroll').scrollTop = 0;
    renderChart();
    var r = fitRatio();
    setZoom(r ? r : 1, false, 'overview');
    setStatus('全览：显示全部 ' + state.data.scenes.length + ' 场（缩放 0 档）');
  }

  function fitWindow() {
    if (!state.data) return;
    var r = fitRatio();
    if (r === null) return;
    state.zoomMode = 'manual';
    setZoom(r, false);
  }

  /* ---------------- 图表上下 / 左右滑块 ---------------- */
  function initScrollbars() {
    var scroller = $('chartScroll');
    var hTrack = $('hTrack'), vTrack = $('vTrack');
    var hThumb = $('hThumb'), vThumb = $('vThumb');
    var axisH = $('axisH'), axisV = $('axisV');
    var drag = null;
    function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
    function maxX() { return Math.max(0, scroller.scrollWidth - scroller.clientWidth); }
    function maxY() { return Math.max(0, scroller.scrollHeight - scroller.clientHeight); }

    function sync() {
      var mx = maxX(), my = maxY();
      var canX = mx > 1, canY = my > 1;
      axisH.classList.toggle('is-off', !canX);
      axisV.classList.toggle('is-off', !canY);
      var tw = hTrack.clientWidth, th = vTrack.clientHeight;
      var w = canX ? Math.max(22, tw * scroller.clientWidth / scroller.scrollWidth) : tw;
      var h = canY ? Math.max(22, th * scroller.clientHeight / scroller.scrollHeight) : th;
      hThumb.style.width = w + 'px';
      hThumb.style.left = (canX ? (tw - w) * scroller.scrollLeft / mx : 0) + 'px';
      vThumb.style.height = h + 'px';
      vThumb.style.top = (canY ? (th - h) * scroller.scrollTop / my : 0) + 'px';
      $('axisZoom').textContent = state.zoomMode === 'overview' ? '全览' : state.zoom + '%';
    }
    state.syncScrollbars = sync;

    function beginDrag(e, axis) {
      var mx = maxX(), my = maxY();
      if ((axis === 'h' && mx <= 1) || (axis === 'v' && my <= 1)) return;
      e.preventDefault();
      drag = { axis: axis, x: e.clientX, y: e.clientY, left: scroller.scrollLeft, top: scroller.scrollTop };
      (axis === 'h' ? hThumb : vThumb).classList.add('dragging');
    }
    function moveDrag(e) {
      if (!drag) return;
      if (drag.axis === 'h') {
        var space = Math.max(1, hTrack.clientWidth - hThumb.offsetWidth);
        scroller.scrollLeft = drag.left + (e.clientX - drag.x) * maxX() / space;
      } else {
        var spaceV = Math.max(1, vTrack.clientHeight - vThumb.offsetHeight);
        scroller.scrollTop = drag.top + (e.clientY - drag.y) * maxY() / spaceV;
      }
    }
    function endDrag() {
      if (!drag) return;
      (drag.axis === 'h' ? hThumb : vThumb).classList.remove('dragging');
      drag = null;
    }
    hThumb.addEventListener('mousedown', function (e) { beginDrag(e, 'h'); });
    vThumb.addEventListener('mousedown', function (e) { beginDrag(e, 'v'); });
    window.addEventListener('mousemove', moveDrag);
    window.addEventListener('mouseup', endDrag);
    window.addEventListener('blur', endDrag);

    function jump(e, axis) {
      var mx = maxX(), my = maxY();
      if ((axis === 'h' && mx <= 1) || (axis === 'v' && my <= 1)) return;
      var track = axis === 'h' ? hTrack : vTrack;
      var rect = track.getBoundingClientRect();
      var size = axis === 'h' ? hThumb.offsetWidth : vThumb.offsetHeight;
      var total = axis === 'h' ? rect.width : rect.height;
      var pos = axis === 'h' ? e.clientX - rect.left : e.clientY - rect.top;
      var ratio = clamp((pos - size / 2) / Math.max(1, total - size), 0, 1);
      if (axis === 'h') scroller.scrollLeft = ratio * mx;
      else scroller.scrollTop = ratio * my;
    }
    hTrack.addEventListener('mousedown', function (e) { if (e.target !== hThumb) jump(e, 'h'); });
    vTrack.addEventListener('mousedown', function (e) { if (e.target !== vThumb) jump(e, 'v'); });

    Array.prototype.forEach.call(document.querySelectorAll('[data-scroll-h]'), function (el) {
      el.addEventListener('click', function () {
        scroller.scrollLeft += Number(el.getAttribute('data-scroll-h')) * Math.max(120, scroller.clientWidth * 0.8);
      });
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-scroll-v]'), function (el) {
      el.addEventListener('click', function () {
        scroller.scrollTop += Number(el.getAttribute('data-scroll-v')) * Math.max(120, scroller.clientHeight * 0.8);
      });
    });

    scroller.addEventListener('scroll', sync);
    window.addEventListener('resize', sync);
    if (window.ResizeObserver) {
      var ro = new ResizeObserver(sync);
      ro.observe(scroller); ro.observe(hTrack); ro.observe(vTrack);
    }
    sync();
  }

  function bind() {
    initScrollbars();
    $('btnOpen').addEventListener('click', openFile);
    $('btnOpen2').addEventListener('click', openFile);
    $('btnSample').addEventListener('click', function () { ingest(SAMPLE, '示例剧本_夜巷回声.txt'); });
    $('btnSample2').addEventListener('click', function () { ingest(SAMPLE, '示例剧本_夜巷回声.txt'); });
    $('btnReparse').addEventListener('click', function () {
      if (!state.rawText) { setStatus('请先载入剧本'); return; }
      state.data = window.Core ? Core.parse(state.rawText, state.fileName || '剧本') : ScriptParser.parse(state.rawText, state.fileName || '剧本');
      finishLoad();
    });
    $('btnJson').addEventListener('click', exportJson);
    $('btnSvg').addEventListener('click', exportSvg);
    $('btnPng').addEventListener('click', exportPng);
    $('btnReport').addEventListener('click', exportReport);
    $('btnCsv').addEventListener('click', exportCsv);
    $('btnApi').addEventListener('click', openApiPanel);
    $('apiClose').addEventListener('click', function () { $('apiModal').hidden = true; });
    $('viewHub').addEventListener('click', function () { setView('hub'); });
    $('viewLane').addEventListener('click', function () { setView('lane'); });
    $('viewPlace').addEventListener('click', function () { setView('place'); });
    $('btnBackScene').addEventListener('click', function () {
      state.focusChar = null;
      renderChars(); renderDetail(); renderChart();
    });
    function goPage(p) {
      var total = state.data ? state.data.scenes.length : 0;
      var count = Math.ceil(total / state.pageSize);
      state.page = Math.max(0, Math.min(count - 1, p));
      state.showAllScenes = false;
      $('chartScroll').scrollLeft = 0;
      $('chartScroll').scrollTop = 0;
      renderChart();
    }
    $('btnPrevPage').addEventListener('click', function () { goPage(state.page - 1); });
    $('btnNextPage').addEventListener('click', function () { goPage(state.page + 1); });
    $('btnAllScenes').addEventListener('click', function () {
      state.showAllScenes = !state.showAllScenes;
      $('btnAllScenes').textContent = state.showAllScenes ? '分页' : '全部';
      if (!state.showAllScenes && state.zoomMode === 'overview') { applyAdaptive(); return; }
      $('chartScroll').scrollLeft = 0;
      $('chartScroll').scrollTop = 0;
      renderChart();
    });
    $('btnFit').addEventListener('click', function () {
      if (!state.data) return;
      if (state.showAllScenes && state.data.scenes.length > PAGE_THRESHOLD) {
        state.showAllScenes = false;
        $('btnAllScenes').textContent = '全部';
        renderChart();
      }
      fitWindow();
    });
    $('btnOverview').addEventListener('click', applyOverview);
    $('zoom').addEventListener('input', function () {
      var v = parseInt(this.value, 10);
      if (v === 0) { applyOverview(); return; }
      state.zoomMode = 'manual';
      if (state.showAllScenes) {
        state.showAllScenes = false;
        $('btnAllScenes').textContent = '全部';
      }
      setZoom(Math.max(5, v), true);
      setStatus('缩放 ' + state.zoom + '%');
    });
    $('charSearch').addEventListener('input', renderChars);

    $('fileInput').addEventListener('change', function () {
      if (this.files && this.files[0]) loadFile(this.files[0]);
      this.value = '';
    });

    var dragDepth = 0;
    window.addEventListener('dragenter', function (e) { e.preventDefault(); dragDepth++; $('dropOverlay').hidden = false; });
    window.addEventListener('dragover', function (e) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
    window.addEventListener('dragleave', function (e) { e.preventDefault(); dragDepth--; if (dragDepth <= 0) { dragDepth = 0; $('dropOverlay').hidden = true; } });
    window.addEventListener('drop', function (e) {
      e.preventDefault(); dragDepth = 0; $('dropOverlay').hidden = true;
      var files = e.dataTransfer.files;
      if (files && files.length) {
        if (window.api && window.api.readFile && files[0].path) {
          loadFile(files[0]);
        } else {
          loadFile(files[0]);
        }
      }
    });
  }

  async function openFile() {
    if (window.api && window.api.openFile) {
      var res = await window.api.openFile();
      if (res) {
        if (res.name.toLowerCase().endsWith('.json') && res.content.trim().charAt(0) === '{') ingest(res.content, res.name);
        else ingest(res.content, res.name);
      }
    } else {
      $('fileInput').click();
    }
  }

  bind();

  if (window.api && window.api.onOpenFile) {
    window.api.onOpenFile(function (res) {
      if (res && res.content) ingest(res.content, res.name);
    });
  }
  if (window.api && window.api.onApiLoad) {
    window.api.onApiLoad(function (res) {
      if (res && res.content) ingest(res.content, res.name || 'API 载入.txt');
    });
  }
  if (window.api && window.api.onShowApiPanel) {
    window.api.onShowApiPanel(function () { openApiPanel(); });
  }
  if (window.api && window.api.getServerInfo) {
    window.api.getServerInfo().then(updateApiStatus).catch(function () { /* ignore */ });
  }

  // 便于预览：浏览器打开 ?demo=1 时自动载入示例
  if (/[?&]demo=1/.test(location.search)) ingest(SAMPLE, '示例剧本_夜巷回声.txt');
})();
