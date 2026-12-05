# 2026-12-05 — Gemini mid-conversation system_input · AI SDK 7.1 experimental_decide · TypeScript 7.1 RC

원문: Obsidian `researches/2026-12-05-ai-web-dev-briefing.md` / Notion "AI Web Dev Researches" DB

## 오늘 다룬 예제

1. **system_input 요청 만들기 + 사전 검사** (`01-gemini-system-input/`) — 2턴 대화에서 turn2에 "배포 동결" 규칙과 `removed_tools: ["rollout"]`을 system_input으로 덧붙이는 요청 본문을 만들고, 보도된 400 조건(턴당 2개, 뒤에 user_input 없음, 빈 텍스트, 텍스트 아닌 내용)과 캐시를 깨는 실수(top-level system_instruction·tools 변경, previous_interaction_id 누락)를 로컬에서 잡는다. 네트워크 호출 없음.
   ```bash
   pnpm example researches/2026-12-05/01-gemini-system-input/turns.ts         # 정상 → exit 0
   pnpm example researches/2026-12-05/01-gemini-system-input/turns.ts --bad   # 실수 6건 → exit 1
   ```
2. **experimental_decide로 문의 분류·라우팅** (`02-ai-sdk-decide/`) — 한 번의 호출로 부서(choice)·심각도(score)·환불 요청(boolean)을 받고, 확신도가 낮으면 사람 검토 큐로 보낸다.
   ```bash
   pnpm example researches/2026-12-05/02-ai-sdk-decide/triage.ts --dry-run   # 키 불필요
   pnpm example researches/2026-12-05/02-ai-sdk-decide/triage.ts             # AI_GATEWAY_API_KEY 필요
   ```

> 03(TypeScript 7.1 RC)은 폴더를 만들지 않았다. 새 API(`typescript/sync` 등)와 wasm 패키지의 호출 시그니처를 공식 문서로 끝까지 확인하지 못했고, 지금 레포는 TypeScript 5.x 기준이다. 브리핑에 설치·설정 스니펫만 실었다.

## 실행 전 체크리스트

- [ ] 루트에서 `pnpm install` (새 의존성 없음)
- [ ] `02` 실제 실행 전: `pnpm up ai`로 `experimental_decide`가 들어 있는 버전인지 확인 (experimental — 패치에서도 바뀔 수 있음)
- [ ] `02`의 `readAnswer()`를 실제 응답 필드(value·probability 등)에 맞춘다
- [ ] `01`을 실제 API로 옮길 때 Interactions API(v1beta) 레퍼런스로 필드 이름을 확인한다

## 출처

- https://blog.google/innovation-and-ai/technology/developers-tools/gemini-api-mid-conversation-updates/
- https://news.sulat.com/2026/12/04/gemini-mid-conversation-instructions/
- https://vercel.com/blog/ai-sdk-7-1
- https://ai-sdk.dev/docs/ai-sdk-core/decisions
- https://devblogs.microsoft.com/typescript/announcing-typescript-7-1-rc/

## 실행 기록

<!-- 실제로 돌려본 뒤 날짜/결과/특이사항을 기록해주세요.
2026-12-05 (자동 생성 시) — 01: 정상 exit 0, --bad 6건 exit 1. 02: --dry-run만 실행(ai 패키지를 스텁으로 바꿔 라우팅 규칙 확인). 실제 API 호출은 안 함.
-->
