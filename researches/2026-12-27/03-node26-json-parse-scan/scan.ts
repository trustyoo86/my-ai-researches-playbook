/**
 * CVE-2026-143945 점검: 폴더에서 Node.js 26 버전 고정을 찾는다.
 *
 *   pnpm example researches/2026-12-27/03-node26-json-parse-scan/scan.ts [폴더]
 *
 * 영향: 26.0.0 ~ 26.15.0. 수정: 26.15.1. 22와 24는 영향 없음.
 * 정적 검색이라 실행 중인 버전은 알 수 없다. 서버에서는 node --version으로 확인한다.
 */
import { readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

type Verdict = "취약" | "확인 필요" | "안전";

export function judge(raw: string): Verdict | null {
  const m = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(raw.trim());
  if (!m) return null;
  const [major, minor, patch] = [Number(m[1]), m[2], m[3]];
  if (major === 27) return "확인 필요"; // alpha.0.4.0부터 수정됨
  if (major !== 26) return "안전"; // 이 CVE에 대해서만
  if (minor === undefined) return "확인 필요"; // 26 → 이미지를 언제 받았는지에 달림
  if (Number(minor) !== 15) return Number(minor) < 15 ? "취약" : "안전";
  if (patch === undefined) return "확인 필요";
  return Number(patch) >= 1 ? "안전" : "취약";
}

const SKIP = new Set(["node_modules", ".git", "dist", ".next"]);

function* walk(dir: string): Generator<string> {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory() && !SKIP.has(e.name)) yield* walk(join(dir, e.name));
    else if (e.isFile()) yield join(dir, e.name);
  }
}

function pins(file: string): string[] {
  const name = basename(file);
  const read = () => readFileSync(file, "utf8");
  if (name === ".nvmrc" || name === ".node-version") return [read().trim()];
  if (/^(Dockerfile|Containerfile)/.test(name) || name.endsWith(".Dockerfile")) {
    return [...read().matchAll(/^\s*FROM\s+(?:--platform=\S+\s+)?(?:\S+\/)?node:(\S+)/gim)].map((m) => m[1]!);
  }
  if (/\.ya?ml$/.test(name)) return [...read().matchAll(/node-version:\s*["']?(v?\d[\w.]*)/g)].map((m) => m[1]!);
  return [];
}

const root = process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), "fixtures");
let vulnerable = 0;
for (const file of walk(root)) {
  for (const pin of pins(file)) {
    const verdict = judge(pin) ?? "확인 필요";
    if (verdict === "취약") vulnerable++;
    console.log(`${verdict}\t${relative(root, file)}\t${pin}`);
  }
}
console.log(`\n이 스크립트를 돌린 Node: ${process.version} → ${judge(process.version)}`);
console.log(`취약한 고정: ${vulnerable}곳`);
if (process.argv[2] && vulnerable > 0) process.exitCode = 1;
