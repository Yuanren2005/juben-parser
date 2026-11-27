/* 剧本 / 小说 离线结构解析器
 * 输出: { meta, characters, scenes, branches, stats }
 * 纯规则实现，无任何网络请求。
 */
(function (global) {
  'use strict';

  var TIME_WORDS = [
    '深夜', '半夜', '夜里', '夜晚', '入夜', '天黑', '黄昏', '傍晚', '午后',
    '下午', '中午', '上午', '清晨', '早晨', '凌晨', '白天', '天亮', '日', '夜', '晨', '昏'
  ];

  var LOCATION_WORDS = [
    '巷口', '巷子', '黑绳巷', '裁缝铺', '房梁', '屋内', '屋外', '街道', '路口', '教室',
    '宿舍', '办公室', '家中', '家里', '医院', '操场', '公园', '车站', '机场', '酒吧',
    '咖啡馆', '图书馆', '森林', '山林', '山洞', '海边', '河边', '桥上', '楼下', '楼上',
    '门口', '门外', '车内', '车厢', '地下室', '天台', '屋顶', '花园', '厨房', '卧室',
    '客厅', '卫生间', '仓库', '工厂', '田野', '城墙', '皇宫', '客栈', '酒馆', '寺庙',
    '教堂', '墓地', '沙漠', '雪原', '草原', '湖边', '井边', '洞中', '林中', '狭巷'
  ];

  var EVENT_KEYWORDS = [
    '冲', '跑', '走进', '进入', '走出', '冲出', '推开', '拉开', '打开', '发现', '看见',
    '望见', '出现', '倒挂', '举起', '抬起', '挥', '劈', '斩', '刺', '缠', '围攻', '包围',
    '爆炸', '碎裂', '化成', '逃出', '逃脱', '救', '死', '倒下', '昏倒', '响起', '突然',
    '转过', '抓住', '按住', '飞扑', '撞', '摔', '跌落', '追赶', '大喊', '尖叫', '沉默',
    '对峙', '开始', '结束', '消失', '点亮', '熄灭', '下雨', '起雾', '铃声', '脚步声'
  ];

  var ENDING_WORDS = ['结局', '尾声', '终章', '大结局', '逃出', '化成黑水', '结束', 'FIN', '完结', '剧终'];

  var STOP_NAMES = new Set([
    '字幕', '音效', '旁白', '画外', '画外音', '闪回', '转场', '镜头', '特写', '提示',
    '注', '作者', '时间', '地点', '人物', '角色', '场景', '画面', '画面描述', '对话',
    '对话音效', '音效提示', '提示词', 'AI生成提示词', '分镜图', '镜号', '景别', '时长',
    '总结', '大纲', '故事大纲', '姓名', '学号', '班级', '剧本名称', '内容', '说明',
    '备注', '标题', '简介', '概述', '本片', '本剧', '他', '她', '我', '我们', '他们',
    '她们', '你们', '大家', '众人', '有人', '对方', '对方声音', '孩子', '男人', '女人',
    '老人', '小孩', '声音', '手机', '系统', '观众'
  ]);

  var PRONOUN_RE = /^(他|她|我|你|它|我们|他们|她们|你们|咱们|大家|众人|有人|对方|自己|别人|双方|两人|三人)$/;

  function norm(text) {
    return String(text || '')
      .replace(/\r\n?/g, '\n')
      .replace(/\u3000/g, ' ')
      .replace(/[ \t]+$/gm, '');
  }

  // Fountain 剧本：把独立成行的角色名 + 下一行对白合并为 "角色名：对白"
  function normalizeFountain(text) {
    var lines = text.split('\n');
    var sceneRe = /^\s*(INT\.?|EXT\.?|INT\/EXT|内景|外景|场景|场)\s/i;
    var sceneCount = lines.filter(function (l) { return sceneRe.test(l.trim()); }).length;
    if (sceneCount < 2) return text;
    var out = [];
    for (var i = 0; i < lines.length; i++) {
      var s = lines[i].trim();
      var next = (lines[i + 1] || '').trim();
      var prev = (lines[i - 1] || '').trim();
      if (s && next && !sceneRe.test(s) && !sceneRe.test(next) &&
          /^[\u4e00-\u9fa5A-Za-z·]{2,8}$/.test(s) &&
          !STOP_NAMES.has(s) && !PRONOUN_RE.test(s) &&
          !/[：:。！？，,；;]/.test(s) &&
          (prev === '' || sceneRe.test(prev)) &&
          !findCues(next).length) {
        out.push(s + '：' + next);
        i++;
      } else {
        out.push(lines[i]);
      }
    }
    return out.join('\n');
  }

  function isHeading(line) {
    var s = String(line).trim().replace(/^#{1,6}\s*/, '');
    if (/^第[零〇一二三四五六七八九十百千两0-9]{1,6}[场次幕章集部篇]/.test(s)) return true;
    if (/^(场景|场次|场|Scene|SCENE|INT|EXT|内景|外景)\s*[#:：.．]?\s*\d{0,4}/i.test(s)) return true;
    if (/^【[^】]{1,30}[场次幕章集]】/.test(s)) return true;
    if (/^[（(]?第?[零〇一二三四五六七八九十百千两0-9]{1,6}[场次幕章集][）)]?/.test(s) && s.length < 40) return true;
    return false;
  }

  // 在一段文字中找出所有 "角色名：..." 形式的对白提示
  function findCues(line) {
    var results = [];
    var re = /([\u4e00-\u9fa5A-Za-z·]{2,8})(?:[（(][^）)]{0,14}[）)])?\s*[：:]/g;
    var m;
    while ((m = re.exec(line)) !== null) {
      var name = m[1].trim();
      // 长前缀多半是 "某人低声说：" 这类叙述，截成姓氏 + 名字
      if (name.length > 2) {
        if (SURNAMES.indexOf(name.charAt(0)) >= 0 && NAME_FOLLOW_RE.test(name.charAt(2))) {
          name = name.slice(0, 2);
        } else if (name.length > 3) {
          name = name.slice(0, 2);
        }
      }
      if (STOP_NAMES.has(name) || PRONOUN_RE.test(name)) continue;
      if (/^(时间|地点|人物|角色|音效|字幕|提示|画面|镜号|景别|时长|对话|旁白|画外|总结)/.test(name)) continue;
      if (/^(喊道|说道|问|写着|低声|大声|轻声|发现|想起|看见|听见|摇了摇头|点了点头|转过身|走到|转身|照片|声音)$/.test(name)) continue;
      // 名字不能是纯数字/时间词
      if (TIME_WORDS.indexOf(name) >= 0) continue;
      results.push({ name: name, index: m.index, raw: m[0] });
    }
    return results;
  }

  function parseTime(text) {
    var s = String(text || '');
    var m = s.match(/(?:时间|TIME)\s*[：:]\s*([^\n，,。;；|]{1,24})/i);
    if (m) return m[1].split(/地点|LOCATION/)[0].trim();
    for (var i = 0; i < TIME_WORDS.length; i++) {
      var w = TIME_WORDS[i];
      if (s.indexOf(w) >= 0) {
        if (w.length === 1) {
          // 单字时间词避免误命中普通词
          if (new RegExp(w + '(?:间|志|记|常|本|报|历)').test(s)) continue;
        }
        return w;
      }
    }
    return '';
  }

  function parseLocation(text, heading) {
    var s = String(text || '');
    var m = s.match(/(?:地点|场景位置|LOCATION)\s*[：:]\s*([^\n，,。;；|]{2,24})/i);
    if (m) return m[1].trim();
    var h = String(heading || '').trim();
    h = h.replace(/^#{1,6}\s*/, '').replace(/^第[零〇一二三四五六七八九十百千两0-9]{1,6}[场次幕章集部篇]\s*/, '');
    h = h.replace(/^(场景|场次|场|Scene|SCENE|INT|EXT|内景|外景)\s*[#:：.．]?\s*\d{0,4}\s*/i, '');
    h = h.replace(/[（(][^）)]*[）)]/g, ' ');
    TIME_WORDS.forEach(function (w) { h = h.split(w).join(' '); });
    h = h.replace(/[：:，,。.．、|—\-]/g, ' ').replace(/\s+/g, ' ').trim();
    if (h.length >= 2 && h.length <= 24) return h;
    for (var i = 0; i < LOCATION_WORDS.length; i++) {
      if (s.indexOf(LOCATION_WORDS[i]) >= 0) return LOCATION_WORDS[i];
    }
    m = s.match(/在([\u4e00-\u9fa5]{2,10})(?:里|内|中|外|口|上|边)/);
    if (m) return m[1];
    return '';
  }

  // 小说正文里的地点：从叙述句提取，而不是拿章节标题当地点
  function parseNovelLocation(lines) {
    var head = lines.slice(0, 14).join('\n');
    // 只认"XX里/中/内/外/口/边"且 XX 是简短名词；动词短语不算地点
    var m = head.match(/(?:来到|到了|走进|进入|抵达|回到|赶到)\s*([\u4e00-\u9fa5]{2,6})(?:里|内|中|口|边|旁|镇|村|山|谷|洞|墓|窟|岭|沟|庄|城|寺|庙|河)/);
    if (m) {
      var loc = m[1];
      if (loc.length >= 2 && !COMMON_WORDS.has(loc) && TIME_WORDS.indexOf(loc) < 0 && !PRONOUN_RE.test(loc)) return loc;
    }
    // 明确的地点词（盘龙山、弃尸沟、木鱼镇…）
    var m2 = head.match(/([\u4e00-\u9fa5]{2,5})(?:山|谷|洞|墓|窟|岭|沟|镇|村|城|寺|庙|河|庄)(?=[，。、\s的]|$)/);
    if (m2 && m2[0].length >= 3) {
      var cand = m2[0];
      // 剥离开头的动词/副词前缀：藏在另一座墓 -> 另一座墓，赶紧下山 -> (丢弃)
      var strip = /^(?:藏在|成了|赶紧|赶快|来到|走进|进入|回到|赶到|下了|上了|走到|爬上|躲在|通往|向着|沿着|顺着|越过|穿过|离开|经过)/;
      var stripped = cand.replace(strip, '');
      if (stripped.length >= 2) cand = stripped;
      if (cand.length <= 8 && !COMMON_WORDS.has(cand) && !/^(?:赶紧|赶快|下山|上山|回家|这里|那里)/.test(cand)) return cand;
    }
    for (var i = 0; i < LOCATION_WORDS.length; i++) {
      if (head.indexOf(LOCATION_WORDS[i]) >= 0) return LOCATION_WORDS[i];
    }
    return '';
  }

  function scoreSentence(s) {
    var score = 0;
    EVENT_KEYWORDS.forEach(function (k) { if (s.indexOf(k) >= 0) score += 2; });
    if (/[！!?？]/.test(s)) score += 1;
    if (s.length >= 8 && s.length <= 60) score += 1;
    return score;
  }

  function pickEvents(lines, limit) {
    var candidates = [];
    lines.forEach(function (raw) {
      var line = String(raw).trim();
      if (!line || line.length < 4) return;
      if (isHeading(line)) return;
      if (/^(音效|字幕|提示|镜号|景别|时长|AI生成提示词|分镜图|提示词|时间|地点)(?:\s*[A-Za-z0-9甲乙一二三四])?\s*[：:]/.test(line)) return;
      if (/^(结局|分支|结尾)(?:\s*[A-Za-z0-9甲乙一二三四])?\s*[：:]/.test(line)) return;
      var cues = findCues(line);
      if (cues.length) return; // 对白行不算事件，事件取动作/叙述行
      var body = line.replace(/^[：:\s、]+/, '').trim();
      if (!body || body.length < 4) return;
      candidates.push({ text: body, score: scoreSentence(body) });
    });
    candidates.sort(function (a, b) { return b.score - a.score; });
    var out = [];
    for (var i = 0; i < candidates.length && out.length < (limit || 2); i++) {
      var t = candidates[i].text.replace(/^["“'‘]|["”'’]$/g, '').trim();
      if (!t) continue;
      if (t.length > 42) t = t.slice(0, 40) + '…';
      if (!out.some(function (x) { return x === t; })) out.push(t);
    }
    return out;
  }

  // 轻量线索识别：埋设 / 回收，供线索追踪与制片报告使用
  var CLUE_SETUP_RE = /(伏笔|线索|秘密|谜|钥匙|信封|隐藏|藏着|奇怪|失踪|留下|记号|旧信)/;
  var CLUE_PAYOFF_RE = /(原来|真相|揭开|回收|终于明白|再次出现|谜底|解开|揭示|见光)/;

  function extractClues(lines) {
    var setup = [], payoff = [];
    lines.forEach(function (raw) {
      var line = String(raw).trim();
      if (line.length < 5) return;
      if (/^(音效|字幕|提示|时间|地点|人物|结局|分支|镜号|景别)[：:]/.test(line)) return;
      var t = line.length > 40 ? line.slice(0, 38) + '…' : line;
      if (CLUE_PAYOFF_RE.test(line)) payoff.push(t);
      else if (CLUE_SETUP_RE.test(line)) setup.push(t);
    });
    return { setup: setup.slice(0, 3), payoff: payoff.slice(0, 3) };
  }

  function collectDeclaredCharacters(text) {
    var names = [];
    var lines = text.split('\n');
    lines.forEach(function (line) {
      var s = line.trim();
      var m = s.match(/^(?:人物|角色|人物表|主要人物|角色介绍|人物介绍)\s*[：:]\s*(.+)$/);
      if (m) {
        m[1].split(/[、,，\/｜|;；]/).forEach(function (n) {
          n = n.replace(/[（(].*$/, '').trim();
          if (n.length >= 2 && n.length <= 8) names.push(n);
        });
      }
      // 人物设定行: "林野：20岁男性，..."
      m = s.match(/^([\u4e00-\u9fa5·]{2,8})\s*[：:]\s*(?:\d{1,3}岁|男|女|性格|身份|职业|简介|设定|一位|见习|大学生)/);
      if (m && !STOP_NAMES.has(m[1])) names.push(m[1]);
    });
    return names;
  }

  var SURNAMES = '王李张刘陈杨黄赵吴周徐孙马朱胡郭何高林罗郑梁谢宋唐许韩冯邓曹彭曾肖田董袁潘于蒋蔡余杜叶程苏魏吕丁任沈姚卢姜崔钟谭陆汪范金石廖贾夏韦付方白邹孟熊秦邱江尹薛闫段雷侯龙史陶黎贺顾毛郝龚邵万钱严覃武戴莫孔向汤';
  var NAME_FOLLOW_RE = /[坐站走说看把的了在和与是又转抬低拿推打喊问想盯望冲跑追开关进出回到赶带拎放躺死活笑哭听写读吃喝睡醒等见被让给对从向为以之而]/;

  var COMMON_WORDS = new Set([
    '时间', '地点', '人物', '声音', '故事', '最后', '突然', '因为', '所以', '如果',
    '虽然', '但是', '然后', '现在', '已经', '可能', '应该', '这样', '那样', '什么',
    '怎么', '一个', '没有', '还有', '就是', '不是', '可以', '自己', '他们', '我们',
    '你们', '这里', '那里', '事情', '东西', '时候', '外面', '里面', '旁边', '之间',
    '眼睛', '手指', '脚步', '电话', '照片', '房间', '楼梯', '窗户', '声音', '沉默',
    '清晨', '深夜', '傍晚', '凌晨', '阳光', '雨水', '钥匙', '阁楼', '阿姨', '大家'
  ]);

  function collectNovelNames(fullText) {
    var text = String(fullText || '');
    var counter = Object.create(null);
    function bump(n) {
      if (!n || n.length < 2 || n.length > 3) return;
      if (STOP_NAMES.has(n) || PRONOUN_RE.test(n) || COMMON_WORDS.has(n)) return;
      counter[n] = (counter[n] || 0) + 1;
    }
    var re = new RegExp('([' + SURNAMES + '][\\u4e00-\\u9fa5]{1,2})', 'g');
    var m;
    while ((m = re.exec(text)) !== null) {
      var full = m[1];
      var third = full.charAt(2);
      if (third && NAME_FOLLOW_RE.test(third)) bump(full.slice(0, 2));
      else bump(full);
    }
    // 对白归属加权：姓名后紧跟说话/动作动词
    Object.keys(counter).forEach(function (name) {
      if (new RegExp(name + '(?:说道|说|问道|问|喊道|喊|答道|答|笑道|想道|心想|低声|转过身|点了点头|把|看着)').test(text)) {
        counter[name] += 3;
      }
    });
    var arr = Object.keys(counter)
      .map(function (n) { return { name: n, count: counter[n] }; })
      .filter(function (x) { return x.count >= 3; })
      .sort(function (a, b) { return b.count - a.count; });
    // 前缀/子串归并：按频次降序，"龙子"并入"龙子睛"，"龙岗一"并入"龙岗"
    var kept = [];
    arr.forEach(function (x) {
      for (var i = 0; i < kept.length; i++) {
        var k = kept[i];
        // x 是已知名的子串，且已知名频次不低于 x（长名更可信）→ 丢弃 x
        if (k.name.indexOf(x.name) >= 0 && k.name.length > x.name.length && k.count >= x.count * 0.8) return;
        // 已知名是 x 的子串且频次接近 → 丢弃 x
        if (x.name.indexOf(k.name) >= 0 && k.name.length < x.name.length && k.count >= x.count * 0.6) return;
      }
      kept.push(x);
    });
    return kept.slice(0, 12);
  }

  function detectFormat(text, lines) {
    var headingCount = lines.filter(isHeading).length;
    var chapterCount = lines.filter(function (l) {
      return /^第[零〇一二三四五六七八九十百千两0-9]{1,6}[章节篇部卷]/.test(l.trim().replace(/^#{1,6}\s*/, ''));
    }).length;
    var numbered = lines.filter(function (l) { return /^\d{1,3}$/.test(l.trim()); }).length;
    var cueCount = lines.reduce(function (n, l) { return n + findCues(l).length; }, 0);
    var fountainCount = lines.filter(function (l) {
      return /^\s*(INT\.?|EXT\.?|INT\/EXT|内景|外景)\s/i.test(l.trim());
    }).length;
    if (text.indexOf('<!-- FDX -->') >= 0) return 'fdx';
    if (fountainCount >= 2) return 'fountain';
    if (numbered >= 4) return 'storyboard';
    if (chapterCount >= 2 && cueCount < 3) return 'novel';
    if (chapterCount >= 2) return 'novel';
    if (headingCount >= 2 || (cueCount >= 3 && headingCount >= 1)) return 'screenplay';
    if (cueCount >= 5) return 'screenplay';
    return 'novel';
  }

  function buildScenesFromScreenplay(lines, format) {
    var scenes = [];
    var current = null;
    var startNew = function (heading) {
      current = {
        heading: heading || '',
        lines: [],
        time: '',
        location: '',
        characters: [],
        events: [],
        ending: false,
        endingName: ''
      };
      scenes.push(current);
    };
    if (format === 'storyboard') startNew('分镜表');

    var seenHeading = format === 'storyboard';
    lines.forEach(function (line) {
      var s = line.trim();
      if (!s) return;
      var numbered = format === 'storyboard' && /^\d{1,3}$/.test(s);
      if (isHeading(s) || numbered) {
        startNew(s);
        current.heading = s;
        seenHeading = true;
        return;
      }
      // 标题、人物设定等序幕内容不作为独立场景
      if (!seenHeading) return;
      current.lines.push(s);
    });
    if (!scenes.length || !scenes[0].lines.length) {
      // 没有任何分场标记时，把全文当作一个连续场景
      scenes = [{
        heading: '全文',
        lines: lines.filter(function (l) { return l.trim().length > 0; }),
        time: '', location: '', characters: [], events: [], ending: false, endingName: ''
      }];
    }
    return scenes;
  }

  function buildScenesFromNovel(lines) {
    var paras = lines.filter(function (l) { return l.trim().length > 0; });
    var chapters = [];
    var current = null;
    paras.forEach(function (p) {
      var s = p.trim();
      if (isHeading(s)) {
        current = { heading: s, lines: [], time: '', location: '', characters: [], events: [], ending: false, endingName: '' };
        chapters.push(current);
      } else {
        if (!current) {
          current = { heading: '开篇', lines: [], time: '', location: '', characters: [], events: [], ending: false, endingName: '' };
          chapters.push(current);
        }
        current.lines.push(s);
      }
    });
    if (chapters.length <= 2) {
      // 没有明确章节：按段落切成约 12-24 个时间片段
      var groupSize = Math.max(2, Math.ceil(paras.length / 20));
      var rebuilt = [];
      for (var i = 0; i < paras.length; i += groupSize) {
        var slice = paras.slice(i, i + groupSize);
        rebuilt.push({
          heading: '片段 ' + (rebuilt.length + 1),
          lines: slice,
          time: '', location: '', characters: [], events: [], ending: false, endingName: ''
        });
      }
      return rebuilt;
    }
    return chapters;
  }

  function finalizeScenes(scenes, knownNames, format) {
    var total = scenes.length || 1;
    scenes.forEach(function (scene, idx) {
      var text = scene.lines.join('\n');
      var all = scene.heading + '\n' + text;
      scene.index = idx + 1;
      scene.time = parseTime(all);
      scene.location = format === 'novel'
        ? (parseNovelLocation(scene.lines) || parseLocation(all, scene.heading))
        : parseLocation(all, scene.heading);
      scene.events = pickEvents(scene.lines, 2);
      scene.clues = extractClues(scene.lines);

      var found = [];
      findCues(text).forEach(function (c) {
        // 小说格式下，对白提示必须是已确认的人名，避免"龙子/子睛"这类截断噪声
        if (format === 'novel' && knownNames.indexOf(c.name) < 0) return;
        found.push(c.name);
      });
      knownNames.forEach(function (name) {
        if (text.indexOf(name) >= 0) found.push(name);
        if (scene.heading.indexOf(name) >= 0) found.push(name);
      });
      scene.characters = Array.from(new Set(found));

      var em = all.match(/(?:结局|分支|结尾)(?:\s*[A-Za-z0-9甲乙一二三四])?\s*[：:]\s*([^\n，,。;；]{2,16})/);
      if (format === 'novel') {
        // 小说正文里"结束/逃出/完结"是常用词，只有标题明确标注才算结局
        var titleEnd = /结局|尾声|终章|大结局|完结|剧终|FIN/i.test(scene.heading);
        scene.ending = titleEnd || (!!em && idx >= total - 2);
      } else {
        scene.ending = ENDING_WORDS.some(function (w) { return all.indexOf(w) >= 0; }) && idx >= Math.floor(total * 0.55);
      }
      scene.endingName = em ? em[1] : '';
      scene.raw = scene.lines.slice(0, 12).join('\n');
    });
    return scenes;
  }

  function buildCharacters(scenes, knownNames, format, fullText) {
    var stats = Object.create(null);
    function add(name, type) {
      if (!name || STOP_NAMES.has(name) || PRONOUN_RE.test(name)) return;
      if (!stats[name]) stats[name] = { name: name, scenes: 0, dialogues: 0, mentions: 0, declared: false };
      if (type === 'scene') stats[name].scenes += 1;
      if (type === 'dialogue') stats[name].dialogues += 1;
      if (type === 'declared') stats[name].declared = true;
      if (type === 'mention') stats[name].mentions += 1;
    }
    knownNames.forEach(function (n) { add(n, 'declared'); });
    scenes.forEach(function (scene) {
      scene.characters.forEach(function (n) { add(n, 'scene'); });
      scene.lines.forEach(function (line) {
        findCues(line).forEach(function (c) {
          if (format === 'novel' && knownNames.indexOf(c.name) < 0) return;
          add(c.name, 'dialogue');
        });
      });
    });
    if (format === 'novel') {
      collectNovelNames(fullText).forEach(function (x) { add(x.name, 'mention'); });
    }
    var list = Object.keys(stats).map(function (name) {
      var s = stats[name];
      s.score = s.scenes * 3 + s.dialogues + Math.min(s.mentions, 20) + (s.declared ? 4 : 0);
      return s;
    });
    list.sort(function (a, b) { return b.score - a.score; });
    // 去掉明显噪声：只出现过一次且没有对白、没有声明
    list = list.filter(function (s) { return s.score >= 4 || s.dialogues > 0 || s.declared; });
    if (list.length > 14) list = list.slice(0, 14);
    list.forEach(function (s, i) {
      s.rank = i + 1;
      s.isMain = i < Math.min(2, Math.max(1, Math.ceil(list.length / 4)));
    });
    return list;
  }

  function buildBranches(scenes, characters) {
    var endings = scenes.filter(function (s) { return s.ending; });
    if (!endings.length) {
      var last = scenes[scenes.length - 1];
      if (last) endings = [last];
    }
    return endings.map(function (s, i) {
      return {
        name: s.endingName || ('结局 ' + String.fromCharCode(65 + i % 26)),
        scene: s.index,
        location: s.location,
        characters: s.characters.slice(0, 4)
      };
    });
  }

  function parse(inputText, fileName) {
    var text = normalizeFountain(norm(inputText));
    var lines = text.split('\n');
    var format = detectFormat(text, lines);
    var scenes = format === 'novel'
      ? buildScenesFromNovel(lines)
      : buildScenesFromScreenplay(lines, format);
    if (!scenes.length) {
      scenes = [{ heading: '全文', lines: lines, time: '', location: '', characters: [], events: [], ending: false, endingName: '', index: 1 }];
    }
    var declared = collectDeclaredCharacters(text);
    if (format === 'novel' || format === 'fountain' || format === 'fdx') {
      collectNovelNames(text).forEach(function (x) {
        if (declared.indexOf(x.name) < 0) declared.push(x.name);
      });
    }
    if (format === 'fountain' || format === 'fdx') {
      lines.forEach(function (line) {
        findCues(line).forEach(function (c) {
          if (declared.indexOf(c.name) < 0) declared.push(c.name);
        });
      });
    }
    finalizeScenes(scenes, declared, format);
    var characters = buildCharacters(scenes, declared, format, text);
    // 用最终角色表再过滤一次场景中的噪声角色
    var validNames = new Set(characters.map(function (c) { return c.name; }));
    scenes.forEach(function (scene) {
      scene.characters = scene.characters.filter(function (n) { return validNames.has(n); });
      characters.forEach(function (c) {
        if (scene.characters.indexOf(c.name) >= 0) c.scenes = c.scenes; // 统计已在上面完成
      });
    });
    var branches = buildBranches(scenes, characters);
    return {
      meta: {
        fileName: fileName || '未命名剧本',
        format: format,
        formatLabel: {
          screenplay: '标准剧本', novel: '小说正文', storyboard: '分镜脚本',
          fountain: 'Fountain 剧本', fdx: 'Final Draft 剧本'
        }[format],
        charCount: text.replace(/\s/g, '').length,
        parsedAt: new Date().toLocaleString('zh-CN')
      },
      scenes: scenes,
      characters: characters,
      branches: branches,
      stats: {
        sceneCount: scenes.length,
        characterCount: characters.length,
        eventCount: scenes.reduce(function (n, s) { return n + s.events.length; }, 0),
        clueCount: scenes.reduce(function (n, s) {
          return n + (s.clues ? s.clues.setup.length + s.clues.payoff.length : 0);
        }, 0)
      }
    };
  }

  var api = { parse: parse, detectFormat: detectFormat };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else global.ScriptParser = api;
})(typeof window !== 'undefined' ? window : globalThis);
