// Cloudflare "Search for Agents"(2026-11-25) 흐름을 의존성 없이 재현하는 데모.
//  1) 로컬 서버: 모든 HTML <head>에 agent:* 메타 태그를 넣고, /.well-known/search 에서
//     Markdown 검색 결과("Search results for ...", 경로 + 점수 + 본문 앞부분)를 돌려준다.
//     GET ?q= 와 QUERY 메서드(text/plain 또는 JSON {"q": ...} 본문)를 모두 받는다.
//  2) 에이전트 쪽 클라이언트: 페이지 HTML에서 agent:endpoint 를 찾아 그 주소로 검색한다.
//
// 실행
//   pnpm example researches/2026-12-01/02-search-for-agents/demo.ts                 # 로컬 서버 + 클라이언트
//   pnpm example researches/2026-12-01/02-search-for-agents/demo.ts --url https://blog.cloudflare.com --q "workers ai"
//     → 실제 Search for Agents가 켜진 사이트에 클라이언트만 실행 (메타 태그가 없으면 /.well-known/search로 추정)
//
// ⚠️ 응답 Markdown의 정확한 서식·필드는 Cloudflare 공식 문서에 스키마가 없어 보도 내용을 바탕으로 흉내 낸 것.
// 출처: https://blog.cloudflare.com/search-for-agents/ (2026-11-25), 보도 요약 https://ppc.land/cloudflare-lets-websites-switch-on-a-search-box-built-for-ai-agents/
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";

// ---------- 1) 사이트 쪽: 아주 작은 문서 코퍼스 + 키워드 점수 검색 ----------
const DOCS: Record<string, { title: string; body: string }> = {
  "/blog/ai-sdk-7-tool-search": {
    title: "AI SDK 7 Tool Search",
    body: "toolSearch lets the model find deferred tools on demand. Always set stopWhen, otherwise the found tool never runs.",
  },
  "/blog/skills-over-mcp": {
    title: "Skills over MCP",
    body: "MCP servers can host skills. skills/list returns metadata only; resources/read returns the SKILL.md body after approval.",
  },
  "/blog/model-retirement": {
    title: "Claude model retirement checklist",
    body: "Use the Models API lifecycle and retires_at fields to fail CI before a model you depend on is retired.",
  },
};

function search(q: string, limit = 10) {
  const terms = q.toLowerCase().split(/\W+/).filter(Boolean);
  return Object.entries(DOCS)
    .map(([path, d]) => {
      const text = `${d.title} ${d.body}`.toLowerCase();
      const hits = terms.filter((t) => text.includes(t)).length;
      return { path, d, score: terms.length ? hits / terms.length : 0 };
    })
    .filter((r) => r.score >= 0.4) // Cloudflare 기본 match threshold 0.4를 흉내
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

function toMarkdown(q: string) {
  const rows = search(q);
  const lines = [`# Search results for "${q}"`, ""];
  if (rows.length === 0) lines.push("_No results._");
  for (const r of rows) lines.push(`## ${r.path} (score: ${r.score.toFixed(3)})`, "", r.d.body.slice(0, 200), "");
  return lines.join("\n"); // 생성된 '답변'이 아니라 검색된 구절만 돌려준다
}

const readBody = (req: IncomingMessage) =>
  new Promise<string>((ok) => {
    let s = "";
    req.on("data", (c) => (s += c)).on("end", () => ok(s));
  });

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  if (url.pathname === "/.well-known/search") {
    let q = url.searchParams.get("q") ?? "";
    if (req.method === "QUERY") {
      // RFC 10008 QUERY: 본문에 질의를 싣는다 (평문 또는 JSON {"q": ...})
      const raw = await readBody(req);
      q = (req.headers["content-type"] ?? "").includes("json") ? (JSON.parse(raw).q ?? "") : raw.trim();
    }
    res.writeHead(200, { "content-type": "text/markdown; charset=utf-8" }).end(toMarkdown(q));
    return;
  }
  const origin = `http://${req.headers.host}`;
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(`<!doctype html><html><head>
<meta name="agent:instructions" content="Search this site instead of crawling it. Results are Markdown passages, not answers.">
<meta name="agent:endpoint" content="${origin}/.well-known/search?q={query}">
<meta name="agent:method" content="GET">
<meta name="agent:documentation" content="https://developers.cloudflare.com/ai-search/">
<title>demo</title></head><body><h1>Demo site</h1></body></html>`);
});

// ---------- 2) 에이전트 쪽: 메타 태그로 엔드포인트를 발견하고 검색 ----------
async function discover(siteUrl: string) {
  const html = await (await fetch(siteUrl, { headers: { accept: "text/html" } })).text();
  const meta = (name: string) =>
    html.match(new RegExp(`<meta[^>]+name=["']${name}["'][^>]+content=["']([^"']+)["']`, "i"))?.[1] ??
    html.match(new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+name=["']${name}["']`, "i"))?.[1];
  const endpoint = meta("agent:endpoint");
  return {
    endpoint: endpoint ?? `${new URL(siteUrl).origin}/.well-known/search?q={query}`,
    discovered: Boolean(endpoint),
    instructions: meta("agent:instructions"),
  };
}

async function agentSearch(siteUrl: string, q: string) {
  const d = await discover(siteUrl);
  console.log(`endpoint: ${d.endpoint} ${d.discovered ? "(메타 태그로 발견)" : "(메타 태그 없음 → 관례 경로로 추정)"}`);
  if (d.instructions) console.log(`instructions: ${d.instructions}`);
  const res = await fetch(d.endpoint.replace("{query}", encodeURIComponent(q)), { headers: { accept: "text/markdown" } });
  console.log(`status: ${res.status} ${res.headers.get("content-type")}\n`);
  console.log((await res.text()).slice(0, 1500));
}

const args = process.argv.slice(2);
const arg = (k: string) => (args.includes(k) ? args[args.indexOf(k) + 1] : undefined);
const remote = arg("--url");
const q = arg("--q") ?? "model retirement lifecycle";

if (remote) {
  await agentSearch(remote, q);
} else {
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  console.log(`--- GET (메타 태그 발견 → ?q=) ---`);
  await agentSearch(`${base}/`, q);
  console.log(`--- QUERY 메서드 + JSON 본문 ---`);
  const r = await fetch(`${base}/.well-known/search`, {
    method: "QUERY",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ q: "skills mcp" }),
  });
  console.log(await r.text());
  server.close();
}
