import { z } from "zod";
import {
  dataGoKrItems,
  fetchJson,
  fetchText,
  KoreaApiError,
  kstDate,
  query,
  serviceKey,
  xmlMessage,
} from "../http.ts";
import { defineKoreaTool, requireKey } from "./types.ts";

/** 공공데이터포털(data.go.kr)·정부24·국세청·기상청·에어코리아 등 공공 API 도구. */

const odcloud = "https://api.odcloud.kr/api";
const gov24 = `${odcloud}/gov24/v3`;
const page = {
  page: z.number().int().min(1).max(1000).default(1).describe("페이지 번호"),
  perPage: z.number().int().min(1).max(50).default(10).describe("페이지당 결과 수"),
};

async function odcloudGet(path: string, key: string, params: Record<string, string | number>) {
  const payload = await fetchJson<{
    data?: Record<string, unknown>[];
    totalCount?: number;
    matchCount?: number;
    currentCount?: number;
    code?: number;
    msg?: string;
  }>(`${path}?${query({ ...params, serviceKey: serviceKey(key) })}`);
  if (payload.code !== undefined && payload.code < 0)
    throw new KoreaApiError(`공공데이터포털 오류 ${payload.code}: ${payload.msg ?? ""}`);
  return payload;
}

/** 위경도 → 기상청 동네예보 격자(nx, ny). 기상청 공개 LCC 변환식. */
export function kmaGrid(lat: number, lon: number) {
  const RE = 6371.00877,
    GRID = 5.0,
    SLAT1 = 30.0,
    SLAT2 = 60.0,
    OLON = 126.0,
    OLAT = 38.0,
    XO = 43,
    YO = 136;
  const rad = Math.PI / 180;
  const re = RE / GRID,
    slat1 = SLAT1 * rad,
    slat2 = SLAT2 * rad,
    olon = OLON * rad,
    olat = OLAT * rad;
  let sn = Math.tan(Math.PI * 0.25 + slat2 * 0.5) / Math.tan(Math.PI * 0.25 + slat1 * 0.5);
  sn = Math.log(Math.cos(slat1) / Math.cos(slat2)) / Math.log(sn);
  let sf = Math.tan(Math.PI * 0.25 + slat1 * 0.5);
  sf = (sf ** sn * Math.cos(slat1)) / sn;
  let ro = Math.tan(Math.PI * 0.25 + olat * 0.5);
  ro = (re * sf) / ro ** sn;
  let ra = Math.tan(Math.PI * 0.25 + lat * rad * 0.5);
  ra = (re * sf) / ra ** sn;
  let theta = lon * rad - olon;
  if (theta > Math.PI) theta -= 2 * Math.PI;
  if (theta < -Math.PI) theta += 2 * Math.PI;
  theta *= sn;
  return {
    nx: Math.floor(ra * Math.sin(theta) + XO + 0.5),
    ny: Math.floor(ro - ra * Math.cos(theta) + YO + 0.5),
  };
}

/** 키 없이 쓸 수 있는 주요 지역 좌표(시청·군청 부근). */
export const koreaPlaces: Record<string, [number, number]> = {
  서울: [37.5665, 126.978],
  부산: [35.1796, 129.0756],
  대구: [35.8714, 128.6014],
  인천: [37.4563, 126.7052],
  광주: [35.1595, 126.8526],
  대전: [36.3504, 127.3845],
  울산: [35.5384, 129.3114],
  세종: [36.48, 127.289],
  수원: [37.2636, 127.0286],
  성남: [37.42, 127.1265],
  고양: [37.6584, 126.832],
  용인: [37.2411, 127.1776],
  창원: [35.2281, 128.6811],
  김해: [35.2285, 128.8894],
  양산: [35.335, 129.0373],
  포항: [36.019, 129.3435],
  전주: [35.8242, 127.148],
  청주: [36.6424, 127.489],
  천안: [36.8151, 127.1139],
  춘천: [37.8813, 127.7298],
  강릉: [37.7519, 128.8761],
  원주: [37.3422, 127.9202],
  제주: [33.4996, 126.5312],
  서귀포: [33.2541, 126.56],
  여수: [34.7604, 127.6622],
  목포: [34.8118, 126.3922],
  안동: [36.5684, 128.7294],
  경주: [35.8562, 129.2247],
};

const location = {
  place: z
    .string()
    .max(40)
    .optional()
    .describe(`지역명(예: ${Object.keys(koreaPlaces).slice(0, 8).join(", ")} 등 주요 시)`),
  lat: z.number().min(32).max(39.5).optional().describe("위도"),
  lon: z.number().min(124).max(132).optional().describe("경도"),
};
function gridOf(args: { place?: string; lat?: number; lon?: number }) {
  if (args.lat !== undefined && args.lon !== undefined) return kmaGrid(args.lat, args.lon);
  const name = args.place
    ?.trim()
    .replace(/(특별시|광역시|특별자치시|특별자치도|시|군)$/, "")
    .trim();
  const found = name ? koreaPlaces[name] : undefined;
  if (!found)
    throw new KoreaApiError(
      `"${args.place ?? ""}"의 좌표를 모릅니다. 위도(lat)·경도(lon)를 주거나 kakao_address_search로 좌표를 먼저 찾으세요.`,
    );
  return kmaGrid(found[0], found[1]);
}

const kmaCodes: Record<string, string> = {
  T1H: "기온(℃)",
  TMP: "기온(℃)",
  TMN: "최저기온(℃)",
  TMX: "최고기온(℃)",
  RN1: "1시간 강수량(mm)",
  PCP: "1시간 강수량",
  SNO: "1시간 신적설",
  REH: "습도(%)",
  POP: "강수확률(%)",
  PTY: "강수형태",
  SKY: "하늘상태",
  WSD: "풍속(m/s)",
  VEC: "풍향(deg)",
  UUU: "동서바람성분(m/s)",
  VVV: "남북바람성분(m/s)",
  WAV: "파고(M)",
  LGT: "낙뢰(kA)",
};
const pty: Record<string, string> = {
  "0": "없음",
  "1": "비",
  "2": "비/눈",
  "3": "눈",
  "4": "소나기",
  "5": "빗방울",
  "6": "빗방울눈날림",
  "7": "눈날림",
};
const sky: Record<string, string> = { "1": "맑음", "3": "구름많음", "4": "흐림" };
const readable = (category: string, value: string) =>
  category === "PTY" ? (pty[value] ?? value) : category === "SKY" ? (sky[value] ?? value) : value;

/** 현재 시각 기준 가장 최근에 발표된 기상청 base_date/base_time. */
export function kmaBase(kind: "now" | "forecast", now = new Date()) {
  const kst = new Date(now.getTime() + 9 * 3600_000);
  const minutes = kst.getUTCHours() * 60 + kst.getUTCMinutes();
  if (kind === "now") {
    // 매시 정시 자료가 40분쯤 올라옵니다.
    const at = minutes - 40;
    const hour = at < 0 ? 23 : Math.floor(at / 60);
    return {
      base_date: kstDate(at < 0 ? -1 : 0, now),
      base_time: `${String(hour).padStart(2, "0")}00`,
    };
  }
  const slots = [2, 5, 8, 11, 14, 17, 20, 23];
  const ready = slots.filter((h) => minutes >= h * 60 + 10);
  if (!ready.length) return { base_date: kstDate(-1, now), base_time: "2300" };
  return { base_date: kstDate(0, now), base_time: `${String(ready.at(-1)).padStart(2, "0")}00` };
}

export const publicTools = [
  defineKoreaTool({
    name: "gov24_search_services",
    title: "정부24 공공서비스(혜택) 검색",
    description:
      "정부24에 등록된 중앙부처·지자체·공공기관의 공공서비스(지원금, 수당, 바우처, 감면 등)를 서비스명이나 기관명으로 검색합니다. 서비스ID, 지원대상, 지원내용, 신청방법, 상세조회URL을 돌려줍니다. 실제 신청은 사용자가 정부24에서 본인인증 후 직접 해야 합니다.",
    input: z.object({
      keyword: z
        .string()
        .trim()
        .max(100)
        .optional()
        .describe("서비스명에 포함된 단어 (예: 청년, 출산, 월세)"),
      agency: z
        .string()
        .trim()
        .max(60)
        .optional()
        .describe("소관기관명 일부 (예: 고용노동부, 부산광역시)"),
      field: z
        .string()
        .trim()
        .max(40)
        .optional()
        .describe("서비스분야 일부 (예: 주거·자립, 고용·창업, 보육·교육)"),
      ...page,
    }),
    requires: ["DATA_GO_KR_API_KEY"],
    readOnly: true,
    async run(args, context) {
      const key = requireKey(context, "DATA_GO_KR_API_KEY");
      const payload = await odcloudGet(`${gov24}/serviceList`, key, {
        page: args.page,
        perPage: args.perPage,
        ...(args.keyword ? { "cond[서비스명::LIKE]": args.keyword } : {}),
        ...(args.agency ? { "cond[소관기관명::LIKE]": args.agency } : {}),
        ...(args.field ? { "cond[서비스분야::LIKE]": args.field } : {}),
      });
      return {
        totalCount: payload.matchCount ?? payload.totalCount,
        page: args.page,
        services: (payload.data ?? []).map((item) => ({
          서비스ID: item.서비스ID,
          서비스명: item.서비스명,
          서비스목적요약: item.서비스목적요약,
          지원대상: item.지원대상,
          지원내용: item.지원내용,
          신청방법: item.신청방법,
          신청기한: item.신청기한,
          소관기관명: item.소관기관명,
          접수기관: item.접수기관,
          전화문의: item.전화문의,
          상세조회URL: item.상세조회URL,
        })),
      };
    },
  }),
  defineKoreaTool({
    name: "gov24_service_detail",
    title: "정부24 공공서비스 상세",
    description:
      "서비스ID로 정부24 공공서비스의 상세 내용(구비서류, 선정기준, 신청방법, 온라인신청 URL, 법령 근거 등)을 조회합니다.",
    input: z.object({
      serviceId: z.string().trim().min(1).max(40).describe("gov24_search_services의 서비스ID"),
    }),
    requires: ["DATA_GO_KR_API_KEY"],
    readOnly: true,
    async run(args, context) {
      const key = requireKey(context, "DATA_GO_KR_API_KEY");
      const payload = await odcloudGet(`${gov24}/serviceDetail`, key, {
        page: 1,
        perPage: 1,
        "cond[서비스ID::EQ]": args.serviceId,
      });
      const detail = payload.data?.[0];
      if (!detail) throw new KoreaApiError("해당 서비스ID를 찾지 못했습니다");
      return detail;
    },
  }),
  defineKoreaTool({
    name: "gov24_support_conditions",
    title: "정부24 지원조건",
    description:
      "서비스ID로 정부24 공공서비스의 지원조건(연령, 소득수준, 가구형태, 직업, 사업자 여부 등 대상 조건 코드)을 조회해, 사용자가 대상에 해당하는지 판단할 때 씁니다.",
    input: z.object({ serviceId: z.string().trim().min(1).max(40) }),
    requires: ["DATA_GO_KR_API_KEY"],
    readOnly: true,
    async run(args, context) {
      const key = requireKey(context, "DATA_GO_KR_API_KEY");
      const payload = await odcloudGet(`${gov24}/supportConditions`, key, {
        page: 1,
        perPage: 1,
        "cond[서비스ID::EQ]": args.serviceId,
      });
      const detail = payload.data?.[0];
      if (!detail) throw new KoreaApiError("해당 서비스ID의 지원조건이 없습니다");
      // Y로 표시된 조건만 추려 읽기 쉽게 합니다.
      const flags = Object.entries(detail)
        .filter(([, value]) => value === "Y")
        .map(([name]) => name);
      return {
        서비스ID: detail.서비스ID,
        서비스명: detail.서비스명,
        해당조건: flags,
        원본: detail,
      };
    },
  }),
  defineKoreaTool({
    name: "nts_business_status",
    title: "국세청 사업자등록 상태조회",
    description:
      "사업자등록번호(10자리, 최대 100개)로 국세청에 등록된 납세자 상태(계속사업자·휴업·폐업)와 과세유형(일반·간이·면세)을 조회합니다. 거래처 확인에 씁니다.",
    input: z.object({
      businessNumbers: z
        .array(
          z
            .string()
            .trim()
            .regex(/^\d{3}-?\d{2}-?\d{5}$/, "사업자등록번호는 숫자 10자리입니다"),
        )
        .min(1)
        .max(100),
    }),
    requires: ["DATA_GO_KR_API_KEY"],
    readOnly: true,
    async run(args, context) {
      const key = requireKey(context, "DATA_GO_KR_API_KEY");
      const payload = await fetchJson<{ data?: unknown[]; status_code?: string }>(
        `${odcloud}/nts-businessman/v1/status?${query({ serviceKey: serviceKey(key) })}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({
            b_no: args.businessNumbers.map((value) => value.replaceAll("-", "")),
          }),
        },
      );
      return payload.data ?? payload;
    },
  }),
  defineKoreaTool({
    name: "kma_weather_now",
    title: "기상청 현재 날씨(초단기실황)",
    description:
      "기상청 초단기실황으로 지금 기온, 강수형태, 1시간 강수량, 습도, 풍속을 조회합니다. 지역명(주요 시) 또는 위도·경도를 주세요.",
    input: z.object(location),
    requires: ["DATA_GO_KR_API_KEY"],
    readOnly: true,
    async run(args, context) {
      const key = requireKey(context, "DATA_GO_KR_API_KEY");
      const grid = gridOf(args);
      const base = kmaBase("now");
      const payload = await fetchJson(
        `https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0/getUltraSrtNcst?${query({
          serviceKey: serviceKey(key),
          pageNo: 1,
          numOfRows: 60,
          dataType: "JSON",
          ...base,
          ...grid,
        })}`,
      );
      const { items } = dataGoKrItems(payload);
      return {
        기준: `${base.base_date} ${base.base_time} KST`,
        격자: grid,
        관측: Object.fromEntries(
          (items as { category: string; obsrValue: string }[]).map((item) => [
            kmaCodes[item.category] ?? item.category,
            readable(item.category, item.obsrValue),
          ]),
        ),
      };
    },
  }),
  defineKoreaTool({
    name: "kma_forecast",
    title: "기상청 단기예보",
    description:
      "기상청 단기예보(최대 3일)로 시간별 기온, 하늘상태, 강수확률, 강수형태, 최저·최고기온을 조회합니다.",
    input: z.object({
      ...location,
      hours: z.number().int().min(1).max(72).default(24).describe("앞으로 몇 시간까지"),
    }),
    requires: ["DATA_GO_KR_API_KEY"],
    readOnly: true,
    async run(args, context) {
      const key = requireKey(context, "DATA_GO_KR_API_KEY");
      const grid = gridOf(args);
      const base = kmaBase("forecast");
      const payload = await fetchJson(
        `https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0/getVilageFcst?${query({
          serviceKey: serviceKey(key),
          pageNo: 1,
          numOfRows: 1000,
          dataType: "JSON",
          ...base,
          ...grid,
        })}`,
      );
      const { items } = dataGoKrItems(payload);
      const slots = new Map<string, Record<string, string>>();
      for (const item of items as {
        category: string;
        fcstDate: string;
        fcstTime: string;
        fcstValue: string;
      }[]) {
        const at = `${item.fcstDate} ${item.fcstTime}`;
        const slot = slots.get(at) ?? {};
        slot[kmaCodes[item.category] ?? item.category] = readable(item.category, item.fcstValue);
        slots.set(at, slot);
      }
      return {
        발표: `${base.base_date} ${base.base_time} KST`,
        격자: grid,
        예보: [...slots.entries()].slice(0, args.hours).map(([시각, 값]) => ({ 시각, ...값 })),
      };
    },
  }),
  defineKoreaTool({
    name: "airkorea_air_quality",
    title: "에어코리아 미세먼지",
    description:
      "한국환경공단 에어코리아의 시도별 실시간 대기오염 측정값(PM10, PM2.5, 오존, 통합대기환경지수와 등급)을 조회합니다.",
    input: z.object({
      sido: z
        .enum([
          "전국",
          "서울",
          "부산",
          "대구",
          "인천",
          "광주",
          "대전",
          "울산",
          "경기",
          "강원",
          "충북",
          "충남",
          "전북",
          "전남",
          "경북",
          "경남",
          "제주",
          "세종",
        ])
        .describe("시도명"),
      station: z
        .string()
        .trim()
        .max(30)
        .optional()
        .describe("측정소 이름 일부로 거르기 (예: 종로구, 해운대)"),
    }),
    requires: ["DATA_GO_KR_API_KEY"],
    readOnly: true,
    async run(args, context) {
      const key = requireKey(context, "DATA_GO_KR_API_KEY");
      const payload = await fetchJson(
        `https://apis.data.go.kr/B552584/ArpltnInforInqireSvc/getCtprvnRltmMesureDnsty?${query({
          serviceKey: serviceKey(key),
          returnType: "json",
          numOfRows: 200,
          pageNo: 1,
          sidoName: args.sido,
          ver: "1.0",
        })}`,
      );
      const grade: Record<string, string> = {
        "1": "좋음",
        "2": "보통",
        "3": "나쁨",
        "4": "매우나쁨",
      };
      const { items } = dataGoKrItems(payload);
      return (items as Record<string, string>[])
        .filter((item) => !args.station || item.stationName?.includes(args.station))
        .slice(0, 40)
        .map((item) => ({
          측정소: item.stationName,
          시각: item.dataTime,
          미세먼지PM10: item.pm10Value,
          초미세먼지PM25: item.pm25Value,
          오존: item.o3Value,
          통합대기환경지수: item.khaiValue,
          등급: grade[item.khaiGrade] ?? item.khaiGrade,
        }));
    },
  }),
  defineKoreaTool({
    name: "kr_holidays",
    title: "공휴일·대체공휴일",
    description: "한국천문연구원 특일정보로 해당 연도(와 월)의 공휴일·대체공휴일을 조회합니다.",
    input: z.object({
      year: z.number().int().min(2000).max(2100),
      month: z.number().int().min(1).max(12).optional(),
    }),
    requires: ["DATA_GO_KR_API_KEY"],
    readOnly: true,
    async run(args, context) {
      const key = requireKey(context, "DATA_GO_KR_API_KEY");
      const payload = await fetchJson(
        `https://apis.data.go.kr/B090041/openapi/service/SpcdeInfoService/getRestDeInfo?${query({
          serviceKey: serviceKey(key),
          solYear: args.year,
          solMonth: args.month ? String(args.month).padStart(2, "0") : undefined,
          numOfRows: 100,
          _type: "json",
        })}`,
      );
      return (
        dataGoKrItems(payload).items as { locdate: number; dateName: string; isHoliday: string }[]
      ).map((item) => ({
        날짜: String(item.locdate),
        이름: item.dateName,
        휴일: item.isHoliday === "Y",
      }));
    },
  }),
  defineKoreaTool({
    name: "kr_stock_price",
    title: "국내 주식 시세(금융위원회)",
    description:
      "금융위원회 주식시세정보로 종목명 또는 종목코드의 최근 거래일 시세(종가, 대비, 등락률, 거래량, 시가총액)를 조회합니다. 하루 늦게 갱신되는 공공데이터입니다.",
    input: z.object({
      name: z.string().trim().max(40).optional().describe("종목명 일부 (예: 삼성전자)"),
      code: z
        .string()
        .trim()
        .regex(/^\d{6}$/)
        .optional()
        .describe("6자리 종목코드"),
      days: z.number().int().min(1).max(30).default(5),
    }),
    requires: ["DATA_GO_KR_API_KEY"],
    readOnly: true,
    async run(args, context) {
      const key = requireKey(context, "DATA_GO_KR_API_KEY");
      if (!args.name && !args.code) throw new KoreaApiError("종목명이나 종목코드를 주세요");
      const payload = await fetchJson(
        `https://apis.data.go.kr/1160100/service/GetStockSecuritiesInfoService/getStockPriceInfo?${query(
          {
            serviceKey: serviceKey(key),
            resultType: "json",
            numOfRows: args.days * 3,
            pageNo: 1,
            likeItmsNm: args.name,
            likeSrtnCd: args.code,
            beginBasDt: kstDate(-45),
          },
        )}`,
      );
      return (dataGoKrItems(payload).items as Record<string, string>[])
        .slice(0, args.days * 3)
        .map((item) => ({
          기준일: item.basDt,
          종목: item.itmsNm,
          코드: item.srtnCd,
          시장: item.mrktCtg,
          종가: item.clpr,
          대비: item.vs,
          등락률: item.fltRt,
          거래량: item.trqu,
          시가총액: item.mrktTotAmt,
        }));
    },
  }),
  defineKoreaTool({
    name: "data_go_kr_call",
    title: "공공데이터포털 API 직접 호출",
    description:
      "공공데이터포털(apis.data.go.kr, api.odcloud.kr)에 등록된 어떤 OpenAPI든 직접 호출합니다. 인증키(serviceKey)는 자동으로 붙습니다. 사용자가 해당 API를 data.go.kr에서 활용신청했어야 합니다. 응답 형식은 가능하면 JSON(type/returnType/_type/resultType=json)으로 요청하세요.",
    input: z.object({
      url: z
        .url()
        .max(500)
        .describe(
          "엔드포인트 URL (예: https://apis.data.go.kr/1360000/AsosDalyInfoService/getWthrDataList)",
        ),
      params: z
        .record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
        .default({})
        .describe("쿼리 파라미터 (serviceKey 제외)"),
    }),
    requires: ["DATA_GO_KR_API_KEY"],
    readOnly: true,
    async run(args, context) {
      const key = requireKey(context, "DATA_GO_KR_API_KEY");
      const url = new URL(args.url);
      if (
        url.protocol !== "https:" ||
        !["apis.data.go.kr", "api.odcloud.kr"].includes(url.hostname)
      )
        throw new KoreaApiError(
          "apis.data.go.kr 또는 api.odcloud.kr의 https 주소만 호출할 수 있습니다",
        );
      for (const [name, value] of Object.entries(args.params))
        if (name.toLowerCase() !== "servicekey") url.searchParams.set(name, String(value));
      url.searchParams.set("serviceKey", serviceKey(key));
      const text = await fetchText(url.toString(), { maxBytes: 2 * 1024 * 1024 });
      try {
        return JSON.parse(text);
      } catch {
        const message = xmlMessage(text);
        if (message && /ERROR|KEY|LIMIT|오류/i.test(message)) throw new KoreaApiError(message);
        return { xml: text.slice(0, 30_000), truncated: text.length > 30_000 };
      }
    },
  }),
];
