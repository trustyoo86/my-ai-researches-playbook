# 2026-12-03 — Hetzner Inference API · Amazon Ergo · 12월 보안 패치 캘린더(Next.js·Node.js)

원문: Obsidian `researches/2026-12-03-ai-web-dev-briefing.md` / Notion "AI Web Dev Researches" DB

## 오늘 다룬 예제

1. **프로바이더 바꿔 끼우기** (`01-provider-swap/swap.ts`) — 같은 코드로 Anthropic ↔ Hetzner Inference API(OpenAI·Anthropic 호환, EU·zero data retention)를 바꿔 호출. Anthropic `/v1/messages` 형식과 OpenAI `/v1/chat/completions` 형식을 모두 시험. `--dry-run`은 키 없이 요청 모양만 출력.
   ```bash
   pnpm example researches/2026-12-03/01-provider-swap/swap.ts --dry-run
   PROVIDER=hetzner HETZNER_MODEL=<GET /v1/models로 확인한 ID> pnpm example researches/2026-12-03/01-provider-swap/swap.ts
   PROVIDER=hetzner FORMAT=openai HETZNER_MODEL=... pnpm example researches/2026-12-03/01-provider-swap/swap.ts
   ```
3. **12월 보안 패치 대비 점검** (`03-december-security-readiness/check.ts`) — 현재 Node.js 라인이 12/9 보안 릴리스(26·24·22.x) 대상인지, 대상 프로젝트의 Next.js가 12/15 패치가 나오는 16.5.x 라인인지 확인. 16.5 미만이면 exit 1.
   ```bash
   pnpm example researches/2026-12-03/03-december-security-readiness/check.ts ../my-next-app
   ```

> 02(Amazon Ergo)는 별도 폴더가 없다. Ergo를 OpenAI 호환 엔드포인트(예: 자체 vLLM)로 띄웠다면 `01`을 `PROVIDER=hetzner HETZNER_BASE_URL=<그 주소> HETZNER_MODEL=<모델 ID> FORMAT=openai`로 그대로 재사용할 수 있다.

## 실행 전 체크리스트

- [ ] 새 npm 의존성 없음 (Node 내장 모듈 + 기존 `dotenv`)
- [ ] `.env`에 새 키: `HETZNER_API_KEY`, `HETZNER_MODEL` (필요하면 `HETZNER_BASE_URL`, `/v1` 제외)
- [ ] Hetzner 기본 URL은 출처마다 다르다(`https://inference.hetzner.com` vs 실험 단계 `/api`). 실패하면 `HETZNER_BASE_URL`로 바꿔 시도
- [ ] GLM 5.3 계열은 기본 reasoning이 최대라 `max_tokens`가 작으면 텍스트 없이 끝날 수 있음 — `usage` 확인

## 출처

- https://www.hetzner.com/blog/news-hetzner-inference-api-nutze-open-weight-ki-modelle/
- https://www.hetzner.com/ai/inference-api/
- https://dev.to/madebybrain/hetzner-inference-api-an-eu-endpoint-for-agent-workloads-260d
- https://www.marktechpost.com/2026/12/01/amazon-ergo-open-weight-coding-model/
- https://nextjs.org/blog/upcoming-nextjs-security-release-december-2026
- https://nodejs.org/en/blog/vulnerability/december-2026-security-releases

## 실행 기록

<!-- 실제로 돌려본 뒤 날짜/결과/특이사항을 기록해주세요.
2026-12-03 (자동 생성 시) — 01: --dry-run으로 Anthropic/Hetzner × anthropic/openai 형식 요청 모양 확인(실제 API 호출 안 함). 03: 이 레포(next 없음) exit 0, next ^16.4.5 가짜 프로젝트 exit 1 확인.
-->
