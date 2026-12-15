// form_schema 的 DOM 行为回归：在 vm 沙箱里加载真实 page-tools.js，用最小 DOM 桩驱动。
// 覆盖：分组优先级（legend > 前置标题 > 容器）、label 取值链、select 全量 option、
// 隐藏控件过滤、控件数与选项数截断、空页面。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";

const here = dirname(fileURLToPath(import.meta.url));
const PAGE_TOOLS_PATH = join(here, "..", "..", "browser-extension", "page-tools.js");

const FOLLOWING = 4;

function makeControl(spec) {
  const element = {
    tagName: (spec.tag || "input").toUpperCase(),
    id: spec.id || "",
    classList: spec.classes || [],
    textContent: spec.text || "",
    innerText: spec.text || "",
    value: spec.value ?? "",
    required: Boolean(spec.required),
    disabled: Boolean(spec.disabled),
    options: (spec.options || []).map(option => ({ ...option, textContent: option.text ?? "" })),
    headings: spec.headings || [],
    legend: spec.legend || null,
    parentElement: spec.parent || null,
    previousElementSibling: spec.previous || null,
    fieldset: spec.fieldset || null,
    getAttribute(name) {
      const table = {
        id: this.id || null,
        name: spec.name ?? null,
        type: spec.type ?? null,
        placeholder: spec.placeholder ?? null,
        "aria-label": spec.ariaLabel ?? null,
        "aria-labelledby": spec.ariaLabelledBy ?? null,
        "aria-required": spec.ariaRequired ?? null,
        "aria-disabled": spec.ariaDisabled ?? null,
      };
      return Object.hasOwn(table, name) ? table[name] : null;
    },
    getBoundingClientRect() {
      return { x: 0, y: 0, width: spec.hidden ? 0 : 12, height: spec.hidden ? 0 : 12 };
    },
    closest(selector) {
      return selector === "fieldset" ? this.fieldset : null;
    },
    compareDocumentPosition() {
      return FOLLOWING;
    },
    querySelectorAll(selector) {
      if (selector === "legend") return this.legend ? [this.legend] : [];
      if (selector.includes("h1")) return this.headings || [];
      return [];
    },
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    },
  };
  return element;
}

function makeDom(elements) {
  const byId = new Map();
  for (const element of elements) {
    if (element.id) byId.set(element.id, element);
  }
  const labels = elements.filter(element => element.tagName === "LABEL");
  const document = {
    title: "简历填写",
    body: makeControl({ tag: "body" }),
    documentElement: makeControl({ tag: "html" }),
    getElementById(id) { return byId.get(id) || null; },
    querySelector(selector) {
      const labelMatch = /^label\[for="(.+)"\]$/.exec(selector);
      if (labelMatch) return labels.find(label => label.getAttribute("for") === labelMatch[1]) || null;
      return null;
    },
    querySelectorAll(selector) {
      if (selector === "input, select, textarea") return elements.filter(element => ["INPUT", "SELECT", "TEXTAREA"].includes(element.tagName));
      if (selector.startsWith("#")) {
        const found = byId.get(selector.slice(1));
        return found ? [found] : [];
      }
      return [];
    },
  };
  return { document, location: { href: "https://zhaopin.sgcc.com.cn/sgcchr/static/resumeWrite.html" } };
}

function loadPageTools(dom) {
  const source = readFileSync(PAGE_TOOLS_PATH, "utf8");
  const sandbox = {
    console: { log() {}, error() {}, warn() {} },
    setTimeout, clearTimeout,
    performance: { now: () => 0 },
    document: dom.document,
    location: dom.location,
    getComputedStyle: () => ({ visibility: "visible", display: "block", opacity: "1" }),
    CSS: { escape: value => String(value).replace(/([^\w-])/g, "\\$1") },
    Node: { DOCUMENT_POSITION_FOLLOWING: FOLLOWING },
    URL, URLSearchParams,
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: "page-tools.js" });
  return sandbox.globalThis.__webpilot;
}

test("fieldset legend 优先作为分组标题，label[for] 作为控件标签", () => {
  const legend = makeControl({ tag: "legend", text: "基本信息" });
  const fieldset = makeControl({ tag: "fieldset", legend });
  const label = makeControl({ tag: "label", text: "最高学历" });
  label.getAttribute = name => (name === "for" ? "edu_education" : null);
  const select = makeControl({
    tag: "select",
    id: "edu_education",
    name: "education",
    fieldset,
    options: [
      { value: "1", text: "博士研究生", selected: true },
      { value: "2", text: "硕士研究生", selected: false },
    ],
  });
  const tools = loadPageTools(makeDom([label, select]));

  const schema = tools.getFormSchema({});
  assert.equal(schema.matchedControls, 1);
  assert.equal(schema.returnedControls, 1);
  assert.equal(schema.truncated, false);
  assert.equal(schema.sections.length, 1);
  assert.equal(schema.sections[0].title, "基本信息");
  const control = schema.sections[0].controls[0];
  assert.equal(control.tag, "select");
  assert.equal(control.type, "select-one");
  assert.equal(control.id, "edu_education");
  assert.equal(control.name, "education");
  assert.equal(control.label, "最高学历");
  assert.equal(control.optionsCount, 2);
  assert.equal(control.optionsTruncated, false);
  assert.deepEqual({ ...control.options[0] }, { value: "1", text: "博士研究生", selected: true });
});

test("无 fieldset 时用最近前置标题分组；label 取值链依次兜底", () => {
  const heading = makeControl({ tag: "h2", text: "教育经历" });
  const container = makeControl({ tag: "div", id: "edu", headings: [heading] });
  const named = makeControl({ tag: "input", id: "school", name: "school", parent: container, ariaLabel: "毕业院校" });
  const placeholderOnly = makeControl({ tag: "input", id: "major", name: "major", parent: container, placeholder: "专业名称" });
  const tools = loadPageTools(makeDom([named, placeholderOnly, container]));

  const schema = tools.getFormSchema({});
  assert.equal(schema.sections.length, 1);
  assert.equal(schema.sections[0].title, "教育经历");
  assert.equal(schema.sections[0].selectorHint, "#edu");
  const [first, second] = schema.sections[0].controls;
  assert.equal(first.label, "毕业院校", "aria-label 兜底");
  assert.equal(second.label, "专业名称", "placeholder 兜底");
});

test("隐藏控件默认收录并标记 visible=false；includeHidden=false 时过滤", () => {
  const hidden = makeControl({ tag: "input", id: "h1", name: "h1", hidden: true, ariaLabel: "隐藏项" });
  const shown = makeControl({ tag: "input", id: "s1", name: "s1", ariaLabel: "可见项" });
  const tools = loadPageTools(makeDom([hidden, shown]));

  const all = tools.getFormSchema({});
  assert.equal(all.matchedControls, 2);
  const flags = all.sections.flatMap(section => section.controls.map(control => control.visible));
  assert.ok(flags.includes(false) && flags.includes(true), "必须逐控件标记可见性");

  const visibleOnly = tools.getFormSchema({ includeHidden: false });
  assert.equal(visibleOnly.matchedControls, 1);
  assert.equal(visibleOnly.sections.flatMap(s => s.controls).length, 1);
});

test("控件数与选项数超限时截断并标记", () => {
  const controls = [];
  for (let index = 0; index < 5; index += 1) {
    controls.push(makeControl({ tag: "input", id: `i${index}`, name: `i${index}`, ariaLabel: `项${index}` }));
  }
  const select = makeControl({
    tag: "select",
    id: "many",
    name: "many",
    options: Array.from({ length: 10 }, (_, index) => ({ value: String(index), text: `选项${index}`, selected: false })),
  });
  const tools = loadPageTools(makeDom([...controls, select]));

  const limited = tools.getFormSchema({ maxControls: 3 });
  assert.equal(limited.matchedControls, 6);
  assert.equal(limited.returnedControls, 3);
  assert.equal(limited.truncated, true);

  const optionLimited = tools.getFormSchema({ maxOptionsPerSelect: 4 });
  const limitedSelect = optionLimited.sections.flatMap(s => s.controls).find(control => control.id === "many");
  assert.equal(limitedSelect.optionsCount, 10);
  assert.equal(limitedSelect.options.length, 4);
  assert.equal(limitedSelect.optionsTruncated, true);
  assert.equal(optionLimited.truncated, true, "选项被截断时整体 truncated 必须为 true");
});

test("空页面返回空分组且不报错；非法 rootSelector 返回结构化错误", () => {
  const tools = loadPageTools(makeDom([]));
  const empty = tools.getFormSchema({});
  assert.equal(empty.sections.length, 0, "空页面不得有分组");
  assert.equal(empty.matchedControls, 0);
  assert.equal(empty.returnedControls, 0);
  assert.equal(empty.truncated, false);

  const invalid = tools.getFormSchema({ rootSelector: "###" });
  assert.match(invalid.error, /^INVALID_SELECTOR/);
  const missing = tools.getFormSchema({ rootSelector: "#nope" });
  assert.match(missing.error, /^INVALID_SELECTOR/);
});

test("必填标记：required 属性、aria-required 与 label 尾星号都算必填", () => {
  const byAttribute = makeControl({ tag: "input", id: "a", name: "a", required: true, ariaLabel: "A" });
  const byAria = makeControl({ tag: "input", id: "b", name: "b", ariaRequired: "true", ariaLabel: "B" });
  const byStar = makeControl({ tag: "input", id: "c", name: "c", ariaLabel: "C *" });
  const plain = makeControl({ tag: "input", id: "d", name: "d", ariaLabel: "D" });
  const tools = loadPageTools(makeDom([byAttribute, byAria, byStar, plain]));

  const controls = tools.getFormSchema({}).sections.flatMap(section => section.controls);
  assert.equal(controls.find(control => control.id === "a").required, true);
  assert.equal(controls.find(control => control.id === "b").required, true);
  assert.equal(controls.find(control => control.id === "c").required, true);
  assert.equal(controls.find(control => control.id === "d").required, false);
});
