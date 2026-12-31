// TanStack AI 1.17의 transcriptionSession()을 가짜 OpenAI 서버로 돌려 본다. API 키 불필요.
import { transcriptionSession, type LiveAudioFormat } from "@tanstack/ai";
import { openaiLiveTranscription, type OpenAILiveTranscriptionModel } from "@tanstack/ai-openai";
import { setTimeout as sleep } from "node:timers/promises";
import { WebSocket as WsWebSocket } from "ws";
import { openCaller } from "./caller.js";
import { startFakeOpenAI } from "./fake-openai.js";

const CHUNK_MS = 20;
const lines = ["주문 취소하고 싶어요", "번호는 1024번이에요"];

/** 말소리 대신 440Hz 소리를, 쉬는 구간에는 무음을 만든다. */
function* fakeSpeech(format: LiveAudioFormat, plan: Array<["talk" | "quiet", number]>) {
  const perChunk = (format.sampleRate * CHUNK_MS) / 1000;
  let t = 0;
  for (const [kind, ms] of plan) {
    for (let i = 0; i < ms / CHUNK_MS; i++) {
      if (format.encoding === "mulaw") {
        // 0xff는 무음, 0x90/0x10은 큰 양수/음수
        yield Uint8Array.from({ length: perChunk }, () => (kind === "quiet" ? 0xff : t++ % 18 < 9 ? 0x90 : 0x10));
      } else {
        const pcm = Int16Array.from({ length: perChunk }, () =>
          kind === "quiet" ? 0 : Math.round(8000 * Math.sin((2 * Math.PI * 440 * t++) / format.sampleRate)),
        );
        yield new Uint8Array(pcm.buffer);
      }
    }
  }
}

const twoTurns: Array<["talk" | "quiet", number]> = [["talk", 1200], ["quiet", 600], ["talk", 1000], ["quiet", 600]];
const makeAdapter = (model: OpenAILiveTranscriptionModel, baseURL: string) =>
  openaiLiveTranscription(model, { apiKey: "fake", baseURL, WebSocket: WsWebSocket as never });

async function scenario(label: string, model: OpenAILiveTranscriptionModel, audio: LiveAudioFormat) {
  const server = startFakeOpenAI(lines);
  let captions = 0;
  const turns: string[] = [];
  const caller = openCaller(makeAdapter(model, server.baseURL), audio, {
    onCaption: () => captions++,
    onTurn: (text) => turns.push(text),
    onError: (e) => console.log("  오류:", e.message),
  });
  let sent = 0;
  for (const chunk of fakeSpeech(audio, twoTurns)) {
    sent += chunk.length;
    caller.send(chunk);
    await sleep(1); // 실제로는 20ms마다 온다
  }
  await caller.close();
  console.log(`${label}\n  보낸 소리 ${sent}바이트 → 서버가 받은 소리 ${server.seen.bytes}바이트 (${JSON.stringify(server.seen.format)})`);
  console.log(`  자막 갱신 ${captions}번, LLM에 넘긴 말: ${JSON.stringify(turns)}`);
  server.stop();
}

console.log("1) 입력 형식과 모델에 따른 차이");
await scenario("전화 음성 μ-law 8kHz, gpt-transcribe", "gpt-transcribe", { encoding: "mulaw", sampleRate: 8000 });
await scenario("마이크 PCM 48kHz, gpt-transcribe", "gpt-transcribe", { encoding: "linear16", sampleRate: 48_000 });
await scenario("마이크 PCM 48kHz, gpt-live-transcribe", "gpt-live-transcribe", { encoding: "linear16", sampleRate: 48_000 });

console.log("\n2) 연결에 0.4초가 걸릴 때 첫 1초의 소리");
const audio: LiveAudioFormat = { encoding: "mulaw", sampleRate: 8000 };
for (const buffered of [false, true]) {
  const server = startFakeOpenAI(lines, 400);
  const adapter = makeAdapter("gpt-transcribe", server.baseURL);
  let sent = 0;
  let send: (chunk: Uint8Array) => void;
  let close: () => Promise<void>;
  if (buffered) {
    ({ send, close } = openCaller(adapter, audio, { onCaption() {}, onTurn() {}, onError() {} }));
  } else {
    let session: Awaited<ReturnType<typeof transcriptionSession>> | undefined;
    const opening = transcriptionSession({ adapter, audio }).then((s) => (session = s));
    send = (chunk) => session?.send(chunk);
    close = async () => (await opening).close();
  }
  for (const chunk of fakeSpeech(audio, [["talk", 1000]])) {
    sent += chunk.length;
    send(chunk);
    await sleep(CHUNK_MS);
  }
  await close();
  console.log(`  ${buffered ? "모아 뒀다 보내기" : "연결된 뒤에만 보내기"}: ${server.seen.bytes}/${sent}바이트 도착`);
  server.stop();
}
