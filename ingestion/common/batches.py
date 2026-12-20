from pathlib import Path
from uuid import uuid4, uuid5, NAMESPACE_URL

from config.settings import settings
from services import workspaces
from ingestion.common.content_units import ContentUnit, ParsedAsset, ParsedDocument


def asset_path(doc_id, position):
    root = workspaces.assets_dir()
    root.mkdir(parents=True, exist_ok=True)
    # Retries overwrite only the same unpublished asset.
    return root / (uuid5(NAMESPACE_URL, f"{doc_id}/{position}").hex + ".jpg")


def batch(doc_id, name, kind, text, paths, **location):
    assets = [ParsedAsset(id=p.stem, file_path=str(p.resolve()), asset_type=kind + "_image")
              for p in paths]
    text = text.strip()
    units = []
    while text or (not units and assets):
        end = len(text)
        if end > 900:
            end = text.rfind(" ", 500, 900)
            if end < 0:
                end = 900
        units.append(ContentUnit(id=uuid4().hex, document_id=doc_id, document_name=name,
                                 source_type=kind, text=text[:end], metadata={"position": len(units)},
                                 asset_ids=[a.id for a in assets],
                                 extraction_methods={"text": {"pdf": "pymupdf", "pptx": "ooxml",
                                                              "video": "faster-whisper"}[kind]},
                                 **location))
        text = text[end:].strip()
    return ParsedDocument(units=units, assets=assets)
