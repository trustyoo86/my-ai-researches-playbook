// 같은 화면을 Motion 14.14.0과 15.1.0으로 빌드해 실제 Chromium에서 비교한다.
import { mkdirSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { chromium } from "playwright";
import { build } from "vite";

const root = import.meta.dirname;
const LAYOUT_CHUNK_DELAY = 1_500;
const browser = await chromium.launch();

async function check(version: "motion14" | "motion15", entry = "react") {
  const outDir = `${root}/out/${version}-${entry}`;
  mkdirSync(outDir, { recursive: true });
  const built = await build({
    root,
    logLevel: "error",
    resolve: { alias: { "motion/react": `${version}/${entry}` } },
    build: { outDir, emptyOutDir: true, modulePreload: false, rolldownOptions: { input: `${root}/app.jsx`, output: { entryFileNames: "app.js", chunkFileNames: "[name]-[hash].js" } } },
  });
  const chunks = new Map(
    (built as { output: { type: string; fileName: string; code?: string; imports?: string[] }[] }).output
      .filter((file) => file.type === "chunk")
      .map((file) => [file.fileName, file]),
  );
  // app.js가 정적으로 가져오는 파일만 첫 로딩으로 센다.
  const initial = new Set<string>();
  const visit = (name: string) => {
    if (initial.has(name) || !chunks.has(name)) return;
    initial.add(name);
    chunks.get(name)!.imports!.forEach(visit);
  };
  visit("app.js");
  const kb = (names: Iterable<string>) =>
    ([...names].reduce((sum, name) => sum + gzipSync(chunks.get(name)!.code!).length, 0) / 1000).toFixed(1);
  const later = [...chunks.keys()].filter((name) => !initial.has(name));

  async function open(useLayout: boolean, delay: number) {
    const page = await browser.newPage();
    await page.route("http://demo.test/**", async (route) => {
      const name = new URL(route.request().url()).pathname.slice(1);
      if (!name) return route.fulfill({ contentType: "text/html", body: `<div id=root></div><script>window.useLayout=${useLayout}</script><script type=module src=/app.js></script>` });
      if (!chunks.has(name)) return route.fulfill({ status: 404 });
      if (!initial.has(name)) await new Promise((resolve) => setTimeout(resolve, delay));
      await route.fulfill({ contentType: "text/javascript", body: chunks.get(name)!.code });
    });
    await page.goto("http://demo.test/");
    await page.waitForSelector("#dot");
    return page;
  }

  const page = await open(false, 0);
  await page.waitForTimeout(400);
  const svg = await page.evaluate(() => {
    const dot = document.querySelector("#dot")!;
    return { attribute: dot.getAttribute("r"), computed: getComputedStyle(dot).r, fill: getComputedStyle(dot).fill };
  });
  await page.click("#close");
  await page.waitForTimeout(100);
  const exit = await page.evaluate(() => {
    const button = document.querySelector<HTMLButtonElement>("#save")!;
    button.focus();
    return { inert: !!button.closest("[inert]"), focused: document.activeElement === button };
  });
  const spot = await page.locator("#save").boundingBox();
  await page.mouse.click(spot!.x + 5, spot!.y + 5);
  const clicks = await page.evaluate(() => (window as unknown as { saves?: number }).saves ?? 0);
  await page.close();

  // layout 이동을 시작하고 0.3초 뒤 위치를 본다. 0~550 사이면 움직이는 중이다.
  async function layoutAfter(delay: number, wait: number) {
    const page = await open(true, delay);
    await page.waitForTimeout(wait);
    await page.click("#move");
    await page.waitForTimeout(300);
    const x = await page.evaluate(() => document.querySelector("#box")!.getBoundingClientRect().x - 8);
    await page.close();
    return x > 540 ? `바로 점프 (x=${Math.round(x)})` : `움직이는 중 (x=${Math.round(x)})`;
  }

  console.log(`\n${version}/${entry}`);
  console.log(`  첫 로딩 JS(gzip): ${kb(initial)}KB, 나중에 받는 JS: ${kb(later)}KB`);
  console.log(`  circle r: getAttribute=${svg.attribute}, getComputedStyle=${svg.computed}, 보이는 색=${svg.fill}`);
  console.log(`  사라지는 창: inert=${exit.inert}, 버튼 포커스=${exit.focused}, 클릭 횟수=${clicks}`);
  console.log(`  layout 이동: 코드가 온 뒤 ${await layoutAfter(0, 500)}, 코드가 늦을 때 ${await layoutAfter(LAYOUT_CHUNK_DELAY, 100)}`);
}

await check("motion14");
await check("motion15");
await check("motion15", "react-sync");
await browser.close();
