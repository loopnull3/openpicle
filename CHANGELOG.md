# Changelog

## 오이 0.2.0 — 2026-12-07

OpenFuse를 바탕으로 한 오이(Oi) 첫 버전.

- 이름을 오이로 바꾸고 앱·에이전트 지시문·오류 메시지·문서를 한국어 기준으로 다시 씀. 기존 설치의 데이터 폴더(`.openfuse`), 접속 키(`OPENFUSE_ACCESS_KEY`), 컴퓨터 이름은 계속 인식.
- 에이전트의 기본 컴퓨터를 자체 호스팅 Ubuntu 24.04 데스크톱(`COMPUTER_PROVIDER=ubuntu`)으로: 화면 보기·클릭·한글 입력, noVNC 실시간 화면과 직접 조작(API 토큰 프록시), 한국어 로캘·fcitx5 한글 입력·Firefox.
- 범용 MCP 허브: stdio·Streamable HTTP·SSE, 헤더·OAuth 인증, Claude Desktop 설정 가져오기, 읽기 전용 모드, 도구 검색 호출, 비밀 값 암호화.
- 한국 서비스 커넥터(`packages/korea`): 정부24 공공서비스, 국세청 사업자 상태, 기상청, 에어코리아, 공휴일, 주식 시세, 공공데이터포털, 네이버, 카카오, OpenDART, ECOS, KOSIS, 국가법령정보, 도로명주소, 택배, 업비트, 서울 열린데이터, 수출입은행 환율.
- 자체 호스팅 `infra/compose.yaml`(Caddy 게이트웨이·웹·API·브라우저·우분투 이미지·SearXNG, 선택 Postgres·Ollama)과 `infra/oi-init.sh`. Render 블루프린트 제거.
- 자체 호스팅 검색 SearXNG 지원(`SEARCH_PROVIDER=searxng`).
- 로컬 모델(llama.cpp, Chat Completions)에서 데스크톱 스크린샷·MCP 이미지를 이미지 파트로 전달(이전에는 base64 글자로 들어가 컨텍스트가 넘침). 최근 스크린샷만 남기는 `OPENAI_KEEP_IMAGES`, 글 전용 모델용 `OPENAI_TOOL_IMAGES=none`. Gemma 4 26B A4B 안내(`docs/LOCAL-MODEL.md`), compose에 `host.docker.internal`.
- 안드로이드 앱: 첫 실행 때 서버 주소·접근 키 입력과 저장, 연결 해제, 앱 안 실시간 우분투 화면, 집 와이파이용 HTTP 허용. GitHub Actions `Android APK` 워크플로로 설치용 APK 빌드.
- CopilotKit 클라우드(Intelligence) 키가 이제 선택: 없으면 대화를 오이 DB에 저장하고, CopilotKit 사용 통계도 기본으로 끔. CopilotKit 오픈소스 라이브러리는 그대로 사용.
- 앱 문구를 개발 용어 없이 일상적인 말투로 정리: "접속 비밀번호", "오이의 컴퓨터", "다른 서비스 연결", "인증키" 등. 서버가 앱에 보여 주는 오류·안내·서비스 설명도 해요체로.
- 앱 문구를 한 번 더 정리: 광고 같은 다짐 문구와 "오이가 ~해 드릴게요" 같은 약속을 빼고, 제목·상태는 짧은 명사로, 설명은 꼭 필요한 한 줄만. 웹페이지 변경 알림의 영어 요약("New:", "lines changed")도 한국어로. AI 모델에게도 인사·맺음말·이모지 없이 결론부터 답하도록 지시. 기준은 `docs/WRITING.md`.
- 가입: 앱을 처음 열면 비밀번호를 정하고, 내 이름과 비서 이름·캐릭터를 고른 뒤 시작해요(`/api/account`, `/api/signup`). 서버마다 처음 가입한 한 사람만 쓰고, 비밀번호는 scrypt 해시로 저장. `OI_ACCESS_KEY`는 복구용 키로 계속 로그인에 쓸 수 있어요. 예전 앱도 그대로 로그인돼요. 설정에서 내 이름을 바꿀 수 있어요.
- 비서 말투: 메신저로 대화하는 실제 비서처럼 한두 문장으로, 마크다운·글머리표·'항목: 설명' 같은 기호와 기능 나열 없이 답하도록 대화 지시문을 바꿈(`engine/persona.ts`). 사용자를 이름으로 부르고, 설정한 말투(다정하게·간결하게·신중하게)를 따름. 작업 결과 알림도 짧은 보고처럼.
- 대화 첫 화면: "무엇을 도와드릴까요?" 대신 비서가 시간대에 맞춰 이름을 부르며 먼저 인사하고, 자주 하는 부탁은 빠른 답장으로. 비서 말풍선 위에 비서 이름과 얼굴을 붙이고, 답 안의 제목은 본문 크기로.
- 앱에 움직임 추가(`apps/mobile/src/motion.tsx`): 버튼을 누르면 통통 튀고, 아래 탭의 선택 표시가 미끄러지며, 화면·메시지·안내가 아래에서 올라오며 나타남. 시트는 아래에서 밀려 올라오고 닫힐 때도 내려가며, 답변 작성 중 점 세 개가 차례로 튐. 작업 중에는 카피바라가 둥실 떠 있음. 휴대폰의 '동작 줄이기' 설정을 따름. ☰ 메뉴는 왼쪽에서 나오는 서랍으로.
- 서버에 AI 모델이 설정되지 않았을 때 영어 "Runtime info request failed with status 503" 대신 "AI 모델이 연결되지 않았어요"와 고칠 곳을 보여 줌. 서버 시작 로그와 `oi-init.sh`도 같은 경고.
- 계속 학습(`engine/learning.ts`, `docs/LEARNING.md`): 대화가 끝날 때마다 로컬 모델이 나에 대한 사실과 바라는 점을 뽑아 기억하고(중복 제외), 다음 대화 지시문에 넣음. 이전에는 대화에 기억이 들어가지 않았음. 답 아래 좋아요·아쉬워요, 아쉬워요에 적은 고칠 점은 규칙 한 문장으로 바꿔 기억. 대화·평가·Claude 답을 학습 데이터로 쌓아 JSONL로 내보내기(`/api/agent/learning/export`). 설정의 학습 카드에서 끄고 켜고 통계를 봄.
- Claude 연결(선택, `src/claude.ts`, `docs/CLAUDE.md`): `ask_claude`는 Claude API(`claude-opus-5-5` 기본, `claude-sonnet-5-5` 선택, 스트리밍·effort high·`fallbacks: "default"`)로 어려운 일을 묻고, `claude_code`는 우분투 컴퓨터 안에서 Claude Code를 `setsid`로 띄워 백그라운드로 돌리고 1분마다 확인해 끝나면 알림. API 키 또는 구독 토큰(`claude setup-token`), 앱에서 넣으면 암호화 저장, `.env`의 `ANTHROPIC_API_KEY`·`CLAUDE_CODE_OAUTH_TOKEN`도 읽음. 우분투 이미지에 Claude Code 설치(`INSTALL_CLAUDE_CODE`).
- 라즈베리파이(ARM64) 서버 + PC 모델 구성 안내(`docs/RASPBERRY-PI.md`)와 ARM64 러너에서 모든 서버 이미지를 빌드·실행해 보는 CI(`ARM64 images`).

## 0.1.0-alpha — 2026-09-15

Initial public OpenFuse alpha.

- Native/web interface using CopilotKit React Native and AG-UI.
- Persistent browser computer, inline PDFs, structured artifacts, and optional Rich Threads integration.
- Durable delegated tasks, reviews/receipts, Ideas, Goals, Tracking, and editable memory.
- Google adapters, supported PDF workflows, and CSV spending summaries.
- Disabled, contract-tested OpenBot adapter for future backend integration.
- Native walkthrough recording, contributor docs, and CI for tests, builds, and real Chromium.
- Fixed Ideas suggesting sent replies or already completed matching work; restored task delegation in the persistent menu.

See [verification](docs/VERIFICATION.md) for actual coverage and [roadmap](ROADMAP.md) for incomplete integrations.
