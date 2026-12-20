class CitationValidator:
    def validate(self, claims, evidence_docs):
        locations = {"pdf": "page", "pptx": "slide", "video": "start_time"}
        valid = set()
        for doc in evidence_docs:
            meta = doc.metadata
            field = locations.get(meta.get("source_type"))
            if field and meta.get(field) is not None and meta[field] >= (0 if field == "start_time" else 1):
                valid.add(meta["evidence_id"])
        checked = []
        for claim in claims:
            ids = list(dict.fromkeys(eid for eid in claim["evidence_ids"] if eid in valid))
            if ids:
                checked.append({**claim, "evidence_ids": ids})
        return checked


citation_validator = CitationValidator()
