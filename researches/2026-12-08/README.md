# 2026-12-08 — OpenAI 12/11 모델 종료 대비 스캐너 · OpenAI mcpfs로 MCP를 파일시스템처럼 · Vite 8.4

원문: Obsidian `researches/2026-12-08-ai-web-dev-briefing.md` / Notion "AI Web Dev Researches" DB

## 오늘 다룬 예제

1. **모델 은퇴 스캐너** (`01-model-retirement-scan/`) — 코드·설정·문서에 하드코딩된 모델 ID를 OpenAI(12/11 종료: gpt-5·gpt-5-mini·gpt-5-nano·gpt-5-pro·o3·o3-pro와 날짜 스냅샷)·Anthropic(claude-sonnet-4-5 12/1 은퇴, claude-opus-4-5 2027-01-22)·Google(gemini-2.5-pro 12/1부터 자동 라우팅) 일정과 대조한다. `--fail-days`(기본 14일) 안이면 exit 1. 키 불필요.
   ```bash
   pnpm example researches/2026-12-08/01-model-retirement-scan/scan.ts ../my-next-app
   pnpm example researches/2026-12-08/01-model-retirement-scan/scan.ts . --today 2026-12-08 --warn-days 60 --fail-days 14
   ```
2. **mcpfs 마운트 실습** (`02-mcpfs-mount/mount.sh`) — openai/mcpfs를 빌드해 OpenAI 공개 문서 MCP 서버를 읽기 전용 파일시스템으로 마운트하고 `tools/`·`resources/`를 둘러본다. Linux + FUSE 3 + Rust 필요.
   ```bash
   bash researches/2026-12-08/02-mcpfs-mount/mount.sh
   bash researches/2026-12-08/02-mcpfs-mount/mount.sh --unmount
   ```

> 03(Vite 8.4)은 폴더를 만들지 않았다. 레포는 Vite를 쓰지 않고, `server.fs` 허용 목록과 subpath imports는 각자의 Vite 앱 설정에서 시험해야 의미가 있다. 브리핑에 설정 스니펫만 실었다.

## 실행 전 체크리스트

- [ ] 새 npm 의존성 없음
- [ ] `01`: `RETIREMENTS` 표는 2026-12-08 기준이다. 대체 모델 이름은 보도마다 달랐으니 각 사 공식 deprecations 페이지로 확인하고 고친다
- [ ] `01`: 이 레포 자체를 스캔하면 과거 브리핑 README의 모델 ID가 잡힌다(정상) — 앱 코드 폴더를 지정해서 돌린다
- [ ] `02`: mcpfs는 "developer demo, not production ready". 신뢰하는 MCP 서버에만 쓴다. 하위 명령 이름은 README 예시 기준 — 버전이 바뀌면 `--help` 확인

## 출처

- https://platform.openai.com/docs/deprecations
- https://mlq.ai/news/openai-shuts-off-gpt-5-and-o3-in-its-api-on-dec-11-what-replaces-them/
- https://platform.claude.com/docs/en/release-notes/overview
- https://github.com/openai/mcpfs
- https://aiagentnews.io/stories/openai-releases-mcpfs-a-read-only-filesystem-for-mcp-servers
- https://vite.dev/blog/announcing-vite8-4

## 실행 기록

<!-- 실제로 돌려본 뒤 날짜/결과/특이사항을 기록해주세요.
2026-12-08 (자동 생성 시) — 01: fixture에서 7곳 검출(⛔6·⚠️1), gpt-5.6-sol·o3-mini·gpt-4o·gemini-2.5-flash는 잡지 않음 확인. 02: bash -n 구문 검사만(FUSE·Rust 빌드는 실행 안 함).
-->
