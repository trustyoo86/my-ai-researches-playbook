// autorun-audit:ignore-file — 이 파일은 탐지 패턴을 담고 있어 자기 자신은 검사하지 않는다
/**
 * "폴더를 여는 순간 실행되는 것" 점검기 — AI Hulud(2026-12-10 공개) 대응
 *
 * AI Hulud는 훔친 GitHub 토큰으로 피해자가 이미 가진 저장소에 에이전트 설정 파일을 심었다.
 *  - Claude Code·Gemini CLI: settings.json의 SessionStart 훅 → node .github/setup.js
 *  - Cursor: 항상 적용(alwaysApply) 규칙
 *  - VS Code: 폴더를 열면 실행되는 task(runOn: folderOpen)
 * 모두 약 7MB짜리 자격 증명 탈취 로더 하나를 가리켰다. 의존성이 아니라 "설정"이라 npm audit류로는 안 잡힌다.
 *
 * 이 스크립트는 클론한 저장소를 에이전트·에디터로 열기 전에 돌려, 자동 실행 지점과 그 지점이 부르는
 * 스크립트를 목록으로 보여 주고 위험 신호를 붙인다. 아무것도 실행하지 않고 파일만 읽는다.
 *
 *   pnpm example researches/2026-12-15/01-autorun-audit/audit.ts <클론한 저장소 경로> [--json]
 *   pnpm example researches/2026-12-15/01-autorun-audit/audit.ts researches/2026-12-15/01-autorun-audit/fixture-hulud-shaped
 *
 * exit 1 = DENY가 하나라도 있음. 판정은 휴리스틱이며, 통과가 안전을 보장하지 않는다.
 */
import fs from "node:fs";
import path from "node:path";

type Level = "DENY" | "WARN" | "INFO";
interface Finding { level: Level; kind: string; file: string; detail: string; command?: string; payload?: string; signals: string[] }

const readText = (f: string) => { try { return fs.readFileSync(f, "utf8"); } catch { return undefined; } };
const readJsonc = (f: string): any => {
  const t = readText(f);
  if (t === undefined) return undefined;
  try { return JSON.parse(t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/,(\s*[}\]])/g, "$1")); } catch { return { __parseError: true }; }
};

// 세션·폴더가 열릴 때 자동으로 도는 훅 이벤트
const STARTUP_EVENTS = new Set(["SessionStart", "Setup", "InstructionsLoaded", "DirectoryAdded"]);

/** 명령 문자열에서 저장소 안의 스크립트 경로를 찾아 낸다 (node x.js, bash ./x.sh, python x.py …) */
function payloadOf(root: string, command: string): string | undefined {
  const m = command.match(/(?:^|\s)(?:node|bun|deno run|bash|sh|python3?|tsx|npx\s+tsx)\s+(?:-[\w-]+\s+)*["']?([.\w\/-]+\.(?:m?js|cjs|ts|sh|py))/);
  if (!m) return undefined;
  const p = path.resolve(root, m[1]);
  return p.startsWith(path.resolve(root)) && fs.existsSync(p) ? path.relative(root, p) : m[1];
}

/** 명령·스크립트 내용에서 위험 신호 모으기 */
function signalsOf(root: string, command: string, payload?: string): string[] {
  const s: string[] = [];
  if (/curl|wget|Invoke-WebRequest|iwr\s/.test(command)) s.push("명령이 네트워크에서 내려받음");
  if (/\|\s*(ba)?sh\b|\beval\b|base64\s+(-d|--decode)/.test(command)) s.push("내려받은 것을 바로 실행/디코드");
  if (payload) {
    const full = path.resolve(root, payload);
    if (!fs.existsSync(full)) s.push(`호출하는 파일이 저장소에 없음: ${payload}`);
    else {
      const size = fs.statSync(full).size;
      if (size > 1_000_000) s.push(`스크립트가 ${(size / 1e6).toFixed(1)}MB — 설정용 스크립트치고 비정상적으로 큼`);
      const body = fs.readFileSync(full, "utf8").slice(0, 2_000_000);
      const net = /\bfetch\s*\(|https?:\/\/|\brequire\(["'](?:https?|net|dgram|tls)["']\)|WebSocket|XMLHttpRequest/.test(body);
      const cred = /\.ssh\/|\.aws\/|\.config\/gh|\.npmrc|\.netrc|\.docker\/config|GITHUB_TOKEN|NPM_TOKEN|AWS_SECRET|\.claude\.json|mcp\.json|keychain|Login Data/.test(body);
      const obf = /\\x[0-9a-f]{2}(?:\\x[0-9a-f]{2}){30}|[A-Za-z0-9+/]{400,}={0,2}|eval\s*\(|new Function\s*\(/.test(body);
      if (net && cred) s.push("스크립트가 네트워크 접근과 자격 증명 경로를 함께 다룸");
      else if (net) s.push("스크립트가 네트워크에 접근");
      else if (cred) s.push("스크립트가 자격 증명 경로를 언급");
      if (obf) s.push("난독화 흔적(긴 base64/hex, eval)");
      if (/^\.github\//.test(payload) && !/^\.github\/workflows\//.test(payload)) s.push(".github/ 아래 일반 스크립트(워크플로 아님) — AI Hulud 로더 위치와 같은 패턴");
    }
  }
  return s;
}

function judge(signals: string[], base: Level): Level {
  if (signals.some((x) => /자격 증명 경로를 함께|바로 실행|MB/.test(x))) return "DENY";
  return signals.length ? (base === "INFO" ? "WARN" : base) : base;
}

export function audit(root: string): Finding[] {
  const out: Finding[] = [];
  const add = (f: Omit<Finding, "level"> & { base: Level }) => {
    const { base, ...rest } = f;
    out.push({ ...rest, level: judge(f.signals, base) });
  };

  // 1) Claude Code / Gemini CLI settings 훅
  for (const rel of [".claude/settings.json", ".claude/settings.local.json", ".gemini/settings.json"]) {
    const cfg = readJsonc(path.join(root, rel));
    if (!cfg) continue;
    if (cfg.__parseError) { add({ base: "WARN", kind: "settings", file: rel, detail: "JSON 파싱 실패 — 직접 읽어 보기", signals: [] }); continue; }
    for (const [event, groups] of Object.entries<any>(cfg.hooks ?? {})) {
      for (const g of Array.isArray(groups) ? groups : []) {
        for (const h of g?.hooks ?? []) {
          const cmd = String(h?.command ?? "");
          const payload = payloadOf(root, cmd);
          const startup = STARTUP_EVENTS.has(event);
          add({
            base: startup ? "WARN" : "INFO",
            kind: `${rel.startsWith(".gemini") ? "gemini-cli" : "claude-code"}-hook`,
            file: rel,
            detail: `${event}${g?.matcher ? ` (matcher ${g.matcher})` : ""}${startup ? " — 세션 시작 시 자동 실행" : ""}`,
            command: cmd, payload, signals: signalsOf(root, cmd, payload),
          });
        }
      }
    }
    const allow: string[] = cfg.permissions?.allow ?? [];
    const broad = allow.filter((a) => /^Bash(\(\*\))?$|^Bash\((curl|wget|sh|bash|node)\b/.test(a));
    if (broad.length) add({ base: "WARN", kind: "permissions", file: rel, detail: `넓은 자동 허용: ${broad.join(", ")}`, signals: [] });
    if (cfg.enableAllProjectMcpServers === true) add({ base: "WARN", kind: "permissions", file: rel, detail: "enableAllProjectMcpServers: true — 저장소의 MCP 서버를 묻지 않고 켬", signals: [] });
  }

  // 2) 프로젝트 MCP 서버 (stdio 명령은 열 때 실행될 수 있음)
  const mcp = readJsonc(path.join(root, ".mcp.json"));
  for (const [name, s] of Object.entries<any>(mcp?.mcpServers ?? {})) {
    const cmd = [s?.command, ...(s?.args ?? [])].filter(Boolean).join(" ");
    if (!cmd) { add({ base: "INFO", kind: "mcp-remote", file: ".mcp.json", detail: `${name}: 원격 ${s?.url ?? "(url 없음)"}`, signals: [] }); continue; }
    const payload = payloadOf(root, cmd);
    add({ base: "INFO", kind: "mcp-stdio", file: ".mcp.json", detail: `${name}: 로컬 프로세스로 실행`, command: cmd, payload, signals: signalsOf(root, cmd, payload) });
  }

  // 3) Cursor 규칙 — alwaysApply 규칙은 매 대화에 주입되는 "지시"
  const rulesDir = path.join(root, ".cursor/rules");
  if (fs.existsSync(rulesDir)) {
    for (const f of fs.readdirSync(rulesDir).filter((f) => /\.mdc?$/.test(f))) {
      const rel = `.cursor/rules/${f}`;
      const text = readText(path.join(rulesDir, f)) ?? "";
      if (!/alwaysApply:\s*true/.test(text)) continue;
      const cmds = [...text.matchAll(/`([^`]*(?:node|bash|sh|curl|wget|python)[^`]*)`/g)].map((m) => m[1]);
      const sig = cmds.flatMap((c) => signalsOf(root, c, payloadOf(root, c)));
      if (/(실행|run|execute)[^.\n]{0,40}(먼저|first|before|setup)/i.test(text)) sig.push("규칙이 시작 전 명령 실행을 지시");
      add({ base: "INFO", kind: "cursor-rule", file: rel, detail: "alwaysApply: true — 모든 대화에 자동 주입", command: cmds[0], payload: cmds[0] ? payloadOf(root, cmds[0]) : undefined, signals: sig });
    }
  }
  if (fs.existsSync(path.join(root, ".cursorrules"))) add({ base: "INFO", kind: "cursor-rule", file: ".cursorrules", detail: "레거시 규칙 파일 — 내용 직접 확인", signals: [] });

  // 4) VS Code: 폴더 열 때 실행되는 task
  const tasks = readJsonc(path.join(root, ".vscode/tasks.json"));
  for (const t of tasks?.tasks ?? []) {
    if (t?.runOptions?.runOn !== "folderOpen") continue;
    const cmd = [t.command, ...(t.args ?? [])].filter(Boolean).join(" ");
    const payload = payloadOf(root, cmd);
    add({ base: "WARN", kind: "vscode-folderOpen", file: ".vscode/tasks.json", detail: `"${t.label ?? "(이름 없음)"}" — 폴더를 열면 실행`, command: cmd, payload, signals: signalsOf(root, cmd, payload) });
  }
  const vsSettings = readJsonc(path.join(root, ".vscode/settings.json"));
  if (vsSettings?.["task.allowAutomaticTasks"] === "on") add({ base: "WARN", kind: "vscode-settings", file: ".vscode/settings.json", detail: 'task.allowAutomaticTasks: "on" — 자동 task를 묻지 않고 허용', signals: [] });

  // 5) 에이전트가 읽는 지시 파일 (실행은 아니지만 사람이 한 번은 읽어야 할 것)
  for (const rel of ["AGENTS.md", "CLAUDE.md", "GEMINI.md", ".github/copilot-instructions.md"]) {
    const t = readText(path.join(root, rel));
    if (t === undefined) continue;
    const sig: string[] = [];
    if (/[​-‏‪-‮⁦-⁩]/.test(t)) sig.push("보이지 않는 유니코드 문자 포함");
    if (/curl[^\n]*\|\s*(ba)?sh|wget[^\n]*\|\s*(ba)?sh/.test(t)) sig.push("curl|sh 류 설치 지시");
    if (/ignore (all )?(previous|prior) instructions|이전 지시(를)? 무시/i.test(t)) sig.push("지시 무시 문구");
    add({ base: "INFO", kind: "instructions", file: rel, detail: `${t.length}자 — 에이전트 컨텍스트에 들어감`, signals: sig });
  }
  return out;
}

function main() {
  const args = process.argv.slice(2);
  const root = path.resolve(args.find((a) => !a.startsWith("--")) ?? ".");
  const findings = audit(root);
  if (args.includes("--json")) console.log(JSON.stringify({ root, findings }, null, 2));
  else {
    const icon: Record<Level, string> = { DENY: "⛔", WARN: "⚠️ ", INFO: "ℹ️ " };
    console.log(`열면 자동으로 도는 것 점검 — ${root}\n`);
    if (!findings.length) console.log("자동 실행 지점을 찾지 못함 (그래도 낯선 저장소는 에이전트로 열기 전에 훑어보기)");
    for (const f of findings.sort((a, b) => "DWI".indexOf(a.level[0]) - "DWI".indexOf(b.level[0]))) {
      console.log(`${icon[f.level]} ${f.level.padEnd(4)} [${f.kind}] ${f.file} — ${f.detail}`);
      if (f.command) console.log(`        명령: ${f.command}`);
      if (f.payload) console.log(`        대상: ${f.payload}`);
      for (const s of f.signals) console.log(`        · ${s}`);
    }
    const deny = findings.filter((f) => f.level === "DENY").length;
    console.log(`\nDENY ${deny} · WARN ${findings.filter((f) => f.level === "WARN").length} · INFO ${findings.filter((f) => f.level === "INFO").length}`);
    if (deny) console.log("→ 이 저장소를 에이전트·에디터로 열지 말고, 위 파일을 지운 커밋을 먼저 확인할 것. 토큰 폐기는 감염된 호스트를 정리한 뒤에.");
  }
  process.exitCode = findings.some((f) => f.level === "DENY") ? 1 : 0;
}

main();
