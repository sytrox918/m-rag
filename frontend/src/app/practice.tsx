"use client";
import { Activity, useEffect, useState, useRef } from "react";
import {
  ArrowRight,
  Map,
  ScrollText,
  Brain,
  MessageCircle,
  AudioLines,
  NotebookPen,
  Clock,
  ArrowLeft,
  Hourglass,
  BookOpen,
  ShieldAlert,
} from "lucide-react";
import { Entry, Rich, read, write, useSaved, place } from "./core";
import { Brew, reaction } from "./magic";
import "./practice.css";

const modes = [
  "Quick quiz",
  "Review mistakes",
  "Concept diagnostic",
  "Flashcards",
  "Plain-language practice",
  "Mock exam",
  "Oral practice",
];
const icons = [
  ScrollText,
  Brain,
  Map,
  BookOpen,
  MessageCircle,
  Hourglass,
  AudioLines,
  NotebookPen,
  Clock,
];
const tasks = ["Rapid recall", "Deep derivation", "Synthesis"];

function displayText(text: string) {
  return text.replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) =>
    String.fromCharCode(parseInt(hex, 16)),
  );
}
function Choices({ options, submit, busy, label = "Check answer" }) {
  const [choice, pick] = useState("");
  return (
    <fieldset className="practice-choices" disabled={busy}>
      <legend>Choose one answer</legend>
      {options.map((option, i) => (
        <label key={option}>
          <input
            type="radio"
            name="practice-answer"
            checked={choice === option}
            onChange={() => pick(option)}
          />
          <b aria-hidden>{String.fromCharCode(65 + i)}</b>
          <span>{displayText(option)}</span>
        </label>
      ))}
      <button
        className="primary"
        disabled={!choice || busy}
        onClick={() => submit(choice)}
      >
        {label}
        <ArrowRight />
      </button>
    </fieldset>
  );
}

function Timer({ until, busy, expire }) {
  const [now, set] = useState(Date.now());
  const sent = useRef(false);
  const left = Math.max(0, Math.ceil((until - now) / 1000));
  useEffect(() => {
    const t = setInterval(() => set(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (!left && !busy && !sent.current) {
      sent.current = true;
      expire();
    }
  }, [left, busy, expire]);
  return (
    <strong className={"quiz-clock" + (left < 10 ? " ending" : "")}>
      <Hourglass /> {left}s remaining
    </strong>
  );
}

function Sprint({ a, c, submit }) {
  const [text, change] = useSaved(
    c.id + ":sprint:" + a.node + ":" + a.deadline,
    "",
  );
  const terms = a.jargon.filter((t) =>
    text.toLowerCase().includes(t.toLowerCase()),
  );
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        submit(text);
      }}
    >
      <h2>Explain it without the jargon</h2>
      <p>{a.scenario}</p>
      <p>
        What changes, and why? Use everyday actions. Try “When …, it …, so …”.
      </p>
      {a.jargon.length > 0 && (
        <small>Avoid these terms · {a.jargon.join(", ")}</small>
      )}
      <textarea
        rows={4}
        maxLength={1200}
        aria-label="Your plain-language explanation"
        value={text}
        onChange={(e) => change(e.target.value)}
        placeholder="When …"
      />
      {terms.length > 0 && !a.retryHint && (
        <small role="status">
          Try replacing “{terms[0]}” with what it does.
        </small>
      )}
      {a.retryHint && (
        <p className="quiz-note" role="status">
          {a.retryHint}
        </p>
      )}
      <button className="primary" disabled={!!c.busy || !text.trim()}>
        Check explanation
      </button>
    </form>
  );
}

function Derivation({ a, c }) {
  const [step, set] = useState(""),
    [steps, save] = useSaved(c.id + ":proof:" + a.exercise.question, []);
  return (
    <details>
      <summary>Potions · Check a derivation step</summary>
      <Brew steps={steps} />
      {steps.map((s, i) => (
        <p key={i}>
          {s.step} — {s.result}
        </p>
      ))}
      <input
        value={step}
        onChange={(e) => set(e.target.value)}
        aria-label="Your derivation step"
      />
      <button
        disabled={!step.trim() || !!c.busy}
        onClick={() =>
          c.act(
            {
              op: "step",
              uid: a.ref.unit_id,
              text: step,
              context: [
                a.exercise.question,
                steps.filter((s) => /^VALID/i.test(s.result)).slice(-5),
              ],
            },
            (v) => {
              save([...steps, { step, result: v.text }]);
              set("");
            },
          )
        }
      >
        Check step
      </button>
    </details>
  );
}

function logAnswer(c, a, answer, ok, confidence) {
  const log = read(c.id + ":log", []);
  log.push({
    uid: a.ref.unit_id,
    correct: ok,
    confidence,
    at: Date.now(),
    q: a.scenario || a.exercise?.question || a.concept,
    answer,
  });
  write(c.id + ":log", log);
  if (ok) return;
  if (confidence === "High") reaction("surprised");
  const last = read(c.id + ":patronum", 0);
  if (log.length - last >= 3 && log.slice(-3).every((e) => !e.correct)) {
    write(c.id + ":patronum", log.length);
    c.encourage();
  }
}

function Diagnostic({ c, a, end }) {
  const { d } = c;

  const submit = (answer) =>
    c.act(
      { op: "tier", stage: a.stage, answer },
      (v) => {
        if (v.stage === "complete")
          logAnswer(c, a, v.finding?.choice || answer, v.correct, "");
        if (v.repair) c.openNode(v.repair);
      },
      a.stage === "reason"
        ? "Checking the reasoning…"
        : "Checking your answer…",
    );
  const label = {
    prediction: "1 · Predict the outcome",
    reason: "2 · Explain the cause",
    sprint: "3 · Plain-language sprint",
    micro: "Prerequisite check",
    complete: "Diagnostic result",
  }[a.stage];
  const follow = a.repair || a.returnTo;
  if (a.needsReplacement)
    return (
      <section className="paper quiz-panel stack">
        <h2>{a.concept}</h2>
        <p>
          This question contains a placeholder choice. Replace it without
          affecting your score.
        </p>
        <button
          className="primary"
          disabled={!!c.busy}
          onClick={() =>
            c.act(
              {
                op: "diagnostic",
                node: a.node,
                override: read(c.id + ":unlocked", []).includes(a.node),
              },
              undefined,
              "Preparing a new scenario…",
            )
          }
        >
          Replace question
        </button>
        <button disabled={!!c.busy} onClick={end}>
          End diagnostic
        </button>
      </section>
    );
  return (
    <section className="paper quiz-panel stack">
      <div className="spread">
        <b>{label}</b>
        <button onClick={end} disabled={!!c.busy}>
          {a.stage === "complete" ? "Done" : "End diagnostic"}
        </button>
      </div>
      <small>{a.concept}</small>
      {a.deadline && (
        <Timer
          key={a.deadline}
          until={a.deadline * 1000}
          busy={c.busy}
          expire={() => submit("")}
        />
      )}
      {a.stage === "complete" ? (
        <>
          <h2>{a.result}</h2>
          {a.finding && (
            <div className="quiz-note">
              <b>
                {a.finding.observed
                  ? "Previously missed reasoning"
                  : "You chose"}
              </b>
              <p>{a.finding.choice}</p>
              <b>Correction</b>
              <p>{a.finding.correction}</p>
              <details>
                <summary>Source evidence</summary>
                <blockquote>{a.finding.quote}</blockquote>
                <button onClick={() => c.visit(a.ref.unit_id)}>
                  {place(a.ref)}
                </button>
              </details>
            </div>
          )}
          {a.feedback !== a.finding?.correction && <Rich>{a.feedback}</Rich>}
          {a.result === "Isolated slip" && (
            <p>
              You passed the prerequisite check. Its mastery stayed unchanged.
            </p>
          )}
          <b>Expected outcome</b>
          <Rich>{a.outcome}</Rich>
          <b>Why</b>
          <Rich>{a.explanation}</Rich>
          {follow && d.nodes[follow] ? (
            <button className="primary" onClick={() => c.openNode(follow)}>
              {a.repair ? "Repair" : "Return to"} {d.nodes[follow].title} →
            </button>
          ) : (
            <button className="primary" onClick={() => c.openNode(a.node)}>
              View progress on the map
            </button>
          )}
        </>
      ) : a.stage === "sprint" ? (
        <Sprint a={a} c={c} submit={submit} />
      ) : (
        <>
          {a.stage === "reason" && (
            <div className="quiz-note">
              <p>{a.scenario}</p>
              <small>You predicted · {a.predictionPick}</small>
            </div>
          )}
          {a.stage === "micro" && (
            <p className="quiz-note">
              Let’s check one earlier idea · <b>{a.probeTitle}</b>
            </p>
          )}
          <h2>{a.exercise.question}</h2>
          <Choices
            key={a.stage}
            options={a.exercise.options}
            submit={submit}
            busy={!!c.busy}
            label={
              a.stage === "prediction" ? "Next · Reasoning" : "Check answer"
            }
          />
        </>
      )}
    </section>
  );
}

function Question({ c, a, round, next, skip, end }) {
  const [confidence, setConfidence] = useState("Unsure");
  const [tip, T] = useState("");
  const done = a.stage === "complete",
    probe = a.stage === "probe",
    q = probe ? a.probe : a.exercise;
  const mode = round?.mode,
    total = round?.total || round?.ids.length || 1;
  const index = total - (round?.ids.length || 1) + 1;
  const hasNext = round?.ids.length > 1;
  const submit = (answer) => {
    if (probe)
      return c.act({ op: "advance", action: "teach", fresh: true, answer });
    if (mode === 4) {
      const jargon =
        Object.values<any>(c.d.nodes).find(
          (n) => n.ref.unit_id === a.ref.unit_id,
        )?.jargon || [];
      const term = jargon.find((t) =>
        answer.toLowerCase().includes(t.toLowerCase()),
      );
      if (term) {
        c.error("Explain what “" + term + "” does in everyday words.");
        return false;
      }
    }
    return c.act(
      { op: "check", answer, node: round?.node },
      (v) => {
        logAnswer(c, a, answer, v.correct, confidence);
        if (round)
          c.setRound({
            ...round,
            deadline: 0,
            hits: (round.hits || 0) + Number(v.correct),
          });
      },
      "Checking your answer…",
    );
  };
  const ok = a.correct ?? true;
  return (
    <section className="paper quiz-panel stack">
      <div className="spread">
        <b>
          {modes[mode] || "Daily practice"} · {index} of {total}
        </b>
        {(!done || hasNext) && (
          <button disabled={!!c.busy} onClick={end}>
            End quiz
          </button>
        )}
      </div>
      <progress max={total} value={index - Number(!done)} />
      <small>
        {mode === 5 ? tasks[index - 1] + " · " : ""}
        {a.concept || place(a.ref)}
      </small>
      {a.stage === "teaching" ? (
        <>
          <Rich>{a.explanation}</Rich>
          <div className="row">
            <button
              className="primary"
              disabled={!!c.busy}
              onClick={() => c.act({ op: "advance", action: "ask" })}
            >
              Start question
            </button>
            <button
              className="plain quiz-skip"
              disabled={!!c.busy}
              onClick={skip}
            >
              Skip this question →
            </button>
          </div>
        </>
      ) : (
        <>
          <h2>{displayText(q?.question || "")}</h2>
          {done ? (
            <>
              <div
                className={"quiz-note " + (ok ? "success" : "review")}
                role="status"
              >
                <b>{ok ? "Correct" : "Review this answer"}</b>
                {!ok && (
                  <>
                    <p>Your answer · {displayText(a.last_answer || "")}</p>
                    <p>Correct answer · {displayText(q.answer || "")}</p>
                  </>
                )}
                <Rich>{q.explanation || a.feedback}</Rich>
              </div>
              <button
                className="primary"
                disabled={!!c.busy}
                onClick={hasNext ? next : end}
              >
                {hasNext ? "Next question" : "Finish quiz"} <ArrowRight />
              </button>
              {round && (
                <small>
                  {round.hits || 0} of {index} correct
                </small>
              )}
            </>
          ) : (
            <>
              {round?.deadline > 0 && !probe && (
                <Timer
                  until={round.deadline}
                  busy={c.busy}
                  expire={() => submit("Time expired")}
                />
              )}
              {mode === 3 && (
                <details>
                  <summary>Flip to source</summary>
                  <Rich>{a.text}</Rich>
                </details>
              )}
              {q?.options?.length ? (
                <Choices options={q.options} submit={submit} busy={!!c.busy} />
              ) : (
                <>
                  {!probe && mode !== 4 && mode !== 6 && (
                    <button
                      disabled={!!c.busy}
                      onClick={() => c.act({ op: "choices" })}
                    >
                      Switch to multiple choice
                    </button>
                  )}
                  <Entry
                    c={c}
                    draftKey={q?.question}
                    label={mode === 6 ? "Record your answer" : "Your answer"}
                    submit={submit}
                  />
                </>
              )}
              <button
                className="plain quiz-skip"
                disabled={!!c.busy}
                onClick={skip}
              >
                Skip this question →
              </button>
              {mode === 5 && index === 2 && <Derivation a={a} c={c} />}
            </>
          )}
        </>
      )}
      <details>
        <summary>Study tools</summary>
        <div className="stack">
          {!done && (
            <label>
              Confidence
              <select
                value={confidence}
                onChange={(e) => setConfidence(e.target.value)}
              >
                {["Unsure", "High", "Guessing"].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
          )}
          <button onClick={() => c.visit(a.ref.unit_id)}>
            <BookOpen />
            View source
          </button>
          <button
            disabled={!!c.busy}
            onClick={() =>
              c.act(
                {
                  op: "simplify",
                  uid: a.ref.unit_id,
                  text: q?.question || a.concept,
                  context: a.last_answer,
                },
                (v) => T(v.text),
              )
            }
          >
            Teach another way
          </button>
          {tip && <Rich>{tip}</Rich>}
        </div>
      </details>
    </section>
  );
}

export default function Practice({ c }) {
  const { d, setRound } = c,
    a = d.activity;
  const daily = a && !a.diagnostic && !c.round && a.stage !== "complete";
  useEffect(() => {
    if (a) window.scrollTo(0, 0);
  }, [a?.stage, a?.ref.unit_id]);
  const [dailyQueue] = useState(() =>
    daily
      ? [
          a.ref.unit_id,
          ...d.queue
            .map((item) => item.uid)
            .filter((uid) => uid !== a.ref.unit_id)
            .slice(0, 4),
        ]
      : [],
  );
  const round =
    c.round ||
    (a && dailyQueue[0] === a.ref.unit_id && dailyQueue.length > 1
      ? { ids: dailyQueue, total: dailyQueue.length, hits: 0 }
      : null);
  const [chaos, chaosSet] = useState(false);
  const assigned = new Set(d.assigned);
  const refs = d.refs.filter((r) => assigned.has(r.unit_id));
  const missed = refs.filter((r) => d.stats[r.unit_id]?.outcome === "missed");
  const [notebook, showNotebook] = useState(false);
  const hall = () => c.go("Practice Hall");
  function end() {
    const finish = () => {
      setRound(null);
      hall();
    };
    if (a) c.act({ op: "end" }, finish, "Saving results…");
    else finish();
  }
  function start(r) {
    const mode = r.mode,
      position = (r.total || r.ids.length) - r.ids.length;
    if (mode === 2 && r.node && d.nodes[r.node]) {
      return c.act(
        {
          op: "diagnostic",
          node: r.node,
          override: read(c.id + ":unlocked", []).includes(r.node),
        },
        () => {
          setRound(null);
          c.resumePractice();
        },
        "Preparing prediction and reasoning…",
      );
    }
    const bonus = r.chaos && r.ids.length === r.bonus;
    return c.act(
      {
        op: "start",
        uid: r.ids[0],
        replace: a?.ref.unit_id,
        reason: modes[mode] || "Practice",
        oral: mode === 6,
        compare: r.compare,
        challenge:
          mode === 5
            ? tasks[position]
            : bonus
              ? "Rapid recall"
              : mode === 4
                ? "Simple explanation"
                : undefined,
      },
      () => {
        setRound({
          ...r,
          deadline: r.timed ? Date.now() + (bonus ? 30000 : 90000) : 0,
        });
        if (!c.practiceOpen) c.resumePractice();
        else window.scrollTo(0, 0);
      },
      "Preparing the question…",
    );
  }
  function begin(mode) {
    const pool = [...(mode === 1 ? missed : refs)];
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    if (!pool.length) return c.error("Assign a source in Study Planner first.");
    const count =
      mode === 5 ? 3 : mode < 2 ? Math.min(pool.length, chaos ? 6 : 5) : 1;
    const ids = Array.from(
      { length: count },
      (_, i) => pool[i % pool.length].unit_id,
    );
    start({
      mode,
      started: Date.now(),
      ids,
      total: count,
      hits: 0,
      timed: mode === 5 || chaos,
      chaos,
      bonus: 1 + Math.floor(Math.random() * count),
      compare:
        pool.find((r) => r.document_id !== pool[2 % pool.length].document_id)
          ?.unit_id || ids[0],
    });
  }
  const pending = !!(a || round);
  const open = c.practiceOpen && pending;
  const timed = a?.deadline || round?.deadline;
  const fragile = Object.keys(d.nodes).filter((k) => d.nodes[k].fragile);
  const errors = read(c.id + ":log", [])
    .filter((e) => !e.correct)
    .reverse();
  const descriptions = [
    "Up to five multiple-choice questions",
    missed.length
      ? missed.length + " passages to revisit"
      : "No missed passages",
    "Choose a topic on the map",
    "Flip and recall",
    "Explain it to a Muggle",
    "Three timed Triwizard trials",
    "Speak your answer",
    "Revisit past answers",
    "Open your study plan",
  ];
  return (
    <>
      {pending && (
        <Activity mode={open ? "visible" : "hidden"}>
          <div className="practice-return">
            <button disabled={!!c.busy} onClick={hall}>
              <ArrowLeft /> Back to Practice Hall
            </button>
            {timed ? (
              <small>The timer keeps running while you’re away.</small>
            ) : null}
          </div>
          {a?.diagnostic ? (
            <Diagnostic c={c} a={a} end={end} />
          ) : a ? (
            <Question
              key={
                a.ref.unit_id +
                ":" +
                a.stage +
                ":" +
                a.exercise?.question +
                ":" +
                round?.ids.length
              }
              a={a}
              c={c}
              round={round}
              end={end}
              skip={() => {
                if (round && round.ids.length > 1) {
                  return start({
                    ...round,
                    total: round.total || round.ids.length,
                    ids: round.ids.slice(1),
                  });
                }
                const pool = (round?.mode === 1 ? missed : refs).filter(
                  (item) => item.unit_id !== a.ref.unit_id,
                );
                if (pool.length && (!round || round.total === 1)) {
                  const pick = pool[Math.floor(Math.random() * pool.length)];
                  return start({
                    ...(round || {
                      mode: 0,
                      hits: 0,
                      timed: false,
                      chaos: false,
                    }),
                    started: Date.now(),
                    ids: [pick.unit_id],
                    total: 1,
                    compare: pick.unit_id,
                  });
                }
                return end();
              }}
              next={() =>
                start({
                  ...round,
                  total: round.total || round.ids.length,
                  ids: round.ids.slice(1),
                })
              }
            />
          ) : (
            <section className="paper quiz-panel stack">
              <h2>{modes[round.mode]}</h2>
              <button
                className="primary"
                disabled={!!c.busy}
                onClick={() => start(round)}
              >
                Continue practice
              </button>
              <button onClick={end}>End quiz</button>
            </section>
          )}
        </Activity>
      )}
      {!open &&
        (notebook ? (
          <section className="paper quiz-panel stack">
            <button onClick={() => showNotebook(false)}>
              <ArrowLeft /> Back to Practice Hall
            </button>
            <h1>Mistake notebook</h1>
            {!errors.length && <p>No practice mistakes recorded yet.</p>}
            {errors.map((e, i) => (
              <button key={i} onClick={() => c.visit(e.uid)}>
                {e.q} · Your answer — {e.answer}
              </button>
            ))}
          </section>
        ) : (
          <>
            <h1 className="ribbon">Practice Hall</h1>
            {pending && (
              <section className="paper spread practice-resume">
                <div>
                  <b>
                    {a?.diagnostic
                      ? modes[2]
                      : modes[round?.mode] || "Daily practice"}
                  </b>
                  <div>{a?.concept || "Your current session"}</div>
                  <small>
                    {timed
                      ? "The timer keeps running."
                      : "Your place is saved."}{" "}
                    End this session to start another.
                  </small>
                </div>
                <button
                  className="primary"
                  disabled={!!c.busy}
                  onClick={c.resumePractice}
                >
                  Resume practice <ArrowRight />
                </button>
                <button disabled={!!c.busy} onClick={end}>
                  End session
                </button>
              </section>
            )}
            {fragile.map((k) => (
              <button
                key={k}
                className="quiz-note review"
                onClick={() => c.openNode(k)}
              >
                <ShieldAlert />
                Repair {d.nodes[k].title} →
              </button>
            ))}
            {!refs.length && (
              <button onClick={() => c.go("Workspace")}>
                Open study materials
              </button>
            )}
            <div className="grid3 challenges">
              {[...modes, "Mistake notebook", "Spaced repetition"].map(
                (title, i) => {
                  const Icon = icons[i];
                  const starts = i < 7 && i !== 2;
                  return (
                    <button
                      key={title}
                      className="paper"
                      disabled={
                        !!c.busy ||
                        (starts &&
                          (pending ||
                            !refs.length ||
                            (i === 1 && !missed.length)))
                      }
                      onClick={() => {
                        if (i === 2) c.go("Marauder’s Map");
                        else if (i === 7) showNotebook(true);
                        else if (i === 8) c.go("Study Planner");
                        else begin(i);
                      }}
                    >
                      <Icon />
                      <span aria-hidden className="challenge-art" />
                      <h2>{title}</h2>
                      {descriptions[i]}
                    </button>
                  );
                },
              )}
            </div>
            {!pending && !!refs.length && (
              <label className="wood choice">
                <input
                  type="checkbox"
                  checked={chaos}
                  onChange={(e) => chaosSet(e.target.checked)}
                />{" "}
                Peeves’ timed challenge
              </label>
            )}
          </>
        ))}
    </>
  );
}
