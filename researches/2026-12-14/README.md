# 2026-12-14 — programmatic tool calling(run_program) 뼈대 · 여러 페이지 view transitions(Firefox 162로 전 엔진 지원)

원문: Obsidian `researches/2026-12-14-ai-web-dev-briefing.md` / Notion "AI Web Dev Researches" DB

## 오늘 다룬 예제

1. **run_program 샌드박스 뼈대** (`01-run-program-sandbox/`) — GitHub Copilot의 programmatic tool calling(12/10 공개 미리보기)처럼, 모델이 쓴 짧은 JS 프로그램을 `tools.*` 함수만 보이는 `node:vm` 컨텍스트에서 실행한다. 도구 호출마다 권한 훅(조회는 허용, 쓰기는 사람 확인), 호출 수·실행 시간·결과 크기 상한, 실행 기록을 남긴다. 정상 프로그램 1개와 탈출·폭주 시도 5개를 돌리고, "도구 하나씩" 방식과 왕복 수·토큰을 비교한다.
   ```bash
   pnpm example researches/2026-12-14/01-run-program-sandbox/run-program.ts
   ```
2. **MPA view transitions 데모** (`02-mpa-view-transitions/`) — 평범한 HTML 페이지 4개 사이를 이동할 때 `@view-transition { navigation: auto }`로 전환하고, 같은 `view-transition-name`으로 목록 카드가 상세 머리로 이어지게 한다. `pageswap`/`pagereveal`에서 이동 방향을 transition type(`forward`/`back`)으로 붙여 방향별 애니메이션을 쓰고, 모션 줄이기 설정이면 전환을 끈다.
   ```bash
   npx serve researches/2026-12-14/02-mpa-view-transitions   # 같은 출처여야 하므로 file://이 아니라 서버로 열기
   ```

## 실행 전 체크리스트

- [ ] 새 npm 의존성 없음, 새 환경 변수 없음
- [ ] `01`의 `node:vm`은 보안 경계가 아니다. 정적 금지어 검사도 쉽게 우회된다. 실제로 모델 코드를 돌릴 때는 별도 프로세스 + OS 수준 샌드박스(컨테이너, isolated-vm, Deno 권한, WASM 런타임)로 격리하기
- [ ] `01`의 토큰 비교는 "호출당 100토큰" 가정의 대략치다
- [ ] `02`는 Chrome·Safari·Firefox 162 이상에서 확인. 미지원 브라우저는 그냥 즉시 이동한다(기능 손실 없음)
- [ ] `02`의 방향 판단은 `navigation.activation`(Navigation API)이 없으면 `sessionStorage`로 대신한다
- [ ] 브라우저 렌더링은 자동 검증하지 못했다(샌드박스에 브라우저 없음) — 스크립트 구문만 확인

## 출처

- https://github.blog/changelog/ (2026-12-10 programmatic tool calling in GitHub Copilot)
- https://devfeed.tech/articles/programmatic-tool-calling-in-github-copilot-179565
- https://singhajit.com/dev-weekly/2026/dec-7-13/aspnet-rce-purl-ruby-41-gpt-63-astra/
- https://nodejs.org/api/vm.html (vm 모듈은 보안 메커니즘이 아니라는 경고)
- https://developer.mozilla.org/en-US/docs/Mozilla/Firefox/Releases/162
- https://dev.to/pouyamoradzad/firefox-162-ships-cross-document-view-transitions-so-your-old-opt-in-just-went-live-2i35

## 실행 기록

<!-- 실제로 돌려본 뒤 날짜/결과/특이사항을 기록해주세요.
2026-12-14 (자동 생성 시) — 01: 6/6 기대대로(정상 프로그램 도구 42회·사람 확인 대기 1건, 탈출·폭주 5건 거절), exit 0. 02: vt.js node --check 통과, 브라우저 렌더링은 미확인.
-->
