// AI SDK 7 Tool Search 실습 — deferLoading 툴이 toolSearch로 찾아졌을 때만 호출되는지,
// stopWhen을 빼먹으면 정말 호출 기회가 없는지 두 버전을 비교한다.
// 실습 핵심: stopWhen 지정 시에만 "[tool call] weather(...)" 로그가 찍혀야 한다.
// 출처: https://vercel.com/changelog/ai-sdk-7 (toolSearch 7.0.104, 최신 7.0.177 @ 2026-11-18)
import "dotenv/config";
import { generateText, tool, toolSearch, isStepCount } from "ai";
import { z } from "zod";

// "anthropic/claude-sonnet-5" 문자열 모델은 Vercel AI Gateway 경유 — AI_GATEWAY_API_KEY 필요
const MODEL = "anthropic/claude-sonnet-5";

const tools = {
  search: toolSearch({ maxResults: 2 }),
  weather: tool({
    deferLoading: true, // 검색 결과에 포함되기 전까지는 프롬프트에 노출되지 않는다
    description: "Get current weather for a city",
    inputSchema: z.object({ city: z.string() }),
    execute: async ({ city }) => {
      console.log(`[tool call] weather(${city}) 실행됨`);
      return { city, tempC: 18 };
    },
  }),
  getInvoice: tool({
    deferLoading: true,
    description: "Look up an invoice by id",
    inputSchema: z.object({ invoiceId: z.string() }),
    execute: async ({ invoiceId }) => ({ invoiceId, status: "paid", duplicate: false }),
  }),
};

async function withStopWhen() {
  const result = await generateText({
    model: MODEL,
    tools,
    stopWhen: isStepCount(4),
    prompt: "서울 날씨 알려줘.",
  });
  console.log("--- stopWhen 지정 ---");
  console.log("steps:", result.steps.length);
  console.log(result.text);
}

async function withoutStopWhen() {
  const result = await generateText({
    model: MODEL,
    tools,
    prompt: "서울 날씨 알려줘.",
  });
  console.log("--- stopWhen 미지정(기본값: 단일 스텝) ---");
  console.log("steps:", result.steps.length);
  console.log(result.text);
}

await withStopWhen();
await withoutStopWhen();
