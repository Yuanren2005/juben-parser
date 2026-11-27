/* Final Draft (.fdx) 轻量读取器：把 XML 段落转成解析器可识别的纯文本
 * 同时兼容 Node（主进程）与浏览器全局，纯本地无网络。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FdxReader = factory();
})(typeof self !== 'undefined' ? self : globalThis, function () {
  'use strict';

  function decode(s) {
    return String(s || '')
      .replace(/<[^>]+>/g, '')
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
      .replace(/&#(\d+);/g, function (_, n) { return String.fromCharCode(parseInt(n, 10)); })
      .replace(/&amp;/g, '&')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function extractFdx(xml) {
    var source = String(xml || '');
    if (source.indexOf('<FinalDraft') < 0 && source.indexOf('<Paragraph') < 0) {
      throw new Error('不是有效的 Final Draft (.fdx) 文件');
    }
    var out = ['<!-- FDX -->'];
    var re = /<Paragraph\b([^>]*)>([\s\S]*?)<\/Paragraph>/gi;
    var m, n = 0, pending = '';
    function flush() { if (pending) { out.push(pending); pending = ''; } }

    while ((m = re.exec(source)) !== null) {
      var attrs = m[1] || '';
      var body = m[2] || '';
      var tm = body.match(/<Text\b[^>]*>([\s\S]*?)<\/Text>/i);
      var text = decode(tm ? tm[1] : '');
      if (!text) continue;
      var typeMatch = attrs.match(/Type\s*=\s*["']([^"']+)["']/i);
      var type = typeMatch ? typeMatch[1] : '';
      if (/Scene Heading/i.test(type)) {
        flush();
        n += 1;
        out.push('第' + n + '场 ' + text);
      } else if (/Character/i.test(type)) {
        flush();
        pending = text + '：';
      } else if (/Dialogue/i.test(type)) {
        if (pending) { out.push(pending + text); pending = ''; }
        else out.push(text);
      } else {
        flush();
        out.push(text);
      }
    }
    flush();
    if (n === 0) throw new Error('未在该 .fdx 文件中找到场景标题');
    return out.join('\n');
  }

  return { extractFdx: extractFdx };
});
