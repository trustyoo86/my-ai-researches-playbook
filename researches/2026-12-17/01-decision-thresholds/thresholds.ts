/**
 * Gemini Decision 2(2026-12-15)처럼 "확률을 돌려주는 판단 모델"을 쓸 때 — 임계값을 데이터로 정하기
 *
 * Decisions API는 글을 생성하지 않고, 질문마다 확률(noul), 선택지 분포(choice), 점수(score)와
 * confidence를 돌려준다. 코드가 이 숫자로 바로 분기할 수 있다는 게 장점인데, 결국 남는 질문은
 * "몇 이상이면 자동 처리하고, 몇 이하면 사람에게 넘길까"다. 이 예제는 그 값을 감으로 정하지 않고
 * 라벨이 붙은 검증 세트로 정하는 과정을 API 없이 보여 준다.
 *
 *  ① 신뢰도 진단: Brier 점수 + 구간별(10칸) 예측 확률 vs 실제 비율
 *  ② 임계값 고르기: "자동 승인한 것의 정밀도 ≥ 목표"를 만족하는 가장 낮은 yes 임계값,
 *     "자동 거절한 것의 정밀도 ≥ 목표"를 만족하는 가장 높은 no 임계값 → 그 사이는 사람 검토
 *  ③ 비용 비교: 자동 처리율과 사람 검토 건수, 오류 건수
 *  ④ --request: Decisions API REST 요청 본문 예시(전송 안 함)
 *
 *   pnpm example researches/2026-12-17/01-decision-thresholds/thresholds.ts
 *   pnpm example researches/2026-12-17/01-decision-thresholds/thresholds.ts labeled.jsonl --target 0.97
 *   pnpm example researches/2026-12-17/01-decision-thresholds/thresholds.ts --request
 *
 * labeled.jsonl 한 줄: {"p": 0.83, "truth": true}  (p = 모델이 준 P(yes), truth = 사람이 붙인 정답)
 * 내장 샘플은 "관대한 판정자"(틀린 것도 높은 확률로 yes라고 하는 경향)를 흉내 낸 합성 데이터다.
 */
import fs from "node:fs";

interface Labeled { p: number; truth: boolean }

// ---- 합성 샘플: 진짜 yes는 높은 확률, 진짜 no도 일부는 꽤 높은 확률(관대함) ------------------
function sample(n = 1200, seed = 7): Labeled[] {
  let s = seed;
  const rnd = () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const beta = (a: number, b: number) => { // 간단한 근사: 균등 난수의 순서 통계로 대충 치우친 분포 만들기
    const xs = Array.from({ length: a + b - 1 }, rnd).sort((x, y) => x - y);
    return xs[a - 1];
  };
  const out: Labeled[] = [];
  for (let i = 0; i < n; i++) {
    const truth = rnd() < 0.55;
    let p = truth ? beta(8, 2) : rnd() < 0.25 ? beta(6, 3) : beta(2, 7); // no의 25%는 "관대하게" 높게
    p = Math.min(0.99, Math.max(0.01, p));
    out.push({ p, truth });
  }
  return out;
}

// ---- ① 신뢰도 진단 ---------------------------------------------------------------------
export function brier(d: Labeled[]) { return d.reduce((s, x) => s + (x.p - (x.truth ? 1 : 0)) ** 2, 0) / d.length; }
export function reliability(d: Labeled[], bins = 10) {
  return Array.from({ length: bins }, (_, i) => {
    const lo = i / bins, hi = (i + 1) / bins;
    const inBin = d.filter((x) => x.p >= lo && (i === bins - 1 ? x.p <= hi : x.p < hi));
    const mean = inBin.length ? inBin.reduce((s, x) => s + x.p, 0) / inBin.length : NaN;
    const actual = inBin.length ? inBin.filter((x) => x.truth).length / inBin.length : NaN;
    return { lo, hi, n: inBin.length, mean, actual };
  });
}

// ---- ② 임계값 고르기 ---------------------------------------------------------------------
export function pickThresholds(d: Labeled[], target: number, minSupport = 30) {
  const grid = Array.from({ length: 99 }, (_, i) => (i + 1) / 100);
  let yes = 1, no = 0;
  for (const t of grid) { // 낮은 쪽부터: 이 값 이상을 자동 승인했을 때 정밀도가 목표 이상인 가장 낮은 t
    const acc = d.filter((x) => x.p >= t);
    if (acc.length >= minSupport && acc.filter((x) => x.truth).length / acc.length >= target) { yes = t; break; }
  }
  for (const t of [...grid].reverse()) { // 높은 쪽부터: 이 값 이하를 자동 거절했을 때 정밀도가 목표 이상인 가장 높은 t
    const rej = d.filter((x) => x.p <= t);
    if (rej.length >= minSupport && rej.filter((x) => !x.truth).length / rej.length >= target) { no = t; break; }
  }
  if (no >= yes) no = Math.max(0, yes - 0.01);
  return { yes, no };
}

export function evaluate(d: Labeled[], t: { yes: number; no: number }) {
  const auto = d.filter((x) => x.p >= t.yes || x.p <= t.no);
  const errors = auto.filter((x) => (x.p >= t.yes) !== x.truth).length;
  return { autoRate: auto.length / d.length, human: d.length - auto.length, errors, errorRate: auto.length ? errors / auto.length : 0 };
}

// ---- ④ 요청 본문 -------------------------------------------------------------------------
function requestExample() {
  return {
    endpoint: "POST https://generativelanguage.googleapis.com/v1beta/decisions  (헤더 x-goog-api-key: $GEMINI_API_KEY)",
    body: {
      model: process.env.DECISION_MODEL || "gemini-decision-2",
      input: "주문 8821: 왼쪽 이어컵 소리가 끊깁니다. 교체품을 보내 주세요.",
      questions: {
        is_hardware_defect: { type: "noul", instructions: "하드웨어 결함을 신고하는 내용인가?" },
        wants_replacement: { type: "noul", instructions: "교체를 요청하는가?" },
        route: { type: "choice", instructions: "어느 팀으로 보낼까?", options: { support: "", billing: "", returns: "반품·교체" } },
        urgency: { type: "score", instructions: "얼마나 급한가?", levels: ["낮음", "보통", "높음"] },
      },
    },
    note: "필드 이름(type: noul/choice/score, options, levels)은 공개 예제 기준 — levels 형식은 미확인. 실제 연동 전 문서 확인",
  };
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes("--request")) { console.log(JSON.stringify(requestExample(), null, 2)); return; }
  const ti = args.indexOf("--target");
  const target = ti >= 0 ? Number(args[ti + 1]) : 0.95;
  const file = args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--target");
  const data: Labeled[] = file ? fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : sample();

  console.log(`라벨 데이터 ${data.length}건 (yes ${data.filter((x) => x.truth).length}) — Brier ${brier(data).toFixed(3)} (0에 가까울수록 좋음)\n`);
  console.log("① 신뢰도: 예측 확률 구간별 실제 yes 비율");
  for (const b of reliability(data)) {
    if (!b.n) continue;
    const gap = b.actual - b.mean;
    console.log(`  ${b.lo.toFixed(1)}–${b.hi.toFixed(1)}  n=${String(b.n).padStart(4)}  예측 ${b.mean.toFixed(2)}  실제 ${b.actual.toFixed(2)}  ${"█".repeat(Math.round(b.actual * 20)).padEnd(20)} ${Math.abs(gap) > 0.1 ? (gap < 0 ? "← 예측이 실제보다 높음" : "← 예측이 실제보다 낮음") : ""}`);
  }

  console.log(`\n② 목표 정밀도 ${target}로 고른 임계값`);
  const t = pickThresholds(data, target);
  const e = evaluate(data, t);
  console.log(`  P(yes) ≥ ${t.yes.toFixed(2)} → 자동 승인 / P(yes) ≤ ${t.no.toFixed(2)} → 자동 거절 / 그 사이 → 사람 검토`);
  console.log(`  자동 처리 ${(e.autoRate * 100).toFixed(1)}%, 사람 검토 ${e.human}건, 자동 처리 중 오류 ${e.errors}건 (${(e.errorRate * 100).toFixed(1)}%)`);

  console.log("\n③ 비교: 흔히 쓰는 고정값 0.5 / 0.9");
  for (const fixed of [{ yes: 0.5, no: 0.5 }, { yes: 0.9, no: 0.1 }]) {
    const f = evaluate(data, { yes: fixed.yes, no: fixed.no - 1e-9 });
    console.log(`  yes≥${fixed.yes} no≤${fixed.no}: 자동 ${(f.autoRate * 100).toFixed(1)}%, 오류 ${f.errors}건 (${(f.errorRate * 100).toFixed(1)}%)`);
  }
  console.log("\n읽는 법: 판정 모델이 '관대'하면 yes 임계값이 생각보다 높아야 한다. 라벨 세트는 실제 트래픽에서 주기적으로 다시 뽑자.");
}

main();
