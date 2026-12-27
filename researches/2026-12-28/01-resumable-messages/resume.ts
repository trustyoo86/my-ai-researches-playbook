/**
 * Claude Resumable Messages(베타)의 재개 루프. 가짜 서버로 돌리며 API를 호출하지 않는다.
 *
 *   pnpm example researches/2026-12-28/01-resumable-messages/resume.ts
 *
 * 1) 토큰이 있을 때만 재개하고, 완성된 블록만 assistant 메시지에 넣는다.
 * 2) 화면에는 replayed 델타를 건너뛰고, 블록은 모든 델타로 만든다.
 * 3) max_tokens는 요청 하나에만 걸리므로 턴 전체의 출력 상한을 따로 둔다.
 */
type Block = { type: "text"; text: string };
type Message = { role: "user"; content: string } | { role: "assistant"; content: Block[] };
type Request = {
  model: string;
  max_tokens: number;
  messages: Message[];
  resumption: { type: "enabled"; token?: string };
};
type StopDetails = { type: string; resumption?: { type: string; token?: string } } | null;
type StreamEvent =
  | { type: "content_block_start"; index: number; content_block: Block }
  | { type: "content_block_delta"; index: number; replayed: boolean; delta: { type: "text_delta"; text: string } }
  | { type: "content_block_stop"; index: number; incomplete?: boolean }
  | { type: "message_delta"; delta: { stop_reason: string; stop_details: StopDetails }; usage: { output_tokens: number } };
type Send = (request: Request) => AsyncIterable<StreamEvent>;

type Turn = {
  blocks: Block[];
  /** 끝까지 완성되지 못한 블록의 글. 화면에만 쓰고 messages에는 넣지 않는다. */
  partial: string;
  stopReason: string;
  outputTokens: number;
  requests: number;
  /** 상한에 걸려 멈췄을 때 나중에(24시간 안에) 이어 갈 토큰 */
  token?: string;
};

export async function runTurn(
  send: Send,
  first: Omit<Request, "resumption">,
  opts: { maxOutputTokens: number; onText: (text: string) => void },
): Promise<Turn> {
  const turn: Turn = { blocks: [], partial: "", stopReason: "", outputTokens: 0, requests: 0 };

  while (true) {
    const request: Request = {
      ...first,
      // 한 턴의 완성된 블록은 모두 같은 assistant 메시지 하나에 모은다.
      messages: turn.blocks.length ? [...first.messages, { role: "assistant", content: turn.blocks }] : first.messages,
      resumption: turn.token ? { type: "enabled", token: turn.token } : { type: "enabled" },
    };
    const open = new Map<number, Block>(); // 인덱스는 응답마다 0부터 다시 시작한다
    const completed: Block[] = [];
    turn.token = undefined;
    turn.partial = "";
    turn.requests++;

    for await (const event of send(request)) {
      if (event.type === "content_block_start") {
        open.set(event.index, { ...event.content_block });
      } else if (event.type === "content_block_delta") {
        open.get(event.index)!.text += event.delta.text;
        if (!event.replayed) opts.onText(event.delta.text);
      } else if (event.type === "content_block_stop") {
        const block = open.get(event.index)!;
        if (event.incomplete) turn.partial = block.text;
        else completed.push(block);
      } else {
        turn.stopReason = event.delta.stop_reason;
        turn.outputTokens += event.usage.output_tokens;
        const resumption = event.delta.stop_details?.resumption;
        // unavailable, available_on_other_model 등 다른 값이 올 수 있으므로 available만 본다.
        if (resumption?.type === "available") turn.token = resumption.token;
      }
    }

    turn.blocks = [...turn.blocks, ...completed];
    if (!turn.token || turn.outputTokens >= opts.maxOutputTokens) return turn;
  }
}

/** 문서의 이벤트 순서를 흉내 낸다. 글자 하나를 토큰 하나로 센다. */
function fakeClaude(paragraphs: string[], { giveToken = true } = {}): Send {
  return async function* (request) {
    const last = request.messages.at(-1)!;
    let block = last.role === "assistant" ? last.content.length : 0;
    let offset = Number(request.resumption.token?.split(":")[1] ?? 0);
    let budget = request.max_tokens;
    let index = 0;
    const used = () => request.max_tokens - budget;

    for (; block < paragraphs.length; block++, index++, offset = 0) {
      const text = paragraphs[block]!;
      yield { type: "content_block_start", index, content_block: { type: "text", text: "" } };
      if (offset > 0) {
        yield { type: "content_block_delta", index, replayed: true, delta: { type: "text_delta", text: text.slice(0, offset) } };
      }
      while (offset < text.length && budget > 0) {
        const piece = text.slice(offset, offset + Math.min(8, budget));
        offset += piece.length;
        budget -= piece.length;
        yield { type: "content_block_delta", index, replayed: false, delta: { type: "text_delta", text: piece } };
      }
      if (offset < text.length) {
        yield { type: "content_block_stop", index, incomplete: true };
        const resumption = giveToken ? { type: "available", token: `fake:${offset}` } : { type: "unavailable" };
        yield {
          type: "message_delta",
          delta: { stop_reason: "max_tokens", stop_details: { type: "max_tokens", resumption } },
          usage: { output_tokens: used() },
        };
        return;
      }
      yield { type: "content_block_stop", index };
    }
    yield { type: "message_delta", delta: { stop_reason: "end_turn", stop_details: null }, usage: { output_tokens: used() } };
  };
}

const paragraphs = [
  "인덱스는 책의 찾아보기와 같습니다. 전체를 읽지 않고도 원하는 행을 찾게 해 줍니다.",
  "복합 인덱스는 열 순서가 중요합니다. 앞쪽 열을 건너뛴 조건에는 제대로 쓰이지 않습니다.",
  "쓰기가 많은 표에는 인덱스를 아껴야 합니다. 행을 넣을 때마다 인덱스도 고쳐야 하기 때문입니다.",
];
const full = paragraphs.join("");
const base = { model: "claude-opus-5-6", max_tokens: 40, messages: [{ role: "user" as const, content: "SQL 인덱스 안내서를 써 줘." }] };
const check = (ok: boolean, label: string) => {
  if (!ok) throw new Error(`실패: ${label}`);
  console.log(`  통과: ${label}`);
};
const run = async (send: Send, maxOutputTokens: number) => {
  let screen = "";
  const turn = await runTurn(send, base, { maxOutputTokens, onText: (t) => (screen += t) });
  return { turn, screen };
};

console.log("1) 끝까지 재개");
const a = await run(fakeClaude(paragraphs), 10_000);
console.log(`  요청 ${a.turn.requests}번, 블록 ${a.turn.blocks.length}개, 출력 ${a.turn.outputTokens}, stop_reason=${a.turn.stopReason}`);
check(a.screen === full, "화면에 중복이나 빠진 글자가 없다");
check(a.turn.blocks.map((b) => b.text).join("") === full, "블록이 온전하다");
check(a.turn.outputTokens === full.length, "다시 온 출력은 output_tokens에 두 번 세지 않는다");

console.log("2) 턴 상한에서 멈춤");
const b = await run(fakeClaude(paragraphs), 80);
console.log(`  요청 ${b.turn.requests}번, 출력 ${b.turn.outputTokens}, 완성되지 않은 글 ${b.turn.partial.length}자`);
check(b.turn.token !== undefined && b.turn.requests === 2, "상한에서 멈추고 토큰을 남긴다");

console.log("3) 토큰을 주지 않는 응답");
const c = await run(fakeClaude(paragraphs, { giveToken: false }), 10_000);
console.log(`  요청 ${c.turn.requests}번, stop_reason=${c.turn.stopReason}, 보여 줄 글 ${c.screen.length}자`);
check(c.turn.requests === 1 && c.turn.blocks.length === 0 && c.turn.partial === c.screen, "재시도하지 않고 미완성 글만 돌려준다");
