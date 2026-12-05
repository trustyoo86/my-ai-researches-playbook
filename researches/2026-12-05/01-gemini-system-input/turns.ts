// Gemini Interactions API의 mid-conversation system_input(2026-12-03 preview)을 "보내기 전에" 점검하는 도구.
//  - 턴별 요청 본문을 만들고(previous_interaction_id로 이어 붙이기, system_input은 user_input 바로 앞),
//  - 보도·공식 블로그에 나온 400 조건과 캐시를 깨는 실수를 로컬에서 먼저 잡는다.
//    (한 턴에 system_input 2개 / 뒤에 user_input이 없음 / 빈 텍스트 / 텍스트 아닌 내용 /
//     top-level system_instruction·tools를 턴마다 바꿈 → 캐시된 앞부분이 무효화)
//
// 실행 (키 불필요 — 요청 본문만 만들고 검사)
//   pnpm example researches/2026-12-05/01-gemini-system-input/turns.ts
//   pnpm example researches/2026-12-05/01-gemini-system-input/turns.ts --bad   # 일부러 틀린 요청으로 검사기 확인
//
// ⚠️ 필드 이름(input 배열의 type, content 파트, added_tools/removed_tools)은 Google 블로그와 보도 요약 기준이다.
//    실제 호출 전에 Interactions API(v1beta) 레퍼런스로 확인할 것. 이 파일은 네트워크 호출을 하지 않는다.

type Part = { type: "text"; text: string } | { type: string; [k: string]: unknown };
interface FunctionTool {
  type: "function";
  name: string;
  description: string;
}
type Step =
  | { type: "system_input"; content: Part[]; added_tools?: FunctionTool[]; removed_tools?: string[] }
  | { type: "user_input"; content: Part[] };

interface InteractionRequest {
  model: string;
  system_instruction: string;
  tools: FunctionTool[];
  previous_interaction_id?: string;
  input: Step[];
}

const MODEL = process.env.GEMINI_MODEL ?? "gemini-4-neon";
const SYSTEM = "You are an SRE assistant for the checkout service. Answer concisely.";
const TOOLS: FunctionTool[] = [
  { type: "function", name: "get_metrics", description: "Read service metrics" },
  { type: "function", name: "rollout", description: "Start a production rollout" },
];

const text = (t: string): Part[] => [{ type: "text", text: t }];

// ---------- 검사기 ----------
export function lint(turns: InteractionRequest[]): string[] {
  const errors: string[] = [];
  turns.forEach((req, i) => {
    const at = `turn${i + 1}`;
    const sys = req.input.filter((s) => s.type === "system_input");
    if (sys.length > 1) errors.push(`${at}: system_input은 턴당 1개만 (현재 ${sys.length}개) → 400`);
    req.input.forEach((s, j) => {
      if (s.type !== "system_input") return;
      if (req.input[j + 1]?.type !== "user_input") errors.push(`${at}: system_input 바로 뒤에 user_input이 없음 → 400`);
      for (const p of s.content) {
        if (p.type !== "text") errors.push(`${at}: system_input에 텍스트가 아닌 내용(${p.type}) → 400`);
        else if (!String((p as { text: string }).text).trim()) errors.push(`${at}: system_input 텍스트가 비어 있음 → 400`);
      }
      for (const t of s.added_tools ?? []) if (t.type !== "function") errors.push(`${at}: added_tools는 function 도구만 (MCP 도구는 아직 안 됨)`);
    });
    if (i > 0) {
      if (!req.previous_interaction_id) errors.push(`${at}: previous_interaction_id 없음 → 대화가 이어지지 않고 처음부터 다시 계산`);
      const first = turns[0];
      if (req.system_instruction !== first.system_instruction)
        errors.push(`${at}: top-level system_instruction이 turn1과 다름 → 캐시된 앞부분 무효화. 바뀐 규칙은 system_input으로 보낼 것`);
      if (JSON.stringify(req.tools) !== JSON.stringify(first.tools))
        errors.push(`${at}: top-level tools가 turn1과 다름 → 캐시 무효화. added_tools/removed_tools를 쓸 것`);
    }
  });
  return errors;
}

// ---------- 정상 시나리오: 2턴째에 배포 동결 규칙 + rollout 도구 제거 ----------
function goodTurns(): InteractionRequest[] {
  const base = { model: MODEL, system_instruction: SYSTEM, tools: TOOLS };
  return [
    { ...base, input: [{ type: "user_input", content: text("p99 지연이 올라갔어. 원인 후보를 알려줘.") }] },
    {
      ...base,
      previous_interaction_id: "<turn1.id>",
      input: [
        {
          type: "system_input",
          content: text("A production deployment freeze is now active. Recommend read-only diagnostics only. Do not start rollouts."),
          removed_tools: ["rollout"],
        },
        { type: "user_input", content: text("그럼 롤백 말고 지금 바로 핫픽스 배포해도 돼?") },
      ],
    },
  ];
}

// ---------- 흔한 실수 모음 ----------
function badTurns(): InteractionRequest[] {
  const [t1] = goodTurns();
  return [
    t1,
    {
      model: MODEL,
      system_instruction: SYSTEM + " A deployment freeze is active.", // 규칙을 top-level에 덧붙임 (캐시 깨짐)
      tools: TOOLS.filter((t) => t.name !== "rollout"), // 도구를 top-level에서 뺌 (캐시 깨짐)
      input: [
        { type: "system_input", content: text("Freeze is active.") },
        { type: "system_input", content: text("") },
        { type: "user_input", content: text("핫픽스 배포해도 돼?") },
      ],
    },
  ];
}

const bad = process.argv.includes("--bad");
const turns = bad ? badTurns() : goodTurns();
turns.forEach((t, i) => console.log(`--- turn${i + 1} 요청 본문 ---\n${JSON.stringify(t, null, 2)}\n`));
const errors = lint(turns);
if (errors.length) {
  console.log(`❌ ${errors.length}건`);
  errors.forEach((e) => console.log("  - " + e));
  process.exit(1);
}
console.log("✅ 검사 통과 — turn2는 turn1의 캐시된 앞부분을 그대로 쓰고, 끝에 system_input만 덧붙인다.");
