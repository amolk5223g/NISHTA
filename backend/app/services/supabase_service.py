import os
import re
import uuid
from pathlib import Path
from typing import Optional, Tuple
import httpx
from backend.app.core.config import settings

PROJECT_ROOT = Path(__file__).resolve().parent.parent.parent.parent
AVATAR_STORAGE_DIR = PROJECT_ROOT / "storage" / "avatars"

ALLOWED_AVATAR_MIME = {
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
}
MAX_AVATAR_BYTES = 5 * 1024 * 1024  # 5 MB


def is_supabase_storage_configured() -> bool:
    return bool(
        settings.SUPABASE_URL
        and settings.SUPABASE_URL.strip()
        and settings.SUPABASE_SECRET_KEY
        and settings.SUPABASE_SECRET_KEY.strip()
    )


def upload_profile_avatar(
    user_id: str,
    file_bytes: bytes,
    content_type: str,
) -> Tuple[str, str]:
    """
    Uploads profile avatar to Supabase Storage bucket ('profile-pictures') when
    SUPABASE_URL and SUPABASE_SECRET_KEY are configured; otherwise persists locally
    under storage/avatars/ and returns an API-served path.
    Returns (avatar_url, provider).
    """
    ext = ALLOWED_AVATAR_MIME.get((content_type or "").lower())
    if not ext:
        raise ValueError("Unsupported image format. Allowed formats: JPEG, PNG, WEBP.")
    if len(file_bytes) > MAX_AVATAR_BYTES:
        raise ValueError("Profile picture exceeds maximum size limit of 5 MB.")

    safe_uid = re.sub(r"[^a-zA-Z0-9_-]", "", str(user_id))
    filename = f"{uuid.uuid4().hex}{ext}"

    if is_supabase_storage_configured():
        bucket = "profile-pictures"
        object_path = f"{safe_uid}/{filename}"
        base_url = settings.SUPABASE_URL.rstrip("/")
        upload_url = f"{base_url}/storage/v1/object/{bucket}/{object_path}"
        headers = {
            "Authorization": f"Bearer {settings.SUPABASE_SECRET_KEY}",
            "apikey": settings.SUPABASE_SECRET_KEY,
            "Content-Type": content_type,
            "x-upsert": "true",
        }
        try:
            with httpx.Client(timeout=15.0) as client:
                resp = client.post(upload_url, content=file_bytes, headers=headers)
                if resp.status_code in (200, 201):
                    public_url = f"{base_url}/storage/v1/object/public/{bucket}/{object_path}"
                    return public_url, "supabase_storage"
        except Exception:
            pass  # Fall back cleanly to local disk storage if external request fails

    # Local disk persistence fallback (always available for self-hosted/offline dev)
    user_dir = AVATAR_STORAGE_DIR / safe_uid
    user_dir.mkdir(parents=True, exist_ok=True)
    target = user_dir / filename
    with open(target, "wb") as f:
        f.write(file_bytes)
    return f"/api/v1/profile/avatar/{safe_uid}/{filename}", "local_storage"


def resolve_local_avatar(user_id: str, filename: str) -> Optional[Path]:
    safe_uid = re.sub(r"[^a-zA-Z0-9_-]", "", str(user_id))
    safe_name = os.path.basename(filename)
    if not safe_uid or not safe_name or safe_name != filename:
        return None
    candidate = (AVATAR_STORAGE_DIR / safe_uid / safe_name).resolve()
    try:
        candidate.relative_to(AVATAR_STORAGE_DIR.resolve())
    except ValueError:
        return None
    return candidate if candidate.exists() and candidate.is_file() else None


def update_supabase_user_password(user_id: str, new_password: str) -> bool:
    """Updates password via Supabase Admin API when service role key is configured."""
    if not is_supabase_storage_configured():
        return False
    base_url = settings.SUPABASE_URL.rstrip("/")
    url = f"{base_url}/auth/v1/admin/users/{user_id}"
    headers = {
        "Authorization": f"Bearer {settings.SUPABASE_SECRET_KEY}",
        "apikey": settings.SUPABASE_SECRET_KEY,
        "Content-Type": "application/json",
    }
    try:
        with httpx.Client(timeout=10.0) as client:
            resp = client.put(url, json={"password": new_password}, headers=headers)
            return resp.status_code in (200, 204)
    except Exception:
        return False
