// next-dec2026:ignore-file — 이 파일은 탐지 패턴을 담고 있어 자기 자신은 검사하지 않는다
/**
 * Next.js 2026-12-15 보안 릴리스 점검 — 패치 여부 + "내 앱이 해당 기능을 쓰는가" 힌트
 *
 * 패치 버전: 16.5.2 (Active LTS), 15.5.31 (Maintenance LTS). 13.x·14.x는 패치 없음 → 15/16으로 올려야 한다.
 * 공개된 권고 중 코드 패턴으로 노출 여부를 가늠할 수 있는 것만 힌트로 표시한다(판정이 아니라 우선순위용):
 *  - Server Action redirect 체인을 통한 플랫폼 자격 증명 노출(High) — Server Action에서 redirect()
 *  - 안전하지 않은 distDir로 빌드 산출물·Server Action 암호화 키 노출(High) — distDir이 public/ 안
 *  - 스트리밍 Route Handler의 자동 HEAD 처리 DoS(High) — GET이 스트림을 반환하는 route.ts
 *  - 교차 출처 링크 prefetch를 통한 XSS(Medium) — 외부 URL을 가리키는 next/link
 *  - 자가 호스팅 이미지 최적화 DoS — 자체 서버에서 next/image 기본 로더 사용
 *
 *   pnpm example researches/2026-12-16/02-next-dec2026-check/check.ts <Next.js 앱 경로> [--json]
 *   pnpm example researches/2026-12-16/02-next-dec2026-check/check.ts researches/2026-12-16/02-next-dec2026-check/fixture
 *
 * exit 1 = 패치 버전 미만. 힌트 목록은 공식 권고문(nextjs.org/blog/december-2026-security-release)과 대조할 것.
 */
import fs from "node:fs";
import path from "node:path";

const FIXED: Record<number, string> = { 16: "16.5.2", 15: "15.5.31" };
const SKIP = new Set(["node_modules", ".next", ".git", "dist", "build", "out", "coverage"]);

function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) { if (!SKIP.has(e.name)) walk(path.join(dir, e.name), out); }
    else if (/\.(m|c)?[jt]sx?$/.test(e.name)) out.push(path.join(dir, e.name));
  }
  return out;
}
const v = (s: string) => (s.match(/(\d+)\.(\d+)\.(\d+)/)?.slice(1).map(Number) ?? [0, 0, 0]);
const lt = (a: number[], b: number[]) => { for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] < b[i]; return false; };

interface Hint { severity: "High" | "Medium" | "Info"; advisory: string; file: string; line: number; why: string }

export function check(root: string) {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const range: string | undefined = pkg.dependencies?.next ?? pkg.devDependencies?.next;
  // 설치된 실제 버전이 있으면 그것을 우선
  let installed: string | undefined;
  try { installed = JSON.parse(fs.readFileSync(path.join(root, "node_modules/next/package.json"), "utf8")).version; } catch {}
  const ver = installed ?? range ?? "0.0.0";
  const [maj] = v(ver);
  const fixed = FIXED[maj];
  const versionVerdict =
    !range && !installed ? { ok: false, msg: "next 의존성을 찾지 못함" } :
    maj < 15 ? { ok: false, msg: `Next.js ${maj}.x — 이번 릴리스의 패치가 없다. 15.5.31 또는 16.5.2로 올려야 함` } :
    !fixed ? { ok: true, msg: `Next.js ${maj}.x — 표에 없는 라인, 공식 권고 확인` } :
    lt(v(ver), v(fixed)) ? { ok: false, msg: `${ver} < ${fixed} — 패치 필요 (${installed ? "설치된 버전" : "package.json 범위 기준"})` } :
    { ok: true, msg: `${ver} ≥ ${fixed}` };

  const hints: Hint[] = [];
  const add = (h: Hint) => hints.push(h);

  // next.config.* 의 distDir
  for (const f of ["next.config.js", "next.config.mjs", "next.config.ts", "next.config.cjs"]) {
    const p = path.join(root, f);
    if (!fs.existsSync(p)) continue;
    const t = fs.readFileSync(p, "utf8");
    const m = t.match(/distDir\s*:\s*["'`]([^"'`]+)["'`]/);
    if (m && /^(\.\/)?public(\/|$)/.test(m[1])) add({ severity: "High", advisory: "Unsafe distDir", file: f, line: t.slice(0, m.index).split("\n").length, why: `distDir "${m[1]}"가 public/ 안 — 빌드 산출물과 Server Action 암호화 키가 정적 파일로 노출될 수 있다` });
    else if (m) add({ severity: "Info", advisory: "Unsafe distDir", file: f, line: t.slice(0, m.index).split("\n").length, why: `distDir "${m[1]}" 사용 — 정적으로 서빙되는 폴더 안이 아닌지 확인` });
    if (/output\s*:\s*["'`]standalone["'`]/.test(t) && !/unoptimized\s*:\s*true|loader\s*:/.test(t))
      add({ severity: "Info", advisory: "Image optimization DoS (self-hosted)", file: f, line: 1, why: "standalone(자가 호스팅) + 기본 이미지 로더 — 이미지 최적화 관련 권고 확인" });
  }

  for (const file of walk(root)) {
    const rel = path.relative(root, file);
    const t = fs.readFileSync(file, "utf8");
    if (t.includes("next-dec2026:ignore-file")) continue;
    const lineOf = (i: number) => t.slice(0, i).split("\n").length;

    // Server Action 안의 redirect()
    if (/^\s*["']use server["']/m.test(t)) {
      for (const m of t.matchAll(/\bredirect\s*\(/g))
        add({ severity: "High", advisory: "Credential disclosure via Server Action redirect chains", file: rel, line: lineOf(m.index!), why: "Server Action에서 redirect() — 리다이렉트 대상이 다시 외부로 리다이렉트하는 체인이 가능한지 확인" });
    }
    // 스트리밍 Route Handler (GET이 ReadableStream/스트림 응답)
    if (/(^|\/)route\.(m|c)?[jt]s$/.test(rel) && /export\s+(async\s+)?function\s+GET|export\s+const\s+GET/.test(t) && /ReadableStream|TransformStream|\.toDataStreamResponse|streamText|new Response\(\s*stream/.test(t) && !/export\s+(async\s+)?function\s+HEAD|export\s+const\s+HEAD/.test(t))
      add({ severity: "High", advisory: "DoS in automatic HEAD handling of streaming Route Handlers", file: rel, line: lineOf(t.search(/GET/)), why: "스트리밍 GET Route Handler (HEAD는 자동 처리됨) — 패치 전까지 이 경로가 대상" });
    // 외부 URL로 가는 next/link
    if (/from\s+["']next\/link["']/.test(t)) {
      for (const m of t.matchAll(/<Link\b[^>]*href=\{?["'`](https?:\/\/[^"'`]+)["'`]/g))
        add({ severity: "Medium", advisory: "XSS via cross-origin link prefetch", file: rel, line: lineOf(m.index!), why: `next/link가 외부 URL(${m[1]})을 가리킴 — 외부 링크는 <a>로 쓰거나 prefetch={false}` });
    }
  }
  return { version: ver, versionVerdict, hints };
}

function main() {
  const args = process.argv.slice(2);
  const root = path.resolve(args.find((a) => !a.startsWith("--")) ?? ".");
  const r = check(root);
  if (args.includes("--json")) { console.log(JSON.stringify(r, null, 2)); }
  else {
    console.log(`Next.js 2026-12-15 보안 릴리스 점검 — ${root}`);
    console.log(`${r.versionVerdict.ok ? "🟢" : "🔴"} 버전: ${r.versionVerdict.msg}\n`);
    if (!r.hints.length) console.log("노출 힌트 없음 (그래도 패치는 적용할 것)");
    for (const h of r.hints) console.log(`${h.severity === "High" ? "🔺" : h.severity === "Medium" ? "🔸" : "ℹ️ "} [${h.severity}] ${h.advisory}\n     ${h.file}:${h.line} — ${h.why}`);
    console.log("\n업그레이드: npm install next@16.5.2  (15.x는 next@15.5.31)");
  }
  process.exitCode = r.versionVerdict.ok ? 0 : 1;
}

main();
