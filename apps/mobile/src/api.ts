import { Platform } from "react-native";
import { readApiPayload } from "./api-response";
import { normalizeServerUrl } from "./server-url";

/**
 * EXPO_PUBLIC_API_URL=origin (the self-hosted web build) means "the address this page was
 * opened from": the gateway serves the app and /api on one origin, so one build works on
 * any domain or LAN address.
 */
const configuredApiUrl = process.env.EXPO_PUBLIC_API_URL;
export const defaultApiUrl = (
  configuredApiUrl === "origin" && Platform.OS === "web" && typeof window !== "undefined"
    ? window.location.origin
    : configuredApiUrl && configuredApiUrl !== "origin"
      ? configuredApiUrl
      : Platform.OS === "android"
        ? "http://10.0.2.2:8787"
        : "http://localhost:8787"
).replace(/\/$/, "");

let currentApiUrl = defaultApiUrl;
/** The server every request goes to; the phone app may change it before signing in. */
export function apiUrl() {
  return currentApiUrl;
}
export function setApiUrl(url: string) {
  currentApiUrl = normalizeServerUrl(url) || defaultApiUrl;
}

export class FuseApi {
  constructor(readonly token: string) {}
  async request<T>(path: string, body?: unknown, method?: string): Promise<T> {
    const response = await fetch(`${apiUrl()}${path}`, {
      method: method ?? (body === undefined ? "GET" : "POST"),
      headers: {
        Authorization: `Bearer ${this.token}`,
        ...(body === undefined || body instanceof FormData
          ? {}
          : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
    });
    const payload = await readApiPayload<T>(response);
    return payload;
  }
  url(path: string) {
    return path.startsWith("http") ? path : `${apiUrl()}${path}`;
  }
}

export async function createSession(
  accessKey?: string,
): Promise<{ token: string; mode: "sample" | "live" }> {
  const response = await fetch(`${apiUrl()}/api/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ accessKey }),
  });
  const payload = await readApiPayload<{ token: string; mode: "sample" | "live" }>(
    response,
    "Could not open your workspace.",
  );
  return payload;
}
