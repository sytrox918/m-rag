"use client";
import { useState } from "react";
import { dailyPlan, place, clip, write } from "./core";
import { Hourglass, LockKeyhole } from "lucide-react";
import Practice from "./practice";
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
        ? c.resumePractice()
        : c.visit(r.unit_id);
    if (r.concept && reason.startsWith("Assigned passage"))
      reason = "New concept";
    c.act({ op: "start", uid: r.unit_id, reason }, () => c.resumePractice());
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
                      c.act({ op: "resumeClip" }, () => c.resumePractice())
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
                    onClick={() => c.resumePractice()}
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
export default function Learn({ c, planner }) {
  return planner ? <Planner c={c} /> : <Practice c={c} />;
}
