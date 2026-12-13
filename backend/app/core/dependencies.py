from typing import List, Callable
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy.orm import Session, joinedload
from backend.app.core.database import get_db
from backend.app.core.security import decode_access_token
from backend.app.models import StudentProfile, TeacherProfile, User

security_bearer = HTTPBearer(auto_error=False)


def get_current_user(
    credentials: HTTPAuthorizationCredentials = Depends(security_bearer),
    db: Session = Depends(get_db)
) -> User:
    if not credentials or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or invalid authentication token",
            headers={"WWW-Authenticate": "Bearer"},
        )
    
    token = credentials.credentials
    payload = decode_access_token(token)
    if not payload:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired access token",
            headers={"WWW-Authenticate": "Bearer"},
        )
    
    user_id = payload.get("sub")
    if not user_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token subject invalid",
            headers={"WWW-Authenticate": "Bearer"},
        )
    
    user = (
        db.query(User)
        .options(joinedload(User.student_profile), joinedload(User.teacher_profile))
        .filter(User.id == user_id)
        .first()
    )
    if not user:
        if payload.get("is_supabase"):
            # Auto-sync user from verified Supabase token
            assigned_role = payload.get("role", "student")
            user = User(
                id=user_id,
                email=payload.get("email") or f"{user_id}@supabase.user",
                hashed_password="SUPABASE_MANAGED_AUTH",
                full_name=payload.get("full_name") or "Supabase User",
                role=assigned_role,
                is_active=True
            )
            db.add(user)
            db.flush()
            if assigned_role == "student":
                db.add(StudentProfile(
                    user_id=user.id,
                    student_id_number=f"STU-{str(user.id)[:8].upper()}",
                ))
            elif assigned_role == "teacher":
                db.add(TeacherProfile(user_id=user.id))
            db.commit()
            db.refresh(user)
        else:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="User not found",
                headers={"WWW-Authenticate": "Bearer"},
            )
    
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="User account is deactivated"
        )
    
    return user


def require_role(*roles: str) -> Callable:
    def role_checker(current_user: User = Depends(get_current_user)) -> User:
        if current_user.role not in roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Access forbidden: requires one of {roles} role privileges"
            )
        return current_user
    return role_checker


# Role shortcut dependencies
require_teacher = require_role("teacher")
require_student = require_role("student")


def get_current_actor(
    credentials: HTTPAuthorizationCredentials = Depends(security_bearer),
    db: Session = Depends(get_db)
):
    """
    Accepts either an authenticated User (teacher/student) or a paired desktop Agent token.
    """
    if not credentials or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or invalid authentication token",
            headers={"WWW-Authenticate": "Bearer"},
        )
    token = credentials.credentials
    payload = decode_access_token(token)
    if not payload:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired access token",
            headers={"WWW-Authenticate": "Bearer"},
        )
    role = payload.get("role")
    if role == "agent":
        return {
            "type": "agent",
            "device_id": payload.get("device_id") or payload.get("sub"),
            "student_id": payload.get("student_id")
        }
    user_id = payload.get("sub")
    user = db.query(User).filter(User.id == user_id).first()
    if not user or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User not found or inactive",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return {"type": "user", "user": user}

