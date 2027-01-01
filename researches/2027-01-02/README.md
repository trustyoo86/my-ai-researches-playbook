# 2027-01-02 — AI SDK 코드 모드 · WebMCP 도구 등록 · Motion 15

원문: Obsidian `researches/2027-01-02-ai-web-dev-briefing.md` / Notion "AI Web Dev Researches" DB

## 오늘 다룬 예제

세 폴더 모두 자체 `package.json`이 있다. 외부 AI API를 호출하지 않는다.

1. **AI SDK 코드 모드** (`01-code-mode/`) — 주문 20건을 확인하는 질문을 하나씩 호출, 병렬 호출, 코드 모드로 처리해 모델 호출 수와 입력 크기를 비교한다. 샌드박스가 막는 것과 막지 않는 것도 확인한다.
   ```bash
   sudo apt-get install bubblewrap   # Linux만
   cd researches/2027-01-02/01-code-mode && npm install && npm start
   ```
2. **WebMCP** (`02-webmcp/`) — `index.html`이 장바구니 도구를 등록하고, `agent.ts`가 에이전트처럼 찾아서 실행한다.
   ```bash
   cd researches/2027-01-02/02-webmcp && npm install && npx playwright install chromium && npm start
   ```
3. **Motion 15** (`03-motion15/`) — 같은 화면을 14.14.0과 15.1.0으로 빌드해 Chromium에서 비교한다.
   ```bash
   cd researches/2027-01-02/03-motion15 && npm install && npx playwright install chromium && npm start
   ```

## 실행 전 체크리스트

- [ ] 루트에 새 npm 의존성과 환경 변수 없음. 루트의 `typecheck`는 각 폴더에서 `npm install`을 한 뒤에 통과한다
- [ ] `01`: 모델과 모델이 쓴 코드는 정해 둔 것이다. 토큰 수는 글자 수를 4로 나눈 어림값이다. 샌드박스는 실제로 돈다
- [ ] `02`: Chromium 159의 실험 플래그로 확인했다. Chrome 160에서 바뀌는 `Tool.source`는 확인하지 못했다
- [ ] `03`: 첫 로딩 크기에는 React가 들어 있다. 번들러가 다르면 크기도 달라진다

## 출처

- https://ai-sdk.dev/docs/ai-sdk-core/code-mode
- https://developer.chrome.com/docs/ai/webmcp/updates
- https://developer.chrome.com/docs/ai/webmcp/imperative-api
- https://motion.dev/docs/react-upgrade-guide

## 실행 기록

<!-- 실제로 돌려본 뒤 날짜/결과/특이사항을 기록해주세요.
2027-01-02 (자동 생성 시) — 01: 입력 합계 42,446(하나씩) / 3,932(병렬) / 973(코드 모드) 토큰, 승인 없는 환불은 코드 모드에서도 그대로 실행됨. 02: inputSchema에 맞지 않는 입력도 execute까지 전달됨. 03: 첫 로딩 115.1KB → 105.1KB, layout 코드가 늦으면 첫 이동은 애니메이션 없이 점프.
-->
