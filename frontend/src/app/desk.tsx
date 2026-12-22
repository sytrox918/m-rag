"use client";
import React, { useState, useEffect, useRef } from "react";
import {
  Modal,
  api,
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
import { Mentor } from "./admission";
import { motion } from "motion/react";
import { Bookmark, Glasses, Feather, Mic, Plus, Minus } from "lucide-react";

function Page({ c, r, zoom = 1, cloak = false }) {
  const [areas, setAreas] = useState<any[]>([]);
  const canvas = useRef<HTMLCanvasElement>(null),
    [message, set] = useState("");
  const url = "/api/owlery/source/" + r.document_id + "?session=" + c.id;
  useEffect(() => {
    if (!r.source_page) return;
    let disposed = false,
      job: any;
    set("Opening page…");
    import("pdfjs-dist")
      .then(async (pdf) => {
        pdf.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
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
          const marks = content.items
            .filter(
              (item: any) =>
                item.str &&
                /([=\u2211\u222b\u221a]|definition|theorem|lemma|defined as|formula)/i.test(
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
    el.currentTime = r.start_seconds || 0;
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
            onClick={(e) => e.currentTarget.classList.toggle("lifted")}
          />
        ))}
      </div>
    </div>
  ) : (
    <video
      key={r.unit_id}
      src={url}
      controls
      preload="metadata"
      onLoadedMetadata={(e) => jump(e.currentTarget)}
      onTimeUpdate={(e) =>
        write(c.id + ":timestamp", e.currentTarget.currentTime)
      }
    />
  );
}
function Tutor({ c, r }) {
  const [thread, H] = useSaved(c.id + ":chat:" + r.document_id, []);
  async function ask(text, op = "chat") {
    const seconds = read(c.id + ":timestamp", r.start_seconds);
    const now = r.source_page
      ? r
      : c.d.refs.find(
          (x) =>
            x.document_id === r.document_id &&
            x.start_seconds <= seconds &&
            x.end_seconds > seconds,
        ) || r;
    return c.act(
      {
        op,
        text,
        uid: now.unit_id,
        context: [
          place(now),
          c.profile,
          read(c.id + ":highlight", ""),
          thread.slice(-2),
          c.d.activity?.last_answer,
        ],
      },
      (v) =>
        H([
          ...thread,
          { text, answer: v.text, uid: now.unit_id, label: place(now) },
        ]),
    );
  }
  return (
    <aside className="paper stack">
      <h2>AI Tutor</h2>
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
      <Entry c={c} label="Ask your tutor…" submit={ask} />
      <details>
        <summary>Diary · explain from memory</summary>
        <Entry
          c={c}
          label="Find a gap in my reasoning"
          submit={(s) => ask(s, "diary")}
        />
      </details>
    </aside>
  );
}
function Reading({ c, r, openSources, toggleTutor, tutor }) {
  const [zoom, Z] = useState(1),
    [cloak, C] = useState(false),
    [reveal, R] = useState(read(c.id + ":reveal", false)),
    [book, B] = useSaved(c.id + ":bookmarks", []),
    [tip, T] = useSaved(c.id + ":tip:" + r.unit_id, ""),
    [text, X] = useState("");
  const [notes, N] = useSaved(c.id + ":notes:" + r.unit_id, "");
  const refs = c.d.refs.filter((p) => p.document_id === r.document_id),
    i = refs.findIndex((p) => p.unit_id === r.unit_id);
  useEffect(() => {
    api(c.id, "owlery/passage/" + r.unit_id)
      .then((v) => X(v.text))
      .catch((e) => c.error(String(e)));
    const show = () => R(true);
    window.addEventListener("reveal", show);
    return () => window.removeEventListener("reveal", show);
  }, []);
  function jump(v) {
    if (["9.75", "9 3/4"].includes(v)) {
      write("express", true);
      const ac = new AudioContext(),
        o = ac.createOscillator(),
        g = ac.createGain();
      o.connect(g);
      g.connect(ac.destination);
      g.gain.value = 0.04;
      o.start();
      o.stop(ac.currentTime + 0.3);
      c.error("Express cabin unlocked in Soundscape");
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
          <Glasses /> Cloak
        </button>
      </div>
      {!r.source_page && refs.some((p) => p.concept) && (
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
      <Page c={c} r={r} zoom={zoom} cloak={cloak} />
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
        <button onClick={() => R(!reveal)}>Revelio</button>
      </div>
      {tip && <em>{tip}</em>}
      {reveal && (
        <div className="thread">
          {refs
            .filter(
              (p) =>
                !c.d.stats[p.unit_id]?.taught ||
                c.d.stats[p.unit_id]?.outcome === "missed",
            )
            .map((p) => (
              <button key={p.unit_id} onClick={() => c.P(p.unit_id)}>
                {place(p)}
              </button>
            ))}
        </div>
      )}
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
    [picker, K] = useState(!id),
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
  const audio = useRef<HTMLAudioElement>(null);
  const accept = (l) => {
    I(l.session_id);
    L(l);
    S(read(c.id + ":seg:" + l.session_id + ":" + l.revision, 0));
    K(false);
  };
  useEffect(() => {
    if (id)
      api(c.id, "sessions/" + id)
        .then(accept)
        .catch(() => K(true));
  }, []);
  const send = (type, extra = {}) =>
    c.act(
      {
        op: "lesson",
        id,
        revision: lesson.revision,
        event: { type, ...extra },
      },
      accept,
      "Preparing the next explanation…",
    );
  useEffect(() => {
    if (lesson?.phase !== "checkpoint") return;
    const timer = setTimeout(() => {
      if (lesson.current_source)
        c.O({
          uid: lesson.current_source.unit_id,
          text: "Review the checkpoint source",
        });
    }, 90000);
    return () => clearTimeout(timer);
  }, [lesson?.revision]);
  const text = lesson?.speech[seg] || "",
    r = lesson?.speech_sources[seg];
  const position = c.id + ":audio:" + id + ":" + lesson?.revision + ":" + seg;
  function next() {
    if (seg + 1 < lesson.speech.length) {
      write(c.id + ":seg:" + id + ":" + lesson.revision, seg + 1);
      S(seg + 1);
    } else if (lesson.available_events.includes("continue")) send("continue");
  }
  useEffect(() => {
    if (!text || picker || c.profile.voice === "Silent") return;
    let url = "",
      alive = true;
    fall(false);
    fetch("/api/tutor-speech", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Study-Session": c.id },
      body: JSON.stringify({
        text,
        rate:
          c.profile.voice === "Slow"
            ? 0.8
            : c.profile.voice === "Brisk"
              ? 1.2
              : lesson.speech_rate,
      }),
    })
      .then(async (res) => {
        if (!res.ok) throw Error("Speech unavailable. Use captions.");
        const blob = await res.blob();
        if (alive && audio.current) {
          url = URL.createObjectURL(blob);
          audio.current.src = url;
          audio.current.currentTime = read(position, 0);
          audio.current.play().catch(() => {});
        }
      })
      .catch(() => {
        if (alive) fall(true);
      });
    return () => {
      alive = false;
      window.speechSynthesis?.cancel();
      URL.revokeObjectURL(url);
    };
  }, [position, text, picker]);
  if (picker)
    return (
      <>
        <h1 className="ribbon">Choose your classroom</h1>
        <div className="grid3">
          {titles.map((title, i) => (
            <motion.button
              whileHover={{ y: -4 }}
              className="wood scene"
              aria-pressed={mode === modes[i]}
              key={title}
              onClick={() => M(modes[i])}
            >
              <div className={"class-art hall-" + i} />
              <h2>{title}</h2>
              {c.lore === "hogwarts" && (
                <p>
                  {
                    [
                      "Transfiguration Hall",
                      "Professor’s Study",
                      "The Three Broomsticks",
                      "Clocktower Vault",
                      "Hagrid’s Hut",
                      "Headmaster’s Office",
                    ][i]
                  }
                </p>
              )}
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
        <div className="paper row">
          <button onClick={() => c.go("Workspace")}>Back</button>
          <button
            className="primary"
            disabled={!!c.busy}
            onClick={() =>
              c.act(
                {
                  op: "newLesson",
                  docs: Array.from(
                    new Set(c.d.refs.map((r) => r.document_id)),
                  ).slice(0, 32),
                  mode,
                  preferences: c.profile,
                },
                accept,
              )
            }
          >
            Start {titles[modes.indexOf(mode)]}
          </button>
          {c.d.lessons.map((l) => (
            <button
              key={l.session_id}
              onClick={() => api(c.id, "sessions/" + l.session_id).then(accept)}
            >
              Resume · {l.completed}/{l.topics} topics
            </button>
          ))}
        </div>
      </>
    );
  if (!lesson) return <p className="paper">Resuming your lesson…</p>;
  return (
    <div className="teacher">
      <section className="wood stack">
        <div className="spread">
          <h2>
            {lesson.outline[lesson.current_topic]?.title || "Guided lesson"}
          </h2>
          <button onClick={() => c.F(!c.focus)}>Focus</button>
        </div>
        {r && <Page c={c} r={r} />}
        {cc && (
          <div className="paper">
            {text.split(" ").map((s, i) => (
              <span key={i} className={i === word && speaking ? "lit" : ""}>
                {s}{" "}
              </span>
            ))}
          </div>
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
          hidden={fallback || c.profile.voice === "Silent"}
          ref={audio}
          controls
          onPlay={() => A(true)}
          onPause={() => A(false)}
          onTimeUpdate={(e) => {
            const a = e.currentTarget;
            write(position, a.currentTime);
            W(
              Math.floor((a.currentTime / a.duration) * text.split(" ").length),
            );
          }}
          onEnded={() => {
            write(position, 0);
            if (lesson.phase === "explaining" || lesson.phase === "opening")
              next();
          }}
        />
        <div className="row">
          <button disabled={!seg} onClick={() => S(seg - 1)}>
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
          {lesson.available_events.includes("continue") && (
            <button className="gold" onClick={next}>
              Continue →
            </button>
          )}
          {lesson.can_raise_hand && (
            <button
              onClick={() => {
                audio.current?.pause();
                window.speechSynthesis?.cancel();
                send("raise_hand", { segment_index: seg });
              }}
            >
              Raise hand
            </button>
          )}
          {lesson.available_events.includes("finish_topic") && (
            <button onClick={() => send("finish_topic")}>Finish topic</button>
          )}
        </div>
        {["answer", "question"].includes(lesson.awaiting) && (
          <Entry
            key={position}
            draftKey={position}
            c={c}
            label={"Your " + lesson.awaiting}
            submit={(v) => send(lesson.awaiting, { text: v })}
          />
        )}
        <button
          onClick={() =>
            lesson.phase === "checkpoint"
              ? c.act(
                  { op: "alternate", id, revision: lesson.revision },
                  accept,
                )
              : c.act({ op: "simplify", uid: r?.unit_id, text }, (v) =>
                  c.error(v.text),
                )
          }
        >
          Riddikulus · simpler example
        </button>
        <textarea
          aria-label="Lesson notes"
          placeholder="Take notes…"
          value={notes}
          onChange={(e) => N(e.target.value)}
        />
      </section>
      <aside className="paper stack">
        <Mentor c={c} speaking={speaking} />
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
          onChange={(e) =>
            c.act(
              {
                op: "mode",
                id,
                revision: lesson.revision,
                mode: e.target.value,
              },
              accept,
            )
          }
        >
          {titles.map((t, i) => (
            <option key={t} value={modes[i]}>
              {t}
            </option>
          ))}
        </select>
        <button onClick={() => K(true)}>Choose classroom</button>
        <button onClick={() => c.go("Practice Hall")}>Practice Hall</button>
      </aside>
    </div>
  );
}
export default function Desk({ c, teacher }) {
  const [sources, D] = useState(false);
  const [tutor, showTutor] = useState(() => window.innerWidth >= 1050);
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
  if (teacher && c.ref) return <Teacher c={c} />;
  const docs = Array.from(
    new Map(c.d.refs.map((r) => [r.document_id, r])).values(),
  ) as any[];
  return (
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
              <button
                aria-pressed={c.ref?.document_id === r.document_id}
                key={r.unit_id}
                onClick={() => {
                  c.P(r.unit_id);
                  D(false);
                }}
              >
                {r.source_name}
              </button>
            ))}
            {c.jobs
              .filter((j) => j.status !== "ready")
              .map((j) => (
                <div key={j.id}>
                  {j.name} · {j.stage}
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
                  key={r.unit_id}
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
          />
          {tutor && <Tutor key={c.ref.document_id} c={c} r={c.ref} />}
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
  );
}
