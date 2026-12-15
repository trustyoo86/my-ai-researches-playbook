# 2026-12-15 — AI Hulud 대응 "열면 실행되는 것" 점검기 · Safari 27.3(Temporal, popover="hint", closedby)

원문: Obsidian `researches/2026-12-15-ai-web-dev-briefing.md` / Notion "AI Web Dev Researches" DB

## 오늘 다룬 예제

1. **자동 실행 지점 점검기** (`01-autorun-audit/`) — 클론한 저장소를 에이전트·에디터로 열기 전에 돌린다. Claude Code·Gemini CLI `settings.json`의 시작 훅(SessionStart·Setup·InstructionsLoaded·DirectoryAdded), 넓은 `permissions.allow`, `.mcp.json`의 로컬 프로세스 서버, Cursor `alwaysApply` 규칙, VS Code `runOn: folderOpen` task, 에이전트 지시 파일(AGENTS.md 등)을 찾아, 그 지점이 부르는 스크립트까지 읽고 위험 신호(네트워크+자격 증명 경로, 큰 파일, 난독화, `.github/` 아래 일반 스크립트)를 붙인다. 아무것도 실행하지 않는다.
   ```bash
   pnpm example researches/2026-12-15/01-autorun-audit/audit.ts ../방금-클론한-저장소
   pnpm example researches/2026-12-15/01-autorun-audit/audit.ts researches/2026-12-15/01-autorun-audit/fixture-hulud-shaped   # DENY 4건
   ```
2. **Safari 27.3 기능 데모** (`02-safari273-temporal/index.html`) — Temporal로 서울·샌프란시스코·베를린·벵갈루루 팀원의 회의 시간을 계산해 업무 시간 밖을 표시(미지원 브라우저는 `Intl.DateTimeFormat` 대체), `popover="hint"` 도움말, `<dialog closedby="any">`(미지원 시 바깥 클릭 대체 스크립트).
   ```bash
   npx serve researches/2026-12-15/02-safari273-temporal
   ```

## ⚠ fixture에 대해

`01-autorun-audit/fixture-hulud-shaped/`는 AI Hulud가 심은 파일과 **같은 모양**의 설정(.claude·.gemini·.cursor·.vscode)을 담은 테스트용 폴더다. 가리키는 `.github/setup.js`는 한 줄을 출력할 뿐이고 실제 악성 코드가 없다. 그래도 이 하위 폴더 자체를 에이전트·VS Code로 **루트로 열면** 그 훅·task가 실행되므로(무해한 출력 한 줄), 열지 말고 점검기 입력으로만 쓰자. 저장소 루트를 여는 것에는 영향이 없다(루트 점검 결과 0건).

## 실행 전 체크리스트

- [ ] 새 npm 의존성 없음, 새 환경 변수 없음
- [ ] `01`은 휴리스틱이다. 통과했다고 안전한 것이 아니며, 낯선 저장소는 설정 파일과 그 파일이 부르는 스크립트를 직접 읽어 보기
- [ ] `01`은 사용자 전역 설정(~/.claude 등)과 git 이력(커밋 메시지·날짜 재사용 같은 AI Hulud 흔적)은 보지 않는다
- [ ] 감염이 의심되면 토큰부터 폐기하지 말고 호스트를 먼저 정리하라는 것이 보도된 권고다 — 원문 권고 확인
- [ ] `02`의 Temporal 경로는 Safari 27.3·Firefox·최신 Chrome에서, 대체 경로는 그 외에서 확인. 샌드박스 Node에는 Temporal이 없어 대체 경로의 시간대 계산만 검증했다
- [ ] 브라우저 렌더링은 자동 검증하지 못했다(샌드박스에 브라우저 없음)

## 출처

- https://hol.org/blog/ai-hulud-agent-worm
- https://cybersecuritynews.com/ai-hulud-malware/
- https://dev.to/toolbit_ai/ai-hulud-check-a-cloned-repo-before-your-agent-opens-it-18ng
- https://wpnews.pro/news/ai-hulud-malware-how-to-check-if-you-re-infected-don-t-revoke-tokens-first
- https://cc.bruniaux.com/guide/security-hardening/
- https://webkit.org/blog/18661/webkit-features-for-safari-27-3/
- https://developer.apple.com/documentation/safari-release-notes/safari-27_3-release-notes

## 실행 기록

<!-- 실제로 돌려본 뒤 날짜/결과/특이사항을 기록해주세요.
2026-12-15 (자동 생성 시) — 01: fixture에서 DENY 4 · WARN 1 · INFO 4, exit 1(기대대로). 저장소 루트는 0건, exit 0. 02: 인라인 스크립트 node --check 통과, Intl 대체 경로 시간대 계산 확인(서울 17:00 → LA 00:00, 베를린 09:00, 벵갈루루 13:30), 브라우저 렌더링은 미확인.
-->
