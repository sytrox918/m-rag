"use client";
import React, { useState, useEffect } from "react";
import {
  dailyPlan,
  api,
  Entry,
  Rich,
  place,
  clip,
  read,
  write,
  useSaved,
} from "./core";
import { Brew, reaction } from "./magic";
import { motion } from "motion/react";
import {
  LockKeyhole,
  ScrollText,
  AudioLines,
  BookOpen,
  Hourglass,
  Brain,
  MessageCircle,
  Layers,
  NotebookPen,
  Clock,
} from "lucide-react";
const games = [
  "Quick quiz",
  "Adaptive quiz",
  "Two-tier diagnostic",
  "Flashcards",
  "Muggle Studies Translation",
  "Triwizard mock exam",
  "Oral examination",
  "Mistake notebook",
  "Spaced repetition",
];
const icons = [
  ScrollText,
  Brain,
  Layers,
  BookOpen,
  MessageCircle,
  Hourglass,
  AudioLines,
  NotebookPen,
  Clock,
];
function Planner({ c }) {
  const { d, id } = c;
  const [view, setView] = useState("Today");
  const [min, M] = useState(d.minutes),
    [exam, E] = useState(d.exam || ""),
    [goal, G] = useState(d.goal),
    [cram, C] = useState(false),
    [scope, S] = useState<any>(d.scope);
  const assigned = new Set(d.assigned);
  const refs = d.refs.filter((r) => assigned.has(r.unit_id));
  const pick = (u) => d.refs.find((r) => r.unit_id === u);
  const concepts = refs.filter((r) => r.concept);
  const openMap = (key) => {
    write(id + ":node", key);
    sessionStorage.setItem(id + ":mapTarget", key);
    c.go("Marauder’s Map");
  };
  const urgent =
    d.exam &&
    Date.parse(d.exam + "T00:00:00") - Date.now() < 172800000 &&
    Date.parse(d.exam + "T23:59:59") > Date.now();
  const candidates = d.candidates || d.queue;
  const important = new Set(
    Object.values<any>(d.nodes).flatMap((n) =>
      n.parents.map((p) => d.nodes[p]?.ref.unit_id),
    ),
  );

  const prioritized = candidates.filter((i) => {
    if (!urgent || !cram) return true;
    const stats = d.stats[i.uid];
    return (
      stats?.outcome === "missed" ||
      (!stats?.tests &&
        !stats?.taught &&
        (/matches your goal/i.test(i.reason) ||
          important.has(i.uid) ||
          Object.values<any>(d.nodes).some(
            (n) => n.ref.unit_id === i.uid && n.parents.length > 1,
          )))
    );
  });
  const { items, activityCount, pending } = dailyPlan(d, min, prioritized);
  function launch(r, reason = "Assigned passage still uncovered") {
    if (d.activity)
      return d.activity.ref.unit_id === r.unit_id
        ? c.go("Practice Hall")
        : c.visit(r.unit_id);
    if (r.concept && reason.startsWith("Assigned passage"))
      reason = "New concept";
    c.act({ op: "start", uid: r.unit_id, reason }, () => c.go("Practice Hall"));
  }
  const unseen = refs.filter(
    (r) => !d.stats[r.unit_id]?.taught && !d.stats[r.unit_id]?.tests,
  );
  const first = d.activity?.ref || (items.length ? pick(items[0].uid) : null);
  const save = (minutes) =>
    c.act({ op: "plan", minutes, exam, goal, scope }, () => setView("Today"));
  return (
    <>
      <div className="planner">
        <div className="study-views wood" role="group" aria-label="Plan views">
          {["Today", "Schedule", "Coverage"].map((label) => (
            <button
              key={label}
              aria-current={view === label ? "page" : undefined}
              onClick={() => setView(label)}
            >
              {label}
            </button>
          ))}
        </div>
        {view === "Today" && (
          <div className="plan-room">
            <aside className="paper stack owl-post decor">
              <h2>Owl Post</h2>
              <small>
                {items.filter((i) => /spaced recall/i.test(i.reason)).length}{" "}
                spaced reviews today
              </small>
              <div className="owl" />
              <p>Dear {c.who},</p>
              {first ? (
                <>
                  <p>
                    {d.activity ? "You left off at" : "Begin with"}{" "}
                    <b>{first.concept || place(first)}</b>. Try explaining it
                    from memory before looking at your notes.
                  </p>
                  <button
                    className="gold"
                    disabled={!!c.busy}
                    onClick={() => launch(first, items[0]?.reason)}
                  >
                    {d.activity ? "Resume activity" : "Start studying"}
                  </button>
                </>
              ) : (
                <p>
                  {refs.length
                    ? "Your owl has no more assignments for today."
                    : "Add materials at your desk to receive your first assignment."}
                </p>
              )}
              <button onClick={() => c.go("Workspace")}>Reading desk</button>
            </aside>
            <section className="paper stack agenda">
              <div className="spread">
                <h1>Today’s plan</h1>
                <span>
                  {new Date().toLocaleDateString(undefined, {
                    weekday: "long",
                    day: "numeric",
                    month: "short",
                  })}
                </span>
              </div>
              <div className="spread">
                <span>
                  {activityCount}{" "}
                  {activityCount === 1 ? "activity" : "activities"} · about{" "}
                  {activityCount * 4} min
                </span>
                <button onClick={() => setView("Schedule")}>
                  {d.minutes} min daily · Edit
                </button>
              </div>
              <details>
                <summary>Why this plan?</summary>Past errors come first,
                followed by spaced recall, taught passages, and gaps. Your goal
                prioritizes related passages. Each activity is estimated at four
                minutes.
              </details>
              {urgent && (
                <button
                  className="knight"
                  aria-pressed={cram}
                  onClick={() => C(!cram)}
                >
                  Knight Bus ·{" "}
                  {cram
                    ? "Show all activities"
                    : "Prioritize mistakes and high-weight gaps"}
                </button>
              )}
              {d.pausedClip && !d.activity && (
                <details>
                  <summary>Earlier clip saved · {clip(d.pausedClip)}</summary>
                  <button
                    onClick={() =>
                      c.act({ op: "resumeClip" }, () => c.go("Practice Hall"))
                    }
                  >
                    Resume earlier clip
                  </button>
                </details>
              )}
              {d.activity && (
                <div className="row">
                  <button
                    className="primary"
                    onClick={() => c.go("Practice Hall")}
                  >
                    Resume · {d.activity.ref.concept || place(d.activity.ref)}
                  </button>
                  {d.activity.stage !== "complete" && (
                    <button
                      onClick={() =>
                        c.act({ op: "skip", uid: d.activity.ref.unit_id }, () =>
                          c.setRound(null),
                        )
                      }
                    >
                      Skip current activity
                    </button>
                  )}
                </div>
              )}
              {items.map((i, index) => {
                const r = pick(i.uid),
                  node = d.nodes[r?.concept_id];
                return (
                  <article
                    className={
                      (d.skipDays?.[i.uid] || 0) >= 3 ? "task howler" : "task"
                    }
                    key={i.uid}
                  >
                    <b>{r.concept || place(r)}</b>
                    <p>
                      {/spaced recall/i.test(i.reason) ? "Owl Post · " : ""}
                      {i.reason} · 4 min
                    </p>
                    {node && (
                      <div className="concept-details">
                        <div className="row">
                          {node.parents.length ? "Prerequisites" : "Foundation"}
                          {node.parents.map((key) => (
                            <button onClick={() => openMap(key)} key={key}>
                              {d.nodes[key].title}
                            </button>
                          ))}
                        </div>
                        <button
                          title={r.source_name}
                          onClick={() => c.visit(i.uid)}
                        >
                          Watch {clip(r)}
                        </button>
                        <button onClick={() => openMap(r.concept_id)}>
                          View on map
                        </button>
                      </div>
                    )}

                    <div className="row">
                      {!(d.activity && node) && (
                        <button
                          className={!d.activity && !index ? "primary" : ""}
                          onClick={() => launch(pick(i.uid), i.reason)}
                        >
                          {d.activity && d.activity.ref.unit_id !== i.uid
                            ? "Read passage"
                            : "Start now"}
                        </button>
                      )}
                      <button
                        onClick={() =>
                          c.act({ op: "skip", uid: i.uid }, () => {
                            c.O({
                              uid: i.uid,
                              text: "Skipped " + place(pick(i.uid)),
                            });
                          })
                        }
                      >
                        Skip until tomorrow
                      </button>
                    </div>
                    {(d.skipDays?.[i.uid] || 0) >= 3 && (
                      <strong>
                        Howler · Skipped {d.skipDays?.[i.uid] || 0} days in a
                        row
                      </strong>
                    )}
                  </article>
                );
              })}
              {!items.length &&
                !Object.values<any>(d.lectureStatus || {}).some(
                  (s) => s.status !== "ready",
                ) && (
                  <p>
                    {urgent && cram
                      ? "No high-priority gaps or mistakes remain."
                      : refs.length
                        ? "Nothing else is due. Open Coverage to choose a passage."
                        : "Add a source at your reading desk to build a study plan."}
                  </p>
                )}
              {d.events
                .filter(
                  (e) =>
                    e[1] === "correct" &&
                    new Date(e[2] * 1000).toDateString() ===
                      new Date().toDateString(),
                )
                .map((e, i) => (
                  <small key={i}>✓ {place(pick(e[0]))}</small>
                ))}
            </section>
            <aside className="paper stack roadmap decor">
              <h2>
                {c.lore === "hogwarts" ? "O.W.L. roadmap" : "Study roadmap"}
              </h2>
              {d.goal && (
                <p>
                  <b>Goal</b>
                  <br />
                  {d.goal}
                </p>
              )}
              {d.exam && (
                <p>
                  <b>Exam date</b>
                  <br />
                  {d.exam}
                </p>
              )}
              <div>
                <b>Material covered</b>
                <progress
                  aria-label="Material covered"
                  value={refs.length - unseen.length}
                  max={refs.length || 1}
                />
                <small>
                  {refs.length - unseen.length} of {refs.length} studied
                </small>
              </div>
              <button onClick={() => setView("Coverage")}>View coverage</button>
              {concepts.length > 0 && (
                <button onClick={() => c.go("Marauder’s Map")}>
                  Explore prerequisites
                </button>
              )}
            </aside>
          </div>
        )}
        {view === "Schedule" && (
          <section className="paper stack">
            <h1>Study schedule</h1>
            <label className="time-dial">
              <span
                className="turner"
                style={{ transform: "rotate(" + min * 6 + "deg)" }}
              >
                <Hourglass />
              </span>
              Daily minutes · {min}
              <input
                type="range"
                min={5}
                max={90}
                step={5}
                value={min}
                onChange={(e) => M(+e.target.value)}
              />
            </label>
            <details open>
              <summary>
                Today’s queue preview · {activityCount}{" "}
                {activityCount === 1 ? "activity" : "activities"}
              </summary>
              <ol className="queue-preview">
                {pending === 1 && (
                  <li>
                    Resume · {d.activity.ref.concept || place(d.activity.ref)}
                  </li>
                )}
                {items.map((i) => (
                  <li key={i.uid}>
                    {pick(i.uid)?.concept || place(pick(i.uid))}
                  </li>
                ))}
              </ol>
            </details>
            <div
              className="presets"
              role="group"
              aria-label="Daily study minutes"
            >
              {[15, 30, 45, 60].map((minutes) => (
                <button
                  key={minutes}
                  aria-pressed={min === minutes}
                  onClick={() => M(minutes)}
                >
                  {minutes}
                </button>
              ))}
            </div>
            <small>
              Up to {Math.floor(min / 4)} activities at 4 minutes each
            </small>
            <label>
              Goal
              <input value={goal} onChange={(e) => G(e.target.value)} />
            </label>
            <label>
              Exam date
              <input
                type="date"
                value={exam}
                onChange={(e) => E(e.target.value)}
              />
            </label>
            {Array.from(new Set<string>(d.refs.map((r) => r.document_id))).map(
              (k) => (
                <div key={k}>
                  <label>
                    <input
                      type="checkbox"
                      checked={!!scope[k]}
                      onChange={() => {
                        let next = { ...scope };
                        if (next[k]) delete next[k];
                        else next[k] = [null, null];
                        S(next);
                      }}
                    />
                    {d.refs.find((r) => r.document_id === k).source_name}
                  </label>
                  {scope[k] && (
                    <div className="row">
                      {["From", "To"].map((l, i) => (
                        <input
                          key={l}
                          type="number"
                          min={0}
                          aria-label={l}
                          placeholder={l}
                          value={scope[k][i] ?? ""}
                          onChange={(e) =>
                            S({
                              ...scope,
                              [k]: scope[k].map((v, j) =>
                                i === j
                                  ? e.target.value === ""
                                    ? null
                                    : +e.target.value
                                  : v,
                              ),
                            })
                          }
                        />
                      ))}
                    </div>
                  )}
                </div>
              ),
            )}
            <small>
              Pages, slides or minutes. Blank means the whole source.
            </small>
            <button
              disabled={!Object.keys(scope).length}
              className="primary"
              onClick={() => save(min)}
            >
              Save study plan
            </button>
          </section>
        )}
        {view === "Coverage" && (
          <section className="paper stack">
            <h1>{concepts.length ? "Study coverage" : "Passage coverage"}</h1>
            {!!concepts.length && (
              <details open>
                <summary>{concepts.length} lecture concepts</summary>
                {concepts.map((r) => (
                  <article className="concept-index" key={r.unit_id}>
                    <button onClick={() => openMap(r.concept_id)}>
                      {r.concept}
                    </button>
                    <button onClick={() => c.visit(r.unit_id)}>
                      {clip(r)}
                    </button>
                  </article>
                ))}
              </details>
            )}
            <p>
              {refs.length - unseen.length} of {refs.length} study units covered
            </p>
            <div className="blocks">
              {refs.map((r) => {
                const s = d.stats[r.unit_id],
                  status = s?.outcome || (s?.taught ? "taught" : "uncovered");
                return (
                  <button
                    key={r.unit_id}
                    className={status}
                    aria-label={place(r) + " " + status}
                    title={place(r) + " · " + status}
                    onClick={() =>
                      launch(
                        r,
                        s?.tests
                          ? "Review"
                          : "Assigned passage still uncovered",
                      )
                    }
                  />
                );
              })}
            </div>
            <small>
              Gray · uncovered / Blue · taught / Red · missed / Green · recalled
            </small>
            <details className="restricted">
              <summary>Restricted Section · {unseen.length} locked</summary>
              <div className="thread">
                {unseen.map((r) => (
                  <button key={r.unit_id} onClick={() => c.visit(r.unit_id)}>
                    <LockKeyhole />
                    {place(r)}
                  </button>
                ))}
              </div>
            </details>
          </section>
        )}
      </div>
    </>
  );
}
function PracticeChoices({ options, submit, busy, probe }) {
  const [choice, pick] = useState("");
  return (
    <fieldset className="practice-choices" disabled={busy}>
      <legend>Choose one answer</legend>
      {options.map((option, index) => (
        <label key={option}>
          <input
            type="radio"
            name="practice-answer"
            checked={choice === option}
            onChange={() => pick(option)}
          />
          <b aria-hidden>{String.fromCharCode(65 + index)}</b>
          <span>{option}</span>
        </label>
      ))}
      <button
        className="primary"
        disabled={!choice || busy}
        onClick={() => submit(choice)}
      >
        {probe ? "Check reasoning" : "Check answer"}
      </button>
    </fieldset>
  );
}
function Activity({ c, round, setRound }) {
  const a = c.d.activity,
    r = a.ref,
    [confidence, H] = useState("Unsure"),
    [step, S] = useState(""),
    [steps, D] = useSaved(
      c.id + ":steps:" + r.unit_id + ":" + a.exercise?.question,
      [],
    ),
    [tip, T] = useState(""),
    [back, B] = useState(false);
  const [seconds, L] = useState(
    Math.max(0, Math.ceil(((round?.deadline || 0) - Date.now()) / 1000)),
  );
  const [tier, Y] = useSaved(
    c.id + ":tier:" + r.unit_id + ":" + round?.started,
    null,
  );
  const challenge = round?.mode;

  useEffect(() => {
    if (!round?.deadline) return;
    const t = setInterval(
      () => L(Math.max(0, Math.ceil((round?.deadline - Date.now()) / 1000))),
      500,
    );
    return () => clearInterval(t);
  }, [round?.deadline]);
  const advance = async (action, answer = "") => {
    const result = await c.act(
      {
        op: "advance",
        action,
        answer,
        node: round?.node,
        fresh: action === "teach" && a.stage === "probe",
      },
      (v) => {
        if (action === "decide") {
          if (round?.deadline) setRound({ ...round, deadline: 0 });
          const ok = v.stage === "complete";
          const log = read(c.id + ":log", []);
          log.push({
            uid: r.unit_id,
            correct: ok,
            confidence,
            at: Date.now(),
            q: a.exercise.question,
            answer,
          });
          write(c.id + ":log", log);
          if (!ok) {
            c.O({ text: "Revisit " + place(r), uid: r.unit_id });
            if (confidence === "High") reaction("surprised");
            const last = read(c.id + ":patronum", 0);
            if (
              log.length - last >= 3 &&
              log.slice(-3).every((e) => !e.correct)
            ) {
              write(c.id + ":patronum", log.length);
              c.encourage();
            }
          }
        }
      },
      a.stage === "probe"
        ? "Casting Riddikulus… Stirring a clearer explanation counter-clockwise…"
        : "Checking your understanding…",
    );
    return result;
  };
  async function done() {
    if (await c.act({ op: "finish" })) {
      if (round?.ids?.length > 1) {
        const ids = round.ids.slice(1);
        setRound({ ...round, ids, deadline: 0 });
      } else setRound(null);
    }
  }
  const probe = a.stage === "probe";
  const locked =
    round?.deadline > 0 &&
    Date.now() > round.deadline &&
    !probe &&
    a.stage === "question";
  const currentQuestion = probe ? a.probe : a.exercise;
  const question = currentQuestion?.question;
  return (
    <article className="paper stack test">
      <div className="spread">
        <h2>
          {probe
            ? "Pensieve · diagnostic"
            : a.concept || games[challenge] || "Daily practice"}
        </h2>
        <b>{round?.ids?.length || 1} left</b>
      </div>
      {round?.deadline > 0 && (
        <strong>
          {challenge === 5
            ? [
                "Third Task · Cross-chapter synthesis",
                "Second Task · Deep derivation",
                "First Task · Rapid recall",
              ][round.ids.length - 1]
            : round.chaos && round.ids.length === round.bonus
              ? "Peeves’ surprise bonus"
              : "Chaos drill"}{" "}
          · {seconds}s
        </strong>
      )}
      {a.stage === "teaching" ? (
        <>
          <h3>{a.method}</h3>
          <Rich>{a.explanation}</Rich>
          {a.related && (
            <button onClick={() => c.visit(a.related.unit_id)}>
              {place(a.related)}
            </button>
          )}
          <button
            className="primary"
            disabled={!!c.busy}
            onClick={() => advance("ask")}
          >
            Check my understanding
          </button>
        </>
      ) : a.stage === "complete" ? (
        <>
          <h2>Correct!</h2>
          <Rich>{a.exercise.explanation}</Rich>
          <button className="primary" onClick={done}>
            Continue →
          </button>
        </>
      ) : (
        <motion.div layout className={probe ? "pensieve stack" : "stack"}>
          {probe && (
            <>
              <p>{a.exercise.question}</p>
              <blockquote>{a.last_answer}</blockquote>
              <div className="bowl" />
              <h3>Pensieve · one smaller idea</h3>
              <p>
                Answer this diagnostic to cast Riddikulus and try a fresh check.
              </p>
            </>
          )}
          {!probe && a.explanation && a.last_answer && (
            <div className="pensieve">
              <h3>Riddikulus · {a.method}</h3>
              <Rich>{a.explanation}</Rich>
            </div>
          )}
          {challenge === 2 && !probe && !tier?.done ? (
            <>
              {!tier ? (
                <button
                  onClick={() =>
                    c.act({ op: "diagnostic", uid: r.unit_id }, (v) => Y(v))
                  }
                >
                  Begin prediction
                </button>
              ) : (
                <>
                  {[tier.pick ? "reason" : "prediction"].map((k) => (
                    <div key={k}>
                      <Rich>{tier[k].question}</Rich>
                      {[tier[k].correct, ...tier[k].wrong].sort().map((x) => (
                        <button
                          key={x}
                          onClick={() => {
                            if (!tier.pick) Y({ ...tier, pick: x });
                            else {
                              const ok =
                                x === tier.reason.correct &&
                                tier.pick === tier.prediction.correct;
                              Y({ ...tier, done: true });
                              c.error(
                                ok
                                  ? "Both tiers correct. Verify your recall."
                                  : "Review the reason: " + tier.reason.correct,
                              );
                              if (!ok) advance("decide", "I do not know.");
                            }
                          }}
                        >
                          {x}
                        </button>
                      ))}
                    </div>
                  ))}
                </>
              )}
            </>
          ) : (
            <>
              <Rich>{question}</Rich>
              {challenge === 3 && (
                <button onClick={() => B(!back)}>
                  {back ? a.text : "Flip to source passage"}
                </button>
              )}
              {challenge === 4 && (
                <p>Use everyday action words. Explain what changes and why.</p>
              )}
              <div className="row">
                <small>Confidence</small>
                {["High", "Unsure", "Guessing"].map((x) => (
                  <button
                    key={x}
                    aria-pressed={x === confidence}
                    onClick={() => H(x)}
                  >
                    {x}
                  </button>
                ))}
              </div>
              {locked ? (
                <button
                  onClick={() => {
                    advance("decide", "Time expired without an answer.");
                  }}
                >
                  Time is up · Review this question
                </button>
              ) : currentQuestion?.options?.length ? (
                <PracticeChoices
                  key={question}
                  options={currentQuestion.options}
                  busy={!!c.busy}
                  probe={probe}
                  submit={(answer) =>
                    advance(probe ? "teach" : "decide", answer)
                  }
                />
              ) : (
                <>
                  {!probe && challenge !== 4 && challenge !== 6 && (
                    <button
                      disabled={!!c.busy}
                      onClick={() =>
                        c.act(
                          { op: "choices" },
                          undefined,
                          "Preparing four choices…",
                        )
                      }
                    >
                      Switch this question to MCQ
                    </button>
                  )}
                  <Entry
                    key={question}
                    c={c}
                    draftKey={question}
                    label={
                      challenge === 6
                        ? "Record or type your answer"
                        : "Your answer"
                    }
                    submit={(answer) => {
                      const jargon =
                        Object.values<any>(c.d.nodes).find(
                          (n) => n.ref.unit_id === r.unit_id,
                        )?.jargon || [];
                      if (
                        !probe &&
                        challenge === 4 &&
                        jargon.some((t) =>
                          answer.toLowerCase().includes(t.toLowerCase()),
                        )
                      ) {
                        c.error(
                          "Try everyday words instead of " + jargon.join(", "),
                        );
                        return false;
                      }
                      return advance(probe ? "teach" : "decide", answer);
                    }}
                  />
                </>
              )}
              <details>
                <summary>Potions cauldron · check steps</summary>
                <Brew steps={steps} />
                {steps.map((s, i) => (
                  <p
                    key={i}
                    className={
                      s.result.startsWith("VALID") ? "lit" : "pensieve"
                    }
                  >
                    {s.step} — {s.result}
                  </p>
                ))}
                <input
                  aria-label="Next derivation step"
                  placeholder="Write one step, then check it…"
                  value={step}
                  onChange={(e) => S(e.target.value)}
                />
                <button
                  disabled={!step.trim() || !!c.busy}
                  onClick={() =>
                    c.act(
                      {
                        op: "step",
                        uid: r.unit_id,
                        text: step,
                        context: [
                          question,
                          steps
                            .filter((s) => /^VALID\b/i.test(s.result))
                            .map((s) => s.step)
                            .slice(-6),
                        ],
                      },
                      (v) => {
                        D([...steps, { step, result: v.text }]);
                        S("");
                      },
                    )
                  }
                >
                  Check step
                </button>
              </details>
            </>
          )}
        </motion.div>
      )}
      <div className="row">
        <button onClick={() => c.visit(r.unit_id)}>View original source</button>
        <button
          onClick={() =>
            c.act({ op: "simplify", uid: r.unit_id, text: question }, (v) =>
              T(v.text),
            )
          }
        >
          Riddikulus
        </button>
        {a.stage !== "complete" && (
          <button
            onClick={() =>
              c.act({ op: "skip", uid: r.unit_id }, () => {
                setRound(null);
                c.O({ uid: r.unit_id, text: "Skipped " + place(r) });
              })
            }
          >
            Skip until tomorrow
          </button>
        )}
      </div>
      <Rich>{tip}</Rich>
    </article>
  );
}
export default function Learn({ c, planner }) {
  const { round, setRound } = c;
  const [chaos, C] = useState(false),
    [mistakes, M] = useState(false);
  const d = c.d,
    refs = d.refs.filter((r) => d.assigned.includes(r.unit_id));
  function begin(mode) {
    if (mode === 8) return c.go("Study Planner");
    if (mode === 7) return M(true);
    const ids = refs.map((r) => r.unit_id);
    if (mode === 1)
      ids.sort(
        (a, b) =>
          Number(d.stats[b]?.outcome === "missed") -
          Number(d.stats[a]?.outcome === "missed"),
      );
    else ids.sort(() => Math.random() - 0.5);
    const count =
      (mode === 5 ? 3 : mode === 0 || mode === 1 ? 5 : 1) +
      (chaos && mode !== 5 ? 1 : 0);
    if (!ids.length)
      return c.error("Assign your first source in the study planner.");
    while (ids.length < count) ids.push(ids[0]);
    setRound({
      mode,
      started: Date.now(),
      ids: ids.slice(0, count),
      timed: mode === 5 || chaos,
      chaos,
      bonus: 1 + Math.floor(Math.random() * count),
      compare:
        ids.find(
          (uid) =>
            refs.find((r) => r.unit_id === uid)?.document_id !==
            refs.find((r) => r.unit_id === ids[2])?.document_id,
        ) || ids[0],
    });
  }
  if (planner) return <Planner c={c} />;
  if (d.activity)
    return (
      <Activity
        key={d.activity.ref.unit_id + ":" + d.activity.exercise?.question}
        c={c}
        round={round}
        setRound={setRound}
      />
    );
  if (round)
    return (
      <section className="paper test stack">
        <h1>{games[round.mode]}</h1>
        {round.mode === 5 && (
          <h2>
            {
              [
                "Third Task · Cross-chapter synthesis",
                "Second Task · Deep derivation",
                "First Task · Rapid recall",
              ][round.ids.length - 1]
            }
          </h2>
        )}
        <p>{place(refs.find((r) => r.unit_id === round.ids[0]))}</p>
        <button
          className="primary"
          onClick={() =>
            c.act(
              {
                op: "start",
                uid: round.ids[0],
                reason: games[round.mode],
                oral: round.mode === 6,
                compare: round.compare,
                challenge:
                  round.chaos &&
                  round.mode !== 5 &&
                  round.ids.length === round.bonus
                    ? "Rapid recall"
                    : round.warm
                      ? "Warm-up"
                      : round.mode === 4
                        ? "Simple explanation"
                        : round.mode === 5
                          ? ["Synthesis", "Deep derivation", "Rapid recall"][
                              round.ids.length - 1
                            ]
                          : null,
              },
              () =>
                setRound({
                  ...round,
                  deadline: round.timed
                    ? Date.now() +
                      (round.chaos && round.ids.length === round.bonus
                        ? 30000
                        : 90000)
                    : 0,
                }),
            )
          }
        >
          Begin question
        </button>
        <button onClick={() => setRound(null)}>End practice</button>
      </section>
    );
  if (mistakes)
    return (
      <section className="paper stack">
        <h1>Mistake notebook</h1>
        {!read(c.id + ":log", []).some((e) => !e.correct) && (
          <p>No practice mistakes recorded yet.</p>
        )}
        {read(c.id + ":log", [])
          .filter((e) => !e.correct)
          .map((e, i) => (
            <button key={i} onClick={() => c.visit(e.uid)}>
              {e.q} · {e.answer}
            </button>
          ))}
        <button onClick={() => M(false)}>Back</button>
      </section>
    );
  return (
    <>
      <h1 className="ribbon">Practice Hall</h1>
      <div className="grid3 challenges">
        {games.map((g, i) => {
          const Icon = icons[i];
          return (
            <motion.button
              key={g}
              className="paper"
              whileHover={{ y: -3 }}
              onClick={() => begin(i)}
            >
              <Icon />
              <span aria-hidden className="challenge-art" />
              <h2>{g}</h2>
              {
                [
                  "Five multiple-choice questions",
                  "Review weak passages",
                  "Prediction and reasoning",
                  "Flip and recall",
                  "Use plain language",
                  "Three timed trials",
                  "Speak your answer",
                  "Revisit past errors",
                  dailyPlan(d).activityCount + " activities due",
                ][i]
              }
            </motion.button>
          );
        })}
      </div>
      <label className="wood choice">
        <input
          type="checkbox"
          checked={chaos}
          onChange={(e) => C(e.target.checked)}
        />{" "}
        Peeves’ timed chaos drill
      </label>
    </>
  );
}
