# 오이 API 서버 (+ 백그라운드 작업 처리기). 저장소 루트를 빌드 컨텍스트로 씁니다.
#   docker build -f infra/api.Dockerfile -t oi-api:local .
FROM node:22-bookworm-slim AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches ./patches
COPY apps/mobile/package.json apps/mobile/package.json
COPY apps/worker/package.json apps/worker/package.json
# 서버에는 루트 패키지만 필요합니다 (모바일 앱 의존성은 web 이미지에서 설치).
RUN pnpm install --frozen-lockfile --filter oi
COPY tsconfig.json tsconfig.build.json ./
COPY apps/server ./apps/server
COPY apps/computer/files.py ./apps/computer/files.py
COPY packages ./packages
RUN pnpm build:server \
    && rm -rf node_modules \
    && CI=true pnpm install --frozen-lockfile --prod --filter oi

FROM node:22-bookworm-slim
WORKDIR /app
# docker CLI: 에이전트의 우분투 데스크톱 컨테이너를 만들고 조작합니다 (호스트 Docker 엔진 사용).
COPY --from=docker:27-cli /usr/local/bin/docker /usr/local/bin/docker
# uv/uvx: Python으로 된 MCP 서버(예: uvx mcp-server-fetch)를 실행합니다. npx는 Node에 포함.
COPY --from=ghcr.io/astral-sh/uv:0.8 /uv /uvx /usr/local/bin/
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates git python3 tini tzdata \
    && rm -rf /var/lib/apt/lists/*
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/apps/computer/files.py ./apps/computer/files.py
ENV NODE_ENV=production TZ=Asia/Seoul HOST=0.0.0.0 PORT=8787 DATA_DIR=/data
VOLUME ["/data"]
EXPOSE 8787
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "dist/apps/server/src/index.js"]
