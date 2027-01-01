// Chromium을 WebMCP 플래그로 띄우고, 에이전트처럼 페이지의 도구를 찾아 실행한다.
import { readFileSync } from "node:fs";
import { chromium, type Page } from "playwright";

const html = readFileSync(new URL("./index.html", import.meta.url), "utf8");

async function open(args: string[]) {
  const browser = await chromium.launch({ args });
  const page = await browser.newPage();
  await page.route("https://shop.test/**", (route) => route.fulfill({ contentType: "text/html", body: html }));
  await page.goto("https://shop.test/");
  await page.waitForSelector("body[data-ready]");
  return { browser, page };
}

const call = (page: Page, name: string, input: unknown, cancelAfter?: number) =>
  page.evaluate(
    async ({ name, input, cancelAfter }) => {
      const context = (document as any).modelContext;
      const tool = (await context.getTools()).find((t: any) => t.name === name);
      if (!tool) return "도구 없음";
      const signal = cancelAfter ? AbortSignal.timeout(cancelAfter) : undefined;
      return context.executeTool(tool, input, { signal }).then(
        (output: string) => output,
        (error: Error) => `오류 ${error.name}: ${error.message}`,
      );
    },
    { name, input, cancelAfter },
  );

const { browser, page } = await open(["--enable-experimental-web-platform-features"]);
console.log(`Chromium ${browser.version()}`);

console.log("\n1) API 위치와 도구 목록");
console.log(
  await page.evaluate(async () => {
    const context = (document as any).modelContext;
    const tools = await context.getTools();
    return {
      "document.modelContext": typeof context,
      "navigator.modelContext": typeof (navigator as any).modelContext,
      tools: tools.map((t: any) => `${t.name}${t.annotations?.consequentialHint ? " (중요)" : ""}`).join(", "),
      "JSON.stringify(tool)": JSON.stringify(tools[0]),
    };
  }),
);

console.log("\n2) 스키마에 맞지 않는 입력");
const bad = { bookId: 7, count: -3 };
console.log("  검사 없는 도구:", await call(page, "add_unchecked", bad));
console.log("  예외를 던지는 도구:", await call(page, "add_throwing", bad));
console.log("  이유를 돌려주는 도구:", await call(page, "add_to_cart", bad));
console.log("  올바른 입력:", await call(page, "add_to_cart", { bookId: "b_1", count: 2 }));

console.log("\n3) 주문은 사람이 확인");
const order = call(page, "checkout", {});
await page.click("#yes");
console.log("  확인 누름:", await order);
console.log("  에이전트가 0.3초 뒤 취소:", await call(page, "checkout", {}, 300));
console.log("  확인 창이 남아 있나:", await page.evaluate(() => document.querySelector("dialog")!.open));

console.log("\n4) 같은 이름 등록과 화면 떠나기");
console.log(
  "  중복 등록:",
  await page.evaluate(() =>
    (document as any).modelContext.registerTool({ name: "checkout", description: "중복", execute() { return 1; } }).then(
      () => "성공",
      (error: Error) => `${error.name}: ${error.message}`,
    ),
  ),
);
await page.evaluate(() => (window as any).leaveCart());
console.log("  떠난 뒤:", await call(page, "checkout", {}));
await browser.close();

console.log("\n5) WebMCP가 꺼진 브라우저");
const off = await open([]);
console.log("  페이지는 그대로 동작:", await off.page.textContent("h1"));
await off.browser.close();
