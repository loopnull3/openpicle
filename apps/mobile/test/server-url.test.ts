import assert from "node:assert/strict";
import test from "node:test";
import { normalizeServerUrl } from "../src/server-url.ts";

test("the server address accepts LAN addresses, domains and full URLs", () => {
  assert.equal(normalizeServerUrl(" 192.168.0.10:8080 "), "http://192.168.0.10:8080");
  assert.equal(normalizeServerUrl("http://192.168.0.10:8080/"), "http://192.168.0.10:8080");
  assert.equal(normalizeServerUrl("https://oi.example.kr"), "https://oi.example.kr");
  assert.equal(normalizeServerUrl("HTTPS://Oi.Example.kr/oi/"), "https://oi.example.kr/oi");
  assert.equal(normalizeServerUrl("oi.example.kr"), "http://oi.example.kr");
});

test("the server address rejects empty and non-web input", () => {
  assert.equal(normalizeServerUrl(""), "");
  assert.equal(normalizeServerUrl("   "), "");
  assert.equal(normalizeServerUrl("ftp://example.com"), "");
  assert.equal(normalizeServerUrl("http://"), "");
});
