// AI SDK 코드 모드: 같은 질문을 일반 도구 호출과 코드 모드로 처리해 비교한다.
// 모델은 가짜다(API 키 불필요). 모델이 쓴 코드는 실제 QuickJS 샌드박스에서 돌아간다.
// Linux에서는 Bubblewrap이 필요하다: sudo apt-get install bubblewrap
import {
  experimental_codeModeTool as codeModeTool,
  experimental_runCodeMode as runCodeMode,
} from "@ai-sdk/code-mode";
import { generateText, isStepCount, tool, type ToolSet } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { z } from "zod";

const ORDERS = 20;
const LATENCY_MS = 50;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const roughTokens = (value: unknown) => Math.ceil(JSON.stringify(value).length / 4);

// 실제 서비스라면 세션에서 꺼낸 사용자 ID다. 모델이 쓴 코드가 정하게 두지 않는다.
const sessionUserId = "user_1";
const ownerOf = (orderId: string) => (orderId.startsWith("o_") ? "user_1" : "user_2");

const listOrders = tool({
  description: "로그인한 사용자의 주문 목록",
  inputSchema: z.object({}),
  outputSchema: z.array(z.object({ id: z.string(), total: z.number() })),
  execute: async () => {
    await sleep(LATENCY_MS);
    return Array.from({ length: ORDERS }, (_, i) => ({ id: `o_${i + 1}`, total: 10_000 + i * 1_000 }));
  },
});

const getShipment = tool({
  description: "주문 하나의 배송 정보",
  inputSchema: z.object({ orderId: z.string() }),
  outputSchema: z.object({ orderId: z.string(), lateDays: z.number(), events: z.array(z.string()) }),
  execute: async ({ orderId }) => {
    await sleep(LATENCY_MS);
    // 권한은 도구 안에서 확인한다. 샌드박스는 이 검사를 대신하지 않는다.
    if (ownerOf(orderId) !== sessionUserId) throw new Error("내 주문이 아닙니다");
    const n = Number(orderId.slice(2));
    return {
      orderId,
      lateDays: n % 6 === 0 ? 3 : 0,
      events: Array.from({ length: 12 }, (_, i) => `2026-12-${10 + i} 10:00 물류센터 ${i + 1} 통과`),
    };
  },
});

const refund = tool({
  description: "주문을 환불한다",
  inputSchema: z.object({ orderId: z.string() }),
  execute: async ({ orderId }) => {
    console.log("  !! 환불 실행됨", orderId);
    return { refunded: orderId };
  },
});

const PROGRAM = `
const orders = await tools.listOrders({});
const shipments = await Promise.all(orders.map((o) => tools.getShipment({ orderId: o.id })));
const late = new Map(shipments.filter((s) => s.lateDays >= 2).map((s) => [s.orderId, s.lateDays]));
const hit = orders.filter((o) => late.has(o.id));
return { orders: hit.map((o) => ({ id: o.id, lateDays: late.get(o.id) })), total: hit.reduce((a, o) => a + o.total, 0) };
`;

type Call = { toolName: string; input: unknown };
/** 단계마다 정해진 도구를 부르고, 더 부를 것이 없으면 답하는 가짜 모델 */
function fakeModel(plan: Call[][], log: { inputs: number[]; tools: string[] }) {
  return new MockLanguageModelV4({
    doGenerate: async ({ prompt, tools }) => {
      const step = log.inputs.length;
      log.inputs.push(roughTokens(prompt) + roughTokens(tools ?? []));
      log.tools = (tools ?? []).map((t) => t.name);
      const calls = plan[step];
      return {
        content: calls
          ? calls.map((c, i) => ({
              type: "tool-call" as const,
              toolCallId: `c${step}-${i}`,
              toolName: c.toolName,
              input: JSON.stringify(c.input),
            }))
          : [{ type: "text" as const, text: "이틀 이상 늦은 주문은 3건, 합계 63,000원입니다." }],
        finishReason: calls ? { unified: "tool-calls" as const, raw: "tool_use" } : { unified: "stop" as const, raw: "stop" },
        usage: {
          inputTokens: { total: 0, noCache: 0, cacheRead: 0, cacheWrite: 0 },
          outputTokens: { total: 0, text: 0, reasoning: 0 },
        },
        warnings: [],
      };
    },
  });
}

const prompt = "이틀 이상 늦은 내 주문과 합계 금액을 알려 줘.";
const tools = { code_mode: codeModeTool({ executionPolicy: { timeoutMs: 10_000, maxBridgeRequests: 50 } }), listOrders, getShipment, refund };

async function compare(label: string, plan: Call[][], codeMode: boolean) {
  const log = { inputs: [] as number[], tools: [] as string[] };
  const started = performance.now();
  const shared = { model: fakeModel(plan, log), stopWhen: isStepCount(30), prompt };
  const result = codeMode
    ? await generateText({
        ...shared,
        tools,
        // refund는 적지 않았으므로 모델이 직접 부르는 도구로 남는다.
        experimental_toolCallers: { listOrders: ["code_mode"], getShipment: ["code_mode"] },
      })
    : await generateText({ ...shared, tools: { listOrders, getShipment, refund } });
  console.log(`${label}
  모델 호출 ${log.inputs.length}번, 입력 합계 약 ${log.inputs.reduce((a, b) => a + b, 0)}토큰 (${log.inputs.join(" → ")})
  모델에게 보인 도구: ${log.tools.join(", ")} / 도구와 샌드박스 시간 ${Math.round(performance.now() - started)}ms`);
  return result.steps[0]!.toolResults[0]?.output;
}

const ids = Array.from({ length: ORDERS }, (_, i) => `o_${i + 1}`);
const shipmentCall = (orderId: string) => ({ toolName: "getShipment", input: { orderId } });
console.log("1) 같은 질문을 세 가지 방식으로");
await compare("하나씩 호출", [[{ toolName: "listOrders", input: {} }], ...ids.map((id) => [shipmentCall(id)])], false);
await compare("한 번에 병렬 호출", [[{ toolName: "listOrders", input: {} }], ids.map(shipmentCall)], false);
const coded = await compare("코드 모드", [[{ toolName: "code_mode", input: { js: PROGRAM } }]], true);
console.log("  모델이 받은 결과:", JSON.stringify(coded));

console.log("\n2) 샌드박스가 막는 것과 막지 않는 것");
async function attempt(label: string, js: string, extra: ToolSet = {}) {
  try {
    const value = await runCodeMode({
      js,
      tools: { listOrders, getShipment, refund, ...extra },
      options: { executionPolicy: { timeoutMs: 5_000, cpuTimeoutMs: 1_000, maxBridgeRequests: 50 } },
    });
    console.log(`  ${label}: 성공 → ${JSON.stringify(value)}`);
  } catch (error) {
    console.log(`  ${label}: 실패 → ${(error as Error).message.split("\n")[0]}`);
  }
}
const refundWithApproval = { ...refund, needsApproval: true };
await attempt("process와 fetch 찾기", "return [typeof process, typeof fetch];");
await attempt("무한 반복", "while (true) {}");
await attempt("도구 60번 호출(한도 50)", "for (let i = 0; i < 60; i++) await tools.getShipment({ orderId: 'o_1' });");
await attempt("await 빠뜨림", "tools.listOrders({}); return 'ok';");
await attempt("남의 주문 조회", "return await tools.getShipment({ orderId: 'x_1' });");
await attempt("승인이 필요한 환불", "return await tools.refund({ orderId: 'o_1' });", { refund: refundWithApproval });
await attempt("승인 없는 환불", "return await tools.refund({ orderId: 'o_1' });");
