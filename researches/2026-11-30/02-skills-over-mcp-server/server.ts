// Skills over MCP(SEP-2640) 최소 서버 — skills/list·skills/get은 커스텀 메서드로,
// 실제 본문은 기존 resources/read로 서빙한다.
// 공식 스펙도 "SDK·호스트 지원은 구현 중"이라 명시하므로, SDK의 1급 지원 없이
// zod 스키마로 커스텀 요청 핸들러를 직접 등록한다.
// 실습 핵심: skills/list에는 본문이 없고(다이제스트·크기만), resources/read를 불러야 SKILL.md 텍스트가 온다.
// 실행: npx @modelcontextprotocol/inspector npx tsx researches/2026-11-30/02-skills-over-mcp-server/server.ts
// 출처: https://modelcontextprotocol.io/extensions/skills/overview , https://modelcontextprotocol.io/seps/2640-skills-extension
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { ListResourcesRequestSchema, ReadResourceRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { createHash } from "node:crypto";

const FILES: Record<string, string> = {
  "skill://code-review/SKILL.md": `---
name: code-review
description: Review code using the team's checklist.
---

# Code review

Read \`references/checklist.md\`, then review the diff against it.
`,
  "skill://code-review/references/checklist.md": "- 테스트가 함께 수정되었는가\n- 에러 처리가 누락되지 않았는가\n",
};

const digest = (text: string) => "sha256:" + createHash("sha256").update(text).digest("hex");
const fileMeta = (uri: string) => ({ uri, digest: digest(FILES[uri]), size: Buffer.byteLength(FILES[uri]) });

const SKILLS = [
  {
    uri: "skill://code-review/SKILL.md",
    frontmatter: { name: "code-review", description: "Review code using the team's checklist." },
    resources: Object.keys(FILES).filter((u) => u.startsWith("skill://code-review/")).map(fileMeta),
  },
];

const server = new Server(
  { name: "skills-over-mcp-demo", version: "0.1.0" },
  {
    capabilities: {
      resources: {},
      // 확장 선언 — SDK 타입에 아직 없을 수 있어 any 캐스팅
      ...({ extensions: { "io.modelcontextprotocol/skills": { directoryRead: false } } } as any),
    },
  },
);

const SkillsListRequest = z.object({ method: z.literal("skills/list"), params: z.any().optional() });
const SkillsGetRequest = z.object({ method: z.literal("skills/get"), params: z.object({ uri: z.string() }) });

// 목록: 메타데이터만 (본문 없음)
server.setRequestHandler(SkillsListRequest as any, async () => {
  console.error("[skills/list] 호출 — 본문은 보내지 않음");
  return { resultType: "complete", skills: SKILLS, ttlMs: 300000, cacheScope: "public" } as any;
});

// URI로 스킬 하나 조회 (역시 메타데이터만)
server.setRequestHandler(SkillsGetRequest as any, async (req: any) => {
  const skill = SKILLS.find((s) => s.uri === req.params.uri);
  if (!skill) throw new Error(`unknown skill: ${req.params.uri}`);
  return { resultType: "complete", skill, ttlMs: 300000, cacheScope: "public" } as any;
});

// Inspector에서 리소스 목록도 보이도록
server.setRequestHandler(ListResourcesRequestSchema, async () => ({
  resources: Object.keys(FILES).map((uri) => ({ uri, name: uri.split("/").pop()!, mimeType: "text/markdown" })),
}));

// 본문: 선택·승인 이후에만 기존 resources/read로
server.setRequestHandler(ReadResourceRequestSchema, async (req) => {
  const uri = req.params.uri;
  const text = FILES[uri];
  if (text === undefined) throw new Error(`unknown resource: ${uri}`);
  console.error(`[resources/read] ${uri} 본문 전송`);
  return { contents: [{ uri, mimeType: "text/markdown", text }] };
});

await server.connect(new StdioServerTransport());
console.error("skills-over-mcp-demo 서버 대기 중 (stdio)");
