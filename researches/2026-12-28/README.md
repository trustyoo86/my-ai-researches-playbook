# 2026-12-28 — Claude Resumable Messages · Vercel Auto Routing · 텍스트 import와 Vite 8.5 베타

원문: Obsidian `researches/2026-12-28-ai-web-dev-briefing.md` / Notion "AI Web Dev Researches" DB

## 오늘 다룬 예제

1. **끊긴 응답 이어 받기** (`01-resumable-messages/`) — 재개 토큰 처리, `replayed` 델타를 건너뛰는 화면 표시, 턴 전체 출력 상한을 가짜 서버로 확인한다. API 호출 없음.
   ```bash
   pnpm example researches/2026-12-28/01-resumable-messages/resume.ts
   ```
2. **Auto Routing 기록 요약** (`02-auto-routing-report/`) — `providerMetadata.gateway`를 모은 JSONL에서 모델 비중, 판단 없이 처리된 비율, 대화 도중 모델 전환 횟수를 센다. API 호출 없음.
   ```bash
   pnpm example researches/2026-12-28/02-auto-routing-report/report.ts              # fixtures(가상 데이터)
   pnpm example researches/2026-12-28/02-auto-routing-report/report.ts gateway.jsonl
   ```
3. **Vite 텍스트 import 비교** (`03-vite-text-import/`) — `experimental.importAttributes`를 켜고 끈 결과를 개발 서버와 빌드에서 비교한다. 자체 `package.json`이 있다.
   ```bash
   cd researches/2026-12-28/03-vite-text-import && npm install && npm run check
   ```

Bun 1.5의 `bun compile`은 명령 한 줄이라 폴더를 만들지 않았다.

## 실행 전 체크리스트

- [ ] 루트에 새 npm 의존성과 환경 변수 없음
- [ ] `01`: 실제 호출에는 `resumption-2026-10-08` 베타 헤더가 필요하다. TypeScript SDK는 1.25.0부터 지원하며, 루트 `package.json`의 `^0.135.0`으로는 쓸 수 없다
- [ ] `02`: fixtures의 모델 이름과 비율은 만들어 낸 값이다. 실제 성능이나 비용을 뜻하지 않는다
- [ ] `03`: 베타 버전(`8.5.0-beta.0`)에 고정했다. 정식판에서 옵션 이름이 바뀔 수 있다

## 출처

- https://platform.claude.com/docs/en/build-with-claude/resumption
- https://platform.claude.com/docs/en/build-with-claude/resumption-responses
- https://platform.claude.com/docs/en/build-with-claude/resumption-requests
- https://vercel.com/changelog/auto-routing-now-available-on-ai-gateway
- https://vercel.com/docs/ai-gateway/models-and-providers/auto-routing
- https://github.com/tc39/proposal-import-text
- https://github.com/vitejs/vite/blob/v8.5.0-beta.0/packages/vite/CHANGELOG.md
- https://bun.com/blog/bun-v1.5

## 실행 기록

<!-- 실제로 돌려본 뒤 날짜/결과/특이사항을 기록해주세요.
2026-12-28 (자동 생성 시) — 01: 요청 4번으로 완성, 화면 중복 없음. 02: fixtures 15건, 판단 없이 처리 13%. 03: 옵션을 끄면 오류 없이 URL이 들어오고, 켜면 원문이 들어옴.
-->
