// 扩展端网络探测增强的回归：在 vm 沙箱里加载真实 background.js，用假 chrome API 驱动 CDP 事件。
// 覆盖：响应体采集开关与上限、requestId/跨子域过滤、请求头 join、includeBodies 形态、表单快照命令接线。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";

const here = dirname(fileURLToPath(import.meta.url));
const BG_PATH = join(here, "..", "..", "browser-extension", "background.js");

function createChrome(options = {}) {
  const debuggerListeners = [];
  const sent = [];
  const chrome = {
    storage: {
      onChanged: { addListener() {}, removeListener() {} },
      local: {
        async get(keys) {
          if (keys == null) return {};
          const list = Array.isArray(keys) ? keys : [keys];
          const out = {};
          for (const key of list) out[key] = undefined;
          return out;
        },
        async set() {},
        async remove() {},
      },
    },
    tabs: {
      async get(tabId) {
        return { id: tabId, url: "https://zhaopin.sgcc.com.cn/sgcchr/static/resumeWrite.html", title: "简历填写" };
      },
      async query() { return []; },
      async create() { return { id: 999, url: "about:blank" }; },
      async update() {},
      async sendMessage() { return []; },
      onUpdated: { addListener() {} },
      onRemoved: { addListener() {} },
    },
    tabGroups: {
      async get() { return {}; },
      async update() {},
      async query() { return []; },
      onRemoved: { addListener() {} },
    },
    windows: { async update() {} },
    alarms: { async create() {}, async clear() {}, onAlarm: { addListener() {} } },
    runtime: {
      async sendMessage() { return undefined; },
      onMessage: { addListener() {} },
      onInstalled: { addListener() {} },
      onStartup: { addListener() {} },
      getURL: p => `chrome-extension://mock/${p}`,
      id: "mock",
    },
    scripting: {
      async executeScript(details) {
        if (details?.func) return [{ result: options.pageToolResult ?? { url: "https://x/", title: "t", matchedControls: 0, returnedControls: 0, truncated: false, sections: [] } }];
        return [];
      },
    },
    debugger: {
      async attach() {},
      async detach() {},
      async sendCommand(_target, method, params) {
        if (method === "Network.getResponseBody") {
          const body = options.bodies?.[params?.requestId];
          if (body === undefined) throw new Error("No resource with given identifier");
          return { body, base64Encoded: false };
        }
        return {};
      },
      onEvent: {
        addListener(fn) { debuggerListeners.push(fn); },
        removeListener() {},
      },
    },
    action: { setBadgeText() {}, setBadgeBackgroundColor() {} },
  };
  return { chrome, debuggerListeners, sent };
}

async function loadExtension(options = {}) {
  const mock = createChrome(options);
  const source = readFileSync(BG_PATH, "utf8");
  const hook = `
;globalThis.__wp = {
  get networkCaptures(){ return networkCaptures; },
  cmdStartNetworkCapture, cmdGetNetworkResources, cmdGetFormSchema, dispatchCommand
};`;
  const sandbox = {
    console: { log() {}, error() {}, warn() {} },
    setTimeout, clearTimeout, setInterval, clearInterval,
    // vm 上下文不继承 Node 全局，URL / TextEncoder 必须显式注入
    URL, URLSearchParams, TextEncoder, TextDecoder,
    WebSocket: class {},
    ...mock.chrome,
  };
  sandbox.chrome = mock.chrome;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(source + hook, sandbox, { filename: "background.js" });
  sandbox.sendToDaemon = (data) => { mock.sent.push(data); };
  return { sandbox, sent: mock.sent, listeners: mock.debuggerListeners };
}

function fire(listeners, tabId, method, params) {
  for (const listener of listeners) {
    listener({ tabId }, method, params);
  }
}

const tick = () => new Promise(resolve => setTimeout(resolve, 10));

async function startCapture(sandbox, filter = {}) {
  await sandbox.__wp.cmdStartNetworkCapture(filter, 1, 1);
}

test("默认不采集响应体；开启后按上限截断并标记", async () => {
  const { sandbox, listeners } = await loadExtension({ bodies: { r1: "X".repeat(200) } });

  await startCapture(sandbox, { captureResponseBody: true, maxBodyBytes: 10 });
  const capture = sandbox.__wp.networkCaptures.get(1);
  assert.equal(capture.captureResponseBody, true);
  assert.equal(capture.maxBodyBytes, 65536, "越界的上限应收敛到下限");

  fire(listeners, 1, "Network.requestWillBeSent", {
    requestId: "r1",
    request: { url: "https://zhaopin.sgcc.com.cn/a", method: "POST", headers: { "content-type": "application/json" }, postData: "{}" },
    type: "XHR",
    timestamp: 1,
  });
  fire(listeners, 1, "Network.responseReceived", {
    requestId: "r1",
    response: { url: "https://zhaopin.sgcc.com.cn/a", status: 200, mimeType: "application/json", protocol: "h2", remoteIPAddress: "1.2.3.4", headers: { "content-type": "application/json" } },
    type: "XHR",
    timestamp: 2,
  });
  fire(listeners, 1, "Network.loadingFinished", { requestId: "r1" });
  await tick();

  const entry = capture.resources[0];
  assert.equal(entry.responseBody, "X".repeat(200));
  assert.equal(entry.responseBodyBytes, 200);
  assert.equal(entry.responseBodyTruncated, false);
});

test("未开启采集时不请求响应体；二进制 MIME 不采", async () => {
  const { sandbox, listeners } = await loadExtension({ bodies: { r1: "{}" } });
  await startCapture(sandbox, {});
  const capture = sandbox.__wp.networkCaptures.get(1);
  assert.equal(capture.captureResponseBody, false, "默认关闭");

  fire(listeners, 1, "Network.requestWillBeSent", {
    requestId: "r1",
    request: { url: "https://x/a.png", method: "GET", headers: {} },
    type: "Image",
    timestamp: 1,
  });
  fire(listeners, 1, "Network.responseReceived", {
    requestId: "r1",
    response: { url: "https://x/a.png", status: 200, mimeType: "image/png", headers: {} },
    type: "Image",
    timestamp: 2,
  });
  fire(listeners, 1, "Network.loadingFinished", { requestId: "r1" });
  await tick();
  assert.equal(capture.resources[0].responseBody, undefined, "未开启时不得有响应体");
});

test("读取时支持 requestId 精确取样与跨子域过滤，并 join 请求头", async () => {
  const { sandbox, listeners } = await loadExtension({ bodies: { r1: '{"ok":1}', r2: '{"ok":2}' } });
  await startCapture(sandbox, { captureResponseBody: true });

  for (const [requestId, url, mimeType] of [
    ["r1", "https://zhaopin.sgcc.com.cn/sgcchr/resume/base/1", "application/json"],
    ["r2", "https://api.sgcc.com.cn/dict/array/1", "application/json"],
    ["r3", "https://evil-sgcc.com.cn/x", "application/json"],
  ]) {
    fire(listeners, 1, "Network.requestWillBeSent", {
      requestId,
      request: { url, method: "GET", headers: { cookie: "s=1" } },
      type: "XHR",
      timestamp: Number(requestId.slice(1)),
    });
    fire(listeners, 1, "Network.responseReceived", {
      requestId,
      response: { url, status: 200, mimeType, headers: { "content-type": mimeType } },
      type: "XHR",
      timestamp: Number(requestId.slice(1)),
    });
  }
  for (const requestId of ["r1", "r2", "r3"]) {
    fire(listeners, 1, "Network.loadingFinished", { requestId });
  }
  await tick();

  const captured = [];
  sandbox.sendToDaemon = (data) => { captured.push(data); };

  // requestId 精确取样
  await sandbox.__wp.cmdGetNetworkResources({ requestId: "r2" }, 1, 12);
  assert.equal(captured.length, 1);
  assert.equal(captured[0].resources.length, 1, "requestId 必须只返回一条");
  assert.equal(captured[0].resources[0].requestId, "r2");
  assert.equal(captured[0].resources[0].requestHeaders.cookie, "s=1", "必须 join 请求头");

  // 跨子域过滤
  captured.length = 0;
  await sandbox.__wp.cmdGetNetworkResources({ domain: "sgcc.com.cn", includeSubdomains: true }, 1, 13);
  const urls = captured[0].resources.map(resource => resource.url);
  assert.ok(urls.some(url => url.includes("api.sgcc.com.cn")), "同根域子域必须保留");
  assert.ok(!urls.some(url => url.includes("evil-sgcc.com.cn")), "点边界域名不得命中");

  captured.length = 0;
  await sandbox.__wp.cmdGetNetworkResources({ domain: "sgcc.com.cn" }, 1, 14);
  const exactUrls = captured[0].resources.map(resource => resource.url);
  assert.ok(!exactUrls.some(url => url.includes("api.sgcc.com.cn")), "不开子域时不得带出子域");

  // includeBodies 形态
  captured.length = 0;
  await sandbox.__wp.cmdGetNetworkResources({ requestId: "r1" }, 1, 15);
  assert.equal(captured[0].resources[0].responseBody, undefined, "默认不带响应体原文");

  captured.length = 0;
  await sandbox.__wp.cmdGetNetworkResources({ requestId: "r1", includeBodies: true }, 1, 16);
  assert.ok(captured[0].resources[0].responseBody !== undefined, "includeBodies 时必须带响应体原文");
  assert.ok(captured[0].resources[0].responseHeaders, "必须带响应头");
});

test("表单快照命令接线到页面脚本并回传结构化结果", async () => {
  const pageToolResult = {
    url: "https://zhaopin.sgcc.com.cn/sgcchr/static/resumeWrite.html",
    title: "简历填写",
    matchedControls: 105,
    returnedControls: 105,
    truncated: false,
    sections: [{ title: "基本信息", selectorHint: "#baseInfo", controls: [] }],
  };
  const { sandbox, sent } = await loadExtension({ pageToolResult });
  await sandbox.__wp.cmdGetFormSchema({ includeHidden: true }, 1, 21);
  const message = sent.find(item => item.type === "getFormSchemaResult");
  assert.ok(message, "必须回传 getFormSchemaResult");
  assert.equal(message.success, true);
  assert.equal(message.matchedControls, 105);
  assert.equal(message.sections[0].title, "基本信息");
});
