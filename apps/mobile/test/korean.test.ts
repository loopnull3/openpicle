import assert from "node:assert/strict";
import { test } from "node:test";
import { greeting, iyeyo } from "../src/korean.ts";

test("picks 예요 or 이에요 by the last syllable", () => {
  assert.equal(iyeyo("하루"), "하루예요");
  assert.equal(iyeyo("오이"), "오이예요");
  assert.equal(iyeyo("봄"), "봄이에요");
  assert.equal(iyeyo(" 민준 "), "민준이에요");
  assert.equal(iyeyo("Oi"), "Oi예요");
});

test("greets by the time of day, with the user's name when known", () => {
  assert.deepEqual(greeting("지우", 8), [
    "지우님, 좋은 아침이에요.",
    "필요한 거 있으면 말씀하세요.",
  ]);
  assert.equal(greeting("지우", 14)[0], "지우님, 안녕하세요.");
  assert.equal(greeting("", 20)[0], "좋은 저녁이에요.");
  assert.equal(greeting("", 2)[0], "늦게까지 계시네요.");
});
