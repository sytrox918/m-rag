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
