from pydantic_settings import BaseSettings, SettingsConfigDict
from typing import Literal
from pathlib import Path

class Settings(BaseSettings):
    POSTGRES_HOST: str = "localhost"
    POSTGRES_PORT: int = 5432
    POSTGRES_DB: str = "rag_db"
    POSTGRES_USER: str = "postgres"
    POSTGRES_PASSWORD: str = "postgres"

    STUDY_CLIENT_ORIGINS: str = ""
    DATA_DIR: str = ".local"
    DATABASE_BACKEND: Literal["sqlite", "postgres"] = "sqlite"
    OLLAMA_MODEL: str = "qwen3-vl:4b"
    OLLAMA_URL: str = "http://127.0.0.1:11434"
    OLLAMA_CONTEXT: int = 4096
    OLLAMA_TIMEOUT: int = 180
    EMBEDDING_MODEL: str = "sentence-transformers/all-MiniLM-L6-v2"
    RERANKER_MODEL: str = "BAAI/bge-reranker-base"
    LOCAL_FILES_ONLY: bool = True
    RERANK_MIN_AVAILABLE_MB: int = 1500
    WHISPER_MODEL: str = "tiny"
    ASSETS_DIR: str = "assets"
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    @property
    def database_url(self) -> str:
        if self.DATABASE_BACKEND == "sqlite":
            return f"sqlite:///{Path(self.DATA_DIR).resolve().as_posix()}/library.db"
        return f"postgresql+psycopg2://{self.POSTGRES_USER}:{self.POSTGRES_PASSWORD}@{self.POSTGRES_HOST}:{self.POSTGRES_PORT}/{self.POSTGRES_DB}"

settings = Settings()
