// node-patch-audit:ignore-file — 이 파일은 패턴 정의를 담고 있어 힌트 검사에서 제외
/**
 * Node.js 2026-12-09 보안 릴리스 점검기
 *
 * 레포 안에서 "어떤 Node 버전으로 돌고 있는지" 적힌 곳을 모두 찾아
 * 12/9 패치 버전(22.24.0 / 24.24.0 / 26.15.0)보다 낮은지 확인한다.
 * 함께, 이번 릴리스에서 고위험으로 꼽힌 코드 패턴(HTTP/2 respondWithFD,
 * SNI 컨텍스트 추가, 프록시 설정)을 쓰는 파일도 표시한다.
 *
 *   pnpm example researches/2026-12-10/01-node-patch-audit/audit.ts [dir] [--json] [--strict]
 *
 * 찾는 곳: .nvmrc, .node-version, .tool-versions, package.json(engines.node, volta.node),
 *          Dockerfile*(FROM node:…), .github/workflows/*.yml(node-version:), 지금 돌고 있는 process.version
 *
 * exit 1 = 패치 미만 버전 또는 EOL 라인(20, 25 등)이 하나라도 있음.
 * --strict = "26"처럼 메이저만 적힌 핀(어느 패치가 깔릴지 모름)도 실패로 본다.
 *
 * 한계: 범위 표기(">=22")는 "하한이 패치 미만"인지로만 판단한다. lockfile·CI 캐시·
 * 서버리스 런타임 설정(vercel.json, AWS Lambda runtime 등)은 보지 않는다.
 */
import fs from "node:fs";
import path from "node:path";

// 2026-12-09 보안 릴리스의 각 라인 최소 안전 버전
const FIXED: Record<number, string> = { 22: "22.24.0", 24: "24.24.0", 26: "26.15.0" };
// 보안 패치를 받지 않는 라인(홀수 Current 종료분 포함). 프로젝트 정책상 EOL은 항상 영향 받음으로 간주.
const isEol = (major: number) => !(major in FIXED) && major < 27;

type Status = "OK" | "OUTDATED" | "EOL" | "UNPINNED" | "UNKNOWN";
interface Finding { file: string; line: number; raw: string; version: string; status: Status; note: string }
interface Hint { file: string; line: number; pattern: string; why: string }

const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "build", ".next", "out", "coverage"]);

function cmp(a: number[], b: number[]) {
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) - (b[i] ?? 0);
  return 0;
}

/** "v24.23.0", "24", "lts/*", ">=22.12", "^24.1", "26.x" → 판정 */
export function judge(rawIn: string): { version: string; status: Status; note: string } {
  const raw = rawIn.trim().replace(/^["']|["']$/g, "");
  if (/^lts\/|^lts$|^latest$|^current$|^node$/i.test(raw))
    return { version: raw, status: "UNPINNED", note: "별칭 — 설치 시점에 따라 달라짐. 설치 후 node -v로 확인" };
  const m = raw.match(/(\d+)(?:\.(\d+|x|\*))?(?:\.(\d+|x|\*))?/);
  if (!m) return { version: raw, status: "UNKNOWN", note: "버전을 읽지 못함" };
  const major = Number(m[1]);
  const partsGiven = [m[2], m[3]].filter((p) => p !== undefined && /\d/.test(p)).length;
  if (isEol(major)) return { version: raw, status: "EOL", note: `Node ${major}는 보안 패치 대상이 아님 → 22/24/26 LTS로 이전` };
  const fixed = FIXED[major];
  if (!fixed) return { version: raw, status: "UNKNOWN", note: `Node ${major}: 이번 릴리스 표에 없는 라인` };
  if (partsGiven < 2) {
    return { version: raw, status: "UNPINNED", note: `메이저/마이너만 지정 — ${fixed} 이상이 깔리는지 CI 로그에서 확인` };
  }
  const v = [major, Number(m[2]), Number(m[3])];
  const f = fixed.split(".").map(Number);
  const isRange = /^[>^~]/.test(raw);
  if (cmp(v, f) >= 0) return { version: raw, status: "OK", note: `≥ ${fixed}` };
  return {
    version: raw,
    status: "OUTDATED",
    note: isRange ? `범위 하한이 ${fixed} 미만 — 하한을 ${fixed}로 올리기` : `${fixed}로 올리기`,
  };
}

function walk(dir: string, out: string[] = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) {
      if (SKIP_DIRS.has(e.name)) continue;
      walk(path.join(dir, e.name), out);
    } else out.push(path.join(dir, e.name));
  }
  return out;
}

const lineOf = (text: string, idx: number) => text.slice(0, idx).split("\n").length;

export function scanFile(file: string, rel: string): Finding[] {
  const base = path.basename(file);
  const text = fs.readFileSync(file, "utf8");
  const found: Finding[] = [];
  const push = (raw: string, idx: number) => found.push({ file: rel, line: lineOf(text, idx), raw, ...judge(raw) });

  if (base === ".nvmrc" || base === ".node-version") {
    const first = text.split("\n").find((l) => l.trim() && !l.trim().startsWith("#"));
    if (first) push(first.trim(), text.indexOf(first));
  } else if (base === ".tool-versions") {
    for (const m of text.matchAll(/^(?:nodejs|node)\s+(\S+)/gm)) push(m[1], m.index!);
  } else if (base === "package.json") {
    try {
      const pkg = JSON.parse(text);
      for (const [key, val] of [["engines", pkg.engines?.node], ["volta", pkg.volta?.node]] as const) {
        if (typeof val !== "string") continue;
        // "||"로 이어진 범위는 가장 낮은 하한 하나만 보면 충분
        const lowest = val.split("||").map((s: string) => s.trim()).sort()[0];
        push(lowest, Math.max(0, text.indexOf(`"${key}"`)));
      }
    } catch { /* 깨진 package.json은 건너뜀 */ }
  } else if (/^Dockerfile/i.test(base) || base.endsWith(".dockerfile")) {
    for (const m of text.matchAll(/^\s*FROM\s+(?:--platform=\S+\s+)?(?:[\w.\-/]+\/)?node:([^\s@]+)/gim)) {
      const tag = m[1];
      if (/^(lts|current|latest|alpine|slim|bookworm|bullseye|trixie)/.test(tag)) push("lts", m.index!);
      else push(tag.split("-")[0], m.index!);
    }
  } else if (/\.github[\\/]workflows[\\/].+\.ya?ml$/.test(rel)) {
    for (const m of text.matchAll(/node-version:\s*([^\n#]+)/g)) {
      const v = m[1].trim();
      if (v.startsWith("${{")) continue; // matrix 변수는 아래 matrix 줄에서 잡힘
      if (v.startsWith("[")) for (const item of v.slice(1, -1).split(",")) push(item.trim(), m.index!);
      else push(v, m.index!);
    }
    for (const m of text.matchAll(/^\s*node(?:-version)?:\s*\[([^\]]+)\]/gm)) {
      for (const item of m[1].split(",")) push(item.trim(), m.index!);
    }
  }
  return found;
}

// 이번 릴리스에서 고위험으로 소개된 경로를 쓰는 코드 — "업그레이드 우선순위"를 정하는 힌트일 뿐 취약 판정이 아님
const HINTS: Array<{ re: RegExp; pattern: string; why: string }> = [
  { re: /respondWithFD\s*\(/g, pattern: "http2 respondWithFD", why: "스트림 리셋 시 크래시(CVE-2026-143941, 7.5) 경로" },
  { re: /\.addContext\s*\(|SNICallback/g, pattern: "TLS SNI 컨텍스트", why: "SNI 컨텍스트 처리 결함(CVE-2026-143938/143940) — mTLS 다중 호스트 서버" },
  { re: /createSecureServer\s*\(|http2\.createServer\s*\(/g, pattern: "HTTP/2 서버", why: "HTTP/2 관련 다수 수정(메모리·GOAWAY)" },
  { re: /NODE_USE_ENV_PROXY|HTTPS?_PROXY|ERR_PROXY_/g, pattern: "프록시 설정", why: "프록시 오류 메시지에 자격 증명 노출(CVE-2026-144275)" },
];

export function scanHints(file: string, rel: string): Hint[] {
  if (!/\.(m|c)?[jt]sx?$/.test(file)) return [];
  const text = fs.readFileSync(file, "utf8");
  if (text.includes("node-patch-audit:ignore-file")) return [];
  const hints: Hint[] = [];
  for (const h of HINTS) for (const m of text.matchAll(h.re)) hints.push({ file: rel, line: lineOf(text, m.index!), pattern: h.pattern, why: h.why });
  return hints;
}

function main() {
  const args = process.argv.slice(2);
  const json = args.includes("--json");
  const strict = args.includes("--strict");
  const root = path.resolve(args.find((a) => !a.startsWith("--")) ?? ".");

  const findings: Finding[] = [];
  const hints: Hint[] = [];
  for (const f of walk(root)) {
    const rel = path.relative(root, f);
    findings.push(...scanFile(f, rel));
    hints.push(...scanHints(f, rel));
  }
  findings.push({ file: "(이 프로세스)", line: 0, raw: process.version, ...judge(process.version) });

  const bad = findings.filter((f) => f.status === "OUTDATED" || f.status === "EOL" || (strict && f.status === "UNPINNED"));

  if (json) {
    console.log(JSON.stringify({ root, fixed: FIXED, findings, hints, failed: bad.length > 0 }, null, 2));
  } else {
    const icon: Record<Status, string> = { OK: "🟢", OUTDATED: "🔴", EOL: "⛔", UNPINNED: "🟡", UNKNOWN: "⚪" };
    console.log(`Node.js 2026-12-09 보안 릴리스 점검 — 안전 버전: ${Object.values(FIXED).join(" / ")}\n`);
    for (const f of findings) console.log(`${icon[f.status]} ${f.status.padEnd(8)} ${f.file}${f.line ? `:${f.line}` : ""}  ${f.raw}  — ${f.note}`);
    if (hints.length) {
      console.log("\n우선 업그레이드 힌트 (해당 경로를 쓰는 코드):");
      for (const h of hints) console.log(`  · ${h.file}:${h.line}  [${h.pattern}] ${h.why}`);
    }
    console.log(`\n결과: ${bad.length ? `실패 ${bad.length}건` : "통과"}${strict ? " (--strict)" : ""}`);
  }
  process.exitCode = bad.length ? 1 : 0;
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("audit.ts")) main();
