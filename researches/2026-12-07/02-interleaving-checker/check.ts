// AWS Project C2(re:Invent 2026)의 핵심 아이디어 — "테스트 몇 번 돌려 보기" 대신 "가능한 모든 실행 순서를 빠짐없이 확인" —
// 를 웹 개발자에게 익숙한 문제에 작게 적용한다: Node 서버의 async 핸들러 두 개가 동시에 돌 때 생기는 경쟁 조건.
//
// 각 요청을 "await 지점 사이의 원자적 단계" 목록으로 모델링하고, 두(이상) 요청의 단계를 섞는 모든 순서(interleaving)를
// 열거해 불변식(invariant)이 깨지는 순서를 찾는다. 찾으면 그 순서를 재현 시나리오로 출력한다.
//   - 시나리오 A: 잔액 차감 (read → check → write) — 두 번 출금하면 잔액이 음수가 되는가?
//   - 시나리오 B: 같은 로직을 "조건부 업데이트(compare-and-set)"로 고친 버전 — 모든 순서에서 안전한가?
//   - 시나리오 C: 쿠폰 1회 사용 — "used 확인 후 표시"가 두 요청에서 동시에 통과하는가?
//
// 실행 (키 불필요)
//   pnpm example researches/2026-12-07/02-interleaving-checker/check.ts
//
// C2는 LLM이 코드·문서에서 명세를 뽑고 Lean 같은 정리 증명기로 수백만 순서를 검사한다. 여기서는 명세(불변식)를 사람이 쓰고
// 순서 수가 작아 단순 열거로 충분하다. "명세를 쓰고, 순서를 전부 본다"는 감각을 익히는 것이 목적이다.

type State = Record<string, number | boolean>;
type Step = { label: string; run: (s: State, local: Record<string, unknown>) => void };
interface Proc {
  name: string;
  steps: Step[];
}
interface Scenario {
  title: string;
  init: () => State;
  procs: Proc[];
  invariant: (s: State) => string | null; // 위반이면 설명 문자열
}

// 각 프로세스의 단계 순서를 지키면서 섞는 모든 방법
function* interleavings(lengths: number[], prefix: number[] = []): Generator<number[]> {
  const used = lengths.map((_, i) => prefix.filter((p) => p === i).length);
  if (used.every((u, i) => u === lengths[i])) {
    yield prefix;
    return;
  }
  for (let i = 0; i < lengths.length; i++) if (used[i] < lengths[i]) yield* interleavings(lengths, [...prefix, i]);
}

function check(sc: Scenario) {
  let total = 0;
  const bad: { order: string[]; reason: string; final: State }[] = [];
  for (const order of interleavings(sc.procs.map((p) => p.steps.length))) {
    total++;
    const s = sc.init();
    const locals = sc.procs.map(() => ({}) as Record<string, unknown>);
    const pc = sc.procs.map(() => 0);
    const trace: string[] = [];
    for (const who of order) {
      const step = sc.procs[who].steps[pc[who]++];
      step.run(s, locals[who]);
      trace.push(`${sc.procs[who].name}:${step.label}`);
    }
    const reason = sc.invariant(s);
    if (reason) bad.push({ order: trace, reason, final: { ...s } });
  }
  console.log(`\n■ ${sc.title}\n  실행 순서 ${total}가지 전부 검사 → 위반 ${bad.length}가지`);
  if (bad[0]) {
    console.log(`  ❌ 재현 순서: ${bad[0].order.join(" → ")}`);
    console.log(`     위반: ${bad[0].reason}   최종 상태: ${JSON.stringify(bad[0].final)}`);
  } else console.log("  ✅ 모든 순서에서 불변식 유지");
  return bad.length;
}

// ---------- 시나리오 A: 잔액 차감 (경쟁 조건 있음) ----------
const withdrawRacy = (name: string, amount: number): Proc => ({
  name,
  steps: [
    { label: "read", run: (s, l) => (l.bal = s.balance) }, // const bal = await db.get()
    { label: "check", run: (_s, l) => (l.ok = (l.bal as number) >= amount) }, // if (bal < amount) throw
    { label: "write", run: (s, l) => { if (l.ok) { s.balance = (l.bal as number) - amount; s.paidOut = (s.paidOut as number) + amount; } } }, // await db.set(bal - amount); 송금 실행
  ],
});

// ---------- 시나리오 B: 조건부 업데이트로 수정 ----------
// UPDATE accounts SET balance = balance - $1 WHERE id = $2 AND balance >= $1  — 확인과 쓰기가 한 원자적 단계
const withdrawAtomic = (name: string, amount: number): Proc => ({
  name,
  steps: [
    { label: "prepare", run: (_s, l) => (l.amount = amount) },
    { label: "cas", run: (s) => { if ((s.balance as number) >= amount) { s.balance = (s.balance as number) - amount; s.paidOut = (s.paidOut as number) + amount; } } },
  ],
});

// ---------- 시나리오 C: 쿠폰 1회 사용 ----------
const redeem = (name: string): Proc => ({
  name,
  steps: [
    { label: "load", run: (s, l) => (l.used = s.used) },
    { label: "mark", run: (s, l) => { if (!l.used) { s.used = true; s.redemptions = (s.redemptions as number) + 1; } } },
  ],
});

const conserve = (s: State): string | null => {
  const b = s.balance as number;
  const p = s.paidOut as number;
  if (b < 0) return `잔액이 음수(${b})`;
  if (b + p !== 100) return `잔액 ${b} + 내준 돈 ${p} = ${b + p} ≠ 100 (갱신 손실: 두 출금이 같은 잔액을 읽고 둘 다 성공)`;
  return null;
};

const scenarios: Scenario[] = [
  {
    title: "A. read → check → write 출금 두 건 (잔액 100, 각 70)",
    init: () => ({ balance: 100, paidOut: 0 }),
    procs: [withdrawRacy("req1", 70), withdrawRacy("req2", 70)],
    // 불변식: 돈은 생기거나 사라지지 않는다 (잔액 + 내준 돈 = 100), 잔액은 음수가 아니다
    invariant: (s) => conserve(s),
  },
  {
    title: "B. 조건부 업데이트(CAS)로 고친 출금 두 건",
    init: () => ({ balance: 100, paidOut: 0 }),
    procs: [withdrawAtomic("req1", 70), withdrawAtomic("req2", 70)],
    invariant: (s) => conserve(s),
  },
  {
    title: "C. 쿠폰 1회 사용, 동시 요청 3건",
    init: () => ({ used: false, redemptions: 0 }),
    procs: [redeem("req1"), redeem("req2"), redeem("req3")],
    invariant: (s) => ((s.redemptions as number) > 1 ? `쿠폰이 ${s.redemptions}번 사용됨` : null),
  },
];

const failures = scenarios.map(check);
console.log(`\n결과: A·C는 위반이 있어야 정상(버그 재현), B는 0이어야 한다 → ${failures.join(" / ")}`);
process.exit(failures[1] === 0 && failures[0] > 0 && failures[2] > 0 ? 0 : 1);
