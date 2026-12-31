// OpenAI Realtime 받아쓰기 서버를 흉내 낸다. 소리가 있으면 듣고, 0.5초 조용하면 한 마디로 확정한다.
import { createAudioConverter } from "@tanstack/ai";
import { WebSocketServer } from "ws";

const RATE = 24_000;

export function startFakeOpenAI(lines: string[], setupDelayMs = 0) {
  const server = new WebSocketServer({ port: 0, handleProtocols: () => "realtime" });
  const seen = { format: undefined as { type: string } | undefined, bytes: 0 };

  server.on("connection", (socket) => {
    let toPcm = (chunk: Uint8Array) => chunk;
    let bytesPerMs = (RATE * 2) / 1000;
    let vad = true;
    let turn = 0;
    let speechMs = 0;
    let quietMs = 0;
    const send = (value: object) => socket.send(JSON.stringify(value));

    const commit = () => {
      const item_id = `item-${turn}`;
      // 말의 끝을 스스로 찾지 않는 모델은 닫을 때 전체를 한 번에 확정한다
      const transcript = vad ? (lines[turn++] ?? "") : lines.join(" ");
      speechMs = quietMs = 0;
      send({ type: "input_audio_buffer.committed", item_id });
      const words = transcript.split(" ");
      words.forEach((word, i) =>
        send({ type: "conversation.item.input_audio_transcription.delta", item_id, delta: (i ? " " : "") + word }),
      );
      send({ type: "conversation.item.input_audio_transcription.completed", item_id, transcript });
    };

    socket.on("message", (raw) => {
      const message = JSON.parse(String(raw));
      if (message.type === "session.update") {
        const { format, turn_detection } = message.session.audio.input;
        seen.format = format;
        vad = turn_detection !== null;
        if (format.type === "audio/pcmu") {
          bytesPerMs = 8;
          toPcm = createAudioConverter({ encoding: "mulaw", sampleRate: 8000 }, { encoding: "linear16", sampleRate: 8000 });
        }
        setTimeout(() => send({ type: "session.updated" }), setupDelayMs);
      } else if (message.type === "input_audio_buffer.append") {
        const audio = new Uint8Array(Buffer.from(message.audio, "base64"));
        seen.bytes += audio.length;
        const pcm = toPcm(audio);
        const samples = new Int16Array(pcm.buffer, pcm.byteOffset, pcm.byteLength >> 1);
        const loud = samples.some((s) => Math.abs(s) > 1000);
        const ms = audio.length / bytesPerMs;
        if (loud) (speechMs += ms), (quietMs = 0);
        else if (speechMs) quietMs += ms;
        if (vad && speechMs && quietMs >= 500) commit();
      } else if (message.type === "input_audio_buffer.commit") {
        if (speechMs) commit();
        else send({ type: "error", error: { code: "input_audio_buffer_commit_empty", message: "buffer is empty" } });
      }
    });
  });

  const { port } = server.address() as { port: number };
  return { baseURL: `ws://127.0.0.1:${port}`, seen, stop: () => server.close() };
}
