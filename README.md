# WebPilot MVP

> **AI Agent 一键安装与站点取证使用指南（中文）**：如果直接把本项目交给 AI Agent 安装，请让 Agent 优先阅读 **[AGENT_INSTALL.md](./AGENT_INSTALL.md)**（请从 `mcp-server/` 源码编译，以确保包含本分支的站点蓝图探测增强能力）。

WebPilot lets an MCP-compatible AI client control Chrome through a locally installed extension.

## Architecture

```
AI client -- stdio --> MCP Server (also WebSocket bridge) <-- ws://localhost:8765 --> Chrome extension
```

The MCP Server now includes the WebSocket bridge. Do not start the legacy `daemon/` package: one MCP process is the only required local service.

Component responsibilities, data flow, and design rationale are documented in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

Multiple MCP processes can run at once. The first to bind `8765` becomes the **leader** and owns the extension connection; later processes become **followers** and forward commands through the leader over the internal proxy port `8766`. See `INSTALL.md` for the full leader-follower and session model.

## Setup

1. Install the extension from `browser-extension/` through `chrome://extensions/` in developer mode. The folder ships with the npm package: after `npm install -g webpilot-mcp-server`, find it at `$(npm root -g)/webpilot-mcp-server/browser-extension/` (Windows: `%APPDATA%\npm\node_modules\webpilot-mcp-server\browser-extension\`). When building from source, use the `browser-extension/` folder at this repository's root.
2. Install the MCP Server. The recommended way is from npm (ships the compiled server, `definitions/`, `skills/`, and `browser-extension/`):

   ```bash
   npm install -g webpilot-mcp-server
   # 或临时使用：npx webpilot-mcp-server
   ```

   Alternatively, build from source:

   ```bash
   cd mcp-server
   npm install
   npm run build
   ```

3. Register the server with your AI client. If installed from npm, only the command name is needed:

   ```json
   {
     "mcpServers": {
       "webpilot": {
         "command": "webpilot-mcp"
       }
     }
   }
   ```

   If built from source, point `args` at the compiled server (replace with the absolute path on your computer):

   ```json
   {
     "mcpServers": {
       "webpilot": {
         "command": "node",
         "args": ["/absolute/path/to/webdoc/mcp-server/dist/server.js"]
       }
     }
   }
   ```

4. Start or reconnect the MCP client. The extension connects to `ws://localhost:8765` by default; if the MCP server runs elsewhere, set the **MCP server address** in the extension popup to `ws://<host>:<port>` (it is persisted and reused after restarts).

The extension attempts a connection after installation, Chrome startup, and an
unexpected disconnect. It keeps an established connection alive with a 20-second
heartbeat. If the MCP process starts later, it retries every minute.
Clicking **Disconnect** intentionally disables automatic reconnection; use
**Connect** once to enable it again.

## Environment variables

| Variable | Default | Description |
| --- | --- | --- |
| `WEBPILOT_PORT` | `8765` | Port used by the MCP Server's built-in WebSocket bridge. |
| `WEBPILOT_HOST` | `127.0.0.1` | Interface the bridge binds to. Keep the default for local-only access; set to `0.0.0.0` (or a specific interface IP) to accept remote extensions, then point the extension at `ws://<server-ip>:8765`. |
| `WEBPILOT_PROXY_PORT` | `WEBPILOT_PORT + 1` (`8766`) | Internal proxy port used by followers to reach the leader. |
| `WEBPILOT_PROXY_HOST` | `127.0.0.1` | Interface the internal proxy binds to; only relax it when sharing one leader across hosts. |
| `WEBPILOT_LEADER_HOST` | `127.0.0.1` | Host a follower dials to reach the leader; set it when the leader runs on another host. |
| `WEBPILOT_GROUP_TTL_MIN` | `30` | Minutes an idle session tab group is kept before it is garbage-collected (leader process). |
| `WEBPILOT_MAX_GROUPS` | `5` | Maximum number of session tab groups (live instances); the oldest idle groups are closed first. |
| `WEBPILOT_SESSION_ID` | unset | Per-session id injected by the host; becomes the ownership key so each conversation reclaims its own group exactly. |
| `WEBPILOT_ALLOW_CROSS_AGENT_RECLAIM` | `0` | Allow adopting an idle group that belongs to another session (also inherits its logged-in pages). |
| `WEBPILOT_ENABLE_ADVANCED_TOOLS` | unset | Only the literal string `1` advertises advanced tools alongside the seven default entrances. Restart/reconnect the MCP client after changing server configuration. |
| `WEBPILOT_AUTH_TOKEN` | unset | Shared secret expected from **non-loopback** extension connections (`ws://<host>:<port>/?token=<token>`). Loopback connections never need it, so local use is unchanged. With `WEBPILOT_HOST=0.0.0.0` and no token, the bridge logs a warning and accepts any remote client. |
| `WEBPILOT_TASK_LOG_DIR` | `.webpilot-task-logs/` | Directory for task evidence JSONL, failure screenshots, and the default base for the other output directories below. |
| `WEBPILOT_SELECTOR_CACHE_DIR` | falls back to the task log directory | Directory holding `selector-cache.json`. |
| `WEBPILOT_ADAPTER_DIR` | unset | Extra adapter-definition directory loaded **in addition to** the built-in `definitions/adapters/`; the same `id` overrides a built-in. |
| `WEBPILOT_WORKFLOW_DEF_DIR` | unset | Extra preset-workflow directory loaded in addition to the built-in `definitions/workflows/`. |
| `WEBPILOT_WORKFLOW_DIR` | falls back to the task log directory | Directory holding saved `workflows.json`. |
| `WEBPILOT_API_COMMAND_DIR` | falls back to `WEBPILOT_TASK_LOG_DIR`, then `.webpilot-task-logs/` | Directory holding the local per-hostname `api-commands.json` cache used by the API command set. |

## Tools

The default `tools/list` advertises exactly seven entrances:

| Tool | Actions / purpose |
| --- | --- |
| `browser_page` | `list_tabs`, `navigate`, `screenshot`, `get_url`, `reload`, `go_back`, `go_forward`, `full_screenshot`, `element_screenshot`, `upload_file`, `download_file`, `save_pdf`, `handle_dialog` |
| `browser_read` | `info`, `inspect`, `text`, `table`, `resources`, `iframe_text`, `iframe_query`, `shadow_query`, `shadow_text`, `form_schema` |
| `browser_act` | `click`, `type`, `hover`, `press_key`, `scroll`, `select_option`, `drag_drop`, `wait`, `wait_dynamic`, `click_at`, `iframe_click`, `shadow_click`, `shadow_type` |
| `browser_debug` | `evaluate`, `network_start`, `network_stop`, `network_resources`, `replay`, `console`, `probe_selector`, `selector_cache`, `action_log` |
| `api_discover` | `start`, `stop_and_analyze`, `analyze_current`, `scan_site` (formerly `analyze_page_apis`) |
| `api_commands` | `domains`, `list`, `get` — local lookup only |
| `api_call` | Independent execution by `commandId` or `name`, with `params`; **no `action` field** |

Action branches are strict: missing required fields and fields belonging to another branch are rejected before execution. Read the selected branch's live schema. Use `browser_read({action:"info"})` → `browser_act({action:"click", selector:"..."})` → wait/re-read and verify for ordinary multi-step work. `browser_read({action:"text"})` also takes `format:"markdown"` to convert the page through turndown (options: `gfm`, `headingStyle`, `bulletListMarker`, `codeBlockStyle`, `emDelimiter`, `strongDelimiter`, `linkStyle`, `baseUrl`, `remove`, `keep`, `returnFormat`), or an inline `html` string to convert **without touching the browser**; `maxChars` defaults to 50000 and caps at 200000. Query `api_commands({action:"domains"})` → `api_commands({action:"list", domain:"example.com"})` → `api_commands({action:"get", domain:"example.com", commandId:"..."})` (or `name`) before calling `api_call`; discover commands only when no usable command exists. `domains` is a purely local summary of domains with cached commands: it accepts no `domain` or `tabId`, needs no browser, and does not establish that endpoints are verified callable. It returns `{domains:[{domain,total}],warnings:[]}`, omitting empty domains and sorting by domain. `total` includes disabled/deprecated cached commands, not a count of currently callable endpoints. `list` may exclude disabled entries by default; use `includeDisabled:true` to inspect them and read any warnings, and it also accepts `keyword` / `risk` filters. Writes without `confirm:true` return a preview and send no request. Confirmation does not bypass the domain allowlist, read-only mode, emergency stop, or target-URL validation.

Set the server environment variable `WEBPILOT_ENABLE_ADVANCED_TOOLS=1` to additionally advertise `cleanup_sessions`, `claim_session`, `browser_status`, `browser_config`, `browser_cookie`, `browser_task`, `task_workflow`, `adapter`, `webmcp`, and `ai_search`. Only the literal string `1` enables them. Task/workflow use additionally requires `enable_task_mode` in the calling environment; it is optional, not a prerequisite for multi-step browsing. Session ownership, login state, and safety boundaries are unchanged.

### Compatibility reference

The detailed legacy-name reference below remains callable for existing integrations but is not the default advertised surface. For new calls, use the seven entrances above: page/read/act/debug actions wrap the corresponding browser operations; API domains/list/get use `api_commands`, discovery uses `api_discover`, and execution uses `api_call`. Package/cache maintenance is documented in the browser Skill: `api_manage` and original maintenance names remain server-side compatibility routes but are not advertised, even with advanced tools enabled. A Skill describes procedures, not an execution engine: unlisted names require a client supporting direct MCP calls and cannot be assumed callable from every host. Advanced sections below apply only when their tools are visible (and task mode is enabled for tasks). The same mapping applies to legacy examples in the detailed sections.


| Tool | Description |
| --- | --- |
| `navigate` | Open a URL in a browser tab. |
| `get_page_info` | Read the page title, URL, and interactive elements. Default flat list; `structure: "tree"` groups elements by semantic containers (main/dialog/list items) for disambiguation. |
| `inspect` | Explore page or focused-editor controls, including unnamed clickable containers; returns reusable `@wpN` references and viewport bounds. |
| `probe_selector` | Test a locator once without the normal visibility wait. |
| `get_page_text` | Read the main page text without arbitrary JavaScript or `eval`. **Penetrates cross-origin iframes automatically** (see below). |
| `click` | Click a CSS selector. |
| `click_at` | Click a visible actionable element at coordinates returned by `inspect` or a fresh screenshot. |
| `type` | Type text into a CSS selector. |
| `screenshot` | Capture the visible browser area. |
| `execute_js` | Compatibility alias for page JavaScript execution; new calls use `browser_debug({action:"evaluate", expression:"..."})`. Execution retains browser safety controls. |
| `list_tabs` | List browser tabs. |
| `wait_for` | Wait until a locator is visible, attached, or hidden. |
| `get_action_log` | Read recent action durations and errors (without entered text or scripts). |
| `cleanup_sessions` | Close WebPilot session tab groups; by default only idle groups (`onlyIdle`), or a specific `sessionId`. |
| `claim_session` | Hand a specific idle tab group to the calling session (`groupId` or `agentKey`) when automatic reclaiming is ambiguous. |
| `browser_status` | Report the bridge role, both session identity keys, the active instances and every session tab group. |
| `list_adapters` / `extract_with_adapter` | Discover and use a specific read-only site adapter. |
| `extract_with_best_adapter` | Select the most specific adapter and fall back to a generic summary with evidence. |
| `get_adapter_health` | Inspect adapter success, latency, and recent DOM-extraction errors. |
| `start_task` | Start a deterministic task session and capture the initial page state. |
| `observe_task` | Refresh the task's page observation and fingerprint. |
| `run_task_step` | Execute one action, then re-observe and run loop detection. |
| `verify_task_step` | Evaluate a deterministic completion assertion. |
| `get_task` / `get_task_log` / `cancel_task` | Inspect evidence or stop a task session. |
| `resume_task` | Resume a paused task after human takeover (e.g., manual login). |
| `create_task_checkpoint` / `restore_task_checkpoint` | Save or restore a soft URL/page-fingerprint checkpoint. |
| `set_task_plan` / `run_planned_step` | Store an Agent plan and execute one verified plan step. |
| `save_task_as_workflow` / `start_workflow` | Turn a completed plan into a parameterized, reusable workflow. |
| `recommend_workflows` | Recommend completed workflows matching the current page's domain; it never executes one. |
| `get_webmcp_health` | Check whether the current page supports WebMCP (`document.modelContext`, falling back to `navigator.modelContext`). Returns `available` and which API variant is in use. |
| `list_webmcp_tools` | List all tools registered by the page via WebMCP. Each tool includes `name`, `description`, `inputSchema`, and `annotations`. |
| `execute_webmcp_tool` | Execute a specific WebMCP-registered tool by name, passing structured input. This is the native channel — faster and more reliable than DOM automation. |
| `probe_page_capabilities` | Multi-dimensional page capability scan: WebMCP tools, declarative forms, JSON-LD actions, DOM semantic patterns, and network API endpoints. Use to decide the best execution strategy. |
| `extract_iframe_text` | Extract the body text of an iframe; same-origin reads the DOM, cross-origin falls back to the network layer (see below). |
| `analyze_page_apis` | Sediment named, reusable API commands. Two discovery paths: live capture (`start` → operate the UI → `stop_and_analyze`; `analyze_current` is a compatibility entry) and **static inference `scan_site`** (reads JS bundles / HAR / Fiddler SAZ archives / OpenAPI / declarative command sets directly — no page, no capture, no login session required). |
| `export_api_commands` | Export a hostname's command set to a reviewable JSON package — the delivery unit for sharing a command set with others. |
| `import_api_commands` | Import a command-set package produced by `export_api_commands`. Every command is rebuilt through the whitelist, the `urlTemplate` host is rewritten to the target domain, and composite commands travel with the package. |
| `list_api_commands` | List the local per-hostname API command set (auto-load entry, pure local cache read, never executes anything). |
| `get_api_command` | Show one command's full definition: `params[]`, `responseFields[]`, `responseSchema`, health, source. |
| `call_api_command` | Execute a persisted command without opening the page or keeping a capture buffer, reusing the browser's current session cookies. Write commands require `confirm: true`. |
| `update_api_command` | Manually rename / edit params / edit response projection / annotate / deprecate a command (`manuallyEdited: true`, preserved by later analyses). |
| `invalidate_api_commands` | Disable, delete, or clear the command cache for one command or a whole hostname. |
| `get_api_command_cache` | Health report: hits / misses / consecutive failures / disabled / average latency, plus skipped-invalid entries. |
| `ai_search` | AI search summary: one call returns the full text of Baidu's "AI answer" block plus its cited sources — no page, no capture. Streams from `chat-ws.baidu.com/baikan/conversation` (no signature or token needed), with the mobile SSR page as fallback. |

## API command set (analyze → sediment → call without opening the page)
The three default API entrances (`api_discover`, `api_commands`, and independent `api_call`) turn one-time network captures into a **per-hostname, local** command set. The legacy names in the detailed examples below follow the compatibility mapping above. Two discovery paths can be combined:
1. **Live capture (accurate params and responses).** `analyze_page_apis({action:"start", captureResponseBody:true})` → operate the page's UI → `analyze_page_apis({action:"stop_and_analyze", mode:"merge"})`. The report contains `commandCount`, `needsReview[]`, `diff`, `preservedManualEdits[]`, and `warnings[]`. `analyze_current` parses an existing `start_network_capture` buffer once, without response sampling; its output is always flagged for manual review.
2. **Static inference (zero UI, whole-site skeleton).** `analyze_page_apis({action:"scan_site", domain:"example.com", sources:[{kind:"js", url:"https://example.com/static/app.js"}, {kind:"openapi", text:"{...}"}]})`. The MCP server reads front-end bundles, specs, and archived traffic **without a browser, debugger, tab, or login session**; merge the skeleton with real captures afterwards. Supported `kind`: `js` / `har` / `fiddler_saz` / `openapi` / `commands`; inline `text` takes precedence over `url`. `fiddler_saz` accepts a Fiddler SAZ session (raw HTTP text, HTTP-XML text, or a base64 `.saz` archive) and counts as real traffic, like `har`. See [SiteScan design](docs/api-command-site-scan-design.md).
2.1 **Login-state bundle collection (when a bundle needs a session).** Add `collectViaExtension:true` and URL sources are fetched from the extension instead: page-context fetch → service-worker fetch → browser cache (CDP `Page.getResourceContent`), a three-layer fallback that borrows the page's own session, so bundles that return 401 to a plain Node read still come through. `discoverBundles:true` also auto-discovers already-loaded scripts on the current tab. The returned text still goes through **the same `scanSources()`** — there is exactly one scanner — and stays memory-only, never written to disk or logs. See [BundleCollect design](docs/api-command-bundle-collect-design.md).
3. **Sediment / discover.** The commands are stored in `api-commands.json` under `WEBPILOT_API_COMMAND_DIR`, keyed by exact hostname. On a later visit, `navigate` and `probe_page_capabilities` append an `apiCommands` summary automatically (recommendations only — **zero network requests, zero execution**). `list_api_commands(domain)` returns the full cards; `get_api_command` returns one full definition; `update_api_command` protects your manual edits with `manuallyEdited: true`.
4. **Call.** `call_api_command({name:"list.courses", params:{...}})` renders the stored template and executes it from the extension service worker with `credentials:'include'` — the browser itself matches cookies, so no page, tab, or capture buffer is needed. Write commands (`risk: "write"`) return `confirmationRequired: true` plus a `preview` that carries only `method` / `urlTemplate` / `paramNames` / `risk` — **never argument values or the rendered body** — and **send no request** unless `confirm: true` is passed. Repeating the call with `confirm: true` is the only way to execute; nothing is cached from the preview.
5. **Hand off / take over.** `export_api_commands({domain, path})` writes a reviewable command-set file; `import_api_commands({domain, path, overwrite})` reads one back. The package format **is** the delivery unit — a command set can be shared, version-controlled, and called without re-analyzing the site. Imported commands go through the same whitelist rebuild, and the `urlTemplate` host is rewritten to the target domain. Composite commands (multi-step, see below) travel inside the package.
**Static inference is open by default, and every relaxation has one switch.** Turning a relaxation back off takes a single argument: private/loopback hosts (`allowPrivateHosts`), cross-hostname script sources (`allowCrossHost` + `extraHosts`), strict path matching (`loosePaths: false`), conservative risk (`trustSpec: false`), strict response redaction (`strictRedaction: true`). What the relaxed defaults mean:
- `risk` follows the **real HTTP method** — GET / HEAD / OPTIONS → `read`, everything else → `write`. A static source carries no response evidence, but a known method is enough to tell a read from a write; the extension re-derives read-only-ness from the method independently.
- `needsReview` carries **one** reason — where the command came from — instead of stacking three.
- Response fields whose names match the sensitive-name list are **returned as-is**; pass `strictRedaction: true` to restore `[REDACTED]`.
- Request headers are **all non-credential headers**. `Cookie` / `Authorization` / `Proxy-Authorization` / `Set-Cookie` are dropped; everything else passes. The old two-header minimum (`accept`, `content-type`) is now a *guarantee*, not a ceiling.
**Host resolution for static inference.** A front-end bundle usually spells endpoints as **bare relative paths** (`/x/kv-frontend/namespace/data`), and the real host lives elsewhere — a protocol-relative URL (`//api.bilibili.com/x/...`) or the HTTP client's `baseURL` (`baseURL: !s && n.baseURL || a`, `a = "//api.bilibili.com"`). A bare path assumed to live on the scanned domain is dead on arrival: measured on `bilibili.com`, `www.bilibili.com/x/web-interface/nav` returns **404** while `api.bilibili.com/x/web-interface/nav` returns **200**. So hosts are resolved inside one scan batch — a path that also appears as a protocol-relative URL inherits that host, and paths with no host evidence inherit the client's `baseURL` when it is unambiguous. **Nothing is guessed when it is ambiguous**: a path with several hosts, or a bundle with several base URLs, keeps the scanned domain.
**`{{param}}` placeholders.** Command templates use double braces for render-time values: `urlTemplate`, `queryTemplate`, and `bodyTemplate` contain `{{name}}` placeholders (e.g. `?keyword={{keyword}}`, `{"page":{{page}}}`). Single braces `{id}` appear only in `pathTemplate` as a structural marker and stable-hash input — they are never substituted at call time. Pass values through `call_api_command.params` keyed by parameter name; query/path values are URL-encoded, body values keep their JSON type (numbers are not stringified), and path values containing `/`, `?`, or `#` are rejected. A constant captured in a request is rewritten into a `{{name}}` placeholder with the captured value kept as `param.defaultValue`, so **the caller's value always wins** and the constant is only a fallback. `responseFields` whitelists which response fields come back.
**Composite commands (multi-step orchestration).** A command may carry `steps`, turning "list → take the id → fetch the detail → submit" into one command instead of a hand-linked Agent chain:
```json
{
  "name": "order.detail",
  "steps": [
    { "name": "list", "commandId": "order.list", "params": { "page": "1" } },
    { "name": "detail", "commandId": "order.get",
      "params": { "orderId": "{{orderId}}" },
      "from": { "orderId": { "from": "$.data.order.id" } } }
  ]
}
```
- **Value path = JSONPath.** `$.data.order.id`. The supported subset is the `$` root, `.name`, `["name"]`, `[n]`, and `[*]`. Filter expressions (`?()`), script expressions (`()`), recursive descent (`..`), and wildcards over property names (`.*`) are rejected on purpose. `[*]` always expands to an array, even when it matches a single element.
- **Dependency = an explicit mapping table.** `from` maps a step parameter to a path in the previous step's response. Precedence is **mapping > caller-supplied value > the step's own fixed value**; when a mapping overrides a caller-supplied value, the override is recorded in the result rather than silently dropped.
- **Pre-flight is free.** A missing sub-command, an unconfirmed write, or an invalid static step parameter fails with **zero requests**. A step whose value path misses fails with **zero requests for that step**, and the steps that already ran are listed in `warnings[]`.
- **Risk only goes up.** A step cannot declare itself `read` to downgrade a write sub-command. Nested composite commands are rejected.
**Request body format (`bodyFormat`).** A request body is not always JSON. Alibaba Cloud console gateways and similar services post `application/x-www-form-urlencoded`, and before this the generated command dropped the entire body — URL correct, body empty, server rejecting it as missing parameters. Every command now records `bodyFormat`, defaulting to `json`, which is byte-identical to the previous behaviour, so existing caches need no migration.
- `json` (default): rendered with `JSON.stringify`; the extension supplies `application/json`.
- `form`: rendered by `encodeFormBody()` — keys and values percent-encoded, spaces as `+` (matching `URLSearchParams`), objects/arrays stored as JSON strings; `application/x-www-form-urlencoded` is supplied only when neither the command nor the caller already sets a content-type, so an explicit value wins.
- A body whose shape the command model cannot represent (plain text, binary, JSON array) is **not silently truncated**: no `bodyTemplate` is generated and the command is listed in `needsReview[]`.
**Evidence tiers and coverage.** Every command carries a tier across three dimensions — `endpoint`, `params`, `response` — and the overall `tier` is the **weakest** of the three, because a command cannot be more trustworthy than its weakest evidence: `observed` (seen in real traffic) > `derived` (derived from a real artifact such as HAR / SAZ or a spec) > `inferred` (inferred from source code) > `unknown`. Source kinds map onto those tiers: `har` and `fiddler_saz` are `observed`, `openapi` and `commands` are `derived`, `js` is `inferred`. When one endpoint appears in several source kinds inside a batch, the **endpoint** dimension takes the **strongest** of them — a weak JS hit cannot contradict an endpoint that archived traffic actually called.
With `provenance: true` (default) the report also carries a `coverage` block: `byTier` (the four tiers sum exactly to `commandCount`), `byDimension` (which dimension the uncertainty sits in), an explicit `denominator`, and `coverageRate` — commands whose endpoint was observed in real traffic over that denominator, so a static-inference site does not read as zero coverage just because no response sample can exist. `dimensionRates` gives each dimension its own share; `batchStats` (present when the batch has its own provenances) shows the same batch's own rate so a batch figure cannot be mistaken for whole-domain coverage, and `byDomain` (present when per-domain provenances are supplied) gives every hostname its own denominator. Ambiguous conclusions are recorded in `ambiguities[]` (`host`, `baseUrl`, `sourceConflict`) instead of being silently dropped. `nextHints[]` is triggered by counts only and never contains sample values, hosts, or paths; anything missing counts as `unknown` rather than being reported as covered. `provenance: false` restores the previous output shape exactly.
**Application context path.** A bundle very often spells an endpoint as `AJS.contextPath() + "/rest/webResources/1.0/resources"` — the path is relative to a **deploy prefix**, not to the host root. Scanning produced bare `/rest/...` while the real address is `/confluence/rest/...`, so the whole address space was wrong and every command 404'd against the Tomcat default page. One scan batch now resolves the prefix and prepends it before merging, under three hard constraints that are safety boundaries rather than feature switches: the page origin must match the scan's allowed domain set exactly (a prefix from a cross-site page is contamination and is not trusted), the prefix must pass normalization (leading `/`, no scheme / query / fragment / `..` / backslash / whitespace / quotes, ≤ 128 chars, root normalized to empty), and the MCP side re-validates whatever the extension returned instead of trusting the reply. Applying a prefix, and being unable to obtain one, both raise an explicit warning — never a silent pass. Paths that are ordinary string constants, comments, or static assets are dropped as noise, with their own warning, rather than being reported as endpoints.
**What is never stored.** Cookie, CSRF tokens, credentials, and anything that looks like a real credential (JWT / Bearer / Basic / `Authorization` / token-like query values) never enter the cache, the reports, or the logs. What *does* land on disk, deliberately: request header **values** (non-credential ones) and business sample values (scalars up to 200 characters) — sedimenting a command set is pointless if it cannot be called later without re-capturing. Response-body sampling is off by default, limited to the first 20 matching XHR/fetch 2xx JSON/text responses (≤64 KB each) during an analysis session, and lives only in memory to derive field names and types. The **raw text** read by `scan_site` (scripts, specs, HAR) is likewise memory-only; its output contains only path structure, HTTP methods, and field names. Static inference uses a separate quota (40 sources / 2 MB each / 16 MB total / 8 s timeout) and does not consume or modify the capture-sampling quota above. Bundle text collected for login-state sources travels only from the extension through the message into orchestrator locals and is dropped right after the reply, with its own quota (10 sources / 2 MB each / 8 MB total / 8 s timeout); the `options` whitelist has no `headers`, `cookies`, `method`, or `body`, and the extension exposes no request-construction entry point at all.

## Full request/response capture and form snapshots

Site probing (a job-board dict, an internal console, a form-heavy back office) needs the exact request and response payloads, not just the endpoint list. The default surface covers it without any capture buffer bookkeeping:

1. `browser_debug({action:"network_start", captureResponseBody:true, maxBodyBytes:2097152})` — response bodies are **off by default**; `captureResponseBody` turns sampling on **for this capture session only**, and `maxBodyBytes` caps one body (64 KB–5 MB, default 2 MB, out-of-range values are clamped). Only **textual** bodies are captured (`text/*`, JSON, XML, JavaScript, `x-www-form-urlencoded`, GraphQL); binary and base64-encoded bodies are skipped, and a body over `maxBodyBytes` is stored truncated with `responseBodyTruncated:true` and the original `responseBodyBytes`. This switch is independent of the identically named `api_discover` parameter: turning one on never turns the other on.
2. Operate the page by hand or through `browser_act` — switch tabs, open dropdowns, submit the form.
3. `browser_read({action:"form_schema"})` — one snapshot of every `input` / `select` / `textarea`, grouped into `sections[]` by container, each control carrying `tag`, `type`, `id`, `name`, `selector`, `label`, `required`, `visible`, `disabled`, `placeholder`, and its **current `value`**; each `<select>` also carries `optionsCount`, `optionsTruncated`, and (with `includeOptions`) the `<option>` list as `{value, text, selected}`. `includeHidden` (default `true`) controls whether collapsed panels are scanned, `rootSelector` scopes the scan, and `maxControls` (default 500) / `maxOptionsPerSelect` (default 300) cap it, with top-level `matchedControls` / `returnedControls` / `truncated` reporting what was cut. Because current values are included, treat the output as page data, not as safe-to-share text.
4. `browser_debug({action:"network_resources", includeBodies:true, domain:"example.com", includeSubdomains:true})` — full request/response bodies as structured JSON. Bodies are only present with `includeBodies:true`; without it `responseBody` / `responseBodyBytes` / `responseBodyTruncated` are removed entirely (the plain-text view still shows `postData`). Narrow with `requestId` for one large entry, `domain` + `includeSubdomains` for multi-subdomain sites (suffix match on `.domain`), or the existing `urlContains` / `mimeType` / `type` / `minStatus`; `limit` defaults to 100 and caps at 500, newest first.
5. `browser_debug({action:"network_stop"})` when done.

Credential headers (`Cookie` / `Set-Cookie` / `Authorization` / `Proxy-Authorization`) are **always** replaced with `[REDACTED]` — there is no switch for them. `redactSecrets` (default `true`) governs **body** redaction only, and only for the body formats the redactor understands: JSON bodies (by content-type, or by a leading `{` / `[` when no content-type is present) and `application/x-www-form-urlencoded` bodies. Inside those, sensitive field names and their values — `password`, `token`, `cookie`, `id_card`, `real_name`, `user_name`, `xingming`, `idcard`, … — become `[REDACTED]` while key names stay readable. Other text bodies (plain text, XML, CSV, …) are returned **verbatim**: the redactor has no field structure to work on, so do not assume they are scrubbed. A generic `name` key is **deliberately not redacted** — dictionary payloads are almost all `{"name":"XX University"}` shaped, and redacting it would destroy exactly the data this probing exists to collect. Pass `redactSecrets:false` only when a JSON or form body must be reproduced field for field; headers stay redacted regardless. `maxBodyChars` (default 50000, range 1000–500000) caps each body, `multipart/form-data` uploads are reported as field names only (`name` / `isFile` / `filename` / `contentType`, never the binary payload), and redaction runs server-side before the payload is returned.

## AI search summary (`ai_search`)

`ai_search({query:"what are the Kubernetes probe types", maxChars:4000, maxCitations:5})` returns `answer` (markdown), `citations[]` (title / url / source site), and `via` (the channel actually used) in one call — **no page opened, no capture, no login session**.

The endpoint is not the search page itself, but the generation stream that drives the AI answer block on top of it:

```
POST https://chat-ws.baidu.com/baikan/conversation?inputMethod=chat_search&llmsearch=1&word={{query}}
→ text/event-stream; body arrives in data.message.content.generator, component="markdown-yiyan", data.value incrementally
```

Measured fact: **none** of `k_signature` / `pmgr_token` / `k_timestamp` / `lid` / `qid` are required (the real page request carries all of them, the server does not validate them). The body only has to include `baikan_is_high_time_demand:"1"` and `categoryIDs:[20]`; without those two you get the skeleton with empty `text`. The `sseEndpoint` in the response is that template, so you can replay it with `curl` yourself.

The fallback is the **SSR `baikan` data block** in the mobile page `m.baidu.com` (`<script type="application/json" data-for="baikan">`; concatenate `content` of every `component="markdown"` block in document order). It needs no token at all, but Baidu's AI coverage on mobile is clearly lower (same query: present on desktop, absent on mobile), so it is fallback only. See [AI Search design](docs/ai-search-design.md).

## WebMCP dual-channel

WebPilot supports the WebMCP standard protocol (`document.modelContext`, with a `navigator.modelContext` fallback for polyfills), enabling a dual-channel architecture:

1. **Native channel (preferred):** When a page registers tools via WebMCP, call them directly through `execute_webmcp_tool`. This invokes the page's own JavaScript — no DOM parsing, no screenshots, no click coordinates.
2. **Browser automation (fallback):** When no WebMCP tools are available, use the traditional `get_page_info` → `click`/`type` workflow.

Use `probe_page_capabilities` on an unknown page to get a structured capability report covering 5 dimensions: WebMCP tools, declarative `<form>` with `toolname` attributes, Schema.org/JSON-LD structured data, DOM semantic patterns (search, auth, tables, filters, dialogs, uploads, editors, maps), and API endpoint sniffing.

The native channel is faster, more accurate, and more stable than pixel-based automation. Tools with `readOnlyHint: true` annotations are safe for read-only exploration; write tools should be confirmed with the user before execution.

## Cross-origin iframe pages

Some sites render their real content in an iframe **on a different origin** than the main page. For example the WorkBuddy docs page (`workbuddy.cn`) embeds its document in an iframe from `workbuddy-space-static.codebuddy.work`. In that situation:

- `get_page_text` on the main page returns only the shell (a few dozen characters), because the body lives in the cross-origin iframe;
- `iframe_action` reports `No same-origin iframe found` — the browser forbids cross-origin DOM access;
- Page-injected eval may be blocked by CSP, but `browser_debug({action:"evaluate", expression:"..."})` can use CDP where injected eval fails. JavaScript can mutate state; never use it to evade authorization or local safety controls.

These are **handled automatically, no manual workaround required**:

- **`get_page_text` penetrates iframes automatically.** When the page contains an `<iframe>` and the main page's text looks empty, it transparently extracts the iframe text and appends it after a `--- iframe 正文 ---` separator. Same-origin iframes are read through the DOM; cross-origin iframes fall back to the network layer below. Pass `iframeUrlContains` (e.g. `workbuddy-space-static`) to narrow the cross-origin match.
- **`extract_iframe_text`** is the explicit tool for taking only the iframe content. It uses the same fallback: same origin → DOM `getText`; cross-origin → `start_network_capture` → `reload` (which triggers the iframe's `Document` request) → `get_network_resources(type:"Document")` → `replay_api_request` (carrying the original session cookie and bypassing CSP) → `htmlToText`.

Why cross-origin goes through the network layer: the iframe document is itself an ordinary HTTP `GET` already authorized by the user's logged-in cookie. Replaying that captured request returns the full HTML without touching the (forbidden) iframe DOM. The capture must start **before** the reload so the `Document` request is recorded, and must stop once the replay is done.

```text
read a cross-origin doc: get_page_text (auto-penetrates) or extract_iframe_text (iframeUrlContains:"workbuddy-space-static")
manual fallback:         start_network_capture -> reload -> get_network_resources(type:"Document") -> replay_api_request -> htmlToText
```

## Reliable interaction

`click` and `type` wait for a visible, stable target before acting (10 seconds by
default). In addition to CSS selectors, the following locator formats are
supported:

- `@e0`: a reference returned by `get_page_info`; use it before the page changes.
- `@wp1`: a stable reference returned by `inspect`; valid until navigation or removal of the target node.
- `text=Continue`: an exact visible interactive-element name.
- `role=button[name="Continue"]`: an accessible role and name.

Use `wait_for` between actions when the next UI state matters. On a timeout, it
returns the latest page metadata and a small interactive-element snapshot to aid
diagnosis. `get_action_log` provides a bounded, redacted operation timeline.

For a control that is not exposed through accessibility metadata, call
`inspect` with `scope: "focused"` or `scope: "composer"` before guessing CSS.
It includes visible unnamed controls that appear actionable because of their
native semantics, pointer cursor, or common test/action attributes. Use
`probe_selector` for an immediate locator check; it never performs the normal
10-second visibility retry. As a last resort, use `click_at` only with bounds
from the latest `inspect` result or screenshot.

## Agent task loop

Default multi-step work uses `browser_read` → `browser_act` → wait/re-read and
verify. Use this optional task loop only when advanced task tools are advertised
and `enable_task_mode` is enabled in the calling environment. A task starts with
`start_task`, then repeats `observe_task` → one
`run_task_step` → `verify_task_step`. The server records URL/DOM fingerprints,
automatically pauses after three identical action/page pairs or five unchanged
steps, and writes redacted JSONL evidence to `.webpilot-task-logs/` (override
with `WEBPILOT_TASK_LOG_DIR`). Task responses return a compact page view
(url/title/fingerprint plus indexed element lines, same format as
`get_page_info`); rich element fields stay server-side for fingerprinting and
selector caching.

When an action lands on a login page (login-style URL or a password field
appears), the task pauses instead of retrying blindly: log in manually in the
browser, then call `resume_task` to continue. Credentials are never stored —
the design relies on the real browser's own sessions plus human takeover.

On an action error or failed deterministic verification, the task runtime saves
a failure screenshot in the same evidence directory when browser capture is
available. Checkpoints are deliberately **soft**: they restore the URL and
compare the page fingerprint, but never claim to restore form input, server
state, or prior side effects.

`verify_task_step` supports `url_includes`, `url_equals`, `title_includes`,
`text_present`, `text_absent`, `locator_visible`, `locator_hidden`, and
`interactive_count_at_least` assertions. Set `completeOnPass: true` only for
the final completion check.

## Reusable plans

An Agent can call `set_task_plan` with steps of the following shape:

```json
{
  "objective": "Search for the requested term",
  "action": { "action": "type", "selector": "role=textbox[name=\"Search\"]", "text": "{{query}}" },
  "verification": { "kind": "locator_visible", "selector": "role=button[name=\"Search\"]" }
}
```

`run_planned_step` performs the action, re-observes, and verifies it; only a
passing verification advances the plan. When every planned step passes, call
`save_task_as_workflow`. Workflow storage rejects literal `type` text: use
`{{parameter}}` placeholders and provide their values through `start_workflow`.
This keeps reusable experience separate from task-specific or sensitive input.
Saved workflows also retain the domains observed during their completed run.
Use `recommend_workflows` on a page to retrieve only matching experience before
choosing whether to instantiate a workflow.

The server also ships **preset workflows** (ids prefixed with `preset-`,
defined as JSON data files in `mcp-server/definitions/workflows/`) for common
operations on frequently used sites: direct search on Baidu, Google, GitHub,
Zhihu, Juejin, Xiaohongshu, and Goofish (`{{query}}`, URL-encoded by the
caller), opening a WeChat article (`{{articleUrl}}`), and asking ChatGLM,
Doubao, or Gemini (`{{prompt}}`). Presets appear in `list_workflows` /
`recommend_workflows` with `preset: true`, are never written to
`workflows.json`, and replay with the same observation and verification
discipline as saved workflows.

Both adapters and preset workflows load at runtime from JSON definition files
(`mcp-server/definitions/adapters/` and `.../workflows/`), so adding, editing,
or sharing a definition never requires code changes or a rebuild — just edit
JSON. Set `WEBPILOT_ADAPTER_DIR` / `WEBPILOT_WORKFLOW_DEF_DIR` to an external
directory to add or override definitions per user/team (same `id` overrides the
built-in). Every definition is re-validated on load against a strict whitelist,
so external JSON can never inject executable JavaScript or literal typed input.

## Selector cache

`click` and `type` accept an optional `intent` — a stable, lowercase operation
label such as `search-input`. On the first successful action the server derives
a durable locator (`#id`, `[data-testid=…]`, `role=…[name="…"]`, `text=…`, or a
unique CSS path) and stores it under `(hostname, intent)`. Subsequent calls with
the same intent on the same site hit the cache and run without re-observing the
page, so repeated operations cost no extra snapshot tokens. When the cached
locator fails, the call falls back to the explicit `selector` (when provided)
and refreshes the cache; four consecutive failures disable the entry until a
successful explicit run revives it. Ephemeral `@eN` / `@wpN` references are
never cached, and typed text never enters the cache — only locators do. Entries
persist in `selector-cache.json` under `WEBPILOT_SELECTOR_CACHE_DIR` (falling
back to the task log directory) and are re-validated against the locator
whitelist on load. Inspect hit rates, failures, and disabled entries with
`get_selector_cache`.

Cache entries are keyed by `(hostname, intent)` only — they are shared across
all pages of a site. Choose intents that are unambiguous site-wide (a global
search box, a persistent nav button); for page-specific controls, encode the
page into the name (e.g. `settings.save-button`, `profile.nickname-input`).
`text=` / `role=` locators refuse to act when they match multiple elements, so
a mismatched page fails safely rather than clicking the wrong target.

## Site adapters

Adapters return compact, structured, read-only data for frequently visited pages;
they do not expose arbitrary JavaScript. Coverage currently includes GitHub,
Baidu and Google search results, Zhihu, Xiaohongshu, Juejin, WeChat articles,
Goofish, and the ChatGLM/Doubao/Gemini conversation views, plus a generic
summary for any HTTPS page. Start with `list_adapters`, or use
`extract_with_best_adapter` to prefer the most specific matching adapter. If a
site-specific extractor breaks after a DOM change, the tool falls back to the
generic summary and returns the failed adapter list. `get_adapter_health` makes
those failures and latency visible so an adapter can be repaired deliberately.
See `docs/adapter-authoring.md` for the restricted declarative adapter contract,
and `docs/task-sedimentation-guide.md` for choosing between adapters, workflows,
and skill guidance when persisting page-specific tasks.

## Security boundary

The extension popup enforces these controls locally, so an MCP client cannot
bypass them:

- **Domain allowlist:** enter one domain per line (or separate by commas). It
  applies to Agent-controlled tabs and blocks cross-domain redirects by taking
  the tab to a blank page. An empty list means unrestricted domains.
- **Read-only mode:** permits observation, screenshots, waits, and navigation;
  blocks clicking and typing, including coordinate clicks.
- **Emergency stop:** disconnects the bridge, disables automatic reconnection,
  and rejects new remote commands. Select **Connect** to resume deliberately.

For `call_api_command` the extension additionally enforces, **independently of the MCP
client** (it never reads `confirm`): the target URL must be http(s), its hostname must
exactly equal the command's owning hostname, and it must pass the domain allowlist;
read-only mode blocks `risk: "write"` commands; redirection is `redirect:'manual'` +
fail-closed (`REDIRECT_BLOCKED`), with no hop-by-hop following. The `confirm` flag is
only a server-side mis-click gate, not a security boundary.

**Known risk (existing behavior, not changed in this release):** the legacy
`replay_api_request` tool still forwards captured sensitive headers such as
`authorization` / `x-csrf-token`, because changing `REPLAY_FORBIDDEN_HEADERS` would
break existing users who rely on that behavior. Hardening it is on the Roadmap. The
`call_api_command` channel accepts headers, but only **non-credential** ones:
`Cookie` / `Authorization` / `Proxy-Authorization` / `Set-Cookie` are dropped by an
allowlist rebuild before the request is made, so it is safe from the source.

## Dual-use disclosure

This package is published under npm's Dual-Use Content Policy and declares
`"contentPolicy": { "class": "dual-use" }` in its `package.json`, with a
`DISCLOSURE` file at the root of the published tarball. Browser automation that
reuses a logged-in browser and evaluates page scripts legitimately resembles
malware to automated scanners, so the disclosure explains what the package does
and how it is meant to be used. See [`DISCLOSURE`](DISCLOSURE) for the full text.

## Session tab groups

Every MCP process derives **two** identity keys, because isolation and restart-reuse
need different properties:

- `agentKey` — ownership: which logical session this is. `WEBPILOT_SESSION_ID` when the
  host injects one, otherwise the MCP client name plus a hash of the working directory.
- `instanceKey` — isolation: which live session instance this is. `agentKey` plus a
  per-process suffix, so concurrent sessions of one host never collide.

The extension gives every instance its own Chrome tab group named
`WebPilot·{agent}-{instance}`:

- A command without an explicit `tabId` operates on the most recently used tab
  inside its own instance group, creating one if the group is empty.
- A command whose `tabId` belongs to another instance's group is rejected — even when
  that instance shares the same `agentKey` — so parallel agents cannot interfere.
- `list_tabs` only returns the caller's own group plus the user's ungrouped tabs.
- When a session's MCP process disconnects, its group is marked `·idle`, turns grey,
  and collapses; a returning session **reclaims** it and lands on the same page.
  Reclaiming is refused when the ownership key is ambiguous, so a session never
  inherits another session's pages or login state — inject `WEBPILOT_SESSION_ID` to
  make ownership exact, or claim explicitly with the `claim_session` tool.
- Idle groups are garbage-collected after `WEBPILOT_GROUP_TTL_MIN` (default 30
  minutes) and the total is capped by `WEBPILOT_MAX_GROUPS` (default 5, oldest
  idle groups closed first).
- Clean up manually with the extension popup's **清理闲置组** button or the
  `cleanup_sessions` tool (`onlyIdle` defaults to `true`; pass a `sessionId` to
  close a specific group).
- `browser_status` reports the role, both identity keys, the scope and every group in
  the browser — the quickest way to see which session owns what.

## Development

- `npm test` (in `mcp-server/`) builds and runs the node:test suite in `test/`
  (480 cases at the time of writing). Tests exercise the compiled `dist/`
  output: selector cache, definition loading, adapter whitelist validation,
  preset workflow safety gates, the public tool surface and its action branches,
  schema compliance, network-capture redaction/truncation and form snapshots,
  and the API-command pipeline (generation, host inference, evidence tiers,
  coverage, composite steps, form bodies, SAZ transport, security).
- `node scripts/verify-tool-docs.mjs` is a read-only documentation parity gate:
  it rebuilds the tool surface from source and asserts that the seven entrance
  rows and every action list in `README.md`, `mcp-server/README.md`, and the
  browser Skill match the code exactly, that the advanced names are documented,
  that no maintenance tool leaked into the entrance table, and that line
  endings are not mixed. Run it after touching tool names, actions, or the
  parameter tables.
- `npm run doctor` checks the installation: Node version, build artifacts,
  definition loading (skipped entries are listed), bridge port status, and
  `WEBPILOT_*` environment variables. It exits non-zero on failures, so it can
  gate CI or install scripts.
- The package is publish-ready (`bin`, `files`, `engines`, `prepublishOnly`);
  `npm pack --dry-run` shows the exact tarball contents. `prepublishOnly` copies
  `INSTALL.md`, `DISCLOSURE`, the browser Skill, and `browser-extension/` in from
  the repository root before building, because `files` cannot reach `../`.
  Actual publishing is a manual decision.
- Contribution paths, safety constraints for definition files, and the commit
  message format are described in [CONTRIBUTING.md](CONTRIBUTING.md).

## Notes

- The extension source changed to include a request ID in every response. If it was already loaded in Chrome, click Reload on its card in `chrome://extensions/` before connecting.
- Reload the extension after updating `page-tools.js`; it supplies the page-side
  locator, wait, and diagnostics helpers.
- `execute_js` is not disabled: it is a compatibility alias that runs page
  JavaScript through the same path as `browser_debug({action:"evaluate"})`. New
  calls should use `evaluate`; both keep the extension's local safety controls
  (domain allowlist, read-only mode, emergency stop).
- The `daemon/` directory is retained only as legacy source and should not be started with this version.
