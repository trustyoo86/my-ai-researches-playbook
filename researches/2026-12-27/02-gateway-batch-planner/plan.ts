/**
 * AI Gateway 배치 계획기. API를 호출하지 않는다.
 *
 *   pnpm example researches/2026-12-27/02-gateway-batch-planner/plan.ts
 *
 * 1) 모델별로 나누고 1,000건 / 4.5MB 한도에 맞춰 자른다.
 * 2) 내용에서 멱등 키를 만들어 재시도해도 배치가 두 번 생기지 않게 한다.
 * 3) 순서가 섞인 결과를 id로 맞추고, 다시 보낼 요청만 추린다.
 */
import { createHash } from "node:crypto";

type BatchRequest = { id: string; type: "text"; model: string; instructions: string; prompt: string };
type ItemStatus = "succeeded" | "failed" | "cancelled" | "expired";
type ResultItem = { id: string; status: ItemStatus; text?: string };
type Plan = { model: string; idempotencyKey: string; requests: BatchRequest[]; bytes: number };

const MAX_REQUESTS = 1_000;
// 문서의 한도는 요청 본문 전체 4.5MB다. 감싸는 JSON 몫을 남겨 4.0MB에서 자른다.
const MAX_BYTES = 4_000_000;

const byteLength = (r: BatchRequest) => Buffer.byteLength(JSON.stringify(r)) + 1;

export function planBatches(job: string, requests: BatchRequest[]): Plan[] {
  if (new Set(requests.map((r) => r.id)).size !== requests.length) throw new Error("요청 id가 중복됨");
  const byModel = new Map<string, BatchRequest[]>();
  for (const r of requests) byModel.set(r.model, [...(byModel.get(r.model) ?? []), r]);

  const plans: Plan[] = [];
  for (const [model, list] of byModel) {
    let chunk: BatchRequest[] = [];
    let bytes = 0;
    const flush = () => {
      if (chunk.length === 0) return;
      const hash = createHash("sha256").update(JSON.stringify(chunk)).digest("hex").slice(0, 16);
      plans.push({ model, idempotencyKey: `${job}-${hash}`, requests: chunk, bytes });
      chunk = [];
      bytes = 0;
    };
    for (const r of list) {
      const size = byteLength(r);
      if (size > MAX_BYTES) throw new Error(`${r.id}: 요청 하나가 한도를 넘음`);
      if (chunk.length === MAX_REQUESTS || bytes + size > MAX_BYTES) flush();
      chunk.push(r);
      bytes += size;
    }
    flush();
  }
  return plans;
}

/** failed는 입력 문제일 수 있어 사람이 보고, 처리되지 않은 요청만 자동으로 다시 보낸다. */
export function reconcile(requests: BatchRequest[], results: ResultItem[]) {
  const byId = new Map(results.map((r) => [r.id, r]));
  const done = new Map<string, string>();
  const resubmit: BatchRequest[] = [];
  const review: BatchRequest[] = [];
  for (const req of requests) {
    const item = byId.get(req.id);
    if (item?.status === "succeeded") done.set(req.id, item.text ?? "");
    else if (item?.status === "failed") review.push(req);
    else resubmit.push(req); // expired, cancelled, 결과 없음
  }
  return { done, resubmit, review };
}

const make = (n: number, model: string, prefix: string): BatchRequest[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `${prefix}-${i}`,
    type: "text",
    model,
    instructions: "감정을 positive, negative, neutral 중 하나로 분류하세요.",
    prompt: `리뷰 ${i}: 결제가 ${i % 2 ? "빨랐어요" : "두 번 실패했어요"}.`,
  }));

const requests = [...make(2_300, "anthropic/claude-haiku-4.5", "a"), ...make(400, "openai/gpt-5.4-mini", "o")];
const plans = planBatches("reviews-2026-12-27", requests);
console.log(`요청 ${requests.length}건 → 배치 ${plans.length}개`);
for (const p of plans) console.log(`  ${p.model} ${p.requests.length}건 ${(p.bytes / 1024).toFixed(0)}KB key=${p.idempotencyKey}`);

const again = planBatches("reviews-2026-12-27", requests);
const stable = plans.every((p, i) => p.idempotencyKey === again[i]?.idempotencyKey);
console.log(`다시 계획해도 키가 같은가: ${stable}`);

// 시뮬레이션: 결과는 역순으로 도착하고 일부는 실패하거나 만료된다.
const first = plans[0]!;
const results: ResultItem[] = first.requests
  .map((r, i): ResultItem =>
    i % 100 === 7 ? { id: r.id, status: "failed" }
    : i % 100 === 8 ? { id: r.id, status: "expired" }
    : { id: r.id, status: "succeeded", text: r.prompt.includes("빨랐어요") ? "positive" : "negative" })
  .reverse();
const { done, resubmit, review } = reconcile(first.requests, results);
console.log(`첫 배치: 완료 ${done.size} · 다시 보내기 ${resubmit.length} · 사람이 확인 ${review.length}`);

const matched = first.requests.every((r) => {
  const text = done.get(r.id);
  return text === undefined || text === (r.prompt.includes("빨랐어요") ? "positive" : "negative");
});
if (plans.length !== 4 || !stable || !matched || done.size + resubmit.length + review.length !== first.requests.length) {
  throw new Error("예상 결과와 다름");
}
