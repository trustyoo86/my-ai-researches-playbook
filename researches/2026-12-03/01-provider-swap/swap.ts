// 같은 코드로 Anthropic ↔ Hetzner Inference API(또는 다른 호환 호스트)를 바꿔 끼우는 실습.
// Hetzner Inference API(2026-12-01 상용 출시)는 OpenAI 형식(/v1/chat/completions, /v1/responses, /v1/embeddings)과
// Anthropic 형식(/v1/messages)을 모두 받고, EU 데이터센터·zero data retention이 기본이다.
//
// 실행
//   pnpm example researches/2026-12-03/01-provider-swap/swap.ts --dry-run            # 키 없이 요청 모양만 출력
//   PROVIDER=anthropic ANTHROPIC_API_KEY=... pnpm example .../swap.ts
//   PROVIDER=hetzner HETZNER_API_KEY=... HETZNER_MODEL=<콘솔의 모델 ID> pnpm example .../swap.ts
//   PROVIDER=hetzner FORMAT=openai ...                                                # OpenAI 형식으로 같은 질문
//
// ⚠️ 확인 필요: Hetzner 기본 URL은 보도마다 https://inference.hetzner.com/v1 (상용) 과
//    https://inference.hetzner.com/api/v1 (실험 단계 문서) 로 다르다. HETZNER_BASE_URL(/v1 제외, 예: https://inference.hetzner.com/api)로 덮어쓸 수 있게 했다.
//    모델 ID(GLM 5.3, GLM 5.3 Flash, Kolibri 1 등)의 정확한 문자열도 /v1/models 로 확인할 것.
// ⚠️ GLM 5.3 계열은 기본 reasoning effort가 최대이고 reasoning 토큰도 max_tokens에 포함된다고 보도됨 —
//    max_tokens가 작으면 생각만 하다 텍스트 없이 끝날 수 있다. /v1/messages에서는 output_config.effort로 조절.
// 출처: https://www.hetzner.com/ai/inference-api/ , https://dev.to/madebybrain/hetzner-inference-api-an-eu-endpoint-for-agent-workloads-260d
import "dotenv/config";

type Provider = "anthropic" | "hetzner";
const provider = (process.env.PROVIDER ?? "anthropic") as Provider;
const format = (process.env.FORMAT ?? "anthropic") as "anthropic" | "openai";
const dryRun = process.argv.includes("--dry-run");

const CONFIG = {
  anthropic: {
    baseUrl: process.env.ANTHROPIC_BASE_URL ?? "https://api.anthropic.com", // SDK 관례: /v1 제외
    key: process.env.ANTHROPIC_API_KEY,
    model: process.env.ANTHROPIC_MODEL ?? "claude-sonnet-5-5",
  },
  hetzner: {
    baseUrl: process.env.HETZNER_BASE_URL ?? "https://inference.hetzner.com", // /v1 제외
    key: process.env.HETZNER_API_KEY,
    model: process.env.HETZNER_MODEL ?? "<set HETZNER_MODEL from GET /v1/models>",
  },
}[provider];

if (provider === "anthropic" && format === "openai") {
  throw new Error("이 데모에서 FORMAT=openai는 PROVIDER=hetzner(또는 다른 OpenAI 호환 호스트)에서만 쓴다");
}

const QUESTION = "웹 프론트엔드 개발자에게 'zero data retention' 추론 API가 왜 중요한지 두 문장으로 설명해줘.";

function buildRequest() {
  if (format === "anthropic") {
    // Anthropic Messages 형식 — Anthropic과 Hetzner 둘 다 같은 바디를 받는다(호환 범위 내에서)
    const body: Record<string, unknown> = {
      model: CONFIG.model,
      max_tokens: 2048, // reasoning 토큰까지 포함되므로 넉넉히
      messages: [{ role: "user", content: QUESTION }],
    };
    if (provider === "hetzner") body.output_config = { effort: process.env.HETZNER_EFFORT ?? "low" };
    return {
      url: `${CONFIG.baseUrl.replace(/\/$/, "")}/v1/messages`,
      headers: {
        "content-type": "application/json",
        "anthropic-version": "2023-06-01",
        // Anthropic 공식은 x-api-key만. 호환 호스트는 Bearer를 받는 경우가 많아 hetzner에서만 둘 다 보낸다
        "x-api-key": CONFIG.key ?? "",
        ...(provider === "hetzner" ? { authorization: `Bearer ${CONFIG.key ?? ""}` } : {}),
      } as Record<string, string>,
      body,
    };
  }
  return {
    url: `${CONFIG.baseUrl.replace(/\/$/, "")}/v1/chat/completions`,
    headers: { "content-type": "application/json", authorization: `Bearer ${CONFIG.key ?? ""}` },
    body: { model: CONFIG.model, max_tokens: 2048, messages: [{ role: "user", content: QUESTION }] },
  };
}

function extractText(json: any): string {
  if (Array.isArray(json?.content)) return json.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("");
  return json?.choices?.[0]?.message?.content ?? "";
}

const req = buildRequest();
const redacted = Object.fromEntries(
  Object.entries(req.headers as Record<string, string>).map(([k, v]) => [k, /key|authorization/i.test(k) ? "***" : v]),
);
console.log(`provider=${provider} format=${format}\nPOST ${req.url}`);
console.log("headers:", JSON.stringify(redacted));
console.log("body:", JSON.stringify(req.body, null, 2));

if (dryRun) process.exit(0);
if (!CONFIG.key) throw new Error(`${provider === "anthropic" ? "ANTHROPIC_API_KEY" : "HETZNER_API_KEY"}가 없습니다 (.env). 키 없이 보려면 --dry-run`);

const t0 = Date.now();
const res = await fetch(req.url, { method: "POST", headers: req.headers, body: JSON.stringify(req.body) });
const json: any = await res.json().catch(() => ({}));
const ms = Date.now() - t0;
console.log(`\nstatus ${res.status} · ${ms}ms`);
if (!res.ok) {
  console.log(JSON.stringify(json).slice(0, 500));
  process.exit(1);
}
const text = extractText(json);
console.log(text || "(텍스트 없음 — reasoning에 max_tokens를 다 썼는지 usage를 확인)");
console.log("usage:", JSON.stringify(json.usage ?? {}));
