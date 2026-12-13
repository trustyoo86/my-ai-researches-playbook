/**
 * GPT-6.3 Astra "persistent reasoning"(Responses API 베타, 2026-12-11) — 하루짜리 작업을 맡길 때의 안전장치
 *
 * persistent 모드는 한 요청에 최대 24시간을 쓴다. 문제는 "얼마나 쓸지"를 요청 시점에 모른다는 것.
 * 이 예제는 API를 부르지 않고 다음 세 가지를 보여 준다.
 *
 *  ① buildRequest(): 문서·후기에서 확인한 요청 형태 (background: true, clock 도구,
 *     reasoning.experimental.persistent.deadline: "24h", effort는 비움) + 요청 전 lint
 *  ② estimateCost(): 입력 272K 토큰을 넘으면 단가가 두 배가 되는 구간 요금으로 비용 추정
 *  ③ supervise(): 백그라운드 응답을 주기적으로 조회하며 예산·시간·진행 정체를 감시하고,
 *     넘으면 취소하는 감독 루프 — 가짜 상태 스트림으로 3가지 시나리오를 돌린다
 *
 *   pnpm example researches/2026-12-13/01-persistent-job-guard/guard.ts            # lint + 비용표 + 시나리오 3개
 *   pnpm example researches/2026-12-13/01-persistent-job-guard/guard.ts --request  # 요청 본문만 출력(전송 안 함)
 *
 * 확인한 것: 모델 ID gpt-6.3-astra, 단가 $8/$40(272K 이하), $16 입력(272K 초과), 캐시 읽기 $0.40/$0.80,
 *            deadline은 "24h"만 지원, 대기열에 있는 시간도 deadline에 포함, 베타라 형태가 바뀔 수 있음.
 * 확인 못 한 것: 272K 초과 구간의 출력 단가, persistent 모드의 별도 과금 여부(공개된 비용 없음),
 *               중간 진행 상황을 어떤 필드로 알려 주는지 → 아래 FakePoller는 가정이다.
 */

// ---- ① 요청 ----------------------------------------------------------------------
export interface PersistentRequest {
  model: string;
  background: boolean;
  input: string;
  tools: Array<Record<string, unknown>>;
  reasoning: { effort?: string; experimental?: { persistent?: { deadline: string } } };
  metadata?: Record<string, string>;
}

export function buildRequest(task: string, jobId: string): PersistentRequest {
  return {
    model: process.env.PERSISTENT_MODEL || "gpt-6.3-astra",
    background: true, // 하루짜리 작업이 HTTP 연결 하나에 매달리지 않도록
    input: task,
    tools: [{ type: "clock" }], // 모델이 남은 시간을 알 수 있게 하는 호스티드 도구
    reasoning: { experimental: { persistent: { deadline: "24h" } } }, // effort는 비워 둔다
    metadata: { job_id: jobId }, // 웹훅/로그에서 내 작업과 잇기 위한 키
  };
}

export function lintRequest(r: PersistentRequest): string[] {
  const e: string[] = [];
  const p = r.reasoning.experimental?.persistent;
  if (!p) return e; // 일반 요청이면 검사 대상 아님
  if (!r.background) e.push("persistent인데 background:false — 연결이 끊기면 결과를 잃는다");
  if (p.deadline !== "24h") e.push(`deadline "${p.deadline}" — 현재 지원값은 "24h"뿐`);
  if (r.reasoning.effort) e.push(`reasoning.effort("${r.reasoning.effort}")를 함께 지정함 — persistent에서는 비워 두라는 안내`);
  if (!r.tools.some((t) => t.type === "clock")) e.push("clock 도구가 없음 — 모델이 남은 시간을 판단할 수 없다");
  if (!r.metadata?.job_id) e.push("metadata.job_id 없음 — 하루 뒤 돌아온 결과를 어느 작업에 붙일지 모른다");
  return e;
}

// ---- ② 비용 ----------------------------------------------------------------------
const PRICE = { inShort: 8, inLong: 16, cachedShort: 0.4, cachedLong: 0.8, outShort: 40 }; // $/1M tokens
const CLIFF = 272_000;

/**
 * 비용 추정. 요금 구간은 "그 턴의 입력(컨텍스트) 크기"로 정해지므로 contextTokens를 따로 받는다.
 * (누적 토큰이 272K를 넘었다고 비싸지는 게 아니라, 한 번에 보내는 입력이 272K를 넘을 때 비싸진다)
 * 272K 초과 구간 출력 단가는 확인 못 해 짧은 구간 단가를 쓰고 표시한다.
 */
export function estimateCost(inputTokens: number, cachedTokens: number, outputTokens: number, contextTokens = inputTokens) {
  const long = contextTokens > CLIFF;
  const fresh = Math.max(0, inputTokens - cachedTokens);
  const usd =
    (fresh * (long ? PRICE.inLong : PRICE.inShort) +
      cachedTokens * (long ? PRICE.cachedLong : PRICE.cachedShort) +
      outputTokens * PRICE.outShort) / 1e6;
  return { usd, long, note: long ? "272K 초과: 입력 단가 2배 (출력 단가는 미확인 → $40로 계산)" : "" };
}

// ---- ③ 감독 루프 ------------------------------------------------------------------
type Status = "queued" | "in_progress" | "completed" | "failed" | "cancelled";
interface Snapshot { atMin: number; status: Status; contextTokens: number; inputTokens: number; cachedTokens: number; outputTokens: number; toolCalls: number }

export interface Limits { maxUsd: number; maxHours: number; stallMinutes: number }
export interface Outcome { decision: "completed" | "failed" | "cancel:budget" | "cancel:time" | "cancel:stall"; atMin: number; usd: number; log: string[] }

/**
 * snapshots: 조회할 때마다 보이는 누적 상태(가정). 실제로는 GET /v1/responses/{id} 또는 웹훅으로 받는다.
 * 비용은 누적 토큰의 증가분으로 직접 계산한다 — 응답이 비용을 알려 준다고 가정하지 않는다.
 */
export function supervise(snapshots: Snapshot[], limits: Limits): Outcome {
  const log: string[] = [];
  let lastProgressAt = 0;
  let lastTools = 0;
  let lastOut = 0;
  let usd = 0;
  let prev = { i: 0, c: 0, o: 0 };
  for (const s of snapshots) {
    // 지난 조회 이후 늘어난 토큰만, 이번 조회 시점의 컨텍스트 크기 구간 단가로 더한다(근사)
    usd += estimateCost(s.inputTokens - prev.i, s.cachedTokens - prev.c, s.outputTokens - prev.o, s.contextTokens).usd;
    prev = { i: s.inputTokens, c: s.cachedTokens, o: s.outputTokens };
    const h = (s.atMin / 60).toFixed(1);
    log.push(`${h.padStart(5)}h ${s.status.padEnd(11)} 호출 ${String(s.toolCalls).padStart(3)}회  컨텍스트 ${(s.contextTokens / 1000).toFixed(0).padStart(4)}K${s.contextTokens > CLIFF ? "(272K↑)" : ""}  누적 입력 ${(s.inputTokens / 1e6).toFixed(1)}M  ≈ $${usd.toFixed(2)}`);
    if (s.status === "completed" || s.status === "failed") return { decision: s.status, atMin: s.atMin, usd, log };
    if (s.toolCalls > lastTools || s.outputTokens > lastOut) { lastProgressAt = s.atMin; lastTools = s.toolCalls; lastOut = s.outputTokens; }
    if (usd > limits.maxUsd) return { decision: "cancel:budget", atMin: s.atMin, usd, log };
    if (s.atMin / 60 > limits.maxHours) return { decision: "cancel:time", atMin: s.atMin, usd, log };
    if (s.status === "in_progress" && s.atMin - lastProgressAt >= limits.stallMinutes) return { decision: "cancel:stall", atMin: s.atMin, usd, log };
  }
  return { decision: "failed", atMin: snapshots.at(-1)!.atMin, usd, log: [...log, "스냅샷이 끝났는데 종료 상태가 없음"] };
}

/** 가짜 상태 스트림: 30분마다 조회한다고 가정. 30분 동안 모델 호출 turnsPer30m번, 매번 현재 컨텍스트 전체를 입력으로 보낸다 */
function fakeRun(kind: "ok" | "runaway" | "stall"): Snapshot[] {
  const out: Snapshot[] = [{ atMin: 0, status: "queued", contextTokens: 0, inputTokens: 0, cachedTokens: 0, outputTokens: 0, toolCalls: 0 }];
  const turnsPer30m = kind === "runaway" ? 12 : 4;
  let ctx = 40_000, input = 0, cached = 0, output = 0, tools = 0;
  for (let m = 30; m <= 24 * 60; m += 30) {
    if (kind === "stall" && m > 180) { out.push({ atMin: m, status: "in_progress", contextTokens: ctx, inputTokens: input, cachedTokens: cached, outputTokens: output, toolCalls: tools }); continue; }
    for (let t = 0; t < turnsPer30m; t++) {
      input += ctx; cached += Math.floor(ctx * 0.9); // 이전 컨텍스트 대부분은 캐시 적중
      output += kind === "runaway" ? 6_000 : 5_000;
      ctx = Math.min(kind === "runaway" ? 600_000 : 200_000, ctx + 6_000); // 도구 결과가 쌓이며 컨텍스트가 자람(압축 상한 가정)
      tools++;
    }
    const done = kind === "ok" && m >= 300;
    out.push({ atMin: m, status: done ? "completed" : "in_progress", contextTokens: ctx, inputTokens: input, cachedTokens: cached, outputTokens: output, toolCalls: tools });
    if (done) break;
  }
  return out;
}

function main() {
  const req = buildRequest("이 모노레포의 flaky 테스트 원인을 찾아 고치고, 고친 근거를 PR 설명으로 정리해.", "job-2026-12-13-001");
  if (process.argv.includes("--request")) { console.log(JSON.stringify(req, null, 2)); return; }

  console.log("① 요청 lint");
  const ok = lintRequest(req);
  console.log(ok.length ? ok.map((e) => "  ✗ " + e).join("\n") : "  ✓ 기본 요청 통과");
  const bad: PersistentRequest = { ...req, background: false, tools: [], reasoning: { effort: "max", experimental: { persistent: { deadline: "48h" } } }, metadata: {} };
  console.log("  나쁜 예:");
  for (const e of lintRequest(bad)) console.log("  ✗ " + e);

  console.log("\n② 한 턴 비용 (입력 / 캐시 / 출력 토큰)");
  for (const [i, c, o] of [[100_000, 70_000, 8_000], [272_000, 190_000, 8_000], [272_001, 190_000, 8_000], [800_000, 560_000, 20_000]]) {
    const r = estimateCost(i, c, o);
    console.log(`  ${String(i).padStart(7)} / ${String(c).padStart(7)} / ${String(o).padStart(6)} → $${r.usd.toFixed(3)} ${r.note}`);
  }

  console.log("\n③ 감독 루프 (한도: $40, 12시간, 진행 없음 90분)");
  const limits: Limits = { maxUsd: 40, maxHours: 12, stallMinutes: 90 };
  const expected: Record<string, Outcome["decision"]> = { ok: "completed", runaway: "cancel:budget", stall: "cancel:stall" };
  let pass = true;
  for (const kind of ["ok", "runaway", "stall"] as const) {
    const r = supervise(fakeRun(kind), limits);
    const good = r.decision === expected[kind];
    pass &&= good;
    console.log(`\n  [${kind}] → ${r.decision} @ ${(r.atMin / 60).toFixed(1)}h, ≈ $${r.usd.toFixed(2)} ${good ? "✓" : `✗ (기대 ${expected[kind]})`}`);
    for (const l of r.log.slice(-4)) console.log("    " + l);
  }
  console.log(pass ? "\n시나리오 3/3 기대대로" : "\n기대와 다른 시나리오가 있음");
  process.exitCode = pass ? 0 : 1;
}

main();
