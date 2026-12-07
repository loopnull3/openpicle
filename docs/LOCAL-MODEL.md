# 로컬 모델로 쓰기 (llama.cpp + Gemma 4)

오이는 OpenAI 호환 서버라면 어떤 로컬 모델이든 붙일 수 있어요. 여기서는 **Gemma 4 26B A4B (GGUF)** 를
**llama.cpp `llama-server`** 로 띄워서 쓰는 방법을 설명합니다. 대화·위임 작업·MCP·한국 서비스 도구는 물론,
모델이 우분투 데스크톱 스크린샷을 **이미지로** 보고 조작(`use_desktop`)할 수 있어요.

## 1. 준비물

| 항목 | 설명 |
| --- | --- |
| 모델 | `gemma-4-26B-A4B-it-qat-UD-Q4_K_XL.gguf` |
| 비전 프로젝터 | 같은 GGUF 저장소의 `mmproj-…gguf` (F16 권장). **없으면 스크린샷을 못 봐요.** |
| llama.cpp | **최신 버전.** Gemma 4 전용 도구 호출 파서가 들어간 빌드여야 해요. 예전 빌드면 도구 호출이 깨져요. |
| 메모리 | 모델 파일이 GPU 메모리(GTX 1080 Ti 11GB)보다 커서, 전문가(MoE) 가중치 일부를 CPU 메모리에 둡니다. 시스템 RAM 32GB 이상 권장. |

26B A4B는 전체 260억 파라미터 중 토큰마다 약 40억만 쓰는 MoE 모델이에요. 그래서 전문가 가중치를 CPU에 두어도 속도가 크게 떨어지지 않아요.

## 2. llama-server 실행

오이 웹 게이트웨이가 기본으로 8080 포트를 쓰므로 llama-server는 **8001** 처럼 다른 포트로 띄우세요.

```sh
llama-server \
  -m gemma-4-26B-A4B-it-qat-UD-Q4_K_XL.gguf \
  --mmproj mmproj-F16.gguf \
  --jinja \
  -c 32768 \
  -ngl 99 --n-cpu-moe 16 \
  --alias gemma-4 \
  --host 0.0.0.0 --port 8001
```

| 옵션 | 뜻 |
| --- | --- |
| `--mmproj` | 비전 프로젝터. 스크린샷·이미지를 보려면 필수 |
| `--jinja` | 모델의 채팅 템플릿으로 도구 호출 처리 (최신 빌드는 기본값) |
| `-c 32768` | 컨텍스트. 오이의 지시문과 도구 설명만 해도 수천 토큰이라 16k 이상, 데스크톱 조작은 32k 권장 |
| `-ngl 99 --n-cpu-moe 16` | 모든 층을 GPU에 올리되, 앞쪽 16개 층의 전문가 가중치는 CPU에. **GPU 메모리 부족(out of memory)이면 숫자를 올리고, GPU 메모리가 남으면 내리세요.** 전부 CPU에 두려면 `--cpu-moe` |
| `--alias gemma-4` | 오이의 `MODEL=openai/gemma-4`와 이름을 맞춤 (llama-server는 모델이 하나라 이름이 달라도 동작) |
| `--host 0.0.0.0` | Docker 안의 오이가 접근할 수 있게 |

확인:

```sh
curl http://localhost:8001/v1/models
```

## 3. 오이 설정 (`.env`)

```dotenv
MODEL=openai/gemma-4
OPENAI_BASE_URL=http://host.docker.internal:8001/v1
OPENAI_API_KEY=local
OPENAI_CHAT_COMPLETIONS=true

# 선택: 로컬 모델이 덜 헷갈리고 프롬프트가 짧아지도록 MCP 도구를 직접 노출하는 수를 줄이기
MCP_DIRECT_TOOLS=12
# 선택: 요청에 이미지로 남길 최근 스크린샷 수 (기본 3, 0 = 전부)
OPENAI_KEEP_IMAGES=3
```

- compose의 `api` 서비스에는 `host.docker.internal`이 이 PC(호스트)를 가리키도록 설정돼 있어요.
- llama-server가 **다른 PC**에 있으면 `OPENAI_BASE_URL=http://그PC의IP:8001/v1`로 넣고, llama-server에 `--api-key 비밀값`을 붙인 뒤 `OPENAI_API_KEY`에 같은 값을 넣으세요. 라즈베리파이 서버 + PC 모델 구성은 [RASPBERRY-PI.md](RASPBERRY-PI.md).

바꾼 뒤 다시 띄우기:

```sh
docker compose --env-file .env -f infra/compose.yaml up -d
```

## 4. 시험해 보기

1. 앱에서 "안녕, 오늘 날짜 알려줘" → 한국어로 답하면 연결 성공.
2. "부산 날씨 알려줘" → `kr__…` 도구 호출 (기상청 키가 있을 때).
3. 앱 → **오이의 컴퓨터 → 컴퓨터 켜기** 후 "데스크톱 스크린샷 찍고 화면에 뭐가 있는지 말해줘" → 바탕화면 아이콘(Firefox, 정부24 등)을 말하면 이미지 전달 성공.

## 스크린샷이 모델에 전달되는 방식

`OPENAI_CHAT_COMPLETIONS=true`일 때 오이는 도구 결과의 스크린샷을 `image_url` 파트로 보내고, llama-server는 그 이미지를 도구 응답 안에 넣어 모델에 보여 줘요.

| 설정 | 동작 |
| --- | --- |
| `OPENAI_TOOL_IMAGES=inline` (기본) | 스크린샷을 이미지로 전달 |
| `OPENAI_TOOL_IMAGES=none` | 이미지를 빼고 "생략" 메모만 (글만 읽는 모델용. 데스크톱 조작은 사실상 불가) |
| `OPENAI_KEEP_IMAGES=3` (기본) | 최근 3장만 이미지로 남기고 이전 것은 메모로 바꿔 컨텍스트를 아낌. `0`이면 전부 유지 |

## 문제 해결

| 증상 | 해결 |
| --- | --- |
| `image input is not supported - hint: … mmproj` | llama-server에 `--mmproj`를 빠뜨림 |
| `CUDA error: out of memory` | `--n-cpu-moe` 숫자를 올리거나 `-c`를 줄이기 |
| 도구를 안 부르고 글로만 "호출하겠습니다"라고 함 | llama.cpp를 최신으로. `--jinja` 확인. 도구가 너무 많으면 `MCP_DIRECT_TOOLS`를 줄이기 |
| 같은 도구 호출·문장을 계속 반복 | Gemma 4 템플릿의 알려진 문제(이전 생각 과정이 다시 들어가는 경우). 오이는 이전 생각 과정을 다시 보내지 않지만, 반복되면 llama.cpp와 GGUF를 최신으로 받으세요 |
| 오이 로그에 `ECONNREFUSED host.docker.internal:8001` | llama-server를 `--host 0.0.0.0`으로 띄웠는지, 방화벽이 막지 않는지 |
| 답이 너무 느림 | 첫 요청은 지시문·도구 설명(수천 토큰)을 처리하느라 느려요. 이후에는 llama.cpp가 앞부분을 캐시해서 빨라져요. `--n-cpu-moe`를 가능한 한 낮추세요 |

## Ollama를 쓴다면

Ollama는 따로 받은 `mmproj` 파일을 함께 불러오지 못해서 이 GGUF로는 이미지를 볼 수 없어요. 스크린샷까지 쓰려면 llama.cpp를 권장해요. 그래도 Ollama를 쓰려면 [자체 호스팅 문서](SELF-HOSTING.md#로컬-모델-ollama)를 보세요.
