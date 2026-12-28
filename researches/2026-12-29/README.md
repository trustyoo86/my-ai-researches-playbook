# 2026-12-29 — MCP Events · Claude로 로그인 · startTransition과 INP

원문: Obsidian `researches/2026-12-29-ai-web-dev-briefing.md` / Notion "AI Web Dev Researches" DB

## 오늘 다룬 예제

세 폴더 모두 자체 `package.json`이 있다. 외부 API를 호출하지 않는다.

1. **MCP Events** (`01-mcp-events/`) — 배포 알림을 push로 받다가 끊긴 뒤 저장한 커서에서 이어 받고, 서명된 webhook으로도 받는다. 서버와 클라이언트가 한 파일에 있다.
   ```bash
   cd researches/2026-12-29/01-mcp-events && npm install && npm start
   ```
2. **Claude로 로그인** (`02-sign-in-with-claude/`) — `sign-in.ts`는 콜백 확인, ID 토큰 검증, 계정 연결 규칙이다. `demo.ts`는 가짜 발급자로 정상 4건과 거부할 콜백 7건을 확인한다.
   ```bash
   cd researches/2026-12-29/02-sign-in-with-claude && npm install && npm start
   ```
3. **startTransition과 INP** (`03-transition-inp/`) — 헤드리스 Chromium에서 일반 갱신과 전환의 INP, 메인 스레드 최장 차단 시간을 잰다. 약 1분 걸린다.
   ```bash
   cd researches/2026-12-29/03-transition-inp && npm install && npx playwright install chromium && npm start
   ```

## 실행 전 체크리스트

- [ ] 루트에 새 npm 의존성과 환경 변수 없음. 루트의 `typecheck`는 각 폴더에서 `npm install`을 한 뒤에 통과한다
- [ ] `01`: Events API는 실험 단계라 SDK를 2.6.0에 고정했다. `trustedOrigins`는 로컬 개발용이다
- [ ] `02`: 실제로 쓰려면 Claude Console에서 OAuth 앱을 만들고 `createRemoteJWKSet`과 `tokenRequest`를 연결한다
- [ ] `03`: 숫자는 기기마다 크게 다르다. 다른 무거운 작업을 끄고 돌린다

## 출처

- https://github.com/modelcontextprotocol/typescript-sdk/blob/main/packages/server/CHANGELOG.md
- https://github.com/modelcontextprotocol/typescript-sdk/blob/main/docs/servers/events.md
- https://modelcontextprotocol.io/seps/3415-events-extension
- https://developers.openai.com/plugins/build/mcp-events
- https://platform.claude.com/docs/en/manage-claude/oauth-apps/sign-in-with-claude-flow
- https://platform.claude.com/docs/en/manage-claude/oauth-apps/sign-in-with-claude-scopes-tokens-and-claims
- https://calendar.perfplanet.com/2026/what-starttransition-can-and-cant-do-for-inp/

## 실행 기록

<!-- 실제로 돌려본 뒤 날짜/결과/특이사항을 기록해주세요.
2026-12-29 (자동 생성 시) — 01: 재접속 후 놓친 이벤트 수신, 위조 webhook 401. 02: 전부 기대대로. 03: Chromium 159, CPU 4배 감속, 5회 중앙값에서 렌더 1720→24ms, DOM 2248→128ms(커밋 429ms 차단), 200행 제한 160→96ms.
-->
