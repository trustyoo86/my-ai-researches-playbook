// Claude Models API의 lifecycle / retires_at으로 "내 코드가 쓰는 모델 ID가 곧 죽는가"를 CI에서 잡는 스크립트.
// 2026-11-30: claude-sonnet-4-5 은퇴(요청 시 에러), Opus 4.8 fast mode 제거, Opus 4.5는 2027-01-22 은퇴 예정.
//
// 사용법
//   pnpm example researches/2026-12-01/01-model-lifecycle-check/check-models.ts [스캔할 폴더=.] [--days 60] [--fixture]
//   --fixture : API 키 없이, 2026-11-30 릴리스 노트 기준 샘플 카탈로그로 동작 확인
// 종료 코드: retired 모델 사용 또는 N일 이내 은퇴 예정 모델 사용 시 1 (CI 실패용)
//
// 출처: https://platform.claude.com/docs/en/api/http/beta/models/list (lifecycle, deprecated_at, retires_at)
//       https://platform.claude.com/docs/en/release-notes/api (2026-11-30)
import "dotenv/config";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, extname } from "node:path";

type Lifecycle = "active" | "deprecated" | "retired";
interface ModelInfo {
  id: string;
  display_name: string;
  lifecycle: Lifecycle;
  deprecated_at: string | null;
  retires_at: string | null;
}

const args = process.argv.slice(2);
const useFixture = args.includes("--fixture");
const daysIdx = args.indexOf("--days");
const warnDays = daysIdx >= 0 ? Number(args[daysIdx + 1]) : 60;
const root = args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--days") ?? ".";

// --fixture용 샘플 (2026-11-30 릴리스 노트 기준으로 손으로 만든 값 — 실제 응답이 아님)
const FIXTURE: ModelInfo[] = [
  { id: "claude-opus-5-5", display_name: "Claude Opus 5.5", lifecycle: "active", deprecated_at: null, retires_at: null },
  { id: "claude-sonnet-5-5", display_name: "Claude Sonnet 5.5", lifecycle: "active", deprecated_at: null, retires_at: null },
  { id: "claude-opus-4-5-20251101", display_name: "Claude Opus 4.5", lifecycle: "deprecated", deprecated_at: "2026-11-23T00:00:00Z", retires_at: "2027-01-22T00:00:00Z" },
  { id: "claude-sonnet-4-5-20250929", display_name: "Claude Sonnet 4.5", lifecycle: "retired", deprecated_at: "2026-09-30T00:00:00Z", retires_at: "2026-11-30T00:00:00Z" },
];

async function listAllModels(): Promise<ModelInfo[]> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error("ANTHROPIC_API_KEY가 없습니다. 키 없이 보려면 --fixture");
  const out: ModelInfo[] = [];
  let after: string | null = null;
  do {
    // retired는 명시적으로 요청해야만 목록에 나온다 (기본값은 active + deprecated)
    const qs = new URLSearchParams({ limit: "1000" });
    for (const l of ["active", "deprecated", "retired"]) qs.append("lifecycle", l);
    if (after) qs.set("after_id", after);
    const res = await fetch(`https://api.anthropic.com/v1/models?${qs}`, {
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01" },
    });
    if (!res.ok) throw new Error(`GET /v1/models ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const page = (await res.json()) as { data: ModelInfo[]; has_more: boolean; last_id: string | null };
    out.push(...page.data);
    after = page.has_more ? page.last_id : null;
  } while (after);
  return out;
}

// 코드에서 claude-* 모델 ID 문자열을 긁어온다 (node_modules·.git·out 제외)
const EXT = new Set([".ts", ".tsx", ".js", ".mjs", ".cjs", ".json", ".py", ".yaml", ".yml", ".toml", ".env"]);
const SKIP = new Set(["node_modules", ".git", "out", "dist", ".next"]);
function scan(dir: string, hits = new Map<string, Set<string>>()) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) scan(p, hits);
    else if (EXT.has(extname(name)) || name.startsWith(".env")) {
      if (p.endsWith("check-models.ts")) continue; // 이 파일의 FIXTURE는 제외
      for (const m of readFileSync(p, "utf8").matchAll(/claude-[a-z]+-\d[\w.-]*/g)) {
        const id = m[0].replace(/[.,]$/, "");
        if (!hits.has(id)) hits.set(id, new Set());
        hits.get(id)!.add(p);
      }
    }
  }
  return hits;
}

const models = useFixture ? FIXTURE : await listAllModels();
const byId = new Map(models.map((m) => [m.id, m]));
const used = scan(root);
const now = Date.now();
let failed = false;

console.log(`모델 카탈로그 ${models.length}개 (${useFixture ? "fixture" : "live"}), 코드에서 찾은 모델 ID ${used.size}개 — 경고 기준 ${warnDays}일\n`);
for (const [id, files] of used) {
  // 별칭(claude-sonnet-4-5)은 날짜 붙은 ID(claude-sonnet-4-5-20250929)와 매칭
  const info = byId.get(id) ?? models.find((m) => m.id.startsWith(id + "-"));
  let status: string;
  if (!info) status = "❓ 카탈로그에 없음 (오타·다른 플랫폼 ID·이미 목록에서 빠진 모델?)";
  else if (info.lifecycle === "retired") {
    status = `⛔ RETIRED — 요청 시 에러 (은퇴 ${info.retires_at?.slice(0, 10)})`;
    failed = true;
  } else if (info.lifecycle === "deprecated") {
    // lifecycle이 진짜 신호다. retires_at이 과거여도 deprecated면 '은퇴 지연'일 뿐 아직 호출 가능
    const days = info.retires_at ? Math.ceil((Date.parse(info.retires_at) - now) / 86_400_000) : null;
    status = `⚠️  DEPRECATED — 은퇴 ${info.retires_at?.slice(0, 10) ?? "미정"}${days !== null ? ` (D${days >= 0 ? "-" : "+"}${Math.abs(days)})` : ""}`;
    if (days !== null && days <= warnDays) failed = true;
  } else status = "✅ active";
  console.log(`${id}\n  ${status}\n  ${[...files].join(", ")}`);
}
if (used.size === 0) console.log("(claude-* 모델 ID를 찾지 못함)");
process.exit(failed ? 1 : 0);
