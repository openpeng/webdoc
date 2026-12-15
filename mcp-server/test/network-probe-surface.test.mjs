// 新增工具面契约回归：form_schema 动作 + 网络抓包新参数的路由与校验。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { createToolSurface } from "../dist/tool-surface.js";

// 从编译产物里取 legacy 目录，不启动 bridge、不碰浏览器。
const source = readFileSync(new URL("../dist/server.js", import.meta.url), "utf8");
const start = source.indexOf("const toolSurface = createToolSurface(");
const end = source.indexOf("server.setRequestHandler(ListToolsRequestSchema", start);
let legacy;
vm.runInNewContext(source.slice(start, end), {
  createToolSurface(tools) { legacy = JSON.parse(JSON.stringify(tools)); },
  dedupeTools(tools) { return tools; },
});
const surface = createToolSurface(legacy);

test("browser_read 新增 form_schema 动作并路由到 get_form_schema", () => {
  assert.deepEqual(
    surface.resolve("browser_read", { action: "form_schema" }),
    { name: "get_form_schema", args: {} },
  );
  assert.deepEqual(
    surface.resolve("browser_read", {
      action: "form_schema",
      rootSelector: "#main",
      includeHidden: false,
      includeOptions: true,
      maxControls: 100,
      maxOptionsPerSelect: 50,
    }),
    {
      name: "get_form_schema",
      args: { rootSelector: "#main", includeHidden: false, includeOptions: true, maxControls: 100, maxOptionsPerSelect: 50 },
    },
  );
});

test("network_start 接受响应体采集参数，且默认调用形态不变", () => {
  assert.deepEqual(
    surface.resolve("browser_debug", { action: "network_start" }),
    { name: "start_network_capture", args: {} },
  );
  assert.deepEqual(
    surface.resolve("browser_debug", { action: "network_start", captureResponseBody: true, maxBodyBytes: 1048576 }),
    { name: "start_network_capture", args: { captureResponseBody: true, maxBodyBytes: 1048576 } },
  );
});

test("network_resources 接受 requestId / 跨子域 / 报文与脱敏参数", () => {
  assert.deepEqual(
    surface.resolve("browser_debug", {
      action: "network_resources",
      requestId: "1000.45",
      domain: "sgcc.com.cn",
      includeSubdomains: true,
      includeBodies: true,
      redactSecrets: false,
      maxBodyChars: 1000,
    }),
    {
      name: "get_network_resources",
      args: {
        requestId: "1000.45",
        domain: "sgcc.com.cn",
        includeSubdomains: true,
        includeBodies: true,
        redactSecrets: false,
        maxBodyChars: 1000,
      },
    },
  );
});

test("新增参数类型非法或未知参数一律拒绝", () => {
  assert.throws(() => surface.resolve("browser_debug", { action: "network_start", captureResponseBody: "yes" }), /INVALID_PARAMS/);
  assert.throws(() => surface.resolve("browser_debug", { action: "network_start", maxBodyBytes: "big" }), /INVALID_PARAMS/);
  assert.throws(() => surface.resolve("browser_debug", { action: "network_resources", unknownFlag: 1 }), /INVALID_PARAMS/);
  assert.throws(() => surface.resolve("browser_read", { action: "form_schema", maxControls: "many" }), /INVALID_PARAMS/);
});

test("工具面 oneOf 收录新增动作", () => {
  const read = surface.list(false).find(tool => tool.name === "browser_read");
  const actions = read.inputSchema.oneOf.map(branch => branch.properties.action.enum[0]);
  assert.ok(actions.includes("form_schema"), "browser_read 必须含 form_schema 动作");
  const debug = surface.list(false).find(tool => tool.name === "browser_debug");
  assert.ok(debug.inputSchema.oneOf.map(branch => branch.properties.action.enum[0]).includes("network_resources"));
});
