"use client";
import React, { useEffect, useState, useRef } from "react";
import Markdown from "react-markdown";
import math from "remark-math";
import katex from "rehype-katex";
import highlight from "rehype-highlight";
import * as Dialog from "@radix-ui/react-dialog";
import { Mic, X, Square } from "lucide-react";
import {
  assetUrl,
  demoAct,
  demoApi,
  demoAskStream,
  enableDemo,
  isDemo,
} from "./demo";

export { assetUrl, isDemo };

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
export { dailyPlan } from "./daily-plan";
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
  if (isDemo()) return demoApi(path, body);
  const form = body instanceof FormData;
  let res: Response;
  try {
    res = await fetch("/api/" + path, {
      signal,
      cache: "no-store",
      method: body ? "POST" : "GET",
      headers: {
        ...(id ? { "X-Study-Session": id } : {}),
        ...(form ? {} : { "Content-Type": "application/json" }),
      },
      body: body ? (form ? body : JSON.stringify(body)) : undefined,
    });
  } catch (err) {
    if (path === "workspaces") {
      enableDemo();
      return demoApi(path, body);
    }
    throw err;
  }
  if (!res.ok) {
    if (path === "workspaces" && res.status === 404) {
      enableDemo();
      return demoApi(path, body);
    }
    const e = await res.json().catch(() => ({}));
    throw Error(
      typeof e.detail === "string"
        ? e.detail
        : "Check the inputs and try again. " + res.status,
    );
  }
  if (path === "owlery/act" || path === "ask/stream") return res;
  const contentType = res.headers.get("content-type") || "";
  if (path === "workspaces" && !contentType.includes("json")) {
    enableDemo();
    return demoApi(path, body);
  }
  return res.json();
}
export async function deleteSource(c, docId: string, label?: string) {
  if (isDemo()) {
    throw Error("Sample materials cannot be deleted in static demo mode.");
  }
  if (
    !confirm(
      `Delete "${sourceTitle(label || docId)}" from this study session? This removes its indexed passages and notes.`,
    )
  )
    return false;
  const res = await fetch("/api/owlery/source/" + encodeURIComponent(docId), {
    method: "DELETE",
    headers: { "X-Study-Session": c.id },
  });
  if (!res.ok) {
    const e = await res.json().catch(() => ({}));
    throw Error(
      typeof e.detail === "string"
        ? e.detail
        : "Could not delete this material. " + res.status,
    );
  }
  localStorage.removeItem("owl:" + c.id + ":chat:" + docId);
  if (c.ref?.document_id === docId) {
    const next = c.d?.refs?.find((r) => r.document_id !== docId);
    c.P(next?.unit_id || "");
  }
  await c.refresh();
  return true;
}
async function readSSE(res: Response, onEvent: (event: any) => any) {
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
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
      onEvent(event);
    }
  }
}
export async function stream(
  id,
  body,
  show,
  signal,
  narration?: (text: string) => void,
) {
  if (isDemo()) return demoAct(body, show);
  const res = await api(id, "owlery/act", body, signal);
  let txt = "";
  return readSSE(res, (event) => {
    if (event.narration) narration?.(event.narration);
    if (event.token) {
      txt += event.token;
      show(txt.replaceAll("\\n", " "));
    }
  });
}
export async function askStream(
  id,
  body,
  onStage?: (stage: string) => void,
  onToken?: (text: string) => void,
  signal?: AbortSignal,
) {
  if (isDemo()) return demoAskStream(body, onStage, onToken);
  const res = await api(id, "ask/stream", body, signal);
  let txt = "";
  return readSSE(res, (event) => {
    if (event.stage) onStage?.(event.stage);
    if (event.token) {
      txt += event.token;
      onToken?.(
        txt.replace(/\\(["\\nrt])/g, (_, ch) =>
          ch === "n" ? "\n" : ch === "r" ? "" : ch === "t" ? "\t" : ch,
        ),
      );
    }
  });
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
              : kind === "Hogwarts Express Cabin"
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
