import assert from "node:assert/strict";
import { test } from "node:test";
import { friendlyChatError, modelMissingMessage } from "../src/chat-error.ts";

test("a 503 from the chat runtime says the AI model is not set up", () => {
  assert.equal(
    friendlyChatError("Runtime info request failed with status 503", true),
    modelMissingMessage,
  );
  assert.match(modelMissingMessage, /MODEL과 OPENAI_API_KEY/);
});

test("other runtime and network failures read as plain Korean", () => {
  assert.equal(
    friendlyChatError("Runtime info request failed with status 401", true),
    "로그인이 만료됐어요. 다시 로그인해 주세요.",
  );
  assert.match(friendlyChatError("Runtime info request failed with status 502", true), /오류 502/);
  assert.match(friendlyChatError("TypeError: Failed to fetch", true), /서버에 연결할 수 없어요/);
  assert.match(friendlyChatError("Connection error.", true), /llama-server가 실행 중인지/);
  assert.match(friendlyChatError("401 Invalid API Key", true), /--api-key/);
  assert.equal(friendlyChatError("답변을 멈추지 못했어요", true), "답변을 멈추지 못했어요");
  assert.equal(friendlyChatError("", false), "");
});
