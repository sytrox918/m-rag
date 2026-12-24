"""Lesson transitions. Only an accepted event advances the stored session."""
from fastapi import HTTPException

from study import assessment, material
from study.schemas import Turn

INPUTS = {"checkpoint": "answer", "listening": "question", "final_questions": "question",
          "ended": "nothing", "preparing": "nothing"}
RESUME_FIELDS = ("phase", "refs", "speech", "cursor", "pending", "attempts", "resume",
                 "segments", "repeat", "recent", "topic", "offset", "adaptive_checkpoint", "last_checkpoint_answer")


def remember(state):
    return {key: state[key] for key in RESUME_FIELDS if key in state}


def restore(state):
    prior = state.pop("resume")
    for key in RESUME_FIELDS:
        state.pop(key, None)
    state.update(prior)


def show(state, phase, text, ref=None):
    state.update(phase=phase, speech=[text], refs=[ref] if ref else [])


def actions(state):
    phase = state["phase"]
    if phase == "preparing":
        return []
    events = ["go_to_topic"]
    if state["started"]:
        events.append("repeat")
    if phase in ("opening", "explaining", "feedback", "reply", "summary", "listening"):
        events.append("continue")
    if phase == "explaining":
        events.append("raise_hand")
    if phase == "checkpoint":
        events.extend(["answer", "skip_question"])
    if phase in ("listening", "final_questions"):
        events.append("question")
    if phase == "final_questions":
        events.append("finish_topic")
    if state["environment"] == "study_room" and phase not in ("ended", "summary"):
        events.append("summary")
    return events


def turn(state, jobs=None):
    phase = state["phase"]
    available = actions(state)
    refs = state["refs"]
    current = refs[0] if refs else None
    outline = state["outline"]
    finished = len(state["completed"])
    avatar = {"checkpoint": "asking_question", "listening": "listening",
              "final_questions": "listening", "ended": "idle", "preparing": "thinking"}
    return Turn(session_id=state["session_id"], revision=state["revision"],
                environment=state["environment"], phase=phase, available_events=available,
                awaiting=INPUTS.get(phase, "continue"), avatar_state=avatar.get(phase, "speaking"),
                speech=state["speech"], speech_sources=refs, speech_slides=[r["slide"] for r in refs],
                outline=outline, current_topic=state["topic"], current_source=current,
                current_slide=current["slide"] if current else None, started_topics=state["started"],
                completed_topics=state["completed"], topics_to_improve=state["weak"],
                deferred_questions=state["deferred"], document_ids=state["document_ids"],
                lecture_summary=state.get("summary", []) if phase == "summary" else [],
                can_raise_hand="raise_hand" in available, summary_available="summary" in available,
                speech_rate=material.STYLES[state["environment"]][1],
                lecture_progress=finished / len(outline) if outline else 0,
                quiz_available=bool(outline) and finished == len(outline),
                visual_source_indexes=sorted({r["source_index"] for r in state["sources"]
                                              if r["source_type"] != "video"}), jobs=jobs or [])


def lesson_steps(state):
    # Keep guided delivery short even for a textbook. Questions can still
    # retrieve every passage within the active topic.
    selected = state["outline"][state["topic"]]["teaching_slides"]
    samples = [state["sources"][i - 1] for i in selected]
    count = len(samples)
    checkpoints = [count]
    if state["environment"] != "cafe" and count >= 3:
        checkpoints.insert(0, 2)
    return samples, checkpoints


def explain(state):
    samples, checkpoints = lesson_steps(state)
    offset = state["offset"]
    end = next(point for point in checkpoints if point > offset)
    if state.get("one_segment_per_turn"):
        end = min(end, offset + 1)
    refs = samples[offset:end]
    state.update(phase="explaining", refs=refs, segments=len(refs), cursor=refs[0]["slide"] - 1,
                 speech=[material.explain(state, ref) for ref in refs])


def enter(state, index, repeat=False):
    if index >= len(state["outline"]) or repeat and index not in state["started"]:
        raise HTTPException(409, "Select an existing topic. Only started topics can be replayed.")
    if state["phase"] in ("reply", "summary", "listening"):
        while state.get("resume"):
            restore(state)
    current = state["topic"]
    if current is not None and current != index and current not in state["completed"]:
        state["bookmarks"][str(current)] = remember(state)
    for key in RESUME_FIELDS:
        state.pop(key, None)
    prior = state["bookmarks"].pop(str(index), None)
    if prior and not repeat:
        state.update(prior)
        return
    if index not in state["started"]:
        state["started"].append(index)
    state.update(topic=index, repeat=repeat, offset=0, cursor=state["outline"][index]["start_slide"] - 1,
                 recent=[])
    explain(state)


def advance(state):
    if state["phase"] in ("summary", "reply", "listening"):
        restore(state)
        return
    if state["phase"] == "opening":
        enter(state, 0)
        return
    samples, checkpoints = lesson_steps(state)
    if state["phase"] == "explaining":
        from study.coach import record
        for source in state["refs"]:
            record(state, source, "taught")
        state["offset"] += state["segments"]
        if state.get("one_segment_per_turn") and state["offset"] not in checkpoints and state["offset"] < len(samples):
            explain(state)
            return
        ref = state["refs"][-1]
        state.update(cursor=ref["slide"] - 1, pending=assessment.exercise(ref), attempts=0)
        show(state, "checkpoint", state["pending"]["question"], ref)
    elif state["offset"] == len(samples):
        show(state, "final_questions", "What else would you like to ask before we leave this topic?",
             samples[-1])
    else:
        explain(state)


def respond(state, text):
    if repair := state.get("adaptive_checkpoint"):
        from study import coach
        draft = dict(activity=repair, goal="", scope={d:[None,None] for d in state["document_ids"]}, events=[])
        coach.advance(draft,"teach",text)
        explanation = draft["activity"]["explanation"]
        coach.advance(draft,"ask")
        fresh = draft["activity"]["exercise"]
        state.update(pending=fresh, attempts=0)
        state.pop("adaptive_checkpoint")
        show(state,"checkpoint",explanation+"\n\n"+fresh["question"],fresh["source"])
        return
    q = state["pending"]
    correct, _ = assessment.grade(q, text)
    from study.coach import record
    record(state, q["source"], "correct" if correct else "missed")
    if not correct:
        if state["topic"] not in state["weak"]:
            state["weak"].append(state["topic"])
        if not state["attempts"]:
            state["attempts"] = 1
            state["last_checkpoint_answer"] = text
            show(state, "checkpoint", f"Try again. {q['hint']} {q['question']}", q["source"])
            return
    message = "Correct!" if correct else "The answer is " + q["answer"] + "."
    show(state, "feedback", message + " " + q["explanation"], q["source"])
    del state["pending"]


def finish(state):
    index = state["topic"]
    if index not in state["completed"]:
        state["completed"].append(index)
    state["topic"] = None
    remaining = [t["index"] for t in state["outline"] if t["index"] not in state["completed"]]
    if remaining:
        enter(state, next((i for i in remaining if i > index), remaining[0]))
    else:
        show(state, "ended", "You've finished all the topics. Your review quiz is ready.")


def ask(state, question):
    if state["phase"] == "final_questions":
        if question.casefold().strip(" .!") in ("no", "none", "no questions", "no more questions", "no thanks"):
            finish(state)
            return
        state["resume"] = remember(state)
    reply = material.answer_question(state, question)
    if reply:
        answer, ref = reply
        recent = (state["recent"] + [[question[:350], answer[:350]]])[-3:]
        state["resume"]["recent"] = recent
    else:
        state["deferred"].append(question)
        answer = "I couldn't support that from this topic. I've saved the question for later."
        ref = state["refs"][0]
    show(state, "reply", answer, ref)


def dispatch(state, event):
    kind = event.type
    if kind not in actions(state):
        raise HTTPException(409, f"Cannot {kind} during {state['phase']}")
    if kind == "continue":
        advance(state)
    elif kind in ("repeat", "go_to_topic"):
        enter(state, event.topic_index, kind == "repeat")
    elif kind == "answer":
        respond(state, event.text)
    elif kind == "skip_question":
        state.pop("pending", None)
        state.pop("adaptive_checkpoint", None)
        samples, _ = lesson_steps(state)
        if state["offset"] == len(samples):
            show(state, "final_questions", "What else would you like to ask before we leave this topic?",
                 samples[-1])
        else:
            explain(state)
    elif kind == "raise_hand":
        i = event.segment_index
        if i >= len(state["speech"]):
            raise HTTPException(422, "Segment index is outside the current speech.")
        state.update(cursor=state["refs"][i]["slide"] - 1, offset=state["offset"] + i,
                     segments=state["segments"] - i,
                     speech=state["speech"][i:], refs=state["refs"][i:])
        state["resume"] = remember(state)
        show(state, "listening", "What's your question?", state["refs"][0])
    elif kind == "question":
        ask(state, event.text)
    elif kind == "finish_topic":
        finish(state)
    elif kind == "summary":
        state["resume"] = remember(state)
        state["summary"] = [dict(heading=t["title"], points=[t["summary"]]) for t in state["outline"]]
        state.update(phase="summary", speech=[t["summary"] for t in state["outline"]],
                     refs=[state["sources"][t["start_slide"] - 1] for t in state["outline"]])
