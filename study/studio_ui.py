"""Streamlit workspace for prerequisite maps and diagnostic practice."""
import sqlite3
import time
from uuid import uuid4
from pathlib import Path

import altair as alt
import networkx as nx
import streamlit as st

from services import library_service
from services.jobs import jobs
from study import studio as engine


def canvas(s, active):
    nodes = s["nodes"]
    graph = engine.graph(s)
    traces = {tuple(edge) for event in s["history"] for edge in zip(event["trace"],event["trace"][1:])}
    points = []
    for depth,layer in enumerate(nx.topological_generations(graph)):
        for row,key in enumerate(layer):
            n=nodes[key]
            points.append(dict(key=key,title=n["title"],chapter=s["chapters"][n["ref"]["document_id"]],
                               mastery=n["mastery"],x=depth,y=row-(len(layer)-1)/2))
    anchor="hobby_anchor"
    points.append(dict(key=anchor,title=s["hobby"],chapter="Hobby anchor",mastery=None,x=-1,y=0))
    coords={p["key"]:p for p in points}
    links=[]
    for a,b,kind in [*( (a,b,"Prerequisite") for a,b in graph.edges ),
                     *((v["a"],v["b"],"Analogy") for v in s["bridges"]),
                     *((anchor,k,"Analogy") for k in nodes if not nodes[k]["parents"])]:
        links.append(dict(x=coords[a]["x"],y=coords[a]["y"],x2=coords[b]["x"],y2=coords[b]["y"],
                          kind="Review trail" if (b,a) in traces else kind))
    x=alt.X("x:Q",axis=None,scale=alt.Scale(zero=False,padding=70))
    y=alt.Y("y:Q",axis=None,scale=alt.Scale(zero=False,padding=30))
    lines=alt.Chart(alt.Data(values=links)).mark_rule().encode(x=x,y=y,x2="x2:Q",y2="y2:Q",
                      strokeDash="kind:N",color=alt.Color("kind:N",scale=alt.Scale(
                          domain=["Prerequisite","Analogy","Review trail"],range=["#999","#4597ae","#c14642"])))
    pick=alt.selection_point(name="concept_pick",fields=["key"],on="click")
    base=alt.Chart(alt.Data(values=points)).encode(x=x,y=y)
    dots=base.mark_circle(size=240).encode(color="chapter:N",tooltip=["title:N","chapter:N","mastery:Q"]).add_params(pick)
    chart=(lines+dots+base.mark_text(dy=-14,limit=130).encode(text="title:N")).properties(height=max(220,len(points)*17)).interactive()
    selection=st.altair_chart(chart,on_select="rerun",key="quest_map_"+active)
    picked=selection.selection.get("concept_pick",[])
    return picked[0]["key"] if picked and picked[0]["key"] in nodes else None


def diagnostic(s,key,commit):
    n=s["nodes"][key]
    a=s["attempts"].get(key)
    if not a or a["stage"]=="done":
        if a:
            st.write("Correct" if a["correct"] else "Review the mechanism")
            st.write(a["reason"]["correct"])
        if st.button("Practice this concept"):
            engine.begin(s,key)
            commit()
        return
    stage=a["stage"]
    if stage=="prediction":
        q=a["prediction"]
        pick=st.radio(q["prompt"],q["options"],index=None)
        if st.button("Lock prediction",disabled=pick is None):
            a.update(stage="reason",pick=pick)
            commit()
    elif stage in ("reason","rewrite"):
        q=a["reason"]
        if stage=="reason":
            why=st.radio(q["prompt"],q["options"],index=None)
        else:
            why=a["why"]
            st.warning("Explain the mechanism using everyday action words. Avoid: "+", ".join(n["jargon"]))
            countdown(a["deadline"])
        answer=st.text_area("Explain in your own words",key=key+stage,max_chars=1600)
        if st.button("Check explanation",disabled=not (why and answer.strip()) and stage!="rewrite"):
            a["why"]=why
            engine.evaluate(s,key,answer)
            commit()
    elif stage=="probe_ready":
        st.write("A prerequisite may explain this mistake. Take a 15-second check.")
        if st.button("Start prerequisite check"):
            a.update(stage="probe",deadline=time.time()+15)
            commit()
    elif stage=="probe":
        countdown(a["deadline"])
        answer=st.text_input(a["probe"])
        if st.button("Finish check"):
            parent=a["candidate"]
            expired=time.time()>a["deadline"]
            correct=not expired and engine.semantic(a["probe"],s["nodes"][parent]["mechanism"],answer)
            event=s["history"][a["history_index"]]
            event.update(attribution=a["attribution"],probe_result="Timed out" if expired else
                         "Prerequisite understood" if correct else "Review prerequisite")
            if not correct and not expired:
                event["trace"]=list(reversed(nx.shortest_path(engine.graph(s),parent,key)))
            a["stage"]="done"
            commit()


@st.fragment(run_every="1s")
def countdown(deadline):
    remaining=max(0,int(deadline-time.time()))
    st.caption(f"{remaining} seconds left" if remaining else "Time is up. Submit to see your review.")


def render():
    st.title("Concept studio")
    from services import workspaces
    profile_names=engine.profiles()
    if not profile_names and workspaces.active.get():
        try:
            engine.create("My progress","Everyday life")
        except sqlite3.IntegrityError:
            pass
        profile_names=engine.profiles()
    new_profile=st.session_state.pop("open_studio_profile",None)
    if new_profile in profile_names:
        st.session_state.studio_profile=new_profile
    profile=st.selectbox("Learner",profile_names,index=0 if profile_names else None,key="studio_profile")
    with st.expander("Create learner",expanded=not profile_names):
        name=st.text_input("Name",max_chars=80)
        hobby=st.text_input("An interest to use for analogies",max_chars=120)
        if st.button("Create profile",disabled=not(name.strip() and hobby.strip())):
            if name.strip() in profile_names:
                st.warning("That learner already exists.")
            else:
                engine.create(name.strip(),hobby.strip())
                st.session_state.open_studio_profile=name.strip()
                st.rerun()
        if st.button("Start guest session"):
            guest="Guest "+uuid4().hex[:8]
            engine.create(guest,hobby.strip() or "Cooking")
            st.session_state.open_studio_profile=guest
            st.rerun()
    if not profile:
        return
    revision,s=engine.load(profile)
    def commit():
        engine.save(profile,revision,s)
        st.rerun()
    docs=library_service.library()
    with st.expander("Curriculum and preferences",expanded=not s["chapters"]):
        hobby=st.text_input("Hobby anchor",value=s["hobby"],key="hobby_"+profile)
        if st.button("Update analogies",disabled=not hobby.strip()):
            s["hobby"]=hobby.strip()
            for n in s["nodes"].values():
                n["analogy"]=""
            commit()
        pdf=st.file_uploader("Upload chapter PDF",type="pdf")
        examples=sorted(Path(__file__).with_name("studio_samples").glob("*.pdf"))
        sample=st.selectbox("Sample chapter",examples,format_func=lambda p:p.stem.replace("_"," "))
        if st.button("Import PDF",disabled=not pdf):
            pdf.seek(0)
            st.info("Library import: "+jobs.submit("pdf",pdf.name,pdf)["status"])
        if st.button("Import sample chapter"):
            with sample.open("rb") as f:
                st.info("Library import: "+jobs.submit("pdf",sample.name,f)["status"])
        st.button("Refresh indexed chapters")
        doc=st.selectbox("Indexed chapter",[d for d in docs if d not in s["chapters"]],format_func=docs.get)
        if st.button("Add chapter to map",disabled=not doc):
            with st.spinner("Reading passages and finding prerequisites…"):
                engine.compile_chapter(s,doc,docs[doc])
                commit()
        if st.checkbox("Clear this learner's map and practice history",key="confirm_"+profile) and st.button("Confirm reset"):
            s.update(nodes={},chapters={},bridges=[],attempts={},history=[],chat={})
            commit()
    if not s["nodes"]:
        return
    with st.expander("Syllabus"):
        for doc_id,title in s["chapters"].items():
            st.markdown(f"**{title}**")
            for node in s["nodes"].values():
                if node["ref"]["document_id"] == doc_id:
                    st.write(node["title"],"·",f"{node['mastery']:.0%}")
    clicked=canvas(s,profile)
    selection="studio_node_"+profile
    if clicked and st.session_state.get(selection+"_click")!=clicked:
        st.session_state[selection]=clicked
        st.session_state[selection+"_click"]=clicked
    nodes=s["nodes"]
    unlocked = [k for k,n in nodes.items() if all(nodes[parent]["mastery"] >= .75 for parent in n["parents"])]
    weak = [e["trace"][-1] for e in reversed(s["history"]) if e.get("trace")]
    target = next((k for k in weak if k in unlocked and nodes[k]["mastery"] < .75), None)
    if target is None and unlocked:
        target = min(unlocked, key=lambda k: nodes[k]["mastery"])
    if target and nodes[target]["mastery"] < .75:
        st.button("Review next: " + nodes[target]["title"], on_click=st.session_state.update,
                  args=({selection: target},), help="Prioritizes a traced prerequisite, then the lowest estimated mastery.")
    key=st.selectbox("Inspect concept",nodes.keys(),format_func=lambda k:nodes[k]["title"],key=selection)
    n=nodes[key]
    detail,practice,chat,history=st.tabs(["Concept","Diagnostic","Socratic tutor","Progress"])
    with detail:
        st.write(n["mechanism"])
        st.progress(n["mastery"],text=f"Estimated mastery {n['mastery']:.0%}")
        ref=n["ref"]
        st.caption(ref["source_name"]+" · "+(f"Page / slide {ref['source_page']}" if ref["source_page"] else f"{ref['start_seconds'] or 0:.0f} s"))
        with st.expander("Source passage"):
            st.write(n["evidence"])
        if n["analogy"]:
            st.write(n["analogy"])
        elif st.button("Explain through "+s["hobby"]):
            n["analogy"]=engine.generate("Explain through the learner's hobby. Map the causal relationships "
                    "and identify where the analogy breaks.",[s["hobby"],n["mechanism"]],engine.Response).text
            commit()
        for b in s["bridges"]:
            if key in (b["a"],b["b"]):
                with st.expander("Connection to "+nodes[b["b"] if b["a"]==key else b["a"]]["title"]):
                    st.write(b["shared_relationship"],b["concrete_example"],b["limitation"])
        if len(s["chapters"])>1 and st.button("Discover chapter connections"):
            engine.discover(s,ref["document_id"])
            commit()
    with practice:
        missing=[nodes[p]["title"] for p in n["parents"] if nodes[p]["mastery"]<.75]
        if missing:
            st.info("Practice first: "+", ".join(missing))
        else:
            diagnostic(s,key,commit)
    with chat:
        thread=s["chat"].setdefault(key,[])
        for role,message in thread:
            st.chat_message(role).write(message)
        prompt=st.chat_input("Ask about this concept",max_chars=800)
        if prompt:
            _,matches=library_service.passages(ref["document_id"],prompt,limit=3)
            sources=[(ref["source_name"],n["evidence"])]
            sources.extend((library_service.location(unit), unit.text or unit.visual_description or "")
                           for unit in matches)
            reply=engine.generate("Tutor from the provided source. Guide with questions and acknowledge "
                     "missing evidence. Cite numbered passages in square brackets for factual claims.",
                     dict(passages={i:t[:1000] for i,(_,t) in enumerate(sources,1)},
                          history=thread[-6:],question=prompt),engine.Response)
            citations=" · ".join(f"[{i}] {label}" for i,(label,_) in enumerate(sources,1)
                                 if f"[{i}]" in reply.text)
            thread.extend([["user",prompt],["assistant",reply.text+("\n\n"+citations if citations else "")]])
            commit()
        st.caption("Source: "+ref["source_name"])
    with history:
        for event in reversed(s["history"]):
            st.write(nodes[event["node"]]["title"],"·",f"{event['mastery']:.0%} estimated mastery")
            if event.get("probe_result"):
                st.caption(event["probe_result"])
                st.write({nodes[p]["title"]:f"{w:.0%}" for p,w in event["attribution"].items()})
            if event["trace"]:
                st.write(" → ".join(nodes[p]["title"] for p in event["trace"]))
        if not s["history"]:
            st.caption("Complete a diagnostic to see progress.")


def studio():
    try:
        render()
    except Exception as exc:
        st.error(f"Studio could not complete that action. {exc}")
