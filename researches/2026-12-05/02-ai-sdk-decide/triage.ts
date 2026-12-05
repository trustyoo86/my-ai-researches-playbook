// AI SDK 7.1(2026-12-03)의 experimental_decide로 고객 문의를 한 번에 "부서(choice)·심각도(score)·환불 요청 여부(boolean)"로
// 분류하고, 확률이 낮으면 사람에게 넘기는 라우팅 예제.
//
// 실행
//   pnpm example researches/2026-12-05/02-ai-sdk-decide/triage.ts --dry-run   # 키 없이 질문 정의와 라우팅 규칙만 출력
//   pnpm example researches/2026-12-05/02-ai-sdk-decide/triage.ts             # AI_GATEWAY_API_KEY 필요
//   DECIDE_MODEL=<decision 모델 ID> pnpm example ...                          # 기본값은 발표 예시의 모델 ID
//
// ⚠️ experimental API라 패치 릴리스에서도 바뀔 수 있다. 루트 package.json의 ai 버전이 decide를 포함하는지
//    (pnpm up ai) 먼저 확인할 것. 응답의 정확한 필드(answers.<이름>.value / probability 등)는 ai-sdk.dev/docs/ai-sdk-core/decisions
//    기준으로 맞춘다 — 아래 readAnswer()가 그 차이를 한곳에서 흡수한다.
import "dotenv/config";
import { experimental_decide as decide } from "ai";

const MODEL = process.env.DECIDE_MODEL ?? "openai/gpt-6-luna-decisions";
const MIN_CONFIDENCE = Number(process.env.MIN_CONFIDENCE ?? 0.7);

const questions = {
  department: {
    type: "choice",
    instructions: "Which team should handle this?",
    criteria: {
      billing: "Payments, invoices, double charges and refunds",
      technical: "Bugs, errors, outages, integrations",
      account: "Login, profile, permissions",
    },
  },
  severity: {
    type: "score",
    instructions: "How urgent is this? 1 = can wait, 5 = blocking many users or money lost",
  },
  wantsRefund: {
    type: "boolean",
    instructions: "Is the customer explicitly asking for money back?",
  },
} as const;

const MESSAGES = [
  "I was charged twice for the Pro plan this month. Please give me my money back.",
  "Since this morning the checkout page shows a blank screen for all our users.",
  "How do I change the email on my account?",
];

// 응답 형태 차이를 한곳에서 흡수한다 (문서와 다르면 여기만 고친다)
function readAnswer(a: unknown): { value: unknown; probability?: number } {
  if (a && typeof a === "object" && "value" in a) {
    const o = a as { value: unknown; probability?: number };
    return { value: o.value, probability: o.probability };
  }
  return { value: a };
}

function route(ans: Record<string, unknown>): string {
  const dept = readAnswer(ans.department);
  const sev = readAnswer(ans.severity);
  const refund = readAnswer(ans.wantsRefund);
  const unsure = [dept, refund].some((x) => x.probability !== undefined && x.probability < MIN_CONFIDENCE);
  if (unsure) return "👤 사람 검토 큐 (확신도 낮음)";
  if (refund.value === true) return "💳 환불 워크플로 (승인 필요)";
  if (Number(sev.value) >= 4) return `🚨 ${String(dept.value)} 온콜 호출`;
  return `📥 ${String(dept.value)} 일반 큐`;
}

async function main() {
  if (process.argv.includes("--dry-run")) {
    console.log(`model: ${MODEL}\nquestions:\n${JSON.stringify(questions, null, 2)}`);
    console.log(`\n라우팅: 확신도 < ${MIN_CONFIDENCE} → 사람 / 환불 → 환불 워크플로 / 심각도 ≥ 4 → 온콜 / 그 외 → 부서 큐`);
    console.log("예시:", route({ department: { value: "billing", probability: 0.93 }, severity: { value: 3 }, wantsRefund: { value: true, probability: 0.91 } }));
    console.log("예시:", route({ department: { value: "technical", probability: 0.55 }, severity: { value: 5 }, wantsRefund: { value: false, probability: 0.9 } }));
    return;
  }
  for (const message of MESSAGES) {
    const t0 = Date.now();
    // 한 번의 호출로 세 질문에 답한다 (state는 문자열·JSON·파트 배열 가능)
    const result = await decide({ model: MODEL, state: { message }, questions } as Parameters<typeof decide>[0]);
    const answers = (result as { answers: Record<string, unknown> }).answers;
    console.log(`\n"${message}"\n  answers: ${JSON.stringify(answers)}\n  → ${route(answers)}  (${Date.now() - t0}ms)`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
