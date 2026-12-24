from typing import Annotated, Literal
from pydantic import BaseModel, ConfigDict, Field, StrictInt, StrictStr


Environment = Literal["study_room", "lecture_hall", "cafe", "exam", "simple", "socratic"]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class SessionStart(Input):
    document_ids: list[str] = Field(min_length=1, max_length=32)
    environment: Environment = "study_room"


class Event(Input):
    revision: int | None = Field(default=None, ge=0)


class Simple(Event):
    type: Literal["continue", "summary", "finish_topic", "skip_question"]


class Navigate(Event):
    type: Literal["go_to_topic", "repeat"]
    topic_index: int = Field(ge=0)


class Interrupt(Event):
    type: Literal["raise_hand"]
    segment_index: int = Field(ge=0)


class StudentText(Event):
    type: Literal["answer", "question"]
    text: str = Field(min_length=1, max_length=2000)


StudentEvent = Annotated[Simple | Navigate | Interrupt | StudentText, Field(discriminator="type")]


class QuizRequest(Input):
    mode: Literal["new", "restart"] = "new"


class Submission(Input):
    attempt: StrictInt = Field(ge=1)
    answers: list[StrictInt | Annotated[StrictStr, Field(max_length=2000)] | None] = Field(max_length=10)


class Speech(Input):
    voice: Literal["local", "en-IN-NeerjaNeural", "en-IN-PrabhatNeural", "en-US-JennyNeural",
                   "en-US-GuyNeural", "en-GB-HollieNeural", "en-GB-OliverNeural"] = "local"
    text: str = Field(min_length=1, max_length=3000)
    rate: float = Field(default=1, ge=0.5, le=2)


class Source(BaseModel):
    slide: int
    document_id: str
    source_name: str
    source_index: int
    source_type: Literal["pdf", "ppt", "video"]
    source_page: int | None = None
    start_seconds: float | None = None
    end_seconds: float | None = None
    unit_id: str


class Topic(BaseModel):
    index: int
    title: str
    summary: str
    start_slide: int
    end_slide: int
    teaching_slides: list[int]


class Turn(BaseModel):
    session_id: str
    revision: int
    environment: Environment
    speech: list[str]
    speech_slides: list[int]
    speech_sources: list[Source]
    current_source: Source | None
    current_slide: int | None
    awaiting: Literal["nothing", "continue", "answer", "question"]
    phase: str
    avatar_state: str
    outline: list[Topic]
    started_topics: list[int]
    completed_topics: list[int]
    topics_to_improve: list[int]
    current_topic: int | None
    lecture_summary: list[dict]
    can_raise_hand: bool
    summary_available: bool
    quiz_available: bool
    lecture_progress: float
    speech_rate: float
    visual_source_indexes: list[int]
    document_ids: list[str]
    deferred_questions: list[str]
    available_events: list[str]
    jobs: list[dict] = []

class PublicQuestion(BaseModel):
    index: int
    topic_index: int
    topic_title: str
    kind: Literal["mcq", "text"]
    question: str
    options: list[str]
    code_answer: bool


class Quiz(BaseModel):
    session_id: str
    attempt: int
    focus_topics: list[Topic]
    questions: list[PublicQuestion]
    style_note: str
    submitted: bool


class Review(PublicQuestion):
    chosen_index: int | None
    correct_index: int | None
    answer_text: str | None
    expected_answer: str
    correct: bool
    feedback: str
    explanation: str
    source: Source


class Result(BaseModel):
    session_id: str
    attempt: int
    score: int
    total: int
    review: list[Review]
    topics_to_improve: list[Topic]
    feedback: str
