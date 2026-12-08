# Claude 연결 (선택)

오이는 집 서버의 로컬 모델(예: Gemma 4)로 돌아가요. 그런데 어려운 코딩, 디버깅, 긴 분석은 작은 모델이 자주 틀려요.
그런 일만 Claude에게 넘길 수 있어요. 연결하지 않으면 지금처럼 로컬 모델만 써요.

| 도구 | 하는 일 | 필요한 것 |
| --- | --- | --- |
| `ask_claude` | 어려운 질문 하나를 Claude API에 묻고 답을 받아요. 비서가 결론만 짧게 전해요. | Claude API 키 |
| `claude_code` | 큰 코딩 작업(프로그램 만들기, 저장소 여러 파일 고치기)을 오이의 우분투 컴퓨터 안에서 Claude Code가 백그라운드로 해요. 끝나면 알림이 와요. | API 키 또는 Claude 구독 토큰, 오이의 컴퓨터(우분투) |
| `claude_code_status` | 돌고 있거나 끝난 Claude Code 작업을 확인해요. | 위와 같음 |

위임 작업(앱을 닫아도 계속되는 일)에서도 `ask_claude`를 쓸 수 있어요.

## 연결하기

앱에서 **앱 탭 > 비서·학습·Claude 설정 > Claude 연결**로 가요.

1. **Claude API 키**: [console.anthropic.com](https://console.anthropic.com)에서 API 키를 만들어 넣어요(`sk-ant-api03-…`).
   저장할 때 키가 맞는지 Anthropic에 한 번 확인하고, 서버 DB에 암호화해서 둬요. 앱에는 앞뒤 몇 글자만 보여요.
   쓴 만큼 요금이 나가요. 콘솔에서 월 사용 한도를 걸어 두세요.
2. **Claude Code 토큰(선택)**: Claude Pro·Max 같은 구독이 있으면, Claude Code가 설치된 PC 터미널에서
   `claude setup-token`을 실행해 나온 토큰(`sk-ant-oat01-…`)을 넣어요. 그러면 Claude Code 작업은 구독으로 돌아요.
   토큰이 없으면 Claude Code도 API 키로 돌아요. 구독 토큰은 Claude Code 전용이라 `ask_claude`에는 API 키가 필요해요.
3. **모델**: Opus 5.5(`claude-opus-5-5`, 기본)가 가장 똑똑하고, Sonnet 5.5(`claude-sonnet-5-5`)가 더 빠르고 싸요.
4. **어려운 일은 알아서 Claude에게 묻기**: 켜면(기본) 비서가 어려운 코딩·분석일 때 스스로 물어봐요.
   끄면 "Claude한테 물어봐", "Claude Code로 만들어 줘"처럼 말할 때만 써요.

앱 대신 서버 `.env`에 넣어도 돼요. 앱에 넣은 값이 먼저예요.

```bash
ANTHROPIC_API_KEY=sk-ant-api03-...        # ask_claude, Claude Code(토큰이 없을 때)
CLAUDE_CODE_OAUTH_TOKEN=sk-ant-oat01-...  # Claude Code를 구독으로
```

`MODEL`이 로컬 모델(`openai/gemma-4` 등)이면 `ANTHROPIC_API_KEY`는 대화 모델을 바꾸지 않고 Claude에게 묻는 데만 쓰여요.

## Claude Code는 어떻게 도나요

- 오이의 컴퓨터가 켜져 있어야 해요: `COMPUTER_ENABLED=true`, `COMPUTER_PROVIDER=ubuntu`(기본).
  인터넷이 막힌 `COMPUTER_PROVIDER=docker`에서는 쓸 수 없어요.
- 우분투 이미지(`apps/ubuntu`)를 빌드할 때 공식 설치 스크립트로 Claude Code를 깔아 둬요.
  빌드할 때 설치하지 못했으면 처음 쓸 때 컴퓨터 안에서 설치해요. 빼려면 `--build-arg INSTALL_CLAUDE_CODE=false`.
- 컴퓨터 명령은 30초 제한이 있어서, 작업은 `/workspace/.oi/claude/<작업 ID>/run.sh`를 `setsid`로 띄워 두고 바로 돌아와요.
  서버가 1분마다 끝났는지 확인하고, 끝나면 대화와 알림에 결과 요약을 보여 줘요.
- 실행 옵션: `claude -p … --output-format json --permission-mode bypassPermissions --max-turns 100`.
  격리된 컴퓨터 안이라 묻지 않고 파일을 고치고 명령을 실행해요. API 키로 돌 때는 작업 하나에
  `--max-budget-usd 10`(10달러) 한도를 걸어요. 구독 토큰일 때는 금액 한도를 걸지 않아요.
- 한 번에 두 개까지 돌아요. 6시간이 지나도 안 끝나면 기다리기를 멈추고 알려요. 컴퓨터가 꺼지면 작업도 멈춰요.
- 결과물은 작업 폴더(기본 `/workspace`, 요청에 따라 `/workspace/my-app` 등)에 남아요. 앱의 파일 화면이나 데스크톱에서 볼 수 있어요.

## 보안과 개인 정보

- Claude에게 보낸 질문과 자료는 Anthropic 서버로 가요. 비서에게는 메일 본문이나 개인 정보는 꼭 필요할 때만 보내라고 일러 뒀어요.
- 키는 서버 DB에 암호화돼 있어요(`TOKEN_ENCRYPTION_KEY`, 없으면 `DATA_DIR/secrets-key`).
- Claude Code 작업을 띄울 때 키를 작업 폴더의 `.env`(권한 600)로 넘기고, 스크립트가 읽자마자 지워요.
  명령 기록에는 키가 남지 않아요. 다만 실행 중인 Claude Code 프로세스 환경에는 키가 있어서,
  같은 컴퓨터에서 도는 다른 명령도 읽을 수 있어요. 사용 한도를 걸어 둔 키를 쓰세요.
- Claude Opus·Sonnet 5.5가 정책상 답을 거절하면, Anthropic이 권하는 다른 모델로 서버에서 바로 다시 시도해요
  (Messages API `fallbacks: "default"`, 베타 `server-side-fallback-2026-07-01`). 그 시도는 그 모델 요금으로 계산돼요.
  그래도 거절되면 비서가 "Claude가 이 요청에는 답하지 않았어요"라고 알려요.

## 학습과의 관계

Claude가 답한 질문과 답은 [학습 데이터](LEARNING.md)에 "Claude 답"으로 쌓여요. 이 데이터로 로컬 모델을 미세조정하면
Claude에게 묻던 종류의 일을 로컬 모델이 조금씩 더 잘하게 만들 수 있어요.
