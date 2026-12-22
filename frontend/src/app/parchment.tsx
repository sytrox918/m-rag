import React, { useState, useRef, useEffect } from "react";
import {
  ReactFlow,
  Handle,
  Position,
  MarkerType,
  type ReactFlowInstance,
} from "@xyflow/react";
import {
  BookOpen,
  Feather,
  KeyRound,
  Telescope,
  Compass,
  Castle,
  ScrollText,
  FlaskConical,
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

const states = {
  master: "Mastered",
  learning: "Developing",
  miss: "Misconception",
  current: "Studying",
  locked: "Locked",
};
const sigils = [
  BookOpen,
  Feather,
  KeyRound,
  Telescope,
  Compass,
  Castle,
  ScrollText,
  FlaskConical,
];

function Seal({ data }: any) {
  const Icon = data.locked ? Lock : sigils[data.index % sigils.length];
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
        className={"imprint " + data.state}
        style={{ opacity: data.opacity }}
      >
        <Icon />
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
  return (
    <g className={"passage " + data.kind}>
      <path d={path} fill="none" stroke="#ffedbf" strokeWidth="7" />
      <path
        d={path}
        fill="none"
        stroke={data.color}
        strokeWidth="2.4"
        strokeDasharray={data.kind === "bridge" ? "5 5" : undefined}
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
  const { d, id } = c,
    nodes = d.nodes;
  const [saved, save] = useSaved(id + ":node", ""),
    [unlocked, U] = useSaved(id + ":unlocked", []);
  const [filter, F] = useState(""),
    [tips, setTips] = useState<Record<string, string>>({});
  const [mobile, setMobile] = useState(window.innerWidth <= 720);
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => tick((i) => i + 1), 60000);
    return () => window.clearInterval(timer);
  }, []);
  const flow = useRef<ReactFlowInstance<any, any> | null>(null);
  const drawer = useRef<HTMLElement>(null);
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
  const locked = (k) =>
    !unlocked.includes(k) && parents(k).some((p) => mastery(p) < 75);
  const selected = nodes[saved]
      ? saved
      : keys.find((k) => !locked(k) && mastery(k) < 75) || keys[0],
    n = nodes[selected];
  const current =
    keys.find((k) => nodes[k].ref.unit_id === d.activity?.ref?.unit_id) ||
    keys.find((k) => nodes[k].ref.unit_id === c.ref?.unit_id);
  const status = (k) =>
    vals(k).outcome === "missed"
      ? "miss"
      : locked(k)
        ? "locked"
        : current === k
          ? "current"
          : mastery(k) >= 75
            ? "master"
            : "learning";
  const weakest = (k) =>
    vals(k).outcome === "missed"
      ? parents(k).sort((a, b) => mastery(a) - mastery(b))[0]
      : null;
  const docs = Array.from(
    new Set<string>(d.refs.map((r) => r.document_id)),
  ).filter(
    (doc) =>
      !d.lectureStatus?.[doc] &&
      !keys.some((k) => nodes[k].ref.document_id === doc),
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
        x: x * (mobile ? 182 : 222) + (row % 2 ? 12 : 0),
        y: row * 204 + (column % 2 ? 16 : 0),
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
  // Frame a readable section of the map around the saved seal.
  const rows = mobile ? 3 : 2;
  const firstRow = Math.max(
    0,
    Math.min(
      Math.floor(keys.indexOf(selected) / cols) - 1,
      Math.ceil(keys.length / cols) - rows,
    ),
  );
  const neighbourhood = points.slice(firstRow * cols, (firstRow + rows) * cols);
  function choose(k, locate = true) {
    save(k);
    F("");
    if (locate) {
      const point = points.find((p) => p.id === k);
      if (point)
        flow.current?.setCenter(point.position.x + 82, point.position.y + 55, {
          zoom: 1,
          duration: 360,
        });
    }
    if (window.innerWidth <= 900)
      drawer.current?.scrollIntoView({ block: "start" });
    else drawer.current?.scrollTo(0, 0);
  }
  useEffect(() => {
    const locate = (event: Event) => {
      if (event instanceof CustomEvent && nodes[event.detail])
        choose(event.detail);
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
  for (const b of d.bridges)
    if (nodes[b.a] && nodes[b.b]) edges.push(link(b.a, b.b, "bridge"));
  const results = keys.filter((k) =>
    nodes[k].title.toLowerCase().includes(filter.trim().toLowerCase()),
  );
  const review = n && reviewTime(vals(selected), d.exam);
  return (
    <section className="cartography">
      <div className="mapbar wood">
        <h1>Marauder’s Map</h1>
        {n && (
          <div className="map-zoom" role="group" aria-label="Map scale">
            <button
              aria-label="Zoom out"
              onClick={() => flow.current?.zoomOut()}
            >
              <Minus />
            </button>
            <button aria-label="Zoom in" onClick={() => flow.current?.zoomIn()}>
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
              if (e.key === "Enter" && results.length) choose(results[0]);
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
                  : "No matching concepts"}
              </div>
            </>
          )}
        </div>
        {!!docs.length && (
          <select
            aria-label="Map a source"
            value=""
            disabled={!!c.busy}
            onChange={(e) => {
              if (e.target.value)
                c.act(
                  { op: "graph", doc: e.target.value, hobby: c.profile.hobby },
                  undefined,
                  "Revealing hidden passages…",
                );
            }}
          >
            <option value="">Map a source…</option>
            {docs.map((doc) => (
              <option value={doc} key={doc}>
                {d.refs.find((r) => r.document_id === doc).source_name}
              </option>
            ))}
          </select>
        )}
        <button className="close-map" onClick={() => c.go("Common Room")}>
          Mischief Managed
        </button>
      </div>
      <div className="atlas-sheet">
        <div className="grounds">
          <h2>I solemnly swear I am ready to study</h2>
          {n ? (
            <ReactFlow
              key={(mobile ? "phone" : "wide") + keys.length}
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
              fitViewOptions={{
                padding: mobile ? 0.06 : 0.22,
                maxZoom: 1,
                nodes: neighbourhood,
              }}
              fitView
            />
          ) : (
            <div className="unmapped">
              <Compass />
              <h2>
                {Object.keys(d.lectureStatus || {}).length
                  ? "Lecture concepts"
                  : "Chart your first concepts"}
              </h2>
              {docs.length ? (
                <p>
                  Choose a reading from “Map a source” above to reveal its
                  concepts and prerequisites.
                </p>
              ) : (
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
                Concept {keys.indexOf(selected) + 1} of {keys.length}
              </b>
              <i>{states[status(selected)]}</i>
            </div>
            <h2>{n.title}</h2>
            <div>
              Mastery · {mastery(selected)}% · {grade(mastery(selected))}
              <progress value={mastery(selected)} max={100} />
            </div>
            {review && (
              <small>
                {review.due <= Date.now()
                  ? "Spaced review due"
                  : "Review on " + new Date(review.due).toLocaleDateString()}
              </small>
            )}
            {weakest(selected) && (
              <button
                className="alert"
                onClick={() => choose(weakest(selected))}
              >
                Suspected gap · {nodes[weakest(selected)].title}
              </button>
            )}
            {parents(selected).map((p) => (
              <button key={p} onClick={() => choose(p)}>
                Requires {nodes[p].title}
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
            <button onClick={() => c.visit(n.ref.unit_id)}>
              <BookOpen />
              {place(n.ref)}
            </button>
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
                  (v) => setTips((prev) => ({ ...prev, [selected]: v.text })),
                  "Casting Riddikulus…",
                )
              }
            >
              <WandSparkles />
              Cast Riddikulus
            </button>
            {tips[selected] && <Rich>{tips[selected]}</Rich>}

            {locked(selected) ? (
              <button onClick={() => U([...unlocked, selected])}>
                Alohomora · Unlock override
              </button>
            ) : d.activity || read(id + ":practice", null) ? (
              <button className="primary" onClick={() => c.go("Practice Hall")}>
                Resume unfinished practice
              </button>
            ) : (
              <button
                className="primary"
                onClick={() => {
                  write(id + ":practice", {
                    mode: 2,
                    started: Date.now(),
                    ids: [n.ref.unit_id],
                    node: selected,
                  });
                  c.go("Practice Hall");
                }}
              >
                Start diagnostic
              </button>
            )}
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
            <Rich>{n.mechanism}</Rich>
          </motion.aside>
        )}
      </div>
    </section>
  );
}
