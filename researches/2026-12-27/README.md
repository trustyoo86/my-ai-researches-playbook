# 2026-12-27 — Claude 5.6 마이그레이션 · AI Gateway 배치 · Node.js 26 JSON.parse 취약점

원문: Obsidian `researches/2026-12-27-ai-web-dev-briefing.md` / Notion "AI Web Dev Researches" DB

## 오늘 다룬 예제

1. **Claude 5.6 요청 사전 점검** (`01-claude56-preflight/`) — 5.5에서 되던 요청 중 5.6에서 400이 나는 항목(between_tools, 샘플링 파라미터, 강제 tool_choice, prefill, MCP 서버 이름, `nullable`)을 보내기 전에 찾는다. API 호출 없음.
   ```bash
   pnpm example researches/2026-12-27/01-claude56-preflight/preflight.ts
   pnpm example researches/2026-12-27/01-claude56-preflight/preflight.ts my-request.json
   ```
2. **AI Gateway 배치 계획기** (`02-gateway-batch-planner/`) — 모델별 분리, 1,000건·4.5MB 한도에 맞춘 분할, 내용 기반 멱등 키, 순서가 섞인 결과 맞추기를 시뮬레이션한다. API 호출 없음.
   ```bash
   pnpm example researches/2026-12-27/02-gateway-batch-planner/plan.ts
   ```
3. **Node.js 26 버전 고정 점검** (`03-node26-json-parse-scan/`) — Dockerfile, `.nvmrc`, `.node-version`, YAML의 `node-version`에서 CVE-2026-143945에 취약한 고정을 찾는다.
   ```bash
   pnpm example researches/2026-12-27/03-node26-json-parse-scan/scan.ts          # fixtures
   pnpm example researches/2026-12-27/03-node26-json-parse-scan/scan.ts ~/workspace/my-app
   ```

## 실행 전 체크리스트

- [ ] 새 npm 의존성과 환경 변수 없음
- [ ] `01`: 공식 문서의 규칙 일부만 담았다. 통과해도 400이 날 수 있다
- [ ] `02`: 실제 제출은 `ai` 7.0.108 이상의 `experimental_startBatch`를 쓴다(이름이 바뀔 수 있음)
- [ ] `03`: 정적 검색이다. 실행 중인 서버는 `node --version`으로 확인한다

## 출처

- https://platform.claude.com/docs/en/models/opus-5-6/whats-new-opus-5-6
- https://platform.claude.com/docs/en/models/sonnet-5-6/migration-guide
- https://platform.claude.com/docs/en/build-with-claude/structured-outputs/troubleshooting
- https://vercel.com/changelog/batch-processing-now-available-on-ai-gateway
- https://vercel.com/docs/ai-gateway/models-and-providers/batch-processing
- https://nodejs.org/en/blog/vulnerability/december-2026-json-parse-vulnerability

## 실행 기록

<!-- 실제로 돌려본 뒤 날짜/결과/특이사항을 기록해주세요.
2026-12-27 (자동 생성 시) — 01: 옛 요청 5건 검출, 고친 요청 0건. 02: 2,700건 → 배치 4개, 완료 980 · 재전송 10 · 확인 10. 03: fixtures에서 취약 1곳.
-->
