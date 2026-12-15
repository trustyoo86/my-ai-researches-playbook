# 2026-12-02 — Codex Cloud 브라우저·데스크톱 · 온디바이스 음성 인식 · Firefox 160

원문: Obsidian `researches/2026-12-02-ai-web-dev-briefing.md` / Notion "AI Web Dev Researches" DB

## 오늘 다룬 예제

1. **Codex Cloud가 "확인할 수 있는" 레포** (`01-codex-cloud-ready/`) — 의존성 없는 미니 웹앱(`server.ts`, `0.0.0.0` 바인딩 + `/healthz`), 브라우저 없이 먼저 도는 스모크 테스트(`smoke.ts`), 에이전트에게 검증 순서와 금지 사항을 알려주는 `AGENTS.md`.
   ```bash
   pnpm example researches/2026-12-02/01-codex-cloud-ready/server.ts &   # 키 불필요
   pnpm example researches/2026-12-02/01-codex-cloud-ready/smoke.ts      # 또는 smoke.ts --spawn (서버를 직접 띄움)
   ```
2. **온디바이스 음성 인식 데모** (`02-on-device-speech/index.html`) — `SpeechRecognition`·`processLocally`·`available()`·`install()` 지원 여부를 표로 보여주고, 가능하면 언어팩을 확보해 기기 안에서 받아쓰기. 없으면 기본 인식으로 떨어지고 그 사실을 로그에 남긴다.
   ```bash
   npx serve researches/2026-12-02/02-on-device-speech   # localhost(보안 컨텍스트)에서 열고 마이크 허용
   ```

> 03(Firefox 160 WebTransport 변경)은 WebTransport 서버가 필요해 실행 예제를 만들지 않았다. 브리핑에 `exportKeyingMaterial()` 마이그레이션 스니펫만 실었다.

## 실행 전 체크리스트

- [ ] 새 의존성 없음 (`01`은 Node 내장 모듈만, `02`는 정적 HTML)
- [ ] `01`을 Codex Cloud에 연결하기 전: 공개 인터넷 접근 끄기, 허용 도메인 최소화, 저장된 HTTP 시크릿 점검
- [ ] `02`는 Firefox 160+(데스크톱)·Edge·Chrome에서 각각 열어 지원 표 비교

## 출처

- https://x.com/OpenAIDevs/status/2127535412822659537
- https://wpnews.pro/news/codex-cloud-now-drives-a-browser-and-a-desktop-how-it-works-and-what-to-lock
- https://developer.mozilla.org/en-US/Firefox/Releases/160
- https://developer.mozilla.org/docs/Web/API/Web_Speech_API/Using_the_Web_Speech_API
- https://learn.microsoft.com/en-us/microsoft-edge/web-platform/speech-recognition-api

## 실행 기록

<!-- 실제로 돌려본 뒤 날짜/결과/특이사항을 기록해주세요.
2026-12-02 (자동 생성 시) — 01: server + smoke 5개 항목 모두 통과(exit 0). 02: 스크립트 구문 검사만 (브라우저·마이크 미실행).
-->
