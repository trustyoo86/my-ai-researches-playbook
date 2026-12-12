# 2026-12-12 — Gemini Transcribe 1 결과로 자막 만들기 · TypeScript 7.1 RC 전환 점검

원문: Obsidian `researches/2026-12-12-ai-web-dev-briefing.md` / Notion "AI Web Dev Researches" DB

## 오늘 다룬 예제

1. **전사 결과 후처리** (`01-transcript-captions/`) — Gemini Transcribe 1(12/10)의 단어 단위 타임스탬프를 ① 화자 태그(`<v 진행자>`)가 붙은 WebVTT 자막으로 바꾸고, ② 화자 구분이 요청당 15분까지라는 제한에 맞춰 긴 녹음을 앞뒤 20초 겹침을 둔 조각으로 나누는 계획과 겹침 구간으로 조각 간 화자 번호를 맞추는 방법, ③ 사용자 어휘(custom vocabulary)가 전사에 반영됐는지 확인하는 방법을 보여 준다. API 호출 없이 샘플 데이터로 돈다.
   ```bash
   pnpm example researches/2026-12-12/01-transcript-captions/captions.ts               # 샘플 → out/captions.vtt
   pnpm example researches/2026-12-12/01-transcript-captions/captions.ts my-words.json # 내 결과 파일
   pnpm example researches/2026-12-12/01-transcript-captions/captions.ts --plan 7200   # 2시간 녹음 조각 계획
   pnpm example researches/2026-12-12/01-transcript-captions/captions.ts --request a.mp3   # 요청 본문 형태(전송 안 함)
   ```
2. **TypeScript 7.0/7.1 전환 점검기** (`02-ts71-readiness/`) — `.vue/.svelte/.astro/.mdx` 파일, TS API에 기대는 도구(typescript-eslint, ts-morph 등), 직접 쓰는 컴파일러 API, tsconfig의 낡은 옵션을 찾아 "지금 7.0 가능 / 7.1 대기 / 먼저 고칠 것"으로 나눈다. `fixture/`는 일부러 낡은 설정을 담은 샘플이다.
   ```bash
   pnpm example researches/2026-12-12/02-ts71-readiness/check.ts ../my-app
   pnpm example researches/2026-12-12/02-ts71-readiness/check.ts researches/2026-12-12/02-ts71-readiness/fixture
   ```

## 실행 전 체크리스트

- [ ] 새 npm 의존성 없음
- [ ] `.env.example`에 `TRANSCRIBE_MODEL=` 추가 (선택, `--request` 출력용). 실제 키는 커밋하지 않는다
- [ ] `01`의 응답 필드 이름은 공식 스키마로 확인하지 못했다 — 실제 응답을 한 번 저장해 `normalizeWords()`만 맞추기
- [ ] `01`의 `--request` 필드(`timestamp_granularities`, `diarization_mode`, `custom_vocabulary`)는 개발자 후기 기준 — 공식 문서로 확인
- [ ] `01`의 화자 맞추기(`mapSpeakers`)는 겹침 구간 단어가 같게 나온다는 가정에 기댄다. 겹침을 늘리거나 사람이 확인하는 단계를 두기
- [ ] `02`의 tsconfig 경고(es5 target, moduleResolution node, baseUrl)는 TypeScript 6.0 폐기 예고 내용을 기억으로 옮긴 것 — 6.0 발표문으로 확인
- [ ] `02`의 content mapper 패키지 이름(`@vue/content-mapper`)은 발표문의 예시이며 npm에 아직 없다는 보도가 있다

## 출처

- https://aistudio.google.com/docs/changelog
- https://aistudio.google.com/docs/transcribe
- https://docs.cloud.google.com/gemini/platform/models/gemini/transcribe-1
- https://flaviocopes.com/gemini-transcribe/
- https://dev.to/hex_builder/four-integration-gotchas-in-googles-gemini-transcribe-1-api-timestamps-chunks-and-subtitle-2c5b
- https://devblogs.microsoft.com/typescript/announcing-typescript-7-1-rc/
- https://devopen.io/typescript-7-1-release-date/
- https://marufhasan.dev/blog/typescript-7-1-beta

## 실행 기록

<!-- 실제로 돌려본 뒤 날짜/결과/특이사항을 기록해주세요.
2026-12-12 (자동 생성 시) — 01: 단어 19개 → 자막 4개, 2시간 녹음 9개 조각, 화자 맞추기 {"0":"1","1":"0"}, 어휘 3/4 반영, exit 0. 02: fixture에서 WAIT_71 2건 · ACTION 4건 · INFO 3건.
-->
