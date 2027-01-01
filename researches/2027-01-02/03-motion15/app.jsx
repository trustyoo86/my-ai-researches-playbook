import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { createRoot } from "react-dom/client";

function App() {
  const [open, setOpen] = useState(true);
  const [right, setRight] = useState(false);
  return (
    <>
      <style>{"circle { fill: rgb(255, 0, 0) }"}</style>
      <svg width="100" height="100">
        <motion.circle id="dot" cx={50} cy={50} initial={{ r: 10, fill: "rgb(0, 0, 255)" }} animate={{ r: 20 }} transition={{ duration: 0.1 }} />
      </svg>
      <AnimatePresence>
        {open && (
          <motion.div key="dialog" id="dialog" exit={{ opacity: 0 }} transition={{ duration: 1 }}>
            <button id="save" onClick={() => (window.saves = (window.saves ?? 0) + 1)}>저장</button>
          </motion.div>
        )}
      </AnimatePresence>
      <button id="close" onClick={() => setOpen(false)}>닫기</button>
      <button id="move" onClick={() => setRight((v) => !v)}>이동</button>
      {window.useLayout && (
        <div style={{ display: "flex", width: 600, justifyContent: right ? "flex-end" : "flex-start" }}>
          <motion.div id="box" layout transition={{ duration: 1, ease: "linear" }} style={{ width: 50, height: 50 }} />
        </div>
      )}
    </>
  );
}

createRoot(document.getElementById("root")).render(<App />);
