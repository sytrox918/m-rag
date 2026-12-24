from typing import Literal
from pydantic import BaseModel, Field


class Query(BaseModel):
    query: str = Field(min_length=1, max_length=600)


class Claim(BaseModel):
    text: str = Field(min_length=1, max_length=500)
    evidence_ids: list[str] = Field(min_length=1, max_length=3)


class Answer(BaseModel):
    claims: list[Claim] = Field(max_length=4)


class Verification(BaseModel):
    coverage: Literal["FULL", "PARTIAL", "INSUFFICIENT"]
    supported: list[int]


class FreeformAnswer(BaseModel):
    text: str = Field(min_length=1)
