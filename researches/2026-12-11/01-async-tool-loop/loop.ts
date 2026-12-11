/**
 * Claude async tools(2026-12-09 GA) — 오프라인 루프 시뮬레이터
 *
 * 느린 도구 호출에 바로 `tool_result { status: "running" }`을 돌려주고, 일이 끝나면
 * 같은 tool_use_id로 "late result"(최종 결과)를 다음 user 메시지에 넣는 흐름을
 * API 키 없이 재현한다. Claude 응답은 미리 짜 둔 스크립트(가짜 모델)로 대신한다.
 *
 *   pnpm example researches/2026-12-11/01-async-tool-loop/loop.ts            # 시뮬레이션 + 규칙 검사
 *   pnpm example researches/2026-12-11/01-async-tool-loop/loop.ts --json     # 각 턴에 보낼 messages를 JSON으로
 *   pnpm example researches/2026-12-11/01-async-tool-loop/loop.ts --request  # 실제 API에 보낼 요청 본문 예시(전송 안 함)
 *
 * 문서에서 확인한 것 (platform.claude.com async tools / manage async tool calls):
 *  - running result = status: "running"인 tool_result. 호출을 열어 둔다.
 *  - final result   = 그 밖의 tool_result(status 없음, "completed", "failed"). 호출을 닫는다.
 *  - 첫 결과는 호출 바로 다음 user 메시지에, late result는 그 뒤 메시지에.
 *  - 아직 보내지 않은 결과를 갱신할 때의 교체 규칙(아래 placeResult).
 *  - Claude가 할 일이 없을 때 부르는 wait 도구는 앱이 tools에 선언하고 응답한다(changelog: wait_20261101).
 * 확인하지 못한 것 (TODO 표시):
 *  - wait 도구 선언의 정확한 필드(name 등), 지원 모델 목록. --request 출력은 형태 예시일 뿐이다.
 */

type Status = "running" | "completed" | "failed" | undefined;
interface ToolResult { type: "tool_result"; tool_use_id: string; status?: Exclude<Status, undefined>; content: string }
interface ToolUse { type: "tool_use"; id: string; name: string; input: Record<string, unknown> }
type Block = ToolResult | ToolUse | { type: "text"; text: string };
interface Message { role: "user" | "assistant"; content: Block[] }

const isRunning = (r: ToolResult) => r.status === "running";

// ---- 1. 앱 쪽 상태: 열린 호출과 "다음 user 메시지에 실을 결과" ----------------------------
interface OpenCall { id: string; name: string; doneAt: number; progressAt?: number; firstSent: boolean }

export class AsyncToolHost {
  open = new Map<string, OpenCall>();
  /** 다음 user 메시지에 들어갈 tool_result들 (tool_use_id → block) */
  outbox = new Map<string, ToolResult>();
  /** 각 호출에 대해 outbox에 들어간 결과가 '첫 결과'인지 기록 */
  private outboxIsFirst = new Set<string>();
  log: string[] = [];

  /**
   * 문서의 교체 규칙:
   *  outbox에 그 호출 결과 없음            → 추가
   *  outbox에 '첫 running 결과' + 새 final  → 새 결과 하나로 교체
   *  outbox에 '첫 running 결과' + 새 running→ 그대로 두고 새 출력은 아직 보내지 않음
   *  outbox에 progress update(late running) → 새 결과(running/final)로 교체
   */
  placeResult(r: ToolResult, isFirst: boolean) {
    const prev = this.outbox.get(r.tool_use_id);
    if (!prev) {
      this.outbox.set(r.tool_use_id, r);
      if (isFirst) this.outboxIsFirst.add(r.tool_use_id);
      return "add";
    }
    const prevIsFirstRunning = this.outboxIsFirst.has(r.tool_use_id) && isRunning(prev);
    if (prevIsFirstRunning && isRunning(r)) return "hold";
    this.outbox.set(r.tool_use_id, r); // 첫 running 결과를 final로 교체하면 그게 곧 첫 결과(=동기 호출처럼 보임)
    return "replace";
  }

  /** Claude의 tool_use를 처리: 빠른 도구는 바로 final, 느린 도구는 running으로 응답 */
  handleToolUse(t: ToolUse, now: number) {
    if (t.name === "wait") {
      // wait는 동기 도구: 다음 사건(진행/완료)까지 시계를 당겨 그 결과를 함께 실어 보낸다
      const next = Math.min(...[...this.open.values()].map((c) => c.progressAt ?? c.doneAt), Infinity);
      const waited = Number.isFinite(next) ? Math.max(0, next - now) : 0;
      this.placeResult({ type: "tool_result", tool_use_id: t.id, content: `waited ${waited}s` }, true);
      this.log.push(`t=${now}s wait → ${waited}s 기다림`);
      return Number.isFinite(next) ? next : now;
    }
    const slow = SLOW_TOOLS[t.name];
    if (!slow) {
      this.placeResult({ type: "tool_result", tool_use_id: t.id, content: FAST_TOOLS[t.name]?.(t.input) ?? "unknown tool", status: FAST_TOOLS[t.name] ? undefined : "failed" }, true);
      this.log.push(`t=${now}s ${t.name} → 즉시 final`);
      return now;
    }
    this.open.set(t.id, { id: t.id, name: t.name, doneAt: now + slow.seconds, progressAt: slow.progressAfter ? now + slow.progressAfter : undefined, firstSent: false });
    this.placeResult({ type: "tool_result", tool_use_id: t.id, status: "running", content: `${t.name} started; about ${slow.seconds}s` }, true);
    this.log.push(`t=${now}s ${t.name} → running (약 ${slow.seconds}s)`);
    return now;
  }

  /** 시계가 흐르며 끝난 일/진행 상황을 outbox에 올린다 */
  tick(now: number) {
    for (const c of [...this.open.values()]) {
      if (c.progressAt !== undefined && now >= c.progressAt && now < c.doneAt) {
        const how = this.placeResult({ type: "tool_result", tool_use_id: c.id, status: "running", content: `${c.name}: 60% (진행 상황)` }, false);
        this.log.push(`t=${now}s ${c.name} 진행 업데이트 → ${how}`);
        c.progressAt = undefined;
      }
      if (now >= c.doneAt) {
        const ok = SLOW_TOOLS[c.name].result;
        const how = this.placeResult({ type: "tool_result", tool_use_id: c.id, status: ok.status, content: ok.content }, false);
        this.log.push(`t=${now}s ${c.name} 완료(${ok.status}) → late result ${how}`);
        this.open.delete(c.id);
      }
    }
  }

  /** outbox를 user 메시지로 비운다 — tool_result 블록이 텍스트보다 앞에 오게 */
  flush(userText?: string): Message | null {
    if (!this.outbox.size && !userText) return null;
    const content: Block[] = [...this.outbox.values()];
    if (userText) content.push({ type: "text", text: userText });
    this.outbox.clear();
    this.outboxIsFirst.clear();
    return { role: "user", content };
  }
}

// ---- 2. 가짜 도구들 -------------------------------------------------------------------
const FAST_TOOLS: Record<string, (i: Record<string, unknown>) => string> = {
  read_file: (i) => `// ${i.path}\nexport const add = (a, b) => a + b;`,
};
const SLOW_TOOLS: Record<string, { seconds: number; progressAfter?: number; result: { status: "completed" | "failed"; content: string } }> = {
  run_tests: { seconds: 240, progressAfter: 90, result: { status: "completed", content: "142 passed, 1 failed: checkout.spec.ts > applies coupon" } },
  build_preview: { seconds: 120, result: { status: "failed", content: "build failed: Module not found 'sharp'" } },
};

// ---- 3. 가짜 모델 스크립트: 각 턴에서 Claude가 낼 법한 응답 --------------------------------
type Turn = { at: number; userText?: string; assistant: Block[] };
const SCRIPT: Turn[] = [
  { at: 0, userText: "PR #42 테스트 돌리고 미리보기도 빌드해 줘. 그 사이에 utils.ts에 뭐가 있는지도 알려 줘.", assistant: [
    { type: "text", text: "테스트와 미리보기 빌드를 시작하고, 그동안 파일을 볼게요." },
    { type: "tool_use", id: "toolu_tests", name: "run_tests", input: { pr: 42 } },
    { type: "tool_use", id: "toolu_build", name: "build_preview", input: { pr: 42 } },
    { type: "tool_use", id: "toolu_read", name: "read_file", input: { path: "src/utils.ts" } },
  ] },
  { at: 5, assistant: [{ type: "text", text: "utils.ts에는 add 함수 하나가 있어요. 테스트(약 4분)와 빌드(약 2분)는 아직 진행 중입니다." }] },
  { at: 60, userText: "쿠폰 로직은 어디 있어?", assistant: [
    { type: "text", text: "checkout 쪽일 거예요. 확인해 볼게요." },
    { type: "tool_use", id: "toolu_read2", name: "read_file", input: { path: "src/checkout/coupon.ts" } },
  ] },
  { at: 65, assistant: [{ type: "text", text: "coupon.ts를 열었어요. 이제 빌드·테스트 결과를 기다릴게요." }, { type: "tool_use", id: "toolu_wait1", name: "wait", input: {} }] },
  { at: -1, assistant: [{ type: "text", text: "테스트가 60%쯤 진행됐어요. 빌드와 테스트를 계속 기다릴게요." }, { type: "tool_use", id: "toolu_wait2", name: "wait", input: {} }] },
  { at: -1, assistant: [{ type: "text", text: "미리보기 빌드가 'sharp' 모듈이 없어 실패했어요. 테스트는 아직 돌고 있어요." }, { type: "tool_use", id: "toolu_wait3", name: "wait", input: {} }] },
  { at: -1, assistant: [{ type: "text", text: "테스트 142개 통과, 1개 실패(checkout.spec.ts의 쿠폰 적용)입니다. 빌드는 sharp 의존성 추가가 필요해요." }] },
];

// ---- 4. 실행 + 불변식 검사 -----------------------------------------------------------------
export function simulate() {
  const host = new AsyncToolHost();
  const messages: Message[] = [];
  const problems: string[] = [];
  let now = 0;

  for (const turn of SCRIPT) {
    if (turn.at >= 0) now = Math.max(now, turn.at);
    host.tick(now);
    const user = host.flush(turn.userText);
    if (user) messages.push(user);
    messages.push({ role: "assistant", content: turn.assistant });
    for (const b of turn.assistant) if (b.type === "tool_use") now = host.handleToolUse(b, now);
    host.tick(now);
  }
  // 스크립트가 끝났는데 열린 호출이 남아 있으면 그대로 보고(→ 아래 불변식에서 잡힘)
  for (const c of host.open.values()) problems.push(`${c.id}: 대화가 끝났는데 아직 running`);

  // 불변식: 모든 tool_use는 바로 다음 user 메시지에 첫 결과가 있고, 결국 final로 닫힌다.
  const calls = new Map<string, { idx: number; results: ToolResult[] }>();
  messages.forEach((m, i) => {
    for (const b of m.content) {
      if (b.type === "tool_use") calls.set(b.id, { idx: i, results: [] });
      if (b.type === "tool_result") calls.get(b.tool_use_id)?.results.push(b);
    }
    if (m.role === "user") {
      const firstText = m.content.findIndex((b) => b.type === "text");
      const lastResult = m.content.map((b) => b.type).lastIndexOf("tool_result");
      if (firstText !== -1 && lastResult > firstText) problems.push(`메시지 ${i}: tool_result가 텍스트 뒤에 있음`);
    }
  });
  for (const [id, c] of calls) {
    const next = messages[c.idx + 1];
    if (!next || next.role !== "user" || !next.content.some((b) => b.type === "tool_result" && b.tool_use_id === id))
      problems.push(`${id}: 첫 결과가 바로 다음 user 메시지에 없음`);
    const last = c.results.at(-1);
    if (!last || isRunning(last)) problems.push(`${id}: final 결과로 닫히지 않음`);
    if (c.results.slice(0, -1).some((r) => !isRunning(r))) problems.push(`${id}: final 뒤에 결과가 또 있음`);
  }
  return { messages, log: host.log, problems };
}

/** 같은 대화를 실제 API로 보낼 때의 요청 본문 형태 (보내지 않음) */
function requestExample(messages: Message[]) {
  return {
    model: process.env.ASYNC_TOOLS_MODEL || "claude-opus-5-5",
    max_tokens: 1024,
    tools: [
      { name: "run_tests", description: "PR의 테스트 스위트를 실행한다. 수 분 걸린다.", input_schema: { type: "object", properties: { pr: { type: "integer" } }, required: ["pr"] } },
      { name: "build_preview", description: "PR 미리보기 배포를 빌드한다. 1~3분 걸린다.", input_schema: { type: "object", properties: { pr: { type: "integer" } }, required: ["pr"] } },
      { name: "read_file", description: "레포 파일 내용을 읽는다.", input_schema: { type: "object", properties: { path: { type: "string" } }, required: ["path"] } },
      // TODO(확인 필요): changelog에 나온 Anthropic 정의 wait 도구. name 필드 등 정확한 형태는 문서로 확인할 것.
      { type: "wait_20261101", name: "wait" },
    ],
    messages: messages.slice(0, 4),
  };
}

function main() {
  const { messages, log, problems } = simulate();
  if (process.argv.includes("--request")) {
    console.log(JSON.stringify(requestExample(messages), null, 2));
    return;
  }
  if (process.argv.includes("--json")) {
    console.log(JSON.stringify(messages, null, 2));
  } else {
    console.log("앱 쪽 사건 기록:");
    for (const l of log) console.log("  " + l);
    console.log("\n대화 (user 메시지의 tool_result만 요약):");
    messages.forEach((m, i) => {
      const parts = m.content.map((b) =>
        b.type === "text" ? `"${b.text.slice(0, 36)}${b.text.length > 36 ? "…" : ""}"` :
        b.type === "tool_use" ? `tool_use(${b.name}#${b.id.replace("toolu_", "")})` :
        `result(#${b.tool_use_id.replace("toolu_", "")}, ${b.status ?? "final"})`);
      console.log(`  ${String(i).padStart(2)} ${m.role.padEnd(9)} ${parts.join(" · ")}`);
    });
  }
  console.log(problems.length ? `\n규칙 위반 ${problems.length}건:\n  ${problems.join("\n  ")}` : "\n규칙 검사 통과: 모든 호출이 다음 메시지에 첫 결과를 갖고, final로 닫힘");
  process.exitCode = problems.length ? 1 : 0;

  // 규칙 단위 테스트 (placeResult)
  const h = new AsyncToolHost();
  const r = (status?: "running" | "completed") => ({ type: "tool_result" as const, tool_use_id: "x", status, content: "" });
  const cases = [h.placeResult(r("running"), true), h.placeResult(r("running"), false), h.placeResult(r("completed"), false)];
  const h2 = new AsyncToolHost();
  const cases2 = [h2.placeResult(r("running"), false), h2.placeResult(r("running"), false)];
  const expected = ["add", "hold", "replace", "add", "replace"];
  const got = [...cases, ...cases2];
  const ok = JSON.stringify(got) === JSON.stringify(expected);
  console.log(`교체 규칙 테스트: ${got.join(",")} ${ok ? "✓" : `✗ (기대 ${expected.join(",")})`}`);
  if (!ok) process.exitCode = 1;
}

main();
