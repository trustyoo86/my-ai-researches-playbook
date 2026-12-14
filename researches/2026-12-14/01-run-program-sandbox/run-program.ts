/**
 * "programmatic tool calling" 흉내 — 모델이 쓴 짧은 JS 프로그램으로 도구를 묶어 부르기
 *
 * GitHub Copilot(12/10 공개 미리보기)은 모델에게 run_program 도구 하나를 더 준다. 모델은 도구를
 * 하나씩 부르고 매번 돌아오는 대신, 여러 도구 호출을 잇고·반복하고·큰 출력을 걸러 최종 결과만
 * 돌려주는 짧은 JS 프로그램을 쓴다. 프로그램은 파일·네트워크·셸에 직접 닿지 못하는 제한된 환경에서
 * 돌고, 그 안의 도구 호출 하나하나는 기존 권한 확인·훅·샌드박스를 그대로 거친다.
 *
 * 이 예제는 내 앱(에이전트 백엔드)에 같은 구조를 넣을 때의 뼈대를 API 없이 보여 준다.
 *  - runProgram(): 모델이 보낸 코드를 node:vm 컨텍스트에서 실행. 노출하는 것은 tools.* 비동기 함수뿐
 *  - 도구 호출마다 permission 훅 → 허용/거절/사람 확인, 호출 수·출력 크기·시간 상한
 *  - 실행 기록(audit) — 어떤 도구를 어떤 인자로 몇 번 불렀는지
 *  - 비교: 같은 일을 "한 번에 한 도구"로 했을 때 모델 왕복 수와 모델이 보는 토큰 추정
 *
 *   pnpm example researches/2026-12-14/01-run-program-sandbox/run-program.ts
 *
 * ⚠ node:vm은 보안 경계가 아니다(Node 공식 문서도 그렇게 말한다). 신뢰할 수 없는 코드를 실제로 돌릴
 *   때는 별도 프로세스 + OS 샌드박스(컨테이너, isolated-vm, Deno 권한, WASM 런타임 등)를 쓰자.
 *   여기서 vm은 "노출 표면을 tools.*로 좁힌다"는 구조를 보여 주는 용도다.
 */
import vm from "node:vm";

// ---- 가짜 도구들 (실제로는 내 서비스 API) ------------------------------------------
type Tool = (args: Record<string, unknown>) => Promise<unknown>;
const FILES: Record<string, string> = Object.fromEntries(
  Array.from({ length: 40 }, (_, i) => [`src/routes/r${String(i).padStart(2, "0")}.ts`, i % 13 === 5 ? `export const handler = () => { throw new Error("TODO") }` : `export const handler = () => ok(${i})`]),
);
const TOOLS: Record<string, { effect: "read" | "write"; run: Tool }> = {
  list_files: { effect: "read", run: async ({ dir }) => Object.keys(FILES).filter((f) => f.startsWith(String(dir ?? ""))) },
  read_file: { effect: "read", run: async ({ path }) => FILES[String(path)] ?? null },
  run_test: { effect: "read", run: async ({ path }) => ({ path, pass: !String(FILES[String(path)]).includes("throw") }) },
  open_issue: { effect: "write", run: async ({ title }) => ({ issue: 101, title }) },
};

// ---- 권한 훅 ---------------------------------------------------------------------
type Verdict = "allow" | "deny" | "ask";
const permission = (name: string, _args: Record<string, unknown>): Verdict => (TOOLS[name]?.effect === "write" ? "ask" : "allow");

interface Limits { maxCalls: number; maxResultChars: number; timeoutMs: number }
interface AuditEntry { tool: string; args: unknown; verdict: Verdict; ms: number }
type RunResult = { ok: true; result: unknown; audit: AuditEntry[]; pendingApprovals: AuditEntry[] } | { ok: false; error: string; audit: AuditEntry[] };

/** 모델이 보낸 프로그램 소스를 실행한다. 프로그램은 `return` 값을 최종 결과로 돌려준다 */
export async function runProgram(source: string, limits: Limits, approve: (tool: string, args: unknown) => boolean = () => false): Promise<RunResult> {
  const audit: AuditEntry[] = [];
  const pending: AuditEntry[] = [];
  let calls = 0;

  // 1) 정적 거절: 프로그램이 도구 밖으로 나가려는 흔적. 문자열 조합("pro"+"cess") 등으로 쉽게 우회되는
  //    값싼 1차 필터일 뿐이다 — 실제 차단은 2)의 좁은 노출 표면과 별도 프로세스 격리가 맡아야 한다.
  const banned = /\b(require|import\s*\(|process|globalThis|Function\s*\(|eval\s*\(|constructor\s*\.\s*constructor|__proto__|fetch|XMLHttpRequest|WebSocket)\b/;
  const m = source.match(banned);
  if (m) return { ok: false, error: `금지된 식별자: ${m[0]}`, audit };

  // 2) 노출 표면: tools.* 만 (각 호출은 권한 훅·상한을 거친다)
  const tools: Record<string, (args?: Record<string, unknown>) => Promise<unknown>> = {};
  for (const name of Object.keys(TOOLS)) {
    tools[name] = async (args = {}) => {
      if (++calls > limits.maxCalls) throw new Error(`도구 호출 상한(${limits.maxCalls}) 초과`);
      const verdict = permission(name, args);
      const t0 = Date.now();
      const entry: AuditEntry = { tool: name, args, verdict, ms: 0 };
      audit.push(entry);
      if (verdict === "deny") throw new Error(`${name}: 권한 거절`);
      if (verdict === "ask" && !approve(name, args)) {
        pending.push(entry);
        return { pending: true, note: "사람 확인 대기 — 실행하지 않음" };
      }
      const out = await TOOLS[name].run(args);
      entry.ms = Date.now() - t0;
      return structuredClone(out); // 호스트 객체를 그대로 넘기지 않는다
    };
  }
  const context = vm.createContext({ tools: Object.freeze(tools), JSON, Math, console: { log: () => {} } }, { codeGeneration: { strings: false, wasm: false } });

  // 3) 실행: async 함수로 감싸 return을 받는다. 동기 무한 루프는 vm timeout, 비동기 지연은 Promise.race로 끊는다
  try {
    const script = new vm.Script(`(async () => { "use strict";\n${source}\n})()`, { filename: "model-program.js" });
    const p = script.runInContext(context, { timeout: limits.timeoutMs }) as Promise<unknown>;
    const result = await Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(`시간 상한(${limits.timeoutMs}ms) 초과`)), limits.timeoutMs))]);
    const text = JSON.stringify(result) ?? "undefined";
    if (text.length > limits.maxResultChars) return { ok: false, error: `결과가 ${text.length}자 — 상한 ${limits.maxResultChars}자. 프로그램 안에서 더 걸러야 한다`, audit };
    return { ok: true, result, audit, pendingApprovals: pending };
  } catch (e) {
    return { ok: false, error: (e as Error).message, audit };
  }
}

// ---- 모델이 썼다고 가정한 프로그램들 -----------------------------------------------
const PROGRAMS: Array<{ label: string; src: string; expect: "ok" | "error" }> = [
  {
    label: "40개 파일 테스트 → 실패만 추려 이슈 초안",
    expect: "ok",
    src: `
      const files = await tools.list_files({ dir: "src/routes/" });
      const results = [];
      for (const path of files) results.push(await tools.run_test({ path }));
      const failing = results.filter((r) => !r.pass).map((r) => r.path);
      const issue = await tools.open_issue({ title: "실패 라우트 " + failing.length + "개: " + failing.join(", ") });
      return { checked: files.length, failing, issue };`,
  },
  { label: "process 접근 시도", expect: "error", src: `return process.env.GITHUB_TOKEN;` },
  { label: "생성자 체인으로 탈출 시도", expect: "error", src: `return tools.constructor.constructor("return this")();` },
  { label: "무한 루프", expect: "error", src: `while (true) {}` },
  { label: "도구 호출 폭주", expect: "error", src: `for (let i = 0; i < 1000; i++) await tools.read_file({ path: "src/routes/r00.ts" }); return "done";` },
  { label: "걸러내지 않은 거대 결과", expect: "error", src: `const out = []; for (const p of await tools.list_files({})) out.push(await tools.read_file({ path: p })); return out.join("\\n").repeat(20);` },
];

/** 같은 일을 "도구 하나씩"으로 했을 때의 대략 비교 (모델이 매 호출 결과를 읽는다고 가정) */
function compare(audit: AuditEntry[], finalChars: number) {
  const perCallTokens = 60 /* 호출 */ + 40; /* 결과 */
  const naiveTurns = audit.length + 1;
  const naiveSeen = audit.length * perCallTokens;
  return `한 번에 하나씩: 모델 왕복 ${naiveTurns}회, 모델이 읽는 도구 출력 ≈ ${naiveSeen} 토큰 / run_program: 왕복 2회, 최종 결과 ≈ ${Math.ceil(finalChars / 4)} 토큰`;
}

async function main() {
  const limits: Limits = { maxCalls: 60, maxResultChars: 2_000, timeoutMs: 500 };
  let pass = 0;
  for (const p of PROGRAMS) {
    const r = await runProgram(p.src, limits);
    const got = r.ok ? "ok" : "error";
    const good = got === p.expect;
    if (good) pass++;
    console.log(`${good ? "✓" : "✗"} ${p.label}\n   → ${r.ok ? JSON.stringify(r.result).slice(0, 160) : "거절: " + r.error}`);
    if (r.ok) {
      const byTool = r.audit.reduce<Record<string, number>>((a, e) => ((a[e.tool] = (a[e.tool] ?? 0) + 1), a), {});
      console.log(`   도구 호출 ${r.audit.length}회 ${JSON.stringify(byTool)}, 사람 확인 대기 ${r.pendingApprovals.length}건 (${r.pendingApprovals.map((e) => e.tool).join(", ")})`);
      console.log(`   ${compare(r.audit, JSON.stringify(r.result).length)}`);
    }
  }
  console.log(`\n${pass}/${PROGRAMS.length} 기대대로`);
  process.exitCode = pass === PROGRAMS.length ? 0 : 1;
}

main();
