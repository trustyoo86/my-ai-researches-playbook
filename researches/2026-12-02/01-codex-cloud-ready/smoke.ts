// 서버가 떠 있는지, 화면에 핵심 요소가 있는지를 확인하는 스모크 테스트. 브라우저 없이도 돈다.
// 에이전트(Codex Cloud)든 CI든 "브라우저로 보기 전에" 이걸 먼저 통과시키게 한다.
// 실행: pnpm example researches/2026-12-02/01-codex-cloud-ready/smoke.ts [--spawn]
//   --spawn : server.ts를 직접 띄우고 검사 후 종료 (서버를 따로 안 띄웠을 때)
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const PORT = Number(process.env.PORT ?? 4173);
const BASE = `http://127.0.0.1:${PORT}`;
const spawnServer = process.argv.includes("--spawn");

async function waitHealthy(timeoutMs = 10_000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      const r = await fetch(`${BASE}/healthz`);
      if (r.ok) return (await r.json()) as { ok: boolean };
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`서버가 ${timeoutMs}ms 안에 ${BASE}/healthz 에 응답하지 않음`);
}

let child: ReturnType<typeof spawn> | undefined;
if (spawnServer) {
  const serverPath = fileURLToPath(new URL("./server.ts", import.meta.url));
  child = spawn(process.execPath, ["--import", "tsx", serverPath], { stdio: "inherit", env: { ...process.env, PORT: String(PORT) } });
}

const checks: [string, boolean][] = [];
try {
  const h = await waitHealthy();
  checks.push(["GET /healthz ok", h.ok === true]);
  const html = await (await fetch(`${BASE}/`)).text();
  checks.push(["버튼(#inc) 존재", html.includes('id="inc"')]);
  checks.push(["출력(#out) 초기값 'count: 0'", html.includes("count: 0")]);
  checks.push(["viewport meta (모바일 폭 확인용)", html.includes('name="viewport"')]);
  const nf = await fetch(`${BASE}/nope`);
  checks.push(["없는 경로는 404", nf.status === 404]);
} catch (e) {
  checks.push([(e as Error).message, false]);
} finally {
  child?.kill("SIGTERM");
}

for (const [name, ok] of checks) console.log(`${ok ? "✅" : "❌"} ${name}`);
process.exit(checks.every(([, ok]) => ok) ? 0 : 1);
