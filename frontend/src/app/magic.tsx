"use client";
import { useEffect, useState, useRef } from "react";
import { Feather, Hourglass } from "lucide-react";
import { Rich, useSaved, elapsed } from "./core";

export const rooms = [
  "Transfiguration Classroom",
  "DADA Study",
  "The Three Broomsticks",
  "The Clocktower Vault",
  "Hagrid’s Hut",
  "Headmaster’s Office",
];
export function Loading({ line }) {
  return (
    <span className="casting" role="status">
      <Feather aria-hidden />
      {line}
    </span>
  );
}
export function Portrait({ c }) {
  const [state, set] = useState("awake");
  const last = useRef(0);
  useEffect(() => {
    let timer, reacting;
    const reset = () => {
      clearTimeout(timer);
      set((s) => (s === "sleeping" ? "awake" : s));
      timer = setTimeout(() => set("sleeping"), 600000);
    };
    const react = (event) => {
      clearTimeout(reacting);
      set(event.detail);
      reacting = setTimeout(() => set("awake"), 7000);
    };
    reset();
    window.addEventListener("pointermove", reset);
    window.addEventListener("keydown", reset);
    window.addEventListener("reaction", react);
    return () => {
      clearTimeout(timer);
      clearTimeout(reacting);
      window.removeEventListener("pointermove", reset);
      window.removeEventListener("keydown", reset);
      window.removeEventListener("reaction", react);
    };
  }, []);
  useEffect(() => {
    if (last.current > 0 && !c.activityCount && c.d.assigned.length)
      reaction("applause");
    last.current = c.activityCount;
  }, [c.activityCount, c.d.assigned.length]);
  return (
    <aside
      className={"decor portrait-frame " + state}
      aria-label={"Owl portrait · " + state}
    >
      <svg viewBox="0 0 32 36" shapeRendering="crispEdges" aria-hidden>
        <path fill="#c48449" d="M3 5h4v3h18V5h4v17h-3v10H6V22H3z" />
        <path
          fill="#ffd997"
          d="M5 11h9v2h4v-2h9v9h-4v3H9v-3H5zM10 25h12v7H10z"
        />
        <path className="eyes" d="M8 14h4v5H8zm12 0h4v5h-4z" fill="#201612" />
        <path className="brow" d="M18 11h8" stroke="#5a270e" strokeWidth="2" />
        <path fill="#c46c18" d="M13 20h6l-3 4z" />
        <g fill="#794125">
          <path className="wing" d="M3 21h6v10H2v-6h1z" />
          <path className="wing right" d="M23 21h6v4h1v6h-7z" />
        </g>
      </svg>
    </aside>
  );
}
export function reaction(detail) {
  window.dispatchEvent(new CustomEvent("reaction", { detail }));
}

export function Diary({ c, r }) {
  const [text, set] = useSaved(c.id + ":ink:" + r.unit_id, "");
  const [record, save] = useSaved(c.id + ":diary:" + r.unit_id, null);
  const [writing, W] = useState(false);
  async function submit(e) {
    e.preventDefault();
    if (!text.trim() || c.busy) return;
    W(true);
    try {
      await c.act(
        { op: "diary", uid: r.unit_id, text },
        (v) => {
          save({ text, gap: v.text });
          set("");
        },
        "Reading between the lines…",
      );
    } finally {
      W(false);
    }
  }
  return (
    <details className="diary">
      <summary>Tom Riddle’s Diary</summary>
      <form className="stack" onSubmit={submit}>
        <label>
          Explain this from memory
          <textarea
            className={writing ? "fading" : ""}
            value={text}
            disabled={writing}
            onChange={(e) => set(e.target.value)}
            maxLength={1600}
            rows={6}
            placeholder="Dear Diary…"
          />
        </label>
        <button disabled={!!c.busy || !text.trim()}>Find one gap</button>
      </form>
      {record && (
        <div key={record.text} className="ink-answer">
          <p>{record.text}</p>
          <Rich>{record.gap}</Rich>
          {record.answer ? (
            <Rich>{record.answer}</Rich>
          ) : (
            <button
              disabled={!!c.busy}
              onClick={() =>
                c.act(
                  {
                    op: "diary_answer",
                    uid: r.unit_id,
                    text: "Give a complete corrected explanation of my attempt using the passage.",
                    context: [record.text, record.gap],
                  },
                  (v) => save({ ...record, answer: v.text }),
                )
              }
            >
              Reveal full explanation
            </button>
          )}
        </div>
      )}
    </details>
  );
}

export function Sprint({ session }) {
  const [since, start] = useSaved("sprint:" + session, 0);
  const [now, N] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => N(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const left = since
    ? Math.max(0, 600 - Math.floor((now - since) / 1000))
    : 600;
  return (
    <button
      className="sprint"
      onClick={() => {
        N(Date.now());
        start(since && left ? 0 : Date.now());
      }}
    >
      <Hourglass />
      {since && left ? "Reset sprint" : since ? "Again" : "Start sprint"} ·{" "}
      {elapsed(left)}
    </button>
  );
}

export function Brew({ steps }) {
  const last = steps.at(-1);
  const state = !last
    ? ""
    : /^VALID\b/i.test(last.result.trim())
      ? "golden"
      : "smoky";
  return (
    <div className={"brew " + state} key={steps.length}>
      <svg aria-hidden viewBox="0 0 130 90">
        <path
          d="M31 26Q-6 79 48 82H83Q134 76 99 26Z"
          fill="#312829"
          stroke="#b48548"
          strokeWidth="4"
        />
        <ellipse
          cx="65"
          cy="25"
          rx="38"
          ry="9"
          stroke="#a17d51"
          strokeWidth="5"
          fill="currentColor"
        />
        <path
          d="M32 49Q29 69 56 71"
          stroke="#886349"
          strokeWidth="6"
          fill="none"
        />
        {[38, 52, 68, 90].map((x, i) => (
          <circle
            key={x}
            cx={x}
            cy="23"
            r={4 + i}
            style={{ animationDelay: i * 0.18 + "s" }}
            fill="currentColor"
          />
        ))}
      </svg>
      <strong>
        {state === "golden"
          ? "Golden brew · step verified"
          : state === "smoky"
            ? "Potions Master · check this step"
            : "Build the proof one step at a time"}
      </strong>
    </div>
  );
}
