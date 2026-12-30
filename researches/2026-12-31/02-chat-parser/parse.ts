// Transformers.js 4.4의 채팅 응답 파서를 모델 없이 돌려 본다.
// 토크나이저와 response_template은 이 예제용으로 만든 것이고, 파서는 실제 라이브러리 코드다.
import { PreTrainedTokenizer } from "@huggingface/transformers";

const responseTemplate = {
  version: 1,
  defaults: { role: "assistant" },
  start_anchor: "<|im_start|>assistant\n",
  fields: {
    reasoning_content: { open: "<think>", close: "</think>" },
    tool_calls: {
      open_pattern: "<call name=(?<name>\\w+)>",
      close: "</call>",
      content: "json",
      repeats: true,
      transform: { type: "function", function: { name: "{name}", arguments: "{content}" } },
    },
    content: { close: "<|im_end|>" }, // open이 없는 필드가 나머지 글을 받는다
  },
};

const tokenizerJSON = {
  version: "1.0",
  added_tokens: [],
  normalizer: null,
  pre_tokenizer: { type: "Whitespace" },
  post_processor: null,
  decoder: null,
  model: { type: "WordLevel", vocab: { "[UNK]": 0 }, unk_token: "[UNK]" },
};
const tokenizer = new PreTrainedTokenizer(tokenizerJSON, {
  tokenizer_class: "PreTrainedTokenizer",
  unk_token: "[UNK]",
  response_template: responseTemplate,
});

const tools = [
  {
    type: "function",
    function: {
      name: "find_order",
      description: "주문 조회",
      parameters: { type: "object", properties: { id: { type: "string" }, days: { type: "integer" } } },
    },
  },
];

// 채팅 템플릿이 <think>를 미리 써 두는 모델이 있다. 그러면 출력에는 여는 태그가 없다.
const prompt = "<|im_start|>user\n1024번 주문 언제 와?<|im_end|>\n<|im_start|>assistant\n<think>";
const output =
  '주문을 먼저 찾아야 한다.</think>주문을 확인할게요.<call name=find_order>{"id": "1024", "days": "7"}</call><|im_end|>';
// 태그 중간에서 잘린 조각
const chunks = output.match(/[\s\S]{1,5}/g)!;

console.log("1) 흔한 정규식으로 생각 지우기");
const naive = output.replace(/<think>[\s\S]*?<\/think>/g, "");
console.log("  ", naive.slice(0, 40), "…");
const naiveLeaks = naive.includes("먼저 찾아야");
console.log("   생각이 화면에 샌다:", naiveLeaks);

console.log("\n2) parse_response");
const message = tokenizer.parse_response(output, { prefix: prompt, tools });
console.log(JSON.stringify(message, null, 2));

console.log("\n3) prefix를 빈 문자열로 넘기면");
const wrong = tokenizer.parse_response(output, { prefix: "", tools });
console.log("   content:", JSON.stringify(wrong.content));

console.log("\n4) 5글자씩 스트리밍");
const parser = tokenizer.get_response_parser({ prefix: prompt, tools });
let screen = "";
let status = "";
const handle = (e: any) => {
  if (e.type === "region_open") status += `[${e.field}] `;
  if (e.type === "region_chunk" && e.field === "content") screen += e.text; // 답변만 화면에
};
parser.initial_events.forEach(handle);
for (const c of chunks) parser.feed(c).forEach(handle);
const [streamed, finalEvents] = parser.finalize();
finalEvents.forEach(handle);
console.log("   열린 순서:", status);
console.log("   화면:", screen);

const args = message.tool_calls[0].function.arguments;
const ok =
  naiveLeaks &&
  message.content === "주문을 확인할게요." &&
  args.days === 7 &&
  args.id === "1024" &&
  screen === message.content &&
  JSON.stringify(streamed) === JSON.stringify(message);
console.log("\n기대대로:", ok);
if (!ok) process.exitCode = 1;
