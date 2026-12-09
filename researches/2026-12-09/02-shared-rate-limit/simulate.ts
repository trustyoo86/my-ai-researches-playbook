// Vercel Workflow SDK 5.8(2026-12-08)의 experimental_rateLimit()이 푸는 문제를 키 없이 시뮬레이션한다.
//   "실행(run)마다 따로" 제한을 걸면 1,000개 run이 동시에 시작될 때 업스트림(모델 API)에는 버스트가 그대로 간다.
//   "키 하나를 모든 run이 공유"하고, 호출을 균등 간격으로 펴면(limit 60 / 1m → 1초에 1번) 업스트림의 분당 한도를 지킨다.
//
// 세 전략을 같은 부하(동시 시작 run 200개, 각 run이 모델 호출 3번)로 비교한다:
//   A. 제한 없음                 — 전부 즉시 호출
//   B. run별 토큰 버킷(분당 60)   — 각 run은 자기 한도만 본다 (흔한 실수)
//   C. 공유 키 + 균등 간격        — experimental_rateLimit({ key, limit: 60, period: "1m" })와 같은 동작
// 그리고 업스트림이 "슬라이딩 1분 창에서 60회 초과면 429"라고 할 때 몇 번 429가 나는지 센다.
//
// 실행 (키 불필요)
//   pnpm example researches/2026-12-09/02-shared-rate-limit/simulate.ts
//   RUNS=1000 CALLS=1 pnpm example researches/2026-12-09/02-shared-rate-limit/simulate.ts
//
// 실제 Workflow SDK 코드는 README와 브리핑의 스니펫 참고. 대기 중인 run은 sleep()처럼 중단돼 컴퓨트를 쓰지 않는다는 점은
// 시뮬레이션으로 재현할 수 없다(여기서는 "가상 시계"로만 계산).

const RUNS = Number(process.env.RUNS ?? 200);
const CALLS = Number(process.env.CALLS ?? 3);
const LIMIT = 60; // 업스트림 한도: 분당 60회
const PERIOD_MS = 60_000;
const STEP_MS = 800; // 한 run 안에서 호출 사이에 하는 다른 일(가상 시간)

type Strategy = "none" | "per-run" | "shared";

function schedule(strategy: Strategy): number[] {
  const times: number[] = [];
  let sharedNext = 0; // 공유 키의 다음 빈 슬롯
  const interval = PERIOD_MS / LIMIT; // 균등 간격: 1000ms
  for (let r = 0; r < RUNS; r++) {
    let t = 0; // 모든 run이 0ms에 동시에 시작
    const perRunBucket: number[] = []; // run별 최근 호출 시각
    for (let c = 0; c < CALLS; c++) {
      if (strategy === "per-run") {
        // 자기 run 안에서만 분당 60회를 지킨다 → 호출 3번은 전부 통과
        while (perRunBucket.filter((x) => x > t - PERIOD_MS).length >= LIMIT) t += 10;
        perRunBucket.push(t);
      } else if (strategy === "shared") {
        // 공유 키: 슬롯이 비어 있으면 즉시, 아니면 다음 슬롯까지 대기(실제로는 run이 중단됨)
        const slot = Math.max(t, sharedNext);
        sharedNext = slot + interval;
        t = slot;
      }
      times.push(t);
      t += STEP_MS;
    }
  }
  return times.sort((a, b) => a - b);
}

function upstream(times: number[]) {
  const accepted: number[] = [];
  let rejected = 0;
  let peak = 0;
  for (const t of times) {
    while (accepted.length && accepted[0] <= t - PERIOD_MS) accepted.shift();
    if (accepted.length >= LIMIT) {
      rejected++;
      continue;
    }
    accepted.push(t);
    peak = Math.max(peak, accepted.length);
  }
  const first10s = times.filter((t) => t < 10_000).length;
  return { total: times.length, rejected, first10s, last: times[times.length - 1] ?? 0 };
}

const fmt = (ms: number) => (ms >= 60_000 ? `${(ms / 60_000).toFixed(1)}분` : `${(ms / 1000).toFixed(1)}초`);
console.log(`부하: run ${RUNS}개 동시 시작 × run당 호출 ${CALLS}번 = ${RUNS * CALLS}회 / 업스트림 한도 분당 ${LIMIT}회\n`);
const rows: [string, Strategy][] = [
  ["A. 제한 없음", "none"],
  ["B. run별 제한 (흔한 실수)", "per-run"],
  ["C. 공유 키 + 균등 간격", "shared"],
];
for (const [label, s] of rows) {
  const r = upstream(schedule(s));
  console.log(`${label.padEnd(26)} 첫 10초 호출 ${String(r.first10s).padStart(4)}회 · 429 ${String(r.rejected).padStart(4)}회 · 마지막 호출 ${fmt(r.last)}`);
}
console.log(`
읽는 법
- A·B는 첫 몇 초에 수백 번을 보내고, 분당 ${LIMIT}회를 넘는 만큼 429를 받는다. run별 제한은 "run이 많을수록" 소용없다.
- C는 429가 0이지만 전체 완료가 늦어진다(${RUNS * CALLS}회 ÷ 분당 ${LIMIT}회). 이 대기 동안 실제 Workflow SDK는 run을 중단시켜 컴퓨트를 쓰지 않는다.
- 그래도 깨어나는 시점이 조금 늦을 수 있으니(문서의 "Calls that wake late"), 업스트림의 429 재시도 처리는 남겨 둘 것.`);
