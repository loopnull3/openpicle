import assert from "node:assert/strict";
import test from "node:test";
import { computerStatus, hasDesktop } from "../src/computer-status.ts";

test("the computer status says offline before anything else", () => {
  assert.equal(computerStatus(false, 0), "오프라인");
  assert.equal(computerStatus(false, 2), "오프라인");
  assert.equal(computerStatus(true, 0), "준비됨");
  assert.equal(computerStatus(true, 1), "직접 조작 가능");
});

test("the Ubuntu and E2B providers have a desktop; Docker is terminal-only", () => {
  assert.equal(hasDesktop("ubuntu"), true);
  assert.equal(hasDesktop("e2b-desktop"), true);
  assert.equal(hasDesktop("docker"), false);
  assert.equal(hasDesktop(undefined), false);
});
