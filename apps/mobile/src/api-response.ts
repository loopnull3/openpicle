/**
 * Read an API response without assuming every route answers with JSON.
 * Plain-text 404s, proxy HTML pages and empty bodies must not surface as
 * "Unexpected token" parse errors in the UI.
 */
export async function readApiPayload<T>(response: Response, fallback?: string): Promise<T> {
  const text = await response.text();
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    payload = undefined;
  }
  if (!response.ok) {
    const error =
      payload && typeof payload === "object" ? (payload as { error?: unknown }).error : undefined;
    throw new Error(
      typeof error === "string"
        ? error
        : (fallback ?? `요청을 처리하지 못했어요 (${response.status})`),
    );
  }
  if (payload === undefined) throw new Error(`서버 응답을 읽을 수 없어요 (${response.status}).`);
  return payload as T;
}
