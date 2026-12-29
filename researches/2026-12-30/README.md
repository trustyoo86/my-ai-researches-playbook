# 2026-12-30 — Claude API OpenTelemetry 추적 · OpenAI 에이전트 결과 검사 · Next.js webpack 종료

원문: Obsidian `researches/2026-12-30-ai-web-dev-briefing.md` / Notion "AI Web Dev Researches" DB

## 오늘 다룬 예제

세 폴더 모두 자체 `package.json`이 있다. 외부 AI API를 호출하지 않는다.

1. **Claude OpenTelemetry 추적** (`01-claude-otel/`) — 도구를 쓰는 요청 하나가 어떤 span으로 남는지, 토큰을 어떻게 더해야 하는지, 고객 문장이 span에 들어가는지 확인한다.
   ```bash
   cd researches/2026-12-30/01-claude-otel && npm install && npm start
   ```
2. **OpenAI Agents API outcome** (`02-agent-outcome/`) — 별도 평가자가 결과를 검사하는 세션을 처리한다. 수정 후 통과, 횟수 소진, 평가 실패, 연결 끊김 네 가지를 가짜 서버로 돌린다.
   ```bash
   cd researches/2026-12-30/02-agent-outcome && npm install && npm start
   ```
3. **Next.js webpack 종료 대비** (`03-webpack-exit/`) — `compare`는 같은 앱을 webpack과 Turbopack으로 빌드해 HTML을 비교한다. `scan`은 내 프로젝트에서 webpack에 기대는 곳을 찾는다.
   ```bash
   cd researches/2026-12-30/03-webpack-exit && npm install && npm run compare
   npm run scan -- ~/workspace/my-next-app
   ```

## 실행 전 체크리스트

- [ ] 루트에 새 npm 의존성과 환경 변수 없음. 루트의 `typecheck`는 각 폴더에서 `npm install`을 한 뒤에 통과한다
- [ ] `01`: Node.js 22.15 이상. API 쪽 span은 흉내 낸 것이다. 실제로 받으려면 Claude Console에서 목적지를 추가한다
- [ ] `02`: Agents API는 공개 베타다. 실제로 돌리면 에이전트와 평가자 모두 토큰을 쓴다
- [ ] `03`: `scan`은 정적 검색이라 설정을 감싸는 패키지가 넣는 webpack 설정은 놓칠 수 있다

## 출처

- https://platform.claude.com/docs/en/manage-claude/opentelemetry
- https://platform.claude.com/docs/en/api/opentelemetry/spans
- https://developers.openai.com/api/docs/guides/agents-api/sessions/outcomes
- https://nextjs.org/blog/deprecating-webpack-support-as-nextjs-moves-to-turbopack
- https://nextjs.org/docs/app/guides/migrating/turbopack

## 실행 기록

<!-- 실제로 돌려본 뒤 날짜/결과/특이사항을 기록해주세요.
2026-12-30 (자동 생성 시) — 01: 단순 합산 6000, 규칙대로 2000. 기본 모드에서는 고객 문장이 span에 없음. 02: 네 시나리오 모두 기대대로. 03: Next.js 16.5.3에서 webpack 설정만 있으면 빌드 실패, JSON.stringify를 남기면 빌드는 되지만 값에 따옴표가 추가됨.
-->
