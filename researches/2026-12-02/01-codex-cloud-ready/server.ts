// Codex Cloud의 브라우저·데스크톱 사용(2026-11-30)을 시험하기 위한 최소 웹앱. 의존성 없음.
// - 0.0.0.0 에 바인딩: 클라우드 VM 안의 브라우저·프리뷰 링크·SSH 포트포워딩 어디서든 닿도록
// - /healthz: smoke.ts와 에이전트가 "서버가 떴는지"를 확인하는 고정 엔드포인트
// - 카운터 UI: 에이전트가 브라우저로 클릭해 결과를 눈으로 확인할 수 있는 최소 상호작용
// 실행: pnpm example researches/2026-12-02/01-codex-cloud-ready/server.ts   (PORT 기본 4173)
import { createServer } from "node:http";

const PORT = Number(process.env.PORT ?? 4173);

const HTML = `<!doctype html>
<html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>codex-cloud-ready</title>
<style>
  body { font-family: system-ui, sans-serif; display: grid; place-items: center; min-height: 100vh; margin: 0; }
  button { font-size: 1.25rem; padding: .75rem 1.5rem; border-radius: 10px; }
  output { display: block; margin-top: 1rem; font-size: 1.5rem; text-align: center; }
</style></head>
<body>
  <main>
    <h1>Codex Cloud smoke app</h1>
    <button id="inc" type="button">+1</button>
    <output id="out" aria-live="polite">count: 0</output>
  </main>
  <script type="module">
    let n = 0;
    const out = document.getElementById("out");
    document.getElementById("inc").addEventListener("click", () => { out.textContent = "count: " + (++n); });
  </script>
</body></html>`;

const server = createServer((req, res) => {
  if (req.url === "/healthz") {
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ ok: true, pid: process.pid }));
    return;
  }
  if (req.url === "/" || req.url === "/index.html") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(HTML);
    return;
  }
  res.writeHead(404).end("not found");
});

server.listen(PORT, "0.0.0.0", () => console.log(`listening on http://0.0.0.0:${PORT} (in a cloud task, localhost = the task VM)`));

// smoke.ts가 서버를 직접 띄울 때 정리할 수 있도록
process.on("SIGTERM", () => server.close(() => process.exit(0)));
