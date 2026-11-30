#!/usr/bin/env bash
# Foundry Copilot Harness 실습 — azd 설치 + Azure 로그인(azd auth login) + MODEL_DEPLOYMENT_NAME 설정 필요.
# 실습 핵심: 응답이 SKILL.md 지침(출처 URL 명시)을 따르는지 확인.
# 주의: 2026-12-01 이후 샌드박스 컴퓨팅 과금(vCPU 시간당 $0.0994 + GiB 시간당 $0.0118, 모델 추론 별도).
set -euo pipefail
cd "$(dirname "$0")"
azd version
azd deploy --all
azd ai agent invoke research-brief "MCP Apps와 A2A 프로토콜의 차이를 비교해줘."
