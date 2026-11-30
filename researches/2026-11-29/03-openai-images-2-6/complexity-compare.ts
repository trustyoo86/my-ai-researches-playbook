// OpenAI Images 2.6 — complexity 단계별 결과 + SVG 출력 비교.
// ⚠️ 모델 ID(gpt-image-2.6-sunburst/flare)와 complexity·output_format:"svg" 키는 발표문 기반 추정치.
//    실패하면 https://developers.openai.com/api/docs/guides/image-generation 에서 교정할 것.
// 출처: https://openai.com/index/introducing-images-2-6/
// 브리핑 원문은 Python(requests)이었으나 저장소 런타임(tsx)에 맞춰 fetch로 옮김.
import "dotenv/config";
import { writeFile, mkdir } from "node:fs/promises";

const API_KEY = process.env.OPENAI_API_KEY;
if (!API_KEY) throw new Error("OPENAI_API_KEY가 필요합니다 (.env)");

const OUT = new URL("./out/", import.meta.url);
await mkdir(OUT, { recursive: true });

async function generate(body: Record<string, unknown>) {
  const res = await fetch("https://api.openai.com/v1/images/generations", {
    method: "POST",
    headers: { Authorization: `Bearer ${API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json: any = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, json };
}

// 1) complexity low/medium/high 비교 (복잡한 장면일수록 차이가 커야 함)
const PROMPT = "여러 사람이 북적이는 도시 야시장 풍경, 네온사인과 음식 노점이 가득한 아이소메트릭 일러스트";
for (const complexity of ["low", "medium", "high"]) {
  const t0 = Date.now();
  const r = await generate({ model: "gpt-image-2.6-sunburst", prompt: PROMPT, complexity, output_format: "png" });
  const ms = Date.now() - t0;
  console.log(`--- complexity=${complexity} | status ${r.status} | ${ms}ms ---`);
  if (!r.ok) { console.log(JSON.stringify(r.json).slice(0, 300)); continue; }
  const b64 = r.json.data?.[0]?.b64_json;
  if (b64) await writeFile(new URL(`night-market-${complexity}.png`, OUT), Buffer.from(b64, "base64"));
}

// 2) SVG 출력 — 아이콘처럼 단순한 프롬프트에서 벡터 패스가 깨끗하게 나오는지
const svg = await generate({
  model: "gpt-image-2.6-flare",
  prompt: "미니멀한 라인아트 스타일의 커피잔 아이콘, 흰 배경",
  size: "1024x1024",
  quality: "medium",
  complexity: "low",
  output_format: "svg",
});
console.log(`--- svg | status ${svg.status} ---`);
if (svg.ok) {
  const b64 = svg.json.data?.[0]?.b64_json;
  if (b64) await writeFile(new URL("coffee-icon.svg", OUT), Buffer.from(b64, "base64"));
  console.log("저장: out/coffee-icon.svg");
} else {
  console.log(JSON.stringify(svg.json).slice(0, 300));
}
