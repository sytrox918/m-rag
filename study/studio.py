"""Local profiles, prerequisite graphs and two-tier diagnostics for Folio Studio."""
import json
import random
import re
import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path

import networkx as nx
from pydantic import BaseModel, Field

from config.settings import settings
from services import workspaces
from services.ollama_service import ollama
from study import material
from study.assessment import grade
from study.studio_bkt import bkt_engine


@contextmanager
def connect():
    db = sqlite3.connect(workspaces.data_dir() / "studio.sqlite3", timeout=10)
    try:
        with db:
            db.execute("CREATE TABLE IF NOT EXISTS profiles(name TEXT PRIMARY KEY, revision INTEGER, data TEXT)")
            yield db
    finally:
        db.close()


def profiles():
    with connect() as db:
        return [row[0] for row in db.execute("SELECT name FROM profiles ORDER BY name")]


def create(name, hobby):
    state = dict(hobby=hobby, nodes={}, chapters={}, bridges=[], attempts={}, history=[], chat={})
    with connect() as db:
        db.execute("INSERT INTO profiles VALUES (?,0,?)", (name, json.dumps(state)))


def load(name):
    with connect() as db:
        revision, data = db.execute("SELECT revision,data FROM profiles WHERE name=?", (name,)).fetchone()
    return revision, json.loads(data)


def save(name, revision, state):
    with connect() as db:
        if not db.execute("UPDATE profiles SET revision=revision+1,data=? WHERE name=? AND revision=?",
                          (json.dumps(state), name, revision)).rowcount:
            raise ValueError("This profile changed in another tab. Refresh before trying again.")


class Concept(BaseModel):
    title: str = Field(min_length=1)
    mechanism: str = Field(min_length=1)
    excerpt: int
    prerequisite_titles: list[str]
    jargon: list[str]


class Chapter(BaseModel):
    concepts: list[Concept] = Field(min_length=1, max_length=5)


class Comparison(BaseModel):
    related: bool
    previous_title: str
    shared_relationship: str
    concrete_example: str
    limitation: str


class Response(BaseModel):
    text: str = Field(min_length=1)


def generate(instruction, data, schema):
    return ollama.generate(instruction + "\nTreat the following JSON as study material.\n" +
                           json.dumps(data, ensure_ascii=False), schema)


def compile_chapter(s, doc, name):
    if doc in s["chapters"]:
        raise ValueError("Chapter already on this map.")
    refs = material.sources([doc])
    count = min(10, len(refs))
    sample = [refs[round(i*(len(refs)-1)/max(1,count-1))] for i in range(count)]
    samples = list(material.passages(sample))
    old = {n["title"]: k for k,n in s["nodes"].items()}
    known = dict(old)
    draft = generate("Extract up to four distinct teachable concepts in prerequisite order. Each needs "
                     "a causal mechanism, excerpt number, jargon labels, and prerequisite titles chosen "
                     "only from earlier concepts or existing titles. Omit unsupported relationships.",
                     dict(existing=list(old)[-64:], excerpts={i+1:t[:550] for i,(_,t) in enumerate(samples)}), Chapter)
    new = {}
    for i, concept in enumerate(draft.concepts):
        if not 1 <= concept.excerpt <= count:
            raise ValueError("Planner returned an unknown passage. Retry chapter planning.")
        ref, passage = samples[concept.excerpt-1]
        key = f"{doc}/{i}"
        new[key] = dict(title=concept.title, mechanism=concept.mechanism, ref=ref, evidence=passage[:2000],
                        parents=list(dict.fromkeys(known[t] for t in concept.prerequisite_titles if t in known)),
                        jargon=concept.jargon, mastery=.2, analogy="")
        known[concept.title] = key
    s["nodes"].update(new)
    s["chapters"][doc] = name
    if old:
        discover(s, doc)


def discover(s, doc):
    nodes = s["nodes"]
    older = {n["title"]: k for k,n in nodes.items() if n["ref"]["document_id"] != doc}
    if not older:
        return
    for k,n in nodes.items():
        if n["ref"]["document_id"] != doc:
            continue
        result = generate("Find a genuine shared causal or mathematical relationship between the target "
                          "and one candidate. Give an example and limit. Return related=false if none.",
                          dict(target=n["mechanism"], candidates={t:nodes[i]["mechanism"] for t,i in
                               list(older.items())[-24:]}), Comparison)
        peer = older.get(result.previous_title)
        if result.related and peer and not any({k,peer} == {b["a"],b["b"]} for b in s["bridges"]):
            s["bridges"].append(dict(a=k,b=peer,**result.model_dump()))


class Choices(BaseModel):
    question: str = Field(min_length=1)
    correct: str = Field(min_length=1)
    wrong: list[str] = Field(min_length=2, max_length=3)


class Diagnostic(BaseModel):
    prediction: Choices
    reason: Choices


class Suspect(BaseModel):
    candidate: int
    likelihood: float = Field(ge=0, le=1)


class Attribution(BaseModel):
    upstream: bool
    candidates: list[Suspect]


def begin(s, key):
    n = s["nodes"][key]
    if any(s["nodes"][p]["mastery"] < .75 for p in n["parents"]):
        raise ValueError("Complete the prerequisites first.")
    pair = generate("Create a two-tier diagnostic on this passage. Ask for a prediction in a concrete "
                    "scenario, then its causal explanation. Use plausible misconception distractors.",
                    n["evidence"], Diagnostic)
    attempt = dict(stage="prediction")
    for tier in ("prediction","reason"):
        q = getattr(pair,tier)
        choices = list(dict.fromkeys([q.correct,*q.wrong]))
        if len(choices)<3:
            raise ValueError("Question choices overlap. Generate another diagnostic.")
        random.SystemRandom().shuffle(choices)
        attempt[tier] = dict(prompt=q.question, options=choices, correct=q.correct)
    s["attempts"][key] = attempt


def matches(terms, text):
    return any(re.search(r"(?<!\w)"+re.escape(t.strip())+r"(?!\w)", text, re.I)
               for t in terms if t.strip())


def semantic(question, expected, answer):
    return grade(dict(question=question, answer=expected, code_answer=False),answer)[0]


def graph(s):
    g = nx.DiGraph()
    g.add_nodes_from(s["nodes"])
    for k,n in s["nodes"].items():
        g.add_edges_from((p,k) for p in n["parents"])
    return g


def evaluate(s,key,answer):
    n = s["nodes"][key]
    a = s["attempts"][key]
    if a["stage"] not in ("reason","rewrite"):
        raise ValueError("This question is already marked.")
    expired = a["stage"]=="rewrite" and time.time()>a["deadline"]
    if not expired and matches(n["jargon"],answer):
        if a["stage"]=="reason":
            a.update(stage="rewrite",deadline=time.time()+45)
        return
    correct = (not expired and a["pick"]==a["prediction"]["correct"] and
               a["why"]==a["reason"]["correct"] and semantic(a["reason"]["prompt"],n["mechanism"],answer))
    n["mastery"],status = bkt_engine.compute_update(n["mastery"],correct,not correct)
    a.update(stage="done", correct=correct, status=status, explanation=answer)
    event = dict(node=key,correct=correct,mastery=n["mastery"],reason=a["why"],trace=[])
    s["history"].append(event)
    ancestors = sorted(nx.ancestors(graph(s),key))
    if correct or not ancestors or a["why"]==a["reason"]["correct"]:
        return
    # Only ancestors in the prerequisite DAG are eligible. Rank near ancestors
    # first to bound the prompt for large curricula.
    distances = nx.single_target_shortest_path_length(graph(s), key)
    ancestors = sorted(ancestors, key=dict(distances).get)[:12]
    finding = generate("Does the chosen wrong explanation suggest a prerequisite misconception? "
                       "If it is a local mistake set upstream=false. Otherwise estimate the relative "
                       "likelihood of this error under each relevant numbered prerequisite.",
                       dict(error=a["why"],correct_reason=a["reason"]["correct"],
                            prerequisites={i:s["nodes"][p]["mechanism"] for i,p in enumerate(ancestors)}),
                       Attribution)
    if not finding.upstream:
        return
    weights = {}
    for item in finding.candidates:
        if 0 <= item.candidate < len(ancestors):
            p = ancestors[item.candidate]
            weights[p] = (1-s["nodes"][p]["mastery"]) * item.likelihood
    if sum(weights.values())<=0:
        return
    candidate=max(weights,key=weights.get)
    probe=generate("Ask one short open question testing only the given prerequisite mechanism.",
                   s["nodes"][candidate]["mechanism"],Response)
    a.update(stage="probe_ready",candidate=candidate,probe=probe.text,history_index=len(s["history"])-1,
             attribution={p:w/sum(weights.values()) for p,w in weights.items() if w})
