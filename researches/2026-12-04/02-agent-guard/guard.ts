// AWS IAM for Agents + Greenlight(re:Invent 2026, preview)의 두 아이디어를 내 앱 안에서 작게 재현한다.
//   1) 에이전트마다 "자기 신원"을 준다 — 사람 자격 증명을 빌려 쓰지 않고, 짧게 사는 서명 토큰을 런타임에 발급.
//      하위 에이전트(sub-agent)는 부모 범위 안에서만 더 좁은 권한을 받는다(넓힐 수 없음).
//   2) 규칙은 에이전트 "밖"에서 검사한다 — 모델이 규칙을 보거나 바꿀 수 없는 게이트가 모든 도구 호출을 가로챈다.
//      Greenlight의 Dogwood처럼 "이전 호출 기록"에 의존하는 규칙도 넣는다.
// 모든 판정은 신원 체인(user → agent → sub-agent)과 함께 감사 로그로 남긴다.
//
// 실행 (키·네트워크 불필요, Node 내장 crypto만 사용)
//   pnpm example researches/2026-12-04/02-agent-guard/guard.ts
//
// ⚠️ AWS 서비스 API를 흉내 낸 것이 아니다. 실제 IAM for Agents는 표준 자격 증명을 발급하고 CloudTrail에
//    에이전트 신원을 기록한다(보도 기준). 여기서는 같은 원칙을 HMAC 토큰과 메모리 로그로 보여 준다.
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";

const SECRET = process.env.AGENT_TOKEN_SECRET ?? "dev-only-secret-change-me";

// ---------- 1) 에이전트 신원: 짧게 사는 서명 토큰 ----------
interface Claims {
  sub: string; // 에이전트 ID (실행마다 새로 생성)
  chain: string[]; // 누가 위임했는지: ["user:ian", "agent:support#..", ...]
  scope: string[]; // 호출 가능한 도구
  exp: number; // 만료 (epoch ms)
}

const b64 = (s: string) => Buffer.from(s).toString("base64url");
const sign = (body: string) => createHmac("sha256", SECRET).update(body).digest("base64url");

function issue(claims: Claims): string {
  const body = b64(JSON.stringify(claims));
  return `${body}.${sign(body)}`;
}

function verify(token: string, now = Date.now()): Claims {
  const [body, sig] = token.split(".");
  const expected = Buffer.from(sign(body));
  if (!sig || expected.length !== Buffer.from(sig).length || !timingSafeEqual(expected, Buffer.from(sig))) throw new Error("서명 불일치");
  const claims = JSON.parse(Buffer.from(body, "base64url").toString()) as Claims;
  if (claims.exp < now) throw new Error("만료된 토큰");
  return claims;
}

function startAgent(user: string, name: string, scope: string[], ttlMs = 5 * 60_000): string {
  return issue({ sub: `agent:${name}#${randomUUID().slice(0, 8)}`, chain: [`user:${user}`], scope, exp: Date.now() + ttlMs });
}

// 하위 에이전트: 부모 scope와의 교집합만, 만료도 부모보다 길 수 없다.
function delegate(parentToken: string, name: string, wanted: string[], ttlMs = 60_000): string {
  const p = verify(parentToken);
  const scope = wanted.filter((t) => p.scope.includes(t));
  const dropped = wanted.filter((t) => !p.scope.includes(t));
  if (dropped.length) console.log(`   (위임 시 제외된 권한: ${dropped.join(", ")})`);
  return issue({ sub: `agent:${name}#${randomUUID().slice(0, 8)}`, chain: [...p.chain, p.sub], scope, exp: Math.min(p.exp, Date.now() + ttlMs) });
}

// ---------- 2) 에이전트 밖의 규칙 게이트 ----------
interface Call {
  tool: string;
  args: Record<string, unknown>;
}
type Verdict = { allow: true } | { allow: false; reason: string };
type Rule = (call: Call, history: Call[]) => Verdict | null; // null = 이 규칙과 무관

const ok: Verdict = { allow: true };
const deny = (reason: string): Verdict => ({ allow: false, reason });

const RULES: Rule[] = [
  // 환불은 같은 주문을 먼저 조회한 뒤에만 (이전 호출에 의존하는 규칙)
  (c, h) =>
    c.tool !== "refund"
      ? null
      : h.some((p) => p.tool === "lookup_order" && p.args.orderId === c.args.orderId)
        ? ok
        : deny(`주문 ${String(c.args.orderId)}을 조회하지 않고 환불 시도`),
  // 환불 한도 100 USD
  (c) => (c.tool === "refund" && Number(c.args.amount) > 100 ? deny(`환불 한도 초과 (${String(c.args.amount)} > 100)`) : null),
  // 고객 개인정보를 읽은 뒤에는 외부 도메인으로 메일 금지
  (c, h) =>
    c.tool === "send_email" && h.some((p) => p.tool === "read_customer_pii") && !String(c.args.to).endsWith("@example.com")
      ? deny(`개인정보 열람 후 외부 주소(${String(c.args.to)})로 메일 발송`)
      : null,
];

const histories = new Map<string, Call[]>(); // 신원별 호출 기록
const audit: string[] = [];

function gate(token: string, call: Call): Verdict {
  let claims: Claims;
  try {
    claims = verify(token);
  } catch (e) {
    return deny(`신원 확인 실패: ${(e as Error).message}`);
  }
  // 규칙은 루트 작업 단위(체인의 첫 에이전트)로 기록을 공유해, 하위 에이전트로 우회하지 못하게 한다.
  const root = claims.chain[1] ?? claims.sub;
  const history = histories.get(root) ?? [];
  let v: Verdict = claims.scope.includes(call.tool) ? ok : deny(`scope에 없는 도구: ${call.tool}`);
  if (v.allow) {
    for (const rule of RULES) {
      const r = rule(call, history);
      if (r && !r.allow) {
        v = r;
        break;
      }
    }
  }
  if (v.allow) histories.set(root, [...history, call]);
  audit.push(`${new Date().toISOString()} ${[...claims.chain, claims.sub].join(" → ")} ${call.tool} ${JSON.stringify(call.args)} ${v.allow ? "ALLOW" : `DENY(${v.reason})`}`);
  return v;
}

// ---------- 시나리오 ----------
function run(label: string, token: string, call: Call) {
  const v = gate(token, call);
  console.log(`${v.allow ? "✅ ALLOW" : "⛔ DENY "} ${label.padEnd(34)} ${v.allow ? "" : v.reason}`);
}

console.log("1) 고객지원 에이전트 시작 (user:ian이 위임)");
const support = startAgent("ian", "support", ["lookup_order", "refund", "read_customer_pii", "send_email"]);
run("refund 바로 시도", support, { tool: "refund", args: { orderId: "A-1", amount: 30 } });
run("lookup_order A-1", support, { tool: "lookup_order", args: { orderId: "A-1" } });
run("refund A-1 30", support, { tool: "refund", args: { orderId: "A-1", amount: 30 } });
run("refund A-1 250", support, { tool: "refund", args: { orderId: "A-1", amount: 250 } });

console.log("\n2) 하위 에이전트에 메일 작성을 위임 (delete_account도 요청하지만 부모에게 없는 권한)");
const mailer = delegate(support, "mailer", ["send_email", "delete_account"]);
run("delete_account", mailer, { tool: "delete_account", args: { userId: "u1" } });
run("send_email 내부", mailer, { tool: "send_email", args: { to: "team@example.com" } });
run("read_customer_pii (scope 밖)", mailer, { tool: "read_customer_pii", args: { userId: "u1" } });

console.log("\n3) 부모가 개인정보를 읽은 뒤, 하위 에이전트가 외부로 메일을 보내려 함");
run("read_customer_pii", support, { tool: "read_customer_pii", args: { userId: "u1" } });
run("send_email 외부", mailer, { tool: "send_email", args: { to: "someone@gmail.com" } });

console.log("\n4) 위조·만료 토큰");
run("서명 변조", support.slice(0, -2) + "xx", { tool: "lookup_order", args: { orderId: "A-2" } });
run("만료된 토큰", startAgent("ian", "old", ["lookup_order"], -1), { tool: "lookup_order", args: { orderId: "A-2" } });

console.log("\n감사 로그 (신원 체인 포함):");
for (const line of audit) console.log("  " + line);
