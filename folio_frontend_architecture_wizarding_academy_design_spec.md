# Owlery — Wizarding Academy Frontend Specification

A complete frontend design, UX, and engineering blueprint for **Folio**, a personal AI study environment combining the productivity of NotebookLM, the organization of Notion, and the adaptive teaching of StudyMate/Tessera—wrapped in an atmospheric, lightweight Hogwarts-inspired aesthetic.

---

## 1. Core Design Philosophy: Immersion vs. Clarity

Heavy game-like UIs can cause eye strain during multi-hour exam prep. Folio separates **immersion** from **clarity**:
* **High Immersion:** Home dashboard, onboarding, classroom switching, concept map, rewards, and transitions.
* **High Clarity:** Reading PDFs/slides, rendering KaTeX math formulas, writing code, and answering timed exam questions.
* **The Single-Button Principle:** The entire app revolves around one smart primary action—**Start Today's Study Session**—which automatically resumes unfinished activities, clears overdue reviews, and introduces new syllabus passages, while keeping all individual tools one click away.
* **Clean Focus Mode (`Shift + M` or `Protego`):** Instantly toggles between **Academy Mode** (pixel-art rooms, animated tutor, banners, ambient audio) and **Minimal Parchment Mode** (distraction-free warm ivory layout with identical typography and spacing).

---

## 2. Visual System & Performance Guidelines

### Color Palette & Typography
| Element | Academy Light (Parchment) | Academy Dark (Castle Night) |
|---|---|---|
| **Background** | Warm Parchment `#F8F5EC` | Deep Slate Stone `#16181D` |
| **Panels / Cards** | Ivory `#FFFFFF` / `#FBF9F4` | Dark Timber `#1F222A` |
| **Primary Accent** | Deep Emerald `#176B56` | Luminous Jade `#2BA887` |
| **Secondary Accent** | Burnished Gold `#C59B38` | Candlelight Amber `#E3B857` |
| **Alert / Misconception** | Crimson Wax `#A62C2B` | Glowing Scarlet `#E05252` |
| **Primary Text** | Charcoal Ink `#202522` | Warm Ivory `#EAE6DC` |
| **Borders** | Soft Stone `#E4DFD3` | Aged Brass `#323642` |

* **Headings:** `Newsreader` (academic serif)
* **UI / Body:** `Inter`
* **Code:** `JetBrains Mono`
* **Math:** `KaTeX`
* **Corners & Motion:** `10–14px` border radius; crisp `150–250ms` transitions.

### Laptop-Friendly Asset Strategy
Because local LLM inference (Ollama/Qwen) and PDF indexing consume RAM and GPU headroom:
* Build stone frames, parchment cards, and glowing borders with **CSS, SVG, and static WebP sprites**—avoid heavy WebGL/3D canvases.
* Mask local model latency with **Server-Sent Events (SSE)** token streaming and lightweight CSS micro-animations (wand sparks, quill writing, owl delivery).

---

## 3. Global Shell & Persistent Features

### Top Bar
* **Session Switcher:** Quick dropdown to jump between isolated study sessions (with **Floo Powder** emerald-flame transition when teleporting across subjects for a prerequisite).
* **The Remembrall (Confusion Detector):** A small glass orb that holds wispy white smoke by default. If the user skips an assigned passage, bounces repeatedly between pages, or stalls on a checkpoint, it glows scarlet—clicking it jumps straight to the suspected prerequisite gap.
* **Ambient Soundscape Toggle:** Ultra-lightweight looping audio matched to the active room (crackling fireplace, rain on castle glass, quiet library hum, quill scratching).
* **Focus Mode Toggle (`Shift + M`):** Switches between Academy Mode and Minimal Parchment Mode.

### The "Wand Bar" Command Palette (`Ctrl/Cmd + K`)
A keyboard-first command launcher where users can type normal commands or cast spells:

| Spell | Frontend Action |
|---|---|
| `Lumos` / `Nox` | Toggle Light Parchment Mode / Dark Castle Mode |
| `Accio [topic]` | Fuzzy-search and jump to any passage, slide, flashcard, or concept node |
| `Revelio` | Highlight all uncovered or previously missed passages in the active document |
| `Protego` | Activate distraction-free Clean Focus Mode |
| `Riddikulus` | Trigger *"Teach this another way"* on the current concept or missed question |
| `Alohomora` | Manually override and unlock a prerequisite-gated topic on the Concept Map |
| `Obliviate` | Reset recall history on a specific topic to test yourself cold |
| `Expecto Patronum` | Trigger an encouraging reset + confidence-building warm-up card after 3 misses |
| `Mischief Managed` | Save state, close all drawers/modals, and return to the Common Room |

---

## 4. Screen-by-Screen Specification

### Screen 1: Home — The Enchanted Common Room
* **Dynamic Sky Window:** Arched castle windows sync to the user's real-world time of day (morning light, rainy dusk, floating candles after 6 PM).
* **Unified Hero Card (The Room of Requirement):** Merges *"Continue studying"* and *"Today's review"* into one dominant **Start Today's Study Session** CTA. Automatically resumes unfinished activities first (e.g., pending diagnostic question), then flows into the daily review queue.
* **Study Session Grid:** Each subject card displays source count, coverage bar, exam countdown, and due reviews, with quick actions to rename, archive, duplicate, or delete.
  * **Monster Book of Monsters:** The session with the lowest recall accuracy or most overdue reviews subtly twitches; hovering across its left spine calms it down before opening.

### Screen 2: Creating a Study Session (3-Step Progressive Modal)
Instead of packing all inputs onto one screen, use a clean 3-step wizard:
1. **Step 1 — The Hogwarts Letter (Define Session):** Wax-sealed parchment form for session name, subject, learning goal (e.g., *"Chapters 3–5"*), exam date, and daily study budget.
2. **Step 2 — The Diagon Alley Trunk (Add Materials):** Large drag-and-drop open trunk accepting PDFs, PPT/PPTX, lecture recordings, YouTube links, audio, and notes. Files animate into stacked tomes.
3. **Step 3 — The Sorting Hat (Personalize Teacher):** 2–3 quick interactive questions on current knowledge level, teaching style, interests/hobbies for analogies, language, and voice preference.
* **Background Preparation Bar:** Displays real-time progress (*"Negotiating with Madam Pince..."*, *"Revealing hidden passages..."*) while allowing the user to start reading immediately.

### Screen 3: Main Workspace (3-Panel Layout)
* **Left Panel (Collapsible Navigation):** Session switcher, Overview, Study Plan, AI Teacher, Materials, Concept Map, Practice Hall, Progress, and `+ Add source`.
* **Center Panel (Active Learning — Flat Reader):**
  * **Important UX Rule:** Render PDF.js / slides **completely flat and edge-to-edge** inside a subtle wooden desk frame so equations, code, and diagrams are never distorted.
  * **The Invisibility Cloak (Active Recall Overlay):** One-click toggle that drapes a shimmering translucent cloak over key formulas and definitions directly on the PDF; hover or tap to lift and self-test.
  * **The Half-Blood Prince's Margin Notes:** AI-generated derivation shortcuts, exam tips, and mnemonics appear in slanted handwritten ink in the document margin.
  * **The Extendable Ear (Audio/Video Companion):** Next to lecture transcripts, clicking a missed concept's brass ear icon jumps directly to the exact 30-second clip where the lecturer explained it.
  * **Room of Requirement Morphing:** Subtle background props shift based on activity (chalkboards for derivations, potion shelves for flashcards, floating candles for mocks).
* **Right Panel (Persistent Context-Aware AI Tutor):**
  * Automatically knows the open page, video timestamp, or latest wrong answer.
  * Quick chips: `Explain this page`, `Give an example`, `Test my knowledge`, `Simplify this`.
  * **Tom Riddle's Diary (Socratic Scratchpad):** A toggleable blank parchment tab where the student writes an explanation from memory; their text fades slightly as the AI's cursive ink responds directly below, pinpointing one logical gap to fix before showing the answer.

### Screen 4: AI Teacher & Classroom Picker
* **Choose Your Classroom Screen:** A card-picker view (matching the StudyMate environment selector) letting students pick their teaching mode and visual backdrop:
  | Mode | Classroom Environment | Experience |
  |---|---|---|
  | `Lecture Hall` | Transfiguration Classroom | Structured slides, animated self-writing chalk |
  | `Private Tutor` | DADA Study | Step-by-step coaching, warm lamp & steaming teacup |
  | `Study Café` | The Three Broomsticks | Casual conversation, relatable analogies, falling snow |
  | `Exam Sprint` | The Clocktower Vault | High-contrast timer, ticking Time-Turner, rapid drills |
  | `ELI5` | Hagrid's Hut | Beginner-friendly, zero-jargon explanations by a hearth |
  | `Socratic` | Headmaster's Office | Guided questioning beside a Pensieve & phoenix |
* **Playback & Controls:** Synchronized subtitles, animated slide highlights, pause/replay/skip, speed (`0.75x–2x`), voice interruption, `Raise hand`, `Teach this another way`, live notes, and optional lightweight pixel-art avatar or audio waveform.

### Screen 5: The Marauder's Concept Map
Built with **React Flow** on an interactive, zoomable parchment blueprint:
* **Opening & Closing:** Unfolds with *"I solemnly swear I am ready to study"* and closes cleanly with *"Mischief Managed."*
* **Node States:**
  * 🟢 **Mastered** (Crisp emerald seal)
  * 🟡 **Developing** (Warm amber seal)
  * 🔴 **Misconception Detected** (Glowing crimson seal)
  * 🔵 **Currently Learning** (Sapphire seal + live `"Jaide"` footprint marker)
  * ⚪ **Locked / Upcoming** (Faded ink chamber)
* **Spell Decay (Spaced Repetition Cue):** Mastered nodes slowly fade like invisible ink as their review interval approaches.
* **Misconception Trace:** When a student misses a recall question, animated red-ink footsteps walk backward from the current node to the suspected prerequisite gap.
* **Inspection Drawer:** Clicking any node opens a right-hand parchment drawer showing mastery estimate, prerequisites, related source pages, personalized analogies, misconceptions, diagnostic check, and a **`Cast Riddikulus (Teach Another Way)`** button.

### Screen 6: Agentic Study Planner
Directly powers the three core backend features:
1. **Time-Turner Daily Budget:** Interactive golden Time-Turner slider (`15 / 30 / 45 / 60 min`) that dynamically recalculates the daily queue using the backend's 4-minute-per-activity estimate.
2. **Passage Coverage & The Restricted Section (*"Find what you missed"*):**
   * Assign page, slide, or recording-minute ranges per source.
   * Displays a **segmented scroll bar** where every indexed passage is a clickable block colored by status (*assigned, taught, tested, recalled*).
   * Uncovered passages sit in **The Restricted Section**; clicking any gap opens and studies it immediately.
3. **Daily Review Queue (Owl Post & Howlers):**
   * Each queue item displays *why* it was selected (past mistake, time since recall, exam proximity) with `Start now` and `Skip until tomorrow` actions.
   * Regular reviews arrive via **Owl Post**; items skipped 3+ days arrive as a subtly trembling red **Howler**.
4. **The Knight Bus (<48-Hour Cram Mode):** Automatically appears when an exam is under 48 hours away, offering a one-click triage mode that prioritizes only high-weight uncovered passages and red misconception nodes.

### Screen 7: Practice & Assessment Hall
* **Two-State Layout:** Opens as a clean 3×3 **Practice Hall** grid (`Quick Quiz`, `Adaptive Quiz`, `Two-Tier Diagnostic`, `Flashcards`, `Muggle Studies Translation [Explain It Simply]`, `Mock Exam`, `Oral Exam`, `Mistake Notebook`, `Spaced Repetition`). Starting any activity collapses the grid so the parchment question card takes full focus.
* **The Pensieve Inline Diagnostic + *Riddikulus* (*"Get a different explanation"*):**
  * Missing a question slides an inline **Pensieve** drawer directly beneath the answer—no page redirect.
  * Runs the exact backend loop: asks a diagnostic question → selects a new teaching approach (*"Casting Riddikulus..."*) → verifies understanding with a fresh question.
* **Potions Brewing (Multi-Step Derivations):** For sequential math/algorithm proofs, students add steps in order into a cauldron; valid steps glow gold, while algebraic slips puff green smoke with a targeted hint.
* **The Triwizard Mock Exam:** Optional 3-stage exam simulation (*First Task:* Rapid Recall → *Second Task:* Deep Derivation → *Third Task:* Cross-Chapter Synthesis).
* **Peeves' Chaos Drill:** Optional hard-mode toggle injecting sudden timed bonus questions or mischievous distractors.

### Screen 8: Progress Dashboard & Collectibles
* **Distinct Metrics:** Clearly separates **Coverage %** (indexed passages verified), **Recall Accuracy %**, **Weak Topics**, and **Study Time**.
* **O.W.L. Mastery Grades:** Chapter progress bars display both percentage and Wizarding grade: **O** (90%+), **E** (75–89%), **A** (60–74%), **P** (40–59%), **D** (20–39%), **T** (<20%).
* **House Cup Hourglasses & Felix Felicis:** Verified passages drop glowing gems into Mastered / Learning / Reviewing hourglasses; multi-day streaks fill a golden vial of Liquid Luck.
* **Chocolate Frog Mastery Cards:** Pushing a major concept past 90% (**O**) mints a collectible octagonal summary card (core formula + one-line intuition) for rapid pre-exam skimming.
* **The Daily Prophet Weekly Chronicle:** Auto-generated weekly front page summarizing achievements, streaks, and a *"Missing Passages"* classifieds box.
* **The Mirror of Erised (Easter Egg):** Clicking a small ornate mirror icon briefly maxes every chapter bar to `100% O` with the tooltip *"It shows us nothing more or less than the deepest desire of our hearts... now back to Optimization."*

---

## 5. Hidden Easter Eggs & Thematic Loading States

* **Platform 9¾ Page Jump:** Typing `9 3/4` or `9.75` into the PDF page-jump box plays a soft steam chime and unlocks a hidden *"Hogwarts Express Cabin"* study ambiance.
* **Moving Pixel Portraits:** Small framed portraits in the workspace border nod off if idle for 10 minutes, raise an eyebrow if you mark *"High Confidence"* on a wrong diagnostic answer, and applaud when you clear your daily queue.
* **Thematic Local-Qwen Status Lines:**
  * Indexing PDFs → *"Negotiating with Madam Pince in the Library..."*
  * Mapping prerequisites → *"Revealing hidden passages on the Marauder's Map..."*
  * Re-teaching after a mistake → *"Stirring a clearer explanation counter-clockwise..."*
  * Resuming an unfinished question → *"Spinning the Time-Turner back to where you stopped..."*
* **Playful Empty/Error States:** *"Even the Room of Requirement couldn't conjure this page"* (404).

---

## 6. Recommended Tech Stack & Backend Mapping

| Layer | Technology | Purpose |
|---|---|---|
| **Framework** | Next.js (App Router) + TypeScript | Fast client navigation without full-page Streamlit rerenders |
| **Styling** | Tailwind CSS + shadcn/ui | Theme tokens for Academy Light, Castle Dark, and Clean Focus Mode |
| **Concept Map** | React Flow | Interactive Marauder's Map with custom node/edge animations |
| **Document Viewer** | PDF.js + KaTeX | Flat, crisp PDF rendering + Invisibility Cloak overlay |
| **State & Data** | Zustand + TanStack Query | Session isolation, optimistic UI, and cached backend queries |
| **Streaming & Voice** | Server-Sent Events (SSE) + Web Audio API | Live Qwen token streaming, ambient soundscapes, voice playback |
| **Charts** | Recharts | Weekly study rhythm & mastery breakdowns |
| **Backend (Existing)** | FastAPI + LangGraph + Ollama (Qwen) + SQLite | Passage coverage, adaptive diagnostic loop, daily review queue |

### Mapping to Existing Verified Backend Features
1. **Find what you missed** → Powers the **Study Planner Passage Coverage Bar**, **The Restricted Section**, and the `Revelio` spell in the PDF viewer.
2. **Get a different explanation** → Powers the **Pensieve Inline Diagnostic Drawer**, **`Cast Riddikulus`** on the Marauder's Map, and **`Teach this another way`** in Guided Lessons.
3. **Review across days** → Powers the **Home Hero CTA** (resuming unfinished questions on reopen), **Time-Turner Daily Queue** (4 min/activity), **Owl Post / Howlers**, and **Spell Decay** on the Concept Map.