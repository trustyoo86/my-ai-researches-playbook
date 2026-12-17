# 2026-12-17 — 판단 모델(Gemini Decision 2) 임계값을 데이터로 정하기 · Vite 개발 서버 CVE-2026-140097 점검

원문: Obsidian `researches/2026-12-17-ai-web-dev-briefing.md` / Notion "AI Web Dev Researches" DB

## 오늘 다룬 예제

1. **판단 모델 임계값 고르기** (`01-decision-thresholds/`) — Decisions API(Gemini Decision 2, 12/15)처럼 확률을 돌려주는 모델을 쓸 때 "몇 이상이면 자동 승인, 몇 이하면 자동 거절, 그 사이는 사람"을 라벨 데이터로 정한다. Brier 점수와 10구간 신뢰도 표, 목표 정밀도를 만족하는 yes/no 임계값, 고정값(0.5, 0.9/0.1)과 자동 처리율·오류 비교. 내장 샘플은 "관대한 판정자"를 흉내 낸 합성 데이터.
   ```bash
   pnpm example researches/2026-12-17/01-decision-thresholds/thresholds.ts
   pnpm example researches/2026-12-17/01-decision-thresholds/thresholds.ts labeled.jsonl --target 0.97
   pnpm example researches/2026-12-17/01-decision-thresholds/thresholds.ts --request   # REST 요청 본문 형태(전송 안 함)
   ```
2. **Vite 개발 서버 CVE-2026-140097 점검** (`02-vite-exposure-check/`) — lockfile·node_modules에서 실제 vite 버전(중첩 포함)을 찾아 수정 버전과 비교하고(4.x·5.x는 수정판 없음), `--host`·`server.host`·Docker `EXPOSE 5173`·devcontainer 포트 같은 노출 설정과, 접근 로그의 공개 탐지 패턴을 찾는다.
   ```bash
   pnpm example researches/2026-12-17/02-vite-exposure-check/check.ts ../my-app --logs ../my-app/logs/access.log
   pnpm example researches/2026-12-17/02-vite-exposure-check/check.ts --demo   # 임시 폴더에 취약 샘플을 만들어 점검
   ```

## 실행 전 체크리스트

- [ ] 새 npm 의존성 없음
- [ ] `.env.example`에 `DECISION_MODEL=` 추가 (선택, `--request` 출력용). 실제 키는 커밋하지 않는다
- [ ] `01`의 `--request` 필드(`type: noul/choice/score`, `options`)는 공개 예제 기준이고 `levels` 형식은 미확인
- [ ] `01`의 임계값은 라벨 세트에 과적합될 수 있다 — 검증 세트를 따로 두고, 실제 트래픽에서 주기적으로 다시 뽑기
- [ ] `02`의 샘플은 저장소에 lockfile을 커밋하지 않으려고 `--demo` 실행 때 임시 폴더에 만든다(커밋하면 Dependabot이 실제 취약점 알림을 띄움)
- [ ] `02`는 터널(ngrok·cloudflared 등)과 리버스 프록시로 노출된 경우는 찾지 못한다. 로그 패턴은 공개 탐지 규칙 기준이며 흔적이 없다고 안전한 것은 아니다

## 출처

- https://blog.google/innovation-and-ai/models-and-research/gemini-models/gemini-decision-2/
- https://aistudio.google.com/docs/decisions-api
- https://docs.cloud.google.com/gemini/platform/models/gemini/decision
- https://arxiv.org/pdf/2612.12159 (Decision Models Are Fast but Lenient Judges)
- https://www.stepsecurity.io/blog/vite-cve-2026-140097-dev-server-rce
- https://orca.security/resources/blog/critical-vite-dev-server-flaw-cve-2026-140097-exploited-to-deploy-havoc-c2-implant/
- https://theterminal.space/security/vite-cve-2026-140097-cisa-kev-dev-server-code-execution
- https://cipherssecurity.com/vite-cve-2026-140097/

## 실행 기록

<!-- 실제로 돌려본 뒤 날짜/결과/특이사항을 기록해주세요.
2026-12-17 (자동 생성 시) — 01: 합성 1200건, Brier 0.111, 목표 0.95 → yes≥0.88 / no≤0.53, 자동 54.2% · 오류 4.8% (고정 0.5는 오류 13.4%). 02: --demo에서 vite 8.3.5·5.4.10 취약, 노출 3건, 로그 흔적 1건, exit 1. 저장소 루트는 문제 없음, exit 0.
-->
