// 페이지 이동 방향을 정해 view transition type 으로 붙인다.
// - pageswap: 떠나는 페이지에서 (event.viewTransition 이 있으면 전환이 일어나는 중)
// - pagereveal: 도착한 페이지에서, 첫 렌더 직전
// 방향 규칙: 목록(index) → 상세 = forward, 상세 → 목록 = back, 상세 ↔ 상세 = 순서로 판단
const ORDER = ["index.html", "async.html", "astra.html", "css.html"];
const pageOf = (url) => (new URL(url, location.href).pathname.split("/").pop() || "index.html");
const direction = (from, to) => {
  const a = ORDER.indexOf(from), b = ORDER.indexOf(to);
  if (a === -1 || b === -1) return "forward";
  return b >= a ? "forward" : "back";
};

window.addEventListener("pageswap", (e) => {
  if (!e.viewTransition || !e.activation) return;
  const to = e.activation.entry?.url;
  if (!to) return;
  e.viewTransition.types.add(direction(pageOf(location.href), pageOf(to)));
});

window.addEventListener("pagereveal", (e) => {
  if (!e.viewTransition) return;
  // Navigation API가 없는 브라우저에서도 이전 페이지를 알 수 있도록 sessionStorage를 보조로 쓴다
  let from = null;
  try { from = navigation?.activation?.from?.url ? pageOf(navigation.activation.from.url) : sessionStorage.getItem("vt-last"); } catch {}
  if (from) e.viewTransition.types.add(direction(from, pageOf(location.href)));
});

window.addEventListener("pagehide", () => { try { sessionStorage.setItem("vt-last", pageOf(location.href)); } catch {} });

// 지원 상태 표시
const supported = "onpagereveal" in window && CSS.supports("selector(:active-view-transition-type(x))");
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
document.addEventListener("DOMContentLoaded", () => {
  const el = document.createElement("div");
  el.id = "vt-status";
  el.textContent = `cross-document VT: ${"onpagereveal" in window ? "예" : "아니오"} · types: ${supported ? "예" : "아니오"}${reduced ? " · 모션 줄이기(전환 꺼짐)" : ""}`;
  document.body.append(el);
});
