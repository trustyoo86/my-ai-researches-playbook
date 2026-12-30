// 같은 앱 코드를 Hono 4와 5에서 돌려 달라지는 동작을 비교한다.
import * as v4 from "hono4";
import * as c4 from "hono4/cookie";
import * as v5 from "hono5";
import * as c5 from "hono5/cookie";
import { readSigned } from "./legacy-cookie";

const secret = "demo-secret";
type Row = [string, string, string];
const rows: Row[] = [];

async function call(run: () => Response | Promise<Response>) {
  try {
    const r = await run();
    return `${r.status} ${JSON.stringify(await r.text())}`;
  } catch (e) {
    return `앱 밖으로 던짐: ${e instanceof Error ? e.message : JSON.stringify(e)}`;
  }
}

async function compare(name: string, build: (H: any) => any, path: string) {
  const out: string[] = [];
  for (const H of [v4.Hono, v5.Hono]) out.push(await call(() => build(H).request(path)));
  rows.push([name, out[0], out[1]]);
}

const err = console.error;
console.error = () => {}; // 기본 onError의 로그를 숨긴다

await compare("c.json(undefined)", (H) => new H().get("/", (c: any) => c.json(undefined)), "/");
await compare(
  'throw "문자열"',
  (H) => new H().get("/", () => { throw "재고 없음"; }).onError((e: Error, c: any) => c.text(`onError: ${e.message}`, 500)),
  "/",
);
await compare(
  "/files/*/:name? 에 /files/a/b/c",
  (H) => new H().get("/files/*/:name?", (c: any) => c.text("match")),
  "/files/a/b/c",
);
await compare(
  "위 경로가 등록된 앱의 /health",
  (H) => new H().get("/files/*/:name?", (c: any) => c.text("match")).get("/health", (c: any) => c.text("ok")),
  "/health",
);
await compare("/x*/y 에 /xz/y", (H) => new H().get("/x*/y", (c: any) => c.text("match")), "/xz/y");
await compare(
  "c.req.routePath",
  (H) => new H().get("/users/:id", (c: any) => c.text(String(c.req.routePath))),
  "/users/7",
);
console.error = err;

for (const [name, a, b] of rows) console.log(`${a === b ? "같음" : "다름"} | ${name}\n   v4 ${a}\n   v5 ${b}`);

// --- 서명 쿠키 ---
const issue4 = new v4.Hono().get("/", async (c) => {
  await c4.setSignedCookie(c, "session", "user-42", secret);
  await c4.setSignedCookie(c, "theme", "user-1", secret); // 사용자가 값을 고를 수 있는 쿠키
  return c.text("ok");
});
const pairs = (await issue4.request("/")).headers.getSetCookie().map((s) => s.split(";")[0]);
const [session, theme] = pairs;
const swapped = theme.replace(/^theme=/, "session=");

const read4 = new v4.Hono().get("/", async (c) => c.text(String(await c4.getSignedCookie(c, secret, "session"))));
const read5 = new v5.Hono().get("/", async (c) => c.text(String(await c5.getSignedCookie(c, secret, "session"))));
const bridge = new v5.Hono().get("/", async (c) => c.text(String(await readSigned(c, secret, "session"))));
const get = async (app: { request: Function }, cookie: string) =>
  (await app.request("/", { headers: { cookie } })) as Response;

const r4 = await (await get(read4, session)).text();
const r5 = await (await get(read5, session)).text();
const s4 = await (await get(read4, swapped)).text();
console.log("\n서명 쿠키");
console.log("   v4 쿠키를 v4가 읽음:", r4);
console.log("   v4 쿠키를 v5가 읽음:", r5, "← 로그인이 풀린다");
console.log("   theme 쿠키를 session으로 바꿔 v4에 보냄:", s4, "← 서명이 통과한다");

const res = await get(bridge, session);
const bridged = await res.text();
const reissued = res.headers.getSetCookie()[0]?.split(";")[0] ?? "";
const after = await (await get(read5, reissued)).text();
console.log("   전환용 함수로 읽음:", bridged, "→ 새로 받은 쿠키를 v5가 읽음:", after);
const bridgedSwap = await (await get(bridge, swapped)).text();
console.log("   전환용 함수에 바꿔치기 쿠키:", bridgedSwap, "← v4 서명을 받는 동안은 위험이 남는다");
const tampered = await (await get(bridge, session.replace("user-42", "user-43"))).text();
console.log("   전환용 함수에 고친 쿠키:", tampered);

const ok =
  r4 === "user-42" && r5 === "false" && s4 === "user-1" && bridged === "user-42" && after === "user-42" && tampered === "false";
console.log("\n쿠키 결과가 기대대로:", ok);
if (!ok) process.exitCode = 1;
