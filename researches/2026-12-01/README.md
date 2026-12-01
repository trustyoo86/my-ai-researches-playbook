# 2026-12-01 — Claude 모델 은퇴 감시 · Cloudflare Search for Agents · TypeScript 7.1

원문: Obsidian `researches/2026-12-01-ai-web-dev-briefing.md` / Notion "AI Web Dev Researches" DB

## 오늘 다룬 예제

1. **Models API로 모델 은퇴 감시** (`01-model-lifecycle-check/`) — 코드·설정에서 `claude-*` 모델 ID를 스캔하고, `GET /v1/models`의 `lifecycle`·`retires_at`과 대조해 retired 사용 또는 N일 이내 은퇴 예정이면 exit 1 (CI용). 11/30에 `claude-sonnet-4-5`가 은퇴했고, Opus 4.5는 2027-01-22 은퇴 예정.
   ```bash
   # 키 없이: 11/30 릴리스 노트 기준 fixture + 가짜 앱 설정(sample-app/)으로 동작 확인
   pnpm example researches/2026-12-01/01-model-lifecycle-check/check-models.ts researches/2026-12-01/01-model-lifecycle-check/sample-app --fixture
   # 실제 API로 내 프로젝트 검사 (ANTHROPIC_API_KEY 필요)
   pnpm example researches/2026-12-01/01-model-lifecycle-check/check-models.ts ../my-app --days 60
   ```
2. **Cloudflare Search for Agents 흐름 재현** (`02-search-for-agents/`) — 의존성 없는 로컬 서버(`agent:*` 메타 태그 + `/.well-known/search`가 Markdown 반환, GET `?q=`와 `QUERY` 메서드 지원)와, 메타 태그로 엔드포인트를 발견해 검색하는 에이전트 클라이언트.
   ```bash
   pnpm example researches/2026-12-01/02-search-for-agents/demo.ts                 # 키 불필요
   pnpm example researches/2026-12-01/02-search-for-agents/demo.ts --url https://blog.cloudflare.com --q "workers ai"
   ```

> 03(TypeScript 7.1)은 아직 RC 전이고 새 API 시그니처를 공식 문서로 끝까지 확인하지 못해 실행 예제를 만들지 않았다. 브리핑에 import attributes 스니펫만 실었다.

## 실행 전 체크리스트

- [ ] 루트에서 `pnpm install` (새 의존성 없음 — 두 예제 모두 Node 내장 모듈 + 기존 `dotenv`만 사용)
- [ ] `01`을 실제로 돌릴 때는 `.env`에 `ANTHROPIC_API_KEY`
- [ ] `01`에서 `lifecycle=retired`를 빼고 조회하면 Sonnet 4.5가 "카탈로그에 없음"으로 보이는지 확인
- [ ] `02 --url`로 실제 사이트 응답 서식이 데모와 같은지 비교

## 출처

- https://platform.claude.com/docs/en/release-notes/api
- https://platform.claude.com/docs/en/api/http/beta/models/list
- https://platform.claude.com/docs/en/resources/model-deprecations
- https://blog.cloudflare.com/search-for-agents/ (원문) / https://ppc.land/cloudflare-lets-websites-switch-on-a-search-box-built-for-ai-agents/ (세부 인용)
- https://devblogs.microsoft.com/typescript/announcing-typescript-7-1-beta/

## 실행 기록

<!-- 실제로 돌려본 뒤 날짜/결과/특이사항을 기록해주세요.
2026-12-01 (자동 생성 시) — 01 --fixture: sonnet-4-5 RETIRED, opus-4-5 D-52, exit 1 확인. 02 로컬: GET·QUERY 모두 Markdown 응답 확인. 실제 API/원격 사이트 호출은 안 함.
-->
