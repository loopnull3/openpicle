# 한국 서비스 연결 (정부24 · 공공데이터 · 기업 API)

오이에는 한국 공공·기업 서비스를 부르는 도구 31개가 **내장 MCP 서버("한국 서비스")**로 들어 있습니다.
키를 넣으면 그 키로 쓸 수 있는 도구만 에이전트에게 보이고, 키가 없는 도구는 숨겨집니다.
에이전트는 `kr__korea_connector_status`로 무엇이 연결됐고 무엇을 어디서 발급받는지 안내할 수 있어요.

모든 한국 도구는 **조회 전용**이라 백그라운드 작업에서도 쓸 수 있습니다.
정부24·홈택스처럼 **로그인·본인인증이 필요한 민원 신청·발급·제출**은 공개 API가 없으므로,
에이전트가 [우분투 데스크톱](COMPUTER.md)의 Firefox로 해당 사이트를 열어 메뉴를 찾아 두고,
인증과 최종 제출은 사용자가 앱의 **데스크톱** 탭에서 직접 합니다.

## 키 넣는 곳

- **앱**: 앱 → 다른 서비스 연결 → 한국 서비스 → **인증키 관리**. 서버에 암호화해 저장되고 다시 보여 주지 않아요.
- **서버 환경 변수**: `.env`에 같은 이름으로. 환경 변수가 있으면 그 값이 우선이고 앱에서는 바꿀 수 없어요.

## 서비스와 도구

| 키 (환경 변수) | 발급처 | 도구 |
| --- | --- | --- |
| `DATA_GO_KR_API_KEY` | [공공데이터포털](https://www.data.go.kr) → 로그인 → 아래 API마다 **활용신청** → 마이페이지 → 일반 인증키(Decoding) | `gov24_search_services` 정부24 공공서비스(혜택·보조금24) 검색 · `gov24_service_detail` 상세 · `gov24_support_conditions` 지원 조건 · `nts_business_status` 국세청 사업자등록 상태 · `kma_weather_now` 기상청 초단기실황 · `kma_forecast` 단기예보 · `airkorea_air_quality` 미세먼지 · `kr_holidays` 공휴일 · `kr_stock_price` 주식 시세 · `data_go_kr_call` 공공데이터포털 API 직접 호출 |
| `NAVER_CLIENT_ID`, `NAVER_CLIENT_SECRET` | [네이버 개발자센터](https://developers.naver.com/apps) → 애플리케이션 등록 → 검색·데이터랩 | `naver_search` (웹·뉴스·블로그·카페·쇼핑·지식iN 등) · `naver_datalab_trend` 검색어 트렌드 |
| `KAKAO_REST_API_KEY` | [Kakao Developers](https://developers.kakao.com) → 내 애플리케이션 → 앱 키 → REST API 키 | `kakao_local_search` 장소 · `kakao_address_search` 주소→좌표 · `kakao_coord_to_address` 좌표→주소 · `kakao_web_search` 다음 검색 |
| `OPENDART_API_KEY` | [OpenDART](https://opendart.fss.or.kr) → 인증키 신청 | `dart_find_company` 회사 찾기 · `dart_company_info` 기업개황 · `dart_disclosures` 공시 검색 · `dart_financials` 주요 재무제표 |
| `ECOS_API_KEY` | [한국은행 ECOS](https://ecos.bok.or.kr/api) | `ecos_key_statistics` 100대 통계지표 · `ecos_statistic_search` 통계 조회 |
| `KOSIS_API_KEY` | [KOSIS 공유서비스](https://kosis.kr/openapi) | `kosis_search` 국가통계 검색 |
| `LAW_GO_KR_OC` | [국가법령정보 공동활용](https://open.law.go.kr) → OPEN API 신청 (OC = 신청 이메일의 @ 앞부분) | `law_search` 법령·판례 등 검색 · `law_detail` 본문 |
| `JUSO_API_KEY` | [도로명주소 개발자센터](https://business.juso.go.kr) → 도로명주소 검색 API | `juso_search` 도로명주소·우편번호 |
| `SWEETTRACKER_API_KEY` | [스마트택배](https://tracking.sweettracker.co.kr) | `parcel_companies` 택배사 목록 · `parcel_track` 배송 조회 |
| `SEOUL_OPEN_API_KEY` | [서울 열린데이터광장](https://data.seoul.go.kr) | `seoul_open_data` 서울시 데이터셋 조회 |
| `KOREAEXIM_API_KEY` | [한국수출입은행](https://www.koreaexim.go.kr) → 현재환율 Open API | `koreaexim_exchange_rates` 환율 |
| (키 없음) | — | `upbit_ticker` 업비트 시세 |

### 공공데이터포털에서 활용신청할 API

키 하나로 여러 API를 쓰지만 **API마다 활용신청**을 해야 합니다(대부분 자동 승인, 반영까지 1~2시간 걸릴 수 있음).

| 도구 | 공공데이터포털 API |
| --- | --- |
| `gov24_*` | 행정안전부_대한민국 공공서비스(혜택) 정보 |
| `nts_business_status` | 국세청_사업자등록정보 진위확인 및 상태조회 서비스 |
| `kma_weather_now`, `kma_forecast` | 기상청_단기예보 ((구)_동네예보) 조회서비스 |
| `airkorea_air_quality` | 한국환경공단_에어코리아_대기오염정보 |
| `kr_holidays` | 한국천문연구원_특일 정보 |
| `kr_stock_price` | 금융위원회_주식시세정보 |
| `data_go_kr_call` | 활용신청한 아무 API (호스트는 `apis.data.go.kr`, `api.odcloud.kr`로 제한) |

`SERVICE_KEY_IS_NOT_REGISTERED_ERROR`가 나오면 그 API의 활용신청이 안 됐거나 아직 반영 전입니다.
인증키는 Decoding 값을 넣으세요(Encoding 값을 넣어도 자동으로 풀어 씁니다).

## 다른 MCP 클라이언트에서 쓰기

한국 서비스 도구는 독립 MCP 서버로도 돌아갑니다. Claude Desktop, Cursor 등에서:

```json
{
  "mcpServers": {
    "korea": {
      "command": "npx",
      "args": ["tsx", "/경로/oi/packages/korea/src/stdio.ts"],
      "env": { "DATA_GO_KR_API_KEY": "…", "NAVER_CLIENT_ID": "…", "NAVER_CLIENT_SECRET": "…" }
    }
  }
}
```

## 더 많은 한국 서비스

- **다른 공공데이터**: 공공데이터포털에서 활용신청한 뒤 에이전트에게 `data_go_kr_call`로 불러 달라고 하세요 (요청 URL과 파라미터를 API 문서에서 알려 주면 돼요).
- **MCP를 제공하는 한국 서비스**: 앱 → 다른 서비스 연결 → **서비스 추가**에서 "서버 주소"를 고르고 URL을 넣으세요. 계정 로그인(OAuth)이 필요한 서버는 "서비스 계정으로 로그인"을 켜면 로그인 링크가 나옵니다.
- **API가 없는 사이트**(정부24 민원, 홈택스, 은행 등): 에이전트가 우분투 데스크톱의 Firefox로 사람처럼 조작합니다. 인증서·간편인증·결제는 사용자가 직접 하세요.

## 확인 상태

도구의 요청 형식과 응답 해석(공공데이터포털 오류 봉투, XML 오류, 기상청 격자 변환·발표 시각, OpenDART 회사 코드 ZIP)은 `tests/korea.test.ts`로 검증합니다.
실제 키로 각 기관 서버를 부르는 확인은 키를 넣은 뒤 앱의 다른 서비스 연결 화면이나 대화에서 해 주세요.
