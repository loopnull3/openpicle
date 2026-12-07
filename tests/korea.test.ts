import assert from "node:assert/strict";
import test from "node:test";
import { deflateRawSync } from "node:zlib";
import { dataGoKrItems, serviceKey, xmlMessage } from "../packages/korea/src/http.ts";
import { koreaStatus, koreaTools } from "../packages/korea/src/index.ts";
import { kmaBase, kmaGrid } from "../packages/korea/src/tools/public.ts";
import { unzipFirst } from "../packages/korea/src/tools/services.ts";

test("기상청 격자 변환은 공개 예시 좌표와 맞습니다", () => {
  assert.deepEqual(kmaGrid(37.5665, 126.978), { nx: 60, ny: 127 }); // 서울시청
  assert.deepEqual(kmaGrid(35.1796, 129.0756), { nx: 98, ny: 76 }); // 부산시청
  assert.deepEqual(kmaGrid(33.4996, 126.5312), { nx: 53, ny: 38 }); // 제주시
});

test("기상청 발표 시각은 KST 기준 가장 최근 발표입니다", () => {
  // 2026-12-07 15:21 KST = 06:21 UTC
  const now = new Date("2026-12-07T06:21:00Z");
  assert.deepEqual(kmaBase("now", now), { base_date: "20261207", base_time: "1400" });
  assert.deepEqual(kmaBase("forecast", now), { base_date: "20261207", base_time: "1400" });
  // 01:00 KST: 초단기는 전날 2300(자정 넘어 00:40 전), 단기예보는 전날 2300
  const early = new Date("2026-12-06T16:00:00Z");
  assert.deepEqual(kmaBase("now", early), { base_date: "20261207", base_time: "0000" });
  assert.deepEqual(kmaBase("forecast", early), { base_date: "20261206", base_time: "2300" });
  const midnight = new Date("2026-12-06T15:20:00Z"); // 00:20 KST
  assert.deepEqual(kmaBase("now", midnight), { base_date: "20261206", base_time: "2300" });
});

test("공공데이터포털 응답과 오류를 읽습니다", () => {
  assert.equal(serviceKey("abc%2Bdef%3D%3D"), "abc+def==");
  assert.equal(serviceKey("abc+def=="), "abc+def==");
  assert.deepEqual(
    dataGoKrItems({
      response: {
        header: { resultCode: "00" },
        body: { items: { item: { a: 1 } }, totalCount: 1 },
      },
    }),
    { items: [{ a: 1 }], totalCount: 1 },
  );
  assert.deepEqual(
    dataGoKrItems({ response: { header: { resultCode: "00" }, body: { items: "" } } }).items,
    [],
  );
  assert.throws(
    () =>
      dataGoKrItems({
        response: {
          header: { resultCode: "30", resultMsg: "SERVICE_KEY_IS_NOT_REGISTERED_ERROR" },
        },
      }),
    /SERVICE_KEY_IS_NOT_REGISTERED_ERROR/,
  );
  assert.equal(
    xmlMessage(
      "<OpenAPI_ServiceResponse><cmmMsgHeader><returnAuthMsg>SERVICE_KEY_IS_NOT_REGISTERED_ERROR</returnAuthMsg></cmmMsgHeader></OpenAPI_ServiceResponse>",
    ),
    "SERVICE_KEY_IS_NOT_REGISTERED_ERROR",
  );
});

test("OpenDART corpCode ZIP을 풉니다", () => {
  const xml = Buffer.from(
    "<result><list><corp_code>00126380</corp_code><corp_name>삼성전자</corp_name></list></result>",
  );
  const data = deflateRawSync(xml);
  const name = Buffer.from("CORPCODE.xml");
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(xml.length, 22);
  local.writeUInt16LE(name.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(xml.length, 24);
  central.writeUInt16LE(name.length, 28);
  central.writeUInt32LE(0, 42);
  const centralOffset = local.length + name.length + data.length;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt32LE(centralOffset, 16);
  const zip = Buffer.concat([local, name, data, central, name, end]);
  assert.equal(unzipFirst(zip).toString("utf8"), xml.toString("utf8"));
});

test("모든 한국 도구는 이름이 유일하고, 조회 전용이며, 키 안내가 있습니다", () => {
  const names = koreaTools.map((tool) => tool.name);
  assert.equal(new Set(names).size, names.length);
  for (const tool of koreaTools) {
    assert.match(tool.name, /^[a-z0-9_]{3,40}$/);
    assert.equal(tool.readOnly, true, tool.name);
    assert.ok(tool.description.length > 20, tool.name);
  }
  for (const required of [
    "gov24_search_services",
    "nts_business_status",
    "naver_search",
    "kakao_local_search",
    "dart_disclosures",
    "law_search",
  ])
    assert.ok(names.includes(required), required);
  const status = koreaStatus({ NAVER_CLIENT_ID: "x" });
  const naver = status.서비스.find((s) => s.키 === "NAVER_CLIENT_ID");
  assert.equal(naver?.연결됨, true);
  const dart = status.서비스.find((s) => s.키 === "OPENDART_API_KEY");
  assert.match(String(dart?.발급방법), /opendart\.fss\.or\.kr/);
});

test("키 없는 도구는 키 없이 실패 메시지를 한국어로 냅니다", async () => {
  const gov = koreaTools.find((tool) => tool.name === "gov24_search_services");
  await assert.rejects(
    gov?.run({ page: 1, perPage: 10 }, { keys: {} }) ?? Promise.resolve(),
    /DATA_GO_KR_API_KEY가 설정되지 않았습니다/,
  );
  const data = koreaTools.find((tool) => tool.name === "data_go_kr_call");
  await assert.rejects(
    data?.run(
      { url: "https://evil.example/x", params: {} },
      { keys: { DATA_GO_KR_API_KEY: "k" } },
    ) ?? Promise.resolve(),
    /apis\.data\.go\.kr/,
  );
});
