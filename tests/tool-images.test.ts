import assert from "node:assert/strict";
import test from "node:test";
import type { ModelMessage } from "@tanstack/ai";
import { openaiChatCompletions } from "@tanstack/ai-openai";
import {
  pruneToolImages,
  toolImageSettings,
  withToolResultImages,
} from "../apps/server/src/engine/tool-images.ts";

const screenshot = (n: number): ModelMessage => ({
  role: "tool",
  toolCallId: `call_${n}`,
  content: [
    { type: "text", content: `{"status":"completed","step":${n}}` },
    { type: "image", source: { type: "data", value: `BASE64_${n}`, mimeType: "image/jpeg" } },
  ],
});
const call = (n: number): ModelMessage => ({
  role: "assistant",
  content: null,
  toolCalls: [
    {
      id: `call_${n}`,
      type: "function",
      function: { name: "use_desktop", arguments: '{"action":"screenshot"}' },
    },
  ],
});
const conversation = (steps: number): ModelMessage[] => [
  { role: "user", content: "정부24 열어줘" },
  ...Array.from({ length: steps }, (_, i) => [call(i + 1), screenshot(i + 1)]).flat(),
];

// The adapter reads the key from the environment; no request is sent in these tests.
process.env.OPENAI_API_KEY ??= "local";

type Request = { messages: { role: string; content: unknown }[] };
function request(messages: ModelMessage[], env: NodeJS.ProcessEnv = {}) {
  const adapter = withToolResultImages(
    openaiChatCompletions("gemma-4" as never, { baseURL: "http://127.0.0.1:9/v1" }),
    toolImageSettings(env),
  );
  return (adapter as unknown as { mapOptionsToRequest(o: object): Request }).mapOptionsToRequest({
    model: "gemma-4",
    messages,
  });
}

test("chat-completions tool screenshots are sent as image parts, not base64 text", () => {
  const body = request(conversation(1));
  const tool = body.messages.find((m) => m.role === "tool");
  assert.deepEqual(tool?.content, [
    { type: "text", text: '{"status":"completed","step":1}' },
    { type: "image_url", image_url: { url: "data:image/jpeg;base64,BASE64_1", detail: "auto" } },
  ]);
  assert.equal(JSON.stringify(body).includes('\\"BASE64_1'), false);
});

test("only the newest screenshots stay as images by default", () => {
  const body = request(conversation(5));
  const images = JSON.stringify(body).match(/BASE64_\d/g);
  assert.deepEqual(images, ["BASE64_3", "BASE64_4", "BASE64_5"]);
  assert.match(JSON.stringify(body), /이전 스크린샷은 컨텍스트를 아끼려고 생략했어요/);
  const all = JSON.stringify(request(conversation(5), { OPENAI_KEEP_IMAGES: "0" }));
  assert.equal(all.match(/BASE64_\d/g)?.length, 5);
});

test("text-only models get the tool text without images", () => {
  const body = request(conversation(2), { OPENAI_TOOL_IMAGES: "none" });
  const tools = body.messages.filter((m) => m.role === "tool");
  assert.equal(tools.length, 2);
  for (const tool of tools) {
    assert.equal(typeof tool.content, "string");
    assert.match(String(tool.content), /^\{"status":"completed","step":\d\}\n\[이미지는/);
  }
  assert.equal(JSON.stringify(body).includes("BASE64"), false);
});

test("tool results without images become plain text and other messages are unchanged", () => {
  const messages: ModelMessage[] = [
    { role: "user", content: "안녕" },
    call(1),
    { role: "tool", toolCallId: "call_1", content: [{ type: "text", content: "결과" }] },
    { role: "tool", toolCallId: "call_2", content: '{"ok":true}' },
  ];
  const body = request(messages);
  assert.deepEqual(
    body.messages.map((m) => m.content),
    ["안녕", null, "결과", '{"ok":true}'],
  );
  assert.deepEqual(pruneToolImages(messages, { mode: "inline", keep: 3 }), messages);
});

test("tool image settings read the environment", () => {
  assert.deepEqual(toolImageSettings({}), { mode: "inline", keep: 3 });
  assert.deepEqual(toolImageSettings({ OPENAI_TOOL_IMAGES: "NONE", OPENAI_KEEP_IMAGES: "0" }), {
    mode: "none",
    keep: 0,
  });
  assert.deepEqual(toolImageSettings({ OPENAI_KEEP_IMAGES: "-2" }), { mode: "inline", keep: 3 });
});
