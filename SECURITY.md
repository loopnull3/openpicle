# Security policy

## Reporting a vulnerability

Use the repository's **Security → Report a vulnerability** form for private reports. Include the affected commit, reproduction steps using fictional data, and the observed impact. Do not open a public issue containing credentials or a working exploit against someone else's deployment. This alpha has no guaranteed response time.

## Deployment boundary

Oi currently supports one owner per deployment. Live mode uses a shared access key; it is not multi-tenant account authentication. Sample mode binds to loopback and contains fictional data. Use HTTPS and restricted network access for a remote live deployment.

The API holds provider credentials. Google tokens are encrypted at rest; short-lived signed URLs grant file and browser-console access. Protect `.env`, `.oi`, database backups, and browser profiles as private data. A signed URL is a credential until it expires.

The browser worker must remain private and require its own random token. It runs persistent Chromium with application-enforced public-network checks. Playwright disables Chromium's internal sandbox by default; this is not a full desktop VM or a security boundary for hostile tenants. The browser Docker image reduces host access but does not establish kernel-enforced network isolation. See [worker boundaries](apps/worker/README.md).

## Linux computer boundary

The optional computer service runs a **single-owner Docker Linux container**, separate from Chromium. It is disabled by default. The API launches only the fixed Docker CLI with argument arrays; user commands are passed to bash inside the container. It never falls back to a host shell. The API and its Docker connection are trusted infrastructure: protect them from other users and use an image you control.

The container runs as UID/GID 1000 with a read-only root filesystem, all capabilities dropped, no added privileges, and Docker networking set to `none`. It receives no host directory mounts, Docker socket, model keys, Google tokens, or API access key. Limits are 512 MB RAM with no swap, one CPU, 128 processes, and 64 MB of temporary storage. Existing containers and volumes must match this deployment's ownership labels and isolation settings before the service attaches.

A named volume persists `/workspace`. Commands may create, change, or delete its files. The file API stays inside `/workspace`, rejects symlink traversal and special files, and uses atomic text replacement. Text reads/writes are limited to 256 KB; PDF import/export is limited to 10 MB and checks ownership in Oi. File contents and command output remain untrusted input for the agent.

Commands have a 30-second container timeout, a 2-second kill grace, a 35-second Docker-client timeout, and a combined 128 KB output cap. The server records output, status, and exit codes. Stop prevents restart until both Docker stop and the original execution are acknowledged. Failed cleanup retains a safety lock and permits an explicit Stop retry. Interrupted work is recorded with an uncertain outcome and is never automatically replayed.

Docker shares its host kernel and does not provide a full VM or a hostile-tenant guarantee. The persistent volume has no portable per-volume disk quota; provision and monitor Docker storage separately. The browser's public-web checks do not enable networking in the Linux computer. See [computer setup](docs/COMPUTER.md).

### 우분투 데스크톱 (기본, `COMPUTER_PROVIDER=ubuntu`)

각 소유자의 컴퓨터는 내 Docker 엔진에서 도는 Ubuntu 24.04 데스크톱 컨테이너입니다. 위의 Docker 격리 중 일부는 적용되지 않아요: 데스크톱답게 **인터넷이 켜져 있고**, 루트 파일 시스템이 쓰기 가능하며, 안의 `user` 계정은 비밀번호 없는 sudo를 씁니다. 특권 모드·호스트 마운트·Docker 소켓·모델 키·Google 토큰·접속 키는 들어가지 않고, 메모리·CPU·프로세스 수는 제한됩니다. 인터넷은 오이가 검토하지 않는 바깥 경로라서, 프롬프트 주입을 당한 에이전트가 컴퓨터에서 데이터를 보내거나 Firefox로 양식을 제출할 수 있어요(승인은 앱의 메일·일정 도구에만 걸립니다). 화면 스트림은 API가 `/desktop/<토큰>/` 경로로만 중계하고(토큰 12시간, 정지 시 폐기, WebSocket은 허용된 Origin만), VNC 비밀번호는 매번 새로 만듭니다. 스트림 주소는 가진 사람이 조작할 수 있는 비밀로 다루세요. API가 데스크톱을 만들려면 호스트 Docker 소켓이 필요하며, 이는 호스트 root 권한과 같습니다. 전용 VM이나 rootless Docker를 권장합니다. [자체 호스팅 보안](docs/SELF-HOSTING.md#보안)

### MCP 서버

stdio MCP 서버는 API 서버 프로세스와 같은 권한으로 실행되는 **임의의 프로그램**입니다. 믿을 수 있는 패키지만 추가하고, 필요 없으면 `MCP_STDIO=false`로 원격 서버만 허용하세요. 원격 서버의 헤더·OAuth 토큰과 stdio 환경 변수는 암호화해 저장하고 앱에는 이름만 돌려줍니다. 백그라운드 작업은 읽기 전용 MCP 도구만 쓸 수 있고, 대화에서도 쓰기 도구는 사용자 확인을 받도록 지시합니다(지시이며 강제 경계는 아닙니다. 서버를 "읽기 전용"으로 두면 쓰기 도구가 아예 노출되지 않습니다).

### E2B desktop provider (opt-in)

With `COMPUTER_PROVIDER=e2b-desktop`, each owner's computer is a dedicated E2B Desktop VM instead of a Docker container, and the paragraphs above about Docker networking, the read-only root filesystem, capabilities and limits do not apply. Outbound internet access is enabled, the in-VM `user` account has passwordless sudo, and `/workspace` is stored with E2B. Internet access is an egress path that Oi does not review: approval gating covers only the app's own email and calendar tools, so a prompt-injected agent could send data from the computer or submit forms in its browser. The live desktop stream is reachable from the internet and protected only by the VNC password in its URL (8 effective characters); treat that URL as a bearer secret. All listening VM ports are publicly reachable at `https://<port>-<sandboxId>.e2b.app` without application authentication; public traffic is enabled to allow the direct desktop iframe. The sandbox ID appears in the stream hostname and is not an access control. For example, `python3 -m http.server 8000` in `/workspace` exposes workspace files to the internet. Do not leave servers running or put sensitive files in an unauthenticated service. The iframe is sandboxed to block forms, popups and top-level navigation, but VM-controlled content can still display misleading prompts. The E2B API key stays on the API host and is never passed into the VM or to the client. A unique `COMPUTER_DEPLOYMENT_ID` is required, because sandboxes are matched by metadata across the whole E2B team. See [the E2B desktop section](docs/COMPUTER.md#e2b-클라우드-데스크톱-computer_providere2b-desktop-선택).

## External actions

A proposal is bound to the account, reviewed content, and applicable provider version. The server requires a recorded approval before dispatching a send or calendar change. An uncertain network outcome is retained for reconciliation. Cancellation stops later task steps; a provider request already in flight may still finish.

A server-only CopilotKit Intelligence project key is needed for the sample walkthrough. CI uses synthetic keys and mocked Intelligence boundaries. No provider keys, personal data, or third-party logins are needed for CI. CopilotKit Intelligence and any configured model/provider operate under their own terms and data policies. Optional live Jev (`JEV_MODE=live`) sends the user's latest message, agent-written context, and candidate choices to TypeSafe; see [what live mode sends](docs/demos/jev-generative-ui.md#what-live-mode-sends-to-typesafe).
