/**
 * The phone app connects to the server the user typed (e.g. http://192.168.0.10:8080 or
 * https://oi.example.kr). Adds http:// when no scheme is given; "" when it is not a URL.
 */
export function normalizeServerUrl(input: string) {
  const text = input.trim();
  if (!text) return "";
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `http://${text}`);
    if (url.protocol !== "http:" && url.protocol !== "https:") return "";
    return `${url.origin}${url.pathname}`.replace(/\/+$/, "");
  } catch {
    return "";
  }
}
