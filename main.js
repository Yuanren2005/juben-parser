const { app, BrowserWindow, ipcMain, dialog, Menu, clipboard } = require('electron');
const path = require('path');
const { readAnyFile } = require('./src/file-reader');
const localServer = require('./src/local-server');

let win = null;

function sendOpened(result) {
  if (win && result) win.webContents.send('file-opened', result);
}

function openDialog() {
  dialog.showOpenDialog(win, {
    title: '选择剧本文件',
    filters: [
      { name: '剧本 / 小说', extensions: ['txt', 'md', 'docx', 'fountain', 'fdx', 'json'] },
      { name: '所有文件', extensions: ['*'] }
    ],
    properties: ['openFile']
  }).then(res => {
    if (!res.canceled && res.filePaths.length) {
      try { sendOpened(readAnyFile(res.filePaths[0])); }
      catch (err) { dialog.showErrorBox('读取失败', String(err && err.message ? err.message : err)); }
    }
  });
}

function createWindow() {
  win = new BrowserWindow({
    width: 1520,
    height: 940,
    minWidth: 1100,
    minHeight: 700,
    title: '剧本解析 · 角色时间轴',
    backgroundColor: '#f4f6fa',
    autoHideMenuBar: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false
    }
  });
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
  win.on('closed', () => { win = null; });
}

const menuTemplate = [
  {
    label: '文件',
    submenu: [
      { label: '打开剧本…', accelerator: 'Ctrl+O', click: openDialog },
      { type: 'separator' },
      { label: '退出', role: 'quit' }
    ]
  },
  {
    label: '视图',
    submenu: [
      { label: '重新加载', role: 'reload' },
      { label: '开发者工具', role: 'toggleDevTools' }
    ]
  },
  {
    label: '接口',
    submenu: [
      { label: '本地 API / MCP 设置…', click: () => { if (win) win.webContents.send('show-api-panel'); } },
      { label: '复制 MCP 地址', click: () => {
        const info = localServer.getInfo();
        if (info.mcp) clipboard.writeText(info.mcp);
      } },
      { label: '复制 REST 地址', click: () => {
        const info = localServer.getInfo();
        if (info.base) clipboard.writeText(info.base);
      } }
    ]
  }
];

app.whenReady().then(() => {
  Menu.setApplicationMenu(Menu.buildFromTemplate(menuTemplate));
  ipcMain.handle('read-file', (_, filePath) => readAnyFile(filePath).content);
  ipcMain.handle('open-file', async () => {
    const res = await dialog.showOpenDialog(win, {
      title: '选择剧本文件',
      filters: [
        { name: '剧本 / 小说', extensions: ['txt', 'md', 'docx', 'fountain', 'fdx', 'json'] },
        { name: '所有文件', extensions: ['*'] }
      ],
      properties: ['openFile']
    });
    if (res.canceled || !res.filePaths.length) return null;
    try { return readAnyFile(res.filePaths[0]); }
    catch (err) { dialog.showErrorBox('读取失败', String(err && err.message ? err.message : err)); return null; }
  });
  ipcMain.handle('get-server-info', () => localServer.getInfo());
  ipcMain.handle('toggle-server', async () => {
    return localServer.isRunning() ? await localServer.stop() : await localServer.start(8787);
  });
  ipcMain.handle('set-current', (_, data) => {
    localServer.setCurrent(data);
    return true;
  });
  localServer.setLoadHandler((content, name) => {
    if (win) win.webContents.send('api-load', { content: content, name: name });
  });
  localServer.start(8787).then((info) => {
    console.log('本地 API / MCP 已启动：' + info.base);
  }).catch((err) => {
    console.error('本地接口启动失败：' + (err && err.message ? err.message : err));
  });

  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('before-quit', () => { localServer.stop(); });
