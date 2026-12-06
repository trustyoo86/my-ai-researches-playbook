// Claude Enterprise Inference hooks의 "AI security server" 최소 구현 — 12/4 베타로 추가된 file checks(업로드 파일 검사) 포함.
//   1) Standard Webhooks 서명 검증 (webhook-id / webhook-timestamp / webhook-signature, 원본 바이트 기준, ±300초)
//   2) 프레임 종류를 보고 프롬프트 프레임 / 파일 프레임에 각각 정책 적용
//   3) 판정은 항상 HTTP 200 + {"action":"allow"} 또는 {"action":"deny","deny_reason":"..."}
//      (non-200은 deny가 아니라 "실패"로 처리되어 조직의 실패 동작(fail-open/closed)으로 넘어간다)
//
// 실행
//   pnpm example researches/2026-12-06/01-inference-hook-file-checks/server.ts --self-test   # 키 불필요: 임시 포트에 띄우고 서명한 가짜 프레임 6개로 확인
//   INFERENCE_HOOK_SECRET=whsec_... PORT=8787 pnpm example researches/2026-12-06/01-inference-hook-file-checks/server.ts
//
// ⚠️ 파일 프레임의 정확한 필드 이름(파일명, MIME, 크기, 민감도 레이블, 내용)은 공식 문서 "File checks"로 확인해야 한다.
//    이 예제는 readFile()에서 여러 후보 키를 찾아 읽고, 프레임 판별도 isFileFrame() 한곳에 모았다 — 문서에 맞춰 이 두 함수만 고치면 된다.
//    중요: 예전 엔드포인트가 모르는 프레임에 기본 allow로 답하면 파일 검사가 사실상 꺼진 것과 같다. 여기서는 "모르는 프레임 = deny + 로그"로 둔다.
import "dotenv/config";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server } from "node:http";

const TOLERANCE_SECONDS = 300;
type Verdict = { action: "allow" } | { action: "deny"; deny_reason: string };
type Json = Record<string, unknown>;

// ---------- 1) Standard Webhooks 서명 검증 ----------
function secretBytes(secret: string): Buffer {
  return Buffer.from(secret.startsWith("whsec_") ? secret.slice(6) : secret, "base64"); // URL-safe 아님, 표준 base64
}

export function verify(secret: string, headers: IncomingMessage["headers"], raw: Buffer, now = Date.now()): boolean {
  const id = headers["webhook-id"];
  const ts = headers["webhook-timestamp"];
  const sigs = headers["webhook-signature"];
  if (typeof id !== "string" || typeof ts !== "string" || typeof sigs !== "string") return false;
  if (Math.abs(now / 1000 - Number(ts)) > TOLERANCE_SECONDS) return false;
  const expected = createHmac("sha256", secretBytes(secret))
    .update(Buffer.concat([Buffer.from(`${id}.${ts}.`), raw])) // JSON 파싱 전 원본 바이트
    .digest();
  return sigs.split(" ").some((s) => {
    const [ver, b64] = s.split(",");
    if (ver !== "v1" || !b64) return false;
    const got = Buffer.from(b64, "base64");
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
}

function sign(secret: string, id: string, ts: string, raw: Buffer): string {
  return "v1," + createHmac("sha256", secretBytes(secret)).update(Buffer.concat([Buffer.from(`${id}.${ts}.`), raw])).digest("base64");
}

// ---------- 2) 프레임 해석 (문서에 맞춰 고칠 곳) ----------
const pick = (o: Json, keys: string[]): unknown => keys.map((k) => o[k]).find((v) => v !== undefined);

function isFileFrame(body: Json): boolean {
  const kind = String(pick(body, ["type", "frame", "event", "kind"]) ?? "");
  return /file/i.test(kind) || "file" in body;
}
function isPromptFrame(body: Json): boolean {
  const kind = String(pick(body, ["type", "frame", "event", "kind"]) ?? "");
  return /prompt/i.test(kind) || "messages" in body || "transcript" in body;
}

interface FileInfo {
  name: string;
  mime: string;
  size: number;
  label?: string;
  content?: string;
}
function readFile(body: Json): FileInfo {
  const f = ((body.file as Json) ?? body) as Json;
  const label = pick(f, ["sensitivity_label", "sensitivityLabel", "label"]);
  const content = pick(f, ["content", "text", "data"]);
  return {
    name: String(pick(f, ["name", "filename", "file_name"]) ?? ""),
    mime: String(pick(f, ["mime_type", "mimeType", "content_type", "media_type"]) ?? ""),
    size: Number(pick(f, ["size", "size_bytes", "bytes"]) ?? 0),
    label: typeof label === "object" && label ? String((label as Json).name ?? "") : label === undefined ? undefined : String(label),
    content: typeof content === "string" ? content : undefined, // "Send file content"를 켠 경우에만 온다
  };
}

// ---------- 3) 정책 ----------
const BLOCKED_EXT = /\.(pem|key|p12|pfx|kdbx|env|sqlite|db)$/i;
const BLOCKED_LABELS = /^(highly confidential|confidential|restricted)/i;
const SECRET_PATTERNS = [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, /\bAKIA[0-9A-Z]{16}\b/, /\bsk-[A-Za-z0-9_-]{20,}\b/];
const MAX_BYTES = 50 * 1024 * 1024;

// deny_reason은 사용자에게 그대로 보인다: 요청 내용·개인정보 없이, 500자 이내로
const deny = (reason: string): Verdict => ({ action: "deny", deny_reason: reason.slice(0, 500) });

export function decideFile(f: FileInfo): Verdict {
  if (BLOCKED_EXT.test(f.name)) return deny("이 형식의 파일(키·자격 증명·DB)은 Claude에 올릴 수 없습니다. 보안팀 정책 FILE-01");
  if (f.label && BLOCKED_LABELS.test(f.label)) return deny("민감도 레이블이 붙은 문서는 업로드할 수 없습니다. 정책 FILE-02");
  if (f.size > MAX_BYTES) return deny("파일이 너무 큽니다. 정책 FILE-03");
  if (f.content && SECRET_PATTERNS.some((p) => p.test(f.content!))) return deny("파일에 자격 증명으로 보이는 값이 있습니다. 정책 FILE-04");
  return { action: "allow" };
}

export function decide(body: Json): Verdict {
  if (isFileFrame(body)) return decideFile(readFile(body));
  if (isPromptFrame(body)) {
    const text = JSON.stringify(body);
    return SECRET_PATTERNS.some((p) => p.test(text)) ? deny("대화에 자격 증명으로 보이는 값이 있습니다. 정책 PROMPT-01") : { action: "allow" };
  }
  console.warn("[hook] 알 수 없는 프레임 — deny로 처리하고 문서를 확인할 것:", Object.keys(body));
  return deny("보안 서버가 이 요청 형식을 아직 지원하지 않습니다. 정책 GEN-00");
}

// ---------- 서버 ----------
export function startServer(secret: string, port: number): Promise<Server> {
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks);
      if (req.method !== "POST" || !verify(secret, req.headers, raw)) {
        res.writeHead(401).end(); // 서명 실패는 판정이 아니라 거절 — Anthropic 쪽에선 실패로 기록된다
        return;
      }
      let verdict: Verdict;
      try {
        verdict = decide(JSON.parse(raw.toString("utf8")) as Json);
      } catch {
        verdict = deny("요청을 해석하지 못했습니다. 정책 GEN-01");
      }
      console.log(`[hook] ${String(req.headers["webhook-id"])} → ${verdict.action}`);
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(verdict)); // allow·deny 모두 200
    });
  });
  return new Promise((resolve) => server.listen(port, () => resolve(server)));
}

async function selfTest() {
  const secret = "whsec_" + randomBytes(24).toString("base64");
  const server = await startServer(secret, 0);
  const port = (server.address() as { port: number }).port;
  const cases: [string, Json, boolean?][] = [
    ["프롬프트 (평범)", { type: "prompt", messages: [{ role: "user", content: "회의록 요약해줘" }] }],
    ["프롬프트 (키 포함)", { type: "prompt", messages: [{ role: "user", content: "이 키 써: AKIAABCDEFGHIJKLMNOP" }] }],
    ["파일 report.pdf", { type: "file", file: { name: "report.pdf", mime_type: "application/pdf", size: 120_000 } }],
    ["파일 prod.env", { type: "file", file: { name: "prod.env", mime_type: "text/plain", size: 300 } }],
    ["파일 레이블 Confidential", { type: "file", file: { name: "plan.docx", size: 90_000, sensitivity_label: { name: "Confidential" } } }],
    ["알 수 없는 프레임", { type: "something_new", payload: {} }],
    ["서명 위조", { type: "prompt", messages: [] }, true],
  ];
  for (const [label, body, forge] of cases) {
    const raw = Buffer.from(JSON.stringify(body));
    const id = "msg_" + randomBytes(6).toString("hex");
    const ts = String(Math.floor(Date.now() / 1000));
    const res = await fetch(`http://127.0.0.1:${port}/`, {
      method: "POST",
      headers: { "content-type": "application/json", "webhook-id": id, "webhook-timestamp": ts, "webhook-signature": forge ? "v1,AAAA" : sign(secret, id, ts, raw) },
      body: raw,
    });
    const out = res.status === 200 ? JSON.stringify(await res.json()) : "";
    console.log(`${label.padEnd(24)} HTTP ${res.status} ${out}`);
  }
  server.close();
}

if (process.argv.includes("--self-test")) {
  selfTest().catch((e) => {
    console.error(e);
    process.exit(1);
  });
} else {
  const secret = process.env.INFERENCE_HOOK_SECRET;
  if (!secret) {
    console.error("INFERENCE_HOOK_SECRET이 필요하다 (조직 설정에서 저장할 때 한 번 보여 주는 whsec_ 값). 또는 --self-test");
    process.exit(2);
  }
  const port = Number(process.env.PORT ?? 8787);
  startServer(secret, port).then(() => console.log(`AI security server: http://localhost:${port} (HTTPS 종단은 앞단 프록시에서)`));
}
