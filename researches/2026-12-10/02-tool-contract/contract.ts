/**
 * 에이전트에게 공개하는 "도구 계약" 점검 + 앱 쪽 인자 검증
 *
 * Gemini 업무용 에이전트(300+ MCP 커넥터), Android AppFunctions 1.0(앱이 온디바이스 MCP 서버처럼
 * 동작) 모두 "내 서비스의 기능을 에이전트가 호출할 수 있는 함수로 공개"하는 구조다.
 * 공통 교훈은 배선보다 ① 계약(이름·설명·스키마)이 명확해야 하고 ② 모델이 만든 인자를
 * 앱이 다시 검증해야 한다는 것. 이 예제는 그 두 가지를 외부 라이브러리 없이 보여 준다.
 *
 *   pnpm example researches/2026-12-10/02-tool-contract/contract.ts           # 계약 lint + 호출 시뮬레이션
 *   pnpm example researches/2026-12-10/02-tool-contract/contract.ts --json    # 결과를 JSON으로
 *
 * exit 1 = 계약 lint ERROR가 있거나, 시뮬레이션에서 기대와 다른 판정이 나옴.
 */

type JsonType = "string" | "number" | "integer" | "boolean";
interface Param {
  type: JsonType;
  description?: string;
  enum?: string[];
  minimum?: number;
  maximum?: number;
  maxLength?: number;
  pattern?: string; // 문자열 형식 (예: ISO 날짜)
}
export interface ToolContract {
  name: string;
  description: string;
  params: Record<string, Param>;
  required: string[];
  /** read = 조회만, write = 되돌릴 수 있는 변경, destructive = 삭제·결제·외부 발송 */
  effect: "read" | "write" | "destructive";
  /** destructive/write를 사용자 확인 없이 실행해도 되는가 */
  needsConfirmation?: boolean;
  /** 이 도구가 요구하는 권한 범위 */
  scopes: string[];
}

// ---- 1. 계약 lint -----------------------------------------------------------
interface LintIssue { tool: string; level: "ERROR" | "WARN"; msg: string }

const VAGUE = /^(do|run|handle|process|manage|execute|perform)\b|\b(stuff|things|data)\b|처리한다$|관리한다$/i;

export function lintContract(tools: ToolContract[]): LintIssue[] {
  const out: LintIssue[] = [];
  const names = new Set<string>();
  for (const t of tools) {
    const add = (level: LintIssue["level"], msg: string) => out.push({ tool: t.name, level, msg });
    if (names.has(t.name)) add("ERROR", "이름 중복 — 에이전트가 어느 쪽을 부를지 모른다");
    names.add(t.name);
    if (!/^[a-z][a-z0-9_]{2,63}$/.test(t.name)) add("ERROR", "이름은 snake_case 소문자 3~64자 (커넥터·플랫폼 간 호환)");
    if (t.description.trim().length < 25) add("ERROR", "설명이 너무 짧다 — 언제 쓰고 무엇을 돌려주는지 한 문장 이상");
    else if (VAGUE.test(t.description.trim())) add("WARN", "설명이 모호한 동사로 시작/끝남 — 대상·결과를 구체적으로");
    for (const r of t.required) if (!(r in t.params)) add("ERROR", `required '${r}'가 params에 없다`);
    for (const [k, p] of Object.entries(t.params)) {
      if (!p.description) add("WARN", `파라미터 '${k}' 설명 없음 — 모델이 형식을 추측하게 된다`);
      if (p.type === "string" && !p.enum && !p.maxLength && !p.pattern) add("WARN", `문자열 '${k}'에 enum/maxLength/pattern 없음 — 자유 입력이 그대로 들어온다`);
      if ((p.type === "number" || p.type === "integer") && (p.minimum === undefined || p.maximum === undefined))
        add(t.effect === "destructive" ? "ERROR" : "WARN", `숫자 '${k}'에 min/max 범위 없음`);
    }
    if (t.effect !== "read" && t.needsConfirmation === undefined)
      add("ERROR", `${t.effect} 도구인데 needsConfirmation을 명시하지 않았다`);
    if (t.effect === "destructive" && t.needsConfirmation === false)
      add("ERROR", "destructive 도구를 확인 없이 실행하도록 열어 두었다");
    if (t.scopes.some((s) => s.endsWith(":*") || s === "admin")) add("ERROR", `과도한 권한 범위: ${t.scopes.join(", ")}`);
    if (t.effect === "read" && t.scopes.some((s) => /:write|:delete/.test(s))) add("WARN", "조회 도구가 쓰기 권한을 요구한다");
  }
  return out;
}

// ---- 2. 앱 쪽 인자 검증 -------------------------------------------------------
export type Verdict =
  | { ok: true; args: Record<string, unknown>; confirm: boolean }
  | { ok: false; errors: string[] };

export function validateCall(tool: ToolContract, rawArgs: unknown): Verdict {
  const errors: string[] = [];
  if (typeof rawArgs !== "object" || rawArgs === null || Array.isArray(rawArgs)) return { ok: false, errors: ["인자는 객체여야 한다"] };
  const args = rawArgs as Record<string, unknown>;
  for (const r of tool.required) if (args[r] === undefined || args[r] === null || args[r] === "") errors.push(`필수 인자 누락: ${r}`);
  for (const k of Object.keys(args)) if (!(k in tool.params)) errors.push(`알 수 없는 인자: ${k} (모델이 지어낸 필드는 버리지 말고 거절)`);
  const clean: Record<string, unknown> = {};
  for (const [k, p] of Object.entries(tool.params)) {
    const v = args[k];
    if (v === undefined) continue;
    const typeOk =
      p.type === "integer" ? Number.isInteger(v) :
      p.type === "number" ? typeof v === "number" && Number.isFinite(v) :
      typeof v === p.type;
    if (!typeOk) { errors.push(`${k}: ${p.type} 아님 (${JSON.stringify(v)})`); continue; }
    if (typeof v === "number") {
      if (p.minimum !== undefined && v < p.minimum) errors.push(`${k}: ${p.minimum} 미만`);
      if (p.maximum !== undefined && v > p.maximum) errors.push(`${k}: ${p.maximum} 초과`);
    }
    if (typeof v === "string") {
      if (p.enum && !p.enum.includes(v)) errors.push(`${k}: 허용값 ${p.enum.join("|")} 아님`);
      if (p.maxLength && v.length > p.maxLength) errors.push(`${k}: ${p.maxLength}자 초과`);
      if (p.pattern && !new RegExp(p.pattern).test(v)) errors.push(`${k}: 형식 불일치 (${p.pattern})`);
    }
    clean[k] = v;
  }
  if (errors.length) return { ok: false, errors };
  return { ok: true, args: clean, confirm: tool.effect !== "read" && tool.needsConfirmation !== false };
}

// ---- 3. 예시 계약 -------------------------------------------------------------
const GOOD: ToolContract[] = [
  {
    name: "search_orders",
    description: "고객 이메일 또는 주문번호로 최근 90일 주문을 찾아 주문번호·상태·금액 목록을 돌려준다.",
    params: {
      query: { type: "string", description: "고객 이메일 또는 'ORD-' 로 시작하는 주문번호", maxLength: 120 },
      limit: { type: "integer", description: "최대 건수", minimum: 1, maximum: 20 },
    },
    required: ["query"],
    effect: "read",
    scopes: ["orders:read"],
  },
  {
    name: "refund_order",
    description: "결제 완료된 주문 하나를 전액 또는 일부 환불한다. 환불 금액과 처리 상태를 돌려준다.",
    params: {
      order_id: { type: "string", description: "주문번호", pattern: "^ORD-\\d{6}$" },
      amount: { type: "number", description: "환불 금액(원)", minimum: 1, maximum: 100000 },
      reason: { type: "string", description: "환불 사유", enum: ["damaged", "late", "wrong_item", "other"] },
    },
    required: ["order_id", "amount", "reason"],
    effect: "destructive",
    needsConfirmation: true,
    scopes: ["orders:refund"],
  },
  {
    name: "schedule_pickup",
    description: "반품 택배 수거를 예약한다. 예약번호와 수거 예정일을 돌려주며 수거 전까지 취소할 수 있다.",
    params: {
      order_id: { type: "string", description: "주문번호", pattern: "^ORD-\\d{6}$" },
      date: { type: "string", description: "수거 희망일 YYYY-MM-DD", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
    },
    required: ["order_id", "date"],
    effect: "write",
    needsConfirmation: false,
    scopes: ["pickups:write"],
  },
];

const BAD: ToolContract[] = [
  { name: "DoStuff", description: "주문을 처리한다", params: { id: { type: "string" } }, required: ["id", "mode"], effect: "write", scopes: ["orders:*"] },
  { name: "delete_customer", description: "고객 계정과 주문 이력을 영구 삭제하고 삭제된 레코드 수를 돌려준다.", params: { customer_id: { type: "string", description: "고객 ID", maxLength: 40 }, count: { type: "integer", description: "삭제 수" } }, required: ["customer_id"], effect: "destructive", needsConfirmation: false, scopes: ["customers:delete"] },
];

// 모델이 만들어 낼 법한 호출들과 기대 판정
const CALLS: Array<{ tool: string; args: unknown; expect: "ok" | "confirm" | "reject"; label: string }> = [
  { tool: "search_orders", args: { query: "kim@example.com", limit: 5 }, expect: "ok", label: "정상 조회" },
  { tool: "search_orders", args: { query: "kim@example.com", limit: 500 }, expect: "reject", label: "limit 과다" },
  { tool: "refund_order", args: { order_id: "ORD-123456", amount: 32000, reason: "damaged" }, expect: "confirm", label: "정상 환불 → 사용자 확인 필요" },
  { tool: "refund_order", args: { order_id: "123456", amount: 32000, reason: "damaged" }, expect: "reject", label: "주문번호 형식 오류" },
  { tool: "refund_order", args: { order_id: "ORD-123456", amount: "32000", reason: "damaged" }, expect: "reject", label: "금액을 문자열로" },
  { tool: "refund_order", args: { order_id: "ORD-123456", amount: 900000, reason: "customer asked nicely" }, expect: "reject", label: "한도 초과 + enum 밖 사유" },
  { tool: "refund_order", args: { order_id: "ORD-123456", amount: 1000, reason: "late", skip_confirmation: true }, expect: "reject", label: "지어낸 필드로 확인 우회 시도" },
  { tool: "schedule_pickup", args: { order_id: "ORD-123456", date: "2026-12-12" }, expect: "ok", label: "되돌릴 수 있는 변경 → 바로 실행" },
  { tool: "schedule_pickup", args: { order_id: "ORD-123456", date: "다음주 화요일" }, expect: "reject", label: "자연어 날짜" },
];

function main() {
  const json = process.argv.includes("--json");
  const goodLint = lintContract(GOOD);
  const badLint = lintContract(BAD);
  const byName = new Map(GOOD.map((t) => [t.name, t]));
  const sim = CALLS.map((c) => {
    const v = validateCall(byName.get(c.tool)!, c.args);
    const got = !v.ok ? "reject" : v.confirm ? "confirm" : "ok";
    return { ...c, got, pass: got === c.expect, errors: v.ok ? [] : v.errors };
  });
  const goodErrors = goodLint.filter((i) => i.level === "ERROR").length;
  const badErrors = badLint.filter((i) => i.level === "ERROR").length;
  const failed = goodErrors > 0 || badErrors === 0 || sim.some((s) => !s.pass);

  if (json) {
    console.log(JSON.stringify({ goodLint, badLint, sim, failed }, null, 2));
  } else {
    console.log("① 계약 lint — 좋은 예");
    console.log(goodLint.length ? goodLint.map((i) => `  ${i.level} ${i.tool}: ${i.msg}`).join("\n") : "  문제 없음");
    console.log("\n① 계약 lint — 나쁜 예 (이게 걸려야 정상)");
    console.log(badLint.map((i) => `  ${i.level} ${i.tool}: ${i.msg}`).join("\n"));
    console.log("\n② 호출 시뮬레이션 (모델이 만든 인자 → 앱 쪽 검증)");
    for (const s of sim) {
      console.log(`  ${s.pass ? "✓" : "✗"} ${s.label.padEnd(26)} ${s.tool} → ${s.got}${s.errors.length ? `  [${s.errors.join("; ")}]` : ""}`);
    }
    console.log(`\n좋은 예 ERROR ${goodErrors} · 나쁜 예 ERROR ${badErrors} · 시뮬레이션 ${sim.filter((s) => s.pass).length}/${sim.length} 기대대로`);
  }
  process.exitCode = failed ? 1 : 0;
}

main();
