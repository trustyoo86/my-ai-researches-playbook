// Claude SDK가 만드는 OpenTelemetry span을 콘솔에서 확인한다. API는 호출하지 않는다(가짜 fetch).
import assert from "node:assert/strict";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
import { SpanKind, context, propagation, trace } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { W3CTraceContextPropagator } from "@opentelemetry/core";
import { InMemorySpanExporter, SimpleSpanProcessor, TracerProvider, type ReadableSpan } from "@opentelemetry/sdk-trace";
import { z } from "zod";

const SECRET = "주문번호 A-1029";
const exporter = new InMemorySpanExporter();
const provider = new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter })] });

// 부모-자식 연결에는 context manager가, API로 trace를 잇는 데에는 W3C propagator가 필요하다.
context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
propagation.setGlobalPropagator(new W3CTraceContextPropagator());
trace.setGlobalTracerProvider(provider);

// 가짜 Claude API: 첫 요청에는 도구 호출, 다음 요청에는 최종 답을 돌려준다.
const sentTraceparents: string[] = [];
const fakeFetch: typeof fetch = async (_url, init) => {
  sentTraceparents.push(new Headers(init?.headers).get("traceparent") ?? "(없음)");
  const body = JSON.parse(String(init?.body));
  // tool runner는 대화 전체 대신 도구 결과만 이어 보내므로(message threads) 메시지 개수로 구분하지 않는다.
  const second = JSON.stringify(body.messages).includes("tool_result");
  return Response.json(
    {
      id: second ? "msg_2" : "msg_1",
      type: "message",
      role: "assistant",
      model: body.model,
      stop_reason: second ? "end_turn" : "tool_use",
      stop_sequence: null,
      content: second
        ? [{ type: "text", text: "내일 도착합니다." }]
        : [{ type: "tool_use", id: "toolu_1", name: "get_order", input: { id: "A-1029" } }],
      // input_tokens는 캐시에 걸리지 않은 부분만 센다. span의 값은 캐시까지 더한 값이다.
      usage: { input_tokens: 100, output_tokens: 20, cache_read_input_tokens: 900, cache_creation_input_tokens: 0 },
    },
    { headers: { "request-id": second ? "req_2" : "req_1" } },
  );
};

const getOrder = betaZodTool({
  name: "get_order",
  description: "주문의 배송 상태를 조회한다",
  inputSchema: z.object({ id: z.string() }),
  run: async () => "배송 중, 내일 도착",
});

async function runAgent(contentMode: "metadata_only" | "content") {
  exporter.reset();
  const client = new Anthropic({ apiKey: "fake", fetch: fakeFetch, openTelemetry: { traces: { contentMode } } });
  await trace.getTracer("my-app").startActiveSpan("POST /api/support", async (span) => {
    await client.beta.messages.toolRunner({
      model: "claude-sonnet-5-6",
      max_tokens: 1024,
      max_iterations: 5,
      tools: [getOrder],
      messages: [{ role: "user", content: `${SECRET} 언제 와요?` }],
    });
    span.end();
  });
  return exporter.getFinishedSpans();
}

function printTree(spans: readonly ReadableSpan[], parent?: string, depth = 0) {
  for (const s of spans.filter((x) => x.parentSpanContext?.spanId === parent)) {
    const tokens = s.attributes["gen_ai.usage.input_tokens"];
    console.log(`${"  ".repeat(depth)}- ${s.name}${tokens ? ` (입력 ${tokens}, 출력 ${s.attributes["gen_ai.usage.output_tokens"]})` : ""}`);
    printTree(spans, s.spanContext().spanId, depth + 1);
  }
}

const has = (spans: readonly ReadableSpan[], text: string) => JSON.stringify(spans.map((s) => s.attributes)).includes(text);

console.log("[1] 요청 하나의 trace");
const metadata = await runAgent("metadata_only");
printTree(metadata);
assert.equal(new Set(metadata.map((s) => s.spanContext().traceId)).size, 1);

console.log("\n[2] API 추적까지 켜면 단순 합산은 몇 배로 부푼다");
// SDK span 아래에 API가 보낼 SERVER span과 model_request span이 붙은 모습을 흉내 낸다.
type Row = { id: string; parent?: string; name: string; kind: SpanKind; input: number };
const sdkRows: Row[] = metadata.map((s) => ({
  id: s.spanContext().spanId,
  parent: s.parentSpanContext?.spanId,
  name: s.name,
  kind: s.kind,
  input: Number(s.attributes["gen_ai.usage.input_tokens"] ?? 0),
}));
const withApi = sdkRows.flatMap((r) =>
  r.name !== "anthropic.messages.create"
    ? [r]
    : [
        r,
        { id: `${r.id}-api`, parent: r.id, name: r.name, kind: SpanKind.SERVER, input: r.input },
        { id: `${r.id}-model`, parent: `${r.id}-api`, name: "anthropic.model_request", kind: SpanKind.INTERNAL, input: r.input },
      ],
);
// 문서의 규칙: 모델 실행 span만 더하고, API span이 없는 요청만 SDK의 CLIENT span으로 센다.
const MODEL_SPANS = new Set(["anthropic.model_request", "anthropic.compaction", "anthropic.session.outcome_evaluation"]);
function inputTokens(rows: Row[]) {
  const coveredByApi = new Set(rows.filter((r) => r.kind === SpanKind.SERVER).map((r) => r.parent));
  return rows
    .filter((r) => MODEL_SPANS.has(r.name) || (r.name === "anthropic.messages.create" && r.kind === SpanKind.CLIENT && !coveredByApi.has(r.id)))
    .reduce((n, r) => n + r.input, 0);
}
const naive = withApi.reduce((n, r) => n + r.input, 0);
console.log(`  단순 합산 ${naive}, 규칙대로 ${inputTokens(withApi)}, SDK span만 있을 때 ${inputTokens(sdkRows)}`);
assert.equal(inputTokens(withApi), 2000);
assert.equal(inputTokens(sdkRows), 2000);

console.log("\n[3] API로 보낸 traceparent (이 값으로 서버 쪽 span이 같은 trace에 붙는다)");
sentTraceparents.forEach((t) => console.log(`  ${t}`));
assert.ok(sentTraceparents.every((t) => t.includes(metadata[0]!.spanContext().traceId)));

console.log("\n[4] 고객 문장이 span에 남는가");
const content = await runAgent("content");
console.log(`  metadata_only(기본): ${has(metadata, SECRET)}`);
console.log(`  content: ${has(content, SECRET)}`);
assert.equal(has(metadata, SECRET), false);
assert.equal(has(content, SECRET), true);
