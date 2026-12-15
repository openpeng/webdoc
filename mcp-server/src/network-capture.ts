// network-capture.ts — 招聘站探测增强：报文脱敏 / 截断 / 过滤 / multipart 解析的纯函数。
//
// 分工：扩展侧只负责 CDP 采集与内存缓冲；脱敏与长度截断全部在 MCP 侧完成，
// 保证凭据原文不会出现在任何返回体或日志里（webdoc spec BR-1）。
//
// 敏感键清单复用 api-command-types.ts 的 RESPONSE_SENSITIVE_FIELDS（两端共享值），
// 并追加实名类字段：招聘站登录三要素含姓名 + 身份证号，既有清单只覆盖 password/token 等，
// 只脱敏 password 不足以防 PII 泄露。
import { RESPONSE_SENSITIVE_FIELDS } from "./api-command-types.js";

export const REDACTED = "[REDACTED]";

export const NETWORK_EXTRA_SENSITIVE_FIELDS: readonly string[] = [
  // 人名/姓名的**明确**字段名。
  // ⚠️ 刻意**不含**泛化的 "name"：招聘站的字典项名称几乎都叫 name —— 国网的院校库、
  // 专业库、22+ 套下拉都是这个形态（{"name":"XX大学"}）。脱敏它会让 site_dict_map.dict_name
  // 全变 [REDACTED]，字典直接采不成，探测工具的主要用途就废了。
  // 国网简历页姓名字段的真实接口字段名待阶段 2 实测，确认后再按站点精确追加。
  "real_name", "user_name", "userName", "xingming", "candidate_name",
  "applicant_name", "person_name", "full_name",
  // 证件号（身份证/学号等）：一律脱敏
  "idcard", "id_card_no", "idcardno", "identity_card",
];

export const NETWORK_SENSITIVE_FIELDS: readonly string[] = Array.from(
  new Set([...RESPONSE_SENSITIVE_FIELDS, ...NETWORK_EXTRA_SENSITIVE_FIELDS]),
);

const SENSITIVE_FIELD_SET = new Set(NETWORK_SENSITIVE_FIELDS.map(field => field.toLowerCase()));

const SENSITIVE_HEADER_NAMES = new Set([
  "cookie", "set-cookie", "authorization", "proxy-authorization",
]);

export const MAX_BODY_BYTES = { min: 65536, max: 5242880, default: 2097152 } as const;
export const MAX_BODY_CHARS = { min: 1000, max: 500000, default: 50000 } as const;
export const MAX_CONTROLS = { min: 1, max: 2000, default: 500 } as const;
export const MAX_OPTIONS_PER_SELECT = { min: 1, max: 2000, default: 300 } as const;

/** 数值夹取：非有限数或非数字一律回落默认值，越界收敛到区间内。 */
export function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(value)));
}

export function clampMaxBodyBytes(value: unknown): number {
  return clampNumber(value, MAX_BODY_BYTES.min, MAX_BODY_BYTES.max, MAX_BODY_BYTES.default);
}

export function clampMaxBodyChars(value: unknown): number {
  return clampNumber(value, MAX_BODY_CHARS.min, MAX_BODY_CHARS.max, MAX_BODY_CHARS.default);
}

export function clampMaxControls(value: unknown): number {
  return clampNumber(value, MAX_CONTROLS.min, MAX_CONTROLS.max, MAX_CONTROLS.default);
}

export function clampMaxOptionsPerSelect(value: unknown): number {
  return clampNumber(value, MAX_OPTIONS_PER_SELECT.min, MAX_OPTIONS_PER_SELECT.max, MAX_OPTIONS_PER_SELECT.default);
}

/** 取 URL 主机名（小写）；非法 URL 返回空串。 */
export function hostOf(url: string): string {
  try {
    return new URL(String(url || "")).hostname.toLowerCase();
  } catch {
    return "";
  }
}

/**
 * 主机名过滤（BR-2）：host === domain || host.endsWith("." + domain)。
 * includeSubdomains=false 时只精确匹配；点边界匹配保证 evil-sgcc.com.cn 不匹配 sgcc.com.cn。
 */
export function matchesDomain(url: string, domain: string, includeSubdomains: boolean): boolean {
  const target = String(domain || "").trim().toLowerCase().replace(/^\*\./, "");
  if (!target) return true;
  const host = hostOf(url);
  if (!host) return false;
  if (host === target) return true;
  if (!includeSubdomains) return false;
  return host.endsWith(`.${target}`);
}

/** 敏感请求/响应头脱敏：命中 cookie/set-cookie/authorization/proxy-authorization 即整值替换。 */
export function redactHeaders(headers: unknown): Record<string, unknown> {
  if (!headers || typeof headers !== "object" || Array.isArray(headers)) return {};
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(headers as Record<string, unknown>)) {
    out[key] = SENSITIVE_HEADER_NAMES.has(key.toLowerCase()) ? REDACTED : value;
  }
  return out;
}

export function isSensitiveField(name: unknown): boolean {
  return SENSITIVE_FIELD_SET.has(String(name ?? "").toLowerCase());
}

/** 深度脱敏：命中敏感键名即整值替换，键名完整保留（BR-1）。 */
export function redactJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(entry => redactJsonValue(entry));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      out[key] = isSensitiveField(key) ? REDACTED : redactJsonValue(entry);
    }
    return out;
  }
  return value;
}

/** application/x-www-form-urlencoded 请求体脱敏：按键名替换值，键名保留。 */
export function redactFormBody(body: string): string {
  return body.split("&").map(pair => {
    const index = pair.indexOf("=");
    if (index < 0) return pair;
    let key = pair.slice(0, index);
    try {
      key = decodeURIComponent(key.replace(/\+/g, " "));
    } catch {
      key = pair.slice(0, index);
    }
    if (!isSensitiveField(key)) return pair;
    return `${pair.slice(0, index)}=${REDACTED}`;
  }).join("&");
}

/**
 * 请求体脱敏：JSON 走深度脱敏，表单走键名脱敏，其余原样返回。
 * multipart 不在这里处理——只输出字段名清单，不输出原文。
 */
export function redactBodyText(body: unknown, contentType: unknown): string {
  if (typeof body !== "string" || body === "") return "";
  const type = String(contentType || "").toLowerCase();
  if (type.includes("multipart/form-data")) return body;
  if (type.includes("application/json") || (!type && (body.startsWith("{") || body.startsWith("[")))) {
    try {
      return JSON.stringify(redactJsonValue(JSON.parse(body)));
    } catch {
      return body;
    }
  }
  if (type.includes("application/x-www-form-urlencoded")) return redactFormBody(body);
  return body;
}

export interface MultipartField {
  name: string;
  isFile: boolean;
  filename?: string;
  contentType?: string;
}

/**
 * multipart/form-data 字段名清单：区分文本字段与文件字段，**不输出二进制内容**（AC-5）。
 */
export function parseMultipartFields(body: unknown, contentType: unknown): MultipartField[] | null {
  if (typeof body !== "string" || body === "") return null;
  const type = String(contentType || "");
  if (!type.toLowerCase().includes("multipart/form-data")) return null;
  const boundaryMatch = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(type);
  if (!boundaryMatch) return null;
  const boundary = String(boundaryMatch[1] || boundaryMatch[2] || "").trim();
  if (!boundary) return null;
  const fields: MultipartField[] = [];
  for (const raw of body.split(`--${boundary}`)) {
    const chunk = raw.trim();
    if (!chunk || chunk === "--") continue;
    const headerEnd = chunk.indexOf("\r\n\r\n");
    if (headerEnd < 0) continue;
    const headerText = chunk.slice(0, headerEnd);
    const disposition = /content-disposition:[^\n]*/i.exec(headerText)?.[0] || "";
    const nameMatch = /name="([^"]*)"/i.exec(disposition);
    if (!nameMatch) continue;
    const filenameMatch = /filename="([^"]*)"/i.exec(disposition);
    const partType = /content-type:\s*([^\r\n]+)/i.exec(headerText)?.[1]?.trim();
    fields.push({
      name: nameMatch[1],
      isFile: Boolean(filenameMatch),
      ...(filenameMatch ? { filename: filenameMatch[1] } : {}),
      ...(partType ? { contentType: partType } : {}),
    });
  }
  return fields;
}

/** 文本截断：返回截断后的文本与是否截断标记。 */
export function truncateText(text: string, maxChars: number): { text: string; truncated: boolean; chars: number } {
  const limit = Math.max(1, Math.floor(maxChars));
  if (text.length <= limit) return { text, truncated: false, chars: text.length };
  return { text: text.slice(0, limit), truncated: true, chars: limit };
}

export function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

/** 只采文本类 MIME 的响应体（BR-4）：JSON/XML/JS/表单；二进制资源不采，避免撑爆内存。 */
export function isTextualMime(mimeType: unknown): boolean {
  const type = String(mimeType || "").toLowerCase();
  if (!type) return false;
  if (type.startsWith("text/")) return true;
  return type.includes("json")
    || type.includes("xml")
    || type.includes("javascript")
    || type.includes("x-www-form-urlencoded")
    || type.includes("graphql");
}

/** 从请求头里取 content-type（大小写不敏感）。 */
export function contentTypeOf(headers: unknown): string {
  if (!headers || typeof headers !== "object") return "";
  const record = headers as Record<string, unknown>;
  for (const [key, value] of Object.entries(record)) {
    if (key.toLowerCase() === "content-type" && typeof value === "string") return value;
  }
  return "";
}

export interface PrepareResourceOptions {
  redact: boolean;
  maxBodyChars: number;
}

/**
 * 把扩展侧采到的原始 resource 整形成可返回的结构：头脱敏 + 体脱敏 + 长度截断。
 * 原始 postData / responseBody 只存在于扩展内存与本进程内，不落盘、不进日志。
 */
export function prepareNetworkResource(resource: any, options: PrepareResourceOptions): Record<string, unknown> {
  const source = resource && typeof resource === "object" ? resource : {};
  const requestHeaders = redactHeaders(source.requestHeaders);
  const responseHeaders = redactHeaders(source.responseHeaders);
  const requestContentType = contentTypeOf(source.requestHeaders);
  const responseContentType = contentTypeOf(source.responseHeaders);

  const rawPostData = typeof source.postData === "string" ? source.postData : "";
  const rawResponseBody = typeof source.responseBody === "string" ? source.responseBody : "";

  const multipartFields = requestContentType.includes("multipart/form-data")
    ? parseMultipartFields(rawPostData, requestContentType)
    : null;

  const postData = options.redact
    ? redactBodyText(rawPostData, requestContentType)
    : rawPostData;
  const responseBody = options.redact
    ? redactBodyText(rawResponseBody, responseContentType)
    : rawResponseBody;

  const truncatedPostData = truncateText(postData, options.maxBodyChars);
  const truncatedResponseBody = truncateText(responseBody, options.maxBodyChars);

  const out: Record<string, unknown> = {
    requestId: source.requestId,
    url: source.url,
    method: source.method,
    status: source.status,
    mimeType: source.mimeType,
    type: source.type,
    requestHeaders,
    responseHeaders,
  };
  if (source.postData) out.postData = truncatedPostData.text;
  if (multipartFields) out.multipartFields = multipartFields;
  if (source.responseBody) {
    out.responseBody = truncatedResponseBody.text;
    out.responseBodyBytes = typeof source.responseBodyBytes === "number" ? source.responseBodyBytes : byteLength(rawResponseBody);
    out.responseBodyTruncated = Boolean(source.responseBodyTruncated) || truncatedResponseBody.truncated;
  }
  return out;
}
