# 2026-12-09 — Nano Banana 3 레이어 SVG 후처리 · Workflow SDK 공유 rate limit · Interop 2027

원문: Obsidian `researches/2026-12-09-ai-web-dev-briefing.md` / Notion "AI Web Dev Researches" DB

## 오늘 다룬 예제

1. **레이어 SVG 후처리** (`01-layered-svg-tools/`) — 레이어가 나뉘고 텍스트가 살아 있는 SVG(Nano Banana 3가 API로 내주는 형식)를 레이어별 SVG로 나누고, `<text id>`를 바꾸고(번역·A/B), 브랜드 색으로 일괄 교체한다. `--generate`는 Gemini API로 SVG를 직접 요청한다(선택).
   ```bash
   pnpm example researches/2026-12-09/01-layered-svg-tools/layers.ts researches/2026-12-09/01-layered-svg-tools/sample.svg --text "headline=연말 세일 50%" --recolor "#e11d48=#2563eb"
   GEMINI_API_KEY=... pnpm example researches/2026-12-09/01-layered-svg-tools/layers.ts --generate "minimal coffee pop-up poster, headline 'Winter Brew'"
   ```
2. **공유 rate limit 시뮬레이션** (`02-shared-rate-limit/`) — run 200개가 동시에 시작할 때 "제한 없음 / run별 제한 / 공유 키 + 균등 간격(Workflow SDK `experimental_rateLimit`과 같은 동작)"을 비교해 업스트림 429 횟수와 완료 시간을 보여 준다.
   ```bash
   pnpm example researches/2026-12-09/02-shared-rate-limit/simulate.ts
   RUNS=1000 CALLS=1 pnpm example researches/2026-12-09/02-shared-rate-limit/simulate.ts
   ```

> 03(Interop 2027)은 폴더를 만들지 않았다. 선정 결과가 아직 나오지 않았고(12/17 이전 발표 예정), 후보 기능은 브라우저별 지원이 달라 브리핑 스니펫으로 충분하다.

## 실행 전 체크리스트

- [ ] 새 npm 의존성 없음
- [ ] `01`: sample.svg는 "레이어 = 최상위 `<g id>`, 텍스트 = `<text id>`"를 가정한 예시다. 실제 Nano Banana 3 SVG를 받아 구조를 확인하고 `findLayers()`를 맞춘다
- [ ] `01 --generate`: 엔드포인트·필드 이름은 보도 예시 기준(확인 안 됨). 공식 문서로 맞추고, 유료 티어 전용 모델이다
- [ ] `02`: 시뮬레이션일 뿐이다. 실제 적용은 `workflow` 5.8.0 이상 + Vercel/Local/Postgres World

## 출처

- https://alphasignal.ai/news/google-s-nano-banana-3-brings-8k-upscaling-and-editable-svg-layers
- https://www.datastudios.org/post/google-nano-banana-3-layer-editing-api-0-034-per-image
- https://vercel.com/changelog/workflow-sdk-adds-durable-rate-limits
- https://workflow-sdk.dev/docs/foundations/rate-limits
- https://workflow-sdk.dev/docs/api-reference/workflow/rate-limit
- https://webkit.org/blog/ (Interop 2027 제안 모집)

## 실행 기록

<!-- 실제로 돌려본 뒤 날짜/결과/특이사항을 기록해주세요.
2026-12-09 (자동 생성 시) — 01: sample.svg에서 레이어 3개·텍스트 3개 검출, 텍스트·색 교체 확인. --generate는 실행 안 함. 02: A·B 429 540회, C 0회(완료 10분).
-->
