# 2026-12-06 — Claude Inference hooks 파일 검사 · Chrome Prompt API samplingMode · Chrome 160 베타

원문: Obsidian `researches/2026-12-06-ai-web-dev-briefing.md` / Notion "AI Web Dev Researches" DB

## 오늘 다룬 예제

1. **AI security server + 파일 검사** (`01-inference-hook-file-checks/`) — Claude Enterprise Inference hooks의 엔드포인트를 Node 내장 모듈로 구현한다. Standard Webhooks 서명 검증(원본 바이트, ±300초) → 프롬프트·파일 프레임별 정책 → 항상 HTTP 200 + allow/deny. 파일은 확장자(.env, .pem 등)·민감도 레이블·크기·(내용 전송을 켠 경우) 자격 증명 패턴으로 거른다. 모르는 프레임은 deny + 로그.
   ```bash
   pnpm example researches/2026-12-06/01-inference-hook-file-checks/server.ts --self-test   # 키 불필요
   INFERENCE_HOOK_SECRET=whsec_... PORT=8787 pnpm example researches/2026-12-06/01-inference-hook-file-checks/server.ts
   ```
2. **Prompt API samplingMode 비교** (`02-prompt-api-sampling-mode/index.html`) — 같은 프롬프트를 `most-predictable`·`balanced`·`creative`로 N번씩 돌려 고유 응답 수를 센다. `availability({ samplingMode })`로 지원 여부를 먼저 확인한다.
   ```bash
   npx serve researches/2026-12-06/02-prompt-api-sampling-mode   # Chrome 160+ (또는 플래그) 에서 열기
   ```

> 03(Chrome 160 베타 플랫폼 기능: CSS corner 단축 속성, Capability Elements `displayhint`, SVG path 메서드)은 폴더를 만들지 않았다. 베타 채널에서만 동작하는 개별 속성이라 브리핑 스니펫으로 충분하다.

## 실행 전 체크리스트

- [ ] 새 npm 의존성 없음 (Node 내장 `crypto`·`http`만 사용)
- [ ] `01`: 공식 문서 "File checks"의 파일 프레임 필드 이름을 확인하고 `isFileFrame()`·`readFile()`을 맞춘다
- [ ] `01`: "모르는 프레임 = deny"는 새 프레임 종류가 추가될 때 정상 요청까지 막을 수 있다 — shadow 모드에서 먼저 로그를 본다
- [ ] `01`: 실제 운영은 HTTPS 종단(리버스 프록시) 뒤에 둔다. `INFERENCE_HOOK_SECRET`은 커밋 금지
- [ ] `02`: 모델이 내려받아진 Chrome에서 실행. 지원하지 않는 빌드에서는 표에 "사용 불가"로 나온다

## 출처

- https://claude.com/changelog/inference-hooks-check-uploaded-files
- https://platform.claude.com/docs/en/manage-claude/inference-hooks
- https://platform.claude.com/docs/en/manage-claude/inference-hooks-endpoint
- https://developer.chrome.com/docs/ai/prompt-api
- https://github.com/webmachinelearning/prompt-api
- https://chromestatus.com/release-notes/160

## 실행 기록

<!-- 실제로 돌려본 뒤 날짜/결과/특이사항을 기록해주세요.
2026-12-06 (자동 생성 시) — 01 --self-test: 7건 기대대로(allow 2, deny 4, 서명 위조 401). 02: 스크립트 구문 검사만(node --check). 브라우저 실행은 안 함.
-->
