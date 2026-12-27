"use client";
import React, { useState, useEffect, useRef } from "react";
import {
  Modal,
  api,
  assetUrl,
  deleteSource,
  isDemo,
  place,
  clip,
  sourceTitle,
  Rich,
  Entry,
  useSaved,
  read,
  write,
  titles,
  modes,
} from "./core";
import { instructor, Mentor } from "./admission";
import { motion } from "motion/react";
import { Diary, Sprint, rooms, Loading } from "./magic";
import {
  Ear,
  Bookmark,
  Glasses,
  Feather,
  Mic,
  Plus,
  Minus,
  Trash2,
  Maximize2,
  Minimize2,
  PanelRightOpen,
  PanelRightClose,
} from "lucide-react";

function useFullscreen(ref: React.RefObject<HTMLDivElement | null>) {
  const [isFs, setIsFs] = useState(false);
  useEffect(() => {
    const sync = () => {
      const domFs = Boolean(
        ref.current && document.fullscreenElement === ref.current,
      );
      const browserFs =
        !document.fullscreenElement &&
        window.matchMedia("(display-mode: fullscreen)").matches;
      setIsFs(domFs || browserFs);
    };
    sync();
    document.addEventListener("fullscreenchange", sync);
    window.addEventListener("resize", sync);
    return () => {
      document.removeEventListener("fullscreenchange", sync);
      window.removeEventListener("resize", sync);
    };
  }, [ref]);
  const toggleFs = () => {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    } else {
      void ref.current?.requestFullscreen?.().catch(() => {});
    }
  };
  return [isFs, toggleFs] as const;
}

function SidebarToggle({
  open,
  onClick,
}: {
  open: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="fs-tutor-toggle"
      aria-label={open ? "Hide AI Tutor sidebar" : "Open AI Tutor sidebar"}
      aria-expanded={open}
      title={open ? "Hide AI Tutor" : "Open AI Tutor"}
      onClick={onClick}
    >
      {open ? <PanelRightClose /> : <PanelRightOpen />}
    </button>
  );
}

function Page({
  c,
  r,
  zoom = 1,
  cloak = false,
  excerpt = 0,
  isFs = false,
  toggleFs,
}: {
  c: any;
  r: any;
  zoom?: number;
  cloak?: boolean;
  excerpt?: number;
  isFs?: boolean;
  toggleFs?: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const stop = useRef<number | null>(null);
  useEffect(() => {
    if (!excerpt || !video.current) return;
    const player = video.current;
    player.currentTime = r.start_seconds;
    stop.current = r.start_seconds + 30;
    player.play().catch(() => c.error("Press play to hear this clip."));
  }, [excerpt]);
  const [areas, setAreas] = useState<any[]>([]);
  const canvas = useRef<HTMLCanvasElement>(null),
    [message, set] = useState("");
  const url = isDemo()
    ? assetUrl(
        r.document_id === "doc-memgpt"
          ? "/demo-memgpt.pdf"
          : "/demo-reflexion.pdf",
      )
    : "/api/owlery/source/" + r.document_id + "?session=" + c.id;
  useEffect(() => {
    if (!r.source_page) return;
    let disposed = false,
      job: any;
    set("Opening page…");
    import("pdfjs-dist")
      .then(async (pdf) => {
        pdf.GlobalWorkerOptions.workerSrc = assetUrl("/pdf.worker.min.mjs");
        if (disposed) return;
        job = pdf.getDocument({
          url,
          disableAutoFetch: true,
          disableStream: true,
        });
        const page = await (await job.promise).getPage(r.source_page);
        if (disposed || !canvas.current) return;
        const el = canvas.current,
          v = page.getViewport({
            scale: Math.min(2, 1600 / page.getViewport({ scale: 1 }).width),
          });
        el.width = v.width;
        el.height = v.height;
        await page.render({
          canvas: el,
          canvasContext: el.getContext("2d")!,
          viewport: v,
        }).promise;
        if (!disposed) {
          const content = await page.getTextContent();
          // PDF.js often splits formulas into individual glyphs. Mask the full line.
          const lines: any[] = [];
          let previous: any;
          for (const item of content.items as any[]) {
            if (!item.str?.trim()) continue;
            const last = lines.at(-1);
            const [x, y] = item.transform.slice(4);
            if (
              last &&
              !previous?.hasEOL &&
              Math.abs(y - last.transform[5]) <
                Math.max(item.height, last.height) * 0.55 &&
              x >= last.transform[4] &&
              x - last.transform[4] - last.width < Math.max(24, item.height * 2)
            ) {
              last.str += " " + item.str;
              last.width = Math.max(
                last.width,
                x + item.width - last.transform[4],
              );
              last.height = Math.max(last.height, item.height);
            } else lines.push({ ...item });
            previous = item;
          }
          const marks = lines
            .filter(
              (item: any) =>
                item.str &&
                /([=\u2211\u222b\u221a]|definition|theorem|lemma|defined as|formula|refers to|is called|means that|is defined|denotes)/i.test(
                  item.str,
                ),
            )
            .map((item: any) => {
              const [x, y] = v.convertToViewportPoint(
                item.transform[4],
                item.transform[5],
              );
              const h = Math.max(16, item.height * v.scale);
              return {
                left: (100 * x) / v.width + "%",
                top: (100 * (y - h)) / v.height + "%",
                width: (100 * item.width * v.scale) / v.width + "%",
                height: (125 * h) / v.height + "%",
              };
            });
          setAreas(marks);
          set("");
        }
      })
      .catch(() => {
        if (!disposed)
          set("Preview unavailable. Read the extracted passage below.");
      });
    return () => {
      disposed = true;
      job?.destroy();
    };
  }, [url, r.source_page]);
  const jump = (el) => {
    const saved = read(c.id + ":media");
    el.currentTime =
      !excerpt && saved?.uid === r.unit_id && saved.at < el.duration
        ? saved.at
        : r.start_seconds || 0;
  };
  return r.source_page ? (
    <div className="flat">
      {message}
      <div className="sheet" style={{ width: zoom * 100 + "%" }}>
        <canvas
          aria-label={place(r)}
          tabIndex={0}
          className={cloak && !areas.length ? "cloak" : ""}
          ref={canvas}
          style={{ width: "100%" }}
        />
        {areas.map((area, i) => (
          <button
            key={i}
            className={cloak ? "mask" : "underlineWord"}
            style={area}
            aria-label="Reveal highlighted formula"
            onClick={(e) => {
              e.currentTarget.classList.toggle("lifted");
              e.currentTarget.blur();
            }}
          />
        ))}
      </div>
    </div>
  ) : (
    <div className="video-wrap">
      {toggleFs && (
        <button
          type="button"
          className="video-fs-btn"
          aria-label={isFs ? "Exit fullscreen" : "Watch in fullscreen with AI Tutor"}
          title={isFs ? "Exit fullscreen" : "Fullscreen with AI Tutor"}
          onClick={toggleFs}
        >
          {isFs ? <Minimize2 /> : <Maximize2 />}
        </button>
      )}
      <video
        ref={video}
        key={r.unit_id}
        src={url}
        controls
        controlsList="nofullscreen"
        preload="metadata"
        onDoubleClick={(e) => {
          if (toggleFs) {
            e.preventDefault();
            toggleFs();
          }
        }}
        onLoadedMetadata={(e) => jump(e.currentTarget)}
        onTimeUpdate={(e) => {
          const v = e.currentTarget;
          if (stop.current !== null && v.currentTime >= stop.current) {
            v.pause();
            const end = stop.current;
            stop.current = null;
            v.currentTime = end;
          }
          write(c.id + ":timestamp", v.currentTime);
          write(c.id + ":media", { uid: r.unit_id, at: v.currentTime });
          window.dispatchEvent(new Event("owlery:media"));
        }}
      />
    </div>
  );
}
function Tutor({ c, r, className = "" }) {
  const [thread, H] = useSaved(c.id + ":chat:" + r.document_id, []);
  const currentRef = () => {
    const media = read(c.id + ":media", null);
    const seconds = media?.uid === r.unit_id ? media.at : r.start_seconds;
    return r.source_page
      ? r
      : c.d.refs.find(
          (x) =>
            x.document_id === r.document_id &&
            x.start_seconds <= seconds &&
            x.end_seconds > seconds,
        ) || r;
  };
  const [askingAt, setAskingAt] = useState(() => place(currentRef()));
  useEffect(() => {
    const sync = () => {
      const next = place(currentRef());
      setAskingAt((prev) => (prev === next ? prev : next));
    };
    sync();
    window.addEventListener("owlery:media", sync);
    return () => window.removeEventListener("owlery:media", sync);
  }, [c.id, r.unit_id, r.document_id, r.source_page, r.start_seconds]);
  async function ask(text, op = "chat") {
    const now = currentRef();
    return c.act(
      {
        op,
        text,
        uid: now.unit_id,
        history: thread
          .slice(-4)
          .map((x) => ({ question: x.text, answer: x.answer, label: x.label })),
        context: [
          place(now),
          c.profile,
          read(c.id + ":highlight", ""),
          c.d.activity?.last_answer,
        ],
      },
      (v) =>
        H(
          [
            ...thread,
            { text, answer: v.text, uid: now.unit_id, label: place(now) },
          ].slice(-40),
        ),
    );
  }
  return (
    <aside className={"paper stack " + className}>
      <div className="spread">
        <h2>AI Tutor</h2>
        {thread.length > 0 && (
          <button
            onClick={() => {
              if (confirm("Clear this tutor conversation on this device?"))
                H([]);
            }}
          >
            Clear chat
          </button>
        )}
      </div>
      <Mentor c={c} />
      <div className="row">
        {[
          "Explain this page",
          "Give an example",
          "Test my knowledge",
          "Simplify",
        ].map((s) => (
          <button key={s} onClick={() => ask(s)}>
            {s}
          </button>
        ))}
      </div>
      <div className="thread">
        {thread.map((x, i) => (
          <article key={i}>
            <strong>{x.text}</strong>
            <Rich>{x.answer}</Rich>
            <button onClick={() => c.visit(x.uid)}>{x.label}</button>
          </article>
        ))}
      </div>
      <small>Asking about {askingAt}</small>
      <Entry c={c} label="Ask your tutor…" submit={ask} />
      <Diary key={r.unit_id} c={c} r={r} />
    </aside>
  );
}
function Reading({ c, r, openSources, toggleTutor, tutor, isFs, toggleFs }) {
  const [zoom, Z] = useState(1),
    [cloak, C] = useState(false),
    [reveal, R] = useState(read(c.id + ":reveal") === r.document_id),
    [excerpt, play] = useState(() =>
      sessionStorage.getItem(c.id + ":ear") === r.unit_id ? 1 : 0,
    ),
    [book, B] = useSaved(c.id + ":bookmarks", []),
    [tip, T] = useSaved(c.id + ":tip:" + r.unit_id, ""),
    [text, X] = useState("");
  const [notes, N] = useSaved(c.id + ":notes:" + r.unit_id, "");
  const refs = c.d.refs.filter((p) => p.document_id === r.document_id),
    mapped = refs.some((p) => p.concept),
    i = refs.findIndex((p) => p.unit_id === r.unit_id);
  useEffect(() => {
    sessionStorage.removeItem(c.id + ":ear");
    api(c.id, "owlery/passage/" + r.unit_id)
      .then((v) => X(v.text))
      .catch((e) => c.error(String(e)));
    const show = () => R(true);
    window.addEventListener("reveal", show);
    return () => window.removeEventListener("reveal", show);
  }, []);
  function jump(v) {
    if (["9.75", "9 3/4", "9¾"].includes(v.trim())) {
      write("express", true);
      const ac = new AudioContext(),
        o = ac.createOscillator(),
        g = ac.createGain();
      o.connect(g);
      g.connect(ac.destination);
      o.frequency.value = 660;
      o.frequency.exponentialRampToValueAtTime(990, ac.currentTime + 0.25);
      g.gain.value = 0.04;
      g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.8);
      const hiss = ac.createBufferSource();
      hiss.buffer = ac.createBuffer(
        1,
        Math.floor(ac.sampleRate * 0.55),
        ac.sampleRate,
      );
      const noise = hiss.buffer.getChannelData(0);
      for (let i = 0; i < noise.length; i++)
        noise[i] =
          (Math.random() - 0.5) * 0.45 * Math.sin((Math.PI * i) / noise.length);
      hiss.connect(g);
      hiss.start();
      o.start();
      o.stop(ac.currentTime + 0.8);
      o.onended = () => ac.close();
      c.error("Hogwarts Express Cabin unlocked in Soundscape");
      return;
    }
    const dest = refs.find(
      (x) =>
        x.source_page === +v ||
        (!x.source_page &&
          x.start_seconds <= +v * 60 &&
          x.end_seconds > +v * 60),
    );
    if (dest) c.P(dest.unit_id);
    else c.error("Even the Room of Requirement couldn't conjure this page.");
  }
  return (
    <section className="paper stack">
      <div className="reader-title">
        <button onClick={openSources}>Materials</button>
        <h2 title={r.source_name}>{sourceTitle(r.source_name)}</h2>
        <button
          aria-label={isFs ? "Exit fullscreen" : "Enter fullscreen"}
          title={isFs ? "Exit fullscreen" : "Fullscreen"}
          onClick={toggleFs}
        >
          {isFs ? <Minimize2 /> : <Maximize2 />}
        </button>
        <button aria-expanded={tutor} onClick={toggleTutor}>
          {tutor ? "Hide tutor" : "Ask tutor"}
        </button>
      </div>
      <div className="row">
        <button disabled={!i} onClick={() => c.P(refs[i - 1].unit_id)}>
          ←
        </button>
        <input
          className="short"
          aria-label="Page or minute"
          defaultValue={r.source_page || Math.floor(r.start_seconds / 60)}
          onKeyDown={(e) => e.key === "Enter" && jump(e.currentTarget.value)}
        />
        <span>
          of{" "}
          {refs.at(-1).source_page ||
            Math.ceil(refs.at(-1).end_seconds / 60) + " min"}
        </span>
        <button
          disabled={i === refs.length - 1}
          onClick={() => c.P(refs[i + 1].unit_id)}
        >
          →
        </button>
        <button
          aria-label="Zoom out"
          onClick={() => Z(Math.max(0.5, zoom - 0.25))}
        >
          <Minus />
        </button>
        <button
          aria-label="Zoom in"
          onClick={() => Z(Math.min(3, zoom + 0.25))}
        >
          <Plus />
        </button>
        <button
          aria-label="Bookmark"
          aria-pressed={book.includes(r.unit_id)}
          onClick={() =>
            B(
              book.includes(r.unit_id)
                ? book.filter((x) => x !== r.unit_id)
                : [...book, r.unit_id],
            )
          }
        >
          <Bookmark />
        </button>
        <button aria-pressed={cloak} onClick={() => C(!cloak)}>
          <Glasses /> Invisibility Cloak
        </button>
      </div>
      {!r.source_page && mapped && (
        <select
          aria-label="Lecture concepts"
          value={r.concept ? r.unit_id : ""}
          onChange={(e) => c.P(e.target.value)}
        >
          <option disabled value="">
            Jump to concept…
          </option>
          {refs
            .filter((p) => p.concept)
            .map((p) => (
              <option value={p.unit_id} key={p.unit_id}>
                {clip(p)} · {p.concept}
              </option>
            ))}
        </select>
      )}
      {reveal && (
        <details className="revelio" open>
          <summary>Revelio · missed and uncovered</summary>
          <button
            onClick={() => {
              write(c.id + ":reveal", null);
              R(false);
            }}
          >
            Clear highlights
          </button>
          <div className="thread">
            {refs
              .filter((p) => {
                if (
                  !p.source_page &&
                  !p.concept &&
                  mapped &&
                  !c.d.stats[p.unit_id]?.tests
                )
                  return false;
                const s = c.d.stats[p.unit_id];
                return (!s?.taught && !s?.tests) || s?.outcome === "missed";
              })
              .map((p) => (
                <button
                  key={p.unit_id}
                  className={
                    c.d.stats[p.unit_id]?.outcome === "missed"
                      ? "lost"
                      : "unread"
                  }
                  onClick={() => c.P(p.unit_id)}
                >
                  {c.d.stats[p.unit_id]?.outcome === "missed"
                    ? "Missed"
                    : "Uncovered"}{" "}
                  · {place(p)}
                </button>
              ))}
          </div>
        </details>
      )}
      <div className={"annotated " + (tip ? "noted" : "")}>
        <Page
          c={c}
          r={r}
          zoom={zoom}
          cloak={cloak}
          excerpt={excerpt}
          isFs={isFs}
          toggleFs={toggleFs}
        />
        {tip && (
          <aside className="margin-ink">
            <b>Half-Blood Prince’s notes</b>
            <Rich>{tip}</Rich>
            <button onClick={() => T("")}>Clear note</button>
          </aside>
        )}
      </div>
      {!r.source_page && (
        <details className="ears" open>
          <summary>Extendable Ear · 30-second clips</summary>
          <div className="thread">
            {refs
              .filter(
                (p) =>
                  p.concept ||
                  c.d.stats[p.unit_id]?.outcome === "missed" ||
                  p.unit_id === r.unit_id,
              )
              .map((p) => (
                <button
                  key={p.unit_id}
                  className={
                    c.d.stats[p.unit_id]?.outcome === "missed" ? "lost" : ""
                  }
                  onClick={() => {
                    if (p.unit_id === r.unit_id) play((v) => v + 1);
                    else {
                      sessionStorage.setItem(c.id + ":ear", p.unit_id);
                      c.P(p.unit_id);
                    }
                  }}
                >
                  <Ear />
                  {c.d.stats[p.unit_id]?.outcome === "missed"
                    ? "Missed · "
                    : ""}
                  {p.concept || "Transcript"} · {clip(p)}
                </button>
              ))}
          </div>
        </details>
      )}

      <details open={!r.source_page}>
        <summary>
          {r.concept
            ? "Transcript · " + clip(r)
            : "Passage · " + (i + 1) + " of " + refs.length}
        </summary>
        <div
          className={cloak ? "cloak" : ""}
          tabIndex={0}
          onMouseUp={() =>
            write(c.id + ":highlight", window.getSelection()?.toString())
          }
        >
          <Rich>{c.d.nodes[r.concept_id]?.evidence || text}</Rich>
        </div>
      </details>
      <div className="row">
        <button
          onClick={() =>
            c.act({ op: "tip", uid: r.unit_id, context: c.profile }, (v) =>
              T(v.text),
            )
          }
        >
          <Feather /> Margin tip
        </button>
        <button
          aria-pressed={reveal}
          onClick={() => {
            write(c.id + ":reveal", reveal ? "" : r.document_id);
            R(!reveal);
          }}
        >
          Revelio
        </button>
      </div>
      <label>
        Notes
        <textarea value={notes} onChange={(e) => N(e.target.value)} />
      </label>
    </section>
  );
}
function Teacher({ c }) {
  const [id, I] = useSaved(c.id + ":lesson", ""),
    [lesson, L] = useState<any>(),
    [picker, K] = useState(true),
    [creating, create] = useState(false),
    [loading, load] = useState(""),
    [voice, setVoice] = useState(
      isDemo() || c.profile.voice === "Silent" ? "silent" : "local",
    ),
    [mode, M] = useState(
      {
        Structured: "lecture_hall",
        Socratic: "socratic",
        Practical: "study_room",
        "Simple explanations": "simple",
        "Exam preparation": "exam",
      }[c.profile.style] || "study_room",
    ),
    [seg, S] = useState(0),
    [cc, C] = useState(true),
    [speaking, A] = useState(false),
    [word, W] = useState(0),
    [notes, N] = useSaved(c.id + ":teacherNotes", "");
  const [fallback, fall] = useState(false);
  const [simpleNote, setSimpleNote] = useState("");
  const [tutorOpen, setTutorOpen] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const [isFs, toggleFs] = useFullscreen(stageRef);
  const audio = useRef<HTMLAudioElement>(null);
  const allDocs = Array.from(
    new Map<string, string>(
      c.d.refs.map((ref) => [ref.document_id, ref.source_name]),
    ).entries(),
  ).map(([docId, name]) => ({ docId, name }));
  const [selectedDocs, setSelectedDocs] = useState<string[]>(() =>
    allDocs.map((d) => d.docId),
  );
  useEffect(() => {
    const valid = new Set(allDocs.map((d) => d.docId));
    setSelectedDocs((prev) => {
      const kept = prev.filter((k) => valid.has(k));
      return kept.length ? kept : allDocs.map((d) => d.docId);
    });
    if (
      lesson?.document_ids?.some((docId: string) => !valid.has(docId))
    ) {
      stopPlayback();
      L(undefined);
      K(true);
      I("");
    }
  }, [c.d.refs.length]);
  const accept = (l) => {
    I(l.session_id);
    L(l);
    S(read(c.id + ":seg:" + l.session_id + ":" + l.revision, 0));
    K(false);
  };
  const voices = (
    <label className="voice-choice">
      Teacher voice
      <select value={voice} onChange={(e) => setVoice(e.target.value)}>
        <option value="local">Local device</option>
        <option value="silent">Captions only</option>
        {[
          ["en-IN-NeerjaNeural", "India · Female · Neerja"],
          ["en-IN-PrabhatNeural", "India · Male · Prabhat"],
          ["en-US-JennyNeural", "US · Female · Jenny"],
          ["en-US-GuyNeural", "US · Male · Guy"],
          ["en-GB-HollieNeural", "UK · Female · Hollie"],
          ["en-GB-OliverNeural", "UK · Male · Oliver"],
        ].map(([v, label]) => (
          <option value={v} key={v}>
            {label}
          </option>
        ))}
      </select>
      <small>
        Regional accents use Microsoft online speech and send narration text to
        Microsoft.
      </small>
    </label>
  );
  async function manage(l, remove = false) {
    const key = l.session_id;
    if (
      remove &&
      !confirm(
        "Delete this classroom session and its quiz history? Your original materials will stay in the library.",
      )
    )
      return;
    load(key);
    try {
      if (remove) {
        const res = await fetch("/api/sessions/" + encodeURIComponent(key), {
          method: "DELETE",
          headers: { "X-Study-Session": c.id },
        });
        if (!res.ok) throw Error("Could not delete this lesson.");
        if (key === id) {
          I("");
          L(undefined);
        }
        for (const k of Object.keys(localStorage))
          if (
            ["audio", "seg"].some((t) =>
              k.startsWith("owl:" + c.id + ":" + t + ":" + key + ":"),
            )
          )
            localStorage.removeItem(k);
        await c.refresh();
      } else accept(await api(c.id, "sessions/" + key));
    } catch (e) {
      c.error(String(e));
    } finally {
      load("");
    }
  }
  const playback = useRef<any>(null);
  const sending = useRef(false);
  const pendingAdvance = useRef(false);
  const audioCache = useRef(new Map<string, Blob>());
  const timings = picker ? read("classroom-latency", []) : [];
  const timingGroups = new Map<string, any[]>();
  for (const sample of timings) {
    const group =
      sample.voice + " / " + (sample.first ? "first turn" : "later turns");
    if (!timingGroups.has(group)) timingGroups.set(group, []);
    timingGroups.get(group)!.push(sample);
  }
  function timingSummary(samples, metric) {
    const sorted = samples
      .map((row) => row[metric])
      .filter(Number.isFinite)
      .sort((a, b) => a - b);
    if (!sorted.length) return "n/a";
    return [0.5, 0.95]
      .map((q) => (sorted[Math.ceil(q * sorted.length) - 1] / 1000).toFixed(2))
      .join(" / ");
  }
  const attemptCount = useRef(0);
  const rate =
    c.profile.voice === "Slow"
      ? 0.8
      : c.profile.voice === "Brisk"
        ? 1.2
        : lesson?.speech_rate;
  function stopPlayback() {
    pendingAdvance.current = false;
    playback.current?.controller.abort();
    playback.current = null;
    const player = audio.current;
    player?.pause();
    player?.removeAttribute("src");
    player?.load();
  }
  useEffect(() => () => stopPlayback(), [id, picker, voice]);
  function newPlayback(measure = false) {
    stopPlayback();
    const turn = {
      controller: new AbortController(),
      sentences: [] as string[],
      index: 0,
      active: false,
      final: false,
      revision: null,
      position: "",
      offset: 0,
      started: performance.now(),
      measure,
      first: measure && attemptCount.current++ === 0,
      textMs: null,
      readyMs: null,
      recorded: false,
    };
    playback.current = turn;
    return turn;
  }
  async function playSentence(turn) {
    const player = audio.current;
    const sentence = turn.sentences[turn.index];
    if (
      !player ||
      !sentence ||
      turn.active ||
      turn.controller.signal.aborted ||
      voice === "silent"
    )
      return;
    turn.active = true;
    try {
      const cacheKey = JSON.stringify([sentence, voice, rate]);
      let blob = audioCache.current.get(cacheKey);
      if (!blob) {
        if (isDemo()) throw Error("Speech unavailable in static demo");
        const res = await fetch("/api/tutor-speech", {
          method: "POST",
          signal: turn.controller.signal,
          headers: {
            "Content-Type": "application/json",
            "X-Study-Session": c.id,
          },
          body: JSON.stringify({ text: sentence, voice, rate }),
        });
        if (!res.ok) throw Error("Speech unavailable");
        blob = await res.blob();
        if (turn.controller.signal.aborted) return;
        if (audioCache.current.size >= 24)
          audioCache.current.delete(audioCache.current.keys().next().value!);
        audioCache.current.set(cacheKey, blob);
      }
      if (turn.controller.signal.aborted) return;
      const url = URL.createObjectURL(blob);
      turn.controller.signal.addEventListener(
        "abort",
        () => URL.revokeObjectURL(url),
        { once: true },
      );
      player.src = url;
      player.currentTime = turn.offset;
      turn.offset = 0;
      turn.readyMs ??= Math.round(performance.now() - turn.started);
      player.play().catch(() => {});
    } catch {
      if (!turn.controller.signal.aborted) fall(true);
    }
  }
  const sentences = (value: string) =>
    value
      .trim()
      .split(/(?<=[.!?])\s+/u)
      .filter(Boolean);
  async function send(type, extra = {}) {
    if (c.busy || sending.current) return;
    sending.current = true;
    let turn;
    if (type === "continue" && voice !== "silent") {
      turn = newPlayback(true);
      fall(false);
    }
    const result = await c.act(
      {
        op: "lesson",
        id,
        revision: lesson.revision,
        event: { type, ...extra },
      },
      (l) => {
        if (turn) turn.revision = l.revision;
        accept(l);
      },
      "Preparing the next explanation...",
      (partial) => {
        if (!turn || turn !== playback.current) return;
        turn.textMs ??= Math.round(performance.now() - turn.started);
        const complete = sentences(partial).slice(0, -1);
        if (complete.length > turn.sentences.length) {
          turn.sentences = complete;
          void playSentence(turn);
        }
      },
    );
    sending.current = false;
    if (!result && turn && turn === playback.current) stopPlayback();
  }
  useEffect(() => {
    if (picker || lesson?.phase !== "checkpoint") return;
    const timer = setTimeout(() => {
      if (lesson.current_source)
        c.O({
          uid: lesson.current_source.unit_id,
          text: "Review the checkpoint source",
        });
    }, 90000);
    return () => clearTimeout(timer);
  }, [lesson?.revision, picker]);
  const text = lesson?.speech[seg] || "",
    r = lesson?.speech_sources[seg];
  const position = c.id + ":audio:" + id + ":" + lesson?.revision + ":" + seg;
  useEffect(() => {
    setSimpleNote("");
  }, [position]);
  useEffect(() => {
    const key = c.id + ":teaching";
    const source = r?.unit_id || lesson?.current_source?.unit_id;
    if (!picker && source) sessionStorage.setItem(key, source);
    return () => sessionStorage.removeItem(key);
  }, [c.id, picker, r?.unit_id, lesson?.current_source?.unit_id]);
  function next() {
    if (c.busy) return;
    if (seg + 1 < lesson.speech.length) {
      write(c.id + ":seg:" + id + ":" + lesson.revision, seg + 1);
      S(seg + 1);
    } else if (lesson.available_events.includes("continue")) send("continue");
  }
  useEffect(() => {
    if (!text || picker || voice === "silent" || lesson?.phase === "listening")
      return;
    const parts = sentences(text);
    let turn = playback.current;
    if (
      !turn ||
      turn.revision !== lesson.revision ||
      turn.final ||
      !turn.sentences.every((line, i) => line === parts[i])
    ) {
      turn = newPlayback();
      turn.index = Math.min(
        read(position + ":" + voice + ":sentence", 0),
        parts.length - 1,
      );
      turn.offset = read(position + ":" + voice, 0);
      fall(false);
    }
    turn.position = position;
    turn.final = true;
    turn.sentences = parts;
    turn.textMs ??= Math.round(performance.now() - turn.started);
    if (turn.index >= parts.length) {
      // A short streamed explanation may finish before its final event arrives.
      turn.index = parts.length - 1;
    } else void playSentence(turn);
    W(0);
  }, [position, text, picker, voice]);
  useEffect(() => {
    if (pendingAdvance.current && !picker && !c.busy && !sending.current) {
      pendingAdvance.current = false;
      next();
    }
  }, [picker, c.busy, position]);
  if (picker && !creating)
    return (
      <section className="class-library">
        <h1 className="ribbon">Your classrooms</h1>
        <div className="paper stack">
          <div className="spread">
            <h2>Saved lessons</h2>
            <button
              className="primary"
              disabled={!!loading}
              onClick={() => create(true)}
            >
              + New classroom session
            </button>
          </div>
          {voices}
          {timingGroups.size > 0 && (
            <details>
              <summary>Classroom playback timing</summary>
              <p>
                Seconds from Continue, shown as median / 95th percentile. First
                turn means the first voiced Continue since opening Teacher.
              </p>
              <table>
                <thead>
                  <tr>
                    {[
                      "Voice and turn",
                      "Samples",
                      "First text",
                      "Audio ready",
                      "Playing",
                    ].map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {Array.from(timingGroups, ([group, rows]) => (
                    <tr key={group}>
                      <th>{group}</th>
                      <td>{rows.length}</td>
                      {["text", "ready", "playback"].map((k) => (
                        <td key={k}>{timingSummary(rows, k)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          )}
          {!c.d.lessons.length && (
            <p>
              Choose a classroom to begin your first lesson. Your place will be
              saved here.
            </p>
          )}
          {c.d.lessons.map((l) => {
            const i = modes.indexOf(l.environment);
            const first = c.d.refs.find(
              (r) => r.document_id === l.document_ids[0],
            );
            return (
              <article key={l.session_id} className="lesson-row">
                <span className={"portrait m" + instructor(i).art} />
                <div>
                  <b>
                    {titles[i]}{" "}
                    {c.lore === "hogwarts" && " · " + instructor(i).person} ·{" "}
                    {sourceTitle(first?.source_name) || "Lesson"}
                    {l.document_ids.length > 1
                      ? " + " + (l.document_ids.length - 1)
                      : ""}
                  </b>
                  <small>
                    {new Date(l.created_at).toLocaleString()} · {l.completed}/
                    {l.topics} topics
                  </small>
                </div>
                <button disabled={!!loading} onClick={() => manage(l)}>
                  {loading === l.session_id
                    ? "Please wait…"
                    : l.phase === "ended"
                      ? "Review"
                      : "Resume"}
                </button>
                <button disabled={!!loading} onClick={() => manage(l, true)}>
                  Delete
                </button>
              </article>
            );
          })}
        </div>
      </section>
    );
  if (picker)
    return (
      <>
        <h1 className="ribbon">Choose your classroom</h1>
        <div className="grid3 classroom-list">
          {titles.map((title, i) => (
            <motion.button
              whileHover={{ y: -4 }}
              className="wood scene"
              aria-pressed={mode === modes[i]}
              key={title}
              onClick={() => M(modes[i])}
            >
              <div className={"class-art hall-" + i}>
                <span className={"portrait m" + instructor(i).art} />
              </div>
              <h2>{title}</h2>
              <small>{rooms[i]}</small>
              {c.lore === "hogwarts" && <p>{instructor(i).person}</p>}
              {
                [
                  "Formal lectures · slides · concepts",
                  "Gentle pace · hints · practice",
                  "Examples · analogies · discussion",
                  "Recall · pitfalls · priorities",
                  "Plain words · intuition · examples",
                  "Questions · reasoning · discovery",
                ][i]
              }
            </motion.button>
          ))}
        </div>
        <div className="paper stack class-actions">
          {allDocs.length > 1 && (
            <div className="stack">
              <div className="spread">
                <b>Study sources ({selectedDocs.length}/{allDocs.length})</b>
                {selectedDocs.length !== allDocs.length && (
                  <button
                    type="button"
                    onClick={() => setSelectedDocs(allDocs.map((d) => d.docId))}
                  >
                    Select all
                  </button>
                )}
              </div>
              <div className="row">
                {allDocs.map((d) => {
                  const checked = selectedDocs.includes(d.docId);
                  return (
                    <label key={d.docId} className="row">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelectedDocs((prev) =>
                            checked
                              ? prev.filter((k) => k !== d.docId)
                              : [...prev, d.docId],
                          )
                        }
                      />
                      {sourceTitle(d.name)}
                    </label>
                  );
                })}
              </div>
            </div>
          )}
          <div className="row">
            <button onClick={() => create(false)}>Saved lessons</button>
            {voices}
            <button
              className="primary"
              disabled={!!c.busy || !selectedDocs.length}
              onClick={() =>
                c.act(
                  {
                    op: "newLesson",
                    docs: selectedDocs.slice(0, 32),
                    mode,
                    preferences: c.profile,
                  },
                  accept,
                )
              }
            >
              Start {titles[modes.indexOf(mode)]}
            </button>
          </div>
        </div>
      </>
    );
  if (!lesson)
    return (
      <Loading line="Spinning the Time-Turner back to where you stopped…" />
    );
  const index = modes.indexOf(lesson.environment);
  const tutorRef = r || lesson.current_source || c.ref;
  const currentSourceValue =
    lesson.document_ids?.length === 1
      ? lesson.document_ids[0]
      : lesson.document_ids?.length === allDocs.length
        ? "__all__"
        : "__custom__";
  const switchSource = (value: string) => {
    const nextDocs =
      value === "__all__" ? allDocs.map((d) => d.docId).slice(0, 32) : [value];
    if (!nextDocs.length) return;
    stopPlayback();
    window.speechSynthesis?.cancel();
    c.act(
      {
        op: "newLesson",
        docs: nextDocs,
        mode: lesson.environment,
        preferences: c.profile,
      },
      accept,
      "Switching study source...",
    );
  };
  return (
    <div ref={stageRef} className={"fs-stage" + (isFs ? " is-fs" : "")}>
      {(isFs || c.focus) && tutorRef && (
        <SidebarToggle
          open={tutorOpen}
          onClick={() => setTutorOpen((v) => !v)}
        />
      )}
      <div
        className={
          "teacher mode-" + index + (tutorOpen && tutorRef ? " with-tutor" : "")
        }
      >
        <section className="wood stack">
          <div className="spread">
            <h2>
              {lesson.outline[lesson.current_topic]?.title || "Guided lesson"}
            </h2>
            <div className="row">
              {allDocs.length > 1 && (
                <select
                  aria-label="Study source"
                  value={currentSourceValue}
                  disabled={!!c.busy}
                  onChange={(e) => switchSource(e.target.value)}
                >
                  {currentSourceValue === "__custom__" && (
                    <option value="__custom__" disabled>
                      Selected sources ({lesson.document_ids.length})
                    </option>
                  )}
                  <option value="__all__">All sources ({allDocs.length})</option>
                  {allDocs.map((d) => (
                    <option key={d.docId} value={d.docId}>
                      {sourceTitle(d.name)}
                    </option>
                  ))}
                </select>
              )}
              {tutorRef && (
                <button
                  aria-expanded={tutorOpen}
                  onClick={() => setTutorOpen((v) => !v)}
                >
                  {tutorOpen ? <PanelRightClose /> : <PanelRightOpen />}
                  {tutorOpen ? "Hide tutor" : "AI Tutor"}
                </button>
              )}
              <button onClick={() => c.F(!c.focus)}>Focus</button>
              <button
                aria-label={isFs ? "Exit fullscreen" : "Enter fullscreen"}
                title={isFs ? "Exit fullscreen" : "Fullscreen"}
                onClick={toggleFs}
              >
                {isFs ? <Minimize2 /> : <Maximize2 />}
              </button>
            </div>
          </div>
        {index === 3 && <Sprint session={id} />}
        {r && <Page c={c} r={r} isFs={isFs} toggleFs={toggleFs} />}
        {(cc || voice === "silent" || fallback || lesson.phase === "listening") && (
          <div
            key={"caption:" + position}
            className={"paper stack " + (index === 0 ? "chalk" : "")}
          >
            <div>
              {text.split(" ").map((s, i) => (
                <span
                  key={i}
                  style={{ animationDelay: Math.min(i * 0.07, 3) + "s" }}
                  className={i === word && speaking ? "lit" : ""}
                >
                  {s}{" "}
                </span>
              ))}
            </div>
            {lesson.phase === "listening" && (
              <>
                <Entry
                  key={"listen:" + position}
                  draftKey={position}
                  c={c}
                  label="Your question"
                  submit={(v) => send("question", { text: v })}
                />
                {lesson.available_events.includes("continue") && (
                  <div>
                    <button disabled={!!c.busy} onClick={() => send("continue")}>
                      Back to lesson
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        )}
        {fallback && (
          <p role="alert">
            Voice unavailable. Try local speech or use the browser voice.
          </p>
        )}
        {fallback && (
          <button
            className="gold"
            onClick={() => {
              if (!window.speechSynthesis)
                return c.error(
                  "Voice unavailable. Enable an installed speech voice.",
                );
              const engine = window.speechSynthesis;
              if (engine.speaking) {
                engine.cancel();
                A(false);
                return;
              }
              const voice = new SpeechSynthesisUtterance(text);
              voice.rate = audio.current?.playbackRate || 1;
              voice.onstart = () => A(true);
              voice.onboundary = (e) =>
                W(text.slice(0, e.charIndex).split(" ").length - 1);
              voice.onend = () => A(false);
              engine.speak(voice);
            }}
          >
            {speaking ? "Stop" : "Read aloud with browser"}
          </button>
        )}
        <audio
          hidden={fallback || voice === "silent"}
          ref={audio}
          controls
          onPlaying={() => {
            A(true);
            const turn = playback.current;
            if (turn?.measure && !turn.recorded) {
              turn.recorded = true;
              const key = "classroom-latency";
              write(key, [
                ...read(key, []).slice(-499),
                {
                  voice,
                  first: turn.first,
                  text: turn.textMs,
                  ready: turn.readyMs,
                  playback: Math.round(performance.now() - turn.started),
                },
              ]);
            }
          }}
          onPause={() => A(false)}
          onTimeUpdate={(e) => {
            const a = e.currentTarget;
            if (
              playback.current?.position === position &&
              a.currentSrc &&
              !a.ended
            )
              write(position + ":" + voice, a.currentTime);
            const turn = playback.current;
            if (turn && turn.position === position && a.duration > 0) {
              const count = (sentence: string) => sentence.split(/\s+/).length;
              const before = turn.sentences
                .slice(0, turn.index)
                .reduce((n, line) => n + count(line), 0);
              W(
                before +
                  Math.floor(
                    (a.currentTime / a.duration) *
                      count(turn.sentences[turn.index] || ""),
                  ),
              );
            }
          }}
          onEnded={(event) => {
            if (
              event.currentTarget !== audio.current ||
              !event.currentTarget.ended
            )
              return;
            const turn = playback.current;
            if (!turn || !turn.active) return;
            turn.active = false;
            turn.index++;
            if (turn.position) {
              write(
                position + ":" + voice + ":sentence",
                turn.index < turn.sentences.length ? turn.index : 0,
              );
              write(position + ":" + voice, 0);
            }
            if (turn.index < turn.sentences.length) {
              void playSentence(turn);
              return;
            }
            if (!turn.final) return;
            if (lesson.phase === "explaining" || lesson.phase === "opening")
              if (c.busy || sending.current) pendingAdvance.current = true;
              else next();
          }}
        />
        <div className="row">
          <button
            disabled={!seg}
            onClick={() => {
              write(c.id + ":seg:" + id + ":" + lesson.revision, seg - 1);
              S(seg - 1);
            }}
          >
            Previous
          </button>
          <button onClick={() => C(!cc)}>CC</button>
          <select
            aria-label="Speed"
            onChange={(e) => {
              if (audio.current) audio.current.playbackRate = +e.target.value;
            }}
            defaultValue="1"
          >
            {[0.75, 1, 1.25, 1.5, 2].map((v) => (
              <option key={v} value={v}>
                {v}×
              </option>
            ))}
          </select>
          {lesson.available_events.includes("continue") &&
            lesson.phase !== "listening" && (
              <button className="gold" disabled={!!c.busy} onClick={next}>
                Continue →
              </button>
            )}
          {lesson.can_raise_hand && (
            <button
              onClick={() => {
                stopPlayback();
                window.speechSynthesis?.cancel();
                send("raise_hand", { segment_index: seg });
              }}
            >
              Raise hand
            </button>
          )}
          {(lesson.available_events.includes("skip_question") ||
            lesson.phase === "checkpoint") && (
            <button
              disabled={!!c.busy}
              onClick={() => {
                stopPlayback();
                window.speechSynthesis?.cancel();
                send("skip_question");
              }}
            >
              Skip question →
            </button>
          )}
          {lesson.available_events.includes("finish_topic") && (
            <button onClick={() => send("finish_topic")}>Finish topic</button>
          )}
        </div>
        {lesson.awaiting === "answer" && (
          <Entry
            key={"answer:" + position}
            draftKey={position}
            c={c}
            label="Your answer"
            submit={(v) => send("answer", { text: v })}
          />
        )}
        {lesson.phase === "final_questions" && (
          <Entry
            key={"question:" + position}
            draftKey={position}
            c={c}
            label="Your question"
            submit={(v) => send("question", { text: v })}
          />
        )}
        {lesson.phase !== "listening" && (
          <button
            disabled={!!c.busy}
            onClick={() =>
              lesson.phase === "checkpoint"
                ? c.act(
                    { op: "alternate", id, revision: lesson.revision },
                    accept,
                  )
                : c.act(
                    { op: "simplify", uid: r?.unit_id, text },
                    (v) => setSimpleNote(v.text),
                  )
            }
          >
            Riddikulus · simpler example
          </button>
        )}
        {simpleNote && (
          <div className="paper">
            <Rich>{simpleNote}</Rich>
          </div>
        )}
        <textarea
          aria-label="Lesson notes"
          placeholder="Take notes…"
          value={notes}
          onChange={(e) => N(e.target.value)}
        />
      </section>
      <aside className="paper stack">
        <div className={"decor class-art hall-" + index}>
          <b>{rooms[index]}</b>
        </div>
        <Mentor
          c={c}
          speaking={speaking}
          classroom={modes.indexOf(lesson.environment)}
        />
        <h2>{speaking ? "Speaking…" : "Lesson outline"}</h2>
        {lesson.outline.map((t) => (
          <button
            key={t.index}
            aria-pressed={lesson.current_topic === t.index}
            onClick={() => send("go_to_topic", { topic_index: t.index })}
          >
            {lesson.completed_topics.includes(t.index) ? "✓ " : "○ "}
            {t.title}
          </button>
        ))}
        <select
          aria-label="Classroom mode"
          value={lesson.environment}
          onChange={(e) => {
            stopPlayback();
            window.speechSynthesis?.cancel();
            c.act(
              {
                op: "mode",
                id,
                revision: lesson.revision,
                mode: e.target.value,
              },
              accept,
            );
          }}
        >
          {titles.map((t, i) => (
            <option key={t} value={modes[i]}>
              {t} · {rooms[i]}
            </option>
          ))}
        </select>
        {voices}
        <button
          onClick={() => {
            create(false);
            K(true);
          }}
        >
          Saved lessons
        </button>
        <button onClick={() => c.go("Practice Hall")}>Practice Hall</button>
      </aside>
      {tutorOpen && tutorRef && (
        <Tutor key={tutorRef.document_id} c={c} r={tutorRef} className="fs-tutor" />
      )}
      </div>
    </div>
  );
}
export default function Desk({ c, teacher }) {
  const [sources, D] = useState(false);
  const [tutor, showTutor] = useState(() => window.innerWidth >= 1050);
  const stageRef = useRef<HTMLDivElement>(null);
  const [isFs, toggleFs] = useFullscreen(stageRef);
  const route = sessionStorage.getItem("return");
  const back = route?.startsWith("{") ? JSON.parse(route) : null;
  function returnToMap(link: boolean) {
    if (link && c.ref) write(back.link, c.ref.unit_id);
    sessionStorage.removeItem("return");
    c.switchTo(back.from, "Marauder’s Map");
  }
  useEffect(() => {
    const visits = read(c.id + ":visits", []).slice(-4);
    visits.push(c.ref?.unit_id);
    write(c.id + ":visits", visits);
    if (visits.length === 5 && new Set(visits).size === 2 && c.ref)
      c.O({ uid: c.ref.unit_id, text: "Return to " + place(c.ref) });
  }, [c.ref?.unit_id]);
  if (teacher)
    return c.ref ? (
      <Teacher c={c} />
    ) : (
      <section className="paper stack">
        <h1>Your classrooms</h1>
        <button onClick={() => c.M("add")}>
          Add materials to start a lesson
        </button>
      </section>
    );
  const docs = Array.from(
    new Map(c.d.refs.map((r) => [r.document_id, r])).values(),
  ) as any[];
  return (
    <div ref={stageRef} className={"fs-stage" + (isFs ? " is-fs" : "")}>
      {(isFs || c.focus) && c.ref && (
        <SidebarToggle open={tutor} onClick={() => showTutor(!tutor)} />
      )}
      <div className={"reader-layout " + (tutor && c.ref ? "with-tutor" : "")}>
      {sources && (
        <Modal title="Study materials" close={() => D(false)}>
          <div className="stack">
            {back?.to === c.id && c.names[back.from] && (
              <div className="stack">
                <button onClick={() => returnToMap(false)}>
                  Return to map
                </button>
                {c.ref && (
                  <button onClick={() => returnToMap(true)}>
                    Link this passage and return
                  </button>
                )}
              </div>
            )}
            <button
              className="primary"
              onClick={() => {
                D(false);
                c.M("add");
              }}
            >
              + Add source
            </button>
            {docs.map((r) => (
              <div className="row" key={"doc:" + r.unit_id}>
                <button
                  style={{ flex: 1, textAlign: "left" }}
                  aria-pressed={c.ref?.document_id === r.document_id}
                  onClick={() => {
                    c.P(r.unit_id);
                    D(false);
                  }}
                >
                  {r.source_name}
                </button>
                <button
                  aria-label={"Delete " + r.source_name}
                  title="Delete material"
                  onClick={async () => {
                    try {
                      await deleteSource(c, r.document_id, r.source_name);
                    } catch (e) {
                      c.error(String(e));
                    }
                  }}
                >
                  <Trash2 />
                </button>
              </div>
            ))}
            {c.jobs
              .filter((j) => j.status !== "ready")
              .map((j) => (
                <div key={j.id} className="stack">
                  <div className="row">
                    <span style={{ flex: 1 }}>
                      {j.name} · {j.stage}
                    </span>
                    {j.status !== "running" && (
                      <button
                        aria-label={"Delete " + j.name}
                        title="Delete import"
                        onClick={async () => {
                          try {
                            await deleteSource(c, j.id, j.name);
                          } catch (e) {
                            c.error(String(e));
                          }
                        }}
                      >
                        <Trash2 />
                      </button>
                    )}
                  </div>
                  <progress max={j.total || 1} value={j.completed} />
                  {j.error && (
                    <button
                      onClick={() => api(c.id, "jobs/" + j.id + "/resume", {})}
                    >
                      Retry import
                    </button>
                  )}
                </div>
              ))}
            {c.d.refs
              .filter((r) => read(c.id + ":bookmarks", []).includes(r.unit_id))
              .map((r) => (
                <button
                  key={"bm:" + r.unit_id}
                  onClick={() => {
                    c.P(r.unit_id);
                    D(false);
                  }}
                >
                  ★ {place(r)}
                </button>
              ))}
          </div>
        </Modal>
      )}
      {c.ref ? (
        <>
          <Reading
            key={c.ref.unit_id}
            c={c}
            r={c.ref}
            openSources={() => D(true)}
            tutor={tutor}
            toggleTutor={() => showTutor(!tutor)}
            isFs={isFs}
            toggleFs={toggleFs}
          />
          {tutor && (
            <Tutor key={c.ref.document_id} c={c} r={c.ref} className="fs-tutor" />
          )}
        </>
      ) : (
        <section className="paper">
          <h1>Your reading desk</h1>
          <p>Upload materials to begin. Indexed sources will appear here.</p>
          <div className="row">
            <button className="primary" onClick={() => c.M("add")}>
              Add materials
            </button>
            <button onClick={() => D(true)}>Manage imports</button>
          </div>
        </section>
      )}
      </div>
    </div>
  );
}
