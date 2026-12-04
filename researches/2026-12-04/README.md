# 2026-12-04 — Claude 에이전트를 코드로(Terraform) · 에이전트 밖의 규칙과 신원(AWS Greenlight·IAM for Agents) · Next.js 16.5

원문: Obsidian `researches/2026-12-04-ai-web-dev-briefing.md` / Notion "AI Web Dev Researches" DB

## 오늘 다룬 예제

1. **Terraform plan 가드** (`01-terraform-plan-guard/`) — Anthropic Terraform provider(공개 베타, 12/3)로 Managed Agents를 관리할 때 `terraform show -json` 결과에서 vault·memory store·workspace 삭제는 BLOCK(exit 1), agent 교체·model 변경·새 외부 URL(MCP 서버 등)은 WARN, system 프롬프트 변경은 INFO로 골라낸다. `--strict`면 WARN도 실패.
   ```bash
   # 키·terraform 없이: 가짜 plan으로 동작 확인
   pnpm example researches/2026-12-04/01-terraform-plan-guard/plan-guard.ts researches/2026-12-04/01-terraform-plan-guard/sample-plan.json
   # 실제 plan
   terraform plan -out tfplan && terraform show -json tfplan > plan.json
   pnpm example researches/2026-12-04/01-terraform-plan-guard/plan-guard.ts plan.json --strict
   ```
2. **에이전트 밖의 규칙 게이트 + 에이전트별 신원** (`02-agent-guard/`) — 짧게 사는 HMAC 토큰으로 에이전트·하위 에이전트에 신원을 주고(하위는 부모 권한의 교집합만), 모든 도구 호출을 에이전트 밖의 게이트가 검사한다. "조회 없이 환불 금지", "환불 100 USD 한도", "개인정보 열람 후 외부 메일 금지"처럼 이전 호출에 의존하는 규칙과 신원 체인이 담긴 감사 로그를 보여 준다.
   ```bash
   pnpm example researches/2026-12-04/02-agent-guard/guard.ts   # 키·네트워크 불필요
   ```

> 03(Next.js 16.5)은 실행 예제 폴더를 만들지 않았다. `prefetch="navigation"`, `next build --analyze`, `next upgrade --ci`는 기존 Next.js 앱 안에서 써야 의미가 있고, `route.go`의 핸들러 함수 규칙은 공식 문서에서 끝까지 확인하지 못했다. 브리핑에 설정·명령 스니펫만 실었다.

## 실행 전 체크리스트

- [ ] 루트에서 `pnpm install` (새 의존성 없음 — Node 내장 모듈만 사용)
- [ ] `01`을 실제 plan에 쓸 때: provider 스키마의 속성 이름(model, system, MCP 서버 필드 등)을 registry 문서로 확인하고 규칙 키를 맞춘다
- [ ] `01`: plan JSON과 state에는 MCP 서버 URL 등이 그대로 남는다 — CI 아티팩트로 올릴 때 공개 범위 확인
- [ ] `02`를 앱에 옮길 때 `.env`에 `AGENT_TOKEN_SECRET` 설정 (비우면 dev 기본값)

## 출처

- https://platform.claude.com/docs/en/release-notes/overview (12/1 Managed Agents on Bedrock, 12/3 Terraform provider)
- https://registry.terraform.io/providers/anthropics/anthropic/latest/docs
- https://platform.claude.com/docs/en/cli-sdks-libraries/sdks/terraform/behavior
- https://www.aboutamazon.com/md/news/aws/aws-greenlight-automated-reasoning-ai-agents
- https://docs.aws.amazon.com/greenlight/latest/userguide/limitations.html
- https://www.forbes.com/sites/jonmarkman/2026/12/02/aws-gives-ai-agents-their-own-ids-to-get-them-out-of-the-pilot-stage/
- https://nextjs.org/blog/next-16-5
- https://nextjs.org/blog/native-languages-in-nextjs

## 실행 기록

<!-- 실제로 돌려본 뒤 날짜/결과/특이사항을 기록해주세요.
2026-12-04 (자동 생성 시) — 01 sample-plan: BLOCK 1(vault 삭제)·WARN 3, exit 1 확인. 02: 시나리오 4개 ALLOW/DENY 기대대로, exit 0. terraform·실제 API는 실행 안 함.
-->
