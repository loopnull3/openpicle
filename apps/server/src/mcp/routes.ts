import { Hono } from "hono";
import { z } from "zod";
import type { McpHub } from "./hub.ts";

/** /api/mcp: MCP 서버 관리와 한국 서비스 키. 모두 로그인한 소유자만 씁니다. */
export function mcpRoutes(hub: McpHub) {
  const app = new Hono<{ Variables: { owner: string } }>();
  app.get("/", async (c) =>
    c.json(await hub.overview(c.get("owner"), { connect: c.req.query("connect") !== "false" })),
  );
  app.post("/", async (c) => {
    const id = await hub.add(c.get("owner"), await c.req.json());
    return c.json({ id, ...(await hub.overview(c.get("owner"))) }, 201);
  });
  app.post("/import", async (c) => {
    const body = z.object({ json: z.string().min(2).max(200_000) }).parse(await c.req.json());
    return c.json(await hub.import(c.get("owner"), body.json));
  });
  app.patch("/:id", async (c) => {
    await hub.update(c.get("owner"), c.req.param("id"), await c.req.json());
    return c.json(await hub.overview(c.get("owner")));
  });
  app.delete("/:id", async (c) => {
    await hub.remove(c.get("owner"), c.req.param("id"));
    return c.json(await hub.overview(c.get("owner"), { connect: false }));
  });
  app.post("/:id/reconnect", async (c) => {
    await hub.reset(c.get("owner"), c.req.param("id"));
    return c.json(await hub.overview(c.get("owner")));
  });
  app.post("/:id/logout", async (c) => {
    await hub.logout(c.get("owner"), c.req.param("id"));
    return c.json(await hub.overview(c.get("owner"), { connect: false }));
  });
  /** Try one tool from the app (e.g. after adding a server). */
  app.post("/:id/tools/:tool", async (c) => {
    const body = z
      .object({ arguments: z.record(z.string(), z.unknown()).default({}) })
      .parse(await c.req.json());
    return c.json(
      await hub.call(c.get("owner"), c.req.param("id"), c.req.param("tool"), body.arguments, {
        signal: c.req.raw.signal,
      }),
    );
  });
  app.get("/korea", async (c) => c.json(await hub.koreaOverview(c.get("owner"))));
  app.put("/korea", async (c) => {
    const body = z
      .object({ keys: z.record(z.string(), z.string().max(500)) })
      .parse(await c.req.json());
    return c.json(await hub.setKoreaKeys(c.get("owner"), body.keys));
  });
  return app;
}
