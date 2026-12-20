"""Bounded enrichment with restartable on-disk checkpoints and atomic publication."""
import gzip
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import uuid4

from ingestion.common.content_units import ParsedDocument
from services.embedding_service import embedding_service
from services.ollama_service import InferenceError, InvalidOutput
from storage.vector_store import vector_store
from storage.postgres import initialize


def read_batch(path):
    with gzip.open(path, "rb") as stream:
        return ParsedDocument.model_validate_json(stream.read())


def parser_for(kind):
    if kind == "pdf":
        from ingestion.pdf.parser import PDFParser
        return PDFParser()
    if kind == "pptx":
        from ingestion.pptx.parser import PPTXParser
        return PPTXParser()
    from ingestion.video.parser import VideoParser
    return VideoParser()


class IngestionService:
    def ingest_pdf(self, file_path, *, display_name=None):
        return self.direct("pdf", file_path, display_name)

    def ingest_pptx(self, file_path, *, display_name=None):
        return self.direct("pptx", file_path, display_name)

    def ingest_video(self, url):
        return self.direct("video", url, None)

    def direct(self, kind, path, name):
        initialize()
        with TemporaryDirectory() as temp:
            return self.process(kind, path, name or Path(path).name, uuid4().hex, Path(temp))

    def enrich(self, parsed, detailed):
        from services.vlm_service import vlm_service
        from services.metadata_service import metadata_service
        warnings = []
        descriptions = {}
        for asset in parsed.assets:
            try:
                descriptions[asset.id] = vlm_service.describe_image(asset.file_path)
            except InvalidOutput as exc:
                # Retain the image and its location for Enrich. An isolated
                # malformed response must not block all subsequent pages.
                warnings.append(str(exc))
            except InferenceError as exc:
                if not any((u.text or "").strip() for u in parsed.units):
                    raise
                warnings.append(str(exc))
        for unit in parsed.units:
            unit.visual_description = "\n".join(descriptions[a] for a in unit.asset_ids if a in descriptions)
            unit.searchable_text = unit.build_searchable_text()
        if detailed and parsed.units:
            try:
                metadata_service.enrich_units(parsed.units)
                if not warnings:
                    for unit in parsed.units:
                        unit.metadata["enriched"] = True
            except InferenceError as exc:
                warnings.append(str(exc))
        for unit in parsed.units:
            unit.searchable_text = unit.build_searchable_text()
        searchable = [u for u in parsed.units if u.searchable_text.strip()]
        for i in range(0, len(searchable), 8):
            group = searchable[i:i + 8]
            vectors = embedding_service.embed_batch([u.searchable_text for u in group])
            for unit, vector in zip(group, vectors, strict=True):
                unit.embedding = vector
        return warnings

    def process(self, kind, path, name, doc_id, folder, progress=lambda **kw: None, detailed=True):
        if kind == "video" and str(path).startswith(("https://", "http://")):
            from ingestion.video.parser import download
            progress(stage="Downloading")
            marker = folder / "download.json"
            import json
            if marker.is_file():
                path, name = json.loads(marker.read_text(encoding="utf8"))
            else:
                path, name = download(path, folder)
                pending = folder / "download.tmp"
                pending.write_text(json.dumps([path, name]), encoding="utf8")
                pending.replace(marker)
            progress(stage="Reading", name=name)
        start = 0
        count = 0
        issues = []
        while (folder / f"{start + 1}.gz").exists():
            cached = read_batch(folder / f"{start + 1}.gz")
            count += len(cached.units)
            if cached.units:
                issues.extend(cached.units[0].metadata.get("warnings", []))
            start += 1
        progress(stage="Reading", completed=start)
        parser = parser_for(kind)
        for number, total, parsed in parser.batches(path, doc_id, name, start):
            progress(stage="Enriching", completed=number - 1, total=total)
            warnings = self.enrich(parsed, detailed)
            if warnings and parsed.units:
                for unit in parsed.units:
                    unit.metadata["warnings"] = warnings
                issues.extend(warnings)
            temp = folder / f"{number}.tmp"
            with gzip.open(temp, "wb", compresslevel=1) as stream:
                stream.write(parsed.model_dump_json().encode())
            temp.replace(folder / f"{number}.gz")
            count += len(parsed.units)
            start = number
            progress(stage="Reading", completed=number, total=total, warnings=len(issues))
        if not count:
            raise ValueError("No readable text, slides, frames or speech found.")
        progress(stage="Publishing")
        batches = (read_batch(folder / f"{i}.gz") for i in range(1, start + 1))
        vector_store.save_batches(b for b in batches if b.units)
        return {"units": count, {"pdf": "pages", "pptx": "slides", "video": "minutes"}[kind]: start,
                "warnings": len(issues), "last_warning": issues[-1] if issues else ""}


ingestion_service = IngestionService()
