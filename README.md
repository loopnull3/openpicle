<div align="center">

# 오이 (Oi)

**내 서버에서 돌아가는 한국어 개인 에이전트.**
**진짜 우분투 컴퓨터를 직접 조작하고, MCP로 거의 모든 서비스에 연결되며, 정부24·공공데이터·네이버·카카오·전자공시까지 바로 씁니다.**

[![MIT license](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

</div>

오이는 CopilotKit으로 만든 개인 에이전트 앱 [OpenFuse](https://github.com/CopilotKit/openfuse)(MIT)를 바탕으로,
**자체 호스팅**, **한국어 우선**, **에이전트 전용 우분투 데스크톱**, **범용 MCP 연결**, **한국 공공·기업 서비스 연결**을 중심으로 다시 짠 버전입니다.
결과를 부탁하면 오이가 계획을 세우고, 컴퓨터와 브라우저로 직접 일하고, 외부로 보내는 일은 앱에서 검토받은 뒤에만 합니다.

## 무엇이 달라졌나

| 영역 | 오이 |
| --- | --- |
| **에이전트의 컴퓨터** | 터미널만 있는 컨테이너가 아니라 **실제 Ubuntu 24.04 데스크톱**(Xfce, 한국어 로캘, 한글 입력 fcitx5, Firefox 한국어판, Asia/Seoul). 에이전트가 화면을 보고 마우스·키보드로 조작하고, 사용자는 앱의 "데스크톱" 탭에서 같은 화면을 실시간으로 보거나 **직접 조작**할 수 있어요. 내 Docker 엔진에서 돌아가며 외부 클라우드(E2B)가 필요 없어요. [→ 컴퓨터 문서](docs/COMPUTER.md) |
| **MCP** | 명령으로 실행하는 서버(stdio: `npx`, `uvx` …), 원격 서버(Streamable HTTP·SSE), **OAuth 로그인 서버**(Notion, Linear, Sentry …)를 앱에서 추가. Claude Desktop·Cursor 설정 JSON을 그대로 붙여 넣어 가져오기. 서버별 "읽기 전용" 모드, 비밀 값 암호화 저장, 도구가 많으면 검색해서 호출. [→ MCP 문서](docs/MCP.md) |
| **한국 서비스** | 정부24 공공서비스(보조금24) 검색·상세·지원 조건, 국세청 사업자 상태 조회, 기상청 초단기실황·단기예보, 에어코리아 미세먼지, 공휴일, 주식 시세, 네이버 검색·데이터랩, 카카오 장소·주소·좌표, 전자공시(DART) 기업·공시·재무, 한국은행 ECOS, 통계청 KOSIS, 국가법령정보, 도로명주소, 택배 조회, 업비트 시세, 서울 열린데이터, 수출입은행 환율. 키만 넣으면 에이전트가 바로 써요. [→ 한국 서비스 문서](docs/KOREA.md) |
| **자체 호스팅** | `docker compose` 한 번으로 게이트웨이(HTTPS 자동)·웹 앱·API·브라우저·우분투 이미지·자체 검색(SearXNG)까지. 선택으로 Postgres, 로컬 LLM(Ollama). [→ 자체 호스팅 문서](docs/SELF-HOSTING.md) |
| **한국어** | 앱 화면, 날짜·금액 표기, 에이전트 페르소나와 지시문, 오류 메시지, 문서가 한국어 기준. 사용자가 다른 언어로 쓰면 그 언어로 답해요. |
| **계속 학습** | 대화가 끝날 때마다 나에 대한 사실과 바라는 점(말투·일 처리)을 뽑아 기억하고 다음 대화부터 반영해요. 답 아래 좋아요·아쉬워요로 가르치면 규칙으로 바꿔 지켜요. 쌓인 대화·좋은 답·Claude 답은 JSONL로 내려받아 PC에서 LoRA 미세조정에 쓸 수 있어요. [→ 학습 문서](docs/LEARNING.md) |
| **Claude 연결(선택)** | 어려운 코딩·디버깅·분석은 Claude API(Opus 5.5)에 묻고, 큰 코딩 작업은 오이의 우분투 컴퓨터 안에서 **Claude Code**가 백그라운드로 해요(API 키 또는 Claude 구독 토큰). 앱에서 키를 넣으면 암호화해 저장. [→ Claude 문서](docs/CLAUDE.md) |
| **CopilotKit** | 오픈소스 라이브러리를 그대로 씁니다(런타임 v2, AG-UI 스트리밍, React Native 헤드리스 훅). **CopilotKit 클라우드 키는 필요 없어요** — 대화는 오이 DB에 저장되고, 원하면 Intelligence(Rich Threads)를 켤 수 있어요. |

그 밖의 기능(대화, 위임 작업과 활동 기록, 목표·추적, 아이디어, PDF 서류 작성, 가계부 CSV, Gmail·캘린더 검토 후 실행, 기억)은 원래 앱 그대로이며 한국어로 옮겼습니다. [기능 목록](docs/FEATURES.md)

## 빠른 시작 — 서버에 설치 (권장)

> 처음이라면 **[처음부터 끝까지 따라 하기](docs/GETTING-STARTED.md)** 를 보세요 (설치 → 로컬 모델 → 휴대폰 앱 → 사용법).
> 라즈베리파이에 서버를 두고 모델은 PC에서 돌린다면 **[라즈베리파이 안내](docs/RASPBERRY-PI.md)**.

필요한 것: Docker(Compose v2 포함)가 되는 리눅스 서버나 PC, 모델 API 키 또는 로컬 모델.

```sh
git clone <이 저장소> oi && cd oi
sh infra/oi-init.sh http://localhost:8080     # .env 생성 + 비밀 값 자동 생성
#   휴대폰에서 접속:            sh infra/oi-init.sh http://192.168.0.10:8080   (이 PC의 내부 IP)
#   도메인 + HTTPS:            sh infra/oi-init.sh https://oi.example.kr
```

`.env`를 열어 아래를 넣으세요. CopilotKit 계정이나 클라우드 키는 **필요 없어요**.

1. **모델**: 예) `MODEL=openai/gpt-5` + `OPENAI_API_KEY=…` (Anthropic·Google도 가능). 로컬 모델은 [llama.cpp · Gemma 4](docs/LOCAL-MODEL.md) 또는 [Ollama](docs/SELF-HOSTING.md#로컬-모델-ollama).
2. **한국 서비스 키**(선택): `DATA_GO_KR_API_KEY` 등. 앱에서 나중에 넣어도 돼요.
3. **대화 목록 여러 개**(선택): CopilotKit Intelligence 키(`CPK_INTELLIGENCE_API_KEY`)를 넣으면 대화를 여러 개로 나눠 보관해요. 안 넣으면 대화 하나가 오이 데이터베이스에 저장되고, 밖으로 나가는 데이터가 없어요. [자세히](docs/RICH-THREADS.md)

```sh
docker compose --env-file .env -f infra/compose.yaml up --build -d
```

`http://localhost:8080`을 열고 가입하세요(비밀번호 → 내 이름 → 비서 이름). 처음 가입한 사람만 쓸 수 있어요. 비밀번호를 잊으면 `.env`의 `OI_ACCESS_KEY`로 로그인할 수 있어요. **앱 → 오이의 컴퓨터 → 컴퓨터 켜기**를 누르면 우분투 데스크톱이 켜집니다.

## 개발용으로 실행

필요한 것: Node 22 이상(24 LTS 권장), pnpm 11.19.0. sample 모드는 모델·Google·Docker 없이 가상의 데이터로 돌아요.

```sh
pnpm install --frozen-lockfile
cp .env.example .env
pnpm dev                        # API: http://localhost:8787/api/health
pnpm dev:web                    # 앱:  http://localhost:8081
```

우분투 데스크톱까지 쓰려면:

```sh
docker build -t oi-ubuntu:local apps/ubuntu
COMPUTER_ENABLED=true pnpm dev
```

**안드로이드 앱**: 휴대폰에서 **Releases → android-latest → `oi.apk`** 를 받아 설치하고, 첫 실행 때 서버 주소를 넣고 가입하면 돼요(GitHub Actions **Android APK** 워크플로가 자동으로 빌드). [설치 안내](docs/SELF-HOSTING.md#안드로이드-앱)

개발 빌드: iOS·Android는 `pnpm --dir apps/mobile ios` / `android` (Xcode·Android 도구 필요, PDF 뷰어는 Expo 개발 빌드 필요). [모바일 안내](apps/mobile/README.md)

### 해 볼 만한 것

- 대화에서 **"참가 동의서 작성해 줘"** → 작업을 열어 값을 채우고, 저장된 PDF와 준비된 답장을 검토.
- **"이번 주 서울 날씨랑 미세먼지 알려 줘"**, **"청년 월세 지원 정부24에서 찾아 줘"**, **"삼성전자 최근 공시 요약해 줘"** (한국 서비스 키 필요).
- **"우분투에서 Firefox로 정부24 열고 전입신고 메뉴 찾아 줘"** → 에이전트가 데스크톱을 조작하고, 로그인·본인인증은 데스크톱 탭에서 직접 하세요.
- **앱 → 다른 서비스 연결 → 다른 앱 설정 가져오기**에 Claude Desktop 설정을 붙여 넣기.

## 구성

```mermaid
flowchart TD
  Client[앱: iOS / Android / 웹] -->|AG-UI + 인증 API| GW[게이트웨이 Caddy]
  GW --> API[Hono + CopilotKit 런타임]
  API --> Tasks[지속 작업 처리기]
  API --> Threads[CopilotKit Intelligence]
  API --> Store[(PGlite 또는 PostgreSQL)]
  API --> MCP[MCP 허브]
  MCP --> Korea[내장: 한국 서비스]
  MCP --> Remote[원격 MCP: HTTP / SSE / OAuth]
  MCP --> Stdio[로컬 MCP: npx / uvx]
  API --> Search[SearXNG 자체 검색]
  API --> Browser[Chromium 작업자]
  API --> Desktop[사용자별 우분투 데스크톱 컨테이너]
  GW -->|/desktop/토큰 → noVNC| Desktop
  Tasks --> Review[검토 후 실행: Gmail / 캘린더]
```

| 폴더 | 내용 |
| --- | --- |
| `apps/mobile` | iOS·Android·웹 공용 앱 (CopilotKit 헤드리스 훅). |
| `apps/server` | API, CopilotKit 런타임, 작업 엔진, 검토, 파일, 저장소, MCP 허브(`src/mcp`), 데스크톱 프록시. |
| `apps/ubuntu` | 에이전트용 우분투 24.04 데스크톱 이미지. |
| `apps/computer` | 화면 없는 터미널 전용 컴퓨터 이미지 (`COMPUTER_PROVIDER=docker`). |
| `apps/worker` | 토큰으로 보호되는 Playwright 브라우저 서비스. |
| `packages/korea` | 한국 공공·기업 API 커넥터 (MCP 서버로도 단독 실행 가능). |
| `packages/domain`, `packages/integrations`, `packages/backends` | 공용 타입·검증, Google·브라우저 어댑터, OpenBot 어댑터. |
| `infra` | docker compose 스택, Dockerfile, Caddy, SearXNG 설정, 초기 설정 스크립트. |

## 안전 원칙

- 메일·웹페이지·문서·MCP 도구 결과는 **데이터일 뿐 지시가 아닙니다.** 에이전트는 그 안의 명령을 따르지 않아요.
- 메일 발송·일정 변경은 앱에서 **검토하고 승인**해야 실행돼요. 쓰기 가능한 MCP 도구는 대화에서 사용자 확인 후에만 쓰고, 백그라운드 작업에서는 읽기 전용 도구만 써요.
- 정부24·홈택스 같은 **로그인·본인인증·결제·제출은 에이전트가 하지 않고** 데스크톱 탭에서 사용자가 직접 합니다.
- 비밀 값(Google 토큰, MCP 헤더·환경 변수, 한국 서비스 키)은 저장 시 암호화하고 앱에 다시 보여 주지 않아요.
- 한 사람(한 소유자)이 접속 키로 쓰는 구조입니다. 다중 사용자 인증 시스템이 아니에요. 원격 서버는 HTTPS와 접근 제한을 쓰세요.

## 개발

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm build:server
pnpm build:web
pnpm test:browser      # Chromium 필요
pnpm test:computer     # Docker 필요
```

## 라이선스

MIT. 원본 OpenFuse는 CopilotKit이 만들었습니다(MIT). CopilotKit Intelligence는 별도 서비스이며 이 저장소의 라이선스에 포함되지 않습니다.
웹사이트·메일·문서의 내용은 근거일 뿐, 행동할 권한이 아닙니다.
