"""Select an isolated local library for the current Streamlit run or worker."""
import json
from contextvars import ContextVar
from pathlib import Path
from uuid import uuid4

from config.settings import settings

active = ContextVar("study_workspace", default=None)


def root():
    return Path(settings.DATA_DIR) / "study-workspaces"


def previous_deleted():
    # Match the soft-delete behaviour of named workspaces without moving
    # the shared Folio database or any of its source files.
    return root() / f"previous-{settings.DATABASE_BACKEND}.deleted"


def create(name):
    name = name.strip()
    if not name or len(name) > 100:
        raise ValueError("Use a session name between 1 and 100 characters.")
    key = uuid4().hex
    folder = root() / key
    folder.mkdir(parents=True)
    temp = folder / "name.tmp"
    temp.write_text(json.dumps(name), encoding="utf8")
    temp.replace(folder / "name.json")
    return key


def choices():
    return {p.parent.name: json.loads(p.read_text(encoding="utf8"))
            for p in sorted(root().glob("*/name.json"),key=lambda p:p.stat().st_mtime,reverse=True)}


def data_dir():
    key = active.get()
    return root() / key if key else Path(settings.DATA_DIR)


def assets_dir():
    return data_dir() / "assets" if active.get() else Path(settings.ASSETS_DIR)

def chat_db():
    import sqlite3
    db = sqlite3.connect(data_dir() / "conversations.sqlite3", timeout=15)
    db.execute("CREATE TABLE IF NOT EXISTS chats(scope TEXT, name TEXT, messages TEXT, PRIMARY KEY(scope,name))")
    return db


def conversations(doc_id):
    from contextlib import closing
    with closing(chat_db()) as db:
        rows = db.execute("SELECT name,messages FROM chats WHERE scope=? ORDER BY name", (doc_id or "",))
        return {"General": [], **{name: json.loads(messages) for name, messages in rows}}


def update_conversation(doc_id, name, messages, *, append=False, create_only=False):
    from contextlib import closing
    scope = doc_id or ""
    with closing(chat_db()) as db, db:
        db.execute("BEGIN IMMEDIATE")
        db.execute("INSERT OR IGNORE INTO chats VALUES (?,?,?)", (scope, name, "[]"))
        if create_only:
            return
        if append:
            prior, = db.execute("SELECT messages FROM chats WHERE scope=? AND name=?", (scope, name)).fetchone()
            messages = json.loads(prior) + messages
        db.execute("UPDATE chats SET messages=? WHERE scope=? AND name=?", (json.dumps(messages), scope, name))
