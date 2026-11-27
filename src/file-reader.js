/* 本地文件读取：txt / md / docx / fountain / fdx，主进程与 API/MCP 共用 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { extractFdx } = require('./fdx-reader.js');

function decodeBuffer(buf) {
  let text = '';
  try { text = new TextDecoder('utf-8').decode(buf); } catch (e) { text = buf.toString('utf8'); }
  if (text.indexOf('\ufffd') >= 0) {
    try { text = new TextDecoder('gbk').decode(buf); } catch (e) { /* 保持原样 */ }
  }
  return text.replace(/^\uFEFF/, '');
}

function xmlToText(xml) {
  return xml
    .replace(/<w:tab[^>]*\/>/g, '\t')
    .replace(/<w:br[^>]*\/>/g, '\n')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(parseInt(n, 10)))
    .replace(/&amp;/g, '&');
}

function extractDocx(buf) {
  const EOCD = 0x06054b50;
  let eocd = -1;
  const min = Math.max(0, buf.length - 66000);
  for (let i = buf.length - 22; i >= min; i--) {
    if (buf.readUInt32LE(i) === EOCD) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('无法识别 docx 压缩包结构');
  const count = buf.readUInt16LE(eocd + 10);
  let pos = buf.readUInt32LE(eocd + 16);
  for (let i = 0; i < count; i++) {
    if (pos + 46 > buf.length || buf.readUInt32LE(pos) !== 0x02014b50) break;
    const method = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localOff = buf.readUInt32LE(pos + 42);
    const name = buf.toString('utf8', pos + 46, pos + 46 + nameLen);
    if (name === 'word/document.xml') {
      const lNameLen = buf.readUInt16LE(localOff + 26);
      const lExtraLen = buf.readUInt16LE(localOff + 28);
      const start = localOff + 30 + lNameLen + lExtraLen;
      const raw = buf.subarray(start, start + compSize);
      const xml = method === 8 ? zlib.inflateRawSync(raw).toString('utf8') : raw.toString('utf8');
      return xmlToText(xml);
    }
    pos += 46 + nameLen + extraLen + commentLen;
  }
  throw new Error('docx 中未找到 word/document.xml');
}

function readAnyFile(filePath) {
  const clean = String(filePath || '').replace(/^["']|["']$/g, '');
  const ext = path.extname(clean).toLowerCase();
  const buf = fs.readFileSync(clean);
  let content;
  if (ext === '.docx') content = extractDocx(buf);
  else if (ext === '.fdx') content = extractFdx(buf.toString('utf8'));
  else content = decodeBuffer(buf);
  return { name: path.basename(clean), content, path: clean, ext: ext.slice(1) };
}

module.exports = { readAnyFile, extractDocx, decodeBuffer, xmlToText };
