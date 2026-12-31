# 2027-01-01 — 실시간 받아쓰기(TanStack AI 1.17) · 대화 압축(AI SDK 7.1) · React Hook Form 8 베타

원문: Obsidian `researches/2027-01-01-ai-web-dev-briefing.md` / Notion "AI Web Dev Researches" DB

## 오늘 다룬 예제

세 폴더 모두 자체 `package.json`이 있다. 외부 AI API를 호출하지 않는다.

1. **실시간 받아쓰기** (`01-live-transcription/`) — `transcriptionSession()`과 실제 OpenAI 어댑터를 가짜 서버에 연결한다. 전화 음성과 마이크 음성의 변환, 모델별 말 끝 감지 차이, 연결 전 소리 유실을 보여 준다.
   ```bash
   cd researches/2027-01-01/01-live-transcription && npm install && npm start
   ```
2. **대화 압축** (`02-compaction/`) — 로그를 12번 읽는 에이전트의 입력 크기를 압축 방식별로 비교한다. 모델은 가짜다.
   ```bash
   cd researches/2027-01-01/02-compaction && npm install && npm start
   ```
3. **React Hook Form 8 베타** (`03-rhf8-beta/`) — 같은 폼 코드를 7.95.0과 8.0.0-beta.7에서 돌려 비교한다.
   ```bash
   cd researches/2027-01-01/03-rhf8-beta && npm install && npm start
   ```

## 실행 전 체크리스트

- [ ] 루트에 새 npm 의존성과 환경 변수 없음. 루트의 `typecheck`는 각 폴더에서 `npm install`을 한 뒤에 통과한다
- [ ] `01`: 말 끝 감지와 받아쓴 글은 가짜 서버가 만든다. 실제 정확도와 지연 시간은 확인하지 못한다
- [ ] `02`: 토큰 수는 글자 수를 4로 나눈 어림값이다. 요약문도 고정된 글이다
- [ ] `03`: 베타 버전을 `8.0.0-beta.7`로 고정했다. 다음 베타에서 결과가 달라질 수 있다

## 출처

- https://github.com/TanStack/ai/releases/tag/@tanstack/ai@1.17.0
- https://developers.openai.com/api/docs/models/gpt-transcribe
- https://ai-sdk.dev/docs/ai-sdk-core/compaction
- https://react-hook-form.com/migrate-v7-to-v8

## 실행 기록

<!-- 실제로 돌려본 뒤 날짜/결과/특이사항을 기록해주세요.
2027-01-01 (자동 생성 시) — 01: 연결에 0.4초 걸리면 1초 중 0.4초 소리가 사라짐, 모아 두면 전부 도착. 02: 입력 합계 98,809 → 58,518(요약) / 52,909(도구 결과 줄이기), 기본값 keepCurrentTurn: true는 효과 없음. 03: v7식 key={field.id}를 그대로 두면 행 삭제 뒤 메모가 다른 행에 남음.
-->
