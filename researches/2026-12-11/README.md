# 2026-12-11 — Claude async tools(느린 도구 비동기 처리) · Chrome 160 CSS `corner` 단축 속성

원문: Obsidian `researches/2026-12-11-ai-web-dev-briefing.md` / Notion "AI Web Dev Researches" DB

## 오늘 다룬 예제

1. **async tool 루프 시뮬레이터** (`01-async-tool-loop/`) — 느린 도구(`run_tests` 4분, `build_preview` 2분)에는 바로 `tool_result { status: "running" }`을, 빠른 도구(`read_file`)에는 바로 final 결과를 돌려주고, 일이 끝나면 같은 `tool_use_id`로 late result를 다음 user 메시지에 싣는다. 진행 업데이트, 실패(`status: "failed"`), wait 도구, "아직 보내지 않은 결과" 교체 규칙까지 API 키 없이 재현하고, 모든 호출이 다음 메시지에 첫 결과를 갖고 final로 닫히는지 검사한다.
   ```bash
   pnpm example researches/2026-12-11/01-async-tool-loop/loop.ts             # 시뮬레이션 + 규칙 검사
   pnpm example researches/2026-12-11/01-async-tool-loop/loop.ts --json      # 턴별 messages 전체
   pnpm example researches/2026-12-11/01-async-tool-loop/loop.ts --request   # 실제 API 요청 본문 형태(전송하지 않음)
   ```
2. **CSS `corner` 단축 속성 비교 페이지** (`02-corner-shorthand/index.html`) — `CSS.supports`로 `corner`·`corner-top-left`·`corner-top` 등을 지원하는지 표로 보여 주고, 같은 모양을 `border-radius + corner-shape` 두 줄과 `corner` 한 줄로 나란히 그린다. 지원하지 않는 브라우저에서는 `border-radius`만 남는다. "직접 입력" 칸에서 선언을 바꿔 가며 시험할 수 있다.
   ```bash
   npx serve researches/2026-12-11/02-corner-shorthand   # 또는 index.html을 Chrome 160 베타로 바로 열기
   ```

## 실행 전 체크리스트

- [ ] 새 npm 의존성 없음
- [ ] `.env.example`에 `ASYNC_TOOLS_MODEL=` 추가 (선택, `--request` 출력용). 실제 키는 커밋하지 않는다
- [ ] `01`의 wait 도구 선언(`{ type: "wait_20261101", name: "wait" }`)은 changelog의 이름만 확인했다 — 실제 API에 붙이기 전에 async tools 문서로 필드 확인
- [ ] `01`은 가짜 모델 스크립트다. 실제 Claude는 running 결과를 받고 다른 순서로 움직일 수 있으니 상태 관리(열린 호출 표, outbox 교체 규칙)만 가져다 쓰기
- [ ] `02`는 Chrome 160 베타(안정판 2027-01-05 예정)에서만 단축 속성이 동작한다. 단축 속성의 값 순서(모양/반경)는 표의 두 줄로 직접 확인
- [ ] 브라우저 렌더링은 자동 검증하지 못했다(샌드박스에 브라우저 없음) — 스크립트 구문만 확인

## 출처

- https://platform.claude.com/docs/en/agents-and-tools/tool-use/async-tools
- https://platform.claude.com/docs/en/agents-and-tools/tool-use/manage-async-tool-calls
- https://platform.claude.com/docs/en/agents-and-tools/tool-use/async-tool-loop
- https://claude.com/changelog/async-tools-keep-claude-working
- https://developers.openai.com/api/docs/guides/async-tool-calling (비교용: OpenAI Responses의 `async: true`)
- https://chromestatus.com/release-notes/160
- https://developer.mozilla.org/docs/Web/CSS/Reference/Properties/corner-shape

## 실행 기록

<!-- 실제로 돌려본 뒤 날짜/결과/특이사항을 기록해주세요.
2026-12-11 (자동 생성 시) — 01: 사건 10개, 메시지 14개, 규칙 검사 통과, 교체 규칙 테스트 add,hold,replace,add,replace ✓, exit 0. --request JSON 출력 확인. 02: 인라인 스크립트 node --check 통과, 브라우저 렌더링은 미확인.
-->
