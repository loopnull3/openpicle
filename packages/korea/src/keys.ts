/**
 * 한국 서비스 연결에 쓰는 API 키 목록. 값은 환경 변수나 오이 앱의 "연결 → 한국 서비스"
 * 화면에서 넣고, 서버는 암호화해 저장합니다. 이 파일은 이름과 발급 안내만 담습니다.
 */
export const koreaKeys = {
  DATA_GO_KR_API_KEY: {
    label: "공공데이터포털 인증키",
    covers:
      "정부24 공공서비스(혜택), 국세청 사업자 상태, 기상청 날씨, 에어코리아 미세먼지, 공휴일, 주식시세, 그 밖의 공공데이터포털 자료",
    signup: "https://www.data.go.kr → 로그인 → 활용신청 후 마이페이지 → 일반 인증키(Decoding)",
  },
  NAVER_CLIENT_ID: {
    label: "네이버 Client ID",
    covers: "네이버 검색(블로그·뉴스·쇼핑·지역·카페·지식iN·웹), 데이터랩 검색어 트렌드",
    signup: "https://developers.naver.com/apps → 애플리케이션 등록 → 검색·데이터랩 API 선택",
  },
  NAVER_CLIENT_SECRET: {
    label: "네이버 Client Secret",
    covers: "네이버 Client ID와 함께 넣어 주세요",
    signup: "https://developers.naver.com/apps",
  },
  KAKAO_REST_API_KEY: {
    label: "카카오 REST API 키",
    covers: "카카오 로컬(장소·주소·좌표 변환), 다음 웹 검색",
    signup: "https://developers.kakao.com → 내 애플리케이션 → 앱 키 → REST API 키",
  },
  OPENDART_API_KEY: {
    label: "OpenDART 인증키",
    covers: "금융감독원 전자공시: 기업개황, 공시 검색, 재무제표",
    signup: "https://opendart.fss.or.kr → 인증키 신청/관리",
  },
  ECOS_API_KEY: {
    label: "한국은행 ECOS 인증키",
    covers: "기준금리·환율·물가 등 한국은행 경제통계",
    signup: "https://ecos.bok.or.kr/api → 인증키 신청",
  },
  KOSIS_API_KEY: {
    label: "KOSIS 인증키",
    covers: "통계청 국가통계포털 통계 검색·조회",
    signup: "https://kosis.kr/openapi → 활용신청",
  },
  LAW_GO_KR_OC: {
    label: "국가법령정보 OC(이메일 ID)",
    covers: "법제처 법령·판례 검색과 본문 조회",
    signup: "https://open.law.go.kr → OPEN API 신청 (OC는 신청한 이메일의 @ 앞부분)",
  },
  JUSO_API_KEY: {
    label: "도로명주소 승인키",
    covers: "행정안전부 도로명주소·지번·우편번호 검색",
    signup: "https://business.juso.go.kr → API 신청 → 도로명주소 검색 API",
  },
  SWEETTRACKER_API_KEY: {
    label: "스마트택배 API 키",
    covers: "국내 택배 배송 조회(CJ대한통운, 우체국, 한진, 롯데 등)",
    signup: "https://tracking.sweettracker.co.kr → API 키 발급",
  },
  SEOUL_OPEN_API_KEY: {
    label: "서울 열린데이터광장 인증키",
    covers: "서울시 실시간 도시데이터, 지하철·버스·문화행사 등 서울 공공데이터",
    signup: "https://data.seoul.go.kr → 인증키 신청",
  },
  KOREAEXIM_API_KEY: {
    label: "한국수출입은행 환율 API 키",
    covers: "매매기준율 등 일일 환율",
    signup: "https://www.koreaexim.go.kr → 현재환율 Open API 인증키 발급",
  },
} as const;

export type KoreaKey = keyof typeof koreaKeys;
export type KoreaKeys = Partial<Record<KoreaKey, string>>;
export const koreaKeyNames = Object.keys(koreaKeys) as KoreaKey[];

/** Keys from process.env, for the standalone stdio server. */
export function koreaKeysFromEnv(env: Record<string, string | undefined> = process.env): KoreaKeys {
  const keys: KoreaKeys = {};
  for (const name of koreaKeyNames) {
    const value = env[name]?.trim();
    if (value) keys[name] = value;
  }
  return keys;
}
