/**
 * 에이전트별·테넌트별 토큰 비용 원장 — "어느 에이전트가 돈을 쓰는가"
 *
 * AWS가 공개한 Agent Tokenomics Framework(오픈소스, Bedrock AgentCore용)와 AWS Well-Architected
 * 에이전트 렌즈의 권고를 프레임워크 없이 옮긴 예제다. 핵심은 세 가지:
 *  ① 모든 모델 호출에 같은 태그(agent-id, workflow-id, tenant, task-id)를 붙인다 → 태그 없는 비용 비율 확인
 *  ② 계층 예산(작업당·테넌트 하루당)을 정해 두고, 넘으면 그 자리에서 멈춘다
 *  ③ "토큰 단가"가 아니라 "성공한 작업당 비용", 캐시 적중률, 상위 모델로 올라간 비율(escalation)을 본다
 *
 *   pnpm example researches/2026-12-16/01-agent-cost-ledger/ledger.ts                 # 내장 샘플 로그
 *   pnpm example researches/2026-12-16/01-agent-cost-ledger/ledger.ts calls.jsonl     # 내 호출 로그(JSONL)
 *   pnpm example researches/2026-12-16/01-agent-cost-ledger/ledger.ts --gate          # 예산 게이트 시뮬레이션
 *
 * 로그 한 줄 형식(JSONL): {"ts","agent","workflow","tenant","task","model","in","cachedIn","out","ok"}
 * 단가는 예시 값이다 — 내 계약 단가로 PRICES를 바꿔 쓸 것.
 */
import fs from "node:fs";

interface Call { ts: string; agent?: string; workflow?: string; tenant?: string; task?: string; model: string; in: number; cachedIn?: number; out: number; ok?: boolean }

// $ / 1M tokens (예시)
const PRICES: Record<string, { in: number; cached: number; out: number; tier: number }> = {
  "small": { in: 0.25, cached: 0.025, out: 1.25, tier: 1 },
  "mid": { in: 3, cached: 0.3, out: 15, tier: 2 },
  "large": { in: 8, cached: 0.4, out: 40, tier: 3 },
};
export const cost = (c: Call) => {
  const p = PRICES[c.model] ?? PRICES.large;
  const cached = c.cachedIn ?? 0;
  return ((c.in - cached) * p.in + cached * p.cached + c.out * p.out) / 1e6;
};

// ---- ① 집계 ------------------------------------------------------------------------
interface Row { key: string; calls: number; usd: number; inTok: number; cached: number; tasks: Set<string>; okTasks: Set<string>; escalated: Set<string> }
const newRow = (key: string): Row => ({ key, calls: 0, usd: 0, inTok: 0, cached: 0, tasks: new Set(), okTasks: new Set(), escalated: new Set() });

export function aggregate(calls: Call[], by: "agent" | "workflow" | "tenant") {
  const rows = new Map<string, Row>();
  const tierByTask = new Map<string, number[]>();
  for (const c of calls) {
    const key = c[by] ?? "(태그 없음)";
    const r = rows.get(key) ?? newRow(key);
    rows.set(key, r);
    r.calls++; r.usd += cost(c); r.inTok += c.in; r.cached += c.cachedIn ?? 0;
    if (c.task) {
      r.tasks.add(c.task);
      if (c.ok) r.okTasks.add(c.task);
      const tiers = tierByTask.get(c.task) ?? [];
      tiers.push(PRICES[c.model]?.tier ?? 3);
      tierByTask.set(c.task, tiers);
      if (tiers.length > 1 && Math.max(...tiers) > tiers[0]) r.escalated.add(c.task); // 처음보다 비싼 모델로 올라감
    }
  }
  return [...rows.values()].sort((a, b) => b.usd - a.usd);
}

// ---- ② 계층 예산 게이트 -----------------------------------------------------------
export interface Budgets { perTaskUsd: number; perTenantDayUsd: number; maxCallsPerTask: number }
export type GateResult = { allow: true } | { allow: false; reason: string };

export class BudgetGate {
  private taskUsd = new Map<string, number>();
  private taskCalls = new Map<string, number>();
  private tenantDay = new Map<string, number>();
  constructor(private b: Budgets) {}
  /** 호출 "전"에 예상 비용으로 묻고, 호출 "후"에 실제 비용으로 기록한다 */
  check(c: Call, estimateUsd: number): GateResult {
    if (!c.agent || !c.tenant || !c.task) return { allow: false, reason: "태그(agent·tenant·task) 없는 호출은 막는다 — 비용을 누구에게도 돌릴 수 없음" };
    const day = `${c.tenant}@${c.ts.slice(0, 10)}`;
    if ((this.taskCalls.get(c.task) ?? 0) + 1 > this.b.maxCallsPerTask) return { allow: false, reason: `작업 ${c.task}: 호출 ${this.b.maxCallsPerTask}회 초과 (루프 의심)` };
    if ((this.taskUsd.get(c.task) ?? 0) + estimateUsd > this.b.perTaskUsd) return { allow: false, reason: `작업 ${c.task}: 작업당 예산 $${this.b.perTaskUsd} 초과 예상` };
    if ((this.tenantDay.get(day) ?? 0) + estimateUsd > this.b.perTenantDayUsd) return { allow: false, reason: `테넌트 ${c.tenant}: 하루 예산 $${this.b.perTenantDayUsd} 초과 예상` };
    return { allow: true };
  }
  record(c: Call) {
    const usd = cost(c);
    this.taskUsd.set(c.task!, (this.taskUsd.get(c.task!) ?? 0) + usd);
    this.taskCalls.set(c.task!, (this.taskCalls.get(c.task!) ?? 0) + 1);
    const day = `${c.tenant}@${c.ts.slice(0, 10)}`;
    this.tenantDay.set(day, (this.tenantDay.get(day) ?? 0) + usd);
  }
}

// ---- 샘플 로그 ----------------------------------------------------------------------
function sample(): Call[] {
  const out: Call[] = [];
  let n = 0;
  const push = (agent: string, workflow: string, tenant: string, task: string, model: string, inTok: number, cachedIn: number, outTok: number, ok: boolean, missingTags = false) =>
    out.push({ ts: `2026-12-15T0${n % 9}:${String(n++ % 60).padStart(2, "0")}:00Z`, ...(missingTags ? {} : { agent, workflow, tenant, task }), model, in: inTok, cachedIn, out: outTok, ok });
  // CS 에이전트: 작은 모델로 대부분 해결, 캐시 적중 높음
  for (let i = 0; i < 40; i++) push("cs-agent", "refund", i % 3 ? "acme" : "globex", `cs-${i}`, "small", 6_000, 5_000, 400, i % 10 !== 0);
  // 코드 리뷰 에이전트: 중간 모델, 일부 큰 모델로 escalation
  for (let i = 0; i < 12; i++) {
    push("review-agent", "pr-review", "acme", `rv-${i}`, "mid", 40_000, 20_000, 2_000, false);
    if (i % 4 === 0) push("review-agent", "pr-review", "acme", `rv-${i}`, "large", 60_000, 30_000, 4_000, true);
    else out[out.length - 1].ok = true;
  }
  // 리서치 에이전트: 큰 모델, 캐시 거의 없음, 한 작업이 루프
  for (let i = 0; i < 6; i++) push("research-agent", "market-report", "globex", "rs-1", "large", 120_000, 5_000, 6_000, i === 5);
  // 태그 빠진 호출(배치 스크립트 등)
  for (let i = 0; i < 5; i++) push("", "", "", "", "large", 80_000, 0, 3_000, true, true);
  return out;
}

function main() {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith("--"));
  const calls: Call[] = file ? fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : sample();
  const total = calls.reduce((s, c) => s + cost(c), 0);

  if (args.includes("--gate")) {
    const gate = new BudgetGate({ perTaskUsd: 2, perTenantDayUsd: 5, maxCallsPerTask: 4 });
    let allowed = 0; const blocked: string[] = [];
    for (const c of calls) {
      const g = gate.check(c, cost(c)); // 데모에서는 실제 비용을 예상치로 씀
      if (g.allow) { gate.record(c); allowed++; } else blocked.push(g.reason);
    }
    const uniq = [...new Set(blocked)];
    console.log(`예산 게이트(작업당 $2, 테넌트 하루 $5, 작업당 호출 4회): 허용 ${allowed} · 차단 ${blocked.length}`);
    for (const r of uniq) console.log(`  ✗ ${r} (${blocked.filter((b) => b === r).length}회)`);
    return;
  }

  const untagged = calls.filter((c) => !c.agent).reduce((s, c) => s + cost(c), 0);
  console.log(`호출 ${calls.length}건, 총 $${total.toFixed(2)} — 태그 없는 비용 ${((untagged / total) * 100).toFixed(1)}% ($${untagged.toFixed(2)})\n`);
  for (const by of ["agent", "tenant"] as const) {
    console.log(`[${by}별]`);
    console.log("  키                 호출   비용      캐시적중  작업  성공  성공작업당   상위모델로 올라감");
    for (const r of aggregate(calls, by)) {
      const hit = r.inTok ? (r.cached / r.inTok) * 100 : 0;
      const perOk = r.okTasks.size ? r.usd / r.okTasks.size : NaN;
      console.log(`  ${r.key.padEnd(18)} ${String(r.calls).padStart(4)}  $${r.usd.toFixed(2).padStart(7)}  ${hit.toFixed(0).padStart(6)}%  ${String(r.tasks.size).padStart(4)}  ${String(r.okTasks.size).padStart(4)}  ${Number.isNaN(perOk) ? "     -" : "$" + perOk.toFixed(3).padStart(7)}   ${r.escalated.size}건`);
    }
    console.log();
  }
  console.log("읽는 법: 비용 1위가 아니라 '성공 작업당 비용'과 '태그 없는 비용'부터 본다. 캐시 적중이 낮은 에이전트는 프롬프트 앞부분 고정부터.");
}

main();
