import { existsSync } from "node:fs";
import { createWorkerServer } from "./server.ts";

const token = process.env.WORKER_TOKEN ?? "";
// 예전 이름(.openfuse, .openmuse)으로 만든 설치는 그 폴더를 계속 씁니다.
const dataDirs = [".oi", ".openfuse", ".openmuse"].map((dir) => `${dir}/browser-profiles`);
const worker = await createWorkerServer({
  token,
  dataDir: process.env.WORKER_DATA_DIR ?? dataDirs.find((dir) => existsSync(dir)) ?? dataDirs[0],
  maxSessions: 3,
  idleTimeoutMs: 30 * 60_000,
});
worker.server.listen(8790, process.env.WORKER_HOST ?? "127.0.0.1", () => {
  console.log("오이 브라우저 워커가 8790 포트에서 요청을 기다리고 있어요");
});
let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  const deadline = setTimeout(() => process.exit(1), 30_000);
  deadline.unref();
  await worker.close();
  process.exit(0);
}
process.on("SIGTERM", () => {
  void stop();
});
process.on("SIGINT", () => {
  void stop();
});
