// OpenAI Agents API의 outcome(별도 평가자가 결과를 검사) 처리. API는 호출하지 않는다(가짜 fetch).
import assert from "node:assert/strict";
import OpenAI from "openai";

type SessionEvent = OpenAI.Beta.Agents.AgentSessionEvent;
type Evaluation = OpenAI.Beta.Agents.Sessions.OutcomeEvaluation;

export type Result =
  | { status: "approved"; evaluations: number; evaluatorTokens: number }
  | { status: "needs_human"; feedback: string; evaluations: number; evaluatorTokens: number }
  | { status: "no_verdict"; reason: string }; // 불합격이 아니라 "판정 없음"이다

const MAX_ITERATIONS = 3;

export async function runWithOutcome(client: OpenAI): Promise<Result> {
  const stream = await client.beta.agents.sessions.create({
    agent: { model: "gpt-6-astra" },
    environment: { type: "openai_hosted" },
    events: [
      {
        type: "agent.session.input.set_outcome", // 메시지보다 앞에 둔다
        outcome: {
          model: "gpt-6-astra",
          max_iterations: MAX_ITERATIONS, // 첫 평가까지 포함한 횟수
          // 평가자는 대화를 보지 못한다. 확인할 파일과 기준을 여기에 모두 적는다.
          input: [
            "/workspace/report.md를 읽고 확인하라.",
            "1. /workspace/sales.csv의 모든 지역이 표에 있다.",
            "2. 합계가 CSV를 다시 계산한 값과 같다.",
            "하나라도 틀리면 needs_revision과 함께 틀린 항목을 적는다.",
          ].join("\n"),
        },
      },
    ],
    input: "sales.csv로 지역별 매출 보고서 /workspace/report.md를 만들어 줘.",
    stream: true,
  });

  let ids: { session: string; outcome: string } | undefined;
  const evaluated = new Map<string, Evaluation>(); // 같은 이벤트가 다시 와도 토큰을 두 번 세지 않는다

  try {
    for await (const event of stream as AsyncIterable<SessionEvent>) {
      if (event.type === "agent.session.outcome.set") {
        ids = { session: event.session_id, outcome: event.outcome_id }; // 실제 서비스에서는 DB에 저장
      } else if (event.type === "agent.session.turn.completed") {
        console.log("  초안 완료 (아직 사용자에게 완료라고 알리지 않는다)");
      } else if (event.type === "agent.session.outcome.evaluation.completed") {
        const e = event.evaluation;
        evaluated.set(e.id, e);
        console.log(`  평가 ${e.iteration}회: ${e.verdict}${e.feedback ? ` / ${e.feedback}` : ""}`);
        const done = decide([...evaluated.values()]);
        if (done) return done;
      } else if (
        event.type === "agent.session.outcome.evaluation.failed" ||
        event.type === "agent.session.outcome.evaluation.interrupted" ||
        event.type === "agent.session.turn.failed" ||
        event.type === "agent.session.turn.cancelled" ||
        event.type === "agent.session.failed"
      ) {
        return { status: "no_verdict", reason: event.type };
      }
    }
  } catch (error) {
    console.log(`  스트림 끊김: ${(error as Error).message}`);
  }

  // 스트림이 끊겼으면 새 세션을 만들지 않고 저장한 ID로 평가 기록을 읽는다.
  if (!ids) return { status: "no_verdict", reason: "outcome이 만들어지기 전에 끊김" };
  const history: Evaluation[] = [];
  for await (const e of client.beta.agents.sessions.outcomeEvaluations.list(ids.outcome, { session_id: ids.session, order: "asc" })) {
    history.push(e);
  }
  console.log(`  평가 기록 ${history.length}건을 다시 읽음`);
  return decide(history) ?? { status: "no_verdict", reason: "평가가 아직 끝나지 않음" };
}

function decide(evaluations: Evaluation[]): Result | undefined {
  const last = evaluations.at(-1);
  if (last?.status !== "completed") return undefined; // completed일 때만 verdict를 믿는다
  const evaluatorTokens = evaluations.reduce((n, e) => n + (e.usage?.total_tokens ?? 0), 0);
  if (last.verdict === "pass") return { status: "approved", evaluations: last.iteration, evaluatorTokens };
  if (last.iteration >= MAX_ITERATIONS) {
    return { status: "needs_human", feedback: last.feedback ?? "", evaluations: last.iteration, evaluatorTokens };
  }
  return undefined; // 에이전트가 고치는 중
}

// ---- 여기부터 가짜 서버 ----
const SESSION = "sess_1";
const OUTCOME = "outcome_1";
const evaluation = (iteration: number, verdict: "pass" | "needs_revision", feedback: string | null = null) => ({
  id: `eval_${iteration}`, error: null, feedback, iteration, outcome_id: OUTCOME, session_id: SESSION,
  status: "completed", turn_id: `turn_${iteration}`, verdict,
  usage: { input_tokens: 900, output_tokens: 100, total_tokens: 1000 },
});
const turnDone = (n: number) => ({ type: "agent.session.turn.completed", session_id: SESSION, turn_id: `turn_${n}` });
const evalDone = (e: ReturnType<typeof evaluation>) => ({
  type: "agent.session.outcome.evaluation.completed", session_id: SESSION, turn_id: e.turn_id, evaluation: e,
});

function fakeClient(events: object[], opts: { cut?: boolean; history?: object[] } = {}) {
  const fetch = async (_url: unknown, init?: RequestInit) => {
    if (init?.method?.toUpperCase() !== "POST") {
      return Response.json({ object: "list", data: opts.history ?? [], has_more: false });
    }
    const enc = new TextEncoder();
    const all = [{ type: "agent.session.outcome.set", session_id: SESSION, outcome_id: OUTCOME }, ...events];
    let i = 0;
    const body = new ReadableStream({
      pull(c) {
        const event = all[i++];
        if (event) c.enqueue(enc.encode(`data: ${JSON.stringify({ event_id: `evt_${i}`, ...event })}\n\n`));
        else if (opts.cut) c.error(new Error("connection reset"));
        else c.close();
      },
    });
    return new Response(body, { headers: { "content-type": "text/event-stream" } });
  };
  return new OpenAI({ apiKey: "fake", fetch: fetch as typeof globalThis.fetch, maxRetries: 0 });
}

const missing = evaluation(1, "needs_revision", "제주 지역이 표에 없음");
const scenarios: [string, OpenAI, Result["status"]][] = [
  ["한 번 고쳐서 통과", fakeClient([turnDone(1), evalDone(missing), turnDone(2), evalDone(evaluation(2, "pass"))]), "approved"],
  [
    "횟수를 다 써도 불합격",
    fakeClient([1, 2, 3].flatMap((n) => [turnDone(n), evalDone(evaluation(n, "needs_revision", "합계가 다름"))])),
    "needs_human",
  ],
  [
    "평가자가 실패",
    fakeClient([turnDone(1), { type: "agent.session.outcome.evaluation.failed", session_id: SESSION, turn_id: "turn_1", evaluation: { ...missing, status: "failed", verdict: null } }]),
    "no_verdict",
  ],
  ["판정 직전에 연결 끊김", fakeClient([turnDone(1), evalDone(missing), turnDone(2)], { cut: true, history: [missing, evaluation(2, "pass")] }), "approved"],
];

for (const [name, client, expected] of scenarios) {
  console.log(`\n[${name}]`);
  const result = await runWithOutcome(client);
  console.log("  =>", JSON.stringify(result));
  assert.equal(result.status, expected);
}
