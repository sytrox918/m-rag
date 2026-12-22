"use client";
import React, { useState, useRef } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  ArrowRight,
  Check,
  FileText,
  FileAudio,
  Presentation,
  ScrollText,
  SquarePlay,
  StickyNote,
  X,
  Plus,
  WandSparkles,
  Settings2,
  Sparkles,
} from "lucide-react";
import { api, write, stream, Modal, Owl } from "./core";

const mentors = [
  {
    name: "Strict Archivist",
    professor: "McGonagall",
    description: "Structured, analytical",
    style: "Structured",
  },
  {
    name: "Socratic Sage",
    professor: "Dumbledore",
    description: "Guided questions",
    style: "Socratic",
  },
  {
    name: "Practical Alchemist",
    professor: "Lupin",
    description: "Supportive analogies",
    style: "Practical",
  },
];
export function mentorIndex(profile) {
  const index = mentors.findIndex((m) =>
    [m.name, m.professor].includes(profile.mentor),
  );
  return index < 0 ? 1 : index;
}
const faculty = [
  {
    name: "Lecture Hall",
    person: "Professor McGonagall",
    art: 0,
    tip: "Precision first. Check each step against the source.",
  },
  {
    name: "Private Tutor",
    person: "Professor Lupin",
    art: 2,
    tip: "Let’s try one small example together.",
  },
  {
    name: "Study Café",
    person: "Hermione Granger",
    art: 3,
    tip: "Try putting the book away and explaining the idea in your own words.",
  },
  {
    name: "Exam Sprint",
    person: "Professor Snape",
    art: 4,
    tip: "Read the question twice. Which detail changes your answer?",
  },
  {
    name: "ELI5",
    person: "Rubeus Hagrid",
    art: 5,
    tip: "Start with something familiar. What does it remind you of?",
  },
  {
    name: "Socratic",
    person: "Professor Dumbledore",
    art: 1,
    tip: "What would change if you reversed your assumption?",
  },
];
export function instructor(index: number) {
  return faculty[index] || faculty[1];
}
export function Mentor({ c, speaking = false, classroom = -1 }) {
  const [quote, setQuote] = useState(false);
  const teacher = faculty[classroom];
  const index = mentorIndex(c.profile),
    mentor = mentors[index];
  return (
    <button
      className={"faculty decor " + (speaking ? "talking" : "")}
      onClick={() => setQuote(!quote)}
      aria-pressed={quote}
    >
      <span className={"portrait m" + (teacher?.art ?? index)} />
      <span>
        <strong>
          {c.lore === "hogwarts"
            ? (teacher?.person ?? "Professor " + mentor.professor)
            : (teacher?.name ?? mentor.name)}
        </strong>
        <small>
          {quote
            ? (teacher?.tip ??
              [
                "Precision first. Check each step against the source.",
                "What would change if you reversed your assumption?",
                "Try explaining it with something you use every day.",
              ][index])
            : speaking
              ? "Speaking…"
              : (teacher?.name ?? mentor.description)}
        </small>
      </span>
    </button>
  );
}

const fileTypes = ".pdf,.ppt,.pptx,.mp4,.mp3,.wav,.m4a,.webm,.mov,.mkv,.avi";
export const houses = ["Gryffindor", "Ravenclaw", "Hufflepuff", "Slytherin"];
const formats = [
  { label: "PDF", Icon: FileText },
  { label: "Slides", Icon: Presentation },
  { label: "Audio", Icon: FileAudio },
  { label: "YouTube", Icon: SquarePlay },
  { label: "Notes", Icon: StickyNote },
  { label: "Video", Icon: ScrollText },
];

export default function Wizard({ c, add = false }) {
  const [draft, D] = useState<Record<string, string>>({
    name: "",
    minutes: "30",
    level: "Beginner",
    language: "English",
    voice: "Default",
    style: "Practical",
    subject: "",
    goal: "",
    hobby: "",
    url: "",
    notes: "",
    range: "",
    exam: "",
  });
  const [guide, G] = useState(2),
    [step, S] = useState(add ? 1 : 0),
    [editor, E] = useState(""),
    [drag, setDrag] = useState(false);
  const [files, F] = useState<File[]>([]),
    [status, B] = useState(""),
    [problem, error] = useState(""),
    [house, H] = useState("");
  const [personalized, setPersonalized] = useState(false);
  const [created, setCreated] = useState("");
  const input = useRef<HTMLInputElement>(null),
    letter = useRef<HTMLElement>(null),
    chest = useRef<HTMLElement>(null),
    hat = useRef<HTMLElement>(null);
  const sections = [letter, chest, hat];
  const names =
    c.lore === "hogwarts"
      ? ["The Hogwarts Letter", "The Hogwarts Trunk", "The Sorting Hat"]
      : ["The Academy Letter", "The Library Trunk", "Your Mentor"];
  const count =
    files.length + Number(!!draft.url.trim()) + Number(!!draft.notes.trim());
  const ready = !!draft.name.trim();
  const update = (k, value) => {
    if (["level", "style", "hobby"].includes(k)) setPersonalized(true);
    if (k === "name") {
      H("");
      error("");
    }
    if (k === "url") error("");
    D((old) => ({ ...old, [k]: value }));
  };
  const field = (k, title, type = "text", placeholder = "") => (
    <label>
      {title}
      <input
        type={type}
        maxLength={k === "name" ? 100 : 400}
        placeholder={placeholder}
        value={draft[k]}
        onChange={(e) => update(k, e.target.value)}
      />
    </label>
  );
  const choose = (k, title, values) => (
    <label>
      {title}
      <select value={draft[k]} onChange={(e) => update(k, e.target.value)}>
        {values.map((v) => (
          <option key={v}>{v}</option>
        ))}
      </select>
    </label>
  );
  function visit(i) {
    S(i);
    const el = sections[i].current;
    el?.scrollIntoView({
      block: matchMedia("(max-width: 1050px)").matches ? "center" : "nearest",
    });
    el?.querySelector<HTMLElement>("input:not([hidden]),select,button")?.focus({
      preventScroll: true,
    });
  }
  function receive(list: FileList | null) {
    const added = Array.from(list || []);
    const valid = added.filter((f) =>
      fileTypes.split(",").some((ext) => f.name.toLowerCase().endsWith(ext)),
    );
    error(
      valid.length !== added.length
        ? "Choose a PDF, PowerPoint file, video or audio recording."
        : "",
    );
    F((old) => [
      ...new Map(
        [...old, ...valid].map((f) => [
          f.name + "-" + f.size + "-" + f.lastModified,
          f,
        ]),
      ).values(),
    ]);
  }
  function sort() {
    setPersonalized(true);
    const seed = String(draft.name.trim() || c.who).toLowerCase();
    H(
      houses[
        Array.from(seed).reduce(
          (n, ch) => ((n * 31) % 997) + ch.charCodeAt(0),
          0,
        ) % 4
      ],
    );
    S(2);
  }
  async function submit() {
    if (status) return;
    if (!add && !ready) {
      visit(0);
      error("Give your session a name to continue.");
      return;
    }
    if (draft.url.trim() && !/^https?:\/\/\S+$/i.test(draft.url.trim())) {
      E("YouTube");
      error("Enter a complete video URL.");
      return;
    }
    error("");
    B("Opening the chamber…");
    let key = add ? c.id : created;
    try {
      if (!add) {
        if (!key) {
          key = (await api(null, "workspaces", { name: draft.name.trim() })).id;
          setCreated(key);
        }
        const { url, notes, ...settings } = draft;
        write(key + ":profile", {
          mentor:
            c.lore === "hogwarts"
              ? mentors[guide].professor
              : mentors[guide].name,
          ...settings,
          minutes: +draft.minutes,
          house,
        });
        if (!created || !(await api(key, "owlery/dashboard")).revision) {
          await stream(
            key,
            {
              op: "plan",
              revision: 0,
              goal: draft.goal,
              scope: {},
              minutes: +draft.minutes,
              exam: draft.exam,
            },
            () => {},
            undefined,
          );
        }
      }
      for (const file of files) {
        B(
          file.name.toLowerCase().endsWith(".pdf")
            ? "Negotiating with Madam Pince in the Library…"
            : "Packing " + file.name,
        );
        const fd = new FormData();
        fd.append("media", file);
        await api(key, "upload-media", fd);
        F((old) => old.filter((f) => f !== file));
      }
      if (draft.url.trim()) {
        B("Queuing your lecture…");
        await api(key, "ingest/video", {
          url: draft.url.trim(),
          detailed: false,
        });
        update("url", "");
      }
      if (draft.notes.trim()) {
        B("Filing notes…");
        await api(key, "owlery/notes", { text: draft.notes });
        update("notes", "");
      }
      c.switchTo(key, "Workspace");
    } catch (e) {
      error(String(e));
      B("");
    }
  }
  const library = (
    <>
      {editor !== "Notes" &&
        field("url", "YouTube or video URL", "url", "https://…")}
      {editor !== "YouTube" && (
        <label>
          Personal notes
          <textarea
            rows={5}
            value={draft.notes}
            onChange={(e) => update("notes", e.target.value)}
          />
        </label>
      )}
      {(add || editor === "Contents") &&
        files.map((f, i) => (
          <button key={i} onClick={() => F(files.filter((_, j) => j !== i))}>
            {f.name}
            <X />
          </button>
        ))}
    </>
  );
  const upload = (
    <input
      hidden
      ref={input}
      type="file"
      multiple
      accept={fileTypes}
      aria-label="Study materials"
      onChange={(e) => {
        receive(e.target.files);
        e.target.value = "";
      }}
    />
  );
  const drop = {
    onDragOver: (e: React.DragEvent) => {
      e.preventDefault();
      setDrag(true);
    },
    onDragLeave: () => setDrag(false),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      setDrag(false);
      receive(e.dataTransfer.files);
    },
  };
  if (add)
    return (
      <Modal title="Add study materials" close={() => !status && c.close()}>
        <div className="stack">
          {upload}
          <button
            className="drop"
            {...drop}
            onClick={() => input.current?.click()}
          >
            {drag
              ? "Release to add"
              : "Choose or drop PDFs, slides, video or audio"}
          </button>
          {library}
          {problem && <p role="alert">{problem}</p>}
          <button
            disabled={!!status || !count}
            className="primary"
            onClick={submit}
          >
            {status || "Add materials"}
          </button>
        </div>
      </Modal>
    );
  return (
    <Dialog.Root open onOpenChange={(v) => !v && !status && c.close()}>
      <Dialog.Portal>
        <Dialog.Overlay className="admission-veil" />
        <Dialog.Content
          className="admission"
          aria-describedby={undefined}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            letter.current
              ?.querySelector("input")
              ?.focus({ preventScroll: true });
          }}
        >
          <div className="admission-stage">
            <Dialog.Title>
              <Owl />
              <span>Owlery</span> <i>/</i> Create New Study Session
            </Dialog.Title>
            <Dialog.Close
              className="exit-admission"
              aria-label="Close"
              disabled={!!status}
            >
              <X />
            </Dialog.Close>
            <div className="scroll-steps">
              {names.map((name, i) => (
                <button
                  key={name}
                  onClick={() => visit(i)}
                  aria-current={step === i ? "step" : undefined}
                >
                  <span
                    className={
                      "stamp-step " +
                      ([ready, count, personalized][i] ? "done" : "")
                    }
                  >
                    {[ready, count, personalized][i] ? <Check /> : i + 1}
                  </span>
                  <strong>
                    Step {i + 1} · {name}
                  </strong>
                  <small>{["Define", "Materials", "Personalize"][i]}</small>
                </button>
              ))}
            </div>
            <section className="letter" ref={letter} onFocus={() => S(0)}>
              <h2>Step 1 · {names[0]}</h2>
              <p>Define your session</p>
              <div className="admission-fields">
                {field("name", "Session name", "text", "e.g. Machine Learning")}
                {field("subject", "Subject", "text", "What are you studying?")}
                {field(
                  "goal",
                  "Learning goal",
                  "text",
                  "e.g. Master chapters 3–5",
                )}
                {field("exam", "O.W.L. / Exam date", "date")}
                <label>
                  Daily study time · {draft.minutes} minutes
                  <input
                    type="range"
                    min={5}
                    max={90}
                    step={5}
                    value={draft.minutes}
                    onChange={(e) => update("minutes", e.target.value)}
                  />
                </label>
              </div>
            </section>
            <section
              ref={chest}
              onFocus={() => S(1)}
              className={"trunk " + (drag ? "hovering" : "")}
              {...drop}
            >
              <div className="blackboard">
                <h2>Step 2 · {names[1]}</h2>
                <p>Drop your files into the trunk</p>
              </div>
              {upload}
              <div className="file-spells">
                {formats.map(({ label, Icon }, i) => (
                  <button
                    key={label}
                    onClick={() =>
                      i === 3 || i === 4 ? E(label) : input.current?.click()
                    }
                  >
                    <Icon />
                    {label}
                  </button>
                ))}
              </div>
              <button
                className="open-vault"
                onClick={() => input.current?.click()}
              >
                <Plus />
                Open Library Vault
              </button>
              <button className="manifest" onClick={() => E("Contents")}>
                {count ? count + " packed · Review" : "Add a link or notes"}
              </button>
            </section>
            <section ref={hat} className="sorting" onFocus={() => S(2)}>
              <button
                className="hat-secret"
                title="Try on the Sorting Hat"
                aria-label="Try on the Sorting Hat"
                onClick={sort}
              />
              <h2>Step 3 · {names[2]}</h2>
              <p aria-live="polite">
                {house ? house + "!" : "Choose your mentor"}
              </p>
              <div className="mentor-cards">
                {mentors.map((mentor, i) => (
                  <button
                    key={mentor.name}
                    aria-pressed={guide === i}
                    onClick={() => {
                      G(i);
                      update("style", mentor.style);
                    }}
                  >
                    <span className={"portrait m" + i} />
                    <strong>{mentor.name}</strong>
                    <small>{mentor.description}</small>
                  </button>
                ))}
              </div>
              <div className="admission-fields">
                {choose("level", "Knowledge level", [
                  "Beginner",
                  "Intermediate",
                  "Advanced",
                ])}
                {choose("style", "Preferred teaching style", [
                  "Structured",
                  "Socratic",
                  "Practical",
                  "Simple explanations",
                  "Exam preparation",
                ])}
                {field(
                  "hobby",
                  "Interests & analogies",
                  "text",
                  "e.g. Quidditch, music or chess",
                )}
              </div>
            </section>
          </div>
          <div className="admission-foot">
            <div role="status">
              {problem || status || (
                <>
                  <strong>{ready ? draft.name : "Your study chamber"}</strong>
                  <span>
                    {count
                      ? count +
                        (count === 1
                          ? " material selected"
                          : " materials selected")
                      : "Materials optional"}{" "}
                    · {draft.minutes} min daily · {mentors[guide].name}
                  </span>
                </>
              )}
            </div>
            <button disabled={!!status} onClick={() => E("Preferences")}>
              <Settings2 />
              Preferences
            </button>
            {created && !status && (
              <button onClick={() => c.switchTo(created, "Workspace")}>
                Open created session
              </button>
            )}
            <button className="gold" disabled={!!status} onClick={submit}>
              <WandSparkles />
              {status ? "Preparing…" : "Enter Study Chamber"}
              <ArrowRight />
            </button>
          </div>
          {editor && (
            <Modal
              title={
                editor === "Preferences"
                  ? "Study preferences"
                  : editor === "Contents"
                    ? "Inside your trunk"
                    : editor === "Notes"
                      ? "Add notes"
                      : "Add a lecture"
              }
              close={() => E("")}
            >
              <div className="stack">
                {editor === "Preferences" ? (
                  <>
                    {field(
                      "range",
                      "Pages, slides or minutes for all sources",
                      "text",
                      "e.g. 3-12",
                    )}
                    {field("language", "Language")}
                    {choose("voice", "Voice", [
                      "Default",
                      "Slow",
                      "Brisk",
                      "Silent",
                    ])}
                  </>
                ) : (
                  library
                )}
                {editor === "YouTube" && problem && (
                  <p role="alert">{problem}</p>
                )}
                <button className="primary" onClick={() => E("")}>
                  Done
                </button>
              </div>
            </Modal>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
