# 剧本解析软件

一个**纯离线**的剧本 / 小说解析桌面工具。把剧本文本拖进软件，自动识别场景、角色、时间、地点、事件与线索，并用三种可视化视图呈现故事结构。支持 REST API 与 MCP 接口，方便接入其他工具。

> **说明**
> 本产品只是一个不成熟的理念，可以拿去参考，可进行二次创作。有什么建议可发送邮件至 1219451677@qq.com。

## 功能特性

- **拖拽解析**：支持 `.txt` / `.md` / `.docx` / `.fountain` / `.fdx` / `.json`，拖入即解析，全程离线、不上传任何数据。
- **三种视图**：
  - **交汇图**：角色纵轴 × 时间横轴 × 场景交汇节点，右侧展示结局分支；长篇自动分页。
  - **泳道视图**：每个角色一行，按场景铺开，便于制片拆解与出场分析。
  - **地图式位置图**：按剧本里的地址方位与包含关系排版——总区域大框 → 方位区域框 → 区域内地点框，箭头表示场景间的移动。
- **自适应缩放**：打开剧本时按图长自动选比例；滑块拉到 0 档即全览；另有上下 / 左右滑块，放大后可自由平移。
- **节点编辑**：点击场景节点可查看并修改时间、地点、角色、事件与线索。
- **导出**：SVG / PNG / JSON、制片报告 Markdown、场景 CSV。
- **本地接口**：内置 REST 与 MCP 服务，可被外部程序或 AI 工具调用。

## 快速开始

```bash
# 安装依赖
npm install

# 启动桌面应用
npm start
```

在窗口中点击「打开文件」或直接把剧本拖进去即可。若 npm 下载 Electron 较慢，可使用镜像：

```bash
ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ npm install
```

打包可执行文件：

```bash
npm run package
```

## 三种视图说明

| 视图 | 用途 |
| --- | --- |
| 交汇图 | 看角色轨迹如何在场景里汇聚，适合把握主线与结局分支。场景数超过 40 时自动分页。 |
| 泳道视图 | 看每个角色的出场分布，适合制片排期与戏份统计。 |
| 位置图 | 看地点层级（XX 包含 XX）与方位分布，箭头标出场景间的移动，如「下山」「穿过」。 |

## 本地 REST / MCP 接口

应用启动后默认监听 `127.0.0.1:8787`（被占用则顺延端口）。可在软件的「接口」面板中查看状态与开关。

主要 REST 端点：

- `GET /health` — 健康检查
- `POST /api/parse` — 解析文本
- `POST /api/parse/file` — 解析本地文件
- `GET /api/current` — 获取当前分析结果
- `GET /api/report` — 生成制片报告
- `GET /api/scenes.csv` — 导出场景 CSV
- `POST /api/load` — 把结果载入软件界面

MCP 端点 `POST /mcp`，支持 `initialize` / `tools/list` / `tools/call`，工具包括 `parse_script_text`、`parse_script_file`、`get_current_analysis`、`generate_production_report`、`export_scenes_csv`、`load_into_app`、`list_supported_formats`。

## 支持格式与解析规则

解析完全基于本地规则，不依赖网络或大模型。识别内容包括：

- 场景标题与编号（含小说章节）
- 角色名（按中文姓名模式与出场频次归并）
- 时间、地点、事件、线索与结局
- Fountain 与 Final Draft（`.fdx`）格式

地点用「地点：XXX」明确标注时，位置图的层级与连线会更准确。

## 目录结构

```
src/
  app.js          界面交互与三种视图的调度
  parser.js       离线解析规则核心
  core.js         解析 / 报告 / CSV 的共享入口
  file-reader.js  文件读取与编码识别
  fdx-reader.js   Final Draft XML 解析
  place-chart.js  地图式位置图布局
  local-server.js REST 与 MCP 服务
  index.html      主界面
  styles.css      样式
main.js / preload.js   Electron 主进程与桥接
samples/             示例剧本与小说
灵脉劫_解析.json / 灵脉劫_制片报告.md   长篇实测数据
```

## 许可与说明

本产品只是一个不成熟的理念，可以拿去参考，可进行二次创作。有什么建议可发送邮件至 1219451677@qq.com。
