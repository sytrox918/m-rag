"use client";

export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH || "";
export const assetUrl = (path: string) =>
  path.startsWith("/") ? BASE_PATH + path : path;

let demoActive = process.env.NEXT_PUBLIC_DEMO === "1";

export function isDemo() {
  return demoActive;
}

export function enableDemo() {
  demoActive = true;
}

const DEMO_ID = "demo-cs329z";

const REFS = [
  {
    slide: 1,
    source_index: 0,
    source_name: "Stanford CS329Z — Reflexion & ReAct Slides.pdf",
    document_id: "doc-reflexion",
    unit_id: "demo-u1",
    source_page: 1,
    source_type: "pdf",
    start_seconds: null,
    end_seconds: null,
    concept: "Reflexion: Verbal Reinforcement Learning",
    concept_id: "node-reflexion",
  },
  {
    slide: 2,
    source_index: 0,
    source_name: "Stanford CS329Z — Reflexion & ReAct Slides.pdf",
    document_id: "doc-reflexion",
    unit_id: "demo-u2",
    source_page: 2,
    source_type: "pdf",
    start_seconds: null,
    end_seconds: null,
    concept: "ReAct: Synergizing Reasoning and Acting",
    concept_id: "node-react",
  },
  {
    slide: 3,
    source_index: 1,
    source_name: "MemGPT — LLMs as Operating Systems.pdf",
    document_id: "doc-memgpt",
    unit_id: "demo-u3",
    source_page: 1,
    source_type: "pdf",
    start_seconds: null,
    end_seconds: null,
    concept: "MemGPT Tiered Memory Hierarchy",
    concept_id: "node-memgpt",
  },
];

const PASSAGES: Record<string, string> = {
  "demo-u1":
    "Reflexion: agents reflect via natural language feedback (Shinn et al., 2023). " +
    "Components: Actor (LM) generates actions from Trajectory (short-term memory) and Experience (long-term reflective text); " +
    "Environment returns Observation and Reward; Evaluator scores the trajectory; Self-Reflection (LM) turns failure signals into verbal lessons. " +
    "Example: trying to pick up a pan from stoveburner1 (hallucination) causes reflection: 'Check stoveburner2 first next time.'",
  "demo-u2":
    "ReAct (Yao et al., 2023) interleaves Thought, Action, and Observation inside a single episode. " +
    "Policy pi(a_t | c_t, M_episodic) grounds reasoning in tool outputs rather than relying purely on parametric memory. " +
    "Unlike Reflexion, ReAct focuses on within-episode tool reasoning while Reflexion adds cross-episode verbal self-critique.",
  "demo-u3":
    "MemGPT (Packer et al., 2024) treats the LLM like an OS managing virtual memory across three tiers: " +
    "Main Context (system prompt + working context + FIFO queue), Recall Storage (full conversation log), and Archival Storage (vector database). " +
    "When context pressure exceeds 70%, the model invokes archival_memory_insert() or core_memory_replace() before evicting older FIFO messages.",
};

const QUESTIONS: Record<
  string,
  { question: string; options: string[]; answer: string; explanation: string; hint: string }
> = {
  "demo-u1": {
    question: "In Reflexion (Shinn et al., 2023), what does the Self-Reflection LM update after an unsuccessful trial?",
    options: [
      "Episodic verbal memory (Experience) stored as natural-language feedback",
      "The Actor model's neural network weights via backpropagation",
      "The Environment's reward function parameters",
      "The tokenizer vocabulary size",
    ],
    answer: "Episodic verbal memory (Experience) stored as natural-language feedback",
    explanation:
      "Reflexion improves across trials without updating model weights—it stores natural-language self-critiques in long-term Experience memory for the Actor's next attempt.",
    hint: "Think about how Reflexion learns across episodes without gradient updates.",
  },
  "demo-u2": {
    question: "How does ReAct differ from Reflexion during agent execution?",
    options: [
      "ReAct interleaves Thought, Action, and Observation within a single episode",
      "ReAct deletes all tool outputs immediately after calling them",
      "ReAct only trains an offline reward model",
      "ReAct replaces prompts with SQL queries",
    ],
    answer: "ReAct interleaves Thought, Action, and Observation within a single episode",
    explanation:
      "ReAct grounds single-episode reasoning with live Thought → Action → Observation steps, whereas Reflexion adds cross-episode verbal self-reflection.",
    hint: "Compare single-episode tool grounding vs. cross-episode self-critique.",
  },
  "demo-u3": {
    question: "In MemGPT, what happens when Main Context approaches the 70% token pressure threshold?",
    options: [
      "MemGPT calls memory functions like archival_memory_insert() before evicting older FIFO messages",
      "MemGPT permanently discards the system instructions",
      "MemGPT freezes the user interface until the user clears chat",
      "MemGPT doubles the LLM's hardware context window",
    ],
    answer:
      "MemGPT calls memory functions like archival_memory_insert() before evicting older FIFO messages",
    explanation:
      "MemGPT lets the LLM manage its own memory hierarchy via explicit tool calls to move key facts into Archival/Working memory before FIFO eviction.",
    hint: "Look at the Memory Pressure Rule on the MemGPT slide.",
  },
};

const state = {
  revision: 1,
  goal: "Master AI Agent Memory, ReAct & Reflexion",
  exam: null as string | null,
  minutes: 30,
  scope: {
    "doc-reflexion": [null, null],
    "doc-memgpt": [null, null],
  } as Record<string, [number | null, number | null]>,
  stats: {
    "demo-u1": { tests: 2, correct: 2, streak: 2, outcome: "correct", taught: true, last: Date.now() / 1000 - 3600 },
    "demo-u2": { tests: 1, correct: 1, streak: 1, outcome: "correct", taught: true, last: Date.now() / 1000 - 7200 },
    "demo-u3": { tests: 1, correct: 0, streak: 0, outcome: "missed", taught: true, last: Date.now() / 1000 - 1800 },
  } as Record<string, any>,
  events: [] as any[],
  skipped: {} as Record<string, number>,
  activity: null as any,
  nodes: {
    "node-react": {
      title: "ReAct: Reasoning & Acting",
      mechanism: "Interleaves Thought, Action, and Observation inside one episode.",
      mastery: 0.82,
      fragile: false,
      parents: [],
      jargon: ["Thought", "Observation", "Action"],
      evidence: PASSAGES["demo-u2"],
      ref: REFS[1],
      legacyKey: "node-react",
    },
    "node-reflexion": {
      title: "Reflexion Self-Correction",
      mechanism: "Turns trial errors into verbal feedback saved in Experience memory.",
      mastery: 0.64,
      fragile: false,
      parents: ["node-react"],
      jargon: ["Actor", "Evaluator", "Trajectory", "Experience"],
      evidence: PASSAGES["demo-u1"],
      ref: REFS[0],
      legacyKey: "node-reflexion",
    },
    "node-memgpt": {
      title: "MemGPT Context Tiers",
      mechanism: "OS-style Main, Recall, and Archival memory managed via function calls.",
      mastery: 0.35,
      fragile: true,
      parents: ["node-reflexion"],
      jargon: ["FIFO Queue", "Archival Storage", "Recall Storage"],
      evidence: PASSAGES["demo-u3"],
      ref: REFS[2],
      legacyKey: "node-memgpt",
    },
  } as Record<string, any>,
  lessons: {} as Record<string, any>,
};

function makeLesson(docs: string[], environment: string) {
  const chosenRefs = REFS.filter((r) => docs.includes(r.document_id));
  const useRefs = chosenRefs.length ? chosenRefs : REFS;
  const sessionId = "demo-lesson-" + Date.now();
  const outline = useRefs.map((ref, idx) => ({
    index: idx,
    title: ref.concept,
    summary: PASSAGES[ref.unit_id].slice(0, 160),
    start_slide: ref.slide,
    end_slide: ref.slide,
    teaching_slides: [ref.slide],
  }));
  const lessonState = {
    session_id: sessionId,
    revision: 1,
    environment,
    phase: "opening",
    outline,
    topic: 0,
    offset: 0,
    speech: [
      `Welcome to ${environment.replace("_", " ")}! We'll cover ${outline.length} topic${outline.length === 1 ? "" : "s"}, starting with ${outline[0].title}.`,
    ],
    speech_sources: [useRefs[0]],
    document_ids: Array.from(new Set(useRefs.map((r) => r.document_id))),
    started_topics: [0],
    completed_topics: [] as number[],
    topics_to_improve: [] as number[],
    deferred_questions: [] as string[],
    resume: null as any,
    created_at: new Date().toISOString(),
  };
  state.lessons[sessionId] = lessonState;
  return lessonState;
}

makeLesson(["doc-reflexion", "doc-memgpt"], "study_room");

function turnPayload(l: any) {
  const phase = l.phase;
  const awaiting =
    phase === "checkpoint"
      ? "answer"
      : phase === "listening" || phase === "final_questions"
        ? "question"
        : phase === "ended"
          ? "nothing"
          : "continue";
  const available_events = ["go_to_topic", "repeat"];
  if (["opening", "explaining", "feedback", "reply", "summary", "listening"].includes(phase))
    available_events.push("continue");
  if (phase === "explaining") available_events.push("raise_hand");
  if (phase === "checkpoint") available_events.push("answer", "skip_question");
  if (["listening", "final_questions"].includes(phase)) available_events.push("question");
  if (phase === "final_questions") available_events.push("finish_topic");

  const ref = l.speech_sources?.[0] || REFS[0];
  return {
    session_id: l.session_id,
    revision: l.revision,
    environment: l.environment,
    speech: l.speech,
    speech_slides: l.speech_sources.map((r: any) => r.slide),
    speech_sources: l.speech_sources,
    current_source: ref,
    current_slide: ref.slide,
    awaiting,
    phase,
    avatar_state: awaiting === "question" ? "listening" : "speaking",
    outline: l.outline,
    started_topics: l.started_topics,
    completed_topics: l.completed_topics,
    topics_to_improve: l.topics_to_improve,
    current_topic: l.topic,
    lecture_summary: [],
    can_raise_hand: available_events.includes("raise_hand"),
    summary_available: false,
    quiz_available: l.completed_topics.length === l.outline.length,
    lecture_progress: l.outline.length ? l.completed_topics.length / l.outline.length : 0,
    speech_rate: 1,
    visual_source_indexes: [0, 1],
    document_ids: l.document_ids,
    deferred_questions: l.deferred_questions,
    available_events,
    jobs: [],
  };
}

function demoExplainText(uid: string, question: string, op: string) {
  const q = question.toLowerCase();
  if (uid === "demo-u1" || q.includes("reflexion") || q.includes("stoveburner") || q.includes("diagram")) {
    if (op === "simplify" || q.includes("example") || q.includes("each part")) {
      return (
        "Think of **Reflexion** like cooking in an unfamiliar kitchen:\n\n" +
        "1. **Actor (LM):** Tries an action — e.g., *'pick up pan from stoveburner1'*.\n" +
        "2. **Environment:** Returns an observation & reward — *'Nothing at stoveburner1 (fail)'*.\n" +
        "3. **Evaluator (LM):** Scores the trajectory and catches the hallucination.\n" +
        "4. **Self-Reflection (LM):** Writes a plain-English note into **Experience** memory: *'Don't assume stoveburner1; check stoveburner2 next time.'*\n\n" +
        "On the next try, the Actor reads that note and succeeds immediately without retraining any weights."
      );
    }
    return (
      "**Reflexion (Shinn et al., 2023)** improves an LLM agent across attempts using natural-language self-critique:\n\n" +
      "- **Trajectory (short-term memory):** Tracks actions and observations in the current attempt.\n" +
      "- **Self-Reflection (LM):** Converts failure feedback into actionable verbal tips.\n" +
      "- **Experience (long-term memory):** Persists those tips so the **Actor** avoids repeating mistakes like the `stoveburner1` hallucination."
    );
  }
  if (uid === "demo-u2" || q.includes("react")) {
    return (
      "**ReAct (Yao et al., 2023)** alternates between **Thought** (planning), **Action** (calling a tool or search), and **Observation** (reading the real result).\n\n" +
      "Example: Instead of guessing who wrote Reflexion, ReAct outputs `Thought: search paper` → `Action: Search[Reflexion]` → `Observation: Shinn et al., 2023`, preventing hallucinations mid-episode."
    );
  }
  return (
    "**MemGPT (Packer et al., 2024)** gives an LLM OS-style memory tiers:\n\n" +
    "- **Main Context (RAM):** System prompt, Working Context, and a FIFO message queue.\n" +
    "- **Recall Storage:** Full searchable chat history.\n" +
    "- **Archival Storage:** Long-term vector storage.\n\n" +
    "When context usage exceeds **70%**, MemGPT calls `archival_memory_insert()` before older FIFO messages are evicted."
  );
}

async function streamWords(text: string, onToken?: (partial: string) => void) {
  if (!onToken) return text;
  const words = text.split(/(\s+)/);
  let acc = "";
  for (let i = 0; i < words.length; i++) {
    acc += words[i];
    if (i % 3 === 0 || i === words.length - 1) {
      onToken(acc);
      await new Promise((r) => setTimeout(r, 18));
    }
  }
  return text;
}

export function dashboardPayload() {
  const assigned = REFS.filter((r) => state.scope[r.document_id]).map((r) => r.unit_id);
  const queue = REFS.filter((r) => assigned.includes(r.unit_id) && !state.skipped[r.unit_id]).map((r) => ({
    uid: r.unit_id,
    reason:
      state.stats[r.unit_id]?.outcome === "missed"
        ? "Missed on the last attempt"
        : "Due for spaced recall",
  }));
  return {
    revision: state.revision,
    scope: state.scope,
    goal: state.goal,
    exam: state.exam,
    minutes: state.minutes,
    refs: REFS,
    assigned,
    stats: state.stats,
    events: state.events,
    activity: state.activity,
    pausedClip: null,
    queue,
    lectureStatus: {
      "doc-reflexion": { status: "ready", done: 2, total: 2 },
      "doc-memgpt": { status: "ready", done: 1, total: 1 },
    },
    candidates: queue,
    completedToday: 2,
    skipDays: {},
    performance: { tests: 4, accuracy: 0.75, overdue: 1 },
    skipped: state.skipped,
    lessons: Object.values(state.lessons).map((l: any) => ({
      session_id: l.session_id,
      environment: l.environment,
      phase: l.phase,
      document_ids: l.document_ids,
      created_at: l.created_at,
      completed: l.completed_topics.length,
      topics: l.outline.length,
    })),
    nodes: state.nodes,
    bridges: [],
    history: [],
    graphRevision: 1,
  };
}

export async function demoApi(path: string, body?: any) {
  if (path === "workspaces") return { [DEMO_ID]: "CS329Z · AI Agents (Demo)" };
  if (path === "owlery/health") return { online: true };
  if (path === "owlery/summary")
    return { count: 2, due: 3, exam: state.exam, tests: 4, accuracy: 0.75, overdue: 1, misses: 1 };
  if (path === "owlery/dashboard") return dashboardPayload();
  if (path.startsWith("owlery/passage/")) {
    const uid = path.split("/").pop() || "demo-u1";
    return { text: PASSAGES[uid] || PASSAGES["demo-u1"] };
  }
  if (path.startsWith("owlery/search")) {
    const q = decodeURIComponent(path.split("q=")[1] || "").toLowerCase();
    return REFS.filter((r) => PASSAGES[r.unit_id].toLowerCase().includes(q) || r.concept.toLowerCase().includes(q))
      .map((r) => ({ uid: r.unit_id, label: `${r.source_name} / Page ${r.source_page}`, text: PASSAGES[r.unit_id].slice(0, 130) }));
  }
  if (path.startsWith("sessions/")) {
    const key = path.split("/").pop() || "";
    const l = state.lessons[key];
    return l ? turnPayload(l) : turnPayload(Object.values(state.lessons)[0]);
  }
  if (path === "owlery/manage") return { ok: true };
  return {};
}

export async function demoAskStream(
  body: any,
  onStage?: (stage: string) => void,
  onToken?: (text: string) => void,
) {
  onStage?.("Searching sources…");
  await new Promise((r) => setTimeout(r, 220));
  const q = String(body.question || "").toLowerCase();
  const docId = body.document_id;
  const hit =
    REFS.find(
      (r) =>
        (!docId || r.document_id === docId) &&
        (PASSAGES[r.unit_id].toLowerCase().includes(q.split(/\s+/).find((w) => w.length > 4) || "") ||
          r.concept.toLowerCase().includes(q)),
    ) ||
    REFS.find((r) => !docId || r.document_id === docId) ||
    REFS[0];
  onStage?.("Checking citations…");
  await new Promise((r) => setTimeout(r, 200));
  const verifiedClaim =
    hit.unit_id === "demo-u3"
      ? "MemGPT manages Main Context, Recall Storage, and Archival Storage using function calls when context exceeds 70%."
      : hit.unit_id === "demo-u2"
        ? "ReAct interleaves Thought, Action, and Observation inside a single episode to ground reasoning in tool outputs."
        : "Reflexion uses an Actor, Evaluator, and Self-Reflection LM to store verbal feedback in Experience memory across trials.";
  let beyond = "";
  if (body.beyond_sources) {
    onStage?.("Explaining beyond sources…");
    beyond = await streamWords(demoExplainText(hit.unit_id, body.question || "", "chat"), onToken);
  }
  return {
    answer: beyond ? `${verifiedClaim}\n\n${beyond}` : verifiedClaim,
    beyond_answer: beyond,
    claims: [{ text: verifiedClaim, evidence_ids: ["evidence_1"] }],
    grounding: beyond ? "PARTIAL" : "FULL",
    evidence: [{ evidence_id: "evidence_1", content_unit_id: hit.unit_id }],
  };
}

export async function demoAct(
  body: any,
  show?: (text: string) => void,
) {
  const op = body.op;
  if (op === "chat" || op === "simplify" || op === "tip" || op === "analogy") {
    const reply = demoExplainText(body.uid || "demo-u1", body.text || "", op);
    await streamWords(reply, show);
    return { text: reply };
  }
  if (op === "plan") {
    state.revision++;
    state.minutes = body.minutes;
    state.goal = body.goal;
    state.exam = body.exam || null;
    if (body.scope) state.scope = body.scope;
    return {};
  }
  if (op === "start") {
    const ref = REFS.find((r) => r.unit_id === body.uid) || REFS[0];
    const q = QUESTIONS[ref.unit_id] || QUESTIONS["demo-u1"];
    state.revision++;
    state.activity = {
      ref,
      mcq: !body.oral,
      text: PASSAGES[ref.unit_id],
      stage: "question",
      reason: body.reason || "Practice",
      concept: ref.concept,
      exercise: body.oral
        ? { question: q.question, answer: q.answer, explanation: q.explanation }
        : { question: q.question, options: q.options },
    };
    return state.activity;
  }
  if (op === "choices" && state.activity) {
    const q = QUESTIONS[state.activity.ref.unit_id] || QUESTIONS["demo-u1"];
    state.activity = { ...state.activity, mcq: true, exercise: { ...state.activity.exercise, options: q.options } };
    return state.activity;
  }
  if (op === "check" && state.activity) {
    const q = QUESTIONS[state.activity.ref.unit_id] || QUESTIONS["demo-u1"];
    const correct = String(body.answer || "").trim().toLowerCase() === q.answer.toLowerCase();
    state.activity = {
      ...state.activity,
      stage: "complete",
      correct,
      last_answer: body.answer,
      exercise: { ...state.activity.exercise, answer: q.answer, explanation: q.explanation },
    };
    return state.activity;
  }
  if (op === "end") {
    state.activity = null;
    return {};
  }
  if (op === "skip") {
    state.skipped[body.uid] = Date.now() / 1000 + 86400;
    if (state.activity?.ref?.unit_id === body.uid) state.activity = null;
    return {};
  }
  if (op === "newLesson") {
    return turnPayload(makeLesson(body.docs || ["doc-reflexion"], body.mode || "study_room"));
  }
  if (op === "mode") {
    const l = state.lessons[body.id];
    l.environment = body.mode;
    l.revision++;
    return turnPayload(l);
  }
  if (op === "lesson") {
    const l = state.lessons[body.id] || Object.values(state.lessons)[0];
    const ev = body.event || {};
    l.revision++;
    if (ev.type === "raise_hand") {
      l.resume = { phase: l.phase, speech: l.speech, speech_sources: l.speech_sources, topic: l.topic };
      l.phase = "listening";
      l.speech = ["What's your question?"];
      return turnPayload(l);
    }
    if (ev.type === "question") {
      l.phase = "reply";
      const reply = demoExplainText(l.speech_sources[0]?.unit_id || "demo-u1", ev.text || "", "chat");
      l.speech = [reply];
      return turnPayload(l);
    }
    if (ev.type === "go_to_topic") {
      const idx = Math.min(l.outline.length - 1, Math.max(0, ev.topic_index || 0));
      const slideRef = REFS.find((r) => r.slide === l.outline[idx].start_slide) || REFS[0];
      l.topic = idx;
      l.phase = "explaining";
      l.speech_sources = [slideRef];
      l.speech = [PASSAGES[slideRef.unit_id]];
      return turnPayload(l);
    }
    if (ev.type === "continue") {
      if (l.phase === "listening" || l.phase === "reply") {
        if (l.resume) Object.assign(l, l.resume);
        l.resume = null;
        return turnPayload(l);
      }
      if (l.phase === "opening") {
        const slideRef = REFS.find((r) => r.slide === l.outline[0].start_slide) || REFS[0];
        l.phase = "explaining";
        l.speech_sources = [slideRef];
        l.speech = [PASSAGES[slideRef.unit_id]];
        return turnPayload(l);
      }
      if (l.phase === "explaining") {
        const ref = l.speech_sources[0] || REFS[0];
        const q = QUESTIONS[ref.unit_id] || QUESTIONS["demo-u1"];
        l.phase = "checkpoint";
        l.speech = [q.question];
        return turnPayload(l);
      }
      if (l.phase === "feedback") {
        return demoAct({ op: "lesson", id: l.session_id, event: { type: "finish_topic" } });
      }
    }
    if (ev.type === "skip_question") {
      l.phase = "final_questions";
      l.speech = ["What else would you like to ask before we leave this topic?"];
      return turnPayload(l);
    }
    if (ev.type === "answer") {
      const ref = l.speech_sources[0] || REFS[0];
      const q = QUESTIONS[ref.unit_id] || QUESTIONS["demo-u1"];
      l.phase = "feedback";
      l.speech = [`Answer: ${q.answer}. ${q.explanation}`];
      return turnPayload(l);
    }
    if (ev.type === "finish_topic") {
      if (!l.completed_topics.includes(l.topic)) l.completed_topics.push(l.topic);
      if (l.topic + 1 < l.outline.length) {
        l.topic += 1;
        const slideRef = REFS.find((r) => r.slide === l.outline[l.topic].start_slide) || REFS[0];
        l.phase = "explaining";
        l.speech_sources = [slideRef];
        l.speech = [PASSAGES[slideRef.unit_id]];
      } else {
        l.phase = "ended";
        l.speech = ["You've finished all topics in this demo lesson!"];
      }
      return turnPayload(l);
    }
    return turnPayload(l);
  }
  return {};
}
