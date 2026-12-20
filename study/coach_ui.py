"""Session planner, source coverage and daily review."""
from datetime import date, timedelta
import time

import streamlit as st

from services import library_service, previews
from study import coach, media


def location(r):
    if r["source_page"] is not None:
        where=("Slide" if r["source_type"]=="ppt" else "Page")+f" {r['source_page']}"
    else:
        seconds=int(r["start_seconds"] or 0)
        where=f"{seconds//60}:{seconds%60:02}"
    return f"{r['source_name']} / {where} / passage {r['slide']}"


def display_source(r):
    if r["source_page"] is not None:
        if st.toggle("Show original page or slide",key="coach_visual_"+r["unit_id"]):
            ref=dict(r,source_index=0)
            path=media.visual_path(dict(document_ids=[r["document_id"]],sources=[ref]),0)
            st.image(previews.pdf_page(path,r["source_page"]))
    elif st.toggle("Play source excerpt",key="coach_clip_"+r["unit_id"]):
        path=previews.original(r["document_id"])
        if path:
            kind,clip=previews.recording_clip(path,r["start_seconds"] or 0)
            if kind=="video":
                st.video(clip)
            else:
                st.audio(clip,format="audio/mpeg")


def render():
    st.title("Study planner")
    docs=library_service.library()
    if not docs:
        st.info("Add materials in Library. Once indexing finishes, choose what your plan should cover.")
        return
    rev,plan=coach.load()
    def commit():
        coach.save(rev,plan)
        st.rerun()
    with st.expander("Goal and assigned material",expanded=not plan["scope"]):
        goal=st.text_input("What are you preparing for?",value=plan["goal"],max_chars=400)
        exam=st.date_input("Exam date (optional)",value=date.fromisoformat(plan["exam"]) if plan["exam"] else None)
        mins=st.slider("Minutes available per day",5,90,plan["minutes"],step=5)
        picked=st.multiselect("Assigned sources",list(docs),default=[d for d in plan["scope"] if d in docs]
                              if plan["scope"] else list(docs),format_func=docs.get)
        scope={}
        for d in picked:
            bounds=plan["scope"].get(d,[None,None])
            raw=st.text_input(f"Range for {docs[d]}",value="" if bounds[0] is None else f"{bounds[0]}-{bounds[1]}",
                              help="Use pages or slides, or minutes for recordings. Leave blank for the entire source.",
                              key="coach_range_"+d)
            scope[d]=raw
        if st.button("Save study plan",disabled=not picked):
            import re
            parsed={}
            for d,raw in scope.items():
                match=re.fullmatch(r"\s*(\d+)\s*(?:-\s*(\d+))?\s*",raw)
                if raw.strip() and not match:
                    raise ValueError(f"Use a range such as 3-12 for {docs[d]}.")
                bounds=[int(match[1]),int(match[2] or match[1])] if match else [None,None]
                if match and bounds[0]>bounds[1]:
                    raise ValueError("The end of a range must follow the start.")
                parsed[d]=bounds
            refs=coach.assigned(parsed)
            if set(parsed)!={r["document_id"] for r in refs}:
                raise ValueError("At least one range contains no indexed passages. Check its boundaries.")
            if plan["activity"] and plan["activity"]["ref"]["unit_id"] not in {r["unit_id"] for r in refs}:
                plan["activity"]=None
            plan.update(scope=parsed,goal=goal.strip(),minutes=mins,exam=exam.isoformat() if exam else None)
            commit()
    if not plan["scope"]:
        return
    refs=coach.assigned(plan["scope"])
    stats=coach.history(plan)
    counts=[len(refs),sum(stats[r["unit_id"]]["taught"] for r in refs),
            sum(bool(stats[r["unit_id"]]["tests"]) for r in refs),
            sum(bool(stats[r["unit_id"]]["correct"]) for r in refs)]
    for col,label,n in zip(st.columns(4),["Assigned","Taught","Tested","Recalled correctly"],counts):
        col.metric(label,n)
    with st.expander("Explore assigned passages"):
        status=st.selectbox("Coverage filter",["All","Still to teach","Untested","Last attempt missed"])
        choices=[r for r in refs if status=="All" or
                 status=="Still to teach" and not stats[r["unit_id"]]["taught"] or
                 status=="Untested" and not stats[r["unit_id"]]["tests"] or
                 status=="Last attempt missed" and stats[r["unit_id"]]["outcome"]=="missed"]
        if choices:
            target=st.selectbox("Passage",choices,format_func=location)
            if st.button("Study this passage",disabled=bool(plan["activity"])):
                coach.start(plan,target,"Assigned passage still uncovered" if not stats[target["unit_id"]]["taught"]
                            else "Selected for practice")
                commit()
        else:
            st.caption("No matching passages.")
    a=plan["activity"]
    if not a:
        st.subheader("Review queue")
        items=coach.queue(plan,refs,stats)
        if not items:
            st.info("Nothing is due in this plan today. You can still choose a passage above.")
            return
        for r,reason in items:
            st.caption(location(r)+" · "+reason)
        selected=st.selectbox("Next activity",range(len(items)),format_func=lambda i:location(items[i][0]))
        ref,reason=items[selected]
        if st.button("Start activity",type="primary"):
            with st.spinner("Preparing this passage…"):
                coach.start(plan,ref,reason)
            commit()
        if st.button("Replace in today's queue"):
            plan["skipped"][ref["unit_id"]]=time.mktime((date.today()+timedelta(days=1)).timetuple())
            commit()
        return

    st.subheader(location(a["ref"]))
    st.caption(a["reason"])
    stage=a["stage"]
    if stage=="teaching":
        st.write(a["method"].capitalize())
        st.write(a["explanation"])
        if st.toggle("Read explanation aloud",key="coach_narration"):
            speech_key=(a["ref"]["unit_id"],a["explanation"])
            if st.session_state.get("coach_voice_key")!=speech_key:
                st.session_state.coach_voice=media.synthesize(a["explanation"],1.0)
                st.session_state.coach_voice_key=speech_key
            st.audio(st.session_state.coach_voice,format="audio/wav")
    with st.expander("Source material",expanded=stage=="teaching"):
        st.write(a["text"])
        display_source(a["ref"])
    if stage=="teaching" and a.get("related"):
        with st.expander("Related source: "+location(a["related"]),expanded=True):
            st.write(a["related_text"])
            display_source(a["related"])
    if stage=="teaching" and st.button("Check my recall",type="primary"):
        coach.advance(plan,"ask")
        commit()
    if stage in ("question","probe"):
        question=a["exercise"]["question"] if stage=="question" else a["probe"]["question"]
        if stage=="probe":
            st.info("Let's narrow down what was difficult before trying another example.")
        with st.form("response_"+str(rev)):
            st.write(question)
            answer=st.text_area("Your answer",max_chars=1600)
            submit=st.form_submit_button("Check answer",type="primary")
        if submit and answer.strip():
            coach.advance(plan,"decide" if stage=="question" else "teach",answer.strip())
            commit()
    if stage=="complete":
        st.success("Correct. Your recall result is saved.")
        st.write(a["exercise"]["explanation"])
        if st.button("Back to review queue"):
            plan["activity"]=None
            commit()
    elif st.button("Skip until tomorrow"):
        plan["skipped"][a["ref"]["unit_id"]]=time.mktime((date.today()+timedelta(days=1)).timetuple())
        plan["activity"]=None
        commit()


def planner():
    try:
        render()
    except Exception as exc:
        st.error(f"Could not complete this step. {exc}")
