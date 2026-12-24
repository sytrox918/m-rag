"use client";
import { useState, useRef, useEffect } from "react";
import { askStream, deleteSource, Rich, place, useSaved, sourceTitle } from "./core";
import { BookOpen, Send, ScrollText, Trash2 } from "lucide-react";

export default function LibraryChat({ c }) {
  const [messages, save] = useSaved(c.id + ":library-chat", []);
  const [beyondSources, setBeyondSources] = useSaved(
    c.id + ":beyond-sources",
    true,
  );
  const [selectedDoc, setSelectedDoc] = useSaved(c.id + ":chat-doc", "");
  const [question, set] = useState(""),
    [pending, wait] = useState(""),
    [stage, setStage] = useState(""),
    [liveText, setLiveText] = useState(""),
    [problem, error] = useState("");
  const log = useRef<HTMLDivElement>(null);
  const refs = new Map<string, any>(c.d.refs.map((r) => [r.unit_id, r]));
  const docs = Array.from(
    new Map<string, string>(
      c.d.refs.map((r) => [r.document_id, r.source_name]),
    ).entries(),
  ).map(([id, name]) => ({ id, name }));
  const activeDoc = docs.some((d) => d.id === selectedDoc) ? selectedDoc : "";
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [messages, pending, liveText]);
  async function ask(e) {
    e.preventDefault();
    const query = question.trim();
    if (!query || pending) return;
    error("");
    wait(query);
    setStage("Searching sources…");
    setLiveText("");
    try {
      const result = await askStream(
        c.id,
        {
          question: query,
          document_id: activeDoc || null,
          beyond_sources: beyondSources,
          chat_history: messages
            .slice(-4)
            .map(({ role, content }) => ({ role, content })),
        },
        setStage,
        setLiveText,
      );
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
            beyond_answer: result.beyond_answer || "",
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
      setStage("");
      setLiveText("");
    }
  }
  return (
    <section className="paper stack library-chat">
      <div className="spread">
        <h1>Library chat</h1>
        <div className="row">
          {docs.length > 1 && (
            <select
              aria-label="Filter by source"
              value={activeDoc}
              disabled={!!pending}
              onChange={(e) => setSelectedDoc(e.target.value)}
            >
              <option value="">All materials ({docs.length})</option>
              {docs.map((d) => (
                <option key={d.id} value={d.id}>
                  {sourceTitle(d.name)}
                </option>
              ))}
            </select>
          )}
          <label
            className="row"
            title="Allow general explanations when the sources skip details or diagrams"
          >
            <input
              type="checkbox"
              checked={beyondSources}
              disabled={!!pending}
              onChange={(e) => setBeyondSources(e.target.checked)}
            />
            Explain beyond sources
          </label>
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
      </div>
      <details>
        <summary>
          All materials in {c.names[c.id]} · {docs.length} sources
        </summary>
        {docs.map((d) => (
          <div className="row" key={d.id}>
            <span style={{ flex: 1 }}>{sourceTitle(d.name)}</span>
            <button
              disabled={!!pending}
              aria-label={"Delete " + sourceTitle(d.name)}
              title="Delete material"
              onClick={async () => {
                try {
                  if (await deleteSource(c, d.id, d.name) && activeDoc === d.id)
                    setSelectedDoc("");
                } catch (ex) {
                  error(String(ex));
                }
              }}
            >
              <Trash2 />
            </button>
          </div>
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
                {m.beyond_answer && (
                  <div>
                    <small>Beyond the sources</small>
                    <Rich>{m.beyond_answer}</Rich>
                  </div>
                )}
                {m.grounding === "PARTIAL" && !m.beyond_answer && (
                  <small>The sources only answer part of this question.</small>
                )}
              </>
            ) : m.beyond_answer ? (
              <div>
                <small>Beyond the sources</small>
                <Rich>{m.beyond_answer}</Rich>
              </div>
            ) : (
              <p>{m.content}</p>
            )}
          </article>
        ))}
        {pending && (
          <>
            <article className="user">{pending}</article>
            {liveText ? (
              <article className="assistant">
                <small>{stage || "Explaining beyond sources…"}</small>
                <Rich>{liveText}</Rich>
              </article>
            ) : (
              <p role="status">{stage || "Checking the sources…"}</p>
            )}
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
