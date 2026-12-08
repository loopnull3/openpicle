# 라즈베리파이에 오이 서버, PC에 AI 모델

라즈베리파이는 24시간 켜 두는 **오이 서버**(앱·대화 저장·우분투 데스크톱·검색)를 맡고,
그래픽카드가 있는 **PC는 AI 모델(llama.cpp + Gemma 4)만** 돌리는 구성이에요.

```
[휴대폰 오이 앱] ──▶ [라즈베리파이: 오이 서버 + 우분투 데스크톱]  ──▶  [PC: llama-server :8001]
                       http://192.168.0.30:8080                     http://192.168.0.20:8001
```

- 대화할 때는 **PC가 켜져 있고 llama-server가 실행 중**이어야 해요. PC가 꺼져 있으면 앱은 열리지만 답을 못 해요.
- 아래 IP는 예시예요. 공유기 관리 화면에서 **파이와 PC 둘 다 IP 고정**(DHCP 예약)을 해 두면 주소가 안 바뀌어요.

## 1. 라즈베리파이 준비

| 항목 | 권장 |
| --- | --- |
| 기기 | Raspberry Pi 5 **8GB** (Pi 4 8GB도 됨, 4GB는 아래 메모리 설정 필수) |
| 저장 장치 | **USB SSD** 권장 (SD카드는 느리고 빨리 닳아요). 32GB 이상 여유 |
| OS | **Ubuntu Server 24.04 LTS 64비트** (Raspberry Pi Imager → Other general-purpose OS → Ubuntu) |

64비트인지 확인: `uname -m` 이 `aarch64` 면 돼요. (32비트 `armv7l` 은 안 돼요.)

**스왑 4GB 만들기** (처음 빌드할 때 메모리가 모자라지 않게)

```sh
sudo fallocate -l 4G /swapfile && sudo chmod 600 /swapfile
sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

**Docker 설치**

```sh
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER     # 로그아웃 후 다시 로그인
docker run --rm hello-world       # "Hello from Docker!" 나오면 성공
```

## 2. PC에서 모델 띄우기

모델 파일 두 개(`gemma-4-26B-A4B-it-qat-UD-Q4_K_XL.gguf`, `mmproj-F16.gguf`)와 llama.cpp 준비는
[로컬 모델 안내](LOCAL-MODEL.md)와 같아요. 다른 점은 **다른 기기(파이)가 접속**한다는 것뿐이에요.

```sh
llama-server -m gemma-4-26B-A4B-it-qat-UD-Q4_K_XL.gguf --mmproj mmproj-F16.gguf --jinja -c 32768 -ngl 99 --n-cpu-moe 16 --alias gemma-4 --host 0.0.0.0 --port 8001 --api-key 내가정한모델비밀번호
```

- `--host 0.0.0.0`: 파이가 접속할 수 있게 해요.
- `--api-key`: 같은 와이파이의 다른 기기가 마음대로 모델을 못 쓰게 막아요. 아무 긴 문자열이나 정하세요.

**Windows 방화벽 열기** (관리자 PowerShell에서 한 번)

```powershell
New-NetFirewallRule -DisplayName "llama-server 8001" -Direction Inbound -Protocol TCP -LocalPort 8001 -Action Allow -Profile Private
```

와이파이가 "공용 네트워크"로 잡혀 있으면 Windows 설정 → 네트워크 → 와이파이 속성에서 **개인 네트워크**로 바꿔 주세요.

**PC 켜면 모델도 자동으로** (선택): 위 명령을 `start-llama.bat` 로 저장하고(첫 줄에 `cd /d llama.cpp폴더`),
`Win+R` → `shell:startup` 폴더에 바로 가기를 넣으면 로그인할 때 자동으로 켜져요.

## 3. 파이에 오이 설치

파이의 IP를 확인하고(`hostname -I`) 설치해요.

```sh
git clone https://github.com/loopnull3/openpicle.git oi
cd oi
git checkout ccr-1020f238-v29810                # main에 합치기 전까지
sh infra/oi-init.sh http://192.168.0.30:8080    # ← 파이 IP
```

마지막에 나오는 **복구용 키**를 적어 두세요(비밀번호를 잊었을 때 써요). 그다음 `nano .env` 로 아래를 넣어요.

```dotenv
MODEL=openai/gemma-4
OPENAI_BASE_URL=http://192.168.0.20:8001/v1     # ← PC IP
OPENAI_API_KEY=내가정한모델비밀번호               # ← llama-server --api-key 값
OPENAI_CHAT_COMPLETIONS=true
MCP_DIRECT_TOOLS=12

# 파이 메모리에 맞게 우분투 데스크톱 크기 줄이기 (8GB: 3g, 4GB: 2g)
COMPUTER_DESKTOP_MEMORY=3g
```

**파이에서 PC 모델이 보이는지 확인**

```sh
curl -H "Authorization: Bearer 내가정한모델비밀번호" http://192.168.0.20:8001/v1/models
```

`gemma-4` 가 들어간 글이 나오면 연결된 거예요. `Connection refused` 나 멈춤이면 PC의 `--host 0.0.0.0`, 방화벽, IP를 확인하세요.

## 4. 실행

```sh
docker compose --env-file .env -f infra/compose.yaml up --build -d
```

- 파이에서는 처음 빌드가 **30분~1시간** 걸려요(웹 앱과 우분투 데스크톱 이미지를 만드느라). 다음부터는 금방 켜져요.
- 진행 상황: `docker compose --env-file .env -f infra/compose.yaml logs -f api`
- 다 되면 같은 와이파이의 PC나 휴대폰 브라우저에서 `http://192.168.0.30:8080` → 가입(비밀번호 → 내 이름 → 비서 이름) → 대화 화면.
- 파이를 재부팅해도 오이는 자동으로 다시 켜져요.

## 5. 휴대폰 앱

[처음부터 끝까지 따라 하기 7번](GETTING-STARTED.md#7-휴대폰-앱-설치)과 같아요. 서버 주소에는 **파이 주소**(`http://192.168.0.30:8080`)를 넣어요.
밖에서 쓰려면 파이에 Tailscale을 설치하고 파이의 `100.x.y.z` 주소로 `oi-init.sh` 를 다시 실행하세요([8번](GETTING-STARTED.md#8-밖에서도-쓰기)).
PC는 집 안에서 파이하고만 통신하니 PC에는 Tailscale이 없어도 돼요.

## 6. 안 될 때

| 증상 | 확인할 것 |
| --- | --- |
| "AI 모델이 연결되지 않았어요" (예전 앱: `Runtime info request failed with status 503`) | `.env`에 `MODEL`과 `OPENAI_API_KEY` 줄이 있는지(`grep -E '^(MODEL\|OPENAI_)' .env`). 고친 뒤 `restart`가 아니라 `up -d`로 다시 실행해야 새 설정을 읽어요 |
| "AI 모델에 연결할 수 없어요" | PC가 켜져 있고 llama-server가 실행 중인지. 3번의 `curl` 확인 |
| `401` / 인증 오류 | `.env`의 `OPENAI_API_KEY` 와 `--api-key` 값이 같은지 |
| 빌드 중 멈추거나 `killed` | 스왑을 만들었는지(`free -h` 에서 Swap 4G). 다시 `up --build -d` 하면 이어서 빌드해요 |
| 컴퓨터 켜기가 느리거나 실패 | `COMPUTER_DESKTOP_MEMORY` 를 줄이기. `docker stats` 로 메모리 확인 |
| 데스크톱 화면이 안 떠요 | 앱에 넣은 주소와 `.env`의 `PUBLIC_API_URL` 이 똑같은지 |
| 답이 느려요 | 속도는 PC 그래픽카드가 정해요. PC 쪽 `--n-cpu-moe` 를 메모리 부족이 안 나는 선에서 낮추세요 |
