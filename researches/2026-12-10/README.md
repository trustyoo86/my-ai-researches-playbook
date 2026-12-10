# 2026-12-10 — Node.js 12/9 보안 릴리스(17건) 점검 · 에이전트에게 공개하는 도구 계약(Gemini 업무용 에이전트 · Android AppFunctions)

원문: Obsidian `researches/2026-12-10-ai-web-dev-briefing.md` / Notion "AI Web Dev Researches" DB

## 오늘 다룬 예제

1. **Node 패치 점검기** (`01-node-patch-audit/`) — 레포의 `.nvmrc`·`.node-version`·`.tool-versions`·`package.json`(engines/volta)·`Dockerfile`(`FROM node:`)·GitHub Actions(`node-version`)와 지금 돌고 있는 `process.version`을 12/9 안전 버전(22.24.0 / 24.24.0 / 26.15.0)과 비교한다. 20·25 같은 EOL 라인은 ⛔. 함께 HTTP/2 `respondWithFD`, SNI 컨텍스트, 프록시 설정을 쓰는 코드를 "먼저 올릴 곳" 힌트로 보여 준다.
   ```bash
   pnpm example researches/2026-12-10/01-node-patch-audit/audit.ts ../my-next-app
   pnpm example researches/2026-12-10/01-node-patch-audit/audit.ts researches/2026-12-10/01-node-patch-audit/fixture   # 샘플: 실패 5건
   pnpm example researches/2026-12-10/01-node-patch-audit/audit.ts . --strict   # "26"처럼 메이저만 적힌 핀도 실패 처리
   ```
2. **도구 계약 lint + 앱 쪽 인자 검증** (`02-tool-contract/`) — 에이전트에 공개할 함수의 이름·설명·스키마·부작용 등급·권한 범위를 검사하고(나쁜 예에서 ERROR 7건), 모델이 만들 법한 호출 9개를 앱 쪽에서 다시 검증한다(형식 오류·한도 초과·지어낸 필드 → 거절, 환불 → 사용자 확인, 수거 예약 → 바로 실행).
   ```bash
   pnpm example researches/2026-12-10/02-tool-contract/contract.ts
   ```

## 실행 전 체크리스트

- [ ] 새 npm 의존성 없음 (Node 내장 모듈만 사용), 새 환경 변수 없음
- [ ] `01`은 레포 전체를 훑으면 `fixture/`의 일부러 낡은 버전도 함께 잡는다 — 실제 앱 폴더를 인자로 주기
- [ ] `01`은 범위 표기(`>=22`)를 하한으로만 판단하고, lockfile·서버리스 런타임 설정(Vercel·Lambda 등)은 보지 않는다 — 배포 환경의 `node -v`는 따로 확인
- [ ] `01`의 코드 힌트는 "영향 가능성이 큰 경로"일 뿐 취약 판정이 아니다 — 판단은 공식 권고문 기준
- [ ] `02`의 `pattern`은 형식만 본다(`2026-13-45`도 통과) — 실제 서비스에서는 날짜 파싱·주문 소유자 확인 같은 업무 검증을 더 붙이기
- [ ] `02`의 `GOOD`/`CALLS`를 내 서비스의 MCP 도구·AppFunctions 정의로 바꿔서 돌리기

## 출처

- https://patchstack.com/articles/nodejs-december-2026-security-release/
- https://hol.org/blog/cve-2026-143941-nodejs-december-2026-security-releases
- https://securityonline.info/nodejs-december-2026-update-cve-2026-143941/
- https://intel.threadlinqs.com/threat/TL-2026-7775 (공식 권고문 링크: https://nodejs.org/en/blog/vulnerability/december-2026-security-releases)
- https://venturebeat.com/orchestration/google-launches-its-gemini-agent-for-workspace-with-support-for-anthropic-openai-and-new-minis-for-individual-employees
- https://i10x.ai/news/gemini-agent-global-rollout-minis-claude-openai-models-workspace
- https://developer.android.com/ai
- https://daily.dev/posts/appfunctions-1-0-is-stable-turning-your-android-app-into-a-tool-for-ai-agents-pmyuwyzay
- https://dev.to/magnus_ferm/dev-news-digest-9-dec-2026-1200-10l6 (InfoQ AppFunctions 실전 가이드 요약)

## 실행 기록

<!-- 실제로 돌려본 뒤 날짜/결과/특이사항을 기록해주세요.
2026-12-10 (자동 생성 시) — 01: fixture에서 🔴4(.nvmrc 24.23.0, Dockerfile 26.14.0, engines >=22.12.0, 실행 프로세스 v22.23.5)·⛔1(node:20)·🟡2·🟢2, 코드 힌트 3건, exit 1. 레포 전체 스캔도 샌드박스 Node(v22.23.5) 때문에 exit 1. 02: 좋은 예 ERROR 0 · 나쁜 예 ERROR 7 · 시뮬레이션 9/9, exit 0.
-->
