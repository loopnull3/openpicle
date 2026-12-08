# 처음부터 끝까지 따라 하기

집 PC 한 대에 오이 서버와 로컬 AI 모델을 띄우고, 휴대폰 앱으로 쓰는 방법이에요.
CopilotKit 계정이나 클라우드 키는 필요 없어요. 모든 데이터는 내 PC에 남아요.

> **라즈베리파이에 서버를 두고 모델은 PC에서 돌린다면** → [라즈베리파이 안내](RASPBERRY-PI.md)

```
[휴대폰: 오이 앱] ──와이파이/Tailscale──▶ [집 PC]
                                         ├─ 오이 서버 (Docker)
                                         ├─ 우분투 데스크톱 (Docker, 오이가 직접 조작)
                                         └─ 로컬 AI 모델 (llama.cpp + Gemma 4)
```

## 1. 준비물

| 항목 | 권장 |
| --- | --- |
| PC | Windows 10/11 또는 Ubuntu 22.04 이상 |
| 그래픽카드 | NVIDIA 11GB 이상 (예: GTX 1080 Ti). 없으면 클라우드 모델 키로도 돼요 |
| 메모리 | 32GB 이상 |
| 저장 공간 | 50GB 이상 여유 (모델 약 17GB + 우분투 데스크톱 이미지 약 2GB + 여유) |
| 휴대폰 | 안드로이드 (iPhone은 같은 주소를 사파리로 열어 웹 앱으로 써요) |

## 2. Docker 설치

**Windows**

1. [Docker Desktop](https://www.docker.com/products/docker-desktop/)을 설치하고 실행해요. 설치 중 "WSL 2 사용"을 켜 두세요.
2. 시작 메뉴에서 **Ubuntu**(WSL)를 열어요. 없으면 PowerShell에서 `wsl --install` 후 재부팅.
3. 아래 명령은 전부 이 **Ubuntu 창**에서 입력해요.

**Ubuntu**

```sh
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER   # 한 번 로그아웃했다가 다시 로그인
```

확인: `docker run --rm hello-world` 가 "Hello from Docker!"를 보여 주면 성공이에요.

## 3. 오이 받기와 기본 설정

먼저 이 PC의 **내부 IP**를 알아 두세요.

- Windows: PowerShell에서 `ipconfig` → "IPv4 주소" (예: `192.168.0.10`)
- Ubuntu: `hostname -I` 의 첫 번째 값

```sh
git clone https://github.com/loopnull3/openpicle.git oi
cd oi
git checkout ccr-1020f238-v29810                # main에 합치기 전까지
sh infra/oi-init.sh http://192.168.0.10:8080   # ← 내 내부 IP로 바꾸기
```

마지막에 **복구용 키**가 나와요. 비밀번호를 잊었을 때 로그인 칸에 넣는 값이에요.
(나중에 다시 보려면 `grep OI_ACCESS_KEY .env`)

> 밖에서도 쓸 거라면 이 단계에서 내부 IP 대신 **Tailscale 주소**를 넣는 게 편해요. [8번](#8-밖에서도-쓰기) 참고.

## 4. 로컬 AI 모델 띄우기 (llama.cpp + Gemma 4)

필요한 파일 두 개를 같은 폴더에 두세요.

- `gemma-4-26B-A4B-it-qat-UD-Q4_K_XL.gguf` (모델)
- `mmproj-F16.gguf` (화면을 보는 데 필요한 파일, 모델을 받은 곳에 같이 있어요)

**llama.cpp 받기**

- Windows: [llama.cpp 릴리스](https://github.com/ggml-org/llama.cpp/releases)에서 최신 `llama-…-bin-win-cuda-12.4-x64.zip` 과 `cudart-llama-bin-win-cuda-12.4-x64.zip` 을 받아 한 폴더에 풀어요.
- Ubuntu (NVIDIA 드라이버·CUDA 툴킷 설치 후):
  ```sh
  git clone https://github.com/ggml-org/llama.cpp && cd llama.cpp
  cmake -B build -DGGML_CUDA=ON && cmake --build build --config Release -j
  ```

**실행** (오이가 8080을 쓰니 모델은 8001 포트로)

```sh
llama-server -m gemma-4-26B-A4B-it-qat-UD-Q4_K_XL.gguf --mmproj mmproj-F16.gguf --jinja -c 32768 -ngl 99 --n-cpu-moe 16 --alias gemma-4 --host 0.0.0.0 --port 8001
```

- Windows는 llama.cpp 폴더에서 PowerShell을 열고 `.\llama-server.exe …` 로 실행해요.
- 브라우저로 `http://localhost:8001` 을 열면 llama.cpp 채팅 화면이 떠요. "안녕"이라고 보내서 답이 오면 성공.
- 그래픽 메모리 부족(out of memory)이 뜨면 `--n-cpu-moe 16` 숫자를 20, 24로 올려요.

이 창은 **계속 켜 두세요.** 자세한 옵션: [LOCAL-MODEL.md](LOCAL-MODEL.md)

## 5. 오이가 모델을 쓰도록 설정

`oi` 폴더의 `.env` 파일을 열어(`nano .env`) 아래 네 줄을 넣거나 바꿔요.

```dotenv
MODEL=openai/gemma-4
OPENAI_BASE_URL=http://host.docker.internal:8001/v1
OPENAI_API_KEY=local
OPENAI_CHAT_COMPLETIONS=true
```

클라우드 모델을 쓰고 싶으면 대신 `MODEL=openai/gpt-5` 와 `OPENAI_API_KEY=sk-…` 만 넣으면 돼요.

## 6. 오이 실행

```sh
docker compose --env-file .env -f infra/compose.yaml up --build -d
```

- 처음에는 우분투 데스크톱 이미지를 만드느라 **10~20분** 걸려요. 두 번째부터는 금방 켜져요.
- 진행 상황: `docker compose --env-file .env -f infra/compose.yaml logs -f api` (끝내려면 Ctrl+C)
- PC 브라우저에서 `http://localhost:8080` → **가입**(비밀번호 → 내 이름 → 비서 이름) → 대화 화면이 나오면 성공이에요.
- 처음 가입한 사람만 쓸 수 있어요. 서버를 켜면 바로 가입해 두세요. 휴대폰 앱에서 먼저 가입해도 돼요.

PC를 껐다 켜도 Docker Desktop이 켜지면 오이도 자동으로 다시 켜져요. 모델(llama-server)은 다시 실행해 주세요.

## 7. 휴대폰 앱 설치

1. 휴대폰 브라우저로 아래 주소를 열어 `oi.apk` 를 받아요.
   `https://github.com/loopnull3/openpicle/releases/download/android-latest/oi.apk`
2. 받은 파일을 누르고 **"출처를 알 수 없는 앱 설치"를 허용**해요.
   (갤럭시: 설정 → 애플리케이션 → 특별한 접근 → 출처를 알 수 없는 앱 설치 → Chrome 또는 내 파일 허용)
   Play 스토어 앱이 아니라서 경고가 뜨는 건 정상이에요.
3. 앱을 열고 **오이 서버 주소**에 `http://192.168.0.10:8080` (3번에서 넣은 주소와 똑같이)을 넣어요.
   - 아직 가입하지 않았으면 **가입** 화면이 나와요: 비밀번호 → 내 이름 → 비서 이름과 캐릭터.
   - 이미 가입했으면 그 비밀번호로 **로그인**해요. 잊었으면 3번의 복구용 키를 넣어도 돼요.
4. 휴대폰과 PC가 **같은 와이파이**에 있어야 해요. 연결이 안 되면 Windows 방화벽에서 Docker Desktop을 "개인 네트워크 허용"으로 바꿔 주세요.

주소와 비밀번호는 휴대폰에만 저장돼요. 바꾸려면 앱 → **연결된 서버 → 연결 끊기**.

## 8. 밖에서도 쓰기

가장 쉬운 방법은 [Tailscale](https://tailscale.com/)이에요 (무료, 포트 열기 필요 없음).

1. PC와 휴대폰에 Tailscale을 설치하고 같은 계정으로 로그인해요.
2. PC의 Tailscale 주소(`100.x.y.z`)를 확인해요.
3. `sh infra/oi-init.sh http://100.x.y.z:8080` 을 다시 실행하고, 6번 명령으로 오이를 다시 띄워요.
4. 앱 → 연결된 서버 → 연결 끊기 후 새 주소로 접속해요.

이 주소는 집에서도 밖에서도 똑같이 돼요(휴대폰 Tailscale이 켜져 있을 때).
도메인을 가지고 있다면 `sh infra/oi-init.sh https://oi.내도메인.kr` 로 HTTPS를 자동으로 쓸 수 있어요. [SELF-HOSTING.md](SELF-HOSTING.md#접속-주소-정하기)

## 9. 써 보기

| 해 볼 말 | 오이가 하는 일 |
| --- | --- |
| "안녕, 오늘 날짜 알려줘" | 모델 연결 확인 |
| "정부24에서 내가 받을 수 있는 지원금 찾아 줘" | 공공서비스(보조금24) 검색 (공공데이터포털 키 필요) |
| "내 우분투 컴퓨터로 정부24 열어 줘" | 우분투 데스크톱을 켜고 Firefox로 직접 열어요 |
| "화면 보고 지금 뭐가 떠 있는지 말해 줘" | 데스크톱 화면을 보고 설명 |
| "이 사이트 가격 바뀌면 알려 줘" | 웹사이트 지켜보기 |

- **오이의 컴퓨터**: 앱 탭 → **오이의 컴퓨터 → 컴퓨터 켜기** 후 **데스크톱** 탭을 누르면 오이가 쓰는 화면을 실시간으로 보고, 직접 눌러서 조작할 수도 있어요. 로그인·본인인증은 여기서 직접 해 주세요.
- **한국 서비스**: 앱 탭 → 다른 서비스 연결 → 한국 서비스 → **인증키 관리**에서 [공공데이터포털](https://www.data.go.kr/) 같은 곳에서 받은 인증키를 넣으면 정부24·날씨·미세먼지·사업자 조회 등을 바로 써요. [KOREA.md](KOREA.md)
- **다른 서비스 연결**: 노션·깃허브 같은 서비스를 앱 탭 → 다른 서비스 연결 → **서비스 추가**에서 연결할 수 있어요. [MCP.md](MCP.md)

## 10. 업데이트

```sh
cd oi
git pull
docker compose --env-file .env -f infra/compose.yaml up --build -d
```

앱은 1번 주소에서 `oi.apk` 를 다시 받아 설치하면 그대로 덮어써져요(대화·설정 유지).

## 11. 안 될 때

| 증상 | 확인할 것 |
| --- | --- |
| 앱에서 "…에 연결할 수 없어요" | 같은 와이파이인지, 주소 앞 `http://`와 끝 `:8080`, PC 방화벽. PC 브라우저에서 `http://내부IP:8080` 이 열리는지 |
| 비밀번호가 맞지 않아요 | 가입할 때 정한 비밀번호인지. 잊었으면 `grep OI_ACCESS_KEY .env` 값(복구용 키)을 앞뒤 공백 없이 넣어요 |
| 가입 화면 대신 로그인 화면이 나와요 | 이미 누가 가입한 서버예요. 내가 가입한 게 아니면 서버 데이터를 지우고 다시 설치해요 |
| "AI 모델이 연결되지 않았어요" (예전 앱: `Runtime info request failed with status 503`) | `.env`에 5번의 네 줄이 있는지. 고친 뒤 6번 명령(`up -d`)으로 다시 실행 |
| 대화를 보내도 답이 안 와요 | llama-server 창이 켜져 있는지, `http://localhost:8001` 이 열리는지. `docker compose … logs api` 에 `ECONNREFUSED` 가 보이면 llama-server를 `--host 0.0.0.0` 으로 띄웠는지 |
| 데스크톱 화면이 안 떠요 | 앱에 넣은 주소와 `.env`의 `PUBLIC_API_URL` 이 **똑같은지** |
| 컴퓨터 켜기가 실패해요 | `docker images oi-ubuntu` 가 있는지. 없으면 `docker build -t oi-ubuntu:local apps/ubuntu` |
| 답이 너무 느려요 | 첫 대화는 원래 느려요(지시문을 처음 읽느라). `--n-cpu-moe` 숫자를 메모리 부족이 안 나는 선에서 낮춰요 |

더 자세한 내용: [자체 호스팅](SELF-HOSTING.md) · [로컬 모델](LOCAL-MODEL.md) · [오이의 컴퓨터](COMPUTER.md) · [한국 서비스](KOREA.md)
