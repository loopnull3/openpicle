# 자체 호스팅

오이는 내 서버(리눅스 PC, 홈서버, NAS, 클라우드 VM)에서 `docker compose` 하나로 돌아갑니다.
외부 호스팅 서비스(Render, E2B)가 필요 없어요. 꼭 밖으로 나가는 것은 **모델 API**(로컬 모델을 쓰면 이것도 없음)와 **CopilotKit Intelligence**(대화 저장) 뿐입니다.

> 라즈베리파이(ARM64)에서도 그대로 돌아가요: [라즈베리파이 서버 + PC 모델](RASPBERRY-PI.md)

## 구성 요소

| 서비스 | 하는 일 | 노출 |
| --- | --- | --- |
| `web` | Caddy 게이트웨이 + 웹 앱. `/api/*`, `/desktop/*`는 API로, 나머지는 앱으로. 도메인이면 HTTPS 인증서 자동 발급 | `OI_HTTP_BIND:OI_HTTP_PORT` (기본 `127.0.0.1:8080`) |
| `api` | 오이 API + 백그라운드 작업 처리기 + MCP 허브. 데이터는 `oi-data` 볼륨(`/data`) | 내부만 |
| `ubuntu-image` | 에이전트용 우분투 데스크톱 이미지(`oi-ubuntu:local`)를 빌드하고 끝남 | — |
| (사용자별) `oi-desktop-…` | API가 만들고 멈추고 켜는 우분투 데스크톱 컨테이너. `oi-desktops` 네트워크 | 내부만 (화면은 API가 토큰으로 중계) |
| `browser-worker` | 페이지 읽기·스크린샷·직접 조작용 Chromium | 내부만 |
| `searxng` | 자체 호스팅 메타 검색. 에이전트의 `search_web`이 씀 | 내부만 |
| `postgres` (선택) | PGlite 대신 PostgreSQL | 내부만 |
| `ollama` (선택) | 로컬 LLM | 내부만 |

권장 사양: 4코어 / 8GB RAM / 30GB 디스크 이상. 우분투 데스크톱 하나가 최대 4GB·2코어를 씁니다(`COMPUTER_DESKTOP_MEMORY`, `COMPUTER_DESKTOP_CPUS`).

## 설치

```sh
git clone <이 저장소> oi && cd oi
sh infra/oi-init.sh http://localhost:8080
```

`infra/oi-init.sh`는 `.env.example`로 `.env`를 만들고 `OI_ACCESS_KEY`, `TOKEN_ENCRYPTION_KEY`, `WORKER_TOKEN`, `SEARXNG_SECRET`, `COMPUTER_DEPLOYMENT_ID`, `POSTGRES_PASSWORD`를 임의 값으로 채웁니다(이미 있는 값은 그대로).
그다음 `.env`에 모델을 넣으세요. CopilotKit 계정이나 클라우드 키는 필요 없어요.

```dotenv
MODEL=openai/gpt-5
OPENAI_API_KEY=sk-...
# 선택: 한국 서비스 (앱에서 넣어도 됨) — docs/KOREA.md
DATA_GO_KR_API_KEY=...
```

```sh
docker compose --env-file .env -f infra/compose.yaml up --build -d
docker compose --env-file .env -f infra/compose.yaml logs -f api
```

`http://localhost:8080`에 접속해 가입하면 됩니다(비밀번호 → 내 이름 → 비서 이름). 서버마다 처음 가입한 한 사람만 쓸 수 있으니 서버를 켜면 바로 가입해 두세요. 비밀번호를 잊으면 `oi-init.sh`가 마지막에 보여 준 복구용 키(`.env`의 `OI_ACCESS_KEY`)로 로그인할 수 있어요. 가입 정보(비밀번호는 scrypt 해시)는 오이 DB에 저장돼요.

### 접속 주소 정하기

`PUBLIC_API_URL`은 **사용자가 브라우저에 치는 주소**와 같아야 합니다(OAuth 콜백, 데스크톱 화면 주소, 허용 출처에 쓰임).

| 상황 | 설정 |
| --- | --- |
| 이 컴퓨터에서만 | `sh infra/oi-init.sh http://localhost:8080` |
| 같은 와이파이의 휴대폰에서 | `sh infra/oi-init.sh http://192.168.0.10:8080` (내부 IP를 넣으면 `OI_HTTP_BIND=0.0.0.0`도 자동으로 켜져요) |
| 도메인 + HTTPS | DNS A 레코드를 서버로 → `sh infra/oi-init.sh https://oi.example.kr` (자동으로 `OI_SITE_ADDRESS`, 80/443 포트 설정) |
| 이미 있는 리버스 프록시(Nginx 등) 뒤 | `OI_HTTP_PORT`로 받은 뒤 프록시에서 WebSocket 업그레이드와 긴 응답(SSE)을 허용 |
| 외부 공개 없이 원격 접속 | Tailscale·WireGuard 등 VPN 주소를 `PUBLIC_API_URL`로 |

주소를 바꾸면 `.env`를 고치고 `up -d`로 다시 띄우세요. 웹 앱은 자기가 열린 주소를 API 주소로 쓰므로 다시 빌드할 필요가 없어요.

### 안드로이드 앱

웹 앱과 같은 화면의 안드로이드 앱(`apps/mobile`)이 있어요. 대화, 활동, 서비스 연결, 우분투 데스크톱(앱 안에서 실시간 화면)까지 그대로 됩니다.

1. **APK 받기 (휴대폰에서)**: 저장소의 **Releases → 오이 안드로이드 앱(android-latest)** 에서 `oi.apk`를 누르세요.
   바로 받는 주소: `https://github.com/<저장소>/releases/download/android-latest/oi.apk`
   - `apps/mobile`이 바뀌어 푸시될 때마다 자동으로 새로 빌드돼 같은 자리에 올라가요.
   - **Actions → Android APK → Run workflow**로 직접 돌릴 수도 있어요. 이때 서버 주소를 미리 넣으면 그 APK는 공개 릴리스에 올리지 않고 **Artifacts**(`oi-android-apk`, GitHub 로그인 필요, 압축 파일)로만 남아요.
2. **설치**: 휴대폰에서 APK를 열고 "출처를 알 수 없는 앱 설치"를 허용하세요. (Play 스토어 앱이 아니라 경고가 떠요.)
3. **첫 실행**: **오이 서버 주소**를 넣고 가입하거나(처음이면) 로그인하세요. 복구용 키(`.env`의 `OI_ACCESS_KEY`)로도 로그인할 수 있어요. 주소와 비밀번호는 휴대폰에만 저장되고, 앱 → **연결된 서버 → 연결 끊기**로 바꿀 수 있어요.

| 상황 | 서버 주소 | 서버 `.env` |
| --- | --- | --- |
| 같은 와이파이 | `http://192.168.0.10:8080` (서버 PC의 내부 IP) | `sh infra/oi-init.sh http://192.168.0.10:8080` 한 번 (`PUBLIC_API_URL`, `OI_HTTP_BIND=0.0.0.0` 자동) |
| 밖에서 (권장) | `https://oi.example.kr` 또는 Tailscale 주소 | `PUBLIC_API_URL`을 그 주소로 |

- `PUBLIC_API_URL`은 **휴대폰에서 넣은 주소와 같아야** 데스크톱 화면이 열려요(화면 주소가 이 값으로 만들어져요).
- 집 안 와이파이에서 쓰도록 앱은 `http://` 주소도 허용해요. 인터넷에 공개하는 서버는 꼭 HTTPS나 VPN을 쓰세요.
- 직접 빌드하려면(Android SDK 필요): `cd apps/mobile && npx expo prebuild --platform android && cd android && ./gradlew assembleRelease`

### 개발용 (Expo)

```sh
EXPO_PUBLIC_API_URL=https://oi.example.kr pnpm --dir apps/mobile start
```

## 로컬 모델 (Ollama)

> llama.cpp로 GGUF 모델(예: Gemma 4 26B A4B)을 따로 띄워 쓰려면 [로컬 모델 문서](LOCAL-MODEL.md)를 보세요. 스크린샷을 이미지로 보는 데스크톱 조작까지 됩니다.

```sh
docker compose --env-file .env -f infra/compose.yaml --profile ollama up -d
docker compose --env-file .env -f infra/compose.yaml exec ollama ollama pull qwen3:8b
```

```dotenv
MODEL=openai/qwen3:8b
OPENAI_BASE_URL=http://ollama:11434/v1
OPENAI_API_KEY=ollama
OPENAI_CHAT_COMPLETIONS=true
```

vLLM·llama.cpp server·LM Studio 등 OpenAI 호환 서버도 같은 방식(`OPENAI_BASE_URL`)입니다.
데스크톱 조작(`use_desktop`)은 스크린샷을 이해하는 **비전 모델**이 필요하고, 도구 호출을 안정적으로 하는 모델일수록 좋습니다.

## PostgreSQL (선택)

```sh
docker compose --env-file .env -f infra/compose.yaml --profile postgres up -d
```

`.env`에 `DATABASE_URL=postgresql://oi:<POSTGRES_PASSWORD 값>@postgres:5432/oi`를 넣고 `api`를 다시 띄우세요. 넣지 않으면 `/data`의 내장 PGlite를 씁니다.

## MCP 서버 파일 (선택)

`infra/mcp/mcp.example.json`을 `infra/mcp/mcp.json`으로 복사해 고치고 `.env`에 `MCP_CONFIG=/config/mcp.json`. 앱에서 추가하는 게 더 쉬워요. [MCP 문서](MCP.md)

## 업데이트·백업

```sh
git pull
docker compose --env-file .env -f infra/compose.yaml up --build -d
```

백업할 것: `.env`, Docker 볼륨 `oi_oi-data`(DB, 문서, 서명 키, 암호화된 비밀 값), `oi_browser-profiles`, 그리고 사용자별 `oi-desktop-…-workspace` 볼륨.

```sh
docker run --rm -v oi_oi-data:/data -v "$PWD":/backup alpine tar czf /backup/oi-data.tgz -C /data .
```

내리기: `docker compose -f infra/compose.yaml down`. 데스크톱 컨테이너가 `oi-desktops` 네트워크에 남아 있으면 네트워크 삭제가 실패하니 앱에서 컴퓨터를 먼저 정지하거나 `docker rm -f $(docker ps -aq --filter label=dev.oi.managed)`로 지우세요.

## 보안

- **Docker 소켓**: `api`는 사용자별 데스크톱을 만들기 위해 호스트의 `/var/run/docker.sock`을 씁니다. 이 소켓에 접근하면 호스트 root와 같은 권한이에요. API는 정해진 `docker` 명령만 인자로 실행하고(셸 없음), 자기가 만든 라벨의 컨테이너에만 붙고, 특권 모드·호스트 마운트가 있는 컨테이너는 거부하지만, API가 뚫리면 호스트도 위험해집니다. 더 안전하게 하려면:
  - 오이 전용 VM에서 돌리기 (가장 간단하고 확실함)
  - rootless Docker: `.env`에 `DOCKER_SOCKET=/run/user/1000/docker.sock`
  - 데스크톱이 필요 없으면 `COMPUTER_ENABLED=false`로 두고 소켓 마운트 줄을 지우기
- **접속 키**: `OI_ACCESS_KEY` 하나로 한 소유자가 쓰는 구조입니다. 인터넷에 열 때는 HTTPS를 쓰고, 가능하면 VPN이나 IP 제한 뒤에 두세요.
- **비밀 값**: Google 토큰, MCP 헤더·환경 변수·OAuth 토큰, 한국 서비스 키는 `TOKEN_ENCRYPTION_KEY`(없으면 `/data/secrets-key`)로 암호화해 저장합니다. 이 키를 잃으면 저장된 비밀 값을 못 읽어요.
- **데스크톱 네트워크**: 데스크톱 컨테이너는 인터넷에 나가고, 같은 `oi-desktops` 네트워크의 API에도 닿습니다(API는 인증이 필요). 데스크톱 안에서 받은 것은 신뢰하지 마세요.
- **CopilotKit 클라우드는 선택**: 기본은 CopilotKit 오픈소스 라이브러리만 서버 안에서 돌고, 대화는 오이 데이터베이스(PGlite/Postgres)에 저장돼요. `CPK_INTELLIGENCE_API_KEY`를 넣을 때만 CopilotKit Intelligence에 대화 목록을 보관합니다. [자세히](RICH-THREADS.md)
- **원격 측정**: CopilotKit 키도 `CPK_TELEMETRY_ID`도 없으면 오이가 CopilotKit SDK 통계를 자동으로 꺼요. 키를 넣었는데 끄고 싶으면 `.env`에 `COPILOTKIT_TELEMETRY_DISABLED=true`. [자세히](TELEMETRY.md)
- **검색**: compose 기본값은 자체 SearXNG(`SEARCH_PROVIDER=searxng`)라 검색어가 Parallel 같은 외부 검색 API로 가지 않아요. SearXNG가 각 검색 엔진에 대신 요청합니다.

## 문제 해결

| 증상 | 확인 |
| --- | --- |
| `api`가 계속 재시작 | `docker compose … logs api`. 대부분 `MODEL`/모델 키, `OI_ACCESS_KEY`(24자 이상), `TOKEN_ENCRYPTION_KEY` 누락 |
| 컴퓨터 켜기 실패 "이미지가 빌드되었는지 확인" | `docker images oi-ubuntu`가 있는지. `ubuntu-image` 서비스 로그 확인, 직접 `docker build -t oi-ubuntu:local apps/ubuntu` |
| Firefox 설치 단계에서 빌드 실패 | 방화벽이 `packages.mozilla.org`를 막는 경우. `.env`에 `UBUNTU_INSTALL_FIREFOX=false` (브라우저 없는 데스크톱이 됨) |
| 데스크톱 화면이 안 뜸 | `PUBLIC_API_URL`이 실제 접속 주소와 같은지, 프록시가 WebSocket을 통과시키는지 |
| 검색이 안 됨 | `docker compose … logs searxng`. 일부 검색 엔진이 서버 IP를 막으면 "응답하지 않은 검색 엔진" 경고가 나와요 |
| MCP stdio 서버 실패 | 앱의 MCP 서버 카드를 펼쳐 stderr 확인. `npx`/`uvx`가 패키지를 받을 수 있어야 해요 |
