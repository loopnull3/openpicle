import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  accessKeyFromEnv,
  assertApiDeploymentConfig,
  browserWorkerUrl,
  type Config,
  defaultDataDir,
  readConfig,
  shadowedEnvKeys,
} from "../apps/server/src/config.ts";

const sampleConfig: Config = {
  mode: "sample",
  port: 8787,
  host: "127.0.0.1",
  publicUrl: "http://localhost:8787",
  dataDir: ".oi",
  agentBackend: "sample",
  googleRedirectUri: "http://localhost:8787/api/google/callback",
  allowedOrigins: ["http://localhost:8081"],
};

function liveConfig(intelligenceApiKey?: string): Config {
  return {
    ...sampleConfig,
    mode: "live",
    agentBackend: "model",
    intelligenceApiKey,
  };
}

const missingKeyMessage =
  "오이를 실행하려면 CPK_INTELLIGENCE_API_KEY가 필요합니다. " +
  "`npx copilotkit@latest login`과 `npx copilotkit@latest project select`를 실행한 뒤 " +
  "만들어진 서버 전용 키를 설정하세요. " +
  "안내: https://docs.copilotkit.ai/intelligence/connect-your-runtime";

test("every API mode rejects a missing or blank Intelligence key", () => {
  for (const mode of [sampleConfig, liveConfig()]) {
    for (const key of [undefined, "", " \t\n"]) {
      assert.throws(() => assertApiDeploymentConfig({ ...mode, intelligenceApiKey: key }), {
        name: "Error",
        message: missingKeyMessage,
      });
    }
  }
});

test("every API mode accepts a non-empty Intelligence key", () => {
  for (const mode of [sampleConfig, liveConfig()]) {
    assert.doesNotThrow(() =>
      assertApiDeploymentConfig({ ...mode, intelligenceApiKey: "test-project-key-never-sent" }),
    );
  }
});

test("web search is enabled by default with an explicit opt-out", (t) => {
  const previous = { ...process.env };
  t.after(() => {
    process.env = previous;
  });
  process.env.WORKSPACE_MODE = "sample";
  process.env.AGENT_BACKEND = "model";
  process.env.HOST = "127.0.0.1";
  process.env.CPK_INTELLIGENCE_API_KEY = "test-project-key-never-sent";
  delete process.env.WEB_SEARCH_ENABLED;
  assert.equal(readConfig().webSearchEnabled, true);
  for (const value of ["true", "", "1", "TRUE"]) {
    process.env.WEB_SEARCH_ENABLED = value;
    assert.equal(readConfig().webSearchEnabled, true);
  }
  process.env.WEB_SEARCH_ENABLED = "false";
  assert.equal(readConfig().webSearchEnabled, false);
});

test("Jev mode is off by default and validates explicit modes", async () => {
  const { readConfig } = await import("../apps/server/src/config.ts");
  const old = {
    JEV_MODE: process.env.JEV_MODE,
    TYPESAFE_API_KEY: process.env.TYPESAFE_API_KEY,
    CPK_INTELLIGENCE_API_KEY: process.env.CPK_INTELLIGENCE_API_KEY,
  };
  try {
    process.env.CPK_INTELLIGENCE_API_KEY = "test-project-key-never-sent";
    delete process.env.JEV_MODE;
    assert.equal(readConfig().jevMode, "off");
    process.env.JEV_MODE = "sample";
    assert.equal(readConfig().jevMode, "sample");
    process.env.JEV_MODE = "live";
    delete process.env.TYPESAFE_API_KEY;
    assert.throws(() => readConfig(), /TYPESAFE_API_KEY/);
    process.env.TYPESAFE_API_KEY = "fixture-key";
    assert.equal(readConfig().typesafeApiKey, "fixture-key");
    process.env.JEV_MODE = "invalid";
    assert.throws(() => readConfig(), /JEV_MODE/);
  } finally {
    for (const [key, value] of Object.entries(old)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("browser worker URL keeps an existing scheme and adds http to host:port", () => {
  assert.equal(browserWorkerUrl(undefined), undefined);
  assert.equal(browserWorkerUrl("  "), undefined);
  assert.equal(browserWorkerUrl("http://127.0.0.1:8790"), "http://127.0.0.1:8790");
  assert.equal(browserWorkerUrl("https://browser.internal:8790"), "https://browser.internal:8790");
  assert.equal(browserWorkerUrl("openfuse-browser-h4fx:8790"), "http://openfuse-browser-h4fx:8790");
});

test("environment variables that override a different .env value are reported by name", () => {
  const file = { OPENAI_API_KEY: "sk-or-file", MODEL: "openai/gpt-5", PORT: "8787", EMPTY: "" };
  const env = { OPENAI_API_KEY: "sk-proj-system", MODEL: "openai/gpt-5", EMPTY: "set" };
  assert.deepEqual(shadowedEnvKeys(file, env), ["OPENAI_API_KEY", "EMPTY"]);
  assert.deepEqual(shadowedEnvKeys(file, {}), []);
});

test("computer provider defaults to the self-hosted Ubuntu desktop and e2b-desktop requires a server-side key", async () => {
  const { readConfig } = await import("../apps/server/src/config.ts");
  const keys = [
    "COMPUTER_PROVIDER",
    "COMPUTER_ENABLED",
    "E2B_API_KEY",
    "COMPUTER_E2B_TEMPLATE",
    "COMPUTER_DEPLOYMENT_ID",
    "CPK_INTELLIGENCE_API_KEY",
    "COMPUTER_DESKTOP_NETWORK",
    "COMPUTER_DESKTOP_BIND",
    "COMPUTER_DESKTOP_MEMORY",
    "COMPUTER_DESKTOP_CPUS",
  ];
  const old = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  try {
    process.env.CPK_INTELLIGENCE_API_KEY = "test-project-key-never-sent";
    for (const key of keys.filter((key) => key !== "CPK_INTELLIGENCE_API_KEY"))
      delete process.env[key];
    const defaults = readConfig();
    assert.equal(defaults.computerProvider, "ubuntu");
    assert.equal(defaults.computerDesktopBind, "127.0.0.1");
    assert.equal(defaults.computerDesktopMemory, "4g");
    assert.equal(defaults.computerDesktopCpus, "2");
    process.env.COMPUTER_PROVIDER = "docker";
    assert.equal(readConfig().computerProvider, "docker");
    delete process.env.COMPUTER_PROVIDER;
    process.env.COMPUTER_DESKTOP_NETWORK = "bad network";
    assert.throws(() => readConfig(), /COMPUTER_DESKTOP_NETWORK/);
    process.env.COMPUTER_DESKTOP_NETWORK = "oi_default";
    assert.equal(readConfig().computerDesktopNetwork, "oi_default");
    delete process.env.COMPUTER_DESKTOP_NETWORK;
    process.env.COMPUTER_DESKTOP_BIND = "0.0.0.0; rm";
    assert.throws(() => readConfig(), /COMPUTER_DESKTOP_BIND/);
    delete process.env.COMPUTER_DESKTOP_BIND;
    process.env.COMPUTER_DEPLOYMENT_ID = " ";
    assert.equal(readConfig().computerDeploymentId, undefined);
    delete process.env.COMPUTER_DEPLOYMENT_ID;
    process.env.COMPUTER_PROVIDER = "k8s";
    assert.throws(() => readConfig(), /COMPUTER_PROVIDER/);
    process.env.COMPUTER_PROVIDER = "e2b-desktop";
    process.env.COMPUTER_ENABLED = "true";
    process.env.E2B_API_KEY = " ";
    assert.throws(() => readConfig(), /E2B_API_KEY/);
    process.env.E2B_API_KEY = "fixture-key";
    // A team-wide sandbox namespace needs an explicit, unique deployment id.
    assert.throws(() => readConfig(), /COMPUTER_DEPLOYMENT_ID/);
    process.env.COMPUTER_DEPLOYMENT_ID = "fixture-deployment";
    const config = readConfig();
    assert.equal(config.computerProvider, "e2b-desktop");
    assert.equal(config.computerE2bTemplate, "desktop");
    assert.equal(config.e2bApiKey, "fixture-key");
  } finally {
    for (const [key, value] of Object.entries(old)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("installs from before the rename keep their access key and data directory", async (t) => {
  const key = "k".repeat(24);
  assert.equal(accessKeyFromEnv({ OI_ACCESS_KEY: key }), key);
  assert.equal(accessKeyFromEnv({ OI_ACCESS_KEY: key, OPENFUSE_ACCESS_KEY: "old" }), key);
  assert.equal(accessKeyFromEnv({ OPENFUSE_ACCESS_KEY: key }), key);
  assert.equal(accessKeyFromEnv({ OPENFUSE_ACCESS_KEY: key, OPENMUSE_ACCESS_KEY: "old" }), key);
  // Legacy names, kept so existing installs keep working.
  assert.equal(accessKeyFromEnv({ OPENMUSE_ACCESS_KEY: key }), key);
  assert.equal(accessKeyFromEnv({ OPENFUSE_ACCESS_KEY: "", OPENMUSE_ACCESS_KEY: key }), key);
  assert.equal(accessKeyFromEnv({}), undefined);

  const root = await mkdtemp(join(tmpdir(), "oi-data-dir-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  assert.equal(defaultDataDir(root), ".oi");
  await mkdir(join(root, ".openmuse"));
  assert.equal(defaultDataDir(root), ".openmuse");
  await mkdir(join(root, ".openfuse"));
  assert.equal(defaultDataDir(root), ".openfuse");
  await mkdir(join(root, ".oi"));
  assert.equal(defaultDataDir(root), ".oi");
});
