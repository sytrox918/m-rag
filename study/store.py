"""Atomic per-session snapshots. Model calls run outside database transactions."""
from contextlib import contextmanager
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import delete, select, update

from storage.postgres import StudySession, SessionLocal


def create(document_ids, environment):
    state = dict(session_id=uuid4().hex, document_ids=document_ids, environment=environment,
                 phase="preparing", revision=0, quiz=None, history=[], weak=[], deferred=[],
                 outline=[], sources=[], completed=[], started=[], bookmarks={}, topic=None,
                 cursor=0, speech=[], refs=[], recent=[], repeat=False)
    with SessionLocal.begin() as db:
        db.add(StudySession(id=state["session_id"], revision=0, data=state))
    return state


def read(key):
    with SessionLocal() as db:
        state = db.scalar(select(StudySession.data).where(StudySession.id == key))
    if state is None:
        raise HTTPException(404, "Unknown lesson")
    return state


def sessions():
    with SessionLocal() as db:
        rows = db.execute(select(StudySession.created_at, StudySession.data)
                          .order_by(StudySession.created_at.desc()).execution_options(yield_per=4))
        return [dict(session_id=s["session_id"], created_at=created, phase=s["phase"],
                     environment=s["environment"], document_ids=s["document_ids"],
                     completed=len(s["completed"]), topics=len(s["outline"]))
                for created, s in rows]


def remove(key):
    with SessionLocal.begin() as db:
        if not db.execute(delete(StudySession).where(StudySession.id == key)).rowcount:
            raise HTTPException(404, "Unknown lesson")


@contextmanager
def edit(key, revision=None):
    state = read(key)
    current = state["revision"]
    if revision is not None and revision != current:
        raise HTTPException(409, "Stale revision. Fetch the current session.")
    yield state
    state["revision"] = current + 1
    with SessionLocal.begin() as db:
        result = db.execute(update(StudySession).where(
            StudySession.id == key, StudySession.revision == current
        ).values(data=state, revision=current + 1))
        if not result.rowcount:
            raise HTTPException(409, "Session changed during this operation. Reload it.")
