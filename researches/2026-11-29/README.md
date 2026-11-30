# 2026-11-29 — AI SDK 7 Tool Search · Foundry Copilot Harness · OpenAI Images 2.6 · Baseline 10월

원문: Obsidian `researches/2026-11-29-ai-web-dev-briefing.md` / Notion "AI Web Dev Researches" DB

## 오늘 다룬 예제

1. **Vercel AI SDK 7 — Tool Search** (`01-ai-sdk7-tool-search/`) — `deferLoading` 툴을 `toolSearch`로만 찾게 하고, `stopWhen` 유무에 따라 검색된 툴이 실제로 호출되는지 비교.
   ```bash
   pnpm example researches/2026-11-29/01-ai-sdk7-tool-search/index.ts   # AI_GATEWAY_API_KEY 필요
   ```
2. **Microsoft Foundry Copilot Harness** (`02-foundry-copilot-harness/`) — `azure.yaml` + `SKILL.md`로 스킬 기반 에이전트를 배포하고 `azd ai agent invoke`로 호출. TS가 아니라 azd 설정 예제.
   ```bash
   ./researches/2026-11-29/02-foundry-copilot-harness/run.sh   # azd + Azure 로그인 + MODEL_DEPLOYMENT_NAME 필요
   ```
3. **OpenAI Images 2.6** (`03-openai-images-2-6/`) — `complexity` low/medium/high 비교 + SVG 출력. 결과는 `out/`에 저장(커밋 제외). ⚠️ 모델 ID·`complexity` 키는 발표문 기반 추정치.
   ```bash
   pnpm example researches/2026-11-29/03-openai-images-2-6/complexity-compare.ts   # OPENAI_API_KEY 필요, 과금 발생
   ```
5. **Baseline 10월 다이제스트** (`05-baseline-scroll-animations/`) — `animation-timeline: view()`/`scroll()` 리빌·진행률 바 + 스코프드 커스텀 엘리먼트 레지스트리로 같은 태그 이름 충돌 회피. 빌드 없이 `index.html`을 브라우저로 열면 됨.

> 04번(Chrome Modern Web Guidance 1.0)은 `npx modern-web-guidance@latest install` 후 코딩 에이전트에서 `/modern-web-guidance ...`를 호출하는 도구 사용법이라 별도 예제 폴더를 만들지 않았다. 폴더 번호는 브리핑 주제 순서(AI 1~3, 프론트엔드 4~5)를 따른다.

## 실행 전 체크리스트

- [ ] 루트에서 `pnpm install` — 이번에 `ai`, `zod` 의존성이 추가되어 lockfile 갱신이 필요하다
- [ ] `.env`에 필요한 키 채우기 (`01`은 `AI_GATEWAY_API_KEY`, `03`은 `OPENAI_API_KEY`, `05`는 키 불필요)
- [ ] `03`은 실패하면 공식 레퍼런스에서 모델 ID·파라미터 키를 확인해 교정

## 출처

- https://vercel.com/changelog/ai-sdk-7
- https://devblogs.microsoft.com/foundry/microsoft-copilot-harness-in-foundry/
- https://openai.com/index/introducing-images-2-6/
- https://developer.chrome.com/blog/modern-web-guidance-v1
- https://web.dev/blog/web-platform-10-2026

## 실행 기록

<!-- 실제로 돌려본 뒤 날짜/결과/특이사항을 기록해주세요. -->
