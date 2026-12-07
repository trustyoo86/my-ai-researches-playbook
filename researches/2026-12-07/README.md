# 2026-12-07 — PQC 이전 첫걸음(암호 인벤토리) · AWS Project C2식 "모든 실행 순서" 검사 · Svelte custom renderers

원문: Obsidian `researches/2026-12-07-ai-web-dev-briefing.md` / Notion "AI Web Dev Researches" DB

## 오늘 다룬 예제

1. **암호 인벤토리** (`01-crypto-inventory/`) — 폴더를 훑어 RSA·ECDSA·ECDH·JWT RS256/ES256 같은 고전 공개키 사용처(🔴), 이미 PQC(ML-KEM/ML-DSA)인 곳(🟢), 대칭키·HMAC(⚪)을 나눠 보여 준다. `--host`는 서버와 TLS로 연결해 협상된 키 교환 그룹을 출력한다.
   ```bash
   pnpm example researches/2026-12-07/01-crypto-inventory/inventory.ts ../my-next-app
   pnpm example researches/2026-12-07/01-crypto-inventory/inventory.ts . --json > researches/2026-12-07/01-crypto-inventory/out/inventory.json
   pnpm example researches/2026-12-07/01-crypto-inventory/inventory.ts --host example.com
   ```
2. **async 경쟁 조건 전수 검사** (`02-interleaving-checker/`) — 요청 핸들러를 await 사이의 원자적 단계로 모델링하고, 동시 요청들의 모든 실행 순서를 열거해 불변식 위반을 찾는다. read→check→write 출금(위반 18/20), 조건부 업데이트로 고친 출금(위반 0/6), 쿠폰 1회 사용 3건 동시(위반 72/90).
   ```bash
   pnpm example researches/2026-12-07/02-interleaving-checker/check.ts   # exit 0 = 버그는 재현되고 수정본은 안전
   ```

> 03(Svelte custom renderers)은 폴더를 만들지 않았다. 레포에 Svelte·Vite 설정이 없고, 실험 플래그와 `createRenderer`가 필요한 별도 프로젝트에서 써야 의미가 있다. 브리핑에 설정 스니펫만 실었다.

## 실행 전 체크리스트

- [ ] 새 npm 의존성 없음 (Node 내장 모듈만 사용)
- [ ] `01`은 정규식 기반 목록이다 — node_modules 안의 라이브러리, TLS 종단(CDN·로드밸런서), KMS·HSM은 따로 확인
- [ ] `01 --host`: Node 빌드(OpenSSL 버전)에 따라 하이브리드 그룹을 협상하지 못할 수 있다 — 브라우저 DevTools Security 탭과 비교
- [ ] `02`: 불변식(돈은 생기거나 사라지지 않는다 등)을 내 서비스 규칙으로 바꿔 시나리오를 추가

## 출처

- https://www.aboutamazon.com/news/aws/aws-project-c2-finds-bugs-ai-models-miss
- https://thenewstack.io/aws-c2-automated-reasoning/
- https://www.unite.ai/?p=546700 (8개사 PQC 공동 성명)
- https://www.govinfosecurity.com/tech-giants-unite-behind-us-post-quantum-push-a-33594
- https://svelte.dev/blog/whats-new-in-svelte-december-2026
- https://svelte.dev/docs/svelte/custom-renderers

## 실행 기록

<!-- 실제로 돌려본 뒤 날짜/결과/특이사항을 기록해주세요.
2026-12-07 (자동 생성 시) — 01: 테스트 fixture에서 🔴3·🟢1·⚪1 검출, 레포 자체 0건. --host는 네트워크가 막혀 실행 안 함. 02: A 18/20 · B 0/6 · C 72/90 위반, exit 0.
-->
