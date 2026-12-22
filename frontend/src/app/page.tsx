"use client";
import React, { useEffect, useState, useRef } from "react";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import { create } from "zustand";
import "./structure.css";
import "./academy.css";
import Wizard, { houses } from "./admission";
import {
  House,
  BookOpen,
  CalendarDays,
  Map as MapIcon,
  GraduationCap,
  ChartNoAxesCombined,
  Search,
  Settings,
  Music,
  Moon,
  Sun,
  Maximize,
  Plus,
  Feather,
  ArrowRight,
  SlidersHorizontal,
  ChevronDown,
  LibraryBig,
  Flame,
} from "lucide-react";
import {
  api,
  read,
  write,
  stream,
  useSaved,
  Owl,
  Ambience,
  Modal,
  place,
  sourceTitle,
  percent,
} from "./core";
import dynamic from "next/dynamic";
const Desk = dynamic(() => import("./desk"));
const Learn = dynamic(() => import("./learn"));
const Atlas = dynamic(() => import("./atlas"));
const tabs = [
  "Common Room",
  "Workspace",
  "Study Planner",
  "Marauder’s Map",
  "Practice Hall",
  "Progress",
];
const primary = [
  { label: "Home", route: tabs[0], Icon: House },
  { label: "Plan", route: tabs[2], Icon: CalendarDays },
  { label: "Study", route: tabs[1], Icon: BookOpen },
  { label: "Practice", route: tabs[4], Icon: GraduationCap },
  { label: "Progress", route: tabs[5], Icon: ChartNoAxesCombined },
];
const studyViews = [
  { label: "Reading desk", route: tabs[1], Icon: BookOpen },
  { label: "Teacher", route: "Teacher", Icon: GraduationCap },
  { label: "Marauder’s Map", route: tabs[3], Icon: MapIcon },
];
function routeFromHash() {
  try {
    const route = decodeURIComponent(location.hash.slice(1));
    return [...tabs, "Teacher"].includes(route) ? route : tabs[0];
  } catch {
    return tabs[0];
  }
}
const useShell = create<any>((set) => ({
  theme: "lumos",
  change: (theme) => {
    write("theme", theme);
    set({ theme });
  },
}));
const client = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});
const empty = {
  refs: [],
  queue: [],
  scope: {},
  nodes: {},
  assigned: [],
  stats: {},
  lessons: [],
  events: [],
  skipped: {},
  history: [],
  bridges: [],
  goal: "",
  minutes: 30,
};
export default function Page() {
  const [ready, set] = useState(false);
  useEffect(() => {
    useShell.getState().change(read("theme", "lumos"));
    set(true);
  }, []);
  return (
    <QueryClientProvider client={client}>
      {ready && <Root />}
    </QueryClientProvider>
  );
}
function Root() {
  const list = useQuery({
    queryKey: ["directory"],
    queryFn: () => api(null, "workspaces"),
  });
  const params = new URLSearchParams(location.search);
  const names = list.data || {};
  const id =
    params.get("session") ||
    sessionStorage.getItem("active") ||
    read("last", "");
  const active =
    names[id] && !read(id + ":archive")
      ? id
      : Object.keys(names).find((k) => !read(k + ":archive")) || "";
  if (list.error)
    return (
      <p className="paper">
        Unable to reach the local study server. {String(list.error)}
      </p>
    );
  if (!list.data) return <div className="loading">Opening Owlery…</div>;
  if (params.has("session") && id !== active)
    return (
      <p className="paper">
        This study session is unavailable. <a href="/">Open the Common Room</a>
      </p>
    );
  return <Academy key={active} id={active} names={names} />;
}
function Academy({ id, names }) {
  const [tab, T] = useState(() => (id ? routeFromHash() : tabs[0])),
    [modal, M] = useState(""),
    [notice, error] = useState(""),
    [busy, B] = useState(""),
    [tokens, V] = useState(""),
    [jobs, J] = useState<any[]>([]),
    [sound, S] = useState(""),
    [q, Q] = useState(""),
    [who, W] = useSaved("name", "Jaide"),
    [menu, U] = useState(id),
    [uid, P] = useSaved(id + ":uid", ""),
    [orb, O] = useSaved(id + ":orb", ""),
    [focus, F] = useState(false);
  const { theme, change } = useShell();
  const [lore, LORE] = useSaved("lore", "hogwarts");
  const profile = read(id + ":profile", {});
  const control = useRef(new AbortController());
  const dash = useQuery<any>({
    queryKey: [id, "dashboard"],
    enabled: !!id,
    refetchInterval: (query) =>
      Object.values<any>(query.state.data?.lectureStatus || {}).some(
        (s) => s.status === "running",
      )
        ? 4000
        : false,
    queryFn: async ({ signal }) => {
      const data = await api(id, "owlery/dashboard", undefined, signal);
      if (data.activity) {
        const r = data.refs.find(
          (r) => r.unit_id === data.activity.ref?.unit_id,
        );
        if (r?.concept) data.activity.ref = r;
      }
      const pages = new Map<string, any[]>();
      for (const ref of data.refs) {
        if (!ref.source_page) continue;
        const key = ref.document_id + ":" + ref.source_page;
        if (!pages.has(key)) pages.set(key, []);
        pages.get(key)!.push(ref);
      }
      for (const parts of pages.values()) {
        if (parts.length > 1)
          parts.forEach((ref, i) => {
            ref.part = i + 1 + " of " + parts.length;
          });
      }
      return data;
    },
  });
  const health = useQuery({
    queryKey: [id, "health"],
    enabled: !!id,
    queryFn: () => api(id, "owlery/health"),
    refetchInterval: 30000,
  });
  const d = dash.data || empty;
  const ref = d.refs.find((r) => r.unit_id === uid) || d.refs[0];
  const pending = jobs.filter((j) => ["queued", "running"].includes(j.status));
  const refresh = () => dash.refetch();
  const go = (t) => {
    M("");
    F(false);
    T(t);
    location.hash = encodeURIComponent(t);
    window.scrollTo(0, 0);
  };
  function switchTo(k, t = tabs[0]) {
    write("last", k);
    sessionStorage.setItem("active", k);
    location.assign("/?session=" + k + "#" + encodeURIComponent(t));
    if (k === id) location.reload();
  }
  const close = () => M("");
  const visit = (u) => {
    P(u);
    go("Workspace");
  };
  const focusToggle = () =>
    change(
      theme === "focus"
        ? read("previous", "lumos")
        : (write("previous", theme), "focus"),
    );
  async function task(fn, msg = "Consulting the archives…") {
    if (busy) return false;
    B(msg);
    V("");
    error("");
    try {
      return await fn();
    } catch (e) {
      error(String(e));
      return false;
    } finally {
      B("");
      V("");
    }
  }
  async function act(body, after?: (v: any) => void, msg?: string) {
    return task(async () => {
      const result = await stream(
        id,
        { revision: d.revision, ...body },
        V,
        control.current.signal,
      );
      if (after) after(result);
      if (!["tip", "chat", "diary", "simplify", "step"].includes(body.op))
        await refresh();
      return result;
    }, msg);
  }
  const [cards, setCards] = useState<any>({});
  useEffect(() => {
    let current = true;
    async function load() {
      for (const key of Object.keys(names)) {
        if (!current) return;
        if (key === id || read(key + ":archive")) continue;
        try {
          let data = await api(key, "owlery/summary");
          if (current) {
            write(key + ":summary", data);
            setCards((s) => ({ ...s, [key]: data }));
          }
        } catch {}
      }
    }
    load();
    return () => {
      current = false;
    };
  }, [id, names]);
  const [search, R] = useState<any[]>([]);
  useEffect(() => {
    if (!id) return;
    const ctl = new AbortController();
    control.current = ctl;
    let last = "";
    async function watch() {
      try {
        const res = await fetch("/api/owlery/imports", {
          headers: { "X-Study-Session": id },
          signal: ctl.signal,
        });
        if (!res.ok) return;
        const reader = res
          .body!.pipeThrough(new TextDecoderStream())
          .getReader();
        let buf = "";
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += value;
          const parts = buf.split("\n\n");
          buf = parts.pop()!;
          for (const part of parts) {
            const rows = JSON.parse(part.slice(6));
            J(rows);
            const ready = rows
              .filter((j) => j.status === "ready")
              .map((j) => j.id)
              .join();
            if (ready !== last) {
              last = ready;
              refresh();
            }
          }
        }
        if (!ctl.signal.aborted)
          setTimeout(() => {
            if (!ctl.signal.aborted) watch();
          }, 6000);
      } catch {}
    }
    watch();
    return () => ctl.abort();
  }, [id]);
  useEffect(() => {
    if (!dash.data) return;
    const got = d.assigned.filter((u) => d.stats[u]?.correct).length;
    write(id + ":summary", {
      count: new Set(d.refs.map((r) => r.document_id)).size,
      due: d.queue.length,
      coverage: percent(got, d.assigned.length),
      exam: d.exam,
      misses: d.assigned.filter((u) => d.stats[u]?.outcome === "missed").length,
    });
    const bounds = profile.range?.match(/^(\d+)\s*-\s*(\d+)$/);
    if (
      bounds &&
      d.refs.length &&
      !Object.keys(d.scope).some((k) => d.scope[k][0] != null) &&
      !read(id + ":rangeSet") &&
      !pending.length
    ) {
      write(id + ":rangeSet", true);
      act({
        op: "plan",
        goal: d.goal,
        minutes: d.minutes,
        exam: d.exam,
        scope: Object.fromEntries(
          Object.keys(d.scope).map((k) => [k, [+bounds[1], +bounds[2]]]),
        ),
      });
    }
  }, [dash.data]);
  useEffect(() => {
    const handle = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        M("wand");
      }
      if (
        e.shiftKey &&
        e.key === "M" &&
        !/INPUT|TEXTAREA/.test(e.target.tagName)
      )
        focusToggle();
    };
    const route = () => {
      if (location.hash !== "#main") {
        F(false);
        M("");
        T(id ? routeFromHash() : tabs[0]);
      }
    };
    window.addEventListener("keydown", handle);
    window.addEventListener("hashchange", route);
    return () => {
      window.removeEventListener("keydown", handle);
      window.removeEventListener("hashchange", route);
    };
  });
  useEffect(() => {
    if (!id || tab === tabs[0]) return;
    const t = setInterval(() => {
      if (!document.hidden) {
        let k = id + ":time:" + new Date().toDateString();
        write(k, read(k, 0) + 15);
      }
    }, 15000);
    return () => clearInterval(t);
  }, [tab]);
  useEffect(() => {
    if (!q.trim() || !id) {
      R([]);
      return;
    }
    const timer = setTimeout(
      () =>
        api(
          id,
          "owlery/search?q=" + encodeURIComponent(q.replace(/^accio /i, "")),
        )
          .then(R)
          .catch(() => R([])),
      280,
    );
    return () => clearTimeout(timer);
  }, [q]);
  const round = read(id + ":practice", null);
  const activityCount =
    d.queue.length +
    (d.activity && !d.queue.some((item) => item.uid === d.activity.ref?.unit_id)
      ? 1
      : 0);
  const practicePending = !!(round || d.activity);
  const lesson =
    d.lessons.find(
      (l) => l.phase !== "ended" && l.session_id === read(id + ":lesson"),
    ) || d.lessons.find((l) => l.phase !== "ended");
  const nextLabel = !id
    ? "Create your first session"
    : !ref
      ? "Add study materials"
      : practicePending
        ? "Resume practice"
        : lesson
          ? "Resume lesson"
          : d.queue.length
            ? "Start today’s study session"
            : "Open study plan";
  function start() {
    if (!id) return M("new");
    if (!ref) return M("add");
    if (practicePending) return go("Practice Hall");
    if (lesson) {
      write(id + ":lesson", lesson.session_id);
      return go("Teacher");
    }
    const item = d.queue[0];
    if (item)
      return act(
        { op: "start", ...item },
        () => go("Practice Hall"),
        "Spinning the Time-Turner…",
      );
    go("Study Planner");
  }
  const spells = [
    "Lumos",
    "Nox",
    "Protego",
    "Revelio",
    "Riddikulus",
    "Alohomora",
    "Obliviate",
    "Expecto Patronum",
    "Mischief Managed",
  ];
  function cast(x) {
    close();
    Q("");
    if ([...tabs, "Teacher"].includes(x))
      return id || x === tabs[0] ? go(x) : M("new");
    if (x === "Lumos" || x === "Nox") change(x.toLowerCase());
    else if (x === "Protego") focusToggle();
    else if (x === "Mischief Managed") go(tabs[0]);
    else if (x === "Revelio") {
      write(id + ":reveal", true);
      go("Workspace");
      window.dispatchEvent(new Event("reveal"));
    } else if (x === "Riddikulus" && ref)
      act(
        { op: "simplify", uid: d.activity?.ref.unit_id || ref.unit_id },
        (v) => error(v.text),
      );
    else if (x === "Alohomora") {
      let key = read(id + ":node");
      if (key) {
        write(id + ":unlocked", [
          ...new Set([...read(id + ":unlocked", []), key]),
        ]);
        location.hash = encodeURIComponent(tabs[3]);
        location.reload();
      } else {
        go(tabs[3]);
        error("Select a locked concept and choose Unlock override.");
      }
    } else if (
      x === "Obliviate" &&
      ref &&
      confirm("Reset recall for " + place(ref) + "?")
    )
      act({ op: "reset", uid: ref.unit_id });
    else if (x === "Expecto Patronum") {
      write(id + ":warm", true);
      go("Practice Hall");
      window.dispatchEvent(new Event("warm"));
    }
  }
  const today = new Date(),
    hour = today.getHours();
  const archive = Object.keys(names).filter((k) => read(k + ":archive")),
    active = Object.keys(names).filter((k) => !read(k + ":archive"));
  const monster = active.sort(
    (a, b) => read(b + ":summary", {}).misses - read(a + ":summary", {}).misses,
  )[0];
  const dateLeft = (x) =>
    x ? Math.ceil((Date.parse(x + "T23:59:59") - Date.now()) / 86400000) : null;
  const c = {
    activityCount,
    id,
    d,
    lore,
    ref,
    uid,
    P,
    go,
    refresh,
    act,
    task,
    visit,
    modal,
    M,
    close,
    error,
    profile,
    busy,
    who,
    orb,
    O,
    switchTo,
    names,
    focus,
    F,
    jobs,
    start,
  };
  const greeting = hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening";
  const current =
    d.activity?.ref ||
    (round
      ? d.refs.find((r) => r.unit_id === round.ids?.[0])
      : !lesson && d.refs.find((r) => r.unit_id === d.queue[0]?.uid));
  const coverage = percent(
    d.assigned.filter((u) => d.stats[u]?.correct).length,
    d.assigned.length,
  );
  function fuzzy(t) {
    let i = 0;
    const target = q.toLowerCase().trim();
    for (const char of t.toLowerCase()) if (char === target[i]) i++;
    return i === target.length;
  }
  const links = [...tabs, "Teacher", ...spells].filter(fuzzy);
  const studying = studyViews.some((view) => view.route === tab);
  const showSessions = () => {
    U(id);
    M("sessions");
  };
  const actions = [
    { Icon: Flame, label: "Remembrall", action: () => M("orb") },
    { Icon: Music, label: "Ambience", action: () => M("sound") },
    {
      Icon: theme === "nox" ? Sun : Moon,
      label: theme === "nox" ? "Light mode" : "Night mode",
      action: () => {
        change(theme === "nox" ? "lumos" : "nox");
        close();
      },
    },
    {
      Icon: Maximize,
      label: theme === "focus" ? "Leave focus mode" : "Focus mode",
      action: () => {
        focusToggle();
        close();
      },
    },
    { Icon: Settings, label: "Settings", action: () => M("settings") },
  ];

  return (
    <div
      className={
        "shell room-" +
        (tab === "Teacher"
          ? "classroom"
          : ["common", "library", "planner", "map", "practice", "progress"][
              tabs.indexOf(tab)
            ]) +
        " " +
        theme +
        " " +
        greeting +
        (focus ? " fullscreen" : "")
      }
    >
      <a href="#main" className="skip">
        Skip to content
      </a>
      <Ambience kind={sound} />
      <header className="wood mast">
        <button className="brand" onClick={() => go(tabs[0])}>
          <Owl />
          Owlery
        </button>
        <button
          className="session"
          title={names[id] || "Sessions"}
          onClick={showSessions}
        >
          <span>{names[id] || "Sessions"}</span>
          <ChevronDown />
        </button>
        <nav aria-label="Main">
          {primary.map(({ route, label, Icon }) => (
            <button
              key={route}
              aria-current={
                tab === route || (studying && route === tabs[1])
                  ? "page"
                  : undefined
              }
              onClick={() => (id || route === tabs[0] ? go(route) : M("new"))}
            >
              <Icon />
              {label}
            </button>
          ))}
        </nav>
        <div className="tools">
          {pending.length > 0 && (
            <button aria-label="Import progress" onClick={() => M("imports")}>
              {pending.length} importing
            </button>
          )}
          <button
            title="Search · Ctrl K"
            aria-label="Search"
            onClick={() => M("wand")}
          >
            <Search />
          </button>
          <button
            title="Study tools and settings"
            aria-label="Study tools and settings"
            className={orb ? "reminder" : ""}
            onClick={() => M("tools")}
          >
            <SlidersHorizontal />
          </button>
        </div>
      </header>
      {modal === "tools" && (
        <Modal title="Study tools" close={close}>
          <div className="stack tool-menu">
            {actions.map(({ Icon, label, action }) => (
              <button key={label} onClick={action}>
                <Icon />
                {label}
                {label === "Remembrall" && orb && " · Review needed"}
              </button>
            ))}
            <small>
              {health.data?.online ? "Local AI ready" : "Checking local AI"} ·{" "}
              {new Set(d.refs.map((r) => r.document_id)).size} sources indexed
            </small>
          </div>
        </Modal>
      )}
      {hour >= 18 && (
        <div className="candles decor" aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
        </div>
      )}
      <main id="main" key={tab}>
        {studying && (
          <div
            role="group"
            aria-label="Study views"
            className="study-views wood"
          >
            {studyViews.map(({ route, label, Icon }) => (
              <button
                key={route}
                aria-current={tab === route ? "page" : undefined}
                onClick={() => go(route)}
              >
                <Icon />
                {label}
              </button>
            ))}
          </div>
        )}

        {Object.entries<any>(d.lectureStatus || {}).map(([doc, status]) =>
          status.status === "ready" ? null : (
            <section className="paper spread lecture-state" key={doc}>
              <b>
                {sourceTitle(
                  d.refs.find((r) => r.document_id === doc)?.source_name,
                )}
              </b>
              {status.status === "error" ? (
                <>
                  <span>{status.error}</span>
                  <button onClick={() => act({ op: "graph", doc })}>
                    Retry concept extraction
                  </button>
                </>
              ) : (
                <span role="status">
                  {status.total && status.done === status.total
                    ? "Linking prerequisites…"
                    : "Extracting concepts… " +
                      (status.total ? status.done + " / " + status.total : "")}
                </span>
              )}
            </section>
          ),
        )}
        {dash.error ? (
          <div className="paper">
            {String(dash.error)}{" "}
            <button onClick={() => refresh()}>Retry</button>
          </div>
        ) : id && dash.isPending ? (
          <div className="loading">Opening your books…</div>
        ) : tab === tabs[0] ? (
          <div className="home">
            <p className="ribbon welcome decor">
              Good {greeting}, {who}. What shall we learn today?
            </p>
            <section className="hero wood">
              <div className="inlay decor" aria-hidden="true">
                <i />
                <i />
                <i />
                <i />
              </div>

              <div className="eyebrow">
                <Feather />
                {lore === "hogwarts" ? "Room of Requirement" : "Common Room"}
              </div>
              <h1>{names[id] || "Welcome to Owlery"}</h1>
              {ref ? (
                <>
                  <p className="next-reading">
                    {current
                      ? current.concept || place(current)
                      : lesson
                        ? "Your classroom is ready."
                        : practicePending
                          ? "Pick up your last activity."
                          : "Your queue is clear for today."}
                  </p>
                  <div className="study-summary">
                    <span>{coverage}% recalled</span>
                    {d.exam && <span>Exam in {dateLeft(d.exam)} days</span>}
                  </div>
                  <progress
                    aria-label="Recall coverage"
                    value={coverage}
                    max={100}
                  />
                </>
              ) : (
                <p>
                  {id
                    ? "Add a reading or lecture to start studying."
                    : "Create a session to organize your readings, lessons and practice."}
                </p>
              )}
              <button className="gold" disabled={!!busy} onClick={start}>
                {nextLabel}
                <ArrowRight />
              </button>
              <button
                type="button"
                className="decor constellation plain"
                aria-label="Open secret owl post"
                onClick={() => M("secret")}
              >
                <span className="owl" />
              </button>
            </section>
            {active.length > 1 && (
              <div className="session-shelf" aria-label="Active study sessions">
                {active.slice(0, 3).map((k, i) => {
                  const house = houses.indexOf(read(k + ":profile", {}).house);
                  const recalled = k === id ? coverage : cards[k]?.coverage;
                  const sources =
                    k === id
                      ? new Set(d.refs.map((r) => r.document_id)).size
                      : cards[k]?.count;
                  return (
                    <div key={k} className="book">
                      <button
                        className="plain"
                        aria-current={id === k ? "true" : undefined}
                        onClick={() =>
                          k === id ? go("Workspace") : switchTo(k)
                        }
                      >
                        <span className={"flag f" + (house < 0 ? i : house)}>
                          <Owl />
                        </span>
                        <strong>{names[k]}</strong>
                        <small>
                          {sources ?? "—"}{" "}
                          {sources === 1 ? "source" : "sources"} ·{" "}
                          {recalled ?? "—"}% recalled
                        </small>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
            {id && (
              <section className="home-actions paper">
                {ref && (
                  <button onClick={() => go(tabs[2])}>
                    <CalendarDays />
                    <span>
                      <b>Today’s plan</b>
                      <small>
                        {activityCount}{" "}
                        {activityCount === 1 ? "activity" : "activities"} ·{" "}
                        {4 * activityCount} min
                      </small>
                    </span>
                  </button>
                )}
                <button onClick={showSessions}>
                  <LibraryBig />
                  <span>
                    <b>My sessions</b>
                    <small>{active.length} active</small>
                  </span>
                </button>
                <button onClick={() => M("new")}>
                  <Plus />
                  <b>New session</b>
                </button>
              </section>
            )}
          </div>
        ) : tab === "Workspace" || tab === "Teacher" ? (
          <Desk c={c} teacher={tab === "Teacher"} />
        ) : tab === tabs[2] || tab === tabs[4] ? (
          <Learn c={c} planner={tab === tabs[2]} />
        ) : (
          <Atlas c={c} map={tab === tabs[3]} />
        )}
      </main>
      {(busy || notice) && (
        <aside role="status" className="toast wood">
          {busy || notice}
          {busy && <p>{tokens.slice(-260)}</p>}
          {!busy && <button onClick={() => error("")}>Dismiss</button>}
        </aside>
      )}
      {["new", "add"].includes(modal) && <Wizard c={c} add={modal === "add"} />}
      {modal === "secret" && (
        <Modal title="A letter by owl post" close={close}>
          <div className="stack">
            <div className="owl" />
            <h2>Dear {who},</h2>
            <p>
              {profile.house ? "A message from " + profile.house + ". " : ""}The
              castle keeps a few secrets. Press Ctrl + K to open the spellbook.
              Cast Protego when you need a quiet desk, or try Nox after dark.
            </p>
            {ref && <p>Someone left invisible ink on your reading desk…</p>}
            <button
              className="gold"
              onClick={() => cast(ref ? "Revelio" : "Nox")}
            >
              {ref ? "Cast Revelio" : "Cast Nox"}
            </button>
          </div>
        </Modal>
      )}
      {modal === "sessions" && (
        <Modal title="Study sessions" close={close}>
          <div className="stack">
            {[...active, ...archive].map((k) => (
              <button
                className={
                  "session-choice " +
                  (menu === k ? "primary " : "") +
                  (monster === k && cards[k]?.misses ? "monster" : "")
                }
                key={k}
                onClick={() => U(k)}
              >
                <b>
                  {names[k]}{" "}
                  {archive.includes(k)
                    ? "(archived)"
                    : k === id
                      ? "(current)"
                      : ""}
                </b>
                {!archive.includes(k) && (
                  <small>
                    {k === id
                      ? new Set(d.refs.map((r) => r.document_id)).size
                      : (cards[k]?.count ?? "—")}{" "}
                    sources ·{" "}
                    {k === id ? coverage : (cards[k]?.coverage ?? "—")}%
                    recalled ·{" "}
                    {k === id ? activityCount : (cards[k]?.due ?? "—")} due
                  </small>
                )}
              </button>
            ))}
            {menu && (
              <div className="row">
                {!archive.includes(menu) && (
                  <button onClick={() => switchTo(menu)}>Open</button>
                )}
                {(menu === "previous"
                  ? ["duplicate", "archive"]
                  : ["rename", "duplicate", "archive", "delete"]
                ).map((op) => (
                  <button
                    key={op}
                    onClick={() =>
                      task(async () => {
                        if (op === "archive") {
                          write(menu + ":archive", !read(menu + ":archive"));
                          location.href = "/";
                          return;
                        }
                        if (
                          op === "delete" &&
                          !confirm("Remove this study session?")
                        )
                          return;
                        const name =
                          op === "rename"
                            ? prompt("New name", names[menu])
                            : names[menu] + " copy";
                        if (!name) return;
                        const res = await api(menu, "owlery/manage", {
                          op,
                          name,
                        });
                        if (res.id) {
                          write(
                            res.id + ":profile",
                            read(menu + ":profile", {}),
                          );
                          switchTo(res.id);
                        } else if (op === "delete" && menu === id)
                          location.href = "/";
                        else location.reload();
                      })
                    }
                  >
                    {op === "archive" && archive.includes(menu)
                      ? "Restore"
                      : op}
                  </button>
                ))}
              </div>
            )}
            <button className="gold" onClick={() => M("new")}>
              + New session
            </button>
          </div>
        </Modal>
      )}
      {modal === "wand" && (
        <Modal title="Wand bar" close={close}>
          <input
            autoFocus
            aria-label="Search"
            placeholder="Accio a topic, command or page…"
            value={q}
            onChange={(e) => Q(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                if (!q.trim()) return;
                if (links.length) cast(links[0]);
                else if (search[0]) visit(search[0].uid);
              }
            }}
          />
          <div className="stack">
            {(q.trim() ? links : [...tabs, "Teacher"]).map((x) => (
              <button key={x} onClick={() => cast(x)}>
                {x}
              </button>
            ))}
            {q.trim() &&
              Object.entries(d.nodes)
                .filter(([k, v]: any) =>
                  v.title
                    .toLowerCase()
                    .includes(q.toLowerCase().replace(/^accio /, "")),
                )
                .map(([k, v]: any) => (
                  <button
                    key={k}
                    onClick={() => {
                      write(id + ":node", k);
                      if (tab === tabs[3])
                        window.dispatchEvent(
                          new CustomEvent("locate-concept", { detail: k }),
                        );
                      go(tabs[3]);
                    }}
                  >
                    {v.title}
                  </button>
                ))}
            {search.map((x) => (
              <button key={x.uid} onClick={() => visit(x.uid)}>
                {x.label} · {x.text}
              </button>
            ))}
          </div>
        </Modal>
      )}
      {modal === "settings" && (
        <Modal title="Settings" close={close}>
          <label>
            Display name
            <input value={who} onChange={(e) => W(e.target.value)} />
          </label>
          <label>
            Academy names
            <select value={lore} onChange={(e) => LORE(e.target.value)}>
              <option value="original_academy">Original academy</option>
              <option value="hogwarts">Hogwarts</option>
            </select>
          </label>
          <label>
            Appearance
            <select value={theme} onChange={(e) => change(e.target.value)}>
              <option value="lumos">Academy</option>
              <option value="nox">Dark Castle</option>
              <option value="focus">Clean Focus</option>
            </select>
          </label>
        </Modal>
      )}
      {modal === "sound" && (
        <Modal title="Soundscape" close={close}>
          <div className="stack">
            {[
              "",
              "Crackling fireplace",
              "Castle rain",
              "Quill scratching",
              "Library hum",
              ...(read("express") ? ["Express cabin"] : []),
            ].map((s) => (
              <button
                key={s}
                onClick={() => {
                  S(s);
                  close();
                }}
              >
                {s || "Silence"}
              </button>
            ))}
          </div>
        </Modal>
      )}
      {modal === "orb" && (
        <Modal title="Remembrall" close={close}>
          {orb ? (
            <button
              onClick={() => {
                visit(orb.uid);
                O("");
              }}
            >
              {orb.text} →
            </button>
          ) : (
            "No reminders right now."
          )}
        </Modal>
      )}
      {modal === "imports" && (
        <Modal title="Preparing your materials" close={close}>
          {jobs.map((j) => (
            <p key={j.id}>
              {j.name} · {j.stage} {j.completed}/{j.total} {j.error}
            </p>
          ))}
        </Modal>
      )}
    </div>
  );
}
