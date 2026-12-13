from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session, joinedload

from backend.app.core.database import get_db
from backend.app.core.dependencies import get_current_user, require_student, require_teacher
from backend.app.core.security import hash_password, verify_password
from backend.app.models import StudentProfile, TeacherProfile, User
from backend.app.schemas import (
    PasswordChangeRequest,
    StudentProfileUpdateRequest,
    TeacherProfileUpdateRequest,
    UserResponse,
)
from backend.app.services.audit_service import log_action
from backend.app.services.supabase_service import (
    resolve_local_avatar,
    update_supabase_user_password,
    upload_profile_avatar,
)

router = APIRouter(prefix="/profile", tags=["Profile Management"])


def _ensure_role_profile(db: Session, user: User) -> None:
    """Guarantees the student or teacher extended profile record exists for the user."""
    if user.role == "student" and not user.student_profile:
        profile = StudentProfile(
            user_id=user.id,
            student_id_number=f"STU-{str(user.id)[:8].upper()}",
            phone_number=user.phone_number,
        )
        db.add(profile)
        db.commit()
        db.refresh(user)
    elif user.role == "teacher" and not user.teacher_profile:
        profile = TeacherProfile(user_id=user.id, phone_number=user.phone_number)
        db.add(profile)
        db.commit()
        db.refresh(user)


def _reload_user_with_profiles(db: Session, user_id: str) -> User:
    user = (
        db.query(User)
        .options(joinedload(User.student_profile), joinedload(User.teacher_profile))
        .filter(User.id == user_id)
        .first()
    )
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    return user


@router.get("/me", response_model=UserResponse)
def get_my_profile(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _ensure_role_profile(db, current_user)
    return _reload_user_with_profiles(db, current_user.id)


@router.put("/student", response_model=UserResponse)
def update_student_profile(
    req: StudentProfileUpdateRequest,
    request: Request,
    current_user: User = Depends(require_student),
    db: Session = Depends(get_db),
):
    _ensure_role_profile(db, current_user)
    user = _reload_user_with_profiles(db, current_user.id)
    profile = user.student_profile

    if req.full_name is not None:
        cleaned_name = req.full_name.strip()
        if len(cleaned_name) < 2:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Full name must be at least 2 characters")
        user.full_name = cleaned_name

    if req.email is not None:
        cleaned_email = req.email.lower().strip()
        existing_email = db.query(User).filter(User.email == cleaned_email, User.id != user.id).first()
        if existing_email:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="A user with this email already exists")
        user.email = cleaned_email

    if req.phone_number is not None:
        cleaned_phone = req.phone_number.strip() or None
        user.phone_number = cleaned_phone
        if profile:
            profile.phone_number = cleaned_phone

    if profile:
        if req.usn is not None:
            cleaned_usn = req.usn.strip().upper() or None
            if cleaned_usn:
                duplicate_usn = (
                    db.query(StudentProfile)
                    .filter(StudentProfile.usn == cleaned_usn, StudentProfile.user_id != user.id)
                    .first()
                )
                if duplicate_usn:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail="This USN is already associated with another student account",
                    )
            profile.usn = cleaned_usn
            profile.student_id_number = cleaned_usn

        if req.department is not None:
            profile.department = req.department.strip() or None
        if req.semester is not None:
            profile.semester = req.semester
        if req.division is not None:
            profile.division = req.division.strip() or None
        if req.college_name is not None:
            profile.college_name = req.college_name.strip() or None

    db.commit()
    user = _reload_user_with_profiles(db, user.id)

    client_ip = request.client.host if request.client else None
    log_action(
        db,
        action="STUDENT_PROFILE_UPDATED",
        actor_user_id=user.id,
        target_resource=user.id,
        ip_address=client_ip,
    )
    return user


@router.put("/teacher", response_model=UserResponse)
def update_teacher_profile(
    req: TeacherProfileUpdateRequest,
    request: Request,
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db),
):
    _ensure_role_profile(db, current_user)
    user = _reload_user_with_profiles(db, current_user.id)
    profile = user.teacher_profile

    if req.full_name is not None:
        cleaned_name = req.full_name.strip()
        if len(cleaned_name) < 2:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Full name must be at least 2 characters")
        user.full_name = cleaned_name

    if req.email is not None:
        cleaned_email = req.email.lower().strip()
        existing_email = db.query(User).filter(User.email == cleaned_email, User.id != user.id).first()
        if existing_email:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="A user with this email already exists")
        user.email = cleaned_email

    if req.phone_number is not None:
        cleaned_phone = req.phone_number.strip() or None
        user.phone_number = cleaned_phone
        if profile:
            profile.phone_number = cleaned_phone

    if profile:
        if req.faculty_id is not None:
            cleaned_fid = req.faculty_id.strip().upper() or None
            if cleaned_fid:
                duplicate_fid = (
                    db.query(TeacherProfile)
                    .filter(TeacherProfile.faculty_id == cleaned_fid, TeacherProfile.user_id != user.id)
                    .first()
                )
                if duplicate_fid:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail="This Teacher ID is already registered to another teacher account",
                    )
            profile.faculty_id = cleaned_fid

        if req.department is not None:
            profile.department = req.department.strip() or None
        if req.designation is not None:
            profile.designation = req.designation.strip() or None
        if req.college_name is not None:
            profile.college_name = req.college_name.strip() or None

    db.commit()
    user = _reload_user_with_profiles(db, user.id)

    client_ip = request.client.host if request.client else None
    log_action(
        db,
        action="TEACHER_PROFILE_UPDATED",
        actor_user_id=user.id,
        target_resource=user.id,
        ip_address=client_ip,
    )
    return user


@router.post("/avatar")
async def upload_avatar(
    request: Request,
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    content = await file.read()
    try:
        avatar_url, provider = upload_profile_avatar(
            user_id=current_user.id,
            file_bytes=content,
            content_type=file.content_type or "",
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    _ensure_role_profile(db, current_user)
    user = _reload_user_with_profiles(db, current_user.id)
    if user.role == "student" and user.student_profile:
        user.student_profile.avatar_url = avatar_url
    elif user.role == "teacher" and user.teacher_profile:
        user.teacher_profile.avatar_url = avatar_url

    db.commit()
    user = _reload_user_with_profiles(db, user.id)

    client_ip = request.client.host if request.client else None
    log_action(
        db,
        action="PROFILE_AVATAR_UPDATED",
        actor_user_id=user.id,
        target_resource=user.id,
        ip_address=client_ip,
        details={"provider": provider},
    )

    return {
        "avatar_url": avatar_url,
        "provider": provider,
        "user": UserResponse.model_validate(user),
    }


@router.get("/avatar/{user_id}/{filename}")
def get_local_avatar(user_id: str, filename: str):
    path = resolve_local_avatar(user_id, filename)
    if not path:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Avatar not found")
    return FileResponse(str(path))


@router.post("/change-password")
def change_password(
    req: PasswordChangeRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if req.current_password == req.new_password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="New password must be different from your current password",
        )

    is_supabase_only = current_user.hashed_password in ("SUPABASE_MANAGED_AUTH", "!SUPABASE_MANAGED!")
    if not is_supabase_only:
        if not verify_password(req.current_password, current_user.hashed_password):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Current password is incorrect",
            )
        current_user.hashed_password = hash_password(req.new_password)
        db.commit()
        update_supabase_user_password(current_user.id, req.new_password)
    else:
        updated = update_supabase_user_password(current_user.id, req.new_password)
        if not updated:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Supabase password update could not be completed server-side. Please update via authentication settings.",
            )

    client_ip = request.client.host if request.client else None
    log_action(
        db,
        action="PASSWORD_CHANGED",
        actor_user_id=current_user.id,
        target_resource=current_user.id,
        ip_address=client_ip,
    )

    return {"message": "Password changed successfully"}
