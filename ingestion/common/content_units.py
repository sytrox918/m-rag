from typing import List, Optional, Dict, Any
from pydantic import BaseModel, Field

class ContentUnit(BaseModel):
    id: str

    document_id: str
    document_name: str
    source_type: str  # 'pdf', 'pptx', 'video'

    title: Optional[str] = None
    text: Optional[str] = None

    ocr_text: Optional[str] = None
    visual_description: Optional[str] = None
    equations: List[str] = Field(default_factory=list)
    tables: List[Dict[str, Any]] = Field(default_factory=list)

    topics: List[str] = Field(default_factory=list)
    concepts: List[str] = Field(default_factory=list)
    prerequisites: List[str] = Field(default_factory=list)

    page: Optional[int] = None
    slide: Optional[int] = None

    start_time: Optional[float] = None
    end_time: Optional[float] = None

    bbox: Optional[List[float]] = None

    asset_ids: List[str] = Field(default_factory=list)

    extraction_methods: Dict[str, str] = Field(default_factory=dict)
    extraction_confidence: Dict[str, float] = Field(default_factory=dict)
    parent_unit_id: Optional[str] = None
    metadata: Dict[str, Any] = Field(default_factory=dict)

    searchable_text: Optional[str] = None
    embedding: Optional[List[float]] = None

    def build_searchable_text(self) -> str:
        """Computes rich searchable text from all enriched fields.
        Call after all enrichment (VLM, metadata) is complete,
        then assign: unit.searchable_text = unit.build_searchable_text()"""
        parts = []
        if self.title:
            parts.append(self.title)
        if self.text:
            parts.append(self.text)
        if self.visual_description:
            parts.append(f"[Visual: {self.visual_description}]")
        if self.ocr_text:
            parts.append(self.ocr_text)
        if self.topics:
            parts.append(f"Topics: {', '.join(self.topics)}")
        if self.concepts:
            parts.append(f"Concepts: {', '.join(self.concepts)}")
        if self.prerequisites:
            parts.append(f"Prerequisites: {', '.join(self.prerequisites)}")
        return " | ".join(parts)


class ParsedAsset(BaseModel):
    id: str
    file_path: str
    asset_type: str


class ParsedDocument(BaseModel):
    units: list[ContentUnit]
    assets: list[ParsedAsset] = Field(default_factory=list)
