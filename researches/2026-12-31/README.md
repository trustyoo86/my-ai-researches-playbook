# 2026-12-31 — 영상 구간만 보내기(video_read) · Transformers.js 4.4 응답 파서 · Hono 5 업그레이드

원문: Obsidian `researches/2026-12-31-ai-web-dev-briefing.md` / Notion "AI Web Dev Researches" DB

## 오늘 다룬 예제

세 폴더 모두 자체 `package.json`이 있다. 외부 AI API를 호출하지 않는다.

1. **영상 구간만 보내기** (`01-video-read-client/`) — 모델이 요청한 구간의 프레임과 소리만 ffmpeg로 잘라 보낸다. 60초짜리 가짜 화면 녹화에서 0.5초만 뜨는 오류 알림을 찾는다. 모델은 가짜 서버다.
   ```bash
   cd researches/2026-12-31/01-video-read-client && npm install && npm start
   ```
2. **Transformers.js 응답 파서** (`02-chat-parser/`) — 생각, 도구 호출, 답변을 나눈다. 정규식으로 지울 때와 비교하고, 5글자씩 스트리밍한다. 모델은 내려받지 않는다.
   ```bash
   cd researches/2026-12-31/02-chat-parser && npm install && npm start
   ```
3. **Hono 5 업그레이드** (`03-hono5-upgrade/`) — 같은 앱을 Hono 4와 5에서 돌려 다른 동작을 보여 준다. `legacy-cookie.ts`는 v4 서명 쿠키를 v5로 바꾸는 함수다.
   ```bash
   cd researches/2026-12-31/03-hono5-upgrade && npm install && npm start
   ```

## 실행 전 체크리스트

- [ ] 루트에 새 npm 의존성과 환경 변수 없음. 루트의 `typecheck`는 각 폴더에서 `npm install`을 한 뒤에 통과한다
- [ ] `01`: `ffmpeg`와 `ffprobe`가 필요하다(macOS는 `brew install ffmpeg`)
- [ ] `02`: `response_template`과 토크나이저는 예제용이다. 실제 모델은 토크나이저 설정에 이 값이 있어야 한다
- [ ] `03`: `legacy-cookie.ts`는 쿠키 바꿔치기를 막지 못한다. 같은 비밀키로 다른 쿠키에도 서명했다면 쓰지 않는다

## 출처

- https://developers.openai.com/api/docs/guides/tools-video-understanding
- https://github.com/huggingface/transformers.js/releases/tag/4.4.0
- https://github.com/honojs/hono/releases/tag/v5.0.0
- https://github.com/honojs/hono/blob/main/docs/MIGRATION.md

## 실행 기록

<!-- 실제로 돌려본 뒤 날짜/결과/특이사항을 기록해주세요.
2026-12-31 (자동 생성 시) — 01: 1fps로 60장을 훑으면 알림을 놓치고, 5fps로 3초를 읽으면 41.4~41.8초에서 찾음. 보낸 양 407KB. 02: 정규식은 생각이 샜고 파서는 정상. 03: hono 4.13.28과 5.0.7에서 v4 서명 쿠키가 v5에서 false, 지원이 끝난 경로 하나가 앱 전체 요청을 실패시킴.
-->
