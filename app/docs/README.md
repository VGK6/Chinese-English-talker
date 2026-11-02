# Chinese-English Talker · S0 平台底座 使用说明

> 阶段：S0（F00 平台底座）· 版本 0.1.0 · 契约 V0.1.0
> 本文件说明如何准备环境、启动/停止应用、自测验证与常见问题。完整阶段记录见 `WorkLog/Logs/S0/`。

## 1. 目录结构

```
app/
├─ frontend/                 # Vite + React18 + TS(strict) + Tailwind + React Router + PWA
│  ├─ src/                   # 应用外壳（顶栏/侧栏/底栏/TabBar）、4 个占位页、api、hooks
│  ├─ public/                # favicon 与 PWA 占位图标
│  └─ vite.config.ts         # /api 代理 → 127.0.0.1:8000；PWA（dev 关/build 开）
├─ backend/                  # FastAPI（S0 仅 /api/health）
│  ├─ app/                   # main / config / logging / db
│  └─ .venv/                 # Python 3.11.9 独立虚拟环境（不入库）
├─ shared/contracts/         # 共享契约 V0.1.0：contract.md / types.ts / models.py / version.json
├─ scripts/                  # dev.bat / stop.bat / gen-icons.py
└─ docs/                     # 本文件
```

## 2. 环境要求（用户准备清单，F 直接使用）

| 项 | 要求 | 说明 |
| --- | --- | --- |
| Node.js | ≥18（本机 v24.18.0） | `node -v` 自查 |
| Python | 3.11.x（本机 3.11.9，pyenv 默认 `python`） | 仅后端使用 |
| 磁盘 | ≥1GB | venv + node_modules |

## 3. 首次准备（仅在克隆后执行一次）

```bat
cd app\frontend
npm install --ignore-scripts
```

> 说明：`--ignore-scripts` 用于规避某些受限环境下的安装脚本限制；esbuild 等原生依赖通过 npm 平台包提供，无需安装脚本。
> 网络慢时可加 `--registry=https://registry.npmmirror.com`。

```bat
cd app\backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

## 4. 启动 / 停止

| 操作 | 命令 | 说明 |
| --- | --- | --- |
| 一键启动 | `app\scripts\dev.bat` | 后台隐藏窗口启动后端(:8000) → 前端(:5173) → 自动打开浏览器；PID 写入 `app\scripts\pids\` |
| 一键停止 | `app\scripts\stop.bat` | 按 PID 树 `taskkill /T` 结束，并对 8000/5173 端口做兜底清理；不留孤儿进程 |

访问：<http://127.0.0.1:5173>（健康检查：<http://127.0.0.1:8000/api/health>）
端口被占用时 dev.bat 会提示，先运行 stop.bat 或关闭占用进程。

## 5. 生成物与日志位置

| 内容 | 位置 |
| --- | --- |
| SQLite 数据库 | `app/backend/data/app.db`（启动时自动创建，`PRAGMA user_version=1`，含 `meta` 表） |
| 后端日志（轮转 1MB×3） | `app/backend/logs/app.log` |
| uvicorn 输出 | `app/backend/logs/uvicorn.out.log` / `uvicorn.err.log` |
| 前端 dev 输出 | `app/frontend/dev.out.log` / `dev.err.log` |
| 后端配置 | `app/backend/config.json`（首次启动自动生成；默认值合并保护，勿入 git） |
| 前端构建产物 | `app/frontend/dist/`（`npm run build`，含 `manifest.webmanifest` 与 SW） |

## 6. 自测清单（对应 S0 验收标准）

1. 双击 `app\scripts\dev.bat`，浏览器自动打开 `localhost:5173`，四个模块路由可切换；
2. 顶栏状态点变绿（后端已连接）；`/api/health` 返回 JSON；
3. 窗口缩窄 <768px：侧栏消失出现底部 TabBar（单词/听力/设置），对话入口隐藏；直接访问 `/chat` 显示"仅 PC 端可用"；
4. 顶栏太阳/月亮按钮切换主题；设置页"外观"选择跟随系统/亮色/暗色；刷新后保持；
5. `app/backend/data/app.db` 存在且 `user_version=1`；`app/backend/logs/app.log` 含启动日志；
6. `cd app\frontend && npm run build` 成功，`dist/` 含 `manifest.webmanifest` 与 SW 文件；dev 模式不注册 SW；
7. `app\scripts\stop.bat` 后无 uvicorn/node 残留进程（任务管理器确认）；
8. `cd app\frontend && npm run typecheck` 通过；`cd app\backend && .\.venv\Scripts\python.exe -m compileall app` 通过；
9. 契约三文件（contract.md / types.ts / models.py）字段一致（抽查 Transcript / Card / ReviewLog）。

## 7. 常见问题

| 现象 | 处理 |
| --- | --- |
| npm install 报 EPERM | 受限环境请使用工作区缓存：`npm install --ignore-scripts --cache .npm-cache`；或授权后在正常终端执行 |
| 端口 8000/5173 被占用 | 运行 `stop.bat` 兜底清理，或手动关闭占用进程 |
| 后端状态点红色 | 查看 `app/backend/logs/app.log` 与 `uvicorn.err.log`；确认 `backend/.venv` 已创建并装好依赖 |
| 页面空白/接口 404 | 确认 dev.bat 完整跑完（两个服务都就绪）；前端 dev 下 `/api` 由 Vite 代理到 8000 |
| PWA 安装按钮不出现 | dev 模式不注册 SW 属预期；需 `npm run build` 后用 `npm run preview` 或部署后验证 |
| 修改前端端口后接口跨域 | 前端端口变更时，需同步修改 `app/backend/config.json` 的 `server.cors_origins`（T01-02） |

## 8. 契约与版本

- 契约版本：`app/shared/contracts/version.json`（V0.1.0）；
- 后端版本：`app/backend/app/main.py` 的 `APP_VERSION`；
- 前端版本：`app/frontend/package.json`；
- 字段定义权威文件：`app/shared/contracts/contract.md`。
