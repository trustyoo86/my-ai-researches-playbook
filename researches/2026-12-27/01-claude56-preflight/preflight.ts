/**
 * Claude 5.6 요청 사전 점검기. API를 호출하지 않는다.
 *
 *   pnpm example researches/2026-12-27/01-claude56-preflight/preflight.ts
 *   pnpm example researches/2026-12-27/01-claude56-preflight/preflight.ts my-request.json
 *
 * 규칙 출처: Sonnet 5.6 마이그레이션 가이드, Opus 5.6 / Sonnet 5.6 What's new.
 * 공식 문서의 모든 규칙을 담은 것은 아니다. 통과해도 400이 날 수 있다.
 */
import { readFileSync } from "node:fs";

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Obj = { [key: string]: Json };
type Finding = { path: string; problem: string; fix: string };

const isObj = (v: Json | undefined): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

/** 스키마를 따라 내려가며 nullable과 additionalProperties 누락을 찾는다. */
function checkSchema(schema: Json | undefined, path: string, out: Finding[]): void {
  if (!isObj(schema)) return;
  if ("nullable" in schema) {
    out.push({ path: `${path}.nullable`, problem: "JSON Schema 표준 키워드가 아님", fix: 'anyOf: [원래 스키마, { type: "null" }]' });
  }
  if (schema.type === "object" && schema.additionalProperties !== false) {
    out.push({ path, problem: "additionalProperties: false 누락", fix: "모든 object에 추가" });
  }
  // properties의 키는 필드 이름이므로 키워드로 검사하지 않고 값만 따라간다.
  for (const group of ["properties", "$defs"]) {
    const children = schema[group];
    if (isObj(children)) for (const [k, v] of Object.entries(children)) checkSchema(v, `${path}.${group}.${k}`, out);
  }
  checkSchema(schema.items, `${path}.items`, out);
  for (const group of ["anyOf", "allOf"]) {
    const list = schema[group];
    if (Array.isArray(list)) list.forEach((v, i) => checkSchema(v, `${path}.${group}[${i}]`, out));
  }
}

export function preflight(req: Obj): Finding[] {
  const out: Finding[] = [];
  const thinking = req.thinking;
  if (isObj(thinking) && thinking.type !== "adaptive") {
    out.push({ path: "thinking", problem: `type "${String(thinking.type)}" 거부`, fix: "thinking을 빼고 output_config.effort로 조절" });
  }
  for (const key of ["temperature", "top_p", "top_k"]) {
    if (key in req) out.push({ path: key, problem: "샘플링 파라미터 거부(기본값이어도)", fix: "삭제" });
  }
  if (isObj(req.tool_choice) && (req.tool_choice.type === "any" || req.tool_choice.type === "tool")) {
    out.push({ path: "tool_choice", problem: "도구 강제 호출 거부", fix: "auto + strict 도구 + 프롬프트로 지시" });
  }
  if (Array.isArray(req.messages)) {
    const last = req.messages.at(-1);
    if (isObj(last) && last.role === "assistant") {
      out.push({ path: "messages", problem: "assistant 턴으로 끝나는 prefill 거부", fix: "structured outputs로 대체" });
    }
  }
  if (Array.isArray(req.mcp_servers)) {
    req.mcp_servers.forEach((s, i) => {
      if (isObj(s) && !/^[A-Za-z0-9_-]+$/.test(String(s.name))) {
        out.push({ path: `mcp_servers[${i}].name`, problem: `"${String(s.name)}"에 허용되지 않는 문자`, fix: "영문·숫자·-·_만 사용" });
      }
    });
  }
  if (isObj(req.output_config) && isObj(req.output_config.format)) {
    checkSchema(req.output_config.format.schema, "output_config.format.schema", out);
  }
  if (Array.isArray(req.tools)) {
    req.tools.forEach((t, i) => {
      if (isObj(t) && t.strict === true) checkSchema(t.input_schema, `tools[${i}].input_schema`, out);
    });
  }
  return out;
}

/** 응답 처리: 파싱보다 stop_reason 확인이 먼저다. */
export function nextStep(stopReason: string): "parse" | "run_tools" | "discard_and_resend_once" | "raise_max_tokens" | "stop" {
  switch (stopReason) {
    case "end_turn": return "parse";
    case "tool_use": return "run_tools";
    case "schema_enforcement_failed": return "discard_and_resend_once";
    case "max_tokens": return "raise_max_tokens";
    default: return "stop"; // refusal 등
  }
}

const OLD_REQUEST: Obj = {
  model: "claude-sonnet-5-6",
  max_tokens: 300,
  temperature: 0,
  thinking: { type: "between_tools" },
  mcp_servers: [{ type: "url", name: "localhost:8080", url: "https://example.com/mcp" }],
  output_config: {
    format: {
      type: "json_schema",
      schema: {
        type: "object",
        properties: { title: { type: "string" }, due_date: { type: "string", nullable: true } },
        required: ["title", "due_date"],
      },
    },
  },
  messages: [{ role: "user", content: "할 일을 뽑아줘: 금요일까지 보고서" }],
};

const NEW_REQUEST: Obj = {
  model: "claude-sonnet-5-6",
  max_tokens: 1324, // 생각 토큰도 max_tokens에 포함되므로 여유를 둔다
  output_config: {
    effort: "low",
    format: {
      type: "json_schema",
      schema: {
        type: "object",
        properties: {
          title: { type: "string" },
          due_date: { anyOf: [{ type: "string" }, { type: "null" }] },
        },
        required: ["title", "due_date"],
        additionalProperties: false,
      },
    },
  },
  messages: [{ role: "user", content: "할 일을 뽑아줘: 금요일까지 보고서" }],
};

function report(label: string, req: Obj): number {
  const findings = preflight(req);
  console.log(`\n${label}: ${findings.length === 0 ? "문제 없음" : `${findings.length}건`}`);
  for (const f of findings) console.log(`  - ${f.path}: ${f.problem} → ${f.fix}`);
  return findings.length;
}

const file = process.argv[2];
if (file) {
  process.exitCode = report(file, JSON.parse(readFileSync(file, "utf8")) as Obj) > 0 ? 1 : 0;
} else {
  const before = report("5.5 시절 요청", OLD_REQUEST);
  const after = report("고친 요청", NEW_REQUEST);
  console.log("\nstop_reason별 다음 행동");
  for (const r of ["end_turn", "schema_enforcement_failed", "max_tokens", "refusal"]) console.log(`  ${r} → ${nextStep(r)}`);
  if (before !== 5 || after !== 0) throw new Error("예상 결과와 다름");
}
