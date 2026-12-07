/** 한국 공공·기업 API 호출용 공통 도구: 시간 제한, 응답 크기 제한, 한국어 오류 메시지. */
export class KoreaApiError extends Error {
  override name = "KoreaApiError";
}

export interface FetchOptions {
  method?: "GET" | "POST";
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  maxBytes?: number;
  signal?: AbortSignal;
}

export async function fetchBytes(url: string, options: FetchOptions = {}) {
  const timeout = AbortSignal.timeout(options.timeoutMs ?? 20_000);
  let response: Response;
  try {
    response = await fetch(url, {
      method: options.method ?? "GET",
      headers: { "User-Agent": "oi-korea-mcp/0.1", ...options.headers },
      body: options.body,
      redirect: "follow",
      signal: options.signal ? AbortSignal.any([options.signal, timeout]) : timeout,
    });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw new KoreaApiError(
      `${new URL(url).host}에 연결하지 못했습니다 (${error instanceof Error ? error.message : "네트워크 오류"})`,
    );
  }
  const limit = options.maxBytes ?? 4 * 1024 * 1024;
  const reader = response.body?.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (reader)
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) {
        await reader.cancel();
        throw new KoreaApiError("응답이 너무 큽니다. 조회 범위를 줄여 주세요.");
      }
      chunks.push(value);
    }
  return { response, bytes: Buffer.concat(chunks) };
}

export async function fetchText(url: string, options: FetchOptions = {}) {
  const { response, bytes } = await fetchBytes(url, options);
  const text = bytes.toString("utf8");
  if (!response.ok)
    throw new KoreaApiError(
      `${new URL(url).host} 응답 오류 ${response.status}: ${xmlMessage(text) ?? text.slice(0, 300)}`,
    );
  return text;
}

/** Message from a data.go.kr style XML error body, if any. */
export function xmlMessage(text: string) {
  if (!text.trimStart().startsWith("<")) return undefined;
  const pick = (tag: string) => text.match(new RegExp(`<${tag}>([^<]*)</${tag}>`))?.[1]?.trim();
  return pick("returnAuthMsg") ?? pick("resultMsg") ?? pick("errMsg") ?? pick("message");
}

export async function fetchJson<T = unknown>(url: string, options: FetchOptions = {}): Promise<T> {
  const text = await fetchText(url, options);
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new KoreaApiError(
      `JSON이 아닌 응답을 받았습니다: ${xmlMessage(text) ?? text.slice(0, 300)}`,
    );
  }
}

/** data.go.kr keys come as "Encoding" (already %-escaped) or "Decoding"; accept both. */
export function serviceKey(key: string) {
  return key.includes("%") ? decodeURIComponent(key) : key;
}

export function query(params: Record<string, string | number | boolean | undefined>) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params))
    if (value !== undefined && value !== "") search.set(key, String(value));
  return search.toString();
}

/** Items from the common data.go.kr envelope, with its result code checked. */
export function dataGoKrItems(payload: unknown): { items: unknown[]; totalCount?: number } {
  const root =
    (payload as { response?: { header?: unknown; body?: unknown } })?.response ?? payload;
  const header = (root as { header?: { resultCode?: string; resultMsg?: string } }).header;
  if (header?.resultCode && header.resultCode !== "00" && header.resultCode !== "0")
    throw new KoreaApiError(`공공데이터포털 오류 ${header.resultCode}: ${header.resultMsg ?? ""}`);
  const body = (root as { body?: { items?: unknown; totalCount?: number } }).body;
  const items = body?.items as { item?: unknown } | unknown[] | "" | undefined;
  const list = Array.isArray(items)
    ? items
    : items && typeof items === "object" && "item" in items
      ? Array.isArray(items.item)
        ? items.item
        : items.item
          ? [items.item]
          : []
      : [];
  return { items: list, totalCount: body?.totalCount };
}

export const stripTags = (value: unknown) =>
  typeof value === "string"
    ? value
        .replace(/<[^>]+>/g, "")
        .replaceAll("&quot;", '"')
        .replaceAll("&amp;", "&")
        .replaceAll("&lt;", "<")
        .replaceAll("&gt;", ">")
        .replaceAll("&#39;", "'")
    : value;

/** Today in Korea as YYYYMMDD. */
export function kstDate(offsetDays = 0, now = new Date()) {
  const kst = new Date(now.getTime() + 9 * 3600_000 + offsetDays * 86400_000);
  return kst.toISOString().slice(0, 10).replaceAll("-", "");
}
