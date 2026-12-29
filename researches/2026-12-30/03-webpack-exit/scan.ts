// Next.js 프로젝트에서 webpack에 기대는 곳을 찾는다. 사용: npm run scan -- <프로젝트 경로>
// 정적 검색이다. 설정을 감싸는 패키지(withXxx)가 webpack 설정을 넣는 경우는 놓칠 수 있다.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(process.argv[2] ?? import.meta.dirname);
const read = (f: string) => (existsSync(path.join(root, f)) ? readFileSync(path.join(root, f), "utf8") : "");
const found: { where: string; what: string; next: string }[] = [];
const add = (where: string, what: string, next: string) => found.push({ where, what, next });

// 패턴 → 옮길 곳. 공식 마이그레이션 가이드의 표에서 자주 쓰는 것만 골랐다.
const MOVES: [RegExp, string][] = [
  [/DefinePlugin/, "compiler.define (JSON.stringify를 벗긴다)"],
  [/resolve\.alias|alias\s*:/, "turbopack.resolveAlias (폴더는 '@x/*' 형태까지 적는다)"],
  [/resolve\.fallback|fallback\s*:/, "resolveAlias의 { browser: false } (16.4 이상)"],
  [/@svgr\/webpack/, "turbopack.rules + as: '*.js'"],
  [/raw-loader|asset\/source/, "rules의 type: 'text' (16.4 이상)"],
  [/file-loader|asset\/resource/, "rules의 type: 'asset' (16.2 이상)"],
  [/ProvidePlugin/, "필요한 파일에서 직접 import"],
  [/NormalModuleReplacementPlugin/, "turbopack.resolveAlias"],
  [/ESLintWebpackPlugin|eslint-webpack-plugin/, "ESLint CLI를 별도 스크립트로"],
  [/IgnorePlugin|ContextReplacementPlugin|\.apply\(compiler/, "자동 대응 없음. 가이드의 Custom webpack plugins 참고"],
];
const PACKAGES: Record<string, string> = {
  "next-pwa": "네이티브 서비스 워커 번들링 또는 별도 Workbox 단계",
  "workbox-webpack-plugin": "별도 Workbox 빌드 단계",
  "@next/bundle-analyzer": "next build --analyze (16.4 이상)",
  "@sentry/webpack-plugin": "@sentry/nextjs의 withSentryConfig",
  "next-transpile-modules": "transpilePackages",
};

const pkg = JSON.parse(read("package.json") || "{}");
const deps: Record<string, string> = { ...pkg.dependencies, ...pkg.devDependencies };
if (!deps.next) {
  console.error(`${root}: package.json에 next가 없습니다.`);
  process.exit(2);
}

for (const [name, cmd] of Object.entries<string>(pkg.scripts ?? {})) {
  if (/\bnext\b.*--webpack/.test(cmd)) add(`package.json scripts.${name}`, "--webpack", "플래그를 빼고 빌드해 본다");
}
for (const [name, to] of Object.entries(PACKAGES)) if (deps[name]) add("package.json", name, to);

for (const f of ["next.config.js", "next.config.mjs", "next.config.ts"]) {
  const src = read(f).replace(/^\s*\/\/.*$/gm, "");
  if (!src) continue;
  if (/\bwebpack\s*(\(|:)/.test(src)) {
    add(f, "webpack 설정", "플래그 없이 빌드하면 16에서는 오류로 멈춘다");
    if (/\bturbopack\s*:\s*\{\s*\}/.test(src)) add(f, "빈 turbopack: {}", "오류만 꺼질 뿐 webpack 설정은 적용되지 않는다");
    for (const [re, to] of MOVES) {
      const hit = src.match(re)?.[0];
      if (hit) add(f, hit.replace(/\s*:$/, ""), to);
    }
  }
  if (/define(Server)?\s*:\s*\{[^}]*JSON\.stringify/.test(src)) add(f, "compiler.define 안의 JSON.stringify", "벗긴다. 문자열에 따옴표가 한 겹 더 생긴다");
}

const wf = path.join(root, ".github/workflows");
if (existsSync(wf)) {
  for (const f of readdirSync(wf)) if (/next\b.*--webpack/.test(readFileSync(path.join(wf, f), "utf8"))) add(`.github/workflows/${f}`, "--webpack", "플래그를 빼고 빌드해 본다");
}

console.log(`${root} (next ${deps.next})`);
if (!found.length) console.log("webpack에 기대는 곳을 찾지 못했습니다. 그래도 next build 로그에 (Turbopack)이 찍히는지 확인하세요.");
for (const x of found) console.log(`- ${x.where}: ${x.what}\n    → ${x.next}`);
process.exitCode = found.length ? 1 : 0;
