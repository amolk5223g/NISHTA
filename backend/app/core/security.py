import time
import hmac
import hashlib
import secrets
import logging
from collections import deque
from threading import Lock
from datetime import datetime, timedelta, timezone
from typing import Optional, Dict, Any
import jwt
from jwt import PyJWKClient
import bcrypt
from backend.app.core.config import settings

logger = logging.getLogger("security")

# Supabase Asymmetric JWKS Client (initialized only when SUPABASE_URL / SUPABASE_JWKS_URL is configured)
_jwks_url = settings.effective_supabase_jwks_url()
try:
    _supabase_jwks_client = PyJWKClient(_jwks_url) if _jwks_url else None
except Exception as e:
    logger.warning(f"Could not initialize Supabase JWKS client: {e}")
    _supabase_jwks_client = None

# In-memory single-use WebSocket ticket & rate-limit storage
_ws_ticket_store: Dict[str, Dict[str, Any]] = {}
_pairing_code_store: Dict[str, Dict[str, Any]] = {}
_rate_limit_store: Dict[str, deque] = {}
_rate_limit_lock = Lock()


def hash_access_code(code: str) -> str:
    """Computes a server-keyed HMAC-SHA256 digest for class/exam access codes."""
    cleaned = (code or "").strip().upper().encode("utf-8")
    key = (settings.SECRET_KEY or "examguard-default-hmac").encode("utf-8")
    return hmac.new(key, cleaned, hashlib.sha256).hexdigest()


def verify_access_code(plain_code: str, stored_hash: Optional[str], fallback_plain: Optional[str] = None) -> bool:
    """Constant-time verification against hashed access code (or legacy plain fallback during migration)."""
    cleaned = (plain_code or "").strip().upper()
    if not cleaned:
        return False
    if stored_hash:
        return hmac.compare_digest(hash_access_code(cleaned), stored_hash)
    if fallback_plain:
        return hmac.compare_digest(cleaned, fallback_plain.strip().upper())
    return False


def check_access_code_rate_limit(bucket_key: str) -> bool:
    """
    Sliding-window rate limiter for class/exam join code attempts.
    Returns True if allowed, False if caller exceeded MAX attempts in window.
    """
    now = time.time()
    max_attempts = getattr(settings, "ACCESS_CODE_RATE_LIMIT", 8)
    window_sec = getattr(settings, "ACCESS_CODE_RATE_WINDOW_SEC", 60)
    with _rate_limit_lock:
        dq = _rate_limit_store.get(bucket_key)
        if dq is None:
            dq = deque()
            _rate_limit_store[bucket_key] = dq
        while dq and dq[0] < now - window_sec:
            dq.popleft()
        if len(dq) >= max_attempts:
            return False
        dq.append(now)
        return True


def generate_pairing_code(student_id: str, expires_seconds: int = 600) -> str:
    """
    Generate a 6-character uppercase alphanumeric single-use pairing code (expires in 10 mins).
    """
    _cleanup_pairing_codes()
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    code = "".join(secrets.choice(alphabet) for _ in range(6))
    _pairing_code_store[code] = {
        "student_id": student_id,
        "expires_at": time.time() + expires_seconds
    }
    return code


def verify_and_consume_pairing_code(code: str) -> Optional[str]:
    """
    Validates and consumes a device pairing code. Returns student_id if valid, else None.
    """
    _cleanup_pairing_codes()
    cleaned = code.strip().upper()
    data = _pairing_code_store.pop(cleaned, None)
    if not data:
        return None
    if time.time() > data["expires_at"]:
        return None
    return data["student_id"]


def _cleanup_pairing_codes():
    now = time.time()
    expired = [k for k, v in _pairing_code_store.items() if v["expires_at"] < now]
    for k in expired:
        _pairing_code_store.pop(k, None)


def create_device_token(device_id: str, student_id: str) -> str:
    """
    Issues a scoped JWT token for a paired desktop agent (valid for 30 days).
    """
    return create_access_token(
        subject=device_id,
        role="agent",
        extra_data={
            "device_id": device_id,
            "student_id": student_id
        },
        expires_delta=timedelta(days=30)
    )


def decode_device_token(token: str) -> Optional[Dict[str, Any]]:
    """
    Decodes and validates a device agent token.
    """
    payload = decode_access_token(token)
    if payload and payload.get("role") == "agent":
        return payload
    return None


def hash_password(password: str) -> str:
    salt = bcrypt.gensalt(rounds=12)
    hashed = bcrypt.hashpw(password.encode("utf-8"), salt)
    return hashed.decode("utf-8")


def verify_password(plain_password: str, hashed_password: str) -> bool:
    try:
        return bcrypt.checkpw(plain_password.encode("utf-8"), hashed_password.encode("utf-8"))
    except Exception:
        return False


def create_access_token(subject: Any, role: str, extra_data: Optional[Dict[str, Any]] = None, expires_delta: Optional[timedelta] = None) -> str:
    now = datetime.now(timezone.utc)
    if expires_delta:
        expire = now + expires_delta
    else:
        expire = now + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    
    to_encode = {
        "sub": str(subject),
        "role": str(role),
        "iat": now,
        "exp": expire
    }
    if extra_data:
        for k, v in extra_data.items():
            if isinstance(v, (datetime,)):
                to_encode[k] = v.isoformat()
            elif hasattr(v, "hex") or str(type(v)).find("UUID") != -1:
                to_encode[k] = str(v)
            else:
                to_encode[k] = v
    
    encoded_jwt = jwt.encode(to_encode, settings.SECRET_KEY, algorithm=settings.ALGORITHM)
    return encoded_jwt


def decode_supabase_jwks_token(token: str) -> Optional[Dict[str, Any]]:
    """
    Validates asymmetric ES256/RS256 JWT tokens issued by Supabase Auth using live JWKS.
    """
    if not _supabase_jwks_client:
        return None
    try:
        header = jwt.get_unverified_header(token)
        # If token was signed with Supabase JWKS (ES256/RS256 with kid)
        if header.get("kid") or header.get("alg") in ("ES256", "RS256"):
            signing_key = _supabase_jwks_client.get_signing_key_from_jwt(token)
            payload = jwt.decode(
                token,
                signing_key.key,
                algorithms=["ES256", "RS256"],
                audience="authenticated",
                options={"verify_exp": True}
            )
            # Map Supabase claims
            user_metadata = payload.get("user_metadata", {})
            return {
                "sub": payload.get("sub"),
                "email": payload.get("email"),
                "role": user_metadata.get("role", "student"),
                "full_name": user_metadata.get("full_name") or user_metadata.get("name") or payload.get("email"),
                "is_supabase": True,
                "aud": payload.get("aud")
            }
    except Exception as e:
        logger.debug(f"Supabase JWKS token decode skipped/failed: {e}")
    return None


def decode_supabase_hs256_token(token: str) -> Optional[Dict[str, Any]]:
    """
    Validates HS256 JWT tokens issued by Supabase Auth using SUPABASE_JWT_SECRET.
    """
    jwt_secret = getattr(settings, "SUPABASE_JWT_SECRET", None)
    if not jwt_secret:
        return None
    try:
        header = jwt.get_unverified_header(token)
        if header.get("alg") != "HS256":
            return None
        payload = jwt.decode(
            token,
            jwt_secret,
            algorithms=["HS256"],
            audience="authenticated",
            options={"verify_exp": True}
        )
        if not payload.get("sub"):
            return None
        user_metadata = payload.get("user_metadata", {}) or {}
        app_metadata = payload.get("app_metadata", {}) or {}
        # Role resolution: only trust verified app_metadata or teacher_verified flag, default student
        assigned_role = app_metadata.get("role") or (
            "teacher"
            if user_metadata.get("role") == "teacher" and user_metadata.get("teacher_verified") is True
            else "student"
        )
        return {
            "sub": payload.get("sub"),
            "email": payload.get("email"),
            "role": assigned_role,
            "full_name": user_metadata.get("full_name") or user_metadata.get("name") or payload.get("email"),
            "is_supabase": True,
            "aud": payload.get("aud")
        }
    except Exception as e:
        logger.debug(f"Supabase HS256 token decode skipped/failed: {e}")
        return None


def decode_access_token(token: str) -> Optional[Dict[str, Any]]:
    """
    Decodes tokens in order:
    1. Supabase Auth asymmetric JWKS (ES256/RS256).
    2. Supabase Auth symmetric HS256 JWT secret (when SUPABASE_JWT_SECRET is set).
    3. Local backend HMAC / device agent tokens signed with SECRET_KEY.
    """
    # 1. Try Supabase JWKS token
    supabase_payload = decode_supabase_jwks_token(token)
    if supabase_payload:
        return supabase_payload

    # 2. Try Supabase HS256 JWT token
    supabase_hs_payload = decode_supabase_hs256_token(token)
    if supabase_hs_payload:
        return supabase_hs_payload

    # 3. Fall back to local HMAC / Device agent token
    try:
        payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
        return payload
    except jwt.PyJWTError:
        return None


def create_ws_ticket(user_id: str, role: str, channel: str = "general") -> str:
    """
    Generate a short-lived (60s), single-use ticket for WebSocket authentication.
    """
    _cleanup_expired_tickets()
    ticket = f"tkt_{secrets.token_urlsafe(32)}"
    expires_at = time.time() + settings.WS_TICKET_EXPIRE_SECONDS
    _ws_ticket_store[ticket] = {
        "user_id": user_id,
        "role": role,
        "channel": channel,
        "expires_at": expires_at
    }
    return ticket


def verify_and_consume_ws_ticket(ticket: str, expected_channel: Optional[str] = None) -> Optional[Dict[str, Any]]:
    """
    Validates and immediately consumes a WebSocket ticket (single-use).
    """
    _cleanup_expired_tickets()
    ticket_data = _ws_ticket_store.pop(ticket, None)
    if not ticket_data:
        return None
    
    if time.time() > ticket_data["expires_at"]:
        return None
        
    if expected_channel and ticket_data.get("channel") != "general" and ticket_data.get("channel") != expected_channel:
        return None
        
    return ticket_data


def _cleanup_expired_tickets():
    now = time.time()
    expired_keys = [k for k, v in _ws_ticket_store.items() if v["expires_at"] < now]
    for k in expired_keys:
        _ws_ticket_store.pop(k, None)

