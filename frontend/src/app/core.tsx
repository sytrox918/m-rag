"use client";
import React, { useEffect, useState, useRef } from "react";
import Markdown from "react-markdown";
import math from "remark-math";
import katex from "rehype-katex";
import highlight from "rehype-highlight";
import * as Dialog from "@radix-ui/react-dialog";
import { Mic, X, Square, Mail, Briefcase, GraduationCap } from "lucide-react";
import { motion } from "motion/react";
export const modes = [
  "lecture_hall",
  "study_room",
  "cafe",
  "exam",
  "simple",
  "socratic",
];
export const titles = [
  "Lecture Hall",
  "Private Tutor",
  "Study Café",
  "Exam Sprint",
  "ELI5",
  "Socratic",
];
export const sourceTitle = (name: string) =>
  name
    ?.replace(/\.(pdf|pptx?|mp[34]|webm|mov|m4a|wav|mkv|avi)$/i, "")
    .replace(/_+/g, " ")
    .trim() || name;
export const elapsed = (sec: number) =>
  Math.floor(sec / 60) + ":" + String(Math.floor(sec % 60)).padStart(2, "0");
export const clip = (ref) =>
  elapsed(ref.start_seconds) +
  (ref.concept_end ? "–" + elapsed(ref.concept_end) : "");
export const place = (r) =>
  r?.concept
    ? r.concept + " · " + clip(r)
    : r
      ? sourceTitle(r.source_name) +
        " · " +
        (r.source_page
          ? (r.source_type === "ppt" ? "Slide " : "Page ") +
            r.source_page +
            (r.part ? " · Passage " + r.part : "")
          : Math.floor(r.start_seconds / 60) +
            ":" +
            String(Math.floor(r.start_seconds % 60)).padStart(2, "0"))
      : "";
export const read = (k, d: any = null) =>
  JSON.parse(localStorage.getItem("owl:" + k) ?? "null") ?? d;
export const write = (k, v) =>
  localStorage.setItem("owl:" + k, JSON.stringify(v));
export function useSaved(key, initial: any) {
  const [v, set] = useState<any>(() => read(key, initial));
  return [
    v,
    (value) => {
      write(key, value);
      set(value);
    },
  ] as const;
}
export const percent = (x, n) => (n ? Math.round((100 * x) / n) : 0);
export const grade = (n) =>
  n >= 90
    ? "O"
    : n >= 75
      ? "E"
      : n >= 60
        ? "A"
        : n >= 40
          ? "P"
          : n >= 20
            ? "D"
            : "T";
export function Rich({ children }) {
  return (
    <div className="rich">
      <Markdown
        remarkPlugins={[math]}
        rehypePlugins={[katex, highlight]}
        components={{ img: () => null }}
      >
        {String(children || "")}
      </Markdown>
    </div>
  );
}
export function Modal({ title, close, children }) {
  return (
    <Dialog.Root open onOpenChange={(v) => !v && close()}>
      <Dialog.Portal>
        <Dialog.Overlay className="veil" />
        <Dialog.Content aria-describedby={undefined} className="paper modal">
          <Dialog.Close className="close" aria-label="Close">
            <X />
          </Dialog.Close>
          <Dialog.Title>{title}</Dialog.Title>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
export function Owl() {
  return (
    <svg
      aria-hidden="true"
      width="42"
      height="47"
      viewBox="0 0 60 66"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <path d="M4 8L30 2L56 8V35Q51 51 30 63Q9 51 4 35Z M9 12L30 7L51 12M11 16L30 24L49 16L43 28Q49 40 30 54Q11 40 17 28Z M24 36L30 44L36 36 M30 9V17M26 13H34" />
      <circle cx="22" cy="29" r="7" />
      <circle cx="38" cy="29" r="7" />
      <circle cx="22" cy="29" r="2" fill="currentColor" />
      <circle cx="38" cy="29" r="2" fill="currentColor" />
    </svg>
  );
}
export async function api(id, path, body?: any, signal?: AbortSignal) {
  const form = body instanceof FormData;
  const res = await fetch("/api/" + path, {
    signal,
    cache: "no-store",
    method: body ? "POST" : "GET",
    headers: {
      ...(id ? { "X-Study-Session": id } : {}),
      ...(form ? {} : { "Content-Type": "application/json" }),
    },
    body: body ? (form ? body : JSON.stringify(body)) : undefined,
  });
  if (!res.ok) {
    const e = await res.json().catch(() => ({}));
    throw Error(
      typeof e.detail === "string"
        ? e.detail
        : "Check the inputs and try again. " + res.status,
    );
  }
  if (path === "owlery/act") return res;
  return res.json();
}
export async function stream(id, body, show, signal) {
  const res = await api(id, "owlery/act", body, signal);
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "",
    txt = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) throw Error("Connection interrupted. Reopen to resume.");
    buffer += value;
    const events = buffer.split("\n\n");
    buffer = events.pop()!;
    for (const line of events) {
      if (!line.startsWith("data:")) continue;
      const event = JSON.parse(line.slice(5));
      if (event.error) throw Error(event.error);
      if ("result" in event) return event.result;
      if (event.token) {
        txt += event.token;
        show(txt.replaceAll("\\n", " "));
      }
    }
  }
}
export function Voice({ id, set, error }) {
  const rec = useRef<MediaRecorder | null>(null);
  const [live, on] = useState(false);
  useEffect(
    () => () => {
      rec.current?.stream.getTracks().forEach((t) => t.stop());
    },
    [],
  );
  return (
    <button
      type="button"
      aria-label={live ? "Stop recording" : "Record voice"}
      onClick={async () => {
        try {
          if (live) {
            rec.current?.stop();
            on(false);
            return;
          }
          const mic = await navigator.mediaDevices.getUserMedia({
            audio: true,
          });
          const r = new MediaRecorder(mic);
          rec.current = r;
          r.ondataavailable = async (e) => {
            mic.getTracks().forEach((t) => t.stop());
            const data = new FormData();
            data.append("audio", e.data, "voice.webm");
            try {
              set((await api(id, "owlery/microphone", data)).text);
            } catch (ex) {
              error(String(ex));
            }
          };
          r.start();
          on(true);
        } catch (ex) {
          error(String(ex));
        }
      }}
    >
      {live ? <Square /> : <Mic />}
    </button>
  );
}
export function Entry({ c, label, submit, voice = true, draftKey = "" }) {
  const [v, set] = useSaved(c.id + ":draft:" + label + draftKey, "");
  return (
    <form
      className="row"
      onSubmit={async (e) => {
        e.preventDefault();
        if (v.trim() && (await submit(v)) !== false) set("");
      }}
    >
      <input
        aria-label={label}
        placeholder={label}
        value={v}
        onChange={(e) => set(e.target.value)}
        maxLength={1600}
      />
      {voice && <Voice id={c.id} set={set} error={c.error} />}
      <button className="primary" disabled={c.busy || !v.trim()}>
        Send
      </button>
    </form>
  );
}
export function Ambience({ kind }) {
  useEffect(() => {
    if (!kind) return;
    const ac = new AudioContext(),
      buf = ac.createBuffer(1, ac.sampleRate * 5, ac.sampleRate);
    const samples = buf.getChannelData(0);
    let z = 0;
    for (let i = 0; i < samples.length; i++) {
      const t = i / ac.sampleRate,
        v = Math.random() - 0.5;
      z = 0.94 * z + 0.06 * v;
      samples[i] =
        kind === "Library hum"
          ? 0.01 * Math.sin(t * 314.159) + z * 0.05
          : kind === "Castle rain"
            ? v * 0.04 + z * 0.3
            : kind === "Quill scratching"
              ? v * 0.06 * Math.max(0, Math.sin(t * 32) * Math.cos(t * 7))
              : kind === "Express cabin"
                ? z * 0.38 + v * 0.09 * (t % 0.4 < 0.04 ? 1 : 0.1)
                : z * 0.25 + (Math.random() < 0.00045 ? v * 0.45 : 0);
    }
    const src = ac.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.connect(ac.destination);
    src.start();
    return () => {
      ac.close();
    };
  }, [kind]);
  return null;
}
export function Wizard({ c, add = false }) {
  const [step, S] = useState(add ? 1 : 0),
    [files, F] = useState<File[]>([]),
    [draft, D] = useState<any>({
      name: "",
      goal: "",
      minutes: 30,
      level: "Beginner",
      mentor: "Practical Alchemist",
      language: "English",
      voice: "Default",
      range: "",
    }),
    [pending, P] = useState(false);
  const field = (k, title, type = "text") => (
    <label>
      {title}
      <input
        type={type}
        value={draft[k] || ""}
        onChange={(e) => D({ ...draft, [k]: e.target.value })}
      />
    </label>
  );
  const choose = (k, title, options) => (
    <label>
      {title}
      <select
        value={draft[k]}
        onChange={(e) => D({ ...draft, [k]: e.target.value })}
      >
        {options.map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
    </label>
  );
  async function create() {
    P(true);
    let key = add ? c.id : "";
    try {
      if (!add) {
        key = (await api(null, "workspaces", { name: draft.name })).id;
        write(key + ":profile", draft);
        await api(key, "owlery/act", {
          op: "plan",
          revision: 0,
          goal: draft.goal,
          scope: {},
          minutes: draft.minutes,
          exam: draft.exam,
        }).then((r) => r.text());
      }
      for (const file of files) {
        const fd = new FormData();
        fd.append("media", file);
        await api(key, "upload-media", fd);
      }
      if (draft.url)
        await api(key, "ingest/video", { url: draft.url, detailed: false });
      if (draft.notes) await api(key, "owlery/notes", { text: draft.notes });
      c.switchTo(key, "Workspace");
    } catch (e) {
      if (key && !add) c.switchTo(key, "Workspace");
      c.error(String(e));
      P(false);
    }
  }
  return (
    <Modal
      title={
        ["Your academy letter", "Pack your trunk", "Meet your mentor"][step]
      }
      close={c.close}
    >
      {!add && (
        <ol className="milestones" aria-label="New session steps">
          {[Mail, Briefcase, GraduationCap].map((Icon, i) => (
            <li key={i} aria-current={step === i ? "step" : undefined}>
              <Icon /> {["Letter", "Materials", "Mentor"][i]}
            </li>
          ))}
        </ol>
      )}
      <motion.div
        className="stack"
        key={step}
        initial={{ opacity: 0, x: 15 }}
        animate={{ opacity: 1, x: 0 }}
      >
        {step === 0 ? (
          <>
            {field("name", "Session name")}
            {field("subject", "Subject")}
            {field("goal", "Learning goal")}
            {field(
              "range",
              "Pages, slides or minutes for all sources (e.g. 3-12)",
            )}
            {field("exam", "Exam date", "date")}
            <label>
              {draft.minutes} minutes per day
              <input
                type="range"
                min="5"
                max="90"
                step="5"
                value={draft.minutes}
                onChange={(e) => D({ ...draft, minutes: +e.target.value })}
              />
            </label>
          </>
        ) : step === 1 ? (
          <>
            <label
              className="drop"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                F([...files, ...Array.from(e.dataTransfer.files)]);
              }}
            >
              Drop PDFs, presentations, recordings or audio here
              <input
                type="file"
                multiple
                accept=".pdf,.ppt,.pptx,.mp4,.mp3,.wav,.m4a,.webm,.mov,.mkv,.avi"
                onChange={(e) =>
                  F([...files, ...Array.from(e.target.files || [])])
                }
              />
            </label>
            {files.map((f, i) => (
              <button
                key={i}
                onClick={() => F(files.filter((_, j) => j !== i))}
              >
                {f.name} ×
              </button>
            ))}
            {field("url", "Video URL", "url")}
            <label>
              Personal notes
              <textarea
                onChange={(e) => D({ ...draft, notes: e.target.value })}
                value={draft.notes || ""}
              />
            </label>
          </>
        ) : (
          <>
            {choose("level", "How familiar are you with this subject?", [
              "Beginner",
              "Intermediate",
              "Advanced",
            ])}
            {choose(
              "mentor",
              "Who should guide you?",
              c.lore === "hogwarts"
                ? ["McGonagall", "Dumbledore", "Lupin"]
                : ["Strict Archivist", "Socratic Sage", "Practical Alchemist"],
            )}
            {field("hobby", "What interests can we use for examples?")}
            {field("language", "Language")}
            {choose("voice", "Voice", ["Default", "Slow", "Brisk", "Silent"])}
          </>
        )}
        <div className="row">
          {step > 0 && !add && (
            <button onClick={() => S(step - 1)}>Back</button>
          )}
          <button
            disabled={pending || (!step && !draft.name.trim())}
            className="primary"
            onClick={() => (step === 2 || add ? create() : S(step + 1))}
          >
            {pending
              ? "Preparing materials…"
              : add
                ? "Add materials"
                : step === 2
                  ? "Enter study chamber"
                  : "Continue →"}
          </button>
        </div>
      </motion.div>
    </Modal>
  );
}
