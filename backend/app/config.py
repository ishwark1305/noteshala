from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        env_ignore_empty=True,
        extra="ignore",
        case_sensitive=False,
    )

    supabase_url: str = ""
    supabase_service_role_key: str = ""
    supabase_jwt_secret: str = ""
    supabase_storage_bucket: str = ""
    allowed_origins: str = ""
    max_upload_mb: int = Field(default=10, gt=0)
    gemini_api_key: str = ""
    gemini_model: str = ""
    gemini_embed_model: str = ""
    gemini_image_model: str = ""
    enable_ai_image: bool = False
    embed_dim: int = Field(default=768, gt=0)
    max_pdf_pages: int = Field(default=100, gt=0)
    gemini_timeout_seconds: int = Field(default=30, gt=0)
    relevance_min: float = Field(default=0.5, ge=0, le=1)
    min_tool_chars: int = Field(default=600, gt=0)
    sarvam_api_key: str = ""
    sarvam_tts_model: str = "bulbul:v3"
    sarvam_voice_a: str = "shubh"
    sarvam_voice_b: str = "priya"
    sarvam_timeout_seconds: int = Field(default=60, gt=0)
    sarvam_text_limit: int = Field(default=2400, ge=1, le=2500)
    max_audio_chars: int = Field(default=12_000, gt=0)

    @property
    def cors_origins(self) -> list[str]:
        return [
            origin.strip()
            for origin in self.allowed_origins.split(",")
            if origin.strip()
        ]


settings = Settings()
