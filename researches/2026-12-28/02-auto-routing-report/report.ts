/**
 * vercel/auto 라우팅 기록 요약. API를 호출하지 않는다.
 *
 *   pnpm example researches/2026-12-28/02-auto-routing-report/report.ts [기록.jsonl]
 *
 * 한 줄에 { "session": "...", "gateway": providerMetadata.gateway } 를 쌓아 두면
 * 모델 비중, 판단이 실제로 돌았는지, 대화 도중 모델이 몇 번 바뀌었는지 보여준다.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

type Decision = {
  outcome: "rated" | "pin" | "skipped" | "timeout" | "unavailable" | "failed";
  escalation?: "moved" | "kept";
  switch?: "up" | "down" | "auto";
};
type Entry = {
  session: string;
  gateway: {
    routing: { originalModelId?: string; canonicalSlug?: string; finalProvider?: string };
    router?: { decision?: Decision };
  };
};

const FALLBACK = new Set(["skipped", "timeout", "unavailable", "failed"]);
const MAX_FALLBACK_RATIO = 0.05;

const count = (map: Map<string, number>, key: string) => map.set(key, (map.get(key) ?? 0) + 1);

export function summarize(entries: Entry[]) {
  const models = new Map<string, number>();
  const outcomes = new Map<string, number>();
  const lastModel = new Map<string, string>();
  let fallback = 0;
  let switches = 0;
  let asked = 0;

  for (const { session, gateway } of entries) {
    const model = gateway.routing.canonicalSlug ?? "(알 수 없음)";
    const decision = gateway.router?.decision;
    count(models, model);
    count(outcomes, decision?.outcome ?? "(판단 없음)");
    if (decision && FALLBACK.has(decision.outcome)) fallback++;
    if (decision?.switch) asked++;
    const previous = lastModel.get(session);
    if (previous && previous !== model) switches++;
    lastModel.set(session, model);
  }
  return { total: entries.length, sessions: lastModel.size, models, outcomes, fallback, switches, asked };
}

const file = process.argv[2] ?? fileURLToPath(new URL("./fixtures/gateway.jsonl", import.meta.url));
const entries = readFileSync(file, "utf8")
  .split("\n")
  .filter((line) => line.trim())
  .map((line) => JSON.parse(line) as Entry)
  .filter((entry) => entry.gateway.routing.originalModelId === "vercel/auto");
if (entries.length === 0) throw new Error(`${file}: vercel/auto 요청이 없음`);

const report = summarize(entries);
const print = (title: string, map: Map<string, number>) => {
  console.log(title);
  for (const [key, n] of [...map].sort((x, y) => y[1] - x[1])) {
    console.log(`  ${key.padEnd(24)} ${String(n).padStart(4)}  ${((n / report.total) * 100).toFixed(0)}%`);
  }
};
console.log(`요청 ${report.total}건, 대화 ${report.sessions}개`);
print("응답한 모델", report.models);
print("decision.outcome", report.outcomes);
console.log(`대화 도중 모델이 바뀐 횟수 ${report.switches} (사용자가 요청한 전환 ${report.asked})`);

const ratio = report.fallback / report.total;
if (ratio > MAX_FALLBACK_RATIO) {
  console.log(`주의: ${(ratio * 100).toFixed(0)}%가 난이도 판단 없이 처리됨. 허용 목록과 ZDR 설정이 판단 모델을 막는지 확인하세요.`);
}
