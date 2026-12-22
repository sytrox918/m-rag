import { useMapRitual } from "./map-ritual";
import { projectMap } from "./map-topics";
import React, { useState, useRef, useEffect, useMemo } from "react";
import {
  ReactFlow,
  Handle,
  Position,
  MarkerType,
  type ReactFlowInstance,
} from "@xyflow/react";
import {
  BookOpen,
  Compass,
  Lock,
  Footprints,
  Search,
  Flame,
  WandSparkles,
  Plus,
  Minus,
  Maximize,
  X,
} from "lucide-react";
import { motion } from "motion/react";
import { useSaved, read, write, place, grade, Rich } from "./core";

function sourceLabel(name: string) {
  const lecture = name.match(
    /(?:^|[|–—])\s*((?:lecture|lesson|chapter)\s+\d+.*)/i,
  );
  return lecture?.[1] || name;
}
const states = {
  fragile: "Fragile",
  master: "Mastered",
  learning: "Developing",
  miss: "Misconception",
  current: "Studying",
  locked: "Locked",
};
function Seal({ data }: any) {
  return (
    <button
      className={"stamp " + (data.active ? "chosen" : "")}
      onClick={data.open}
      aria-pressed={data.active}
      aria-label={data.label + ", " + states[data.state]}
      title={data.label}
    >
      <Handle type="target" position={Position.Left} />
      {data.active && (
        <span className="traveller">
          <Footprints />
          {data.who}
        </span>
      )}
      <span
        className={"landmark tower-" + (data.index % 8)}
        style={{ opacity: data.opacity }}
        aria-hidden
      >
        <i className={"pennant " + data.state}>
          {data.state === "fragile" ? (
            <svg viewBox="0 0 20 20">
              <path fill="currentColor" d="M8 0h6L9 8h7L6 20l3-9H3Z" />
            </svg>
          ) : data.locked ? (
            <Lock />
          ) : (
            data.index + 1
          )}
        </i>
      </span>
      <span className="inscription">{data.label}</span>
      <Handle type="source" position={Position.Right} />
    </button>
  );
}
function Passage({
  sourceX: x,
  sourceY: y,
  targetX: u,
  targetY: v,
  markerEnd,
  data,
}: any) {
  const dx = u - x,
    dy = v - y,
    len = Math.max(1, Math.hypot(dx, dy));
  const bend = Math.abs(dy) > 125 ? 72 : -Math.sign(dx) * (len > 335 ? 60 : 30);
  const cx = (x + u) / 2 - (dy / len) * bend,
    cy = (y + v) / 2 + (dx / len) * bend;
  const inset = (a, b) => Math.max(1, Math.hypot(cx - a, cy - b));
  const path =
    "M" +
    (x + (34 * (cx - x)) / inset(x, y)) +
    " " +
    (y + (34 * (cy - y)) / inset(x, y)) +
    " Q" +
    cx +
    " " +
    cy +
    " " +
    (u + (39 * (cx - u)) / inset(u, v)) +
    " " +
    (v + (39 * (cy - v)) / inset(u, v));
  if (data.kind === "walk")
    return (
      <g className="walk-ink">
        {[0, 1, 2, 3, 4].map((i) => {
          const t = (i + 1) / 6,
            pt = (a, b, c) =>
              a * (1 - t) ** 2 + 2 * b * t * (1 - t) + c * t * t;
          const angle =
            (Math.atan2(
              (1 - t) * (cy - y) + t * (v - cy),
              (1 - t) * (cx - x) + t * (u - cx),
            ) *
              180) /
            Math.PI;
          return (
            <path
              key={i}
              transform={`translate(${pt(x, cx, u)},${pt(y, cy, v)}) rotate(${angle}) translate(0,${i % 2 ? 4 : -4})`}
              fill="#603419"
              opacity=".72"
              d="M-6 -2h3v4h-3z M-1 -2Q8 -4 6 1Q5 4 -1 2Z"
            />
          );
        })}
      </g>
    );
  return (
    <g className={"passage " + data.kind}>
      <path
        d={path}
        fill="none"
        stroke="#ffedbf"
        opacity={data.near ? 1 : 0.55}
        strokeWidth="6"
      />
      <path
        d={path}
        fill="none"
        stroke={data.color}
        opacity={data.near ? 1 : 0.55}
        strokeWidth={data.near ? 2.6 : 1.8}
        strokeDasharray={data.kind === "bridge" ? "5 5" : "2 4"}
        strokeLinecap="round"
        markerEnd={markerEnd}
      />
      {(data.kind === "trace" || data.route) &&
        [0, 1, 2, 3, 4].map((i) => (
          <g key={i} className="inkstep">
            <path
              fill={data.kind === "trace" ? "#9e2016" : "#522809"}
              d="M-3 -6c10-4 11 6 0 5zM-7 -6h3v5h-3zM5 1c10-2 10 8 0 5zM1 1h3v5H1z"
            />
            <animateMotion
              dur="4s"
              begin={-i * 0.8 + "s"}
              repeatCount="indefinite"
              rotate="auto"
              path={path}
            />
          </g>
        ))}
    </g>
  );
}
const nodeTypes = { seal: Seal },
  edgeTypes = { passage: Passage };
// Walk each connected topic cluster before starting another. Cycles in
// extracted prerequisites are safe because a seal is placed only once.
function clusterConcepts(keys: string[], parents: (key: string) => string[]) {
  const children = new Map(keys.map((k) => [k, [] as string[]]));
  for (const k of keys) for (const p of parents(k)) children.get(p)?.push(k);
  const roots = keys
    .filter((k) => !parents(k).length)
    .sort((a, b) => children.get(b)!.length - children.get(a)!.length);
  const ordered = new Set<string>();
  for (const start of [...roots, ...keys]) {
    if (ordered.has(start)) continue;
    const queue = [start];
    for (let i = 0; i < queue.length; i++) {
      const key = queue[i];
      if (ordered.has(key)) continue;
      ordered.add(key);
      queue.push(...children.get(key)!, ...parents(key));
    }
  }
  return Array.from(ordered);
}
function reviewTime(stats, exam) {
  if (!stats.last || !stats.streak) return null;
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const days = exam ? (Date.parse(exam) - today) / 86400000 : 30;
  const interval =
    Math.min(
      14,
      2 ** Math.min(stats.streak - 1, 4),
      Math.max(1, Math.floor(days / 2)),
    ) * 86400000;
  const due = stats.last * 1000 + interval;
  return {
    due,
    opacity: Math.max(0.56, Math.min(1, 0.56 + (due - Date.now()) / interval)),
  };
}

export default function Parchment({ c }) {
  const { d, id } = c;
  const documents = useMemo(
    () =>
      new Map<string, string>(
        d.refs.map((r) => [r.document_id, r.source_name]),
      ),
    [d.refs],
  );
  const [target] = useState(
    () => d.nodes[sessionStorage.getItem(id + ":mapTarget") || ""],
  );
  const ritual = useMapRitual(!!target);
  const [doc, setDoc] = useState<string>(target?.ref.document_id || "");
  useEffect(() => {
    sessionStorage.removeItem(id + ":mapTarget");
  }, [id]);
  const { nodes, bridges, members, representative } = useMemo(
    () => projectMap(d.nodes, d.bridges, doc),
    [d.nodes, d.bridges, doc],
  );
  const [saved, save] = useSaved(id + ":node", ""),
    [unlocked, U] = useSaved(id + ":unlocked", []);
  const [filter, F] = useState(""),
    [tips, setTips] = useState<Record<string, string>>({});
  const [hobby, setHobby] = useSaved(
    id + ":map-hobby",
    c.profile.hobby || "Cooking",
  );
  const [mobile, setMobile] = useState(window.innerWidth <= 720);
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => tick((i) => i + 1), 60000);
    return () => window.clearInterval(timer);
  }, []);
  const flow = useRef<ReactFlowInstance<any, any> | null>(null);
  const drawer = useRef<HTMLElement>(null);
  useEffect(() => {
    if (ritual.phase === "sealed") {
      flow.current = null;
      F("");
    }
  }, [ritual.phase]);
  useEffect(() => {
    const screen = matchMedia("(max-width:720px)");
    const change = () => setMobile(screen.matches);
    screen.addEventListener("change", change);
    return () => screen.removeEventListener("change", change);
  }, []);
  const vals = (k) => d.stats[nodes[k].ref.unit_id] || {};
  const mastery = (k) => Math.round(nodes[k].mastery * 100);
  const parents = (k) => nodes[k].parents.filter((p) => nodes[p]);
  const keys = clusterConcepts(Object.keys(nodes), parents);
  const required = (k: string) =>
    [
      ...new Set(
        members.get(k)!.flatMap((key) => d.nodes[key].parents as string[]),
      ),
    ].filter((p) => d.nodes[p] && representative.get(p) !== k);
  function repairNeeded(key: string) {
    const seen = new Set<string>(),
      stack = [key];
    let broken = "";
    while (stack.length) {
      const next = stack.pop()!;
      if (seen.has(next)) continue;
      seen.add(next);
      for (const parent of d.nodes[next]?.parents || []) {
        if (d.nodes[parent]?.fragile) broken = parent;
        stack.push(parent);
      }
    }
    return broken;
  }
  const locked = (k: string) =>
    !!repairNeeded(k) ||
    (!nodes[k]?.fragile &&
      !unlocked.includes(k) &&
      required(k).some((p) => d.nodes[p].mastery < 0.75));
  const canonical = representative.get(saved) || saved;
  const selected = nodes[canonical]
      ? canonical
      : keys.find((k) => !locked(k) && mastery(k) < 75) || keys[0],
    n = nodes[selected];
  useEffect(() => {
    if (selected) write(id + ":node", selected);
  }, [selected, id]);
  useEffect(() => {
    const unlock = (e: Event) => {
      if (e instanceof CustomEvent) U([...new Set([...unlocked, e.detail])]);
    };
    window.addEventListener("unlock-node", unlock);
    return () => window.removeEventListener("unlock-node", unlock);
  }, [unlocked]);
  const current =
    keys.find((k) => nodes[k].ref.unit_id === d.activity?.ref?.unit_id) ||
    keys.find((k) => nodes[k].ref.unit_id === c.ref?.unit_id);
  const status = (k) =>
    nodes[k].fragile
      ? "fragile"
      : vals(k).outcome === "missed"
        ? "miss"
        : locked(k)
          ? "locked"
          : current === k
            ? "current"
            : mastery(k) >= 75
              ? "master"
              : "learning";
  const traces = new Map();
  for (const topic of Object.values<any>(d.nodes)) {
    const finding = topic.finding;
    if (!finding?.path || !d.nodes[finding.path.at(-1)]?.fragile) continue;
    finding.path
      .slice(1)
      .forEach((parent, i) => traces.set(finding.path[i], parent));
  }
  const weakest = (k) =>
    traces.has(k)
      ? traces.get(k)
      : nodes[k].finding || nodes[k].fragile
        ? null
        : vals(k).outcome === "missed"
          ? parents(k).sort((a, b) => mastery(a) - mastery(b))[0]
          : null;
  function changeMap(key: string) {
    setDoc(key);
    F("");
    drawer.current?.scrollTo(0, 0);
  }
  const missing = [...documents.keys()].filter(
    (key) =>
      !d.lectureStatus?.[key] &&
      !Object.values<any>(d.nodes).some((n) => n.ref.document_id === key),
  );
  const build = (key: string) =>
    c.act(
      { op: "graph", doc: key, hobby: c.profile.hobby },
      undefined,
      "Revealing hidden passages on the Marauder’s Map…",
    );
  const log = read(id + ":log", []);
  const cols = mobile
    ? 2
    : Math.max(2, Math.min(4, Math.ceil(Math.sqrt(keys.length * 1.45))));
  const points = keys.map((k, i) => {
    const row = Math.floor(i / cols),
      column = i % cols,
      count = Math.min(cols, keys.length - row * cols);
    const x = (row % 2 ? count - 1 - column : column) + (cols - count) / 2;
    return {
      id: k,
      type: "seal",
      position: {
        x: x * (mobile ? 188 : 232) + (row % 2 ? 17 : 0),
        y: row * 211 + [17, 0, 30, 5][column],
      },
      data: {
        index: i,
        label: nodes[k].title,
        active: k === selected,
        who: c.who,
        state: status(k),
        locked: locked(k),
        opacity:
          status(k) === "master" ? reviewTime(vals(k), d.exam)?.opacity : 1,
        open: () => choose(k, false),
      },
    };
  });
  // Page through complete rows so the outermost landmarks stay in context.
  function frame(key: string) {
    const rows = mobile ? 3 : 2;
    const row = Math.floor(keys.indexOf(key) / cols);
    const first = Math.max(
      0,
      Math.min(
        Math.floor(row / rows) * rows,
        Math.ceil(keys.length / cols) - rows,
      ),
    );
    return {
      padding: mobile ? 0.06 : 0.12,
      maxZoom: 1,
      nodes: points.slice(first * cols, (first + rows) * cols),
    };
  }
  function choose(k, locate = true) {
    save(k);
    F("");
    if (locate)
      flow.current?.fitView({
        ...frame(k),
        duration: matchMedia("(prefers-reduced-motion: reduce)").matches
          ? 0
          : 350,
      });
    if (window.innerWidth <= 900)
      drawer.current?.scrollIntoView({ block: "start" });
    else drawer.current?.scrollTo(0, 0);
  }
  useEffect(() => {
    const locate = (event: Event) => {
      if (event instanceof CustomEvent && d.nodes[event.detail]) {
        sessionStorage.removeItem(id + ":mapTarget");
        ritual.reveal();
        const targetDoc = d.nodes[event.detail].ref.document_id;
        if (targetDoc !== doc) {
          save(event.detail);
          changeMap(targetDoc);
        } else choose(representative.get(event.detail) || event.detail);
      }
    };
    window.addEventListener("locate-concept", locate);
    return () => window.removeEventListener("locate-concept", locate);
  });
  const nextTopics = keys.filter((k) => parents(k).includes(selected));
  function link(source, target, kind) {
    const color =
      kind === "trace" ? "#a52a1f" : kind === "bridge" ? "#16635a" : "#835025";
    return {
      id: JSON.stringify([source, target, kind]),
      source,
      target,
      type: "passage",
      data: {
        kind,
        color,
        near: source === selected || target === selected,
        route:
          kind === "road" &&
          ((source === selected && target === nextTopics[0]) ||
            target === selected),
      },
      markerEnd: { type: MarkerType.ArrowClosed, width: 6, height: 6, color },
    };
  }
  const edges = keys.flatMap((k) =>
    parents(k).map((p) =>
      weakest(k) === p ? link(k, p, "trace") : link(p, k, "road"),
    ),
  );
  for (const b of bridges)
    if (nodes[b.a] && nodes[b.b]) edges.push(link(b.a, b.b, "bridge"));
  // A trail of footprints follows the reading order independently of prerequisite arrows.
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1],
      b = keys[i];
    if (
      !edges.some(
        (edge) =>
          (edge.source === a && edge.target === b) ||
          (edge.target === a && edge.source === b),
      )
    ) {
      edges.push(link(a, b, "walk"));
    }
  }
  const results = keys.filter((k) =>
    members
      .get(k)!
      .some((i) =>
        d.nodes[i].title.toLowerCase().includes(filter.trim().toLowerCase()),
      ),
  );
  const others = !filter.trim()
    ? []
    : Object.keys(d.nodes).filter(
        (k) =>
          !nodes[representative.get(k) || k] &&
          (!representative.has(k) || representative.get(k) === k) &&
          d.nodes[k].title.toLowerCase().includes(filter.trim().toLowerCase()),
      );
  const jumpTo = (k) => {
    save(k);
    changeMap(d.nodes[k].ref.document_id);
  };

  const gap = n && weakest(selected);
  const broken = n && repairNeeded(selected);
  const selectedIndex = keys.indexOf(selected);
  const review = n && reviewTime(vals(selected), d.exam);
  return (
    <section
      className="cartography map-ritual"
      aria-label="Marauder’s Map"
      data-phase={ritual.phase}
    >
      {ritual.cover}
      {ritual.phase !== "sealed" && (
        <div className="revealed-map" inert={ritual.phase !== "open"}>
          <div className="mapbar wood">
            <h1>Marauder’s Map</h1>
            <select
              className="map-scope"
              aria-label="Map source"
              value={doc}
              onChange={(e) => changeMap(e.target.value)}
              title={documents.get(doc) || "Important topics from all sources"}
            >
              <option value="">All sources · Key topics</option>
              {[...documents].map(([key, name]) => (
                <option key={key} value={key}>
                  {sourceLabel(name)}
                </option>
              ))}
            </select>
            {n && (
              <div className="map-zoom" role="group" aria-label="Map scale">
                <button
                  aria-label="Zoom out"
                  onClick={() => flow.current?.zoomOut()}
                >
                  <Minus />
                </button>
                <button
                  aria-label="Zoom in"
                  onClick={() => flow.current?.zoomIn()}
                >
                  <Plus />
                </button>
                <button
                  aria-label="Fit all concepts"
                  title="Fit all concepts"
                  onClick={() =>
                    flow.current?.fitView({ padding: 0.15, maxZoom: 1.1 })
                  }
                >
                  <Maximize />
                </button>
              </div>
            )}
            <div className="finder">
              <Search />
              <input
                placeholder="Accio concept…"
                aria-label="Find concept"
                value={filter}
                onChange={(e) => F(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") F("");
                  if (e.key === "Enter") {
                    if (results.length) choose(results[0]);
                    else if (others.length) jumpTo(others[0]);
                  }
                }}
              />
              {filter && (
                <>
                  <button
                    className="plain"
                    aria-label="Clear search"
                    onClick={() => F("")}
                  >
                    <X />
                  </button>
                  <div className="results paper">
                    {results.length
                      ? results.map((k) => (
                          <button key={k} onClick={() => choose(k)}>
                            {nodes[k].title}
                          </button>
                        ))
                      : others.length
                        ? null
                        : "No matching concepts"}
                    {others.slice(0, 10).map((k) => (
                      <button key={k} onClick={() => jumpTo(k)}>
                        {d.nodes[k].title} · Source{" "}
                        {[...documents.keys()].indexOf(
                          d.nodes[k].ref.document_id,
                        ) + 1}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
            {ritual.controls}
          </div>
          <div className="atlas-sheet">
            <div className="grounds">
              <h2 className="map-oath">
                {doc
                  ? sourceLabel(documents.get(doc) || "")
                  : "I solemnly swear I am ready to study"}
              </h2>
              {n ? (
                <ReactFlow
                  key={doc + (mobile ? "phone" : "wide") + keys.length}
                  nodes={points}
                  edges={edges}
                  nodeTypes={nodeTypes}
                  edgeTypes={edgeTypes}
                  nodesDraggable={false}
                  nodesConnectable={false}
                  elementsSelectable={false}
                  nodesFocusable={false}
                  edgesFocusable={false}
                  onInit={(instance) => {
                    flow.current = instance;
                  }}
                  minZoom={0.12}
                  maxZoom={2}
                  fitViewOptions={frame(selected)}
                  fitView
                />
              ) : (
                <div className="unmapped">
                  <Compass />
                  <h2>
                    {documents.size ? "Chart your concepts" : "Your map awaits"}
                  </h2>
                  {missing
                    .filter((key) => !doc || key === doc)
                    .map((key) => (
                      <button
                        disabled={!!c.busy}
                        key={key}
                        onClick={() => {
                          changeMap(key);
                          build(key);
                        }}
                      >
                        Map {documents.get(key)}
                      </button>
                    ))}
                  {doc && d.lectureStatus?.[doc] && (
                    <p>Mapping concepts · {d.lectureStatus[doc].status}</p>
                  )}
                  {!documents.size && (
                    <button onClick={() => c.go("Workspace")}>
                      Add study materials
                    </button>
                  )}
                </div>
              )}
              <ul className="legend">
                {Object.entries(states).map(([state, label]) => (
                  <li key={state}>
                    <i className={state} />
                    {label}
                  </li>
                ))}
              </ul>
            </div>
            {n && (
              <motion.aside ref={drawer} className="paper stack dossier">
                <div className="spread">
                  <b>
                    Concept {selectedIndex + 1} of {keys.length}
                  </b>
                  <i>{states[status(selected)]}</i>
                </div>
                <h2>{n.title}</h2>
                {n.fragile && (
                  <div className="quiz-note review">
                    <b>⚡ Fragile foundation</b>
                    <p>
                      Review this step, then pass the diagnostic to return to{" "}
                      {d.nodes[n.repairFor || ""]?.title ||
                        "the original topic"}
                      .
                    </p>
                    <Rich>{n.mechanism}</Rich>
                  </div>
                )}
                {broken ? (
                  <button className="primary" onClick={() => jumpTo(broken)}>
                    Repair {d.nodes[broken].title} →
                  </button>
                ) : locked(selected) ? (
                  <button onClick={() => U([...unlocked, selected])}>
                    Alohomora · Unlock override
                  </button>
                ) : (d.activity && d.activity.stage !== "complete") ||
                  (!d.activity && c.round) ? (
                  <button
                    className="primary"
                    onClick={() => c.resumePractice()}
                  >
                    Resume practice
                  </button>
                ) : (
                  <button
                    className="primary"
                    disabled={!!c.busy}
                    onClick={() =>
                      c.act(
                        {
                          op: "diagnostic",
                          node: selected,
                          override: unlocked.includes(selected),
                        },
                        () => {
                          c.setRound(null);
                          c.resumePractice();
                        },
                        "Preparing prediction and reasoning…",
                      )
                    }
                  >
                    {n.fragile ? "Check this foundation" : "Start diagnostic"}
                  </button>
                )}
                {n.finding?.choice && (
                  <details className="map-mistake">
                    <summary>{n.finding.result} · Review reasoning</summary>
                    <p>{n.finding.choice}</p>
                    <b>Correction</b>
                    <Rich>{n.finding.correction}</Rich>
                    <blockquote>{n.finding.quote}</blockquote>
                  </details>
                )}
                <details className="map-analogy" open={!!n.fragile}>
                  <summary>Explain through {hobby || "an interest"}</summary>
                  <div className="stack">
                    <label>
                      Personal interest
                      <input
                        value={hobby}
                        maxLength={80}
                        placeholder="Music, gaming, cooking…"
                        onChange={(e) => setHobby(e.target.value)}
                      />
                    </label>
                    <button
                      disabled={!!c.busy || !hobby.trim()}
                      onClick={() =>
                        c.act(
                          {
                            op: "analogy",
                            uid: n.ref.unit_id,
                            text: n.title,
                            context: { hobby, mechanism: n.mechanism },
                          },
                          (v) =>
                            setTips((old) => ({
                              ...old,
                              [selected + hobby]: v.text,
                            })),
                          "Matching roles and causes…",
                        )
                      }
                    >
                      Explain with {hobby}
                    </button>
                    {tips[selected + hobby] && (
                      <Rich>{tips[selected + hobby]}</Rich>
                    )}
                  </div>
                </details>
                {keys.length > 1 && (
                  <div className="map-pages">
                    <button
                      disabled={selectedIndex < 1}
                      onClick={() => choose(keys[selectedIndex - 1])}
                    >
                      ← Previous
                    </button>
                    <button
                      disabled={selectedIndex >= keys.length - 1}
                      onClick={() => choose(keys[selectedIndex + 1])}
                    >
                      Next →
                    </button>
                  </div>
                )}
                <div>
                  Mastery · {mastery(selected)}% · {grade(mastery(selected))}
                  <progress value={mastery(selected)} max={100} />
                </div>
                {review && (
                  <small>
                    {review.due <= Date.now()
                      ? "Spaced review due"
                      : "Review on " +
                        new Date(review.due).toLocaleDateString()}
                  </small>
                )}
                {gap && nodes[gap] && !broken && (
                  <button className="alert" onClick={() => choose(gap)}>
                    Suspected gap · {nodes[gap].title}
                  </button>
                )}
                {parents(selected).map((p) => (
                  <button key={p} onClick={() => choose(p)}>
                    Requires {nodes[p].title}
                  </button>
                ))}
                {required(selected)
                  .filter((p) => !nodes[representative.get(p) || p])
                  .map((p) => (
                    <button key={p} onClick={() => jumpTo(p)}>
                      Requires {d.nodes[p].title} · Source map
                    </button>
                  ))}
                {nextTopics.length > 0 && (
                  <details>
                    <summary>Unlocks next · {nextTopics.length}</summary>
                    <div className="stack">
                      {nextTopics.map((k) => (
                        <button key={k} onClick={() => choose(k)}>
                          {nodes[k].title}
                        </button>
                      ))}
                    </div>
                  </details>
                )}
                {members.get(selected)!.map((key) => {
                  const ref = d.nodes[key].ref;
                  return (
                    <button key={key} onClick={() => c.visit(ref.unit_id)}>
                      <BookOpen />
                      {place(ref)}
                    </button>
                  );
                })}
                {!doc && (
                  <button onClick={() => jumpTo(selected)}>
                    Open full source map
                  </button>
                )}
                {!doc && missing.length > 0 && (
                  <details>
                    <summary>Unmapped sources · {missing.length}</summary>
                    {missing.map((key) => (
                      <button
                        key={key}
                        disabled={!!c.busy}
                        onClick={() => {
                          changeMap(key);
                          build(key);
                        }}
                      >
                        Map {documents.get(key)}
                      </button>
                    ))}
                  </details>
                )}
                <button
                  disabled={!!c.busy}
                  onClick={() =>
                    c.act(
                      {
                        op: "simplify",
                        uid: n.ref.unit_id,
                        text:
                          "Teach " +
                          n.title +
                          " another way. Use an analogy from " +
                          (c.profile.hobby || "everyday life") +
                          " and explain a common misconception.",
                      },
                      (v) =>
                        setTips((prev) => ({ ...prev, [selected]: v.text })),
                      "Casting Riddikulus…",
                    )
                  }
                >
                  <WandSparkles />
                  Cast Riddikulus (Teach Another Way)
                </button>
                {tips[selected] && <Rich>{tips[selected]}</Rich>}

                {Object.keys(c.names).some(
                  (k) => k !== id && !read(k + ":archive"),
                ) && (
                  <details>
                    <summary>
                      <Flame /> Floo passage
                    </summary>
                    {Object.keys(c.names)
                      .filter((k) => k !== id && !read(k + ":archive"))
                      .map((k) => (
                        <button
                          key={k}
                          onClick={() => {
                            const link = id + ":floo:" + selected + ":" + k;
                            sessionStorage.setItem(
                              "return",
                              JSON.stringify({ from: id, to: k, link }),
                            );
                            const passage = read(link);
                            if (passage) write(k + ":uid", passage);
                            c.switchTo(k, "Workspace");
                          }}
                        >
                          {c.names[k]}{" "}
                          {read(id + ":floo:" + selected + ":" + k)
                            ? "· Open linked passage"
                            : "· Choose a passage"}
                        </button>
                      ))}
                  </details>
                )}
                {log
                  .filter((e) => e.uid === n.ref.unit_id)
                  .map((e, i) => (
                    <small key={i}>
                      {e.correct ? "✓" : "Review"} {e.q}
                    </small>
                  ))}
                {!n.fragile && <Rich>{n.mechanism}</Rich>}
              </motion.aside>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
