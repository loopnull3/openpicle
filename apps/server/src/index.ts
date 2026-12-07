import { serve } from "@hono/node-server";
import { agentConfigured } from "./agent.ts";
import { createApp } from "./app.ts";
import { readConfig } from "./config.ts";
import { createStore } from "./db.ts";
import { attachDesktopUpgrade } from "./desktop-proxy.ts";

const config = readConfig();
const db = await createStore({
  dataDir: `${config.dataDir}/postgres`,
  databaseUrl: config.databaseUrl,
});
await db.recoverInterruptedActions();
const { app, agent, computer, origins, mcp } = await createApp(db, config);
if (config.taskWorkerEnabled) agent.start();
const server = serve({ fetch: app.fetch, port: config.port, hostname: config.host }, () => {
  console.log(`오이 ${config.mode} API 준비 완료: ${config.publicUrl}`);
  if (!agentConfigured(config))
    console.warn(
      "[오이] AI 모델이 설정되지 않아 대화를 할 수 없어요. .env에 MODEL과 OPENAI_API_KEY(로컬 모델이면 OPENAI_BASE_URL도)를 넣고 `docker compose --env-file .env -f infra/compose.yaml up -d`로 다시 실행하세요.",
    );
});
attachDesktopUpgrade(server, computer, origins);
const shutdown = () => {
  server.close(() => {
    void agent
      .stop()
      .then(() => mcp.close())
      .then(() => db.close())
      .then(() => process.exit(0));
  });
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
