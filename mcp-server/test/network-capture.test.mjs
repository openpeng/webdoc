// 招聘站探测增强的纯函数回归：脱敏 / 截断 / 主机名过滤 / multipart 解析。
// 对应 webdoc spec：AC-3（越界 clamp）、AC-6（跨子域）、AC-7（凭据脱敏）、
// AC-8（超大响应体截断）、AC-5（multipart 字段名）、BR-1（脱敏字段清单）、BR-2（域名匹配）。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  REDACTED,
  NETWORK_SENSITIVE_FIELDS,
  clampMaxBodyBytes,
  clampMaxBodyChars,
  clampMaxControls,
  clampMaxOptionsPerSelect,
  matchesDomain,
  redactHeaders,
  redactBodyText,
  parseMultipartFields,
  truncateText,
  isTextualMime,
  contentTypeOf,
  prepareNetworkResource,
} from "../dist/network-capture.js";

test("敏感字段清单复用既有黑名单并追加实名类字段", () => {
  for (const field of ["password", "token", "secret", "authorization", "cookie", "session", "csrf", "xsrf", "phone", "email", "id_card"]) {
    assert.ok(NETWORK_SENSITIVE_FIELDS.includes(field), `既有黑名单字段必须保留: ${field}`);
  }
  for (const field of ["real_name", "user_name", "userName", "xingming", "idcard"]) {
    assert.ok(NETWORK_SENSITIVE_FIELDS.includes(field), `实名类字段必须追加: ${field}`);
  }
});

test("泛化的 name 键不脱敏（字典项名称必须可见），明确人名/证件号仍脱敏", () => {
  // 真机冒烟发现：泛化 name 会把模型名/字典项名整片打成 [REDACTED]，
  // 国网的院校库/专业库大字典将无法采集（site_dict_map.dict_name 拿不到）。
  const body = JSON.stringify([{ app: "minimax", name: "claude-sonnet-4", calls: 12 }]);
  const out = JSON.parse(redactBodyText(body, "application/json"));
  assert.equal(out[0].name, "claude-sonnet-4", "字典项/模型名必须保留");
  assert.equal(out[0].app, "minimax");

  const person = JSON.stringify({ real_name: "张三", id_card: "310101199001011234", user_name: "李四" });
  const masked = JSON.parse(redactBodyText(person, "application/json"));
  assert.equal(masked.real_name, REDACTED);
  assert.equal(masked.id_card, REDACTED);
  assert.equal(masked.user_name, REDACTED);
});

test("数值入参越界自动收敛，非数字回落默认值", () => {
  assert.equal(clampMaxBodyBytes(undefined), 2097152);
  assert.equal(clampMaxBodyBytes("1024"), 2097152);
  assert.equal(clampMaxBodyBytes(10), 65536, "小于下限收敛到下限");
  assert.equal(clampMaxBodyBytes(99999999), 5242880, "大于上限收敛到上限");
  assert.equal(clampMaxBodyBytes(1048576), 1048576, "区间内原样保留");
  assert.equal(clampMaxBodyChars(undefined), 50000);
  assert.equal(clampMaxBodyChars(10), 1000);
  assert.equal(clampMaxBodyChars(9999999), 500000);
  assert.equal(clampMaxControls(undefined), 500);
  assert.equal(clampMaxControls(0), 1);
  assert.equal(clampMaxControls(9999), 2000);
  assert.equal(clampMaxOptionsPerSelect(undefined), 300);
  assert.equal(clampMaxOptionsPerSelect(5000), 2000);
});

test("主机名过滤：精确匹配、子域匹配、点边界不误命中", () => {
  const exact = "https://zhaopin.sgcc.com.cn/sgcchr/resume/base/1";
  const sub = "https://api.sgcc.com.cn/x";
  const evil = "https://evil-sgcc.com.cn/x";
  assert.equal(matchesDomain(exact, "zhaopin.sgcc.com.cn", false), true);
  assert.equal(matchesDomain(sub, "sgcc.com.cn", false), false, "不开子域时只精确匹配");
  assert.equal(matchesDomain(sub, "sgcc.com.cn", true), true, "开子域时命中");
  assert.equal(matchesDomain(evil, "sgcc.com.cn", true), false, "evil-sgcc.com.cn 不得匹配 sgcc.com.cn");
  assert.equal(matchesDomain(exact, "", false), true, "空 domain 放行全部");
  assert.equal(matchesDomain("not a url", "sgcc.com.cn", true), false);
});

test("凭据头脱敏：命中即整值替换，业务头原样保留", () => {
  const headers = {
    "content-type": "application/json",
    Cookie: "session=abc",
    "set-cookie": "a=b",
    Authorization: "Bearer x",
    "proxy-authorization": "Basic y",
    "x-trace-id": "t-1",
  };
  const redacted = redactHeaders(headers);
  assert.equal(redacted["content-type"], "application/json");
  assert.equal(redacted["x-trace-id"], "t-1");
  for (const key of ["Cookie", "set-cookie", "Authorization", "proxy-authorization"]) {
    assert.equal(redacted[key], REDACTED, `${key} 必须脱敏`);
  }
  assert.deepEqual(redactHeaders(undefined), {});
  assert.deepEqual(redactHeaders("nope"), {});
});

test("请求体脱敏：JSON 深度替换、表单按键替换、键名完整保留", () => {
  const json = JSON.stringify({
    user: { real_name: "张三", id_card: "310101199001011234" },
    password: "p@ss",
    nested: { token: "tk", keep: "ok" },
  });
  const out = JSON.parse(redactBodyText(json, "application/json;charset=UTF-8"));
  assert.equal(out.password, REDACTED);
  assert.equal(out.user.real_name, REDACTED);
  assert.equal(out.user.id_card, REDACTED);
  assert.equal(out.nested.token, REDACTED);
  assert.equal(out.nested.keep, "ok", "非敏感字段必须保留原文");
  assert.ok(Object.hasOwn(out, "password"), "键名必须保留");

  const form = redactBodyText("user=abc&password=p%40ss&id_card=310101&keep=1", "application/x-www-form-urlencoded");
  assert.equal(form, `user=abc&password=${REDACTED}&id_card=${REDACTED}&keep=1`);

  assert.equal(redactBodyText("plain text body", "text/plain"), "plain text body");
  assert.equal(redactBodyText("", "application/json"), "");
});

test("multipart 只解析字段名，不输出二进制内容", () => {
  const boundary = "----WebKitFormBoundaryABC";
  const body = [
    `--${boundary}`,
    'Content-Disposition: form-data; name="title"',
    "",
    "研发工程师",
    `--${boundary}`,
    'Content-Disposition: form-data; name="file"; filename="resume.pdf"',
    "Content-Type: application/pdf",
    "",
    "%PDF-1.4 binary",
    `--${boundary}--`,
    "",
  ].join("\r\n");
  const fields = parseMultipartFields(body, `multipart/form-data; boundary=${boundary}`);
  assert.equal(fields.length, 2);
  assert.deepEqual(fields[0], { name: "title", isFile: false });
  assert.equal(fields[1].name, "file");
  assert.equal(fields[1].isFile, true);
  assert.equal(fields[1].filename, "resume.pdf");
  assert.equal(fields[1].contentType, "application/pdf");
  assert.equal(JSON.stringify(fields).includes("binary"), false, "不得输出文件内容");
  assert.equal(parseMultipartFields(body, "application/json"), null);
  assert.equal(parseMultipartFields(body, "multipart/form-data"), null, "缺 boundary 时返回 null");
  assert.equal(parseMultipartFields(undefined, "multipart/form-data; boundary=x"), null);
});

test("文本截断标记与 MIME 判定", () => {
  assert.deepEqual(truncateText("abcdef", 10), { text: "abcdef", truncated: false, chars: 6 });
  const cut = truncateText("abcdef", 3);
  assert.equal(cut.text, "abc");
  assert.equal(cut.truncated, true);
  assert.equal(cut.chars, 3);
  assert.equal(isTextualMime("application/json"), true);
  assert.equal(isTextualMime("text/html"), true);
  assert.equal(isTextualMime("image/png"), false);
  assert.equal(isTextualMime(""), false);
  assert.equal(contentTypeOf({ "Content-Type": "application/json" }), "application/json");
  assert.equal(contentTypeOf({}), "");
});

test("资源整形：头脱敏、体脱敏、multipart 字段名、响应体截断标记", () => {
  const resource = {
    requestId: "1000.45",
    url: "https://zhaopin.sgcc.com.cn/sgcchr/resume/base/1",
    method: "POST",
    status: 200,
    mimeType: "application/json",
    type: "XHR",
    requestHeaders: { "content-type": "application/json", cookie: "s=1" },
    responseHeaders: { "content-type": "application/json" },
    postData: JSON.stringify({ real_name: "张三", id_card: "310101199001011234", field: "x" }),
    responseBody: JSON.stringify({ retcode: "200", data: { token: "tk" } }),
    responseBodyBytes: 42,
    responseBodyTruncated: false,
  };
  const out = prepareNetworkResource(resource, { redact: true, maxBodyChars: 50000 });
  assert.equal(out.requestHeaders.cookie, REDACTED);
  assert.equal(out.requestHeaders["content-type"], "application/json");
  assert.equal(JSON.parse(out.postData).real_name, REDACTED);
  assert.equal(JSON.parse(out.postData).id_card, REDACTED);
  assert.equal(JSON.parse(out.postData).field, "x");
  assert.equal(JSON.parse(out.responseBody).data.token, REDACTED);
  assert.equal(out.responseBodyBytes, 42);
  assert.equal(out.responseBodyTruncated, false);

  const plain = prepareNetworkResource(resource, { redact: false, maxBodyChars: 50000 });
  assert.equal(JSON.parse(plain.postData).real_name, "张三", "显式关闭脱敏时原样返回");

  const short = prepareNetworkResource(resource, { redact: true, maxBodyChars: 10 });
  assert.equal(short.postData.length, 10);
  assert.equal(short.responseBodyTruncated, true, "响应体被截断时必须标记");
});

test("multipart 请求体的资源整形只输出字段名清单", () => {
  const boundary = "X1";
  const body = [
    `--${boundary}`,
    'Content-Disposition: form-data; name="password"',
    "",
    "secret",
    `--${boundary}--`,
    "",
  ].join("\r\n");
  const out = prepareNetworkResource({
    requestId: "r1",
    url: "https://zhaopin.sgcc.com.cn/upload",
    requestHeaders: { "content-type": `multipart/form-data; boundary=${boundary}` },
    postData: body,
  }, { redact: true, maxBodyChars: 50000 });
  assert.equal(out.multipartFields.length, 1);
  assert.equal(out.multipartFields[0].name, "password");
  assert.equal(JSON.stringify(out.multipartFields).includes("secret"), false);
});
