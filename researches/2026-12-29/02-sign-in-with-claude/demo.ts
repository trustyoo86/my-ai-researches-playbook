// 가짜 발급자로 sign-in.ts를 확인한다. Anthropic 서버를 부르지 않는다.
import assert from "node:assert/strict";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { finishSignIn, ISSUER, resolveAccount, startSignIn, type Account, type Config } from "./sign-in.js";

const clientId = "clid_demo";
const redirectUri = "http://localhost:3000/claude/callback";
const good = await generateKeyPair("ES256");
const evil = await generateKeyPair("ES256");
const keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(good.publicKey)), kid: "k1", alg: "ES256" }] });

type Tweak = {
  claims?: Record<string, unknown>; aud?: string; exp?: string; key?: typeof good;
  nonce?: string; params?: Record<string, string>;
};
async function signIn(t: Tweak = {}) {
  const { url, pending } = startSignIn({ clientId, redirectUri });
  const sent = new URL(url).searchParams;
  assert.ok(!url.includes(pending.verifier));
  const cfg: Config = {
    clientId, redirectUri, keys,
    exchange: async () => ({
      id_token: await new SignJWT({ nonce: t.nonce ?? sent.get("nonce"), ...t.claims })
        .setProtectedHeader({ alg: "ES256", kid: "k1" })
        .setIssuer(ISSUER).setAudience(t.aud ?? clientId).setIssuedAt()
        .setExpirationTime(t.exp ?? "10m").sign((t.key ?? good).privateKey),
    }),
  };
  const params = new URLSearchParams({ code: "c", iss: ISSUER, state: sent.get("state")!, ...t.params });
  return finishSignIn(cfg, pending, params);
}

const accounts: Account[] = [
  { id: "u1", email: "Dana@Example.com" },
  { id: "u2", email: "lee@example.com" },
];
console.log("계정 연결");
const link = async (label: string, claims: Record<string, unknown>, expected: string) => {
  const r = resolveAccount(accounts, await signIn({ claims }));
  console.log(`  ${label}: ${r.action}${"account" in r ? ` (${r.account.id})` : ""}`);
  assert.equal(r.action, expected);
};
await link("이메일 일치, 확인됨", { sub: "s1", email: "dana@example.com", email_verified: true }, "linked");
await link("같은 sub, 이메일은 바뀜", { sub: "s1", email: "new@example.com", email_verified: true }, "login");
await link("이메일 일치, 확인 안 됨", { sub: "s2", email: "lee@example.com" }, "require_existing_login");
await link("+태그가 붙은 주소", { sub: "s3", email: "lee+x@example.com", email_verified: true }, "create");

console.log("거부해야 하는 콜백");
const rejected = async (label: string, t: Tweak) => {
  const err = await signIn({ ...t, claims: { sub: "s1", ...t.claims } }).then(() => null, (e: Error) => e);
  assert.ok(err, `${label}: 통과하면 안 된다`);
  console.log(`  ${label}: ${err.message}`);
};
await rejected("다른 브라우저의 state", { params: { state: "x" } });
await rejected("다른 발급자", { params: { iss: "https://evil.example" } });
await rejected("승인 거절 또는 불가", { params: { error: "access_denied" } });
await rejected("다른 앱의 토큰", { aud: "clid_other" });
await rejected("만료된 토큰", { exp: "-1m" });
await rejected("다른 nonce", { nonce: "replayed" });
await rejected("위조된 서명", { key: evil });
