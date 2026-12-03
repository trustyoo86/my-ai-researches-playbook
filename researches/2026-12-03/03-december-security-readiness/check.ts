// 12월 보안 패치 캘린더 대비 점검 스크립트 (의존성 없음)
//  - Node.js: 26.x / 24.x / 22.x 보안 릴리스가 2026-12-09(수) 예정, 최고 심각도 HIGH
//  - Next.js: 정기 보안 릴리스가 2026-12-15(화) 예정 — high 8 · medium 1 · low 1 (+ Vercel 통합 medium 1),
//             패치는 16.5.x 라인에만 나온다 (16.5.0은 12/2 출시 예정이었음)
// 사용법: pnpm example researches/2026-12-03/03-december-security-readiness/check.ts [프로젝트 폴더=.]
// 종료 코드: Next.js가 16.5 미만이면 1 (패치 당일에 마이너 업그레이드를 같이 해야 하므로)
// 출처: https://nextjs.org/blog/upcoming-nextjs-security-release-december-2026
//       https://nodejs.org/en/blog/vulnerability/december-2026-security-releases
import { readFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(process.argv[2] ?? ".");
const today = new Date();
const days = (iso: string) => Math.ceil((Date.parse(iso) - today.getTime()) / 86_400_000);

function parse(v: string) {
  const m = v.match(/(\d+)\.(\d+)\.(\d+)/);
  return m ? { major: +m[1], minor: +m[2], patch: +m[3], raw: m[0] } : null;
}

// 1) Node.js
const node = parse(process.version)!;
const nodeLines: Record<number, string> = { 26: "26.x (LTS)", 24: "24.x (LTS)", 22: "22.x (Maintenance)" };
console.log(`Node.js ${node.raw} — 보안 릴리스 2026-12-09 (D-${days("2026-12-09T00:00:00Z")})`);
if (nodeLines[node.major]) console.log(`  ✅ ${nodeLines[node.major]} 라인: 12/9 이후 같은 라인의 최신 패치로 올리면 됨`);
else console.log(`  ⚠️  ${node.major}.x는 이번 보안 릴리스 대상(26/24/22)이 아님 — 지원되는 라인으로 이전 검토`);

// 2) Next.js — 설치된 실제 버전 우선, 없으면 package.json 범위
const pkgPath = join(root, "package.json");
if (!existsSync(pkgPath)) {
  console.log(`\n${pkgPath} 없음 — Next.js 점검 생략`);
  process.exit(0);
}
const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
const range: string | undefined = pkg.dependencies?.next ?? pkg.devDependencies?.next;
const installedPath = join(root, "node_modules", "next", "package.json");
const installed = existsSync(installedPath) ? JSON.parse(readFileSync(installedPath, "utf8")).version : undefined;

console.log(`\nNext.js — 보안 릴리스 2026-12-15 (D-${days("2026-12-15T00:00:00Z")}), 패치는 16.5.x에만`);
if (!range && !installed) {
  console.log("  (next 의존성 없음 — 해당 없음)");
  process.exit(0);
}
const v = parse(installed ?? range!);
console.log(`  package.json: ${range ?? "-"} · 설치됨: ${installed ?? "(node_modules 없음 → 범위로 판단)"}`);
let fail = false;
if (!v) console.log("  ❓ 버전을 해석하지 못함 (canary/태그/워크스페이스 참조?) — 수동 확인");
else if (v.major < 16 || (v.major === 16 && v.minor < 5)) {
  console.log(`  ❌ ${v.raw} → 16.5 미만. 12/15 전에 16.5.x로 올려 두면 패치 당일은 패치 버전만 올리면 된다.`);
  console.log("     npm i next@16.5  (React·eslint-config-next 등 짝 패키지도 함께 확인)");
  fail = true;
} else if (v.major === 16 && v.minor === 5) console.log(`  ✅ ${v.raw} — 16.5.x 라인. 12/15 패치 버전만 올리면 됨`);
else console.log(`  ✅ ${v.raw} — 16.5보다 새 버전. 12/15 공지에서 해당 라인 패치 여부 확인`);

process.exit(fail ? 1 : 0);
