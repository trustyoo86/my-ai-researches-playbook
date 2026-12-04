// Anthropic Terraform provider(공개 베타, 2026-12-03)로 Claude Managed Agents를 코드로 관리할 때,
// `terraform plan` 결과에서 "사람이 꼭 봐야 하는 변경"을 골라내는 CI 가드.
//
// 입력: `terraform show -json tfplan > plan.json` 으로 만든 plan JSON (Terraform 표준 형식: resource_changes[])
// 규칙 (anthropic_* 리소스만 본다):
//   BLOCK — vault / vault credential / memory store / workspace 삭제·교체 (되돌릴 수 없는 데이터·자격 증명 손실)
//   WARN  — agent 교체(delete+create: ID가 바뀌어 참조하던 곳이 끊길 수 있음)
//   WARN  — agent의 model 값 변경 (동작·비용이 바뀜)
//   WARN  — 새로 추가된 URL(MCP 서버 등 외부 엔드포인트)
//   INFO  — system 프롬프트 길이 변화
// exit 1: BLOCK이 하나라도 있으면. --strict면 WARN도 실패 처리.
//
// 실행
//   pnpm example researches/2026-12-04/01-terraform-plan-guard/plan-guard.ts researches/2026-12-04/01-terraform-plan-guard/sample-plan.json
//   terraform plan -out tfplan && terraform show -json tfplan > plan.json
//   pnpm example researches/2026-12-04/01-terraform-plan-guard/plan-guard.ts plan.json --strict
//
// ⚠️ sample-plan.json의 리소스 속성 이름(model, system, mcp_servers 등)은 예시다. 실제 provider 스키마는
//    registry.terraform.io/providers/anthropics/anthropic 문서로 확인하고, 아래 규칙의 키 이름을 맞출 것.
import { readFileSync } from "node:fs";

type Action = "no-op" | "create" | "read" | "update" | "delete";
interface ResourceChange {
  address: string;
  type: string;
  change: { actions: Action[]; before: unknown; after: unknown };
}
interface Finding {
  level: "BLOCK" | "WARN" | "INFO";
  address: string;
  message: string;
}

const STATEFUL = /^anthropic_(beta_vault|beta_vault_credential|beta_memory_store|workspace)$/;

function collectUrls(v: unknown, out = new Set<string>()): Set<string> {
  if (typeof v === "string") {
    if (/^https?:\/\//.test(v)) out.add(v);
  } else if (Array.isArray(v)) {
    v.forEach((x) => collectUrls(x, out));
  } else if (v && typeof v === "object") {
    Object.values(v).forEach((x) => collectUrls(x, out));
  }
  return out;
}

function field(obj: unknown, key: string): unknown {
  return obj && typeof obj === "object" ? (obj as Record<string, unknown>)[key] : undefined;
}

export function review(changes: ResourceChange[]): Finding[] {
  const findings: Finding[] = [];
  for (const rc of changes) {
    if (!rc.type.startsWith("anthropic_")) continue;
    const { actions, before, after } = rc.change;
    const deletes = actions.includes("delete");
    const replace = deletes && actions.includes("create");

    if (deletes && STATEFUL.test(rc.type)) {
      findings.push({
        level: "BLOCK",
        address: rc.address,
        message: `${replace ? "교체" : "삭제"} — 저장된 자격 증명·메모리·워크스페이스가 사라진다. 의도했다면 별도 PR로 승인받을 것`,
      });
      continue;
    }
    if (rc.type === "anthropic_beta_agent") {
      if (replace) findings.push({ level: "WARN", address: rc.address, message: "agent 교체 — 새 ID가 생긴다. 세션·배포가 옛 ID를 참조하는지 확인" });
      const m0 = field(before, "model");
      const m1 = field(after, "model");
      if (before && after && m0 !== m1) findings.push({ level: "WARN", address: rc.address, message: `model 변경: ${String(m0)} → ${String(m1)}` });
      const s0 = String(field(before, "system") ?? "");
      const s1 = String(field(after, "system") ?? "");
      if (before && after && s0 !== s1) findings.push({ level: "INFO", address: rc.address, message: `system 프롬프트 변경 (${s0.length}자 → ${s1.length}자)` });
    }
    if (actions.includes("create") || actions.includes("update")) {
      const old = collectUrls(before);
      for (const url of collectUrls(after)) {
        if (!old.has(url)) findings.push({ level: "WARN", address: rc.address, message: `새 외부 URL: ${url}` });
      }
    }
  }
  return findings;
}

function main() {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith("--"));
  if (!file) {
    console.error("사용법: plan-guard.ts <plan.json> [--strict]");
    process.exit(2);
  }
  const strict = args.includes("--strict");
  const plan = JSON.parse(readFileSync(file, "utf8")) as { resource_changes?: ResourceChange[] };
  const changes = (plan.resource_changes ?? []).filter((c) => !c.change.actions.every((a) => a === "no-op" || a === "read"));
  const findings = review(changes);

  console.log(`anthropic_* 변경 ${changes.filter((c) => c.type.startsWith("anthropic_")).length}건 검토\n`);
  const icon = { BLOCK: "⛔", WARN: "⚠️ ", INFO: "ℹ️ " } as const;
  for (const f of findings) console.log(`${icon[f.level]} ${f.level.padEnd(5)} ${f.address}\n         ${f.message}`);
  if (findings.length === 0) console.log("✅ 주의할 변경 없음");

  const blocks = findings.filter((f) => f.level === "BLOCK").length;
  const warns = findings.filter((f) => f.level === "WARN").length;
  console.log(`\nBLOCK ${blocks} · WARN ${warns}${strict ? " (--strict: WARN도 실패)" : ""}`);
  if (blocks > 0 || (strict && warns > 0)) process.exit(1);
}

main();
