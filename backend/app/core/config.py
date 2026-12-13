import os
from typing import List, Union
from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore"
    )

    PROJECT_NAME: str = "Smart Classroom – Exam Integrity & Focus Management System"
    API_V1_STR: str = "/api/v1"
    ENVIRONMENT: str = "development"
    
    # Host & Port
    BACKEND_HOST: str = "0.0.0.0"
    BACKEND_PORT: int = 8000

    # Database
    DATABASE_URL: str = "sqlite:///./smart_classroom.db"

    # MongoDB Atlas Configuration
    MONGODB_URI: Union[str, None] = None
    MONGODB_DB_NAME: str = "satark"

    # JWT & Security
    SECRET_KEY: str = "dev-secret-key-change-in-production-smart-classroom-2026"
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 480  # 8 hours for testing
    WS_TICKET_EXPIRE_SECONDS: int = 60      # Short-lived ticket for WebSockets

    # Controlled Teacher Account Provisioning Key
    # Public registration defaults to 'student'; teacher role requires this key.
    TEACHER_PROVISIONING_KEY: str = "TEACHER-SECURE-KEY-2026"

    # Supported Roles: strictly 'teacher' and 'student'
    VALID_ROLES: List[str] = ["teacher", "student"]

    # Supabase Cloud Configuration (strictly configured via environment variables)
    SUPABASE_URL: str = ""
    SUPABASE_ANON_KEY: str = ""
    SUPABASE_PUBLISHABLE_KEY: str = ""
    SUPABASE_SECRET_KEY: Union[str, None] = None
    SUPABASE_JWT_SECRET: Union[str, None] = None
    SUPABASE_JWKS_URL: str = ""

    # Access Code Brute-Force Protection
    ACCESS_CODE_RATE_LIMIT: int = 8
    ACCESS_CODE_RATE_WINDOW_SEC: int = 60

    # Cloudinary Evidence Storage Configuration
    CLOUDINARY_CLOUD_NAME: Union[str, None] = None
    CLOUDINARY_API_KEY: Union[str, None] = None
    CLOUDINARY_API_SECRET: Union[str, None] = None

    # WebRTC STUN/TURN Configuration
    WEBRTC_STUN_URLS: List[str] = ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"]
    WEBRTC_TURN_URL: Union[str, None] = None
    WEBRTC_TURN_USERNAME: Union[str, None] = None
    WEBRTC_TURN_CREDENTIAL: Union[str, None] = None

    # CORS & Frontend Origins
    FRONTEND_URL: Union[str, None] = None
    CORS_ORIGIN_REGEX: Union[str, None] = None
    CORS_ORIGINS: Union[str, List[str]] = [
        "http://localhost:5173",
        "http://localhost:5174",
        "http://localhost:5175",
        "http://localhost:5176",
        "http://localhost:3000",
        "http://127.0.0.1:5173",
        "http://127.0.0.1:5174",
        "http://127.0.0.1:5175",
        "http://127.0.0.1:5176",
        "http://127.0.0.1:3000"
    ]

    def effective_cors_origins(self) -> List[str]:
        origins = [str(o).strip().rstrip("/") for o in (self.CORS_ORIGINS or []) if str(o).strip()]
        if self.FRONTEND_URL and self.FRONTEND_URL.strip():
            for part in self.FRONTEND_URL.split(","):
                clean = part.strip().rstrip("/")
                if clean and clean not in origins:
                    origins.append(clean)
        return origins

    def effective_cors_origin_regex(self) -> str:
        cloud_regex = r"https://[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*\.(?:vercel\.app|netlify\.app)"
        default_regex = (
            r"^(?:https?://(?:localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[0-1])\.\d+\.\d+|192\.168\.\d+\.\d+)(?::\d+)?"
            rf"|{cloud_regex}"
            r"|capacitor://localhost|http://localhost)$"
        )
        raw = (self.CORS_ORIGIN_REGEX or "").strip()
        if not raw or raw in (r"^https://.*\.vercel\.app$", r"^https://.*\.vercel\.app$/"):
            return default_regex
        if "netlify" in raw:
            return raw
        # Preserve any user/environment CORS regex while ensuring hosted Netlify/Vercel frontends are permitted
        return rf"(?:{raw})|(?:^{cloud_regex}$)"

    def effective_supabase_jwks_url(self) -> str:
        if self.SUPABASE_JWKS_URL and self.SUPABASE_JWKS_URL.strip():
            return self.SUPABASE_JWKS_URL.strip()
        if self.SUPABASE_URL and self.SUPABASE_URL.strip():
            return f"{self.SUPABASE_URL.rstrip('/')}/auth/v1/.well-known/jwks.json"
        return ""

    @field_validator("CORS_ORIGINS", mode="before")
    @classmethod
    def assemble_cors_origins(cls, v: Union[str, List[str]]) -> List[str]:
        if isinstance(v, str) and not v.startswith("["):
            return [i.strip() for i in v.split(",")]
        elif isinstance(v, str) and v.startswith("["):
            import json
            try:
                return json.loads(v)
            except Exception:
                return ["http://localhost:5173", "http://localhost:3000"]
        return v


settings = Settings()
