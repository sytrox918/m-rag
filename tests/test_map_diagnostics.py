import unittest
from unittest.mock import patch

from study import diagnostics as d, lecture
from api import owlery


class MapDiagnostics(unittest.TestCase):
    def setUp(self):
        self.nodes = {k:dict(title=k, mastery=.9, parents=parents, evidence="Stored bits take more space.",
                             mechanism="Storing more bits takes more space.",ref=dict(unit_id=k))
                      for k,parents in [("base",[]),("middle",["base"]),("topic",["middle"]),("unrelated",[])]}
        self.plan = dict(events=[], activity=None)
        self.pair = d.Pair(
                           mechanism="More digits per value", jargon=["precision"],
                           actions=["store","keep"], effects=["space","size"],
                           mistakes=[d.Mistake(choice=x, correction="Check storage", prerequisite=2,
                                               quote="Invented") for x in ["No change","Less data","Always faster"]])

    def start(self, key="topic"):
        prediction = d.item("What happens?", "More space", ["Less", "Same", "None"])
        with patch.object(d.ollama,"generate", return_value=self.pair), patch.object(d.assessment,"practice_choice",return_value=prediction):
            d.begin(self.plan,self.nodes,key)
        self.answer("More space")
        return self.plan["activity"]

    def answer(self, value, now=100):
        d.advance(self.plan,self.nodes,value,now)

    def probe(self):
        a=self.start()
        with patch.object(d.assessment,"practice_choice", return_value=dict(question="Why?",answer="A",options=list("ABCD"))):
            self.answer("Less data")
        self.assertEqual(a["deadline"],130)
        self.assertEqual(a["finding"]["path"],["topic","middle","base"])
        self.assertEqual(a["finding"]["quote"],self.nodes["topic"]["evidence"])
        self.assertNotIn("answer",d.public(a)["exercise"])
        return a

    def test_probe_failure_repair_and_return(self):
        a=self.probe()
        self.answer("B")
        self.assertEqual(a["repair"],"base")
        self.assertEqual(self.plan["events"][0][:2],["base","missed"])
        self.nodes["base"]["fragile"]=True
        with self.assertRaises(ValueError):
            d.begin(self.plan,self.nodes,"topic",True)
        b=self.start("base")
        self.answer("More digits per value")
        self.answer("When we store extra bits we need more space")
        self.assertEqual(b["returnTo"],"topic")
        self.assertEqual(self.plan["findings"]["topic"]["result"], "Foundation repaired")
        self.assertEqual(self.plan["misconceptions"]["topic"][0]["choice"],"Less data")
        self.assertFalse(self.plan["repairs"])

    def test_slip_preserves_upstream_mastery(self):
        a=self.probe()
        self.answer("A")
        self.assertEqual(a["result"],"Isolated slip")
        self.assertEqual([e[0] for e in self.plan["events"]],["topic"])

    def test_timeout_is_not_treated_as_evidence_of_a_broken_prerequisite(self):
        a=self.probe()
        self.answer("A",131)
        self.assertEqual(a["result"],"Probe timed out")
        self.assertEqual(len(self.plan["events"]),1)

    def test_plain_language_sprint_enforces_original_deadline(self):
        a=self.start()
        self.assertNotIn("mistakes",d.public(a))
        self.answer("More digits per value")
        self.assertEqual(a["deadline"],145)
        self.answer("When I store more precision I need space",120)
        self.assertIn("precision",a["retryHint"])
        self.assertFalse(self.plan["events"])
        self.answer("When I store more digits I need space",146)
        self.assertFalse(a["correct"])

    def test_pdf_maps_automatically_with_trace_and_review_state(self):
        ref=dict(unit_id="p", document_id="book", source_type="pdf",source_page=1)
        node=dict(self.nodes["base"], ref=ref)
        plan=dict(events=[["p","missed",2]],repairs={"base":{"target":"topic"}})
        with patch.object(lecture,"prepare",return_value=dict(status="ready",nodes={"base":node})) as prepare:
            graph,_,_=lecture.project([ref], dict(nodes={},history=[],bridges=[]), plan)
            prepare.assert_called_once_with([ref])
        self.assertTrue(graph["nodes"]["base"]["fragile"])
        self.assertLessEqual(graph["nodes"]["base"]["mastery"],.4)

    def test_quick_quiz_wrong_answer_completes_without_another_generation(self):
        self.plan["activity"]=dict(stage="question", ref={"unit_id":"abc"},
                     exercise=dict(question="Which?",options=list("ABCD"),answer="A",explanation="Because"))
        with patch.object(owlery.coach,"load",return_value=(1,self.plan)),patch.object(owlery.coach,"save"),patch.object(owlery.studio,"profiles",return_value=[]):
            result=owlery.run(dict(op="check",answer="B",revision=1))
        self.assertEqual(result["stage"],"complete")
        self.assertFalse(result["correct"])
        self.assertEqual(result["exercise"]["answer"],"A")
        self.assertEqual(self.plan["events"][0][:2],["abc","missed"])


    def test_placeholder_cannot_be_scored_or_generated(self):
        a=self.start()
        a["prediction"]["options"][0]="Correct"
        self.assertTrue(d.public(a)["needsReplacement"])
        with self.assertRaises(ValueError):
            self.answer(a["reason"]["answer"])
        self.assertEqual(self.plan["events"],[])
        with self.assertRaises(ValueError):
            d.item("What happens?", "Correct", ["More", "Less", "Neither"])
