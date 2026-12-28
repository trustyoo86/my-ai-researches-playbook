// "Claude로 로그인" 서버 쪽 로직: 인증 요청, 콜백 확인, ID 토큰 검증, 계정 연결.
// 규칙 출처: platform.claude.com/docs/en/manage-claude/oauth-apps/sign-in-with-claude-flow
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { jwtVerify, type JWTVerifyGetKey } from "jose";

export const ISSUER = "https://identity.anthropic.com/users";
const AUTH = "https://auth.claude.com";

export type Config = {
  clientId: string;
  redirectUri: string;
  /** 실제 앱: createRemoteJWKSet(new URL(jwks_uri)). jwks_uri는 discovery 문서에서 읽는다 */
  keys: JWTVerifyGetKey;
  /** 토큰 엔드포인트 호출. 실제 앱: tokenRequest()를 그대로 쓴다 */
  exchange: (code: string, verifier: string) => Promise<{ id_token: string }>;
};
export type Pending = { state: string; nonce: string; verifier: string };
export type Identity = { sub: string; email?: string; emailVerified: boolean };

const token = (bytes = 32) => randomBytes(bytes).toString("base64url");
const same = (a: string, b: string) => {
  const [x, y] = [Buffer.from(a), Buffer.from(b)];
  return x.length === y.length && timingSafeEqual(x, y);
};

/** 1단계. pending은 이 브라우저의 세션에 저장한다. verifier는 URL에 넣지 않는다 */
export function startSignIn(cfg: Pick<Config, "clientId" | "redirectUri">) {
  const pending: Pending = { state: token(), nonce: token(), verifier: token(48) };
  const url = new URL(`${AUTH}/oauth/authorize`);
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: cfg.clientId,
    redirect_uri: cfg.redirectUri,
    scope: "openid email",
    state: pending.state,
    nonce: pending.nonce,
    code_challenge: createHash("sha256").update(pending.verifier).digest("base64url"),
    code_challenge_method: "S256",
  }).toString();
  return { url: url.href, pending };
}

/** 실제 토큰 요청. 이 데모에서는 부르지 않는다. 클라이언트 시크릿은 본문에 넣는다(HTTP Basic 미지원) */
export async function tokenRequest(cfg: Config, secret: string, code: string, verifier: string) {
  const res = await fetch(`${AUTH}/v1/oauth/token`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      grant_type: "authorization_code", code, code_verifier: verifier,
      redirect_uri: cfg.redirectUri, client_id: cfg.clientId, client_secret: secret,
    }),
  });
  if (!res.ok) throw new Error(`token endpoint ${res.status}`);
  return (await res.json()) as { id_token: string };
}

/** 2~4단계. 확인 순서는 state, iss, error, 코드 교환, ID 토큰이다 */
export async function finishSignIn(cfg: Config, pending: Pending | undefined, params: URLSearchParams): Promise<Identity> {
  if (!pending || !same(params.get("state") ?? "", pending.state)) throw new Error("state 불일치");
  if (params.get("iss") !== ISSUER) throw new Error("iss 불일치");
  const error = params.get("error");
  if (error) throw new Error(`로그인 미완료: ${error}`); // 사용자가 거절했다고 단정하지 않는다
  const { id_token } = await cfg.exchange(params.get("code") ?? "", pending.verifier);
  const { payload } = await jwtVerify(id_token, cfg.keys, {
    issuer: ISSUER,
    audience: cfg.clientId,
    algorithms: ["ES256"], // Console에서 RS256으로 바꿨다면 그것만 넣는다
    requiredClaims: ["exp", "sub", "nonce"],
  });
  if (!same(String(payload.nonce), pending.nonce)) throw new Error("nonce 불일치");
  return {
    sub: payload.sub!,
    email: typeof payload.email === "string" ? payload.email : undefined,
    emailVerified: payload.email_verified === true, // true이거나 아예 없다
  };
}

export type Account = { id: string; email: string; claudeSub?: string };
export type LinkResult =
  | { action: "login" | "linked"; account: Account }
  | { action: "require_existing_login"; account: Account }
  | { action: "create" };

/** A-Z만 소문자로. 점이나 +태그는 지우지 않는다 */
const normalize = (email: string) => email.replace(/[A-Z]/g, (c) => c.toLowerCase());

/** 5단계. 계정의 열쇠는 이메일이 아니라 sub다 */
export function resolveAccount(accounts: Account[], who: Identity): LinkResult {
  const bySub = accounts.find((a) => a.claudeSub === who.sub);
  if (bySub) return { action: "login", account: bySub };
  const email = who.email && normalize(who.email);
  const byEmail = email ? accounts.find((a) => normalize(a.email) === email) : undefined;
  if (!byEmail) return { action: "create" }; // 약관과 개인정보 처리방침을 보여준 뒤 만든다
  // 이 계정에 이미 다른 Claude 계정이 연결돼 있으면 덮어쓰지 않는다 (이 예제가 더한 규칙)
  if (!who.emailVerified || byEmail.claudeSub) return { action: "require_existing_login", account: byEmail };
  byEmail.claudeSub = who.sub;
  return { action: "linked", account: byEmail };
}
