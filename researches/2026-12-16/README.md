# 2026-12-16 — 에이전트별 토큰 비용 원장 · Next.js 12/15 보안 릴리스(16.5.2 / 15.5.31) 점검

원문: Obsidian `researches/2026-12-16-ai-web-dev-briefing.md` / Notion "AI Web Dev Researches" DB

## 오늘 다룬 예제

1. **에이전트 비용 원장** (`01-agent-cost-ledger/`) — AWS Agent Tokenomics Framework와 Well-Architected 에이전트 렌즈의 권고(모든 호출에 agent·workflow·tenant·task 태그, 계층 예산, 성공 작업당 비용)를 프레임워크 없이 옮겼다. 호출 로그(JSONL)를 에이전트별·테넌트별로 묶어 비용, 캐시 적중률, 성공 작업당 비용, 상위 모델로 올라간 작업 수, **태그 없는 비용 비율**을 보여 주고, `--gate`로 작업당·테넌트 하루 예산과 작업당 호출 수 상한을 호출 전에 거는 게이트를 시뮬레이션한다.
   ```bash
   pnpm example researches/2026-12-16/01-agent-cost-ledger/ledger.ts
   pnpm example researches/2026-12-16/01-agent-cost-ledger/ledger.ts my-calls.jsonl
   pnpm example researches/2026-12-16/01-agent-cost-ledger/ledger.ts --gate
   ```
2. **Next.js 12/15 보안 릴리스 점검** (`02-next-dec2026-check/`) — 설치·선언된 `next` 버전을 16.5.2 / 15.5.31과 비교하고(13·14는 패치 없음), 공개된 권고와 관련된 코드 패턴을 우선순위 힌트로 보여 준다: `distDir`이 `public/` 안, Server Action의 `redirect()`, 스트리밍 GET Route Handler(자동 HEAD), 외부 URL을 가리키는 `next/link`, 자가 호스팅 이미지 최적화.
   ```bash
   pnpm example researches/2026-12-16/02-next-dec2026-check/check.ts ../my-next-app
   pnpm example researches/2026-12-16/02-next-dec2026-check/check.ts researches/2026-12-16/02-next-dec2026-check/fixture
   ```

## 실행 전 체크리스트

- [ ] 새 npm 의존성 없음, 새 환경 변수 없음
- [ ] `01`의 단가(`PRICES`)는 예시 값 — 내 계약 단가로 바꾸기. 로그 형식이 다르면 읽는 부분만 맞추기
- [ ] `01`의 게이트는 데모에서 실제 비용을 "예상 비용"으로 쓴다. 실제로는 호출 전 입력 토큰 수와 최대 출력 토큰으로 상한을 추정
- [ ] `02`의 힌트는 패턴 매칭이다 — 취약 판정이 아니라 패치 순서를 정하는 용도. 판단은 공식 권고문 기준
- [ ] `02`의 fixture는 `next`가 설치돼 있지 않아 `checkout.ts`에 `@ts-nocheck`, 링크 예시는 `.jsx`로 두었다(저장소 tsconfig 검사 대상에서 빠지게)

## 출처

- https://nextjs.org/blog/december-2026-security-release
- https://www.netlify.com/changelog/2026-12-15-nextjs-security-vulnerabilities/
- https://aws.amazon.com/blogs/opensource/introducing-agent-tokenomics-framework-govern-and-optimize-agentic-ai-costs-on-amazon-bedrock-agentcore/
- https://www.ciodive.com/news/aws-tackles-agentic-ai-costs-tokenomics-framework/877015/
- https://docs.aws.amazon.com/wellarchitected/latest/agentic-ai-lens/agentcost04-bp02.html
- https://docs.aws.amazon.com/wellarchitected/latest/agentic-ai-lens/agentcost07.html

## 실행 기록

<!-- 실제로 돌려본 뒤 날짜/결과/특이사항을 기록해주세요.
2026-12-16 (자동 생성 시) — 01: 샘플 66건 $13.19, 태그 없는 비용 28.8%, 게이트 허용 56 · 차단 10(작업당 예산 5, 태그 없음 5). 02: fixture에서 16.5.1 < 16.5.2 (exit 1), High 3 · Medium 1 · Info 1.
-->
