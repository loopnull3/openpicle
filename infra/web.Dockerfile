# 오이 웹 앱(Expo web 빌드)과 HTTPS 게이트웨이(Caddy). 저장소 루트를 빌드 컨텍스트로 씁니다.
# /api/*, /desktop/* 는 API로, 나머지는 웹 앱으로 보내므로 앱과 API가 한 주소(같은 출처)를 씁니다.
FROM node:22-bookworm-slim AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches ./patches
COPY apps/mobile/package.json apps/mobile/package.json
COPY apps/worker/package.json apps/worker/package.json
RUN pnpm install --frozen-lockfile
COPY tsconfig.json ./
COPY packages ./packages
COPY apps/mobile ./apps/mobile
# "origin": 웹 앱이 자기가 열린 주소를 API 주소로 씁니다. 다른 API 주소를 쓰려면 빌드 인자로 넘기세요.
ARG EXPO_PUBLIC_API_URL=origin
ENV EXPO_PUBLIC_API_URL=${EXPO_PUBLIC_API_URL}
RUN pnpm --dir apps/mobile exec expo export --platform web --output-dir dist/web --clear

FROM caddy:2-alpine
COPY infra/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/apps/mobile/dist/web /srv
