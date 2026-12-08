# 오이(Oi) 에이전트의 우분투 컴퓨터: 터미널이 아니라 화면을 보고 마우스·키보드로 조작하는
# 진짜 Ubuntu 24.04 데스크톱(Xfce)입니다. 서버가 docker exec로 Xvfb·Xfce·x11vnc·noVNC를
# 띄우고, 에이전트는 xdotool로 클릭·입력하고 scrot 스크린샷으로 결과를 확인합니다.
FROM ubuntu:24.04

ENV DEBIAN_FRONTEND=noninteractive \
    TZ=Asia/Seoul \
    LANG=ko_KR.UTF-8 \
    LANGUAGE=ko_KR:ko \
    LC_ALL=ko_KR.UTF-8

# 데스크톱, 화면 공유(VNC/noVNC), 입력 자동화, 한국어 글꼴·로캘·입력기, 기본 개발 도구
# 최소화된 기본 이미지는 번역 파일(.mo)을 빼고 설치하므로, 한국어 메뉴를 위해 그 제외 규칙을 지웁니다.
RUN sed -i '/locale/d' /etc/dpkg/dpkg.cfg.d/excludes 2>/dev/null || true; \
    apt-get update \
    && apt-get install -y --no-install-recommends \
        xvfb xfce4 xfce4-terminal xfce4-taskmanager xfce4-screenshooter mousepad ristretto \
        dbus-x11 at-spi2-core x11-utils x11-xserver-utils xdotool scrot xclip \
        elementary-xfce-icon-theme gvfs libglib2.0-bin util-linux \
        x11vnc novnc python3-websockify \
        fonts-noto-cjk fonts-nanum fonts-noto-color-emoji \
        language-pack-ko locales tzdata \
        fcitx5 fcitx5-hangul fcitx5-frontend-gtk3 im-config \
        python3 python3-pip python3-venv nodejs npm git curl wget ca-certificates gnupg \
        sudo nano less unzip zip file jq net-tools procps psmisc iproute2 tini \
    && locale-gen ko_KR.UTF-8 en_US.UTF-8 \
    && ln -snf /usr/share/zoneinfo/$TZ /etc/localtime && echo $TZ > /etc/timezone \
    && rm -rf /var/lib/apt/lists/*

# Firefox(한국어): Ubuntu 24.04의 firefox 패키지는 snap 껍데기라 컨테이너에서 돌지 않으므로
# Mozilla 공식 APT 저장소의 deb를 씁니다. packages.mozilla.org에 접근할 수 없는 빌드 환경에서는
# --build-arg INSTALL_FIREFOX=false로 건너뛸 수 있습니다(나중에 컴퓨터 안에서 설치 가능).
ARG INSTALL_FIREFOX=true
RUN [ "$INSTALL_FIREFOX" != "true" ] || { install -d -m 0755 /etc/apt/keyrings \
    && wget -q https://packages.mozilla.org/apt/repo-signing-key.gpg -O /etc/apt/keyrings/packages.mozilla.org.asc \
    && echo "deb [signed-by=/etc/apt/keyrings/packages.mozilla.org.asc] https://packages.mozilla.org/apt mozilla main" > /etc/apt/sources.list.d/mozilla.list \
    && printf 'Package: *\nPin: origin packages.mozilla.org\nPin-Priority: 1000\n' > /etc/apt/preferences.d/mozilla \
    && apt-get update \
    && apt-get install -y --no-install-recommends firefox firefox-l10n-ko \
    && rm -rf /var/lib/apt/lists/*; }

# 기본 이미지의 ubuntu(uid 1000) 계정을 에이전트용 user 계정으로 바꿉니다.
# 데스크톱 안에서 프로그램을 설치할 수 있도록 비밀번호 없는 sudo를 줍니다.
RUN userdel -r ubuntu 2>/dev/null || true \
    && useradd -m -u 1000 -U -s /bin/bash user \
    && echo 'user ALL=(ALL) NOPASSWD:ALL' > /etc/sudoers.d/user \
    && chmod 0440 /etc/sudoers.d/user \
    && mkdir -p /workspace /opt/oi \
    && chown 1000:1000 /workspace \
    && ln -s /workspace /home/user/작업공간

COPY rootfs/ /
RUN chmod 0755 /usr/local/bin/oi-desktop-init \
    && cp /etc/xdg/xfce4/panel/default.xml /etc/xdg/xfce4/xfconf/xfce-perchannel-xml/xfce4-panel.xml \
    && chmod 0755 /home/user/Desktop/*.desktop \
    && chown -R 1000:1000 /home/user

# 바탕화면 실행 아이콘을 Xfce가 "신뢰하는 실행기"로 표시하도록 체크섬 메타데이터를 미리 써 둡니다.
# (없으면 일반 파일 아이콘으로 보이고 누를 때마다 경고가 뜹니다.)
USER user
RUN cd /home/user && dbus-run-session -- sh -c 'for f in Desktop/*.desktop; do \
      gio set -t string "$f" metadata::xfce-exe-checksum "$(sha256sum "$f" | cut -d" " -f1)"; done' 2>/dev/null \
    && test -s /home/user/.local/share/gvfs-metadata/home

# Claude Code(선택): 앱에서 Claude를 연결하면 큰 코딩 작업을 이 컴퓨터 안에서 Claude Code가 맡아요.
# 공식 설치 스크립트로 ~/.local/bin/claude에 깔아 둡니다. 빌드할 때 claude.ai에 닿지 않으면 건너뛰고,
# 처음 쓸 때 컴퓨터 안에서 설치해요. 아예 빼려면 --build-arg INSTALL_CLAUDE_CODE=false.
ARG INSTALL_CLAUDE_CODE=true
RUN [ "$INSTALL_CLAUDE_CODE" != "true" ] \
    || (cd /tmp && curl -fsSL https://claude.ai/install.sh | bash) \
    || echo "Claude Code 설치를 건너뜀: 처음 쓸 때 설치해요"
ENV PATH=/home/user/.local/bin:$PATH
USER root

# 파일 API 스크립트(/opt/oi/files.py)는 서버가 컴퓨터를 시작할 때마다 써 넣습니다.
WORKDIR /workspace
EXPOSE 6080
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["/usr/local/bin/oi-desktop-init"]
