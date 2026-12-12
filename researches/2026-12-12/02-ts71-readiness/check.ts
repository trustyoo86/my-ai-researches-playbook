// ts71-readiness:ignore-file — 이 파일은 탐지 패턴을 담고 있어 자기 자신은 검사하지 않는다
/**
 * TypeScript 7.0 / 7.1 전환 준비 점검기
 *
 * TypeScript 7.0(Go 네이티브 컴파일러)은 빠르지만 프로그래밍 API가 없어서, .vue/.svelte/.astro/.mdx
 * 타입 검사 도구와 typescript-eslint 같은 "TS API를 쓰는 도구"는 6.x에 머물러야 했다.
 * 7.1(RC 12/4, 정식은 12월 중순 예상)은 새 API(typescript/sync, /async, /fs, /ast …)와
 * "content mapper"(프레임워크 파일을 컴파일러에 보여 주는 플러그인)를 들여온다.
 *
 * 이 스크립트는 프로젝트를 훑어 "지금 7.0으로 가도 되는지 / 7.1을 기다려야 하는지 / 무엇을 바꿔야 하는지"를 표로 낸다.
 *
 *   pnpm example researches/2026-12-12/02-ts71-readiness/check.ts [프로젝트 경로] [--json]
 *   pnpm example researches/2026-12-12/02-ts71-readiness/check.ts researches/2026-12-12/02-ts71-readiness/fixture
 *
 * 판정은 공개 발표·기사 기준의 휴리스틱이다. 각 도구의 실제 지원 상태는 해당 저장소 릴리스 노트로 확인할 것.
 */
import fs from "node:fs";
import path from "node:path";

type Level = "OK" | "WAIT_71" | "ACTION" | "INFO";
interface Item { level: Level; topic: string; detail: string; files?: string[] }

const SKIP = new Set(["node_modules", ".git", "dist", "build", ".next", ".nuxt", ".svelte-kit", ".astro", "out", "coverage"]);

function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) { if (!SKIP.has(e.name)) walk(path.join(dir, e.name), out); }
    else out.push(path.join(dir, e.name));
  }
  return out;
}

const readJson = (f: string) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return undefined; } };
/** tsconfig는 주석·끝 쉼표를 허용하므로 대충 걷어 내고 읽는다 */
const readJsonc = (f: string) => {
  try {
    const t = fs.readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/,(\s*[}\]])/g, "$1");
    return JSON.parse(t);
  } catch { return undefined; }
};
const major = (range?: string) => { const m = range?.match(/(\d+)/); return m ? Number(m[1]) : undefined; };

// 프레임워크 파일 → 필요한 content mapper / 지금 쓰는 검사 도구
const FRAMEWORK: Record<string, { name: string; checker: string[]; mapper: string }> = {
  ".vue": { name: "Vue", checker: ["vue-tsc"], mapper: "@vue/content-mapper (예시 이름, npm 미게시)" },
  ".svelte": { name: "Svelte", checker: ["svelte-check"], mapper: "Svelte content mapper (PR 진행 중)" },
  ".astro": { name: "Astro", checker: ["@astrojs/check"], mapper: "Astro content mapper (프로토타입)" },
  ".mdx": { name: "MDX", checker: [], mapper: "MDX content mapper (프로토타입)" },
};

// TS 컴파일러 API를 직접 쓰는 패턴 (7.0에서 깨지고, 7.1에서는 새 진입점으로 옮겨야 함)
const API_PATTERNS: Array<{ re: RegExp; what: string }> = [
  { re: /from\s+["']typescript["']|require\(\s*["']typescript["']\s*\)/, what: "typescript 모듈 직접 import" },
  { re: /\bts\.(createProgram|createLanguageService|transpileModule|createSourceFile|forEachChild)\b/, what: "구 API 함수 호출" },
];

export function check(root: string): Item[] {
  const items: Item[] = [];
  const pkg = readJson(path.join(root, "package.json")) ?? {};
  const deps: Record<string, string> = { ...pkg.dependencies, ...pkg.devDependencies };
  const scripts: Record<string, string> = pkg.scripts ?? {};
  const files = walk(root);
  const rel = (f: string) => path.relative(root, f);

  // 0) 현재 TypeScript 버전
  const tsMajor = major(deps.typescript);
  items.push({ level: "INFO", topic: "typescript 버전", detail: deps.typescript ? `${deps.typescript} (메이저 ${tsMajor})` : "의존성에 없음" });
  if (deps["@typescript/typescript6"]) items.push({ level: "INFO", topic: "6.x 병행 설치", detail: "@typescript/typescript6가 있다 — 7.0의 API 공백을 메우는 임시 방식. 7.1 전환 후 제거 후보" });

  // 1) 프레임워크 파일
  const byExt = new Map<string, string[]>();
  for (const f of files) { const ext = path.extname(f); if (FRAMEWORK[ext]) byExt.set(ext, [...(byExt.get(ext) ?? []), rel(f)]); }
  for (const [ext, list] of byExt) {
    const fw = FRAMEWORK[ext];
    const usedCheckers = fw.checker.filter((c) => deps[c] || Object.values(scripts).some((s) => s.includes(c.replace(/^@astrojs\//, "astro "))));
    items.push({
      level: "WAIT_71",
      topic: `${fw.name} 파일 ${list.length}개`,
      detail: `tsc 7.0은 ${ext}를 검사하지 못한다. 7.1 정식 + ${fw.mapper} 이후 tsconfig에 등록하고 CLI는 --runExternalCode 필요` +
        (usedCheckers.length ? `. 지금은 ${usedCheckers.join(", ")}가 6.x API로 검사 중 — 해당 도구의 7.1 지원 공지 확인` : ""),
      files: list.slice(0, 5),
    });
  }

  // 2) TS API에 기대는 도구
  const apiTools = ["@typescript-eslint/parser", "typescript-eslint", "ts-morph", "ts-node", "@vue/language-core", "ts-patch", "typedoc"];
  const found = apiTools.filter((t) => deps[t]);
  if (found.length) items.push({ level: "WAIT_71", topic: "TS API 의존 도구", detail: `${found.join(", ")} — 7.0에서는 동작 불가(API 없음). 7.1 새 API 지원 여부를 각 도구에서 확인. typescript-eslint는 7.1 발표문에 언급 없음` });

  // 3) 내 코드가 TS API를 직접 쓰는지
  const apiUsers: string[] = [];
  for (const f of files) {
    if (!/\.(m|c)?[jt]sx?$/.test(f)) continue;
    const text = fs.readFileSync(f, "utf8");
    if (text.includes("ts71-readiness:ignore-file")) continue;
    const hits = API_PATTERNS.filter((p) => p.re.test(text)).map((p) => p.what);
    if (hits.length) apiUsers.push(`${rel(f)} (${[...new Set(hits)].join(", ")})`);
  }
  if (apiUsers.length) items.push({ level: "ACTION", topic: "TS 컴파일러 API 직접 사용", detail: "7.1의 API는 진입점이 나뉜 새 표면(typescript/sync·/async·/fs·/ast 등)이다. 이름만 같은 옛 API가 아니므로 코드 수정 필요", files: apiUsers.slice(0, 5) });

  // 4) tsconfig 옵션
  for (const f of files.filter((f) => /tsconfig(\.[\w-]+)?\.json$/.test(f))) {
    const cfg = readJsonc(f);
    const co = cfg?.compilerOptions ?? {};
    if (cfg?.compilerOptions?.plugins?.length)
      items.push({ level: "ACTION", topic: `${rel(f)} plugins`, detail: "compilerOptions.plugins(언어 서비스 플러그인)는 7.x 네이티브 서버에서 그대로 동작한다는 보장이 없다 — content mapper 또는 도구별 대안 확인" });
    if (typeof co.target === "string" && /^es(3|5)$/i.test(co.target))
      items.push({ level: "ACTION", topic: `${rel(f)} target ${co.target}`, detail: "6.0에서 폐기 예고된 낮은 target — 7.x 전환 전에 ES2017 이상으로" });
    if (co.moduleResolution && /^(node|node10|classic)$/i.test(co.moduleResolution))
      items.push({ level: "ACTION", topic: `${rel(f)} moduleResolution ${co.moduleResolution}`, detail: "6.0에서 폐기 예고 — bundler 또는 nodenext로" });
    if (co.baseUrl && !co.paths)
      items.push({ level: "INFO", topic: `${rel(f)} baseUrl`, detail: "baseUrl만으로 경로 해석하던 설정은 6.0부터 폐기 예고 — paths로 명시" });
  }

  // 5) 결론
  const wait = items.some((i) => i.level === "WAIT_71");
  const act = items.some((i) => i.level === "ACTION");
  items.push({
    level: wait || act ? "INFO" : "OK",
    topic: "결론",
    detail: !wait && !act ? "순수 TS 프로젝트로 보인다 — 7.0으로 지금 올려도 된다(typescript@7, CI의 tsc 시간 비교 권장)"
      : wait ? "7.1 정식(12월 중순 예상)과 각 도구의 지원 공지를 기다리자. 그 전까지는 ACTION 항목부터 정리"
      : "ACTION 항목을 고치면 7.0 전환 가능",
  });
  return items;
}

function main() {
  const args = process.argv.slice(2);
  const root = path.resolve(args.find((a) => !a.startsWith("--")) ?? ".");
  const items = check(root);
  if (args.includes("--json")) { console.log(JSON.stringify({ root, items }, null, 2)); return; }
  const icon: Record<Level, string> = { OK: "🟢", WAIT_71: "🟡", ACTION: "🔴", INFO: "ℹ️ " };
  console.log(`TypeScript 7.0/7.1 전환 점검 — ${root}\n`);
  for (const i of items) {
    console.log(`${icon[i.level]} ${i.level.padEnd(7)} ${i.topic}\n           ${i.detail}`);
    for (const f of i.files ?? []) console.log(`           · ${f}`);
  }
}

main();
