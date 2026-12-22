"use client";
import { useState, useRef, useEffect } from "react";
import {
  Sun,
  Moon,
  Search,
  Eye,
  Shield,
  Lightbulb,
  KeyRound,
  Eraser,
  Heart,
  Footprints,
  MapPin,
  BookOpen,
  Layers,
  ArrowRight,
} from "lucide-react";
import { Modal, api, read, clip, sourceTitle, place, Rich } from "./core";
const spells = [
  ["Lumos", "Switch to Light Parchment mode.", Sun],
  ["Nox", "Switch to Dark Castle mode.", Moon],
  [
    "Accio",
    "Find a topic, page or slide. Try “Accio flashcard” for recall cards.",
    Search,
  ],
  [
    "Revelio",
    "Highlight uncovered and missed passages in your active document.",
    Eye,
  ],
  ["Protego", "Toggle Clean Focus mode and hide decorative elements.", Shield],
  [
    "Riddikulus",
    "Teach the current concept or missed question another way.",
    Lightbulb,
  ],
  [
    "Alohomora",
    "Choose a prerequisite-locked concept to unlock on your map.",
    KeyRound,
  ],
  [
    "Obliviate",
    "Choose a topic and confirm before resetting its recall history.",
    Eraser,
  ],
  [
    "Expecto Patronum",
    "Take an encouraging warm-up without losing your place.",
    Heart,
  ],
  [
    "Mischief Managed",
    "Save your place, close drawers and return to the Common Room.",
    Footprints,
  ],
] as const;

export function Wand({ c, cast, routes }) {
  const { id, d } = c;
  const [query, set] = useState(""),
    [active, A] = useState(0),
    [hits, results] = useState<any[]>([]),
    [waiting, W] = useState(false);
  const input = useRef<HTMLInputElement>(null),
    list = useRef<HTMLDivElement>(null);
  const command = query
    .match(/^(accio|obliviate|alohomora)\s+/i)?.[1]
    .toLowerCase();
  const search = (command ? query.slice(command.length) : query)
    .trim()
    .toLowerCase();
  const cardsOnly = command === "accio" && /^flashcards?\b/.test(search);
  const term = cardsOnly ? search.replace(/^flashcards?\s*/, "") : search;
  const match = (s: string) => s.toLowerCase().includes(term);
  const nodes = Object.entries<any>(d.nodes);
  const unlocked = read(id + ":unlocked", []);
  function type(s) {
    set(s);
    A(0);
    results([]);
    list.current?.scrollTo(0, 0);
    input.current?.focus();
  }
  useEffect(() => {
    if (!term || !id || command === "alohomora") {
      W(false);
      return;
    }
    const ctl = new AbortController();
    W(true);
    const timer = setTimeout(
      () =>
        api(
          id,
          "owlery/search?q=" + encodeURIComponent(term),
          undefined,
          ctl.signal,
        )
          .then((data) => {
            if (!ctl.signal.aborted) results(data);
          })
          .catch(() => {})
          .finally(() => {
            if (!ctl.signal.aborted) W(false);
          }),
      220,
    );
    return () => {
      clearTimeout(timer);
      ctl.abort();
    };
  }, [term, id, command]);
  const actions: { name: string; desc: string; icon: any; fn: () => void }[] =
    [];
  function add(name, desc, icon, fn) {
    actions.push({ name, desc, icon, fn });
  }
  if (!command)
    for (const [name, desc, icon] of spells)
      if (match(name)) {
        add(name === "Accio" ? "Accio [topic]" : name, desc, icon, () =>
          ["Accio", "Alohomora", "Obliviate"].includes(name)
            ? type(name + " ")
            : cast(name),
        );
      }
  const target = (k, node) => {
    if (command === "obliviate") return cast("Obliviate", node.ref);
    if (command === "alohomora") return cast("Alohomora", k);
    c.openNode(k);
  };
  if (term || cardsOnly || command === "alohomora" || command === "obliviate") {
    const locked = (k, n) =>
      !unlocked.includes(k) &&
      n.parents.some((p) => d.nodes[p]?.mastery < 0.75);
    const ordered = nodes
      .filter(
        ([k, n]) => match(n.title) && (command !== "alohomora" || locked(k, n)),
      )
      .sort(
        ([a], [b]) =>
          Number(b === read(id + ":node")) - Number(a === read(id + ":node")),
      );
    if (!cardsOnly)
      for (const [k, n] of ordered)
        add(
          n.title,
          (command === "alohomora"
            ? "Unlock"
            : command === "obliviate"
              ? "Reset"
              : "Concept map") +
            " · " +
            place(n.ref),
          MapPin,
          () => target(k, n),
        );
    if (command !== "alohomora") {
      const refs = new Map<string, any>();
      const hasConcepts = new Set(
        d.refs.filter((r) => r.concept).map((r) => r.document_id),
      );
      for (const r of d.refs)
        if (
          (term &&
            match(place(r)) &&
            (r.concept || !hasConcepts.has(r.document_id) || match(clip(r)))) ||
          (!term && (r.unit_id === c.ref?.unit_id || d.stats[r.unit_id]?.tests))
        )
          refs.set(r.unit_id, r);
      for (const hit of hits) {
        const r = d.refs.find((p) => p.unit_id === hit.uid);
        if (
          r &&
          (command !== "obliviate" ||
            r.source_page ||
            r.concept ||
            d.stats[r.unit_id]?.tests)
        )
          refs.set(hit.uid, r);
      }
      if (!cardsOnly)
        for (const r of [...refs.values()].slice(0, 60)) {
          const hit = hits.find((h) => h.uid === r.unit_id);
          add(
            (r.source_page
              ? (r.source_type === "ppt" ? "Slide " : "Page ") +
                r.source_page +
                (r.part ? " · Passage " + r.part : "")
              : clip(r)) +
              " · " +
              (r.concept || hit?.text || sourceTitle(r.source_name)),
            command === "obliviate"
              ? "Reset recall for this passage"
              : sourceTitle(r.source_name) +
                  " · " +
                  (hit?.text || "Open original source"),
            BookOpen,
            () =>
              command === "obliviate"
                ? cast("Obliviate", r)
                : c.visit(r.unit_id),
          );
        }
      if ((term || cardsOnly) && command !== "obliviate") {
        const cards = new Map<string, any>();
        for (const item of read(id + ":log", []))
          if (
            item.q &&
            d.refs.some((r) => r.unit_id === item.uid) &&
            (match(item.q) || refs.has(item.uid))
          )
            cards.set(item.uid + "|" + item.q, item);
        const logged = new Set([...cards.values()].map((item) => item.uid));
        const assigned = new Set(d.assigned);
        for (const r of cardsOnly && !term ? d.refs : refs.values())
          if (!logged.has(r.unit_id) && assigned.has(r.unit_id))
            cards.set(r.unit_id, { uid: r.unit_id, q: r.concept || place(r) });
        for (const item of cardsOnly
          ? cards.values()
          : [...cards.values()].slice(0, 20))
          add(
            "Flashcard · " + item.q,
            "Flip to review the source without interrupting practice.",
            Layers,
            () => c.card(item),
          );
      }
    }
  }
  if (!command)
    for (const name of routes.filter(match))
      add(name, "Go to " + name, ArrowRight, () => cast(name));
  const chosen = actions[active] || actions[0];
  return (
    <Modal title="Wand Bar" close={c.close}>
      <div className="spell-box">
        <input
          ref={input}
          autoFocus
          aria-label="Search"
          value={query}
          placeholder="Cast a spell or find a topic…"
          onChange={(e) => type(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              chosen?.fn();
            }
            if (actions.length && ["ArrowDown", "ArrowUp"].includes(e.key)) {
              e.preventDefault();
              const i =
                (active + (e.key === "ArrowDown" ? 1 : -1) + actions.length) %
                actions.length;
              A(i);
              list.current?.children[i]?.scrollIntoView({ block: "nearest" });
            }
          }}
        />
        <div className="spell-hint" role="status">
          {chosen?.desc ||
            (waiting
              ? "Searching your sources…"
              : command === "accio" && !term
                ? "Type a topic, page or slide after Accio."
                : command === "alohomora"
                  ? "No matching locked concepts."
                  : "Nothing matched. Try a different topic.")}
        </div>
      </div>
      <div ref={list} className="wand-results">
        {actions.map(({ name, icon: Icon, desc, fn }, i) => (
          <button
            key={i}
            aria-current={chosen === actions[i] ? "true" : undefined}
            aria-description={desc}
            title={desc}
            onPointerMove={() => {
              if (active !== i) A(i);
            }}
            onFocus={() => A(i)}
            onClick={fn}
          >
            <Icon />
            <span>{name}</span>
          </button>
        ))}
      </div>
    </Modal>
  );
}

export function ReviewCard({ c, item }) {
  const [text, set] = useState(""),
    [flip, F] = useState(false);
  const ref = c.d.refs.find((r) => r.unit_id === item.uid);
  useEffect(() => {
    api(c.id, "owlery/passage/" + item.uid)
      .then((v) => set(v.text))
      .catch(() => set("This source is unavailable."));
  }, [item.uid]);
  const node =
    c.d.nodes[ref?.concept_id] ||
    Object.values<any>(c.d.nodes).find((n) => n.ref.unit_id === item.uid);
  const hint = node?.mechanism || text;
  const sentences = hint.trim().split(/(?<=[.!?])\s+/);
  const excerpt = (
    sentences.find(
      (s) =>
        s.length >= 42 &&
        s.length <= 280 &&
        !/^(hello|welcome|good morning|today we|I hope)\b/i.test(s),
    ) || hint.trim()
  ).slice(0, 280);
  const words = excerpt.match(/[\p{L}\p{N}]{4,}/gu) || [];
  const keywords = new Set((node?.title || "").toLowerCase().split(/\s+/));
  const answer =
    words.find((w) => keywords.has(w.toLowerCase())) ||
    words.sort((a, b) => b.length - a.length)[0] ||
    excerpt.match(/\S+/)?.[0];
  const cloze = answer ? excerpt.replaceAll(answer, "_____") : "";
  return (
    <Modal title={item.warm ? "Expecto Patronum" : "Flashcard"} close={c.close}>
      <div className="stack">
        {item.warm && (
          <>
            <div className="owl decor" />
            <h2>Take a breath. One small win is enough.</h2>
            <p>
              Recall the missing word. This card is ungraded and your place is
              saved.
            </p>
          </>
        )}
        <div className="review-card">
          {flip ? (
            <>
              {item.warm && <strong>{answer}</strong>}
              {node?.mechanism && <Rich>{node.mechanism}</Rich>}
              {node?.mechanism ? (
                <details>
                  <summary>Original source</summary>
                  <Rich>{node.evidence || text}</Rich>
                </details>
              ) : (
                <Rich>{text}</Rich>
              )}
            </>
          ) : item.warm ? (
            cloze || "Opening the card…"
          ) : (
            item.q
          )}
        </div>
        <button disabled={!hint} onClick={() => F(!flip)}>
          {flip ? "Try again" : item.warm ? "Reveal answer" : "Reveal source"}
        </button>
        {ref && (flip || !item.warm) && (
          <button onClick={() => c.visit(item.uid)}>{place(ref)}</button>
        )}
        <button className="primary" onClick={c.close}>
          Return to study
        </button>
      </div>
    </Modal>
  );
}
