import type { IncomingMessage } from "node:http";
import { connect, type Socket } from "node:net";
import type { Duplex } from "node:stream";
import type { Hono } from "hono";

/**
 * 우분투 데스크톱 화면(noVNC)을 API와 같은 출처로 내보내는 프록시.
 *
 * `/desktop/<token>/...`의 HTTP 요청은 컨테이너의 websockify 웹 서버(noVNC 정적 파일)로,
 * `/desktop/<token>/websockify` 업그레이드는 VNC 웹소켓으로 그대로 이어 줍니다. 토큰은
 * ComputerService가 스트림을 시작할 때 발급하는 추측 불가능한 값이며, 모르면 404입니다.
 * 화면 자체는 x11vnc 비밀번호로 한 번 더 보호됩니다.
 */
export interface DesktopViewResolver {
  desktopView(token: string): { host: string; port: number } | undefined;
}

const tokenPattern = /^[A-Za-z0-9_-]{16,128}$/;
const hopByHop = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "content-length",
  "content-encoding",
]);

export function desktopRoutes(
  app: Hono<{ Variables: { owner: string } }>,
  views: DesktopViewResolver,
) {
  app.get("/desktop/:token/*", async (c) => {
    const token = c.req.param("token");
    const target = tokenPattern.test(token) ? views.desktopView(token) : undefined;
    if (!target) return c.text("데스크톱 화면 링크가 만료되었습니다. 앱에서 다시 여세요.", 404);
    const url = new URL(c.req.url);
    const prefix = `/desktop/${token}/`;
    const rest = url.pathname.slice(url.pathname.indexOf(prefix) + prefix.length);
    if (rest.split("/").includes("..")) return c.text("Not found", 404);
    let upstream: Response;
    try {
      upstream = await fetch(`http://${target.host}:${target.port}/${rest}${url.search}`, {
        redirect: "manual",
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      return c.text("데스크톱 화면에 연결하지 못했습니다. 컴퓨터가 켜져 있는지 확인하세요.", 502);
    }
    const headers = new Headers();
    upstream.headers.forEach((value, key) => {
      if (!hopByHop.has(key.toLowerCase())) headers.set(key, value);
    });
    headers.set("Cache-Control", "no-store");
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("Referrer-Policy", "no-referrer");
    return new Response(upstream.body, { status: upstream.status, headers });
  });
}

/** Attach to the Node HTTP server: pipes `/desktop/<token>/websockify` to the desktop. */
export function attachDesktopUpgrade(
  server: {
    on(
      event: "upgrade",
      listener: (req: IncomingMessage, socket: Duplex, head: Buffer) => void,
    ): unknown;
  },
  views: DesktopViewResolver,
  allowedOrigins: Set<string>,
) {
  server.on("upgrade", (req, socket, head) => {
    const match = (req.url ?? "").match(/\/desktop\/([^/?]+)\/websockify(?:\?.*)?$/);
    const token = match?.[1];
    const target = token && tokenPattern.test(token) ? views.desktopView(token) : undefined;
    const origin = req.headers.origin;
    if (!target || (origin && !allowedOrigins.has(origin))) {
      socket.end("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
      return;
    }
    const upstream: Socket = connect(target.port, target.host, () => {
      const lines = [`GET /websockify HTTP/1.1`];
      for (let i = 0; i < req.rawHeaders.length; i += 2) {
        const key = req.rawHeaders[i];
        if (key.toLowerCase() === "host") lines.push(`Host: ${target.host}:${target.port}`);
        else if (key.toLowerCase() !== "cookie" && key.toLowerCase() !== "authorization")
          lines.push(`${key}: ${req.rawHeaders[i + 1]}`);
      }
      upstream.write(`${lines.join("\r\n")}\r\n\r\n`);
      if (head.length) upstream.write(head);
      socket.pipe(upstream).pipe(socket);
    });
    const close = () => {
      upstream.destroy();
      socket.destroy();
    };
    upstream.on("error", close);
    socket.on("error", close);
    upstream.setTimeout(0);
  });
}
