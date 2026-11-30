// Claude Code Code Mode의 $ / edit() 패턴을 node:child_process + node:fs로 모사한다.
// ⚠️ 실제 Code Mode 런타임이 아니다 — "코드 한 덩어리로 여러 툴 호출을 오케스트레이션하고
//    최종 결과만 꺼낸다"는 아이디어를 로컬에서 먼저 체감하기 위한 실습 코드.
// 실제 Code Mode: CLAUDE_CODE_EXPERIMENTAL_CODE_MODE=1 claude  (v2.1.323+)
// 출처: https://code.claude.com/docs/en/code-mode
import { execSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

// 작업 파일은 out/ 아래에서만 만든다 (gitignore됨)
const OUT = fileURLToPath(new URL("./out/", import.meta.url));
mkdirSync(OUT, { recursive: true });
process.chdir(OUT);

function $(cmd: string) {
  return {
    text: () => execSync(cmd, { encoding: "utf-8" }),
    nothrow: () => {
      try {
        return { ok: true, text: () => execSync(cmd, { encoding: "utf-8" }) };
      } catch (e) {
        return { ok: false, text: () => (e as Error).message };
      }
    },
  };
}

function edit(file: string, oldStr: string, newStr: string) {
  const content = readFileSync(file, "utf-8");
  if (!content.includes(oldStr)) throw new Error(`"${oldStr}"를 ${file}에서 찾지 못함`);
  writeFileSync(file, content.replace(oldStr, newStr));
}

// --- 실제 작업: retryPolicy 설정을 찾아 maxAttempts를 바꾸고 결과만 꺼낸다 ---
writeFileSync("retryPolicy.config.json", JSON.stringify({ maxAttempts: 3 }, null, 2));

const files = $(`grep -l "maxAttempts" retryPolicy.config.json`).text();
const target = files.trim().split("\n")[0];
edit(target, '"maxAttempts": 3', '"maxAttempts": 5');

const check = $(`cat ${target}`).nothrow();
// Code Mode의 마지막 표현식처럼 "Claude가 읽어야 할 것만" 반환하는 요약
console.log(JSON.stringify({ edited: target, ok: check.ok, content: JSON.parse(check.text()) }, null, 2));
