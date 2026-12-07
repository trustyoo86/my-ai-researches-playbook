// crypto-inventory:ignore-file  (이 표시가 있는 파일은 검사에서 뺀다 — 규칙 정규식이 자기 자신에 걸리지 않게)
// 포스트 양자 암호(PQC) 이전의 첫 단계: "우리 코드가 어떤 공개키 암호를 어디서 쓰는지" 목록 만들기.
// 12/2 미국 정부(NSA·CISA·ONCD)와 Amazon·Anthropic·Apple·Cloudflare·Google·Microsoft·OpenAI·Oracle이
// NIST PQC 표준으로 "가능한 한 빨리" 옮기라고 공동으로 권고했다. 웹 앱에서 바로 할 수 있는 일은 인벤토리다.
//
// 하는 일
//   1) 폴더를 훑어 RSA·ECDSA·ECDH·Ed25519·X25519 같은 고전 공개키 사용처와 JWT 알고리즘(RS256/ES256 등)을 찾는다
//   2) 이미 PQC(ML-KEM / ML-DSA / SLH-DSA)를 쓰는 곳도 따로 표시한다
//   3) 대칭키·해시(AES, SHA-256)는 "양자 영향 작음"으로 분리해 우선순위에서 뺀다
//   4) --host 를 주면 그 서버와 TLS로 연결해 협상된 키 교환 그룹을 보여 준다 (하이브리드 X25519MLKEM768인지 확인)
//
// 실행 (키 불필요)
//   pnpm example researches/2026-12-07/01-crypto-inventory/inventory.ts ../my-next-app
//   pnpm example researches/2026-12-07/01-crypto-inventory/inventory.ts . --json > researches/2026-12-07/01-crypto-inventory/out/inventory.json
//   pnpm example researches/2026-12-07/01-crypto-inventory/inventory.ts --host example.com
//
// ⚠️ 정규식 기반의 "어디를 봐야 하나" 목록이지 보안 감사가 아니다. 라이브러리 내부(node_modules)와 인프라(TLS 종단, KMS)는 따로 확인한다.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, relative } from "node:path";
import { connect } from "node:tls";

type Risk = "quantum-vulnerable" | "pqc" | "symmetric-ok";
interface Rule {
  id: string;
  risk: Risk;
  re: RegExp;
  note: string;
}

const RULES: Rule[] = [
  { id: "rsa-keygen", risk: "quantum-vulnerable", re: /generateKeyPair(?:Sync)?\(\s*["'`]rsa(?:-pss)?["'`]/, note: "RSA 키 생성" },
  { id: "ec-keygen", risk: "quantum-vulnerable", re: /generateKeyPair(?:Sync)?\(\s*["'`](?:ec|ed25519|ed448|x25519|x448)["'`]/, note: "타원곡선 키 생성" },
  { id: "ecdh", risk: "quantum-vulnerable", re: /createECDH\(|\bECDH\b|deriveBits\(\s*\{\s*name:\s*["'`](?:ECDH|X25519)/, note: "ECDH 키 합의" },
  { id: "webcrypto-asym", risk: "quantum-vulnerable", re: /name:\s*["'`](?:RSA-OAEP|RSA-PSS|RSASSA-PKCS1-v1_5|ECDSA|Ed25519)["'`]/, note: "WebCrypto 비대칭 알고리즘" },
  { id: "sign-verify", risk: "quantum-vulnerable", re: /createSign\(|createVerify\(|crypto\.sign\(|crypto\.verify\(/, note: "서명/검증 (키 종류 확인 필요)" },
  { id: "jwt-asym", risk: "quantum-vulnerable", re: /["'`](?:RS|PS|ES)(?:256|384|512)["'`]|["'`]EdDSA["'`]/, note: "JWT 비대칭 서명 알고리즘" },
  { id: "pem-key", risk: "quantum-vulnerable", re: /-----BEGIN (?:RSA |EC )?(?:PUBLIC|PRIVATE) KEY-----/, note: "PEM 키가 코드에 있음 (비밀이면 즉시 제거)" },
  { id: "libs", risk: "quantum-vulnerable", re: /from\s+["'`](?:node-forge|node-rsa|elliptic|tweetnacl|jsrsasign)["'`]|require\(["'`](?:node-forge|node-rsa|elliptic|tweetnacl|jsrsasign)["'`]\)/, note: "고전 공개키 라이브러리" },
  { id: "pqc", risk: "pqc", re: /ML-KEM|ML-DSA|SLH-DSA|mlkem|ml_kem|ml_dsa|X25519MLKEM768|@noble\/post-quantum/i, note: "PQC 사용(이미 이전됨)" },
  { id: "symmetric", risk: "symmetric-ok", re: /createCipheriv\(|AES-GCM|aes-256|createHmac\(|["'`]HS(?:256|384|512)["'`]/, note: "대칭키/HMAC (키 길이만 확인)" },
];

const EXTS = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".json", ".yaml", ".yml", ".toml", ".env.example"]);
const SKIP = new Set(["node_modules", ".git", ".next", "dist", "build", "out", "coverage", ".turbo", ".vercel"]);

interface Hit {
  file: string;
  line: number;
  rule: string;
  risk: Risk;
  note: string;
  text: string;
}

function* walk(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) yield* walk(p);
    else if (st.size < 1_000_000 && (EXTS.has(extname(p)) || name.endsWith(".env.example"))) yield p;
  }
}

export function scanText(file: string, text: string): Hit[] {
  const hits: Hit[] = [];
  text.split("\n").forEach((line, i) => {
    for (const r of RULES) {
      if (r.re.test(line)) hits.push({ file, line: i + 1, rule: r.id, risk: r.risk, note: r.note, text: line.trim().slice(0, 120) });
    }
  });
  return hits;
}

function scan(root: string): Hit[] {
  const hits: Hit[] = [];
  for (const f of walk(root)) {
    const text = readFileSync(f, "utf8");
    if (text.includes("crypto-inventory:ignore-file")) continue;
    hits.push(...scanText(relative(root, f) || f, text));
  }
  return hits;
}

function checkTls(host: string, port = 443): Promise<void> {
  return new Promise((resolve) => {
    const socket = connect({ host, port, servername: host, timeout: 8000 }, () => {
      const ek = socket.getEphemeralKeyInfo() as { type?: string; name?: string; size?: number };
      console.log(`${host}:${port}  ${socket.getProtocol()}  cipher=${socket.getCipher().name}  key-exchange=${ek.name ?? ek.type ?? "알 수 없음"}`);
      console.log(
        /mlkem/i.test(String(ek.name))
          ? "✅ 하이브리드 PQC 키 교환(X25519MLKEM768 등)으로 협상됨"
          : "⚠️ 고전 키 교환으로 협상됨 — 이 Node 빌드가 하이브리드 그룹을 지원하지 않을 수도 있다. 브라우저 DevTools > Security 탭으로도 확인할 것",
      );
      socket.end();
      resolve();
    });
    socket.on("error", (e) => {
      console.error(`${host}: 연결 실패 — ${e.message}`);
      resolve();
    });
    socket.on("timeout", () => socket.destroy(new Error("timeout")));
  });
}

async function main() {
  const args = process.argv.slice(2);
  const hostIdx = args.indexOf("--host");
  if (hostIdx >= 0) {
    await checkTls(args[hostIdx + 1]);
    return;
  }
  const root = args.find((a) => !a.startsWith("--")) ?? ".";
  const hits = scan(root);
  if (args.includes("--json")) {
    console.log(JSON.stringify(hits, null, 2));
    return;
  }
  const by = (r: Risk) => hits.filter((h) => h.risk === r);
  const label: Record<Risk, string> = {
    "quantum-vulnerable": "🔴 양자 내성 없음 — 이전 계획 필요",
    pqc: "🟢 이미 PQC",
    "symmetric-ok": "⚪ 대칭키·HMAC — 우선순위 낮음(키 길이만 확인)",
  };
  for (const r of ["quantum-vulnerable", "pqc", "symmetric-ok"] as Risk[]) {
    const list = by(r);
    console.log(`\n${label[r]} (${list.length})`);
    for (const h of list.slice(0, 40)) console.log(`  ${h.file}:${h.line}  [${h.rule}] ${h.note}\n      ${h.text}`);
    if (list.length > 40) console.log(`  … ${list.length - 40}건 더 (--json으로 전체 확인)`);
  }
  const files = new Set(by("quantum-vulnerable").map((h) => h.file)).size;
  console.log(`\n요약: 고전 공개키 사용 ${by("quantum-vulnerable").length}곳(${files}개 파일), PQC ${by("pqc").length}곳`);
}

main();
