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
            <article className="paper stack">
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
                                c.go("Marauder’s Map");
                              }}
                            >
                              <span>{nodes[k].title}</span>
                              <b>{mirror ? 100 : mastery(k)}%</b>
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
                onClick={() => {
                  M(true);
                  setTimeout(() => M(false), 2400);
                }}
              >
                Mirror of Erised
              </button>
              {mirror && <em>Your wish, just for a moment…</em>}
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
              const count = keys.filter((k) =>
                i === 0
                  ? mastery(k) >= 75 && vals(k).outcome !== "missed"
                  : i === 1
                    ? mastery(k) < 75 && vals(k).outcome !== "missed"
                    : vals(k).outcome === "missed",
              ).length;
              const fill = percent(count, keys.length);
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
            Felix Felicis · {streak} day streak
          </div>
          <h3>Mastery cards</h3>
          <small>Reach 90% mastery on a concept to earn its card.</small>
          {keys
            .filter((k) => minted.has(k) || nodes[k].mastery >= 0.9)
            .map((k) => (
              <details className="card" key={k}>
                <summary>{nodes[k].title}</summary>
                {minted.has(k) && (
                  <small>
                    Earned{" "}
                    {new Date(minted.get(k)! * 1000).toLocaleDateString()}
                  </small>
                )}
                <Rich>{nodes[k].mechanism}</Rich>
              </details>
            ))}
        </article>
      )}
      {paper && (
        <Modal title="The Daily Prophet" close={() => P(false)}>
          <h2>{minutes} minutes at the academy</h2>
          <p>
            {
              log.filter((e) => e.correct && Date.now() - e.at < 604800000)
                .length
            }{" "}
            successful practice answers this week.
          </p>
          <h3>Missing passages</h3>
          {assigned
            .filter((u) => !d.stats[u]?.taught)
            .slice(0, 12)
            .map((u) => (
              <button key={u} onClick={() => c.visit(u)}>
                {place(d.refs.find((r) => r.unit_id === u))}
              </button>
            ))}
        </Modal>
      )}
    </>
  );
}
