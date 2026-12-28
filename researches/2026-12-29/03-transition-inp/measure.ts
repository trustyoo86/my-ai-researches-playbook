// startTransition이 INP를 줄이는 경우와 못 줄이는 경우를 헤드리스 Chromium에서 잰다.
// 합성 페이지 하나의 결과이므로 절대값이 아니라 두 방식의 차이만 본다.
import { build } from "esbuild";
import { chromium } from "playwright";

const RUNS = Number(process.argv[2] ?? 5);
const KEYS = "abcdef";
const { outputFiles } = await build({
  entryPoints: [new URL("./app.jsx", import.meta.url).pathname],
  bundle: true, write: false, minify: true, jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
});
const js = outputFiles[0]!.text;
const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});

type Sample = { inp: number; block: number };
async function sample(kind: string, mode: string): Promise<Sample> {
  const page = await browser.newPage();
  await page.route("http://demo.local/**", (r) =>
    r.request().url().endsWith("/app.js")
      ? r.fulfill({ contentType: "text/javascript", body: js })
      : r.fulfill({ contentType: "text/html", body: '<div id="root"></div><script src="/app.js"></script>' }));
  await page.goto(`http://demo.local/?case=${kind}&mode=${mode}`);
  await page.waitForSelector("li");
  await page.evaluate(() => {
    const w = window as unknown as { inp: number; block: number };
    w.inp = w.block = 0;
    new PerformanceObserver((l) => {
      for (const e of l.getEntries() as (PerformanceEntry & { interactionId: number })[])
        if (e.interactionId) w.inp = Math.max(w.inp, e.duration);
    }).observe({ type: "event", durationThreshold: 16 } as PerformanceObserverInit);
    // 메인 스레드를 한 번에 가장 오래 막은 시간. 커밋이 끝난 뒤 키를 안 치면 INP에는 안 잡힌다
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) w.block = Math.max(w.block, Math.round(e.duration));
    }).observe({ type: "longtask" });
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await page.focus("input");
  for (const k of KEYS) {
    // 앞 키의 처리를 기다리지 않고 120ms마다 친다
    void page.keyboard.press(k).catch(() => {});
    await new Promise((ok) => setTimeout(ok, 120));
  }
  await page.waitForFunction((n) => document.querySelector("li")?.textContent?.includes(n), KEYS, { timeout: 60_000 });
  await page.waitForTimeout(300);
  const result = await page.evaluate(() => {
    const { inp, block } = window as unknown as Sample;
    return { inp, block };
  });
  await page.close();
  return result; // 상호작용이 50번보다 적으면 INP는 가장 느린 상호작용과 같다
}
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;

const table: Record<string, Record<string, string>> = {};
for (const [kind, label] of [["render", "렌더 계산이 무거움"], ["dom", "DOM이 많음"], ["dom-capped", "DOM 200행으로 제한"]] as const) {
  table[label] = {};
  for (const mode of ["urgent", "transition"]) {
    const xs: Sample[] = [];
    for (let i = 0; i < RUNS; i++) xs.push(await sample(kind, mode));
    const show = (v: number[]) => `${median(v)} (${Math.min(...v)}~${Math.max(...v)})`;
    table[label]![`${mode} INP`] = show(xs.map((x) => x.inp));
    table[label]![`${mode} 최장 차단`] = show(xs.map((x) => x.block));
  }
}
console.log(`Chromium ${browser.version()}, CPU 4배 감속, ${RUNS}회 중앙값 (최소~최대), 단위 ms`);
console.table(table);
await browser.close();
