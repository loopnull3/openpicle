# 오이의 터미널 전용 컴퓨터 (COMPUTER_PROVIDER=docker). 화면이 있는 우분투는 apps/ubuntu를 쓰세요.
FROM node:22.22.0-bookworm-slim

RUN apt-get update \
    && apt-get install -y --no-install-recommends bash python3 git coreutils \
    && rm -rf /var/lib/apt/lists/* \
    && mkdir -p /opt/oi /workspace \
    && chown 1000:1000 /workspace

COPY files.py /opt/oi/files.py
RUN chmod 0555 /opt/oi/files.py
# Legacy paths, kept so existing installs keep working.
RUN ln -s /opt/oi /opt/openfuse && ln -s /opt/oi /opt/openmuse

# 환경 변수는 서버의 격리 검사(PATH, HOME, LANG, NODE_VERSION, YARN_VERSION)에 맞춰 둡니다.
ENV HOME=/workspace LANG=C.UTF-8
WORKDIR /workspace
USER 1000:1000
VOLUME ["/workspace"]
ENTRYPOINT ["/usr/bin/sleep"]
CMD ["infinity"]
