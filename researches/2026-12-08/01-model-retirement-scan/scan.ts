// 코드 속 하드코딩된 모델 ID를 여러 회사의 은퇴 일정과 대조하는 오프라인 스캐너.
// 12/1 예제(01-model-lifecycle-check)는 Claude Models API를 실시간으로 물어봤다면, 이것은 키 없이 레포를 훑는다.
//   - OpenAI: gpt-5 / gpt-5-mini / gpt-5-nano / gpt-5-pro / o3 / o3-pro (+ 날짜 스냅샷) → 2026-12-11 API 종료
//   - Anthropic: claude-sonnet-4-5 → 2026-12-01 은퇴(이미 에러), claude-opus-4-5 → 2027-01-22 은퇴 예정
//   - Google: gemini-2.5-pro → 2026-12-01부터 gemini-3.8-flash로 자동 라우팅(과금도 그 요금)
//
// 실행 (키 불필요)
//   pnpm example researches/2026-12-08/01-model-retirement-scan/scan.ts ../my-next-app
//   pnpm example researches/2026-12-08/01-model-retirement-scan/scan.ts . --warn-days 60 --today 2026-12-08
//   CI: 이미 은퇴했거나 --fail-days(기본 14일) 안에 은퇴하는 ID가 있으면 exit 1
//
// ⚠️ 아래 표는 2026-12-08 기준 공개 자료(각 사 deprecations 페이지와 보도)를 옮긴 것이다. 대체 모델 이름은 보도마다
//    달랐다(gpt-6.2-sol / gpt-5.6-sol 등). 반드시 공식 페이지에서 다시 확인하고 RETIREMENTS를 고칠 것.
// model-scan:ignore-file
import { readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, relative } from "node:path";

interface Retirement {
  provider: "openai" | "anthropic" | "google";
  ids: RegExp; // 별칭 + 날짜 스냅샷
  date: string; // YYYY-MM-DD
  effect: "error" | "rerouted";
  replacement: string;
  source: string;
}

const RETIREMENTS: Retirement[] = [
  // OpenAI — 6/11 공지, 12/11 종료. 대체는 deprecations 페이지 기준으로 확인할 것
  { provider: "openai", ids: /\bgpt-5(?:-\d{4}-\d{2}-\d{2})?\b(?![-.](?:mini|nano|pro|\d))/, date: "2026-12-11", effect: "error", replacement: "gpt-6.2-sol (공식 페이지 확인)", source: "platform.openai.com/docs/deprecations" },
  { provider: "openai", ids: /\bgpt-5-mini(?:-\d{4}-\d{2}-\d{2})?\b/, date: "2026-12-11", effect: "error", replacement: "gpt-6.1-terra (공식 페이지 확인)", source: "platform.openai.com/docs/deprecations" },
  { provider: "openai", ids: /\bgpt-5-nano(?:-\d{4}-\d{2}-\d{2})?\b/, date: "2026-12-11", effect: "error", replacement: "gpt-6-luna (공식 페이지 확인)", source: "platform.openai.com/docs/deprecations" },
  { provider: "openai", ids: /\bgpt-5-pro(?:-\d{4}-\d{2}-\d{2})?\b/, date: "2026-12-11", effect: "error", replacement: "gpt-6.2-sol + reasoning.mode: pro (Responses API)", source: "platform.openai.com/docs/deprecations" },
  { provider: "openai", ids: /(?<![\w-])o3(?:-\d{4}-\d{2}-\d{2})?(?![\w-])/, date: "2026-12-11", effect: "error", replacement: "gpt-6.2-sol (공식 페이지 확인)", source: "platform.openai.com/docs/deprecations" },
  { provider: "openai", ids: /(?<![\w-])o3-pro(?:-\d{4}-\d{2}-\d{2})?(?![\w-])/, date: "2026-12-11", effect: "error", replacement: "gpt-6.2-sol + reasoning.mode: pro", source: "platform.openai.com/docs/deprecations" },
  // Anthropic
  { provider: "anthropic", ids: /\bclaude-sonnet-4-5(?:-\d{8})?\b/, date: "2026-12-01", effect: "error", replacement: "현재 Sonnet 모델 (Models API로 확인)", source: "platform.claude.com/docs/en/release-notes/overview" },
  { provider: "anthropic", ids: /\bclaude-opus-4-5(?:-\d{8})?\b/, date: "2027-01-22", effect: "error", replacement: "현재 Opus 모델 (Models API로 확인)", source: "platform.claude.com/docs/en/about-claude/model-deprecations" },
  // Google
  { provider: "google", ids: /\bgemini-2\.5-pro\b/, date: "2026-12-01", effect: "rerouted", replacement: "gemini-3.8-flash로 자동 라우팅 중 — 명시적으로 바꿀 것", source: "ai.google.dev/gemini-api/docs/changelog" },
];

const EXTS = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".json", ".yaml", ".yml", ".toml", ".py", ".md", ".env", ".example"]);
const SKIP = new Set(["node_modules", ".git", ".next", "dist", "build", "out", "coverage", ".turbo", ".vercel"]);

function* walk(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) yield* walk(p);
    else if (st.size < 1_000_000 && (EXTS.has(extname(p)) || name.startsWith(".env"))) yield p;
  }
}

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

export interface Finding {
  file: string;
  line: number;
  id: string;
  rule: Retirement;
  daysLeft: number;
}

export function scanText(file: string, text: string, today: string): Finding[] {
  const out: Finding[] = [];
  text.split("\n").forEach((line, i) => {
    for (const r of RETIREMENTS) {
      const m = line.match(r.ids);
      if (m) out.push({ file, line: i + 1, id: m[0], rule: r, daysLeft: daysBetween(today, r.date) });
    }
  });
  return out;
}

function main() {
  const args = process.argv.slice(2);
  const opt = (name: string, def: string) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : def;
  };
  const today = opt("--today", new Date().toISOString().slice(0, 10));
  const warnDays = Number(opt("--warn-days", "60"));
  const failDays = Number(opt("--fail-days", "14"));
  const root = args.find((a, i) => !a.startsWith("--") && !["--today", "--warn-days", "--fail-days"].includes(args[i - 1])) ?? ".";

  const findings: Finding[] = [];
  for (const f of walk(root)) {
    const text = readFileSync(f, "utf8");
    if (text.includes("model-scan:ignore-file")) continue;
    findings.push(...scanText(relative(root, f) || f, text, today));
  }

  const relevant = findings.filter((f) => f.daysLeft <= warnDays).sort((a, b) => a.daysLeft - b.daysLeft);
  console.log(`기준일 ${today} · 경고 ${warnDays}일 · 실패 ${failDays}일\n`);
  if (!relevant.length) {
    console.log("✅ 은퇴했거나 곧 은퇴할 모델 ID 없음");
    return;
  }
  for (const f of relevant) {
    const when = f.daysLeft < 0 ? `${-f.daysLeft}일 전 ${f.rule.effect === "error" ? "종료(호출 시 에러)" : "자동 라우팅 시작"}` : f.daysLeft === 0 ? "오늘 종료" : `D-${f.daysLeft}`;
    const icon = f.daysLeft <= failDays ? "⛔" : "⚠️ ";
    console.log(`${icon} ${f.file}:${f.line}  ${f.id}  [${f.rule.provider}] ${when} (${f.rule.date})\n      → ${f.rule.replacement}   출처: ${f.rule.source}`);
  }
  const failing = relevant.filter((f) => f.daysLeft <= failDays).length;
  console.log(`\n${relevant.length}곳 발견, 그중 ${failing}곳이 ${failDays}일 이내(또는 이미 은퇴)`);
  if (failing) process.exit(1);
}

main();
