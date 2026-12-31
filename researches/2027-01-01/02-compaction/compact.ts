// AI SDK 7.1.3+의 대화 압축 도우미를 가짜 모델로 확인한다. API 키 불필요.
import {
  createSummaryMessage,
  extractSummary,
  generateText,
  isStepCount,
  isSummaryMessage,
  mapToolResults,
  splitMessages,
  tokenUsage,
  tool,
  ToolLoopAgent,
  validateModelMessages,
  type ModelMessage,
} from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { z } from "zod";

const LOG_READS = 12;
const COMPACT_AT = 6_000; // 데모용으로 작게 잡은 입력 토큰 기준
const roughTokens = (value: unknown) => Math.ceil(JSON.stringify(value).length / 4);
const reply = (inputTokens: number) => ({
  usage: {
    inputTokens: { total: inputTokens, noCache: inputTokens, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 40, text: 40, reasoning: 0 },
  },
  warnings: [],
});

/** 로그를 12번 읽은 뒤 답하는 가짜 모델. 실제 모델이 받을 입력 크기를 기록한다. */
function fakeAgentModel(sizes: number[]) {
  return new MockLanguageModelV4({
    doGenerate: async ({ prompt }) => {
      sizes.push(roughTokens(prompt));
      const turn = sizes.length;
      if (turn > LOG_READS) {
        return {
          content: [{ type: "text", text: "3번 로그의 결제 시간 초과가 원인입니다." }],
          finishReason: { unified: "stop", raw: "stop" },
          ...reply(sizes.at(-1)!),
        };
      }
      return {
        content: [{ type: "tool-call", toolCallId: `call-${turn}`, toolName: "readLog", input: JSON.stringify({ page: turn }) }],
        finishReason: { unified: "tool-calls", raw: "tool_use" },
        ...reply(sizes.at(-1)!),
      };
    },
  });
}

let summaryCalls = 0;
const summaryModel = new MockLanguageModelV4({
  doGenerate: async ({ prompt }) => {
    summaryCalls++;
    return {
      content: [{ type: "text", text: `지금까지 로그를 읽었고 3번에서 결제 시간 초과를 찾았다. (요약 ${summaryCalls})` }],
      finishReason: { unified: "stop", raw: "stop" },
      ...reply(roughTokens(prompt)),
    };
  },
});

const tools = {
  readLog: tool({
    description: "서버 로그 한 쪽을 읽는다",
    inputSchema: z.object({ page: z.number() }),
    execute: async ({ page }) => `page ${page}\n${"GET /checkout 200 12ms\n".repeat(200)}`,
  }),
};

/** 압축한 메시지를 돌려준다. 줄일 것이 없으면 undefined. */
export async function compact(messages: ModelMessage[], keepCurrentTurn: boolean, usage?: ReturnType<typeof tokenUsage>) {
  const { system, custom, older, recent } = splitMessages({ messages, keepRecentExchanges: 2, keepCurrentTurn });
  if (older.length === 0) return undefined;

  const { summary, messages: rest } = extractSummary(older);
  const result = await generateText({
    model: summaryModel,
    instructions: "사용자의 목표, 확인한 사실, 남은 일을 빠뜨리지 말고 요약한다.",
    messages: [...(summary ? [summary] : []), ...rest, { role: "user", content: "요약을 갱신해 줘." }],
  });
  usage?.record(result.usage, { label: "compaction" });

  const next = [...system, ...custom, createSummaryMessage(result.text), ...recent];
  const checked = validateModelMessages({ messages: next, previousMessages: messages });
  if (!checked.valid) throw new Error(checked.issues.map((i) => `[${i.code}] ${i.message}`).join("\n"));
  return next;
}

async function run(label: string, mode: "none" | "keep-turn" | "split-turn" | "trim") {
  const sizes: number[] = [];
  const usage = tokenUsage();
  summaryCalls = 0;
  const agent = new ToolLoopAgent({
    model: fakeAgentModel(sizes),
    tools,
    stopWhen: isStepCount(20),
    onStepEnd: usage.onStepEnd,
    prepareStep: async ({ messages }) => {
      if (mode === "none" || (usage.last?.inputTokens ?? 0) < COMPACT_AT) return;
      if (mode === "trim") {
        return {
          messages: mapToolResults(messages, ({ output, exchangesFromEnd }) =>
            exchangesFromEnd >= 2 && output.type === "text" && output.value.length > 300
              ? { type: "text", value: `${output.value.slice(0, 200)}\n...[생략]` }
              : undefined,
          ),
        };
      }
      const next = await compact(messages, mode === "keep-turn", usage);
      return next && { messages: next };
    },
  });
  const result = await agent.generate({ prompt: "결제 실패 원인을 로그에서 찾아 줘." });
  console.log(
    `${label}\n  단계별 입력: ${sizes.join(" → ")}\n  최대 ${Math.max(...sizes)}, 합계 ${usage.totals.inputTokens}, 요약 호출 ${summaryCalls}번`,
  );
  return result;
}

console.log("1) 단순 slice와 splitMessages 비교");
const history: ModelMessage[] = [
  { role: "user", content: "주문 A 상태 알려 줘" },
  { role: "assistant", content: [{ type: "tool-call", toolCallId: "a", toolName: "order", input: { id: "A" } }] },
  { role: "tool", content: [{ type: "tool-result", toolCallId: "a", toolName: "order", output: { type: "text", value: "배송 중" } }] },
  { role: "assistant", content: "배송 중입니다." },
  { role: "user", content: "언제 와?" },
];
const sliced = validateModelMessages({ messages: history.slice(-3) });
console.log("  slice(-3):", sliced.valid ? "정상" : sliced.issues.map((i) => i.code).join(", "));
const safe = splitMessages({ messages: history, keepRecentExchanges: 3 });
const safeCheck = validateModelMessages({ messages: safe.recent });
console.log("  splitMessages:", safe.recent.map((m) => m.role).join(","), safeCheck.valid ? "정상" : safeCheck.issues.map((i) => i.code));

console.log("\n2) 로그를 12번 읽는 에이전트 (사용자 메시지는 하나)");
await run("압축 없음", "none");
await run("요약, keepCurrentTurn: true (기본값)", "keep-turn");
const compacted = await run("요약, keepCurrentTurn: false", "split-turn");
await run("오래된 도구 결과만 줄이기 (모델 호출 없음)", "trim");

console.log("\n3) 결과를 저장할 때 (요약한 실행)");
const all = compacted.responseMessages;
console.log(`  responseMessages: ${all.length}개, 약 ${roughTokens(all)}토큰, 요약 포함: ${all.some(isSummaryMessage)}`);
