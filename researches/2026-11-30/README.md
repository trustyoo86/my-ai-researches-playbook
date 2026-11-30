# 2026-11-30 — Claude Code Code Mode · Skills over MCP · Codex CLI · Next.js 보안 릴리즈 · Safari TP 256

원문: Obsidian `researches/2026-11-30-ai-web-dev-briefing.md` / Notion "AI Web Dev Researches" DB

> 이 날짜 브리핑은 예약 작업 세션에서 GitHub 접근이 막혀 PR이 빠졌고, 이후 수동으로 올렸다.

## 오늘 다룬 예제

1. **Claude Code Code Mode 모사** (`01-code-mode-sim/`) — `$`(셸)·`edit()`(파일 수정) 패턴을 Node로 흉내 내 "찾기 → 수정 → 확인"을 한 스크립트에서 끝내고 요약만 꺼낸다. 실제 Code Mode 런타임이 아니다. 작업 파일은 `out/`에만 만든다.
   ```bash
   pnpm example researches/2026-11-30/01-code-mode-sim/code-mode-sim.ts   # 키 불필요
   ```
2. **Skills over MCP 최소 서버** (`02-skills-over-mcp-server/`) — `skills/list`·`skills/get`(메타데이터·다이제스트만)과 `resources/read`(본문)를 구현한 stdio MCP 서버. 브리핑 원문의 `setRequestHandler({ method } as any)`는 SDK가 zod 스키마를 요구해 그대로는 동작하지 않으므로 `z.object({ method: z.literal(...) })`로 고쳤다.
   ```bash
   npx @modelcontextprotocol/inspector npx tsx researches/2026-11-30/02-skills-over-mcp-server/server.ts   # 키 불필요
   ```

> 03(Codex CLI 0.171~0.172)은 `codex` CLI 자체의 MCP 지연 시작 타이밍을 보는 실습이고, 04(Next.js 보안 릴리즈)는 업그레이드 명령, 05(Safari TP 256)는 CSS 스니펫 수준이라 별도 폴더를 만들지 않았다.

## 실행 전 체크리스트

- [ ] 루트에서 `pnpm install` — 이번에 `@modelcontextprotocol/sdk` 의존성이 추가되어 lockfile 갱신이 필요하다
- [ ] `02`는 Inspector에서 `skills/list` → `resources/read` 순서로 호출해, 목록 응답에 본문이 없는지 확인
- [ ] `02`에서 `digest`를 일부러 틀리게 바꿔보고 클라이언트 쪽 검증 로직을 직접 짜보기

## 출처

- https://code.claude.com/docs/en/code-mode
- https://modelcontextprotocol.io/extensions/skills/overview
- https://modelcontextprotocol.io/seps/2640-skills-extension
- https://learn.chatgpt.com/docs/changelog
- https://nextjs.org/blog/november-2026-security-release
- https://developer.apple.com/documentation/safari-technology-preview-release-notes/stp-release-256

## 실행 기록

<!-- 실제로 돌려본 뒤 날짜/결과/특이사항을 기록해주세요. -->
