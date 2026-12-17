// vite-140097:ignore-file — 이 파일은 탐지 패턴을 담고 있어 자기 자신은 검사하지 않는다
/**
 * Vite 개발 서버 CVE-2026-140097(CVSS 9.1, 실제 악용 중, CISA KEV 12/11 등재) 점검기
 *
 * 네트워크에 노출된 Vite dev server에 조작한 요청을 보내면 파일을 읽거나 코드를 실행할 수 있다.
 * 기본값(localhost)만 쓰면 대상이 아니고, --host·server.host·프록시/터널로 열어 둔 경우가 위험하다.
 *
 *  ① 버전: lockfile(pnpm-lock.yaml / package-lock.json / yarn.lock)과 node_modules/vite에서 실제 버전을 찾아
 *     수정 버전(6.4.6 · 7.3.8 · 8.1.7 · 8.2.5 · 8.3.7 이상, 8.4.x)과 비교. 4.x·5.x는 수정판이 없다 → 6.4.6+로
 *  ② 노출: package.json 스크립트의 --host, vite.config의 server.host / preview.host, Dockerfile EXPOSE 5173,
 *     .devcontainer forwardPorts, docker-compose 포트 매핑
 *  ③ 흔적(--logs <파일>): 접근 로그에서 공개 탐지 규칙이 쓰는 요청 패턴(__vite-browser-external, __vite-optional-peer-dep)
 *
 *   pnpm example researches/2026-12-17/02-vite-exposure-check/check.ts <프로젝트 경로> [--logs access.log] [--json]
 *   pnpm example researches/2026-12-17/02-vite-exposure-check/check.ts --demo   # 임시 폴더에 취약 샘플을 만들어 점검
 *
 * exit 1 = 취약 버전이 있고 노출 설정도 있음, 또는 로그에 흔적이 있음.
 */
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const v = (s: string) => (s.match(/(\d+)\.(\d+)\.(\d+)/)?.slice(1).map(Number) ?? [0, 0, 0]);
const lt = (a: number[], b: number[]) => { for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] < b[i]; return false; };

/** 라인별 첫 수정 버전. undefined = 수정판 없음 */
export function fixedFor(ver: string): string | undefined {
  const [maj, min] = v(ver);
  if (maj < 6) return undefined;
  if (maj === 6) return "6.4.6";
  if (maj === 7) return "7.3.8";
  if (maj === 8) return min <= 1 ? "8.1.7" : min === 2 ? "8.2.5" : min === 3 ? "8.3.7" : "8.4.0";
  return "0.0.0"; // 9.x 이상은 이 권고 범위 밖으로 간주
}
export function isVulnerable(ver: string) {
  const f = fixedFor(ver);
  return f === undefined ? true : lt(v(ver), v(f));
}

function lockVersions(root: string): Map<string, string[]> {
  const found = new Map<string, string[]>();
  const add = (ver: string, where: string) => found.set(ver, [...(found.get(ver) ?? []), where]);
  const read = (f: string) => { try { return fs.readFileSync(path.join(root, f), "utf8"); } catch { return undefined; } };
  const pnpm = read("pnpm-lock.yaml");
  if (pnpm) for (const m of pnpm.matchAll(/^\s{2}['"]?\/?vite@(\d+\.\d+\.\d+)/gm)) add(m[1], "pnpm-lock.yaml");
  const npm = read("package-lock.json");
  if (npm) {
    try {
      const j = JSON.parse(npm);
      for (const [k, val] of Object.entries<any>(j.packages ?? {})) if (/(^|\/)node_modules\/vite$/.test(k) && val.version) add(val.version, `package-lock.json (${k})`);
    } catch {}
  }
  const yarn = read("yarn.lock");
  if (yarn) for (const m of yarn.matchAll(/^"?vite@[^\n]*:\n\s+version:? "?(\d+\.\d+\.\d+)/gm)) add(m[1], "yarn.lock");
  const nm = read("node_modules/vite/package.json");
  if (nm) try { add(JSON.parse(nm).version, "node_modules/vite"); } catch {}
  for (const vp of [read("node_modules/vite-plus/package.json")]) if (vp) try { const ver = JSON.parse(vp).version; if (lt(v(ver), [1, 5, 1])) add(`vite-plus@${ver}`, "node_modules/vite-plus"); } catch {}
  return found;
}

interface Exposure { file: string; detail: string }
function exposures(root: string): Exposure[] {
  const out: Exposure[] = [];
  const read = (f: string) => { try { return fs.readFileSync(path.join(root, f), "utf8"); } catch { return undefined; } };
  const pkg = read("package.json");
  if (pkg) for (const [name, cmd] of Object.entries<string>(JSON.parse(pkg).scripts ?? {}))
    if (/\b(vite|astro|nuxt|svelte-kit|vitepress|storybook)\b[^&|;]*--host\b/.test(cmd)) out.push({ file: "package.json", detail: `scripts.${name}: "${cmd}"` });
  for (const f of ["vite.config.ts", "vite.config.js", "vite.config.mjs", "vite.config.mts", "astro.config.mjs", "nuxt.config.ts", "vitest.config.ts"]) {
    const t = read(f);
    if (!t) continue;
    for (const m of t.matchAll(/\b(server|preview)\s*:\s*\{[^}]*?\bhost\s*:\s*(true|["'`][^"'`]+["'`])/gs)) {
      const val = m[2];
      if (val === "true" || /0\.0\.0\.0|::/.test(val) || !/localhost|127\.0\.0\.1/.test(val)) out.push({ file: f, detail: `${m[1]}.host: ${val}` });
    }
    if (/allowedHosts\s*:\s*true/.test(t)) out.push({ file: f, detail: "server.allowedHosts: true (Host 검사 끔)" });
  }
  for (const f of ["Dockerfile", "Dockerfile.dev", "docker-compose.yml", "compose.yaml", ".devcontainer/devcontainer.json"]) {
    const t = read(f);
    if (!t) continue;
    if (/EXPOSE\s+(5173|4173|24678)/.test(t)) out.push({ file: f, detail: "Vite 기본 포트를 EXPOSE" });
    if (/["']?\d*:?(5173|4173):(5173|4173)["']?/.test(t) && !/127\.0\.0\.1:/.test(t)) out.push({ file: f, detail: "Vite 포트를 모든 인터페이스로 매핑" });
    if (/forwardPorts[^\]]*\b(5173|4173)\b/.test(t)) out.push({ file: f, detail: "devcontainer forwardPorts에 Vite 포트 (공개 포워딩이면 위험)" });
  }
  return out;
}

function logHits(file: string) {
  const re = /__vite-browser-external|__vite-optional-peer-dep/;
  const lines = fs.readFileSync(file, "utf8").split("\n");
  return lines.map((l, i) => ({ line: i + 1, text: l })).filter((x) => re.test(x.text));
}


/**
 * --demo: 일부러 취약하게 만든 샘플 프로젝트를 임시 폴더에 만들어 점검한다.
 * (샘플 lockfile을 저장소에 커밋하면 Dependabot이 진짜 취약점 알림을 띄우므로 실행할 때만 만든다)
 */
function makeDemo(): { root: string; logs: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vite-140097-demo-"));
  const files: Record<string, string> = {
  "package.json": "{ \"name\": \"vite-exposure-fixture\", \"private\": true, \"scripts\": { \"dev\": \"vite --host 0.0.0.0\", \"build\": \"vite build\" }, \"devDependencies\": { \"vite\": \"^8.3.0\" } }\n",
  "package-lock.json": "{ \"name\": \"vite-exposure-fixture\", \"lockfileVersion\": 3, \"packages\": { \"\": { \"name\": \"vite-exposure-fixture\" }, \"node_modules/vite\": { \"version\": \"8.3.5\" }, \"node_modules/storybook/node_modules/vite\": { \"version\": \"5.4.10\" } } }\n",
  "vite.config.mjs": "export default { server: { host: true, port: 5173 }, preview: { host: \"localhost\" } };\n",
  "Dockerfile": "FROM node:24\nWORKDIR /app\nEXPOSE 5173\nCMD [\"npm\",\"run\",\"dev\"]\n",
  "access.log": "203.0.113.7 - - [12/Dec/2026:03:12:44 +0000] \"GET /src/main.ts HTTP/1.1\" 200 812\n198.51.100.23 - - [12/Dec/2026:03:14:02 +0000] \"GET /@id/__vite-browser-external:EXAMPLE-ONLY HTTP/1.1\" 200 233\n203.0.113.7 - - [12/Dec/2026:03:15:10 +0000] \"GET /favicon.ico HTTP/1.1\" 404 0\n"
};
  for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(root, name), body);
  return { root, logs: path.join(root, "access.log") };
}

function main() {
  const args = process.argv.slice(2);
  const demo = args.includes("--demo") ? makeDemo() : undefined;
  const li = args.indexOf("--logs");
  const logs = demo?.logs ?? (li >= 0 ? args[li + 1] : undefined);
  const root = demo?.root ?? path.resolve(args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--logs") ?? ".");
  const versions = lockVersions(root);
  const exp = exposures(root);
  const hits = logs ? logHits(logs) : [];

  const vuln = [...versions.keys()].filter((ver) => ver.startsWith("vite-plus@") || isVulnerable(ver));
  if (args.includes("--json")) { console.log(JSON.stringify({ root, versions: Object.fromEntries(versions), vulnerable: vuln, exposures: exp, logHits: hits }, null, 2)); }
  else {
    console.log(`Vite CVE-2026-140097 점검 — ${root}\n`);
    console.log("① 버전");
    if (!versions.size) console.log("  vite를 찾지 못함 (lockfile·node_modules 없음)");
    for (const [ver, where] of versions) {
      const bad = ver.startsWith("vite-plus@") || isVulnerable(ver);
      const f = ver.startsWith("vite-plus@") ? "1.5.1" : fixedFor(ver);
      console.log(`  ${bad ? "🔴" : "🟢"} ${ver.startsWith("vite-plus@") ? ver : "vite@" + ver}  ${bad ? `→ ${f ?? "이 라인은 수정판 없음, 6.4.6 이상으로"}` : "수정됨"}  (${[...new Set(where)].join(", ")})`);
    }
    console.log("\n② 네트워크 노출 설정");
    if (!exp.length) console.log("  찾지 못함 (localhost 기본값으로 보임 — 터널·리버스 프록시는 따로 확인)");
    for (const e of exp) console.log(`  ⚠️  ${e.file}: ${e.detail}`);
    if (logs) {
      console.log(`\n③ 로그 흔적 (${logs})`);
      if (!hits.length) console.log("  공개 탐지 패턴 없음");
      for (const h of hits.slice(0, 10)) console.log(`  ⛔ ${h.line}행: ${h.text.slice(0, 160)}`);
      if (hits.length) console.log("  → 개발 머신에서 자격 증명(에이전트 로그인, SSH 키, 클라우드 키)이 털렸을 수 있다. 머신 점검 후 키 교체");
    }
  }
  const risky = (vuln.length > 0 && exp.length > 0) || hits.length > 0;
  if (!args.includes("--json")) console.log(`\n결론: ${risky ? "🔴 조치 필요" : vuln.length ? "🟡 버전은 올리고, 개발 서버는 계속 localhost로만" : "🟢 이 점검 범위에서는 문제 없음"}`);
  process.exitCode = risky ? 1 : 0;
}

main();
