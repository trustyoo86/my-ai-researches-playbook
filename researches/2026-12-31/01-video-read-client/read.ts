// 화면 녹화를 업로드하지 않고, 모델이 요청한 구간만 잘라 보낸다.
// 실제 openai SDK를 쓰되 서버는 이 파일 안의 가짜다. ffmpeg와 ffprobe가 필요하다.
import { execFile } from "node:child_process";
import { mkdir, readFile, readdir, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import OpenAI from "openai";
import type {
  ResponseInputItem,
  ResponseOutputItem,
  ResponseVideoReadCall,
  ResponseVideoReadCallOutputInput,
} from "openai/resources/responses/responses";

const run = promisify(execFile);
const out = fileURLToPath(new URL("./out/", import.meta.url));
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

// --- 60초 녹화 만들기: 41.3초부터 0.5초 동안만 빨간 오류 알림이 뜬다 ---
const recording = `${out}recording.mp4`;
await run("ffmpeg", [
  "-y", "-f", "lavfi", "-i", "color=c=white:s=1280x720:r=30:d=60",
  "-f", "lavfi", "-i", "sine=frequency=440:duration=60",
  "-vf", "drawbox=x=880:y=40:w=360:h=120:color=red:t=fill:enable='between(t,41.3,41.8)'",
  "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", recording,
]);

// --- 모델에게는 ID만 준다. 경로는 서버에만 둔다 ---
const videos = new Map([["bug-1024", recording]]);

async function probe(path: string) {
  const { stdout } = await run("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", path]);
  const info = JSON.parse(stdout);
  const v = info.streams.find((s: any) => s.codec_type === "video");
  const [n, d] = v.avg_frame_rate.split("/").map(Number);
  return {
    duration_seconds: Number(info.format.duration),
    width: v.width as number,
    height: v.height as number,
    source_fps: n / d,
    has_audio: info.streams.some((s: any) => s.codec_type === "audio"),
  };
}

const MAX_FRAMES = 60; // 한 번에 보낼 프레임 상한. 비용을 막는 우리 쪽 규칙이다

async function readVideo(call: ResponseVideoReadCall): Promise<ResponseVideoReadCallOutputInput> {
  const reply = (output: ResponseVideoReadCallOutputInput["output"]): ResponseVideoReadCallOutputInput => ({
    type: "video_read_call_output", call_id: call.call_id, execution: "client", status: "completed", output,
  });
  const path = videos.get(call.video_id ?? "");
  if (!path) return reply("Unknown video.");
  const meta = await probe(path);
  const start = call.start_seconds ?? 0;
  const end = Math.min(call.end_seconds ?? meta.duration_seconds, meta.duration_seconds);
  if (!(start >= 0 && start < end)) return reply("The requested interval is outside the video.");

  const wants = new Set(call.modalities ?? ["frames"]);
  const media: Exclude<ResponseVideoReadCallOutputInput["output"], string> = {};
  try {
    if (wants.has("frames")) {
      const { fps = 1, crop, size } = call.frames ?? {};
      if (Math.ceil((end - start) * fps) > MAX_FRAMES) {
        return reply(`Too many frames. Request at most ${MAX_FRAMES} frames per read.`);
      }
      const dir = `${out}${call.call_id}/`;
      await mkdir(dir, { recursive: true });
      const filters = [`fps=${fps}:round=up:start_time=0`];
      if (crop) filters.push(`crop=${crop.width}:${crop.height}:${crop.x}:${crop.y}`); // 자르기가 먼저, 크기 조절이 나중
      if (size) filters.push(`scale=${size.width}:${size.height}`);
      await run("ffmpeg", ["-y", "-ss", `${start}`, "-i", path, "-t", `${end - start}`, "-vf", filters.join(","), "-q:v", "4", `${dir}%05d.jpg`]);
      const files = (await readdir(dir)).sort();
      media.frames = (
        await Promise.all(
          files.map(async (f, i) => ({
            timestamp_seconds: Number((start + i / fps).toFixed(3)),
            image_url: `data:image/jpeg;base64,${(await readFile(dir + f)).toString("base64")}`,
          })),
        )
      ).filter((f) => f.timestamp_seconds < end); // 끝 시각은 포함하지 않는다
    }
    if (wants.has("audio") && meta.has_audio) {
      const wav = `${out}${call.call_id}.wav`;
      await run("ffmpeg", ["-y", "-ss", `${start}`, "-i", path, "-t", `${end - start}`, "-vn", "-ac", "1", "-ar", "24000", wav]);
      media.audio = { start_seconds: start, audio_url: `data:audio/wav;base64,${(await readFile(wav)).toString("base64")}` };
    }
  } catch {
    return reply("The requested media could not be decoded."); // 경로나 디코더 오류는 보내지 않는다
  }
  return reply(media);
}

// --- 가짜 서버: 넓게 훑고, 못 찾으면 좁혀서 다시 읽는다 ---
const read = (call_id: string, start_seconds: number, end_seconds: number, fps: number, modalities: ("frames" | "audio")[]) => ({
  type: "video_read_call", id: `vr_${call_id}`, call_id, execution: "client", status: "completed", video_id: "bug-1024",
  start_seconds, end_seconds, modalities, frames: { fps, size: { width: 768, height: 432 } }, compression: 0.05,
});
const redAt: Record<string, number[]> = {};
async function lookForRed(item: any) {
  redAt[item.call_id] = [];
  for (const f of item.output.frames ?? []) {
    const jpg = Buffer.from(f.image_url.split(",")[1], "base64");
    const px = await new Promise<Buffer>((ok, no) => {
      const p = execFile("ffmpeg", ["-v", "error", "-i", "pipe:0", "-vf", "crop=2:2:636:60", "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"],
        { encoding: "buffer" }, (e, o) => (e ? no(e) : ok(o)));
      p.stdin!.end(jpg);
    });
    if (px[0] > 180 && px[1] < 90) redAt[item.call_id].push(f.timestamp_seconds);
  }
}
const fake = createServer(async (req, res) => {
  const parts: Buffer[] = [];
  for await (const p of req) parts.push(p as Buffer);
  const body = JSON.parse(Buffer.concat(parts).toString());
  const outputs = Array.isArray(body.input) ? body.input.filter((i: any) => i.type?.endsWith("_call_output")) : [];
  for (const o of outputs) if (o.type === "video_read_call_output" && typeof o.output !== "string") await lookForRed(o);
  const step = body.previous_response_id ? Number(body.previous_response_id.split("_")[1]) : 0;
  const text = (t: string) => ({
    type: "message", id: "msg_1", role: "assistant", status: "completed", content: [{ type: "output_text", text: t, annotations: [] }],
  });
  const script = [
    [{ type: "video_metadata_call", id: "vm_1", call_id: "meta", execution: "client", video_id: "bug-1024" }],
    [read("scan", 0, 60, 1, ["frames"])],
    [read("huge", 38, 44, 30, ["frames"])],
    [read("close", 40, 43, 5, ["frames", "audio"])],
    [text(`오류 알림이 ${redAt.close?.[0]}초부터 ${redAt.close?.at(-1)}초까지 보입니다.`)],
  ];
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify({ id: `resp_${step + 1}`, object: "response", status: "completed", output: script[step] }));
});
await new Promise<void>((r) => fake.listen(0, r));
const client = new OpenAI({ apiKey: "fake", baseURL: `http://127.0.0.1:${(fake.address() as any).port}/v1` });

// --- 앱 코드 ---
const MAX_ROUNDS = 8;
let response = await client.responses.create({
  model: "gpt-6.3-astra",
  tools: [{ type: "video_read", execution: "client" }],
  input: [{
    role: "user",
    content: [
      { type: "input_video_reference", execution: "client", video_id: "bug-1024" },
      { type: "input_text", text: "저장 버튼을 누른 40초쯤 오류가 잠깐 떴습니다. 언제, 무엇이 떴나요?" },
    ],
  }],
});
let sent = 0;
for (let round = 0; ; round++) {
  const results: ResponseInputItem[] = [];
  for (const item of response.output as ResponseOutputItem[]) {
    if (item.type === "video_metadata_call") {
      const path = videos.get(item.video_id ?? "");
      if (!path) throw new Error("모르는 영상 ID");
      results.push({ type: "video_metadata_call_output", call_id: item.call_id, execution: "client", output: await probe(path) });
      console.log("메타데이터 요청");
    } else if (item.type === "video_read_call") {
      const result = await readVideo(item);
      const bytes = JSON.stringify(result).length;
      sent += bytes;
      const o = result.output;
      const what = typeof o === "string" ? `거절: ${o}` : `프레임 ${o.frames?.length ?? 0}장${o.audio ? " + 소리" : ""}, ${(bytes / 1024).toFixed(0)}KB`;
      console.log(`${item.start_seconds}~${item.end_seconds}초, ${item.frames?.fps}fps → ${what}`);
      results.push(result);
    }
  }
  if (!results.length) break;
  if (round >= MAX_ROUNDS) throw new Error("읽기 횟수 상한에 걸림");
  response = await client.responses.create({
    model: "gpt-6.3-astra",
    previous_response_id: response.id,
    tools: [{ type: "video_read", execution: "client" }],
    input: results,
  });
}
fake.close();

console.log("\n1fps로 전체를 훑었을 때 알림이 보인 시각:", redAt.scan);
console.log("5fps로 40~43초를 읽었을 때:", redAt.close);
console.log("답:", response.output_text);
console.log(`보낸 양 ${(sent / 1024).toFixed(0)}KB`);
const ok = redAt.scan.length === 0 && redAt.close.length > 0 && redAt.close.every((t) => t >= 41.3 && t <= 41.8);
console.log("기대대로:", ok);
if (!ok) process.exitCode = 1;
