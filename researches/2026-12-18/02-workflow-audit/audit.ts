/**
 * GitHub Actions 워크플로 점검 — "토큰이 털려 워크플로가 심어졌을 때 무엇이 새는가"를 미리 본다
 *
 * 배경: Redis는 12/14 공격자가 탈취한 GitHub 토큰으로 공개·내부 저장소에 악성 워크플로를 넣었고,
 * 그 워크플로가 CI 시크릿을 job 출력/파일로 흘렸다고 공개했다(12/16). 막을 1순위는 토큰 관리지만,
 * 저장소 쪽에서도 "시크릿이 넓게 노출되는 구조"를 줄여 두면 피해 반경이 작아진다.
 *
 * 이 스크립트는 의존성 없이 .github/workflows/*.yml 을 줄 단위로 훑어 위험 신호를 찾는다(YAML 파서가 아니라 휴리스틱).
 *   DENY  toJSON(secrets) / secrets 전체 덤프, pull_request_target + PR head checkout, secrets를 echo/파일로 출력
 *   WARN  permissions 미지정(기본 토큰 권한에 의존), 모든 브랜치 push 트리거에서 시크릿 사용, 태그/브랜치로 고정한 서드파티 액션
 *   INFO  workflow_dispatch/schedule로 시크릿 사용, environment 보호 없이 배포 키 사용
 *
 *   pnpm example researches/2026-12-18/02-workflow-audit/audit.ts <repo 경로>
 *   pnpm example researches/2026-12-18/02-workflow-audit/audit.ts --demo     # 임시 폴더에 예시 워크플로를 만들어 점검
 *
 * 한계: 재사용 워크플로/composite 액션 내부, 조직 수준 설정(기본 GITHUB_TOKEN 권한, 브랜치 보호, OIDC 신뢰 조건)은 보지 못한다.
 */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";

type Level = "DENY" | "WARN" | "INFO";
interface Finding { level: Level; file: string; line: number; rule: string; hint: string }

const FIRST_PARTY = /^(actions|github)\//;

export function auditWorkflow(file: string, text: string): Finding[] {
  const out: Finding[] = [];
  const lines = text.split(/\r?\n/);
  const add = (level: Level, line: number, rule: string, hint: string) => out.push({ level, file, line, rule, hint });
  const has = (re: RegExp) => lines.findIndex((l) => re.test(l.replace(/#.*$/, "")));
  const usesSecrets = has(/\$\{\{\s*secrets\./) >= 0;

  lines.forEach((raw, i) => {
    const l = raw.replace(/(^|\s)#.*$/, "");
    const n = i + 1;
    if (/toJSON\(\s*secrets\s*\)/i.test(l)) add("DENY", n, "secrets-dump", "toJSON(secrets)는 모든 시크릿을 한 번에 꺼낸다. 필요한 시크릿만 이름으로 넘긴다.");
    if (/\b(echo|printf|tee|cat\s*>)\b.*\$\{\{\s*secrets\./.test(l)) add("DENY", n, "secret-to-output", "시크릿을 출력/파일로 쓰는 단계. 로그 마스킹은 변형(base64 등)을 못 막는다.");
    if (/\$\{\{\s*secrets\.[A-Z0-9_]+\s*\}\}.*\|\s*base64/i.test(l)) add("DENY", n, "secret-encoded", "인코딩된 시크릿은 마스킹을 우회한다.");
    if (/uses:\s*([^@\s]+)@([^\s]+)/.test(l)) {
      const [, action, ref] = l.match(/uses:\s*([^@\s]+)@([^\s]+)/)!;
      if (!action.startsWith("./") && !FIRST_PARTY.test(action) && !/^[0-9a-f]{40}$/.test(ref))
        add("WARN", n, "unpinned-action", `${action}@${ref} — 서드파티 액션은 커밋 SHA로 고정한다(태그는 옮겨질 수 있다).`);
    }
  });

  const prt = has(/^\s*pull_request_target\s*:?/);
  const headCheckout = has(/ref:\s*\$\{\{\s*github\.event\.pull_request\.head\.(sha|ref)/);
  if (prt >= 0 && headCheckout >= 0) add("DENY", headCheckout + 1, "prt-head-checkout", "pull_request_target에서 PR head를 체크아웃하면 외부 코드가 시크릿·쓰기 토큰과 함께 실행된다.");

  if (has(/^\s*permissions\s*:/) < 0) add("WARN", 1, "no-permissions", "permissions 블록이 없다. 최상단에 `permissions: { contents: read }`처럼 최소 권한을 선언한다.");
  if (has(/^\s*permissions\s*:\s*write-all/) >= 0) add("DENY", has(/write-all/) + 1, "write-all", "permissions: write-all — 토큰이 저장소 전체를 쓸 수 있다.");

  const pushAll = has(/branches:\s*\[?\s*['"]?\*\*['"]?/);
  if (pushAll >= 0 && usesSecrets) add("WARN", pushAll + 1, "secrets-on-any-branch", "모든 브랜치 push에서 시크릿을 쓴다. 토큰만 있으면 임시 브랜치로 실행시킬 수 있다 → 배포 시크릿은 environment(보호 규칙)로 옮긴다.");

  if (usesSecrets && has(/^\s*(workflow_dispatch|schedule)\s*:/) >= 0) add("INFO", 1, "manual-or-scheduled-secrets", "수동/예약 실행에서 시크릿을 쓴다. 누가 실행할 수 있는지 확인한다.");
  const deployKey = has(/secrets\.[A-Z0-9_]*(DEPLOY|PUBLISH|NPM|PYPI|SIGN|RELEASE)[A-Z0-9_]*/);
  if (deployKey >= 0 && has(/^\s*environment\s*:/) < 0) add("INFO", deployKey + 1, "release-key-without-environment", "배포/서명 키를 environment 없이 쓴다. 필수 리뷰어가 있는 environment로 묶으면 심어진 워크플로가 바로 못 꺼낸다.");
  return out;
}

function listWorkflows(root: string): string[] {
  const dir = join(root, ".github", "workflows");
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).map((f) => join(dir, f));
}

function writeDemo(): string {
  const root = mkdtempSync(join(tmpdir(), "wf-audit-"));
  const dir = join(root, ".github", "workflows");
  mkdirSync(dir, { recursive: true });
  // 안전한 예: 최소 권한, SHA 고정, environment로 묶은 배포
  writeFileSync(join(dir, "release.yml"), `name: release
on:
  push:
    tags: ["v*"]
permissions:
  contents: read
jobs:
  publish:
    runs-on: ubuntu-latest
    environment: production
    steps:
      - uses: actions/checkout@v5
      - uses: pnpm/action-setup@0123456789abcdef0123456789abcdef01234567
      - run: pnpm publish
        env:
          NPM_TOKEN: \${{ secrets.NPM_TOKEN }}
`);
  // 위험한 예: 심어진 워크플로가 흔히 쓰는 모양(실행되지 않는 임시 폴더에만 생성)
  writeFileSync(join(dir, "ci.yml"), `name: ci
on:
  push:
    branches: ["**"]
  pull_request_target:
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
        with:
          ref: \${{ github.event.pull_request.head.sha }}
      - uses: some-org/setup-thing@v2
      - name: debug
        run: echo "\${{ toJSON(secrets) }}" > debug.txt
      - run: echo \${{ secrets.SIGNING_KEY }} | base64
`);
  return root;
}

function main() {
  const args = process.argv.slice(2);
  const root = args.includes("--demo") ? writeDemo() : args[0];
  if (!root) { console.error("사용법: audit.ts <repo 경로> | --demo"); process.exit(2); }
  const files = listWorkflows(root);
  if (!files.length) { console.log("워크플로 파일이 없습니다:", root); return; }
  const findings = files.flatMap((f) => auditWorkflow(relative(root, f), readFileSync(f, "utf8")));
  const order: Level[] = ["DENY", "WARN", "INFO"];
  findings.sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level) || a.file.localeCompare(b.file) || a.line - b.line);
  for (const f of findings) console.log(`${f.level.padEnd(4)} ${f.file}:${f.line}  [${f.rule}] ${f.hint}`);
  const count = (lv: Level) => findings.filter((f) => f.level === lv).length;
  console.log(`\n워크플로 ${files.length}개 · DENY ${count("DENY")} · WARN ${count("WARN")} · INFO ${count("INFO")}`);
  console.log("저장소 밖에서 할 일: 개인 토큰 만료·범위 점검, 조직 기본 GITHUB_TOKEN 권한을 read로, 배포 키는 보호된 environment로.");
  process.exitCode = count("DENY") ? 1 : 0;
}

main();
