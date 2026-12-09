// Nano Banana 3(2026-12-08)는 API로 "레이어가 나뉘고 텍스트가 살아 있는 SVG"를 돌려준다.
// 웹 개발자에게 진짜 일은 그다음이다: 받은 SVG를 레이어별로 나누고, 텍스트를 바꾸고(번역·A/B), 브랜드 색으로 맞추는 것.
// 이 스크립트는 그 후처리를 키 없이 돌린다. (--generate 를 주면 Gemini API로 SVG를 직접 요청해 본다)
//
// 실행
//   pnpm example researches/2026-12-09/01-layered-svg-tools/layers.ts researches/2026-12-09/01-layered-svg-tools/sample.svg
//   pnpm example researches/2026-12-09/01-layered-svg-tools/layers.ts sample.svg --text "headline=연말 세일 50%" --recolor "#e11d48=#2563eb"
//   GEMINI_API_KEY=... pnpm example researches/2026-12-09/01-layered-svg-tools/layers.ts --generate "minimal poster for a coffee pop-up, headline text 'Winter Brew'"
//
// 결과: researches/2026-12-09/01-layered-svg-tools/out/ 에 레이어별 SVG, 텍스트·색을 바꾼 SVG, layers.json
//
// ⚠️ 실제 Nano Banana 3 SVG의 구조(레이어를 <g id>로 나누는지, 텍스트에 id가 붙는지)는 직접 받아 확인해야 한다.
//    sample.svg는 그 구조를 가정한 예시다. --generate의 요청 본문(엔드포인트·필드 이름)도 보도 예시 기준이라 공식 문서로 확인할 것.
import "dotenv/config";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "out");

interface Layer {
  id: string;
  label: string;
  start: number;
  end: number;
  texts: { id: string; value: string }[];
  colors: string[];
}

// 정규식 기반의 가벼운 파서 — 최상위 <g>만 레이어로 본다(중첩 <g>는 레이어 안에 포함)
export function findLayers(svg: string): Layer[] {
  const layers: Layer[] = [];
  // 주석·CDATA 안의 "<g" 같은 문자열에 속지 않도록, 같은 길이의 공백으로 지운 사본에서 태그를 찾는다(오프셋 유지)
  const scan = svg.replace(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>/g, (m) => " ".repeat(m.length));
  const open = /<g\b([^>]*)>/g;
  let depth = 0;
  let current: { attrs: string; start: number } | null = null;
  const tag = /<\/?g\b[^>]*>/g;
  for (let m = tag.exec(scan); m; m = tag.exec(scan)) {
    const closing = m[0].startsWith("</");
    if (!closing && !m[0].endsWith("/>")) {
      if (depth === 0) {
        open.lastIndex = m.index;
        const attrs = (open.exec(scan) ?? ["", ""])[1];
        current = { attrs, start: m.index };
      }
      depth++;
    } else if (closing) {
      depth--;
      if (depth === 0 && current) {
        const end = m.index + m[0].length;
        const body = svg.slice(current.start, end);
        const id = /\bid="([^"]+)"/.exec(current.attrs)?.[1] ?? `layer-${layers.length + 1}`;
        const label = /\b(?:inkscape:label|data-name|aria-label)="([^"]+)"/.exec(current.attrs)?.[1] ?? id;
        const texts = [...body.matchAll(/<text\b([^>]*)>([\s\S]*?)<\/text>/g)].map((t, i) => ({
          id: /\bid="([^"]+)"/.exec(t[1])?.[1] ?? `${id}-text-${i + 1}`,
          value: t[2].replace(/<[^>]+>/g, "").trim(),
        }));
        const colors = [...new Set([...body.matchAll(/#[0-9a-fA-F]{6}\b/g)].map((c) => c[0].toLowerCase()))];
        layers.push({ id, label, start: current.start, end, texts, colors });
        current = null;
      }
    }
  }
  return layers;
}

function svgShell(svg: string): { head: string; tail: string } {
  const headEnd = svg.indexOf(">", svg.indexOf("<svg")) + 1;
  const defs = /<defs[\s\S]*?<\/defs>/.exec(svg)?.[0] ?? "";
  return { head: svg.slice(0, headEnd) + defs, tail: "</svg>" };
}

export function replaceText(svg: string, id: string, value: string): string {
  const esc = value.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const re = new RegExp(`(<text\\b[^>]*\\bid="${id}"[^>]*>)([\\s\\S]*?)(</text>)`);
  if (!re.test(svg)) throw new Error(`text id="${id}"를 찾지 못함`);
  return svg.replace(re, `$1${esc}$3`);
}

export function recolor(svg: string, from: string, to: string): string {
  return svg.replace(new RegExp(from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), to);
}

async function generate(prompt: string): Promise<string> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY 필요");
  // 보도 예시 기준의 Interactions API 형태 — 공식 문서로 확인할 것
  const res = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      model: process.env.NANO_BANANA_MODEL ?? "gemini-nano-banana-3",
      input: [{ type: "text", text: prompt }],
      response_format: { type: "image", mime_type: "image/svg+xml" },
    }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const json = JSON.stringify(await res.json());
  const svg = /<svg[\s\S]*<\/svg>/.exec(json.replace(/\\"/g, '"').replace(/\\n/g, "\n"))?.[0];
  if (!svg) throw new Error("응답에서 SVG를 찾지 못함 — 응답 형식을 확인할 것");
  return svg;
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (n: string) => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined);
  mkdirSync(OUT, { recursive: true });

  let svg: string;
  const genPrompt = opt("--generate");
  if (genPrompt) {
    svg = await generate(genPrompt);
    writeFileSync(join(OUT, "generated.svg"), svg);
    console.log("생성된 SVG → out/generated.svg");
  } else {
    const file = args.find((a, i) => !a.startsWith("--") && !["--text", "--recolor"].includes(args[i - 1]));
    if (!file) throw new Error("사용법: layers.ts <file.svg> [--text id=값] [--recolor #from=#to] | --generate \"프롬프트\"");
    svg = readFileSync(file, "utf8");
  }

  const layers = findLayers(svg);
  console.log(`레이어 ${layers.length}개`);
  const { head, tail } = svgShell(svg);
  for (const l of layers) {
    console.log(`  • ${l.id} (${l.label})  텍스트 ${l.texts.length}개${l.texts.map((t) => ` [${t.id}: "${t.value}"]`).join("")}  색 ${l.colors.join(" ") || "-"}`);
    writeFileSync(join(OUT, `layer-${l.id}.svg`), head + svg.slice(l.start, l.end) + tail); // 레이어 하나만 담은 SVG
  }
  writeFileSync(join(OUT, "layers.json"), JSON.stringify(layers.map(({ start, end, ...rest }) => rest), null, 2));

  let edited = svg;
  const text = opt("--text");
  if (text) {
    const [id, ...v] = text.split("=");
    edited = replaceText(edited, id, v.join("="));
    console.log(`텍스트 교체: ${id} → "${v.join("=")}"`);
  }
  const rc = opt("--recolor");
  if (rc) {
    const [from, to] = rc.split("=");
    edited = recolor(edited, from, to);
    console.log(`색 교체: ${from} → ${to}`);
  }
  if (edited !== svg) writeFileSync(join(OUT, "edited.svg"), edited);
  console.log(`출력: ${OUT}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
