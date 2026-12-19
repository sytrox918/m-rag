from typing import List, Dict, Any

class GroundingChecker:
    def check(self, evidence_pack: List[Dict[str, Any]]) -> str:
        if not evidence_pack:
            return "INSUFFICIENT"
            
        top_score = evidence_pack[0].get('score', 0)
        
        # Thresholds calibrated for bge-reranker-v2-m3 cross-encoder logits.
        # Raw logit ranges: strong match > 1.0, moderate > -1.0, weak < -1.0
        if top_score > 1.0:
            return "FULL"
        elif top_score > -1.0:
            return "PARTIAL"
        else:
            return "INSUFFICIENT"

grounding_checker = GroundingChecker()

