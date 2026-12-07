from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict
from pydantic import Field, model_validator

ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=str(ROOT / ".env"), env_prefix="RAG_", extra="ignore")
    database_url: str = "sqlite:///" + str(ROOT / "data/studio.db")
    data_dir: Path = ROOT / "data"
    ollama_url: str = "http://127.0.0.1:11434"
    generation_model: str = "llama3.2:3b"
    embedding_model: str = "nomic-embed-text:v1.5"
    origin: str = "http://127.0.0.1:3210"
    secure_cookies: bool = False
    demo_enabled: bool = True
    demo_questions: int = 5
    daily_questions: int = 100
    concurrency: int = Field(default=2, ge=1, le=4)
    generation_timeout: int = Field(default=120, ge=10, le=300)
    max_tokens: int = Field(default=384, ge=32, le=2048)
    top_k: int = Field(default=6, ge=1, le=12)
    retrieval_mode: str = "semantic"
    chunk_size: int = Field(default=1600, ge=512, le=4000)
    chunk_overlap: int = Field(default=180, ge=0)
    max_file_mb: int = Field(default=15, ge=1, le=50)
    max_chunks: int = 20000
    session_hours: int = 12
    booking_url: str = ""
    marketing_url: str = ""

    @model_validator(mode="after")
    def validate_limits(self):
        if self.chunk_overlap >= self.chunk_size:
            raise ValueError("Chunk overlap must be smaller than chunk size.")
        if self.retrieval_mode not in {"semantic", "keyword", "hybrid"}:
            raise ValueError("Invalid retrieval mode.")
        return self


settings = Settings()
settings.data_dir.mkdir(parents=True, exist_ok=True)
