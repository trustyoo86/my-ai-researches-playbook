// 오디오가 연결보다 먼저 와도 앞부분을 잃지 않게 감싼 받아쓰기 세션.
import { transcriptionSession, type LiveAudioFormat, type AnyLiveTranscriptionAdapter } from "@tanstack/ai";

interface Handlers {
  onCaption: (text: string) => void; // 계속 바뀌는 자막
  onTurn: (text: string) => void; // 사용자가 말을 마쳤을 때 LLM에 넘길 글
  onError: (error: Error) => void;
}

export function openCaller(adapter: AnyLiveTranscriptionAdapter, audio: LiveAudioFormat, handlers: Handlers) {
  const early: Array<Uint8Array | string> = [];
  let segments: string[] = [];
  const flushTurn = () => {
    if (segments.length) handlers.onTurn(segments.join(" "));
    segments = [];
  };

  let live: Awaited<ReturnType<typeof transcriptionSession>> | undefined;
  const ready = transcriptionSession({ adapter, audio, language: "ko" }).then((session) => {
    // 핸들러를 먼저 단다. 핸들러가 없을 때 온 이벤트는 사라진다.
    session.on("interim", (e) => handlers.onCaption([...segments, e.text].join(" ")));
    session.on("final", (e) => void segments.push(e.text));
    session.on("turn-end", flushTurn);
    session.on("end", flushTurn); // turn-end가 없는 모델이나 끊긴 연결에서도 남은 글을 넘긴다
    session.on("error", (e) => handlers.onError(e.error)); // 연결된 뒤의 오류는 throw되지 않는다
    for (const chunk of early.splice(0)) session.send(chunk);
    live = session;
  });

  return {
    send: (chunk: Uint8Array | string) => (live ? live.send(chunk) : void early.push(chunk)),
    close: async () => {
      await ready;
      await live?.close();
    },
  };
}
