"use client";
import { ResponsiveContainer, AreaChart, Area, XAxis, Tooltip } from "recharts";
import React, { useState } from "react";
import Parchment from "./parchment";
import "./parchment.css";
import {
  sourceTitle,
  place,
  read,
  write,
  grade,
  percent,
  Rich,
  Modal,
} from "./core";
import { Hourglass, ShieldCheck, Medal, FlaskRound } from "lucide-react";
export default function Atlas({ c, map }) {
  if (map) return <Parchment c={c} />;
  return <Progress c={c} />;
}
function Progress({ c }) {
  const { id, d } = c;
  const [view, setView] = useState("Overview");
  const [mirror, M] = useState(false),
    [paper, P] = useState(false);
  const nodes = d.nodes,
    keys = Object.keys(nodes),
    docs = Array.from(new Set<string>(d.refs.map((r) => r.document_id)));
  const log = read(id + ":log", []);
  const vals = (k) => d.stats[nodes[k].ref.unit_id] || {};
  const mastery = (k) => Math.round(nodes[k].mastery * 100);
  const assigned = d.assigned,
    stats = assigned.map((u) => d.stats[u] || {}),
    correct = stats.reduce((a, s) => a + (s.correct || 0), 0),
    tests = stats.reduce((a, s) => a + (s.tests || 0), 0);
  const missing = assigned.filter(
    (u) => !d.stats[u]?.taught && !d.stats[u]?.tests,
  );
  const wins = log.filter(
    (e) => e.correct && Date.now() - e.at < 604800000,
  ).length;
  const weak = assigned.filter((u) => d.stats[u]?.outcome === "missed");
  const days = Array.from({ length: 7 }, (_, i) => {
    let date = new Date();
    date.setDate(date.getDate() - 6 + i);
    return {
      day: date.toLocaleDateString(undefined, { weekday: "short" }),
      minutes: read(id + ":time:" + date.toDateString(), 0) / 60,
    };
  });
  const minutes = Math.round(days.reduce((a, v) => a + v.minutes, 0));
  const minted = new Map<string, number>();
  for (const event of d.history) {
    if (event.mastery >= 0.9 && !minted.has(event.node))
      minted.set(event.node, event.at);
  }
  const weeklyCards = [...minted.values()].filter(
    (t) => Date.now() - t * 1000 < 604800000,
  ).length;
  const [index, change] = useState(0);
  const deck = keys.filter((k) => minted.has(k) || nodes[k].mastery >= 0.9);
  const frog = deck[index % deck.length];
  const formula =
    frog &&
    [nodes[frog].mechanism, nodes[frog].evidence]
      .join("\n")
      .match(/(?:^|[.\n])([^\n.]{0,60}(?:=|≈|∝|×|÷|→)[^\n.]{1,90})/)?.[1];
  const cursor = new Date();
  const studied = () => read(id + ":time:" + cursor.toDateString(), 0) > 0;
  if (!studied()) cursor.setDate(cursor.getDate() - 1);
  let streak = 0;
  while (studied()) {
    streak++;
    cursor.setDate(cursor.getDate() - 1);
  }
  const rhythm = (
    <ResponsiveContainer width="100%" height={155}>
      <AreaChart data={days} margin={{ left: 12, right: 12, top: 12 }}>
        <XAxis dataKey="day" tick={{ fill: "var(--muted)", fontSize: 12 }} />
        <Tooltip
          contentStyle={{ background: "var(--paper)", color: "var(--ink)" }}
        />
        <Area
          dataKey="minutes"
          stroke="#a96525"
          strokeWidth={2}
          dot={{ r: 4, fill: "#edbd69" }}
          fill="#d9984b"
        />
      </AreaChart>
    </ResponsiveContainer>
  );
  return (
    <>
      <div
        role="group"
        aria-label="Progress views"
        className="study-views wood"
      >
        {["Overview", "Weekly report", "Rewards"].map((label) => (
          <button
            key={label}
            aria-current={view === label ? "page" : undefined}
            onClick={() => setView(label)}
          >
            {label}
          </button>
        ))}
      </div>
      {view === "Overview" && (
        <>
          <div className="medals">
            {[
              "Coverage",
              "Recall accuracy",
              "Review needed",
              "Study time · week",
            ].map((label, i) => {
              const Icon = [ShieldCheck, Medal, FlaskRound, Hourglass][i];
              return (
                <div key={label} className="wood">
                  <Icon className="decor" />
                  <span aria-hidden className="award decor" />
                  <strong>
                    {
                      [
                        percent(
                          stats.filter((s) => s.correct).length,
                          stats.length,
                        ) + "%",
                        percent(correct, tests) + "%",
                        weak.length,
                        minutes + " min",
                      ][i]
                    }
                  </strong>
                  {label}
                </div>
              );
            })}
          </div>
          <section className="progress-overview">
            <article
              className={"paper stack mastery-scroll " + (mirror ? "wish" : "")}
            >
              <h2>Mastery by source</h2>
              {docs.map((doc) => {
                const a = keys.filter((k) => nodes[k].ref.document_id === doc),
                  m = mirror
                    ? 100
                    : Math.round(
                        a.reduce((s, k) => s + mastery(k), 0) / a.length,
                      );
                return (
                  <div key={doc}>
                    {sourceTitle(
                      d.refs.find((r) => r.document_id === doc).source_name,
                    )}
                    <p>
                      {isNaN(m)
                        ? "Map this chapter to estimate mastery"
                        : m + "% · " + grade(m)}
                    </p>
                    <progress max={100} value={m || 0} />
                    {a.length > 0 && (
                      <details
                        className="concept-grades"
                        open={docs.length === 1}
                      >
                        <summary>
                          {a.length} {a.length === 1 ? "concept" : "concepts"} ·
                          View on map
                        </summary>
                        <div>
                          {a.map((k) => (
                            <button
                              key={k}
                              onClick={() => {
                                write(id + ":node", k);
                                sessionStorage.setItem(id + ":mapTarget", k);
                                c.go("Marauder’s Map");
                              }}
                            >
                              <span>{nodes[k].title}</span>
                              <b>
                                {mirror ? 100 : mastery(k)}% ·{" "}
                                {grade(mirror ? 100 : mastery(k))}
                              </b>
                              <progress
                                value={mirror ? 100 : mastery(k)}
                                max={100}
                              />
                            </button>
                          ))}
                        </div>
                      </details>
                    )}
                  </div>
                );
              })}
              <button
                className="mirror"
                title="Mirror of Erised"
                aria-label="Mirror of Erised"
                onClick={() => {
                  M(true);
                  setTimeout(() => M(false), 3500);
                }}
              >
                ✧
              </button>
              {mirror && (
                <em role="status" className="wish-note">
                  It shows us nothing more or less than the deepest desire of
                  our hearts... now back to Optimization.
                </em>
              )}
            </article>
            <div className="weekly-column">
              <article className="paper stack">
                <div className="spread">
                  <h2>Weekly rhythm</h2>
                  <small>{minutes} min</small>
                </div>
                {rhythm}
              </article>
              <article className="paper stack">
                <h2>Recommended focus</h2>
                {!weak.length && <p>No missed questions to review.</p>}
                {weak.map((u) => (
                  <button key={u} onClick={() => c.visit(u)}>
                    {d.refs.find((r) => r.unit_id === u)?.concept ||
                      place(d.refs.find((r) => r.unit_id === u))}
                  </button>
                ))}
                <button onClick={() => c.go("Study Planner")}>
                  Open today’s plan
                </button>
              </article>
            </div>
          </section>
        </>
      )}
      {view === "Weekly report" && (
        <article className="paper stack progress-detail">
          <h2>Weekly rhythm</h2>
          <p>{minutes} minutes studied over the past seven days</p>
          {rhythm}
          <button onClick={() => P(true)}>The Daily Prophet</button>
        </article>
      )}
      {view === "Rewards" && (
        <article className="paper stack progress-detail">
          <h2>House Cup</h2>
          <div className="cups">
            {["Mastered", "Learning", "Reviewing"].map((x, i) => {
              const count = stats.filter((s) =>
                i === 0
                  ? s.outcome === "correct"
                  : i === 1
                    ? s.taught && !s.tests
                    : s.outcome === "missed",
              ).length;
              const fill = percent(count, stats.length);
              return (
                <div key={x}>
                  <svg viewBox="0 0 70 94" aria-hidden="true">
                    <path
                      d="M8 6h54v81H8Z"
                      fill="none"
                      stroke="#9d6d32"
                      strokeWidth="4"
                    />
                    <path
                      d="M14 9Q14 37 32 47Q14 58 14 85H56Q56 58 38 47Q56 37 56 9Z"
                      stroke="#956330"
                      strokeWidth="2"
                      fill="#f8e9c9"
                    />
                    <path
                      d={`M17 82H53L${53 - (16 * fill) / 100} ${82 - (32 * fill) / 100} H${17 + (16 * fill) / 100}Z`}
                      fill={["#168057", "#326aab", "#b53c2c"][i]}
                    />
                    <path
                      d="M20 13Q20 30 31 39"
                      stroke="white"
                      strokeWidth="4"
                      fill="none"
                    />
                    <path
                      d="M3 5H67M3 89H67"
                      stroke="#b28038"
                      strokeLinecap="round"
                      strokeWidth="8"
                    />
                    {Array.from({ length: Math.min(count, 21) }, (_, j) => (
                      <circle
                        key={j}
                        cx={20 + (j % 6) * 6}
                        cy={79 - Math.floor(j / 6) * 6}
                        r="2.6"
                        fill={["#84f99b", "#77cbff", "#ffc08c"][i]}
                        stroke="#713f16"
                        strokeWidth=".65"
                        className="hour-gem"
                        style={{ animationDelay: j * 0.06 + "s" }}
                      />
                    ))}
                  </svg>
                  <b>{count}</b>
                  {x}
                </div>
              );
            })}
          </div>
          <div className="luck">
            <span aria-hidden="true">
              <i style={{ height: Math.min(100, (streak * 100) / 7) + "%" }} />
            </span>
            Felix Felicis · {streak}-day streak
          </div>
          <h3>Chocolate Frog mastery cards · {deck.length}</h3>
          {frog ? (
            <>
              <div className="frog-card" key={frog}>
                <small>O · Outstanding</small>
                <h2>{nodes[frog].title}</h2>
                {formula && <strong>{formula}</strong>}
                <p>{nodes[frog].mechanism?.split(/(?<=[.!?])\s/)[0]}</p>
                {minted.has(frog) && (
                  <small>
                    Earned{" "}
                    {new Date(minted.get(frog)! * 1000).toLocaleDateString()}
                  </small>
                )}
              </div>
              <div className="spread">
                <button
                  onClick={() =>
                    change((index + deck.length - 1) % deck.length)
                  }
                >
                  ← Previous
                </button>
                <button onClick={() => c.visit(nodes[frog].ref.unit_id)}>
                  Source
                </button>
                <button onClick={() => change((index + 1) % deck.length)}>
                  Next →
                </button>
              </div>
            </>
          ) : (
            <small>Reach 90% mastery to earn an octagonal card.</small>
          )}
        </article>
      )}
      {paper && (
        <Modal title="The Daily Prophet" close={() => P(false)}>
          <div className="chronicle">
            <header>Weekly edition · {new Date().toLocaleDateString()}</header>
            <div className="front-page">
              <div className="owl decor" aria-hidden />
              <div>
                <h2>
                  {minutes} {minutes === 1 ? "minute" : "minutes"} at the
                  academy
                </h2>
                <p>
                  {wins} successful {wins === 1 ? "answer" : "answers"} this
                  week · {streak}-day streak
                </p>
                <p>
                  {weeklyCards} new Chocolate Frog{" "}
                  {weeklyCards === 1 ? "card" : "cards"} · {deck.length} in your
                  collection
                </p>
              </div>
            </div>
            <h3>Classifieds · Missing Passages ({missing.length})</h3>
            {missing.length ? (
              <div className="classifieds">
                {missing.map((u) => (
                  <button key={u} onClick={() => c.visit(u)}>
                    {place(d.refs.find((r) => r.unit_id === u))}
                  </button>
                ))}
              </div>
            ) : (
              <p>All assigned material accounted for.</p>
            )}
          </div>
        </Modal>
      )}
    </>
  );
}
