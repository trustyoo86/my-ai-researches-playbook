// ?case=render|dom|dom-capped & mode=urgent|transition
import { startTransition, useState, memo } from "react";
import { createRoot } from "react-dom/client";

const q = new URLSearchParams(location.search);
const kind = q.get("case");
const transition = q.get("mode") === "transition";
const COUNT = kind === "render" ? 800 : 2000;
const items = Array.from({ length: COUNT }, (_, i) => `item ${i} ${(i * 7919).toString(36)}`);

function burn(ms) {
  const end = performance.now() + ms;
  while (performance.now() < end);
}
const SlowRow = ({ text }) => {
  burn(0.1); // 렌더링 계산이 무거운 행
  return <li>{text}</li>;
};
const WideRow = ({ text }) => ( // 계산은 가볍지만 DOM 노드가 많은 행
  <li><b>{text}</b>{[1, 2, 3, 4, 5, 6].map((n) => <span key={n}> {n}</span>)}</li>
);

const List = memo(function List({ query }) {
  // 검색어마다 key를 바꿔 행이 모두 교체되는 최악의 경우를 만든다
  const rows = kind === "dom-capped" ? items.slice(0, 200) : items;
  const Row = kind === "render" ? SlowRow : WideRow;
  return <ul key={kind === "render" ? "same" : query}>{rows.map((t) => <Row key={t} text={`${t} ${query}`} />)}</ul>;
});

function App() {
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  return (
    <>
      <input
        value={text}
        onChange={(e) => {
          const v = e.target.value;
          setText(v); // 입력창은 항상 바로 갱신
          if (transition) startTransition(() => setQuery(v));
          else setQuery(v);
        }}
      />
      <List query={query} />
    </>
  );
}
createRoot(document.getElementById("root")).render(<App />);
