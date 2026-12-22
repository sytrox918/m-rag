"use client";
import { useState, useRef, useEffect } from "react";
import { api, Rich, place, useSaved, sourceTitle } from "./core";
import { BookOpen, Send, ScrollText } from "lucide-react";

export default function LibraryChat({ c }) {
  const [messages, save] = useSaved(c.id + ":library-chat", []);
  const [question, set] = useState(""),
    [pending, wait] = useState(""),
    [problem, error] = useState("");
  const log = useRef<HTMLDivElement>(null);
  const refs = new Map<string, any>(c.d.refs.map((r) => [r.unit_id, r]));
  const docs = Array.from(
    new Map<string, string>(
      c.d.refs.map((r) => [r.document_id, r.source_name]),
    ).values(),
  );
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [messages, pending]);
  async function ask(e) {
    e.preventDefault();
    const query = question.trim();
    if (!query || pending) return;
    error("");
    wait(query);
    try {
      const result = await api(c.id, "ask", {
        question: query,
        chat_history: messages
          .slice(-4)
          .map(({ role, content }) => ({ role, content })),
      });
      const claims = result.claims.map((claim) => ({
        text: claim.text,
        refs: claim.evidence_ids
          .map(
            (key) =>
              result.evidence.find((s) => s.evidence_id === key)
                ?.content_unit_id,
          )
          .filter(Boolean),
      }));
      save(
        [
          ...messages,
          { role: "user", content: query },
          {
            role: "assistant",
            content: result.answer,
            claims,
            grounding: result.grounding,
          },
        ].slice(-60),
      );
      set("");
    } catch (e) {
      error(String(e));
    } finally {
      wait("");
    }
  }
  return (
    <section className="paper stack library-chat">
      <div className="spread">
        <h1>Library chat</h1>
        {messages.length > 0 && (
          <button
            disabled={!!pending}
            onClick={() => {
              if (confirm("Clear this conversation on this device?")) save([]);
            }}
          >
            Clear chat
          </button>
        )}
      </div>
      <details>
        <summary>
          All materials in {c.names[c.id]} · {docs.length} sources
        </summary>
        {docs.map((name, i) => (
          <p key={i}>{sourceTitle(name)}</p>
        ))}
      </details>
      <div className="chat-log" ref={log} role="log">
        {!messages.length && !pending && (
          <div className="welcome-chat">
            <ScrollText />
            <h2>Ask the archive</h2>
            <p>
              Compare lectures, find a definition or follow an idea across your
              readings. Open a citation to see the page or play the clip.
            </p>
          </div>
        )}
        {messages.map((m, i) => (
          <article key={i} className={m.role}>
            {m.claims?.length ? (
              <>
                {m.claims.map((claim, j) => (
                  <div key={j}>
                    <Rich>{claim.text}</Rich>
                    {claim.refs.map((uid) => {
                      const r = refs.get(uid);
                      return r ? (
                        <button
                          className="citation"
                          key={uid}
                          onClick={() => c.visit(uid)}
                        >
                          <BookOpen />
                          {place({ ...r, concept: undefined })}
                        </button>
                      ) : (
                        <small key={uid}>Source no longer available</small>
                      );
                    })}
                  </div>
                ))}
                {m.grounding === "PARTIAL" && (
                  <small>The sources only answer part of this question.</small>
                )}
              </>
            ) : (
              <p>{m.content}</p>
            )}
          </article>
        ))}
        {pending && (
          <>
            <article className="user">{pending}</article>
            <p role="status">Checking the sources…</p>
          </>
        )}
      </div>
      {problem && <p role="alert">{problem}</p>}
      {docs.length ? (
        <form className="row" onSubmit={ask}>
          <input
            aria-label="Ask all materials"
            placeholder="Ask about your documents and videos…"
            value={question}
            disabled={!!pending}
            maxLength={600}
            onChange={(e) => set(e.target.value)}
          />
          <button className="primary" disabled={!!pending || !question.trim()}>
            <Send />
            Ask
          </button>
        </form>
      ) : (
        <button onClick={() => c.M("add")}>Add materials</button>
      )}
    </section>
  );
}
