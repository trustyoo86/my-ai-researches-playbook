# 2026-12-13 — GPT-6.3 Astra persistent 모드 감독 · CSS Wrapped 2026 점진적 향상

원문: Obsidian `researches/2026-12-13-ai-web-dev-briefing.md` / Notion "AI Web Dev Researches" DB

## 오늘 다룬 예제

1. **하루짜리 작업 감독기** (`01-persistent-job-guard/`) — GPT-6.3 Astra의 persistent reasoning(Responses API 베타)을 맡길 때 필요한 것 세 가지: ① 요청 형태와 lint(`background: true`, `clock` 도구, `deadline: "24h"`, effort 비움, 내 작업 ID), ② 입력 272K 토큰 구간 요금을 반영한 비용 추정, ③ 백그라운드 응답을 30분마다 조회하며 예산·시간·진행 정체를 보고 취소를 결정하는 감독 루프. 가짜 상태 스트림 3개(정상 완료 / 비용 폭주 / 진행 정체)로 돈다. API는 부르지 않는다.
   ```bash
   pnpm example researches/2026-12-13/01-persistent-job-guard/guard.ts
   pnpm example researches/2026-12-13/01-persistent-job-guard/guard.ts --request   # 요청 본문만 출력(전송 안 함)
   ```
2. **CSS Wrapped 2026 점진적 향상 페이지** (`02-css-wrapped-progressive/index.html`) — `contrast-color()`(모든 최신 브라우저), `focusgroup`(미지원 시 JS roving tabindex 대체), Gap decorations(`row-rule`/`column-rule`, 미지원 시 border 대체), `text-fit`(값 후보를 탐지, 미지원 시 `clamp()`)을 지원 표와 함께 보여 준다.
   ```bash
   npx serve researches/2026-12-13/02-css-wrapped-progressive
   ```

## 실행 전 체크리스트

- [ ] 새 npm 의존성 없음
- [ ] `.env.example`에 `PERSISTENT_MODEL=` 추가 (선택, `--request` 출력용). 실제 키는 커밋하지 않는다
- [ ] `01`의 비용은 추정치다: 272K 초과 구간 출력 단가와 persistent 모드 자체 과금은 공개된 값을 찾지 못해 $40로 계산했다
- [ ] `01`의 비용 폭주 시나리오는 한도 $40를 넘긴 $53에서 멈춘다 — 조회 간격(30분)만큼 늦게 잡힌다는 뜻. 실제로는 간격을 줄이거나 웹훅을 쓰기
- [ ] `01`의 상태 스냅샷 필드(누적 토큰·호출 수)는 가정이다. 실제 응답 객체의 usage 필드에 맞춰 바꾸기
- [ ] `02`의 `text-fit` 값 문법은 확인하지 못해 후보를 차례로 시험한다. `focusgroup` 탐지는 CSS Wrapped 권장 방식(`'focusGroup' in HTMLElement.prototype`)
- [ ] 브라우저 렌더링은 자동 검증하지 못했다(샌드박스에 브라우저 없음) — 스크립트 구문과 대비 계산만 확인

## 출처

- https://developers.openai.com/api/docs/guides/persistent-reasoning
- https://llm-stats.com/blog/research/gpt-6-3-astra-launch
- https://flaviocopes.com/gpt-6-3-astra/
- https://dev.to/madebybrain/gpt-63-astra-cost-per-task-matters-more-than-the-price-list-38g1
- https://chrome.dev/css-wrapped-2026/
- https://appdevelopermagazine.com/css-wrapped-2026-highlights-33-features/
- https://css-tricks.com/css-gap-decorations-now-available/

## 실행 기록

<!-- 실제로 돌려본 뒤 날짜/결과/특이사항을 기록해주세요.
2026-12-13 (자동 생성 시) — 01: 기본 요청 lint 통과, 나쁜 예 5건 검출, 시나리오 3/3 기대대로(완료 5.0h ≈$14.71 / 예산 초과 취소 3.0h ≈$53.49 / 정체 취소 4.5h), exit 0. 02: 인라인 스크립트 node --check 통과, 대비 계산 확인, 브라우저 렌더링은 미확인.
-->
