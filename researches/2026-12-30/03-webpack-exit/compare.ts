// 같은 앱을 webpack과 Turbopack으로 빌드해 렌더링된 HTML을 비교한다. 약 15초.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";

const dir = import.meta.dirname;
const next = path.join(dir, "node_modules/next/dist/bin/next");

function build(mode: string, flag?: string) {
  rmSync(path.join(dir, ".next"), { recursive: true, force: true });
  const run = spawnSync(process.execPath, [next, "build", ...(flag ? [flag] : [])], {
    cwd: dir,
    env: { ...process.env, MODE: mode, NEXT_TELEMETRY_DISABLED: "1" },
    encoding: "utf8",
  });
  const page = path.join(dir, ".next/server/app/index.html");
  if (run.status !== 0 || !existsSync(page)) {
    return { ok: false as const, error: `${run.stdout}${run.stderr}`.match(/ERROR: (.*)/)?.[1] ?? "빌드 실패" };
  }
  const json = readFileSync(page, "utf8").match(/<pre id="out">(.*?)<\/pre>/)![1]!.replaceAll("&quot;", '"');
  return { ok: true as const, out: JSON.parse(json) as { alias: string; text: string; version: string } };
}

const show = (label: string, r: ReturnType<typeof build>) => console.log(`${label}\n  ${r.ok ? JSON.stringify(r.out) : `실패: ${r.error}`}`);

const before = build("webpack", "--webpack");
show("[1] webpack 설정 + --webpack", before);
const noFlag = build("webpack");
show("[2] 플래그만 뺌", noFlag);
const mistake = build("mistake");
show("[3] 옮겼지만 JSON.stringify를 남김 (빌드는 성공)", mistake);
const after = build("turbopack");
show("[4] 제대로 옮김", after);
rmSync(path.join(dir, ".next"), { recursive: true, force: true });

assert.ok(before.ok && !noFlag.ok && mistake.ok && after.ok);
assert.deepEqual(after.out, before.out);
assert.notEqual(mistake.out.version, before.out.version);
console.log("\n확인: [4]는 [1]과 결과가 같고, [3]은 오류 없이 값이 달라졌다.");
