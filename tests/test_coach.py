import time
import unittest
from collections import defaultdict
from unittest.mock import patch
from datetime import date, timedelta

from study import coach


class CoachScheduling(unittest.TestCase):
    def test_misses_due_dates_skips_and_daily_budget(self):
        now=time.time()
        plan=dict(minutes=20,exam=None,scope={},goal="",events=[],skipped={})
        refs=[dict(unit_id=str(i),slide=i) for i in range(5)]
        stats=defaultdict(lambda:dict(taught=False,tests=0,correct=0,streak=0,last=0,outcome=None))
        stats["1"].update(taught=True)
        stats["2"].update(tests=1,outcome="missed",last=now)
        stats["3"].update(tests=3,outcome="correct",streak=3,last=now-86401)
        ids=lambda:[r["unit_id"] for r,_ in coach.queue(plan,refs,stats,now)]
        self.assertEqual(ids(),["2","1","0","4"])
        plan["exam"]=(date.today()+timedelta(days=1)).isoformat()
        self.assertEqual(ids(),["2","3","1","0","4"])
        plan["skipped"]["2"]=now+100
        self.assertEqual(ids()[0],"3")
        plan.update(minutes=5,events=[["3","correct",now]])
        self.assertEqual(ids(),[])

    def test_scope_uses_real_pages_and_recording_intervals(self):
        refs=[dict(document_id="doc",source_page=4),dict(document_id="doc",source_page=6),
              dict(document_id="vid",source_page=None,start_seconds=100,end_seconds=135)]
        with patch.object(coach.material,"sources",return_value=refs):
            self.assertEqual(coach.assigned({"doc":[5,8],"vid":[2,4]}),refs[1:])

    def test_rejected_transition_preserves_pending_question(self):
        plan=dict(activity=dict(stage="question"))
        with self.assertRaises(ValueError):
            coach.advance(plan,"teach")
        self.assertEqual(plan["activity"]["stage"],"question")

    def test_reset_restores_daily_budget_and_only_clears_target_history(self):
        now = time.time()
        plan = dict(minutes=8, exam=None, scope={}, goal="", skipped={},
                    events=[["a", "correct", now], ["b", "correct", now], ["a", "reset", now]])
        with patch.object(coach, "SessionLocal") as db:
            db.return_value.__enter__.return_value.execute.return_value = []
            stats = coach.history(plan)
        self.assertNotIn("a", stats)
        self.assertEqual(stats["b"]["correct"], 1)
        self.assertEqual(coach.completed_today(plan, date.today()), 1)
        refs = [dict(unit_id=k, slide=i) for i,k in enumerate("abcd")]
        self.assertEqual(len(coach.queue(plan, refs, stats, now)), 1)
        self.assertEqual(len(coach.queue(plan, refs, stats, now, uncapped=True)), 3)

    def test_session_performance_uses_assigned_recall_and_due_intervals(self):
        now = time.time()
        stats = dict(a=dict(tests=2,correct=1,streak=1,last=now-86401),
                     b=dict(tests=2,correct=2,streak=2,last=now-86401),
                     other=dict(tests=1,correct=0,streak=0,last=0))
        refs = [dict(unit_id=k) for k in "abc"]
        self.assertEqual(coach.performance(dict(exam=None), refs, stats),
                         dict(tests=4,accuracy=.75,overdue=1))

    def test_practice_mcq_marks_exactly_without_inference_and_hides_key(self):
        from api.owlery import public_activity
        q = coach.assessment.Choice(question="Which outcome?",answer="A",distractors=["B","C","D"],
                                    hint="Read the example",explanation="It follows from the source")
        with patch.object(coach.ollama, "generate",return_value=q) as generate:
            a = coach.ask(dict(activity=dict(mcq=True,text="Study passage",ref={})))["activity"]
            public = public_activity(a)["exercise"]
            self.assertEqual(set(public["options"]), set("ABCD"))
            self.assertEqual(set(public), {"question", "options"})
            for choice in "ABCD":
                result = coach.decide(dict(activity=a,answer=choice))
                self.assertEqual(result["event"],"correct" if choice=="A" else "missed")
            generate.assert_called_once()

    def test_duplicate_choices_are_rejected(self):
        with self.assertRaises(ValueError):
            coach.assessment.prepare_choices({"answer":"Gravity"},["gravity.","Mass","Time"])

    def test_repeated_mcqs_get_specific_feedback_and_an_excerpt_question(self):
        assessment = coach.assessment
        text = "Concept: Checkpointing\nLecture transcript: Checkpointing trades extra computation for lower memory usage."
        repeated = assessment.Choice(question="What changes?", answer="Memory", distractors=["Time","Power","Size"],
                                     hint="Review the tradeoff", explanation="Less memory")
        with patch.object(coach.ollama, "generate", return_value=repeated) as generate:
            q = assessment.practice_choice("Test this concept", ["WHAT changes!"], evidence=text)
            prompts = [call.args[0] for call in generate.call_args_list]
            self.assertEqual(len(set(prompts)), 3)
            self.assertIn("already asked", prompts[1])
            self.assertEqual(q["answer"], "Checkpointing")
            self.assertEqual(len(set(q["options"])), 4)
            self.assertIn(q["question"].split("\n")[1].replace("_____", q["answer"]), text)
            other = assessment.practice_choice("Test this concept", ["What changes?", q["question"]], evidence=text)
            self.assertNotEqual(q["question"], other["question"])

    def test_duplicate_distractors_do_not_block_a_missed_question(self):
        duplicate = coach.assessment.Choice(question="What changes?",answer="Memory",
                      distractors=[" memory. ","Memory","Time"],hint="Look again",explanation="Less memory")
        a = dict(mcq=True, ref=dict(source_type="video"), exercise=dict(question="How?", answer="Checkpointing"),
                 last_answer="Time", text="Checkpointing trades extra computation for lower memory usage.")
        with patch.object(coach.ollama,"generate",return_value=duplicate) as generate:
            probe = coach.diagnose(dict(activity=a))["activity"]["probe"]
            self.assertIn("overlapped", generate.call_args_list[1].args[0])
            self.assertEqual(len(set(probe["options"])), 4)
            self.assertIn(probe["expected"],probe["options"])
            self.assertIn(probe["expected"],a["text"])

    def test_malformed_generation_uses_evidence_without_prompt_words(self):
        text = "Gradients flow backward through multiple network layers."
        with patch.object(coach.ollama,"generate",side_effect=coach.assessment.InvalidOutput("invalid")):
            q=coach.assessment.practice_choice("Private instructions",evidence=text)
            self.assertTrue(all(option in text for option in q["options"]))
            self.assertTrue(coach.assessment.grade(q,q["answer"])[0])

    def test_diagnostic_skips_a_reworded_copy(self):
        assessment = coach.assessment
        original = "What occurs when checkpointing is applied during forward propagation?"
        copy = assessment.Choice(question="What happens if checkpointing is applied during forward propagation?",
                                 answer="A", distractors=["B","C","D"], hint="Hint", explanation="Explanation")
        fresh = copy.model_copy(update={"question": "Why are intermediate activations saved?"})
        with patch.object(coach.ollama, "generate", side_effect=[copy, fresh]):
            q = assessment.practice_choice("Test the prerequisite", [original])
            self.assertEqual(q["question"], fresh.question)
