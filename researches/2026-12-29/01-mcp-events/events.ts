// MCP Events(SEP-3415) 체험: 배포 알림을 push로 받다가 끊긴 뒤 이어 받고, webhook으로도 받는다.
// 외부 네트워크와 LLM을 쓰지 않는다. webhook만 로컬 포트를 연다.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { EventsClientExtension } from "@modelcontextprotocol/client/ext/events";
import { createMcpHandler, McpServer, type ServerContext } from "@modelcontextprotocol/server";
import { EventsExtension } from "@modelcontextprotocol/server/ext/events";
import { nodeWebhookSender } from "@modelcontextprotocol/server/ext/events/node";
import * as z from "zod/v4";

// ── webhook 수신 서버 (실제로는 https 주소) ─────────────────────────
let handleWebhook: (req: Request) => Promise<Response> = async () => new Response(null, { status: 503 });
let subscriptionId = "";
const receiver = createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const headers = Object.entries(req.headers).map(([k, v]) => [k, String(v)] as [string, string]);
  // 서명은 원본 바이트로 검증하므로 본문을 JSON으로 바꾸지 않고 그대로 넘긴다
  const out = await handleWebhook(new Request(hookUrl, { method: "POST", headers, body: Buffer.concat(chunks) }));
  subscriptionId ||= String(req.headers["x-mcp-subscription-id"] ?? ""); // 첫 요청은 주소 확인(verification)이다
  res.writeHead(out.status, Object.fromEntries(out.headers)).end(Buffer.from(await out.arrayBuffer()));
});
await new Promise<void>((ok) => receiver.listen(0, "127.0.0.1", ok));
const origin = `http://127.0.0.1:${(receiver.address() as AddressInfo).port}`;
const hookUrl = `${origin}/mcp/events`;

// ── MCP 서버 ────────────────────────────────────────────────────────
type Deploy = { id: string; at: string; project: string; status: "ready" | "error" };
const log: Deploy[] = []; // 실제로는 DB. 커서는 이 로그에서의 위치다
const deploy = (id: string, project: string, status: Deploy["status"]) =>
  log.push({ id, at: new Date().toISOString(), project, status });

const events = new EventsExtension({
  checkIntervalMs: 200,
  webhookTtlMs: 60_000,
  webhookSender: nodeWebhookSender(),
  trustedOrigins: [origin], // 개발 전용. 운영에서는 https와 공개 주소만 허용된다
  getPrincipal: (ctx: ServerContext) => (ctx.http?.authInfo?.extra?.sub as string | undefined) ?? null,
});
events.registerEvent("deploy.finished", {
  description: "배포가 끝났다",
  inputSchema: z.object({ project: z.string() }),
  payloadSchema: z.object({ status: z.enum(["ready", "error"]) }),
  check: (ctx, { project }, cursor) => {
    if (cursor === null) return { events: [], cursor: String(log.length) }; // 지금부터 구독
    const from = Number(cursor);
    const to = Math.min(log.length, from + (ctx.maxEvents ?? 100));
    return {
      events: log.slice(from, to).filter((d) => d.project === project)
        .map((d) => ({ eventId: d.id, timestamp: d.at, data: { status: d.status } })),
      cursor: String(to),
      hasMore: to < log.length,
    };
  },
});
const handler = createMcpHandler(() => new McpServer({ name: "deploys", version: "1.0.0" }, { extensions: [events] }));

async function connect(ext: EventsClientExtension, user?: string) {
  const client = new Client({ name: "demo", version: "1.0.0" }, { versionNegotiation: { mode: "auto" }, extensions: [ext] });
  await client.connect(new StreamableHTTPClientTransport(new URL("http://mcp.local/mcp"), {
    // 포트를 열지 않고 핸들러를 바로 부른다. 실제 서버는 토큰을 검증한 뒤 authInfo를 넣는다
    fetch: (url, init) => handler.fetch(new Request(url, init), {
      authInfo: user ? { token: "demo", clientId: "demo", scopes: [], extra: { sub: user } } : undefined,
    }),
  }));
  return client;
}

// ── 1. push로 받다가 끊고, 저장한 커서에서 이어 받기 ────────────────
const pushExt = new EventsClientExtension();
const c1 = await connect(pushExt);
const sub = await pushExt.subscribe({ name: "deploy.finished", arguments: { project: "web" } });
console.log(`1. 구독 방식: ${sub.deliveryMode}`);
deploy("dpl_1", "web", "ready");
let saved = sub.cursor;
const handled = new Set<string>();
for await (const e of sub) {
  handled.add(e.eventId);
  console.log(`   받음 ${e.eventId} ${JSON.stringify(e.data)}`);
  saved = sub.cursor;
  break; // 여기서 앱이 꺼졌다고 치자
}
await c1.close();

deploy("dpl_2", "docs", "ready"); // 다른 프로젝트라 오지 않아야 한다
deploy("dpl_3", "web", "error"); // 꺼져 있는 동안 생긴 이벤트

const resumeExt = new EventsClientExtension();
const c2 = await connect(resumeExt);
const resumed = await resumeExt.subscribe({
  name: "deploy.finished", arguments: { project: "web" }, cursor: saved,
  onGap: () => console.log("   빠진 이벤트가 있을 수 있음: 전체 상태를 다시 읽는다"),
});
const seen: string[] = [];
for await (const e of resumed) {
  seen.push(e.eventId);
  const repeat = handled.has(e.eventId);
  console.log(`   재접속 후 ${e.eventId}${repeat ? " (이미 처리함, 건너뜀)" : ` ${JSON.stringify(e.data)}`}`);
  handled.add(e.eventId);
  if (e.eventId === "dpl_3") break;
}
assert.deepEqual(seen, ["dpl_1", "dpl_3"]);
await c2.close();

// ── 2. webhook: 로그인한 사용자에게만 열린다 ─────────────────────────
const modes = async (user?: string) => {
  const ext = new EventsClientExtension();
  const c = await connect(ext, user);
  const list = await ext.list();
  await c.close();
  return JSON.stringify(list.events[0]!.delivery);
};
console.log(`2. 익명에게 보이는 방식: ${await modes()} / 로그인: ${await modes("user_1")}`);

const hookExt = new EventsClientExtension({ webhook: { url: hookUrl } });
handleWebhook = hookExt.createWebhookHandler();
const c3 = await connect(hookExt, "user_1");
const hooked = await hookExt.subscribe({ name: "deploy.finished", arguments: { project: "web" } });
console.log(`   구독 방식: ${hooked.deliveryMode}`);
assert.equal(hooked.deliveryMode, "webhook");

// 구독 id를 알아도 서명이 틀리면 앱까지 오지 않는다
assert.ok(subscriptionId);
const forged = await fetch(hookUrl, {
  method: "POST",
  headers: {
    "content-type": "application/json", "webhook-id": "msg_x", "X-MCP-Subscription-Id": subscriptionId,
    "webhook-timestamp": String(Math.floor(Date.now() / 1000)), "webhook-signature": "v1,AAAA",
  },
  body: JSON.stringify({ eventId: "fake", name: "deploy.finished", data: { status: "ready" } }),
});
console.log(`   위조 요청 응답: ${forged.status}`);
assert.ok(!forged.ok);

deploy("dpl_4", "web", "ready");
for await (const e of hooked) {
  console.log(`   webhook으로 받음 ${e.eventId}`);
  assert.equal(e.eventId, "dpl_4");
  break;
}
await c3.close();
receiver.close();
process.exit(0);
