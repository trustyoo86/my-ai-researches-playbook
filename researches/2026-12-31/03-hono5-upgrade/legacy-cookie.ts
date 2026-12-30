// v4가 서명한 쿠키를 한 번 받아 v5 서명으로 바꿔 주는 전환용 함수.
// v4 서명은 쿠키 이름을 담지 않으므로 오래 켜 두지 않는다.
// 같은 비밀키로 다른 쿠키에도 서명했다면 쓰지 말고 다시 로그인하게 한다.
import type { Context } from "hono5";
import { getCookie, getSignedCookie, setSignedCookie } from "hono5/cookie";

export async function readSigned(c: Context, secret: string, name: string) {
  const current = await getSignedCookie(c, secret, name);
  if (current) return current;

  const raw = getCookie(c, name);
  const dot = raw?.lastIndexOf(".") ?? -1;
  if (!raw || dot < 1) return false;
  const value = raw.slice(0, dot);

  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  let signature: Uint8Array<ArrayBuffer>;
  try {
    signature = Uint8Array.from(atob(raw.slice(dot + 1)), (ch) => ch.charCodeAt(0));
  } catch {
    return false;
  }
  if (!(await crypto.subtle.verify("HMAC", key, signature, enc.encode(value)))) return false;

  // 앱에서 쓰던 maxAge, domain 같은 옵션을 여기에도 똑같이 넣는다
  await setSignedCookie(c, name, value, secret, { httpOnly: true, secure: true, sameSite: "Lax", path: "/" });
  return value;
}
