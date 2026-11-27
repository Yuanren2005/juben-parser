/* 共享核心：解析 + 角色档案 + 制片报告 + 场景 CSV
 * 浏览器挂到 window.Core，Node 通过 require 使用；界面 / REST / MCP 共用同一份逻辑。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./parser.js'));
  else root.Core = factory(root.ScriptParser);
})(typeof window !== 'undefined' ? window : globalThis, function (ScriptParser) {
  'use strict';

  function buildProfiles(data) {
    if (!data || !data.characters) return data;
    data.characters.forEach(function (c) {
      var idxs = [], locations = [], events = [], partners = Object.create(null);
      var clues = { setup: [], payoff: [] };
      (data.scenes || []).forEach(function (s, i) {
        if ((s.characters || []).indexOf(c.name) < 0) return;
        idxs.push(i);
        if (s.location && locations.indexOf(s.location) < 0) locations.push(s.location);
        (s.events || []).forEach(function (ev) {
          if (events.indexOf(ev) < 0 && events.length < 6) events.push(ev);
        });
        (s.characters || []).forEach(function (other) {
          if (other !== c.name) partners[other] = (partners[other] || 0) + 1;
        });
        if (s.clues) {
          s.clues.setup.forEach(function (x) { if (clues.setup.indexOf(x) < 0) clues.setup.push(x); });
          s.clues.payoff.forEach(function (x) { if (clues.payoff.indexOf(x) < 0) clues.payoff.push(x); });
        }
      });
      var partnerList = Object.keys(partners).map(function (n) {
        return { name: n, count: partners[n] };
      }).sort(function (a, b) { return b.count - a.count; }).slice(0, 5);
      c.profile = {
        firstScene: idxs.length ? idxs[0] : -1,
        sceneIndices: idxs,
        locations: locations.slice(0, 6),
        events: events.slice(0, 4),
        partners: partnerList,
        clues: { setup: clues.setup.slice(0, 4), payoff: clues.payoff.slice(0, 4) }
      };
    });
    return data;
  }

  function parse(text, fileName) {
    var data = ScriptParser.parse(text, fileName);
    return buildProfiles(data);
  }

  function baseName(data) {
    var name = (data && data.meta && data.meta.fileName) || '剧本解析';
    return String(name).replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '');
  }

  function buildReport(data) {
    if (!data) return '';
    buildProfiles(data);
    var L = ['# ' + baseName(data) + ' · 制片解析报告', ''];
    L.push('- 识别格式：' + ((data.meta && data.meta.formatLabel) || '自定义'));
    L.push('- 场景 / 片段：' + data.stats.sceneCount + ' 场');
    L.push('- 角色：' + data.stats.characterCount + ' 人');
    L.push('- 事件：' + data.stats.eventCount + ' 条');
    L.push('- 线索：' + (data.stats.clueCount || 0) + ' 条');
    L.push('- 解析时间：' + ((data.meta && data.meta.parsedAt) || '—'));
    L.push('', '## 角色 Bible', '');
    data.characters.forEach(function (c, i) {
      var p = c.profile || {};
      L.push('### ' + (i + 1) + '. ' + c.name + (c.isMain ? '（主线）' : ''), '');
      L.push('- 出场 ' + c.scenes + ' 场 / 对白 ' + c.dialogues + ' 句 / 提及 ' + (c.mentions || 0) + ' 次');
      L.push('- 首次出场：' + (p.firstScene >= 0 ? '第 ' + (p.firstScene + 1) + ' 场' : '—') +
        '；出场场次：' + ((p.sceneIndices || []).map(function (i2) { return i2 + 1; }).join('、') || '—'));
      L.push('- 关联地点：' + ((p.locations || []).join('、') || '—'));
      L.push('- 高频搭档：' + ((p.partners || []).map(function (x) {
        return x.name + '(' + x.count + ')';
      }).join('、') || '—'));
      if ((p.events || []).length) L.push('- 关键事件：' + p.events.join('；'));
      var cs = (p.clues && p.clues.setup) || [], cp = (p.clues && p.clues.payoff) || [];
      if (cs.length || cp.length) {
        L.push('- 线索：' + cs.map(function (x) { return '埋[' + x + ']'; })
          .concat(cp.map(function (x) { return '收[' + x + ']'; })).join('；'));
      }
      L.push('');
    });
    L.push('## 场景清单', '');
    L.push('| # | 时间 | 地点 | 出场角色 | 事件 | 结局 |');
    L.push('|---|---|---|---|---|---|');
    data.scenes.forEach(function (s, i) {
      function md(v) { return String(v == null ? '' : v).replace(/\|/g, '/').replace(/\n/g, ' '); }
      L.push('| ' + (i + 1) + ' | ' + md(s.time || '—') + ' | ' + md(s.location || '—') + ' | ' +
        md((s.characters || []).join('、')) + ' | ' + md((s.events || []).join('；')) + ' | ' +
        md(s.ending ? (s.endingName || '结局') : '—') + ' |');
    });
    L.push('', '## 结局分支', '');
    (data.branches || []).forEach(function (b) {
      L.push('- ' + b.name + '：第 ' + b.scene + ' 场 · ' + (b.location || '—') + ' · ' +
        (b.characters || []).join('、'));
    });
    var hasClues = (data.scenes || []).some(function (s) {
      return s.clues && (s.clues.setup.length || s.clues.payoff.length);
    });
    if (hasClues) {
      L.push('', '## 线索追踪', '');
      L.push('| 类型 | 场景 | 内容 |', '|---|---|---|');
      data.scenes.forEach(function (s, i) {
        if (!s.clues) return;
        s.clues.setup.forEach(function (x) { L.push('| 埋设 | 第 ' + (i + 1) + ' 场 | ' + x.replace(/\|/g, '/') + ' |'); });
        s.clues.payoff.forEach(function (x) { L.push('| 回收 | 第 ' + (i + 1) + ' 场 | ' + x.replace(/\|/g, '/') + ' |'); });
      });
    }
    L.push('', '> 由「剧本解析」本地生成，未上传任何文本。');
    return L.join('\n');
  }

  function buildCsv(data) {
    if (!data) return '';
    function cell(v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; }
    var rows = [['编号', '时间', '地点', '出场角色', '事件', '结局', '线索'].map(cell).join(',')];
    (data.scenes || []).forEach(function (s, i) {
      var clues = s.clues
        ? s.clues.setup.map(function (x) { return '埋:' + x; })
          .concat(s.clues.payoff.map(function (x) { return '收:' + x; })).join(' / ')
        : '';
      rows.push([i + 1, s.time, s.location, (s.characters || []).join('、'),
        (s.events || []).join(' / '), s.ending ? (s.endingName || '结局') : '', clues].map(cell).join(','));
    });
    return '\ufeff' + rows.join('\n');
  }

  // 给 MCP 用的精简视图，避免返回过大的原始文本
  function summarize(data) {
    if (!data) return null;
    return {
      fileName: (data.meta && data.meta.fileName) || '',
      format: (data.meta && data.meta.formatLabel) || '',
      stats: data.stats,
      characters: (data.characters || []).map(function (c) {
        return { name: c.name, scenes: c.scenes, dialogues: c.dialogues, isMain: !!c.isMain };
      }),
      scenes: (data.scenes || []).map(function (s) {
        return {
          index: s.index, time: s.time, location: s.location,
          characters: s.characters, events: s.events,
          clues: s.clues, ending: s.ending, endingName: s.endingName
        };
      }),
      branches: data.branches || []
    };
  }

  return { parse: parse, buildProfiles: buildProfiles, buildReport: buildReport, buildCsv: buildCsv, summarize: summarize };
});
