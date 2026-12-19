/**
 * 음성 모델 + 내 에이전트 "클라이언트 측 위임" 릴레이 시뮬레이션
 *
 * Meta Muse Realtime Voice(muse-realtime-voice-1.0)는 대화는 음성 모델이 계속 이어 가고,
 * 조회·추론·행동이 필요한 요청은 내 에이전트(client-side) 또는 Muse 텍스트 모델(server-side)에 넘긴 뒤
 * 결과를 다음 답변에 녹이는 구조다. 위임은 기본으로 꺼져 있고, 세션은 WebSocket이며,
 * 공개 앱이라면 API 키는 서버에만 둬야 한다.
 *
 * 이 예제는 실제 API 없이 "브라우저 ↔ 내 릴레이 서버 ↔ 음성 모델" 구조의 서버 쪽 규칙만 시뮬레이션한다.
 *  - 브라우저는 오디오만 주고받고, 위임 이벤트·도구 결과는 보지 못한다(릴레이가 걸러냄)
 *  - 위임 요청마다 같은 delegation id로 결과를 돌려준다
 *  - 위임마다 시간 제한(넘으면 "아직 확인 중" 결과를 보내 대화가 멈추지 않게)
 *  - 동시에 여러 위임이 걸려도 id로 짝을 맞춘다(순서가 뒤바뀌어도 OK)
 *  - 사용자가 말을 끊고 주제를 바꾸면(취소) 늦게 온 결과는 버린다
 *  - 허용 목록에 없는 작업(환불 실행 등)은 에이전트가 거절한다
 *
 * 이벤트 이름·필드는 설명용으로 지은 것이다. 실제 이름은 Meta 문서(dev.meta.ai/docs/muse-realtime-voice)로 맞춘다.
 *
 *   pnpm example researches/2026-12-19/01-voice-delegation-relay/relay.ts
 *   pnpm example researches/2026-12-19/01-voice-delegation-relay/relay.ts --session   # 세션 설정 예시(JSON)만 출력
 */

// ---- 이벤트 모양(가정) --------------------------------------------------------------
type ModelEvent =
  | { type: "audio.delta"; bytes: number }
  | { type: "transcript"; role: "user" | "assistant"; text: string }
  | { type: "delegation.requested"; id: string; task: string; args: Record<string, unknown> }
  | { type: "delegation.cancelled"; id: string };
type RelayToModel = { type: "delegation.result"; id: string; status: "ok" | "timeout" | "refused" | "error"; output: string };
type RelayToBrowser = { type: "audio.delta"; bytes: number } | { type: "transcript"; role: "user" | "assistant"; text: string } | { type: "status"; text: string };

/** 실제 세션 시작 메시지 예시 — 키는 서버의 환경 변수에서만 읽는다 */
function sessionConfig() {
  return {
    url: "wss://api.meta.ai/v1/voice/realtime",
    auth: "MODEL_API_KEY (서버 환경 변수, 브라우저로 보내지 않음)",
    session: {
      model: process.env.VOICE_MODEL || "muse-realtime-voice-1.0",
      delegation: {
        mode: "client",
        // 음성 모델이 언제 넘길지 판단하는 설명 — "언제 필요한지"로 쓴다
        describe: "주문 상태·배송 조회, 재고 확인처럼 실시간 데이터가 필요할 때. 환불·결제는 상담원 연결을 안내.",
      },
    },
  };
}

// ---- 내 에이전트(도구) ----------------------------------------------------------------
const ALLOWED = new Set(["order_status", "stock_check"]);
const TOOL_LATENCY: Record<string, number> = { order_status: 120, stock_check: 40, refund_execute: 10 };

async function runAgent(task: string, args: Record<string, unknown>, signal: AbortSignal): Promise<{ status: RelayToModel["status"]; output: string }> {
  if (!ALLOWED.has(task)) return { status: "refused", output: `${task}는 음성 채널에서 실행하지 않습니다. 상담원 연결을 안내하세요.` };
  const ms = (TOOL_LATENCY[task] ?? 50) * (args.slow ? 5 : 1);
  await new Promise<void>((res, rej) => {
    const t = setTimeout(res, ms);
    signal.addEventListener("abort", () => { clearTimeout(t); rej(new Error("aborted")); }, { once: true });
  });
  if (task === "order_status") return { status: "ok", output: `주문 ${args.orderId}: 오늘 18시 도착 예정` };
  return { status: "ok", output: `${args.sku}: 재고 3개` };
}

// ---- 릴레이 ------------------------------------------------------------------------
class Relay {
  private pending = new Map<string, AbortController>();
  sentToModel: RelayToModel[] = [];
  sentToBrowser: RelayToBrowser[] = [];
  log: string[] = [];
  constructor(private timeoutMs: number, private t0 = Date.now()) {}
  private ts() { return `${String(Date.now() - this.t0).padStart(4)}ms`; }

  onModelEvent(e: ModelEvent) {
    switch (e.type) {
      case "audio.delta":
      case "transcript":
        this.sentToBrowser.push(e); // 오디오·자막만 브라우저로
        if (e.type === "transcript") this.log.push(`${this.ts()} ${e.role === "user" ? "👤" : "🔊"} ${e.text}`);
        return;
      case "delegation.requested":
        this.log.push(`${this.ts()} ↪ 위임 ${e.id} ${e.task} ${JSON.stringify(e.args)}`);
        this.sentToBrowser.push({ type: "status", text: "확인 중…" }); // 도구 이름·인자는 보내지 않는다
        void this.handle(e.id, e.task, e.args);
        return;
      case "delegation.cancelled":
        this.pending.get(e.id)?.abort();
        this.pending.delete(e.id);
        this.log.push(`${this.ts()} ✕ 위임 ${e.id} 취소(사용자가 주제를 바꿈)`);
        return;
    }
  }

  private async handle(id: string, task: string, args: Record<string, unknown>) {
    const ac = new AbortController();
    this.pending.set(id, ac);
    const timeout = new Promise<{ status: "timeout"; output: string }>((r) =>
      setTimeout(() => r({ status: "timeout", output: "조회가 오래 걸리고 있습니다. 잠시 후 다시 알려 드린다고 말하세요." }), this.timeoutMs));
    let result: { status: RelayToModel["status"]; output: string };
    try {
      result = await Promise.race([runAgent(task, args, ac.signal), timeout]);
      if (result.status === "timeout") ac.abort();
    } catch {
      result = { status: "error", output: "" };
    }
    if (!this.pending.has(id)) { this.log.push(`${this.ts()} · 위임 ${id} 결과 버림(이미 취소됨)`); return; }
    this.pending.delete(id);
    this.sentToModel.push({ type: "delegation.result", id, ...result });
    this.log.push(`${this.ts()} ↩ 결과 ${id} [${result.status}] ${result.output}`);
  }

  async drain() { while (this.pending.size) await new Promise((r) => setTimeout(r, 10)); }
}

async function main() {
  if (process.argv.includes("--session")) { console.log(JSON.stringify(sessionConfig(), null, 2)); return; }
  const relay = new Relay(300);
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const script: Array<[number, ModelEvent]> = [
    [0, { type: "transcript", role: "user", text: "주문 A-1001 언제 와요? 그리고 SKU-7 재고도요." }],
    [10, { type: "delegation.requested", id: "d1", task: "order_status", args: { orderId: "A-1001" } }],
    [12, { type: "delegation.requested", id: "d2", task: "stock_check", args: { sku: "SKU-7" } }],
    [15, { type: "transcript", role: "assistant", text: "네, 두 가지 바로 확인해 볼게요." }],
    [20, { type: "audio.delta", bytes: 3200 }],
    [200, { type: "transcript", role: "user", text: "아 그리고 지난번 건 환불해 주세요." }],
    [205, { type: "delegation.requested", id: "d3", task: "refund_execute", args: { orderId: "A-0990" } }],
    [260, { type: "transcript", role: "user", text: "B-2002도 조회해 주세요." }],
    [265, { type: "delegation.requested", id: "d4", task: "order_status", args: { orderId: "B-2002", slow: true } }],
    [300, { type: "delegation.requested", id: "d5", task: "order_status", args: { orderId: "C-3003", slow: true } }],
    [320, { type: "transcript", role: "user", text: "C-3003은 됐어요, 취소할게요." }],
    [322, { type: "delegation.cancelled", id: "d5" }],
  ];
  let last = 0;
  for (const [at, ev] of script) { await wait(at - last); last = at; relay.onModelEvent(ev); }
  await relay.drain();

  console.log(relay.log.join("\n"));
  const ids = relay.sentToModel.map((r) => `${r.id}:${r.status}`);
  console.log(`\n모델로 보낸 결과 ${relay.sentToModel.length}개 → ${ids.join(", ")}`);
  const leaked = relay.sentToBrowser.filter((m) => JSON.stringify(m).match(/order_status|stock_check|refund_execute|delegation/));
  console.log(`브라우저로 보낸 메시지 ${relay.sentToBrowser.length}개, 도구 정보 노출 ${leaked.length}개`);
  const order = relay.sentToModel.map((r) => r.id).join(" ");
  console.log(`결과 도착 순서: ${order} (요청 순서와 달라도 id로 짝을 맞춘다)`);
  const ok = leaked.length === 0 && !relay.sentToModel.some((r) => r.id === "d5") && relay.sentToModel.find((r) => r.id === "d3")?.status === "refused" && relay.sentToModel.find((r) => r.id === "d4")?.status === "timeout";
  console.log(ok ? "불변식 4/4 통과 (노출 없음 · 취소 결과 버림 · 비허용 작업 거절 · 시간 초과 응답)" : "불변식 실패");
  process.exitCode = ok ? 0 : 1;
}

main();
