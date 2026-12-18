/**
 * "작은 모델 서브에이전트 여러 개 + 큰 모델 하나" 팬아웃 — Meta Muse Ember 1.1 같은 서브에이전트용 모델을 쓸 때
 *
 * Muse Ember 1.1(muse-ember-1.1, 입력 $0.07 / 캐시 $0.002 / 출력 $0.35 per 1M, 1M 컨텍스트)은 Meta가
 * "반복되는 작은 일"(서브에이전트, 도구 호출, 분류, 라우팅, 대량 작업)용으로 내놓은 모델이고,
 * OpenAI 호환 API(https://api.meta.ai/v1)라서 base URL만 바꿔 쓸 수 있다.
 *
 * 이 예제는 API 없이 그 패턴의 뼈대를 보여 준다.
 *  - 계획: 항목을 샤드로 나눔(샤드당 N개씩 한 요청에 묶음)
 *  - 실행: 동시 실행 수 상한(서브에이전트 K개) + 429 흉내 시 지수 백오프
 *  - 검증: 각 항목 출력이 JSON 스키마(필수 필드·enum)를 지키는지 앱이 확인
 *  - 승격: 검증 실패 항목만 작은 모델로 1회 재시도 → 그래도 실패하면 큰 모델로
 *  - 정산: 같은 일을 전부 큰 모델로 했을 때와 비용 비교
 *
 *   pnpm example researches/2026-12-18/01-subagent-fanout/fanout.ts
 *   pnpm example researches/2026-12-18/01-subagent-fanout/fanout.ts --request   # OpenAI 호환 요청 본문(전송 안 함)
 */

// ---- 공급자 설정: base URL만 바꾸는 구조 --------------------------------------------
const PROVIDERS = {
  small: { baseURL: process.env.SUBAGENT_BASE_URL || "https://api.meta.ai/v1", model: process.env.SUBAGENT_MODEL || "muse-ember-1.1", price: { in: 0.07, out: 0.35 } },
  large: { baseURL: process.env.PLANNER_BASE_URL || "https://api.example-large.invalid/v1", model: process.env.PLANNER_MODEL || "large-model", price: { in: 3, out: 15 } },
};
type Tier = keyof typeof PROVIDERS;

// ---- 작업: 고객 문의 200건을 분류 + 요약 ------------------------------------------------
interface Item { id: number; text: string }
interface Out { id: number; category: "billing" | "bug" | "feature" | "other"; summary: string }
const CATEGORIES = new Set(["billing", "bug", "feature", "other"]);

function validate(o: unknown, id: number): o is Out {
  if (!o || typeof o !== "object") return false;
  const x = o as Record<string, unknown>;
  return x.id === id && typeof x.category === "string" && CATEGORIES.has(x.category) && typeof x.summary === "string" && x.summary.length > 0 && x.summary.length <= 120;
}

// ---- 가짜 모델: 작은 모델은 가끔 형식을 어기고, 가끔 429를 낸다 --------------------------
let seed = 42;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
class RateLimited extends Error {}

async function fakeCall(tier: Tier, items: Item[]): Promise<{ outputs: unknown[]; inTok: number; outTok: number }> {
  await new Promise((r) => setTimeout(r, 2));
  if (tier === "small" && rnd() < 0.08) throw new RateLimited("429");
  const outputs = items.map((it) => {
    const r = rnd();
    if (tier === "small" && r < 0.06) return { id: it.id, category: "complaint", summary: "..." };      // enum 밖
    if (tier === "small" && r < 0.09) return { id: it.id, category: "bug", summary: "" };               // 빈 요약
    const cat = /환불|결제|청구/.test(it.text) ? "billing" : /오류|안 돼|에러/.test(it.text) ? "bug" : /추가|기능/.test(it.text) ? "feature" : "other";
    return { id: it.id, category: cat, summary: it.text.slice(0, 40) };
  });
  return { outputs, inTok: 300 + items.length * 180, outTok: items.length * 45 };
}

/** 실제 API로 보낼 요청 본문 (OpenAI 호환 chat.completions) */
function requestBody(items: Item[]) {
  return {
    url: `${PROVIDERS.small.baseURL}/chat/completions`,
    body: {
      model: PROVIDERS.small.model,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: '각 문의를 분류한다. {"results":[{"id":number,"category":"billing|bug|feature|other","summary":"120자 이내"}]} 형식의 JSON만 출력.' },
        { role: "user", content: JSON.stringify(items) },
      ],
    },
  };
}

// ---- 팬아웃 ------------------------------------------------------------------------
interface Ledger { calls: Record<Tier, number>; inTok: Record<Tier, number>; outTok: Record<Tier, number>; retries429: number }
const cost = (l: Ledger, tier: Tier) => (l.inTok[tier] * PROVIDERS[tier].price.in + l.outTok[tier] * PROVIDERS[tier].price.out) / 1e6;

async function runShard(tier: Tier, items: Item[], ledger: Ledger): Promise<{ ok: Out[]; bad: Item[] }> {
  for (let attempt = 0; ; attempt++) {
    try {
      const r = await fakeCall(tier, items);
      ledger.calls[tier]++; ledger.inTok[tier] += r.inTok; ledger.outTok[tier] += r.outTok;
      const ok: Out[] = []; const bad: Item[] = [];
      items.forEach((it, i) => (validate(r.outputs[i], it.id) ? ok.push(r.outputs[i] as Out) : bad.push(it)));
      return { ok, bad };
    } catch (e) {
      if (!(e instanceof RateLimited) || attempt >= 4) throw e;
      ledger.retries429++;
      await new Promise((r) => setTimeout(r, 2 ** attempt * 5)); // 지수 백오프(데모라 짧게)
    }
  }
}

async function pool<T, R>(tasks: T[], k: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(tasks.length);
  let next = 0;
  await Promise.all(Array.from({ length: k }, async () => { while (next < tasks.length) { const i = next++; results[i] = await fn(tasks[i]); } }));
  return results;
}

async function main() {
  const SAMPLES = ["환불은 언제 되나요?", "결제 페이지에서 오류가 납니다", "다크 모드 기능 추가해 주세요", "청구서가 두 번 왔어요", "로그인이 안 돼요", "주소 변경은 어디서 하나요?"];
  const items: Item[] = Array.from({ length: 200 }, (_, i) => ({ id: i, text: `${SAMPLES[i % SAMPLES.length]} (#${i})` }));
  if (process.argv.includes("--request")) { console.log(JSON.stringify(requestBody(items.slice(0, 3)), null, 2)); return; }

  const SHARD = 8, K = 16;
  const shards = Array.from({ length: Math.ceil(items.length / SHARD) }, (_, i) => items.slice(i * SHARD, (i + 1) * SHARD));
  const ledger: Ledger = { calls: { small: 0, large: 0 }, inTok: { small: 0, large: 0 }, outTok: { small: 0, large: 0 }, retries429: 0 };

  // 1차: 작은 모델 서브에이전트 K개
  const first = await pool(shards, K, (s) => runShard("small", s, ledger));
  let done = first.flatMap((r) => r.ok);
  let failed = first.flatMap((r) => r.bad);
  const firstFail = failed.length;
  // 2차: 실패한 것만 작은 모델로 한 번 더
  const second = failed.length ? await pool([failed], 1, (s) => runShard("small", s, ledger)) : [];
  done = done.concat(second.flatMap((r) => r.ok));
  failed = second.flatMap((r) => r.bad);
  const secondFail = failed.length;
  // 3차: 그래도 실패한 것은 큰 모델로
  const third = failed.length ? await pool([failed], 1, (s) => runShard("large", s, ledger)) : [];
  done = done.concat(third.flatMap((r) => r.ok));
  const lost = third.flatMap((r) => r.bad).length;

  const smallUsd = cost(ledger, "small"), largeUsd = cost(ledger, "large");
  // 비교: 전부 큰 모델로 했다면(같은 토큰 양 가정)
  const allLarge = ((ledger.inTok.small + ledger.inTok.large) * PROVIDERS.large.price.in + (ledger.outTok.small + ledger.outTok.large) * PROVIDERS.large.price.out) / 1e6;

  console.log(`항목 ${items.length}개 → 샤드 ${shards.length}개(샤드당 ${SHARD}) · 서브에이전트 동시 ${K}개`);
  console.log(`1차(작은 모델) 검증 실패 ${firstFail} → 2차 재시도 후 ${secondFail} → 큰 모델 승격 후 남은 실패 ${lost}`);
  console.log(`호출: 작은 모델 ${ledger.calls.small}회, 큰 모델 ${ledger.calls.large}회, 429 백오프 ${ledger.retries429}회`);
  console.log(`비용: 작은 모델 $${smallUsd.toFixed(4)} + 큰 모델 $${largeUsd.toFixed(4)} = $${(smallUsd + largeUsd).toFixed(4)}  (전부 큰 모델이면 ≈ $${allLarge.toFixed(4)})`);
  console.log(`완료 ${done.length}/${items.length}, 중복 id ${done.length - new Set(done.map((d) => d.id)).size}개`);
  const by = done.reduce<Record<string, number>>((a, d) => ((a[d.category] = (a[d.category] ?? 0) + 1), a), {});
  console.log("분류 결과:", JSON.stringify(by));
  process.exitCode = done.length === items.length && lost === 0 ? 0 : 1;
}

main();
