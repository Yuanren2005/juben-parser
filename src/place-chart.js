/* 位置交点图：按剧本里出现的地点做层级包含排版 + 方位分布 + 移动交点连线 */
(function () {
  'use strict';

  // 地图式：一张总区域图里嵌套若干区域框，区域框里再嵌套具体地点
  var W = 1500, H = 1000;
  var MAP = { x: 34, y: 78, w: 1010, h: 868 };
  var AREA_W = 270, AREA_H = 230;
  var PALETTE = ['#4169e1', '#d99a2b', '#2f9e86', '#8e63cf', '#e0574f', '#5b9138', '#3f98c4', '#a05b8c'];

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // 从解析器给出的 location 里提取像样的地名，丢掉叙述碎片
  function cleanLoc(raw) {
    var s = String(raw || '').trim();
    if (!s) return '';
    s = s.split(/[，,。;；|]/)[0];
    var prefix = /^(?:八百里|看咱|这|那|咱|一座|另一座|一个|那个|这个|在|从|到|去|往|于|回到|来到|到了|走出|出了|发现|看到|望见|瞧见|只见|走进|进入|赶到)/;
    while (prefix.test(s)) { var t = s.replace(prefix, ''); if (t === s) break; s = t; }
    s = s.replace(/[的地得了]$/, '');
    if (s.length < 2 || s.length > 10) return '';
    if (/^(?:这里|那里|哪里|什么|怎么|因为|所以|但是|然后|突然|已经|正在|还是|就是|只有|没有|的|等|并|而|且|又|也|被|把)/.test(s)) return '';
    if (/(山魈|下了山|异岭|万水千山|为山|老君山|跟着|围着)/.test(s)) return '';
    if (/(人物|事件|时间|地点|对话|旁白|提示|出现|发现|发生|说道|一声|一只|一条|那些|这些|更是|成为|名叫|叫做|所谓|价值|情报|黑手|暗中|心中|眼中|口中|手中|念头)/.test(s)) return '';
    if (!/(山|谷|洞|窟|沟|桥|镇|村|城|市|县|省|国|寺|庙|河|街|路|店|院|校|园|区|屋|房|家|口|边|上|里|中|潭|岭|坡|林|墓|碑|场)/.test(s)) return '';
    return s;
  }

  function rankOf(name) {
    if (/国$/.test(name)) return 0;
    if (/省$/.test(name)) return 1;
    if (/(市|城)$/.test(name)) return 2;
    if (/(县|镇|村|谷|山|区|岭|坡|林)$/.test(name)) return 3;
    if (/(洞|窟|沟|桥|寺|庙|河|街|路|店|院|校|园|屋|房|家|潭|墓|碑|场)$/.test(name)) return 4;
    if (/(上|里|中|边|口)$/.test(name)) return 5;
    return 3;
  }

  function dirIndexOf(name) {
    if (/东/.test(name)) return 3;
    if (/西/.test(name)) return 7;
    if (/南/.test(name)) return 5;
    if (/北/.test(name)) return 1;
    return -1;
  }

  function analyze(data) {
    var counter = {}, sceneMap = {};
    (data.scenes || []).forEach(function (s, i) {
      var name = cleanLoc(s.location);
      if (!name) return;
      counter[name] = (counter[name] || 0) + 1;
      (sceneMap[name] = sceneMap[name] || []).push(i);
    });
    var names = Object.keys(counter).sort(function (a, b) { return counter[b] - counter[a] || a.localeCompare(b); });
    if (!names.length) return { locs: [], links: [], root: '', merged: {} };

    // 短地名是长地名的一部分时合并，例如「看咱这盘龙山」→「盘龙山」
    var merged = {};
    names.forEach(function (n) {
      var target = n;
      for (var i = 0; i < names.length; i++) {
        var p = names[i];
        if (p !== n && p.length >= 2 && p.length < n.length && n.indexOf(p) >= 0) { target = p; break; }
      }
      merged[n] = target;
    });
    var agg = {}, aggScenes = {};
    names.forEach(function (n) {
      var k = merged[n] || n;
      agg[k] = (agg[k] || 0) + counter[n];
      aggScenes[k] = (aggScenes[k] || []).concat(sceneMap[n] || []);
    });
    var locs = Object.keys(agg).map(function (n) {
      return { name: n, count: agg[n], scenes: aggScenes[n], rank: rankOf(n) };
    }).sort(function (a, b) { return b.count - a.count || a.rank - b.rank; });
    locs = locs.slice(0, 16);

    // 包含关系：更短且层级更高的地名包含当前地名
    var parent = {};
    locs.forEach(function (l) {
      var best = null;
      locs.forEach(function (p) {
        if (p.name === l.name) return;
        if (l.name.indexOf(p.name) >= 0 && p.rank < l.rank) {
          if (!best || p.rank < best.rank || (p.rank === best.rank && p.count > best.count)) best = p;
        }
      });
      parent[l.name] = best ? best.name : null;
    });
    // 总区域优先选层级最高（国/省/市）的地点，再按场次多少决定
    var root = locs.slice().sort(function (a, b) {
      return a.rank - b.rank || b.count - a.count;
    })[0].name;
    // 细粒度地点（洞/医院/桥等）按前后场景邻近关系归入某个区域，让「区域包含地点」真正可见
    var areaNames = locs.filter(function (l) { return l.rank === 3 && l.name !== root; })
      .map(function (l) { return l.name; });
    var sceneLoc = {};
    (data.scenes || []).forEach(function (s, i) {
      var n = cleanLoc(s.location);
      if (n) sceneLoc[i] = merged[n] || n;
    });
    locs.forEach(function (l) {
      if (parent[l.name] || l.rank !== 4 && l.rank !== 5) return;
      var votes = {};
      (l.scenes || []).forEach(function (i) {
        for (var d = 1; d <= 3; d++) {
          [sceneLoc[i - d], sceneLoc[i + d]].forEach(function (n) {
            if (n && areaNames.indexOf(n) >= 0 && n !== l.name) votes[n] = (votes[n] || 0) + 1;
          });
        }
      });
      var best = Object.keys(votes).sort(function (p, q) { return votes[q] - votes[p]; })[0];
      if (best) parent[l.name] = best;
    });
    locs.forEach(function (l) {
      if (!parent[l.name] && l.name !== root) parent[l.name] = root;
    });

    // 地点之间的移动交点
    var links = {}, linkList = [];
    (data.scenes || []).forEach(function (s, i) {
      if (i === 0) return;
      var prev = cleanLoc((data.scenes[i - 1] || {}).location);
      var cur = cleanLoc(s.location);
      if (!prev || !cur) return;
      prev = merged[prev] || prev; cur = merged[cur] || cur;
      if (prev === cur) return;
      var text = ((s.lines || []).join(' ') + ' ' + (s.events || []).join(' '));
      var act = (text.match(/(上山|下山|进洞|出洞|过桥|渡河|赶路|骑马|乘车|坐车|乘船|前往|来到|回到|离开|穿过|进入|抵达|奔赴)/) || [])[0] || '';
      var key = prev + '>' + cur;
      if (!links[key]) { links[key] = { from: prev, to: cur, count: 0, scenes: [], acts: {} }; linkList.push(links[key]); }
      links[key].count++; links[key].scenes.push(i);
      if (act) links[key].acts[act] = (links[key].acts[act] || 0) + 1;
    });
    linkList.sort(function (a, b) { return b.count - a.count; });

    return { locs: locs, links: linkList.slice(0, 14), root: root, parent: parent, merged: merged };
  }

  function actionLabel(link) {
    var best = '', n = 0;
    Object.keys(link.acts || {}).forEach(function (k) { if (link.acts[k] > n) { n = link.acts[k]; best = k; } });
    return best || ('第' + (link.scenes[0] + 1) + '场');
  }

  var STYLE = [
    '.bg{fill:#fcfdff}',
    '.pl-title{font-size:16px;font-weight:700;fill:#394456;font-family:"Microsoft YaHei",sans-serif}',
    '.pl-sub{font-size:12px;fill:#98a2b8;font-family:"Microsoft YaHei",sans-serif}',
    '.pl-name{font-size:16px;font-weight:700;font-family:"Microsoft YaHei",sans-serif;fill:#26324a}',
    '.pl-meta{font-size:11px;font-family:"Microsoft YaHei",sans-serif;fill:#8c98ad}',
    '.pl-child{font-size:12px;font-family:"Microsoft YaHei",sans-serif;fill:#44506a;pointer-events:none}',
    '.pl-link-label{font-size:11px;font-family:"Microsoft YaHei",sans-serif;fill:#4169e1;pointer-events:none}',
    '.pl-detail-title{font-size:14px;font-weight:700;fill:#394456;font-family:"Microsoft YaHei",sans-serif}',
    '.pl-detail-line{font-size:12px;fill:#667085;font-family:"Microsoft YaHei",sans-serif}',
    '.pl-box{cursor:pointer}',
    '.pl-box:hover rect.pl-frame{stroke-width:2.6}'
  ].join('\n');

  function render(data, opts) {
    opts = opts || {};
    var zoom = Math.max(1, Math.min(400, opts.zoom || 100));
    var a = analyze(data);
    var byName = {};
    a.locs.forEach(function (l) { byName[l.name] = l; });
    var focus = opts.focus && byName[opts.focus] ? opts.focus : (a.root || (a.locs[0] || {}).name || '');

    var parts = ['<svg xmlns="http://www.w3.org/2000/svg" width="' + Math.round(W * zoom / 100) +
      '" height="' + Math.round(H * zoom / 100) + '" viewBox="0 0 ' + W + ' ' + H + '">',
      '<style>' + STYLE + '</style>',
      '<defs><marker id="plArrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">' +
      '<path d="M 0 0 L 10 5 L 0 10 z" fill="#4169e1"/></marker></defs>',
      '<rect class="bg" x="0" y="0" width="' + W + '" height="' + H + '"/>',
      '<text class="pl-title" x="18" y="30">位置图 · 总区域包含地点，箭头表示场景间移动</text>',
      '<text class="pl-sub" x="18" y="52">大框是总区域，内框是地点与场所；按地名里的东/西/南/北定方位，点击方框可看详细图</text>'];

    if (!a.locs.length) {
      parts.push('<text class="pl-sub" x="' + (MAP.x + MAP.w / 2) + '" y="' + (MAP.y + MAP.h / 2) + '" text-anchor="middle">当前剧本未提取到明确地点，可在场景中补充“地点：”后重新解析</text></svg>');
      return parts.join('');
    }

    // 地图式布局：总区域大框 → 区域内框 → 具体地点小框，层层嵌套
    parts.push('<rect x="' + MAP.x + '" y="' + MAP.y + '" width="' + MAP.w + '" height="' + MAP.h +
      '" rx="18" fill="#f8faff" stroke="#b9cbea" stroke-width="2" stroke-dasharray="8 6"/>');
    parts.push('<text class="pl-name" x="' + (MAP.x + 20) + '" y="' + (MAP.y + 30) + '">总区域 · ' + esc(a.root) + '</text>');
    parts.push('<text class="pl-meta" x="' + (MAP.x + MAP.w - 20) + '" y="' + (MAP.y + 30) +
      '" text-anchor="end">包含 ' + (a.locs.length - 1) + ' 处地点</text>');
    for (var gx = 1; gx < 4; gx++) {
      parts.push('<line x1="' + (MAP.x + gx * MAP.w / 4) + '" y1="' + (MAP.y + 42) + '" x2="' +
        (MAP.x + gx * MAP.w / 4) + '" y2="' + (MAP.y + MAP.h - 12) + '" stroke="#e8eef8" stroke-dasharray="4 6"/>');
    }
    for (var gy = 1; gy < 4; gy++) {
      parts.push('<line x1="' + (MAP.x + 12) + '" y1="' + (MAP.y + gy * MAP.h / 4) + '" x2="' +
        (MAP.x + MAP.w - 12) + '" y2="' + (MAP.y + gy * MAP.h / 4) + '" stroke="#e8eef8" stroke-dasharray="4 6"/>');
    }

    var anchors = [
      { x: 0.22, y: 0.27 }, { x: 0.50, y: 0.15 }, { x: 0.78, y: 0.27 }, { x: 0.85, y: 0.52 },
      { x: 0.72, y: 0.79 }, { x: 0.50, y: 0.87 }, { x: 0.22, y: 0.79 }, { x: 0.15, y: 0.52 }
    ];
    var used = {}, pos = {}, areas = [];
    pos[a.root] = { x: MAP.x, y: MAP.y, w: MAP.w, h: MAP.h };
    var areaLocs = a.locs.filter(function (l) { return a.parent[l.name] === a.root; })
      .sort(function (p, q) { return p.rank - q.rank || q.count - p.count; }).slice(0, 7);
    areaLocs.forEach(function (l, i) {
      var d = dirIndexOf(l.name), k = d >= 0 ? d : i;
      while (used[k]) k = (k + 1) % 8;
      used[k] = true;
      var x = MAP.x + anchors[k].x * MAP.w - AREA_W / 2;
      var y = MAP.y + anchors[k].y * MAP.h - AREA_H / 2;
      x = Math.max(MAP.x + 12, Math.min(MAP.x + MAP.w - AREA_W - 12, x));
      y = Math.max(MAP.y + 44, Math.min(MAP.y + MAP.h - AREA_H - 12, y));
      pos[l.name] = { x: x, y: y, w: AREA_W, h: AREA_H, dir: k };
      areas.push(l);
    });

    // 中心空地放未归入区域的地点，避免压在区域框上
    var leftover = a.locs.filter(function (l) { return l.name !== a.root && !pos[l.name]; }).slice(0, 4);
    leftover.forEach(function (l, i) {
      var col = i % 2, row = Math.floor(i / 2);
      pos[l.name] = {
        x: MAP.x + MAP.w / 2 - 262 + col * 262,
        y: MAP.y + MAP.h / 2 - 82 + row * 82,
        w: 250, h: 70
      };
    });

    var namePos = function (name) {
      var p = pos[name];
      if (p) return p;
      var par = a.parent[name];
      return (par && pos[par]) || null;
    };

    // 区域框：内部再画它包含的地点小框
    areas.forEach(function (l, ai) {
      var p = pos[l.name];
      var color = PALETTE[ai % PALETTE.length];
      var allChildren = a.locs.filter(function (c) { return a.parent[c.name] === l.name; });
      var spots = allChildren.slice(0, 3);
      parts.push('<g class="pl-box" data-place="' + esc(l.name) + '">');
      parts.push('<rect class="pl-frame" x="' + p.x + '" y="' + p.y + '" width="' + p.w + '" height="' + p.h +
        '" rx="14" fill="' + (l.name === focus ? '#eef4ff' : '#fff') + '" stroke="' + (l.name === focus ? color : '#adc0e0') +
        '" stroke-width="' + (l.name === focus ? 2.6 : 1.8) + '"/>');
      parts.push('<rect x="' + p.x + '" y="' + p.y + '" width="' + p.w + '" height="32" rx="13" fill="' + color + '" opacity=".14"/>');
      parts.push('<text class="pl-name" x="' + (p.x + 12) + '" y="' + (p.y + 23) + '">' + esc(l.name) + '</text>');
      var dirLabel = ['西北', '北', '东北', '东', '东南', '南', '西南', '西'];
      parts.push('<text class="pl-meta" x="' + (p.x + p.w - 10) + '" y="' + (p.y + 23) + '" text-anchor="end">' +
        dirLabel[p.dir] + ' · ' + l.count + ' 场 · 含 ' + allChildren.length + ' 处</text>');
      spots.forEach(function (c, ci) {
        var col = ci % 2, row = Math.floor(ci / 2);
        var sw = (AREA_W - 30) / 2, sh = 52;
        var sx = p.x + 10 + col * (sw + 10), sy = p.y + 42 + row * (sh + 10);
        pos[c.name] = { x: sx, y: sy, w: sw, h: sh };
        parts.push('<g class="pl-box" data-place="' + esc(c.name) + '">');
        parts.push('<rect class="pl-frame" x="' + sx + '" y="' + sy + '" width="' + sw + '" height="' + sh +
          '" rx="8" fill="#fff" stroke="#d9e3f2"/>');
        parts.push('<text class="pl-child" x="' + (sx + 8) + '" y="' + (sy + 22) + '">' +
          esc(c.name.length > 6 ? c.name.slice(0, 6) + '…' : c.name) + '</text>');
        parts.push('<text class="pl-meta" x="' + (sx + 8) + '" y="' + (sy + 41) + '">' + c.count + ' 场</text>');
        parts.push('</g>');
      });
      if (!spots.length && l.name === focus) {
        parts.push('<text class="pl-child" x="' + (p.x + 14) + '" y="' + (p.y + 70) + '">点击区域查看包含的场次</text>');
      }
      parts.push('</g>');
    });

    leftover.forEach(function (l, li) {
      var p = pos[l.name];
      var color = PALETTE[(li + 3) % PALETTE.length];
      parts.push('<g class="pl-box" data-place="' + esc(l.name) + '">');
      parts.push('<rect class="pl-frame" x="' + p.x + '" y="' + p.y + '" width="' + p.w + '" height="' + p.h +
        '" rx="9" fill="' + (l.name === focus ? '#eef4ff' : '#fff') + '" stroke="' + color + '" stroke-width="1.6"/>');
      parts.push('<text class="pl-name" x="' + (p.x + 12) + '" y="' + (p.y + 28) + '">' + esc(l.name) + '</text>');
      parts.push('<text class="pl-meta" x="' + (p.x + 12) + '" y="' + (p.y + 50) + '">' + l.count + ' 场 · 总区域内地点</text>');
      parts.push('</g>');
    });

    // 交点连线画在最上层，标签错开
    a.links.slice(0, 6).forEach(function (link, i) {
      var s = namePos(link.from), t = namePos(link.to);
      if (!s || !t) return;
      var sx, sy, tx, ty;
      if (Math.abs((t.x + t.w / 2) - (s.x + s.w / 2)) >= Math.abs((t.y + t.h / 2) - (s.y + s.h / 2))) {
        var right = t.x > s.x;
        sx = s.x + (right ? s.w : 0); sy = s.y + s.h / 2;
        tx = t.x + (right ? 0 : t.w); ty = t.y + t.h / 2;
      } else {
        var down = t.y > s.y;
        sx = s.x + s.w / 2; sy = s.y + (down ? s.h : 0);
        tx = t.x + t.w / 2; ty = t.y + (down ? 0 : t.h);
      }
      var mx = (sx + tx) / 2, my = (sy + ty) / 2 - (24 + (i % 4) * 30);
      var label = actionLabel(link) + (link.count > 1 ? ' ×' + link.count : '');
      var lw = Math.max(56, label.length * 12 + 14);
      parts.push('<path d="M ' + sx + ' ' + sy + ' Q ' + mx + ' ' + my + ' ' + tx + ' ' + ty +
        '" fill="none" stroke="#4169e1" stroke-width="1.8" stroke-dasharray="6 4" opacity=".58" marker-end="url(#plArrow)" class="pl-box" data-scene="' + link.scenes[0] + '"/>');
      parts.push('<rect x="' + (mx - lw / 2) + '" y="' + (my - 11) + '" width="' + lw + '" height="22" rx="6" fill="#fff" stroke="#9db1e8"/>');
      parts.push('<text class="pl-link-label" x="' + mx + '" y="' + (my + 4) + '" text-anchor="middle">' + esc(label) + '</text>');
    });

    // 右侧详细图：选中地点的完整子地点 / 角色 / 场景，行距放宽
    var fx = 1070, fy = 78, fw = 390, fh = 868;
    var selected = byName[focus] || { name: focus, count: 0, scenes: [] };
    parts.push('<rect x="' + fx + '" y="' + fy + '" width="' + fw + '" height="' + fh + '" rx="14" fill="#fff" stroke="#e3e7ee"/>');
    parts.push('<text class="pl-detail-title" x="' + (fx + 20) + '" y="' + (fy + 32) + '">详细图 · ' + esc(focus) + '</text>');
    parts.push('<text class="pl-sub" x="' + (fx + 20) + '" y="' + (fy + 55) + '">共 ' + selected.count + ' 场戏 · 完整包含关系</text>');
    var y = fy + 96;
    var children2 = a.locs.filter(function (c) { return a.parent[c.name] === focus; });
    parts.push('<text class="pl-detail-title" x="' + (fx + 20) + '" y="' + y + '">包含场所 / 子地点' + (children2.length > 4 ? '（前 4 项）' : '') + '</text>');
    y += 22;
    if (!children2.length) {
      parts.push('<text class="pl-detail-line" x="' + (fx + 20) + '" y="' + y + '">（无）</text>');
      y += 32;
    }
    children2.slice(0, 4).forEach(function (c) {
      parts.push('<rect x="' + (fx + 20) + '" y="' + (y - 14) + '" width="' + (fw - 40) + '" height="28" rx="6" fill="#f7f9fc"/>');
      parts.push('<text class="pl-detail-line" x="' + (fx + 30) + '" y="' + (y + 5) + '">' + esc(c.name) + ' · ' + c.count + ' 场</text>');
      y += 34;
    });

    var chars = {};
    selected.scenes.slice(0, 40).forEach(function (i) {
      var s = (data.scenes || [])[i] || {};
      (s.characters || []).forEach(function (n) { chars[n] = (chars[n] || 0) + 1; });
    });
    var charNames = Object.keys(chars).sort(function (p, q) { return chars[q] - chars[p]; }).slice(0, 5);
    y += 20;
    parts.push('<text class="pl-detail-title" x="' + (fx + 20) + '" y="' + y + '">相关角色' + (Object.keys(chars).length > 5 ? '（前 5 位）' : '') + '</text>');
    y += 22;
    charNames.forEach(function (n) {
      parts.push('<rect x="' + (fx + 20) + '" y="' + (y - 14) + '" width="' + (fw - 40) + '" height="28" rx="6" fill="#f7f9fc"/>');
      parts.push('<text class="pl-detail-line" x="' + (fx + 30) + '" y="' + (y + 5) + '">' + esc(n) + ' · ' + chars[n] + ' 场</text>');
      y += 34;
    });

    y += 20;
    parts.push('<text class="pl-detail-title" x="' + (fx + 20) + '" y="' + y + '">相关场次' + (selected.scenes.length > 6 ? '（前 6 场）' : '') + '</text>');
    y += 22;
    selected.scenes.slice(0, 6).forEach(function (i) {
      var s = (data.scenes || [])[i] || {};
      var ev = (s.events || [])[0] || s.heading || '（无事件）';
      parts.push('<g class="pl-box" data-scene="' + i + '">');
      parts.push('<rect x="' + (fx + 20) + '" y="' + (y - 14) + '" width="' + (fw - 40) + '" height="28" rx="6" fill="#f4f7ff"/>');
      parts.push('<text class="pl-detail-line" x="' + (fx + 30) + '" y="' + (y + 5) + '">' + (i + 1) + ' · ' + esc(ev.slice(0, 20)) + '</text>');
      parts.push('</g>');
      y += 34;
    });

    parts.push('</svg>');
    return {
      svg: parts.join(''),
      focus: focus,
      summary: { locations: a.locs.length, links: a.links.length }
    };
  }

  window.PlaceChart = { analyze: analyze, render: render };
})();
