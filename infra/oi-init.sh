#!/bin/sh
# 오이 자체 호스팅 초기 설정: 저장소 루트의 .env를 만들고 비밀 값을 채웁니다.
# 이미 있는 값은 건드리지 않습니다. 사용법: sh infra/oi-init.sh [휴대폰에서 접속할 주소]
#   예) sh infra/oi-init.sh http://192.168.0.10:8080   (집 와이파이, 이 PC의 내부 IP)
#       sh infra/oi-init.sh http://100.64.0.5:8080     (Tailscale 주소: 밖에서도)
#       sh infra/oi-init.sh https://oi.example.kr       (도메인 + HTTPS 자동)
set -eu
cd "$(dirname "$0")/.."
command -v openssl >/dev/null 2>&1 || { echo "openssl이 필요합니다." >&2; exit 1; }

if [ ! -f .env ]; then
  cp .env.example .env
  echo ".env를 만들었습니다."
fi

# set_default KEY VALUE: KEY가 비어 있거나 주석 처리돼 있으면 VALUE로 채웁니다.
set_default() {
  key="$1"; value="$2"
  if grep -Eq "^${key}=.+" .env; then return 0; fi
  tmp=$(mktemp)
  grep -Ev "^#? *${key}=" .env > "$tmp" || true
  printf '%s=%s\n' "$key" "$value" >> "$tmp"
  cat "$tmp" > .env && rm -f "$tmp"
  echo "  ${key} 설정"
}

# set_value KEY VALUE: 항상 VALUE로 바꿉니다.
set_value() {
  tmp=$(mktemp)
  grep -Ev "^#? *$1=" .env > "$tmp" || true
  printf '%s=%s\n' "$1" "$2" >> "$tmp"
  cat "$tmp" > .env && rm -f "$tmp"
  echo "  $1=$2"
}

current_url=$(grep -E '^PUBLIC_API_URL=' .env | tail -n1 | cut -d= -f2- || true)
if [ -n "${1:-}" ]; then
  public_url="$1"
elif [ -n "$current_url" ] && [ "$current_url" != "http://localhost:8787" ]; then
  public_url="$current_url"
else
  public_url="http://localhost:8080"
fi
public_url=$(printf '%s' "$public_url" | sed 's#/*$##')
set_value PUBLIC_API_URL "$public_url"
# compose 스택은 live 모드로 돕니다. 견본 에이전트(sample)는 live에서 못 씁니다.
if grep -Eq '^AGENT_BACKEND=sample' .env; then set_value AGENT_BACKEND model; fi
set_default OI_ACCESS_KEY "$(openssl rand -hex 24)"
set_default TOKEN_ENCRYPTION_KEY "$(openssl rand -base64 32)"
set_default WORKER_TOKEN "$(openssl rand -hex 32)"
set_default SEARXNG_SECRET "$(openssl rand -hex 32)"
set_default COMPUTER_DEPLOYMENT_ID "$(openssl rand -hex 12)"
set_default POSTGRES_PASSWORD "$(openssl rand -hex 16)"
set_default AGENT_BACKEND model
set_default COMPUTER_ENABLED true
if grep -Eq '^COMPUTER_ENABLED=false' .env; then set_value COMPUTER_ENABLED true; fi
case "$public_url" in
  https://*)
    host=$(printf '%s' "$public_url" | sed -E 's#^https://([^/:]+).*#\1#')
    set_default OI_SITE_ADDRESS "$host"
    set_default OI_HTTP_BIND 0.0.0.0
    set_default OI_HTTP_PORT 80
    set_default OI_HTTPS_PORT 443
    ;;
  http://localhost*|http://127.0.0.1*) ;;
  http://*)
    # 내부 IP나 Tailscale 주소를 넣었으면 휴대폰이 접속할 수 있게 모든 네트워크에서 받아요.
    if grep -Eq '^OI_HTTP_BIND=127\.0\.0\.1' .env; then set_value OI_HTTP_BIND 0.0.0.0; fi
    set_default OI_HTTP_BIND 0.0.0.0
    ;;
esac

chmod 600 .env
if ! grep -Eq '^MODEL=.+' .env; then
  cat <<'WARN'

[!] 아직 AI 모델 설정이 없어요. 이대로 실행하면 앱에서 대화를 보낼 때 오류가 나요.
    .env 맨 아래에 예를 들어 이렇게 넣으세요 (PC에서 llama-server를 돌릴 때):
      MODEL=openai/gemma-4
      OPENAI_BASE_URL=http://PC의IP:8001/v1
      OPENAI_API_KEY=llama-server의 --api-key 값
      OPENAI_CHAT_COMPLETIONS=true
WARN
fi
cat <<MSG

다음 단계:
  1. .env에서 MODEL과 모델 키(OPENAI_API_KEY 등)를 넣거나, 로컬 모델 설정을 넣으세요.
     (llama.cpp · Gemma 4: docs/LOCAL-MODEL.md)
  2. 한국 서비스 키(DATA_GO_KR_API_KEY 등)는 .env 또는 앱의 '앱 > 다른 서비스 연결 > 한국 서비스'에서 넣을 수 있어요.
  3. 실행: docker compose --env-file .env -f infra/compose.yaml up --build -d
  4. 접속: ${public_url}
     처음 연 앱에서 가입하세요(비밀번호 → 내 이름 → 비서 이름). 처음 가입한 사람만 쓸 수 있으니
     서버를 켜면 바로 가입해 두세요.
     복구용 키: $(sed -n 's/^OI_ACCESS_KEY=//p' .env | head -n 1)
     (비밀번호를 잊었을 때 로그인 칸에 넣으면 들어가져요. .env의 OI_ACCESS_KEY 줄에 있어요.)
  CopilotKit 계정·키는 필요 없어요.
MSG
