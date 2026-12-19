# 2026-12-19 — 음성 모델 위임 릴레이 · Gemini Helium 사고 수준 · Chrome 161 Beta

원문: Obsidian `researches/2026-12-19-ai-web-dev-briefing.md` / Notion "AI Web Dev Researches" DB

## 오늘 다룬 예제

1. **음성 위임 릴레이** (`01-voice-delegation-relay/`) — Meta Muse Realtime Voice의 "클라이언트 측 위임" 구조(음성 모델은 대화를 이어 가고, 조회·행동은 내 에이전트가 처리)를 서버 릴레이 관점에서 시뮬레이션한다. 브라우저에는 오디오·자막만 보내고, 위임마다 id로 결과를 짝짓고, 시간 제한·취소·허용 목록을 적용한다. API 호출 없음. `--session`은 세션 설정 예시만 출력한다.
   ```bash
   pnpm example researches/2026-12-19/01-voice-delegation-relay/relay.ts
   pnpm example researches/2026-12-19/01-voice-delegation-relay/relay.ts --session
   ```
2. **Chrome 161 Beta 미리 보기** (`02-chrome161-beta/index.html`) — 여러 색 `color-mix()`, 표준 `line-clamp`, `startViewTransition({ shadowRoots })`를 지원 감지 + 대체 경로와 함께 보여 준다. 아무 브라우저에서 열어도 동작한다.
   ```bash
   npx serve researches/2026-12-19/02-chrome161-beta   # 또는 index.html을 브라우저로 직접 열기
   ```

> Gemini Helium(사고 수준 5단계, 모델 ID에서 세대 숫자 삭제)은 브리핑의 스니펫으로 다뤘다.

## 실행 전 체크리스트

- [ ] 새 npm 의존성 없음
- [ ] `01`: 이벤트 이름(`delegation.requested` 등)·세션 필드는 설명용 가정이다. 실제 연결 전 dev.meta.ai/docs/muse-realtime-voice로 맞춘다
- [ ] `01`: 실제 연결 시 `MODEL_API_KEY`는 서버에만 둔다(브라우저 번들·localStorage 금지). `.env`의 `VOICE_MODEL`은 선택
- [ ] `02`: `shadowRoots` 옵션은 Chrome 161 Beta 이상에서만 의미가 있다. 미지원 브라우저에서 옵션 키가 무시되는지(예외 없이) 직접 확인한다
- [ ] `02`: 헤드리스 브라우저가 없어 렌더링은 확인하지 못했다(JS 구문만 검사)

## 출처

- https://dev.meta.ai/resources/blog/introducing-muse-realtime-voice
- https://dev.meta.ai/docs/muse-realtime-voice
- https://aistudio.google.com/docs/whats-new-gemini-helium
- https://docs.cloud.google.com/gemini/platform/models/guides/gemini-helium
- https://chromestatus.com/release-notes/161

## 실행 기록

<!-- 실제로 돌려본 뒤 날짜/결과/특이사항을 기록해주세요.
2026-12-19 (자동 생성 시) — 01: 위임 5건 → 결과 4건(d2 ok, d1 ok, d3 refused, d4 timeout), d5 취소 결과 버림, 브라우저 노출 0, 불변식 4/4. 02: 인라인 스크립트 node --check 통과(브라우저 렌더링 미확인).
-->
