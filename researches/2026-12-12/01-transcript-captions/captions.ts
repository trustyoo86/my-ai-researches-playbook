/**
 * Gemini Transcribe 1(2026-12-10) 결과를 웹에서 쓰는 3가지 후처리 — 오프라인
 *
 *  ① 단어 단위 타임스탬프 → WebVTT 자막 (줄 길이·자막 길이·화자 전환에서 끊기, <v 화자> 태그)
 *  ② 화자 구분(diarization)은 요청당 15분까지 → 긴 녹음을 겹침 구간을 둔 15분 조각으로 나누는 계획
 *  ③ 사용자 어휘(custom vocabulary, 최대 1,000개)가 실제 전사에 들어갔는지 확인
 *
 *   pnpm example researches/2026-12-12/01-transcript-captions/captions.ts                 # 샘플로 ①②③
 *   pnpm example researches/2026-12-12/01-transcript-captions/captions.ts words.json      # 내 결과 파일
 *   pnpm example researches/2026-12-12/01-transcript-captions/captions.ts --plan 7200     # 2시간 녹음 조각 계획
 *   pnpm example researches/2026-12-12/01-transcript-captions/captions.ts --request a.mp3 # 요청 본문 형태(전송 안 함)
 *
 * 출력: out/captions.vtt, out/captions.json
 *
 * 주의: 응답 JSON의 정확한 필드명은 공식 스키마로 확인하지 못했다. normalizeWords()가
 * 몇 가지 흔한 모양({word|text, start|startOffset|start_time, end…, speaker|speakerTag})을
 * 받아들이도록 했으니, 실제 응답을 한 번 저장해 이 함수만 맞추면 된다.
 * --request의 필드(timestamp_granularities, diarization_mode, custom_vocabulary)는
 * 2차 자료(개발자 후기) 기준이다.
 */
import fs from "node:fs";
import path from "node:path";

export interface Word { text: string; start: number; end: number; speaker?: string }

// ---- 응답 → Word[] ----------------------------------------------------------------
const num = (v: unknown): number | undefined => {
  if (typeof v === "number") return v;
  if (typeof v === "string") {
    const m = v.match(/^(\d+(?:\.\d+)?)s?$/); // "1.25s" 같은 Duration 문자열
    if (m) return Number(m[1]);
  }
  if (v && typeof v === "object" && "seconds" in (v as object)) {
    const o = v as { seconds?: number | string; nanos?: number };
    return Number(o.seconds ?? 0) + (o.nanos ?? 0) / 1e9;
  }
  return undefined;
};

export function normalizeWords(raw: unknown): Word[] {
  // 흔한 포장: { words: [...] } / { transcript: { words } } / { segments: [{ words }] } / 배열
  const pick = (o: any): any[] =>
    Array.isArray(o) ? o :
    Array.isArray(o?.words) ? o.words :
    Array.isArray(o?.transcript?.words) ? o.transcript.words :
    Array.isArray(o?.segments) ? o.segments.flatMap((s: any) => (s.words ?? []).map((w: any) => ({ speaker: s.speaker, ...w }))) :
    [];
  const out: Word[] = [];
  for (const w of pick(raw)) {
    const text = String(w.word ?? w.text ?? "").trim();
    const start = num(w.start ?? w.startOffset ?? w.start_time ?? w.startTime);
    const end = num(w.end ?? w.endOffset ?? w.end_time ?? w.endTime);
    if (!text || start === undefined || end === undefined) continue;
    const sp = w.speaker ?? w.speakerTag ?? w.speaker_label;
    out.push({ text, start, end, speaker: sp === undefined ? undefined : String(sp) });
  }
  return out.sort((a, b) => a.start - b.start);
}

// ---- ① WebVTT ---------------------------------------------------------------------
export interface CueOpts { maxChars: number; maxSeconds: number; maxGap: number }
export interface Cue { start: number; end: number; speaker?: string; text: string }

const isCJK = (s: string) => /[぀-ヿ㐀-鿿가-힯]/.test(s);
const join = (a: string, b: string) => (!a ? b : /^[.,!?。、，！？]/.test(b) ? a + b : a + " " + b);

export function toCues(words: Word[], o: CueOpts): Cue[] {
  const cues: Cue[] = [];
  let cur: Cue | null = null;
  for (const w of words) {
    const breakNow =
      !cur ||
      w.speaker !== cur.speaker ||                       // 화자가 바뀌면 새 자막
      w.start - cur.end > o.maxGap ||                    // 말이 끊기면 새 자막
      w.end - cur.start > o.maxSeconds ||                // 너무 오래 떠 있으면 새 자막
      join(cur.text, w.text).length > o.maxChars ||      // 줄이 너무 길면 새 자막
      /[.!?。！？]$/.test(cur.text);                     // 문장이 끝났으면 새 자막
    if (breakNow) {
      cur = { start: w.start, end: w.end, speaker: w.speaker, text: w.text };
      cues.push(cur);
    } else {
      cur!.text = join(cur!.text, w.text);
      cur!.end = w.end;
    }
  }
  return cues;
}

const ts = (t: number) => {
  const ms = Math.round(t * 1000);
  const h = Math.floor(ms / 3_600_000), m = Math.floor(ms / 60_000) % 60, s = Math.floor(ms / 1000) % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(ms % 1000).padStart(3, "0")}`;
};
const escapeVtt = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function toVtt(cues: Cue[], speakerNames: Record<string, string> = {}): string {
  const body = cues.map((c, i) => {
    const who = c.speaker !== undefined ? `<v ${escapeVtt(speakerNames[c.speaker] ?? `화자 ${c.speaker}`)}>` : "";
    return `${i + 1}\n${ts(c.start)} --> ${ts(c.end)}\n${who}${escapeVtt(c.text)}`;
  });
  return ["WEBVTT", "", ...body.flatMap((b) => [b, ""])].join("\n");
}

// ---- ② 15분 조각 계획 ---------------------------------------------------------------
export interface Chunk { index: number; start: number; end: number; keepFrom: number; keepTo: number }

/**
 * 화자 구분은 요청당 15분까지라서 긴 녹음은 나눠 보내야 한다. 경계에서 단어·화자가 잘리지 않도록
 * 앞뒤로 overlap만큼 겹쳐 보내고, 합칠 때는 각 조각의 [keepFrom, keepTo) 구간 단어만 남긴다.
 * 조각마다 화자 번호가 새로 매겨질 수 있으므로(조각 1의 "0"과 조각 2의 "0"이 다른 사람일 수 있음)
 * 겹침 구간의 단어로 화자를 맞추는 단계가 따로 필요하다 → mapSpeakers()
 */
export function planChunks(totalSec: number, limitSec = 15 * 60, overlapSec = 20): Chunk[] {
  if (totalSec <= limitSec) return [{ index: 0, start: 0, end: totalSec, keepFrom: 0, keepTo: totalSec }];
  const step = limitSec - 2 * overlapSec; // 앞뒤 겹침을 빼고 실제로 "남길" 길이
  const chunks: Chunk[] = [];
  for (let keepFrom = 0, i = 0; keepFrom < totalSec; keepFrom += step, i++) {
    const keepTo = Math.min(totalSec, keepFrom + step);
    chunks.push({ index: i, start: Math.max(0, keepFrom - overlapSec), end: Math.min(totalSec, keepTo + overlapSec), keepFrom, keepTo });
  }
  return chunks;
}

/** 겹침 구간에서 같은 시각(±0.3s)·같은 단어를 짝지어, 새 조각의 화자 번호 → 이전 조각 화자 번호 표를 만든다 */
export function mapSpeakers(prev: Word[], next: Word[], tol = 0.3): Record<string, string> {
  const votes = new Map<string, Map<string, number>>();
  for (const w of next) {
    if (w.speaker === undefined) continue;
    const match = prev.find((p) => p.speaker !== undefined && Math.abs(p.start - w.start) <= tol && p.text.toLowerCase() === w.text.toLowerCase());
    if (!match) continue;
    const m = votes.get(w.speaker) ?? new Map<string, number>();
    m.set(match.speaker!, (m.get(match.speaker!) ?? 0) + 1);
    votes.set(w.speaker, m);
  }
  const map: Record<string, string> = {};
  for (const [sp, m] of votes) map[sp] = [...m.entries()].sort((a, b) => b[1] - a[1])[0][0];
  return map;
}

// ---- ③ 사용자 어휘 확인 ---------------------------------------------------------------
export function vocabReport(words: Word[], vocab: string[]) {
  const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  const stream = words.map((w) => norm(w.text));
  const joined = stream.join(" ");
  return vocab.map((term) => {
    const parts = term.split(/\s+/).map(norm).filter(Boolean);
    const hit = joined.includes(parts.join(" ")) || (isCJK(term) && stream.join("").includes(parts.join("")));
    // 거의 맞는 표기(예: "Next JS" vs "Next.js")를 찾기 위해 구두점 제거 후 붙여서도 비교
    const near = !hit && stream.join("").includes(parts.join(""));
    return { term, status: hit ? "found" : near ? "split" : "missing" } as const;
  });
}

// ---- 샘플 데이터 (2인 대화, 화자 "0"/"1") ---------------------------------------------
const SAMPLE = {
  words: [
    ["오늘은", 0.08, 0.52, "0"], ["Next.js", 0.6, 1.1, "0"], ["16.5", 1.15, 1.6, "0"], ["업그레이드", 1.65, 2.3, "0"], ["얘기를", 2.35, 2.7, "0"], ["해볼게요.", 2.75, 3.2, "0"],
    ["좋아요.", 3.6, 4.0, "1"], ["Turbopack", 4.1, 4.7, "1"], ["캐시는", 4.75, 5.1, "1"], ["어떻게", 5.15, 5.5, "1"], ["됐어요?", 5.55, 6.0, "1"],
    ["빌드", 7.4, 7.7, "0"], ["시간이", 7.75, 8.1, "0"], ["절반으로", 8.15, 8.7, "0"], ["줄었고,", 8.75, 9.1, "0"], ["Vercel", 9.2, 9.6, "0"], ["배포도", 9.65, 10.0, "0"],
    ["그대로", 10.05, 10.4, "0"], ["돌아가요.", 10.45, 10.9, "0"],
  ].map(([text, start, end, speaker]) => ({ word: text, startOffset: `${start}s`, endOffset: `${end}s`, speakerTag: speaker })),
};

function requestBody(file: string) {
  // 2차 자료 기준 형태 — 실제 연동 전 공식 문서(ai.google.dev / Gemini API audio transcription)로 확인
  return {
    model: process.env.TRANSCRIBE_MODEL || "gemini-transcribe-1",
    input: [{ type: "audio", uri: `<업로드한 ${path.basename(file)}의 파일 URI>` }],
    generation_config: {
      language_codes: ["ko", "en"],
      timestamp_granularities: ["word"],
      diarization_mode: "speaker",          // 15분 넘는 파일이면 planChunks()로 나눠서
      custom_vocabulary: ["Next.js", "Turbopack", "Vercel"],
    },
    store: false,
  };
}

function main() {
  const args = process.argv.slice(2);
  const planIdx = args.indexOf("--plan");
  if (planIdx !== -1) {
    const total = Number(args[planIdx + 1] ?? 3600);
    const chunks = planChunks(total);
    console.log(`총 ${total}s → ${chunks.length}개 요청 (15분 제한, 앞뒤 20s 겹침)`);
    for (const c of chunks) console.log(`  #${c.index}  보낼 구간 ${ts(c.start)}–${ts(c.end)}  남길 구간 ${ts(c.keepFrom)}–${ts(c.keepTo)}`);
    return;
  }
  const reqIdx = args.indexOf("--request");
  if (reqIdx !== -1) {
    console.log(JSON.stringify(requestBody(args[reqIdx + 1] ?? "audio.mp3"), null, 2));
    return;
  }

  const file = args.find((a) => !a.startsWith("--"));
  const raw = file ? JSON.parse(fs.readFileSync(file, "utf8")) : SAMPLE;
  const words = normalizeWords(raw);
  if (!words.length) { console.error("단어를 하나도 읽지 못했다 — normalizeWords()를 응답 모양에 맞춰 주세요."); process.exitCode = 1; return; }

  const cues = toCues(words, { maxChars: 42, maxSeconds: 7, maxGap: 1.0 });
  const vtt = toVtt(cues, { "0": "진행자", "1": "게스트" });
  const outDir = path.join(path.dirname(new URL(import.meta.url).pathname), "out");
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "captions.vtt"), vtt);
  fs.writeFileSync(path.join(outDir, "captions.json"), JSON.stringify(cues, null, 2));

  console.log(`① 단어 ${words.length}개 → 자막 ${cues.length}개 (out/captions.vtt)\n`);
  console.log(vtt);

  console.log("② 조각 계획 예시 (2시간 녹음):");
  const plan = planChunks(7200);
  console.log(`  ${plan.length}개 요청, 첫 조각 ${ts(plan[0].start)}–${ts(plan[0].end)}, 마지막 ${ts(plan.at(-1)!.start)}–${ts(plan.at(-1)!.end)}`);
  const prev: Word[] = [{ text: "그럼", start: 880, end: 880.3, speaker: "1" }, { text: "다음", start: 880.4, end: 880.7, speaker: "1" }, { text: "네", start: 882, end: 882.2, speaker: "0" }];
  const next: Word[] = [{ text: "그럼", start: 880.05, end: 880.3, speaker: "0" }, { text: "다음", start: 880.45, end: 880.7, speaker: "0" }, { text: "네", start: 882.1, end: 882.2, speaker: "1" }];
  console.log(`  겹침 구간 화자 맞추기: 새 조각 → 이전 조각 ${JSON.stringify(mapSpeakers(prev, next))}`);

  console.log("\n③ 사용자 어휘 반영 확인:");
  for (const r of vocabReport(words, ["Next.js", "Turbopack", "Vercel", "React Compiler"])) {
    console.log(`  ${r.status === "found" ? "✓" : r.status === "split" ? "△" : "✗"} ${r.term} (${r.status})`);
  }
}

main();
