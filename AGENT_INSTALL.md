# WebPilot AI Agent 一键安装与使用手册（站点取证增强版）

> **给 AI Agent 的阅读说明**：当用户把本仓库丢给你并说「帮我装一下 WebPilot / 配一下这个 MCP」时，请**严格按本文档 Step 1 → Step 5 顺序执行**。
> - **核心铁律 1（禁止装老版 npm）**：本分支包含站点蓝图探测增强（`captureResponseBody` 完整请求/响应体采集、跨子域过滤、`form_schema` 整页表单与下拉字典快照、去除泛化 `name` 误脱敏），旧版公开 npm 包 `webpilot-mcp-server` 可能尚未包含这些能力。**必须从本仓库 `mcp-server/` 源码编译并指向本地 `dist/server.js`**，不要执行 `npm install -g webpilot-mcp-server`。
> - **核心铁律 2（增量写入配置）**：修改用户 MCP 配置文件时，**只增量添加/更新 `webpilot` 这一项**，严禁覆盖或清空用户已配置的其他 MCP Server。
> - **核心铁律 3（明确人机分工）**：Step 1~3 由 Agent 自动完成；Step 4（Chrome 加载本地扩展）无法通过命令行完成，必须暂停并给出精准目录路径让用户手动操作 3 下；用户确认后执行 Step 5 验收。

---

## Step 1（Agent 自动执行）：检查环境并从源码编译 MCP Server

> ⚠️ **注意**：仓库根目录**没有** `package.json`，所有依赖安装与编译命令必须在 **`mcp-server/`** 子目录下执行。`browser-extension/` 为 Chrome 原生源码直载，**无需构建**。

1. 检查 Node.js 版本（要求 ≥ 18 LTS）：
   ```bash
   node -v
   npm -v
   ```
2. 进入 `mcp-server/` 安装依赖并编译：
   ```bash
   cd <REPO_ROOT>/mcp-server
   npm install
   npm run build
   ```
3. 确认编译产物存在：
   - `<REPO_ROOT>/mcp-server/dist/server.js`（必须存在且非空）
   - （可选自检）`npm test` 应全绿（含站点探测增强单测）

---

## Step 2（Agent 自动执行）：注册 `webpilot` MCP Server

根据当前正在使用的 AI 客户端，定位对应配置文件并**增量合并** `webpilot` 条目（将 `<REPO_ROOT>` 替换为本机实际绝对路径；**Windows 路径请统一使用正斜杠 `/`**）：

### 2.1 Antigravity
- **全局配置文件**：`~/.gemini/config/mcp_config.json`（Windows：`C:/Users/<用户名>/.gemini/config/mcp_config.json`）
- 在 `mcpServers` 对象下新增：
  ```json
  {
    "mcpServers": {
      "webpilot": {
        "command": "node",
        "args": ["<REPO_ROOT>/mcp-server/dist/server.js"]
      }
    }
  }
  ```

### 2.2 Cursor
- **全局配置文件**：`~/.cursor/mcp.json`（或工作区 `.cursor/mcp.json`）
- JSON 结构同上（`mcpServers.webpilot`）。

### 2.3 Claude Code
- 优先使用 CLI（自动增量写入，不破坏既有配置）：
  ```bash
  claude mcp add --scope user webpilot -- node "<REPO_ROOT>/mcp-server/dist/server.js"
  ```
- 或手动合并到 `~/.claude.json` 的 `mcpServers.webpilot`。

### 2.4 Codex CLI
- **全局配置文件**：`~/.codex/config.toml`
- 追加段落：
  ```toml
  [mcp_servers.webpilot]
  command = "node"
  args = ["<REPO_ROOT>/mcp-server/dist/server.js"]
  ```

### 2.5 其他 MCP 客户端 / 端口说明
- MCP Server 启动时会自动在 `127.0.0.1:8765` 启动 WebSocket 桥接服务（**不要**启动仓库里废弃的 `daemon/`）。
- 支持多 AI 窗口/多 IDE 同时使用（leader-follower 模式，端口 `8765` / `8766` 自动协同，无需额外配置）。

---

## Step 3（Agent 自动执行，推荐）：安装配套 Skill

将本仓库自带的操作技能复制到全局 skills 目录，让 AI 懂得优先使用精简 7 工具面及 `form_schema` / `captureResponseBody` 正确参数：

- 源文件：`<REPO_ROOT>/mcp-server/skills/webpilot-browser/SKILL.md`
- 推荐目标目录（按本机既有目录选一个，若已存在则更新覆盖）：
  - `~/.agents/skills/webpilot-browser/SKILL.md`（Antigravity / Codex / 通用）
  - 或 `~/.claude/skills/webpilot-browser/SKILL.md`（Claude Code）

---

## Step 4（暂停，提示用户手动操作）：Chrome 加载本地扩展

Agent 完成 Step 1~3 后，**把本机真实绝对路径打印给用户**，请用户按以下 4 步操作（约 30 秒）：

1. 在 Chrome 地址栏打开：`chrome://extensions/`
2. 打开右上角 **「开发者模式」** 开关
3. 点击左上角 **「加载已解压的扩展程序」** → 选择目录：
   `<REPO_ROOT>/browser-extension`
   > 如果之前已经装过 WebPilot 扩展，请先确认它指向的是本仓库的 `browser-extension` 目录，然后点击卡片上的 **「刷新（重新加载）」** 按钮。
4. **重启或刷新当前 AI 客户端的 MCP 连接**，然后点击 Chrome 工具栏里的 WebPilot 扩展图标，确认状态为 **已连接 `ws://localhost:8765`**（若显示断开则点一下 **Connect**）。

---

## Step 5（刷新 MCP 后，Agent 自检验收）

用户完成 Step 4 并刷新 MCP 后，Agent 依次执行以下 3 步验收（全部通过才算安装成功）：

1. **验证通道连通**：调用 `browser_page({ action: "list_tabs" })` → 能正常返回当前 Chrome 标签页列表。
2. **验证是增强源码版（非老 npm 版）**：调用 `browser_read({ action: "form_schema", includeHidden: true })` → 返回表单控件分组 JSON，**无**「unknown action `form_schema`」报错。
3. **验证响应体采集与脱敏**：调用 `browser_debug({ action: "network_start", captureResponseBody: true })` → 返回提示包含 `captureResponseBody=on`，确认后调用 `browser_debug({ action: "network_stop" })` 关闭采集。

---

## Step 6：日常使用指南（站点蓝图取证标准流程）

### 定位与红线（请务必遵守）
- **WebPilot 是开发期「前端取证眼睛」，不是线上「无人值守执行器」**：负责帮 AI 从用户已登录的有头 Chrome 里抓齐目标站的 **JS bundle、完整请求/响应报文、跨子域接口与整页表单/下拉字典**；拿到接口契约后，自动化执行逻辑请写到业务侧执行器中。
- **脱敏蓝图绝不入 git**：默认 `redactSecrets=true` 会自动把 `password / token / cookie / id_card / real_name / ...` 打码为 `[REDACTED]`（刻意保留泛化 `name` 以免破坏字典项名），但导出到本地的蓝图文件仍禁止提交到仓库。

### 标准 4 步取证流程（可直接作为提示词模板）

1. 用户先在自己的 Chrome 中手动登录目标网站并打开业务/表单页。
2. 开启带响应体采集并**强制绕过缓存刷新**（⚠️ 不带 `bypassCache: true` 时命中缓存的资源可能拿不到响应体）：
   - `browser_debug({ action: "network_start", captureResponseBody: true, maxBodyBytes: 2097152 })`
   - `browser_page({ action: "reload", bypassCache: true })`
3. 用户在页面里点开下拉框或保存 1 个表单模块（高危不可逆操作**严禁点击最终提交**）。
4. 导出整页表单结构与完整接口报文并停止采集：
   - `browser_read({ action: "form_schema", includeHidden: true })`
   - `browser_debug({ action: "network_resources", includeBodies: true, domain: "<目标主域>", includeSubdomains: true })`
   - `browser_debug({ action: "network_stop" })`

### 已知边界与排查速查

| 现象 | 原因 | 正确处理 |
|------|------|----------|
| 刷新后 `network_resources` 响应体为空 | 命中了浏览器缓存 | 刷新时务必传 `reload({ bypassCache: true })` |
| `browser_debug(evaluate)` 报 CSP `unsafe-eval` 错误 | 目标站开启了严格 CSP | 不要硬走 `evaluate`；优先通过 `network_resources(includeBodies:true)` 抓前端 JS bundle 静态分析 |
| 报错「no browser connection」 | 扩展未连接或未刷新 | 打开 Chrome WebPilot 弹窗点 **Connect**；如刚拉过新代码，先去 `chrome://extensions/` 点 **重新加载** |
| 工具里找不到 `form_schema` | 误装了公版 npm 或未重新编译 | 检查 MCP 配置是否指向本地 `<REPO_ROOT>/mcp-server/dist/server.js`，并重新执行 `cd mcp-server && npm run build` |
