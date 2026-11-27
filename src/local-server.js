/* 本地接口服务：REST API + MCP (Streamable HTTP)
 * 仅监听 127.0.0.1，所有解析都在本机完成，不上传任何文本。
 */
const http = require('http');
const Core = require('./core.js');
const { readAnyFile } = require('./file-reader.js');

let server = null;
let port = 0;
let currentData = null;
let loadHandler = null;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept'
};

const TOOLS = [
  {
    name: 'parse_script_text',
    description: '把剧本文本或小说正文解析为角色、时间、地点、事件、结局分支与线索结构。',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: '剧本 / 小说正文' },
        fileName: { type: 'string', description: '可选文件名，用于报告标题' }
      },
      required: ['text']
    }
  },
  {
    name: 'parse_script_file',
    description: '读取本地剧本文件并解析，支持 txt / md / docx / fountain / fdx（Final Draft）。',
    inputSchema: {
      type: 'object',
      properties: { path: { type: 'string', description: '本地文件绝对路径' } },
      required: ['path']
    }
  },
  {
    name: 'get_current_analysis',
    description: '获取桌面程序当前载入的解析结果（精简结构）。',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'generate_production_report',
    description: '生成 Markdown 制片报告：角色 Bible、场景清单、结局分支、线索追踪。可传 text 解析后生成。',
    inputSchema: {
      type: 'object',
      properties: { text: { type: 'string', description: '可选：剧本文本；不传则使用当前载入的剧本' } }
    }
  },
  {
    name: 'export_scenes_csv',
    description: '生成带 BOM 的场景清单 CSV，Excel 可直接打开。',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'load_into_app',
    description: '把剧本文本载入桌面程序界面显示。',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: '剧本文本' },
        fileName: { type: 'string', description: '显示用的文件名' }
      },
      required: ['text']
    }
  },
  {
    name: 'list_supported_formats',
    description: '列出支持的剧本格式与接口说明。',
    inputSchema: { type: 'object', properties: {} }
  }
];

function sendJson(res, status, obj) {
  const body = Buffer.from(JSON.stringify(obj), 'utf8');
  res.writeHead(status, Object.assign({}, CORS, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length
  }));
  res.end(body);
}

function sendText(res, status, text, type) {
  const body = Buffer.from(String(text == null ? '' : text), 'utf8');
  res.writeHead(status, Object.assign({}, CORS, {
    'Content-Type': (type || 'text/plain') + '; charset=utf-8',
    'Content-Length': body.length
  }));
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 40 * 1024 * 1024) {
        reject(new Error('请求体超过 40 MB 限制'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw.trim()) return resolve({});
      try { resolve(JSON.parse(raw)); }
      catch (e) { reject(new Error('请求体不是合法 JSON：' + e.message)); }
    });
    req.on('error', reject);
  });
}

function mcpError(id, code, message) {
  return { jsonrpc: '2.0', id: id, error: { code: code, message: message } };
}

function toolText(text, isError) {
  return { content: [{ type: 'text', text: String(text) }], isError: !!isError };
}

function callTool(name, args) {
  args = args || {};
  switch (name) {
    case 'parse_script_text': {
      if (!args.text) throw new Error('缺少 text 参数');
      const data = Core.parse(args.text, args.fileName || 'API 文本');
      return toolText(JSON.stringify(Core.summarize(data), null, 2));
    }
    case 'parse_script_file': {
      if (!args.path) throw new Error('缺少 path 参数');
      const file = readAnyFile(args.path);
      const data = Core.parse(file.content, file.name);
      return toolText(JSON.stringify(Core.summarize(data), null, 2));
    }
    case 'get_current_analysis': {
      if (!currentData) return toolText('当前桌面程序尚未载入剧本', true);
      return toolText(JSON.stringify(Core.summarize(currentData), null, 2));
    }
    case 'generate_production_report': {
      if (args.text) {
        const data = Core.parse(args.text, args.fileName || 'API 文本');
        return toolText(Core.buildReport(data));
      }
      if (!currentData) return toolText('当前桌面程序尚未载入剧本', true);
      return toolText(Core.buildReport(currentData));
    }
    case 'export_scenes_csv': {
      if (!currentData) return toolText('当前桌面程序尚未载入剧本', true);
      return toolText(Core.buildCsv(currentData));
    }
    case 'load_into_app': {
      if (!args.text) throw new Error('缺少 text 参数');
      if (!loadHandler) return toolText('桌面程序未连接', true);
      loadHandler(args.text, args.fileName || 'API 载入.txt');
      return toolText('已载入桌面界面：' + (args.fileName || 'API 载入.txt'));
    }
    case 'list_supported_formats':
      return toolText('支持：标准剧本、分镜脚本、小说正文、Fountain (.fountain)、Final Draft (.fdx)、docx、txt、md。\n' +
        'REST：/api/parse、/api/parse/file、/api/current、/api/report、/api/scenes.csv、/api/load。');
    default:
      throw new Error('未知工具：' + name);
  }
}

async function handleMcp(req, res) {
  let body;
  try { body = await readBody(req); }
  catch (e) { return sendJson(res, 200, mcpError(null, -32700, e.message)); }

  const id = body && body.id !== undefined ? body.id : null;
  const method = body && body.method;

  if (method === 'notifications/initialized' || method === 'notifications/cancelled') {
    res.writeHead(204, CORS);
    return res.end();
  }

  let result;
  try {
    if (method === 'initialize') {
      result = {
        protocolVersion: '2025-03-26',
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'script-parser', version: '1.0.0' },
        instructions: '本地剧本解析服务。用 parse_script_text / parse_script_file 解析剧本，用 generate_production_report 生成制片报告。'
      };
    } else if (method === 'ping') {
      result = {};
    } else if (method === 'tools/list') {
      result = { tools: TOOLS };
    } else if (method === 'tools/call') {
      const name = body.params && body.params.name;
      result = callTool(name, body.params && body.params.arguments);
    } else if (method === 'resources/list') {
      result = { resources: [] };
    } else if (method === 'prompts/list') {
      result = { prompts: [] };
    } else {
      return sendJson(res, 200, mcpError(id, -32601, '不支持的方法：' + method));
    }
  } catch (e) {
    return sendJson(res, 200, toolError(id, e));
  }
  return sendJson(res, 200, { jsonrpc: '2.0', id: id, result: result });
}

function toolError(id, e) {
  return mcpError(id, -32000, e && e.message ? e.message : String(e));
}

async function handle(req, res) {
  if (req.method === 'OPTIONS') { res.writeHead(204, CORS); return res.end(); }
  let url;
  try { url = new URL(req.url, 'http://127.0.0.1'); }
  catch (e) { return sendJson(res, 400, { error: 'bad url' }); }
  const pathname = url.pathname;

  try {
    if (pathname === '/health' && req.method === 'GET') {
      return sendJson(res, 200, { ok: true, service: '剧本解析本地接口', version: 1, mcp: '/mcp' });
    }
    if (pathname === '/api/status' && req.method === 'GET') {
      return sendJson(res, 200, Object.assign({}, getInfo(), {
        currentFile: currentData && currentData.meta ? currentData.meta.fileName : null
      }));
    }
    if (pathname === '/api/parse' && req.method === 'POST') {
      const body = await readBody(req);
      if (!body.text) return sendJson(res, 400, { error: '缺少 text 字段' });
      return sendJson(res, 200, Core.parse(body.text, body.fileName || 'API 文本'));
    }
    if (pathname === '/api/parse/file' && req.method === 'POST') {
      const body = await readBody(req);
      if (!body.path) return sendJson(res, 400, { error: '缺少 path 字段' });
      const file = readAnyFile(body.path);
      return sendJson(res, 200, Core.parse(file.content, body.fileName || file.name));
    }
    if (pathname === '/api/current' && req.method === 'GET') {
      if (!currentData) return sendJson(res, 404, { error: '桌面程序尚未载入剧本' });
      return sendJson(res, 200, currentData);
    }
    if (pathname === '/api/report' && req.method === 'GET') {
      if (!currentData) return sendJson(res, 404, { error: '桌面程序尚未载入剧本' });
      return sendText(res, 200, Core.buildReport(currentData), 'text/markdown');
    }
    if (pathname === '/api/scenes.csv' && req.method === 'GET') {
      if (!currentData) return sendJson(res, 404, { error: '桌面程序尚未载入剧本' });
      return sendText(res, 200, Core.buildCsv(currentData), 'text/csv');
    }
    if (pathname === '/api/load' && req.method === 'POST') {
      const body = await readBody(req);
      if (!body.text) return sendJson(res, 400, { error: '缺少 text 字段' });
      if (!loadHandler) return sendJson(res, 503, { error: '桌面程序未连接' });
      loadHandler(body.text, body.fileName || 'API 载入.txt');
      return sendJson(res, 200, { ok: true, fileName: body.fileName || 'API 载入.txt' });
    }
    if (pathname === '/mcp' && req.method === 'POST') {
      return await handleMcp(req, res);
    }
    if (pathname === '/mcp' && req.method === 'GET') {
      return sendJson(res, 200, { message: 'MCP Streamable HTTP 端点，请使用 POST 发送 JSON-RPC 请求', endpoint: '/mcp' });
    }
    return sendJson(res, 404, { error: '未知端点：' + pathname });
  } catch (e) {
    return sendJson(res, 500, { error: e && e.message ? e.message : String(e) });
  }
}

function getInfo() {
  return {
    running: !!server,
    port: port,
    base: server ? ('http://127.0.0.1:' + port) : '',
    mcp: server ? ('http://127.0.0.1:' + port + '/mcp') : ''
  };
}

function start(preferred) {
  if (server) return Promise.resolve(getInfo());
  const first = Number(preferred) || 8787;
  return new Promise((resolve, reject) => {
    let p = first;
    const attempt = () => {
      const s = http.createServer(handle);
      s.on('error', (e) => {
        if (e.code === 'EADDRINUSE' && p < first + 20) { p += 1; attempt(); }
        else reject(e);
      });
      s.listen(p, '127.0.0.1', () => {
        server = s;
        port = p;
        resolve(getInfo());
      });
    };
    attempt();
  });
}

function stop() {
  return new Promise((resolve) => {
    if (!server) return resolve(getInfo());
    server.close(() => { server = null; port = 0; resolve(getInfo()); });
  });
}

module.exports = {
  start, stop, getInfo,
  isRunning: () => !!server,
  setCurrent: (data) => { currentData = data; },
  getCurrent: () => currentData,
  setLoadHandler: (fn) => { loadHandler = fn; },
  tools: TOOLS
};
