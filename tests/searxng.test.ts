import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { createStore } from "../apps/server/src/db.ts";
import { SearchService, searchBackendFromEnv } from "../apps/server/src/search.ts";

test("SEARCH_PROVIDER selects a self-hosted SearXNG backend", () => {
  assert.equal(searchBackendFromEnv({}).provider, "parallel");
  assert.deepEqual(searchBackendFromEnv({ SEARXNG_URL: "http://searxng:8080/" }), {
    provider: "searxng",
    searxngUrl: "http://searxng:8080",
    language: "ko-KR",
  });
  assert.throws(() => searchBackendFromEnv({ SEARCH_PROVIDER: "searxng" }), /SEARXNG_URL/);
  assert.throws(() => searchBackendFromEnv({ SEARCH_PROVIDER: "google" }), /SEARCH_PROVIDER/);
});

test("SearXNG results are merged, de-duplicated and cited", async (t) => {
  const queries: string[] = [];
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    queries.push(
      `${url.searchParams.get("q")}|${url.searchParams.get("format")}|${url.searchParams.get("language")}`,
    );
    response.setHeader("Content-Type", "application/json");
    response.end(
      JSON.stringify({
        results: [
          { url: "https://www.gov.kr/portal/main", title: "정부24", content: "민원 서비스" },
          { url: "https://www.gov.kr/portal/main", title: "중복", content: "중복" },
          { url: "javascript:alert(1)", title: "bad" },
          { url: `https://example.kr/${url.searchParams.get("q")}`, title: null, content: null },
        ],
        unresponsive_engines: url.searchParams.get("q") === "둘" ? [["bing", "timeout"]] : [],
      }),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const db = await createStore();
  t.after(() => db.close());
  const { port } = server.address() as AddressInfo;
  const search = new SearchService(db, {
    provider: "searxng",
    searxngUrl: `http://127.0.0.1:${port}`,
    language: "ko-KR",
  });
  const result = await search.search("owner", "chat:x", {
    objective: "정부24 찾기",
    search_queries: ["하나", "둘"],
  });
  assert.equal(result.provider, "searxng");
  assert.deepEqual(queries.sort(), ["둘|json|ko-KR", "하나|json|ko-KR"]);
  assert.deepEqual(
    result.results.map((r) => r.url),
    ["https://www.gov.kr/portal/main", "https://example.kr/하나", "https://example.kr/둘"],
  );
  assert.deepEqual(result.results[0].excerpts, ["민원 서비스"]);
  assert.equal(result.warnings.length, 1);
});
