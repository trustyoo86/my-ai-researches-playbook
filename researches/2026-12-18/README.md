# 2026-12-18 — 작은 모델 서브에이전트 팬아웃 · GitHub Actions 워크플로 점검 · TypeScript 7.1 정식

원문: Obsidian `researches/2026-12-18-ai-web-dev-briefing.md` / Notion "AI Web Dev Researches" DB

## 오늘 다룬 예제

1. **서브에이전트 팬아웃** (`01-subagent-fanout/`) — Meta Muse Ember 1.1처럼 "반복되는 작은 일"용 모델을 여러 개 병렬로 돌리는 뼈대. 샤드 묶음 → 동시 실행 상한 → 429 지수 백오프 → 앱 쪽 JSON 검증 → 실패분만 재시도 → 그래도 실패하면 큰 모델로 승격 → 비용 비교. API는 호출하지 않는다(가짜 모델). `--request`는 OpenAI 호환 요청 본문만 출력한다.
   ```bash
   pnpm example researches/2026-12-18/01-subagent-fanout/fanout.ts
   pnpm example researches/2026-12-18/01-subagent-fanout/fanout.ts --request
   ```
2. **워크플로 점검** (`02-workflow-audit/`) — Redis 침해(탈취 토큰으로 악성 워크플로 삽입 → CI 시크릿 유출)를 계기로, `.github/workflows`에서 시크릿이 넓게 새는 구조를 찾는다: `toJSON(secrets)`, 시크릿 echo/파일/base64, `pull_request_target` + PR head 체크아웃, permissions 없음/`write-all`, 모든 브랜치 push에서 시크릿 사용, SHA로 고정 안 한 서드파티 액션, environment 없이 쓰는 배포 키. `--demo`는 임시 폴더에 예시 워크플로를 만들어 점검한다(저장소에 위험한 워크플로 파일을 넣지 않기 위해).
   ```bash
   pnpm example researches/2026-12-18/02-workflow-audit/audit.ts --demo
   pnpm example researches/2026-12-18/02-workflow-audit/audit.ts ../내-저장소
   ```

> TypeScript 7.1 정식은 브리핑에서 다루고 별도 예제는 만들지 않았다. 12/12의 `02-ts71-readiness`를 정식 버전 기준으로 다시 돌려 보면 된다.

## 실행 전 체크리스트

- [ ] 새 npm 의존성 없음
- [ ] `01`: 가격(입력 $0.07 / 출력 $0.35 per 1M)·base URL은 공개 자료 기준. 실제 호출 전 Meta Model API 문서로 확인하고, 큰 모델 가격은 자리표시값이다
- [ ] `01`: 실제로 붙일 때 `SUBAGENT_BASE_URL`/`SUBAGENT_MODEL`/`PLANNER_*`를 `.env`에 넣는다(키는 커밋하지 않는다)
- [ ] `02`: 줄 단위 휴리스틱이다. 재사용 워크플로·composite 액션 내부, 조직 기본 토큰 권한, 브랜치 보호는 보지 못한다
- [ ] `02`: `actions/`·`github/` 액션은 SHA 고정 경고에서 뺐다. 팀 정책이 더 엄격하면 `FIRST_PARTY`를 바꾼다

## 출처

- https://dev.meta.ai/resources/blog/build-with-muse-ember-1-1
- https://www.promptfoo.dev/docs/providers/meta/
- https://redis.io/blog/security-incident-redis-development-systems-122026/
- https://www.aikido.dev/blog/redis-github-accounts-compromised
- https://devblogs.microsoft.com/typescript/announcing-typescript-7-1/

## 실행 기록

<!-- 실제로 돌려본 뒤 날짜/결과/특이사항을 기록해주세요.
2026-12-18 (자동 생성 시) — 01: 200항목/샤드 25, 1차 실패 24 → 재시도 후 3 → 큰 모델 승격 후 0, 429 백오프 5회, 비용 $0.0114 (전부 큰 모델 ≈ $0.30). 02 --demo: 워크플로 2개, DENY 4 · WARN 3 · INFO 1 (release.yml은 경고 없음).
-->
