#!/usr/bin/env bash
# OpenAI mcpfs(2026-12-01 공개, Apache-2.0, "developer demo, not production ready")로
# MCP 서버를 읽기 전용 파일시스템으로 마운트해, 에이전트(또는 사람)가 cat/ls/grep과 셸 스크립트만으로 쓰게 해 보는 실습.
#
# 요구 사항: Linux + FUSE 3 (macOS는 Linux VM/컨테이너에서), Rust 툴체인(cargo), git
# 실행:
#   bash researches/2026-12-08/02-mcpfs-mount/mount.sh            # 빌드 + OpenAI 공개 문서 MCP 서버 마운트
#   MOUNT_DIR=/tmp/docs bash researches/2026-12-08/02-mcpfs-mount/mount.sh
#   bash researches/2026-12-08/02-mcpfs-mount/mount.sh --unmount
#
# README 기준 구조: 마운트 안에 tools/ resources/ skills/ 가 생기고, 각 도구는 이름 붙은 옵션이나 JSON 입력을 받는 Bash 스크립트다.
# ⚠️ 신뢰하는 MCP 서버에만 쓸 것(README 경고). 이 스크립트는 공개 문서 서버만 마운트한다.
# ⚠️ 하위 명령·옵션 이름은 README의 예시를 옮긴 것이다. 버전이 바뀌면 `--help`로 다시 확인할 것.
set -euo pipefail

WORK_DIR="${WORK_DIR:-$HOME/.cache/mcpfs-demo}"
MOUNT_DIR="${MOUNT_DIR:-/tmp/openai-docs}"
SERVER_URL="${SERVER_URL:-https://developers.openai.com/mcp}"

if [[ "${1:-}" == "--unmount" ]]; then
  fusermount3 -u "$MOUNT_DIR" 2>/dev/null || umount "$MOUNT_DIR"
  echo "unmounted $MOUNT_DIR"
  exit 0
fi

for bin in git cargo fusermount3; do
  command -v "$bin" >/dev/null || { echo "필요한 명령이 없다: $bin (Linux + FUSE 3 + Rust 필요)"; exit 1; }
done

if [[ ! -d "$WORK_DIR/mcpfs" ]]; then
  mkdir -p "$WORK_DIR"
  git clone --depth 1 https://github.com/openai/mcpfs.git "$WORK_DIR/mcpfs"
fi

(cd "$WORK_DIR/mcpfs" && cargo build --workspace --locked --release)
BIN="$WORK_DIR/mcpfs/target/release"

mkdir -p "$MOUNT_DIR"
# 백그라운드로 마운트 (포그라운드로 떠 있는 동안 마운트가 유지되는 구현일 수 있어 & 로 띄운다)
"$BIN/mcpfs-fusefs" mount "$SERVER_URL" "$MOUNT_DIR" &
MOUNT_PID=$!
echo "mcpfs-fusefs pid=$MOUNT_PID, 마운트 대기 중…"
for _ in $(seq 1 30); do
  [[ -d "$MOUNT_DIR/tools" || -d "$MOUNT_DIR/resources" ]] && break
  sleep 1
done

echo
echo "== 마운트 구조 =="
ls -la "$MOUNT_DIR" || true
echo
echo "== 도구 목록 (각 파일이 실행 가능한 스크립트) =="
ls "$MOUNT_DIR/tools" 2>/dev/null | head -20 || echo "(tools/ 없음 — 서버가 도구를 노출하지 않거나 경로가 다름)"
echo
echo "== 리소스 몇 개 =="
find "$MOUNT_DIR/resources" -maxdepth 2 2>/dev/null | head -10 || true
echo
cat <<EOF
다음 단계 (직접 해 볼 것):
  1) 도구 하나의 사용법 보기:   $MOUNT_DIR/tools/<도구이름> --help
  2) 도구 실행(JSON 입력):      echo '{"query":"Responses API migration"}' | $MOUNT_DIR/tools/<도구이름>
  3) 에이전트에게 MCP 대신 이 폴더만 주고 "문서를 찾아 요약하라"고 시켜, 토큰 사용량을 MCP 직결과 비교
  4) 끝나면: bash $0 --unmount  (그리고 kill $MOUNT_PID)
EOF
