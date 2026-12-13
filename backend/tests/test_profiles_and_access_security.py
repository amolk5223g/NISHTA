import io
import uuid
import pytest
from fastapi.testclient import TestClient
from backend.app.main import app
from backend.app.core.config import settings
from backend.app.services.webrtc_service import generate_webrtc_session_config

client = TestClient(app)

TEACHER_KEY = settings.TEACHER_PROVISIONING_KEY or "TEACHER-SECURE-KEY-2026"


def _register_and_login(role: str, extra: dict = None):
    uid = uuid.uuid4().hex[:8]
    email = f"{role}_{uid}@examguard.edu"
    password = "StrongPassword#2026"
    payload = {
        "email": email,
        "password": password,
        "full_name": f"Test {role.title()} {uid}",
        "role": role,
    }
    if role == "teacher":
        payload["teacher_provisioning_key"] = TEACHER_KEY
    if extra:
        payload.update(extra)

    reg = client.post("/api/v1/auth/register", json=payload)
    assert reg.status_code == 201, reg.text
    login = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert login.status_code == 200, login.text
    data = login.json()
    return {
        "user": data["user"],
        "token": data["access_token"],
        "headers": {"Authorization": f"Bearer {data['access_token']}"},
        "email": email,
        "password": password,
    }


def test_student_and_teacher_profile_crud_avatar_and_password():
    s1 = _register_and_login("student", {"usn": f"2BU24CS{uuid.uuid4().hex[:4].upper()}", "phone_number": "+919000011111"})
    s2 = _register_and_login("student")
    t1 = _register_and_login("teacher", {"faculty_id": f"FAC{uuid.uuid4().hex[:5].upper()}"})
    t2 = _register_and_login("teacher")

    # Student profile view & edit
    me_s = client.get("/api/v1/profile/me", headers=s1["headers"])
    assert me_s.status_code == 200
    assert me_s.json()["student_profile"]["phone_number"] == "+919000011111"

    new_usn = f"2BU24AD{uuid.uuid4().hex[:4].upper()}"
    upd_s = client.put(
        "/api/v1/profile/student",
        headers=s1["headers"],
        json={
            "full_name": "Updated Student Name",
            "usn": new_usn.lower(),
            "phone_number": "+919876543210",
            "department": "AI & Data Science",
            "semester": 6,
            "division": "A",
            "college_name": "SGBIT Belagavi",
        },
    )
    assert upd_s.status_code == 200, upd_s.text
    body = upd_s.json()
    assert body["full_name"] == "Updated Student Name"
    assert body["student_profile"]["usn"] == new_usn
    assert body["student_profile"]["semester"] == 6
    assert body["student_profile"]["college_name"] == "SGBIT Belagavi"

    # Duplicate USN across students must be rejected
    dup_usn = client.put(
        "/api/v1/profile/student",
        headers=s2["headers"],
        json={"usn": new_usn},
    )
    assert dup_usn.status_code == 400

    # Cross-role access blocked
    assert client.put("/api/v1/profile/teacher", headers=s1["headers"], json={"department": "CSE"}).status_code == 403
    assert client.put("/api/v1/profile/student", headers=t1["headers"], json={"usn": "FAKE99"}).status_code == 403

    # Teacher profile view & edit + unique faculty_id
    new_fid = f"FAC-NEW-{uuid.uuid4().hex[:4].upper()}"
    upd_t = client.put(
        "/api/v1/profile/teacher",
        headers=t1["headers"],
        json={
            "full_name": "Prof. Updated Teacher",
            "faculty_id": new_fid,
            "phone_number": "+919111122222",
            "department": "Computer Science",
            "designation": "Associate Professor",
            "college_name": "SGBIT Belagavi",
        },
    )
    assert upd_t.status_code == 200, upd_t.text
    tbody = upd_t.json()
    assert tbody["teacher_profile"]["faculty_id"] == new_fid
    assert tbody["teacher_profile"]["designation"] == "Associate Professor"

    dup_fid = client.put("/api/v1/profile/teacher", headers=t2["headers"], json={"faculty_id": new_fid})
    assert dup_fid.status_code == 400

    # Avatar upload + invalid MIME rejection + local fetch
    bad_mime = client.post(
        "/api/v1/profile/avatar",
        headers=s1["headers"],
        files={"file": ("script.txt", b"hello", "text/plain")},
    )
    assert bad_mime.status_code == 400

    png_bytes = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00\x1f\x15c4"
    up_avatar = client.post(
        "/api/v1/profile/avatar",
        headers=s1["headers"],
        files={"file": ("avatar.png", png_bytes, "image/png")},
    )
    assert up_avatar.status_code == 200, up_avatar.text
    avatar_url = up_avatar.json()["avatar_url"]
    assert avatar_url
    if avatar_url.startswith("/api/v1/profile/avatar/"):
        fetch_av = client.get(avatar_url)
        assert fetch_av.status_code == 200

    # Password change rejects wrong current password, allows valid update & new login
    bad_pw = client.post(
        "/api/v1/profile/change-password",
        headers=s1["headers"],
        json={"current_password": "WrongPassword", "new_password": "NewStrongPassword#99"},
    )
    assert bad_pw.status_code == 400

    ok_pw = client.post(
        "/api/v1/profile/change-password",
        headers=s1["headers"],
        json={"current_password": s1["password"], "new_password": "NewStrongPassword#99"},
    )
    assert ok_pw.status_code == 200

    relogin = client.post(
        "/api/v1/auth/login",
        json={"email": s1["email"], "password": "NewStrongPassword#99"},
    )
    assert relogin.status_code == 200


def test_classroom_and_exam_access_code_bypass_prevention_and_rate_limit():
    teacher = _register_and_login("teacher")
    student = _register_and_login("student")
    outsider = _register_and_login("student")

    # 1. Create classroom + verify join-code disable & regenerate
    cls_res = client.post(
        "/api/v1/classrooms",
        headers=teacher["headers"],
        json={"title": "Security & Systems", "subject_code": "CS701"},
    )
    assert cls_res.status_code == 201
    classroom = cls_res.json()
    cid = classroom["id"]
    old_code = classroom["join_code"]

    # Disable join code -> student cannot join
    dis_cls = client.patch(
        f"/api/v1/classrooms/{cid}/join-code-status",
        headers=teacher["headers"],
        json={"enabled": False},
    )
    assert dis_cls.status_code == 200
    assert dis_cls.json()["is_join_code_enabled"] is False
    assert client.post("/api/v1/classrooms/join", headers=student["headers"], json={"join_code": old_code}).status_code == 403

    # Regenerate join code -> old code invalid, new code works + join code masked on student response
    reg_cls = client.post(f"/api/v1/classrooms/{cid}/regenerate-code", headers=teacher["headers"])
    assert reg_cls.status_code == 200
    new_code = reg_cls.json()["join_code"]
    assert new_code != old_code
    assert client.post("/api/v1/classrooms/join", headers=student["headers"], json={"join_code": old_code}).status_code == 404

    ok_cls_join = client.post("/api/v1/classrooms/join", headers=student["headers"], json={"join_code": new_code})
    assert ok_cls_join.status_code == 200
    assert ok_cls_join.json()["join_code"] == "******"

    # Rate limit invalid class code attempts
    rate_user = _register_and_login("student")
    statuses = [
        client.post("/api/v1/classrooms/join", headers=rate_user["headers"], json={"join_code": "BAD000"}).status_code
        for _ in range(10)
    ]
    assert 429 in statuses

    # 2. Teacher creates DRAFT exam with MCQ question
    ex_res = client.post(
        "/api/v1/exams",
        headers=teacher["headers"],
        json={"classroom_id": cid, "title": "Protected Exam", "duration_minutes": 30},
    )
    assert ex_res.status_code == 201
    exam = ex_res.json()
    eid = exam["id"]
    orig_exam_code = exam["exam_code"]

    q_res = client.post(
        f"/api/v1/exams/{eid}/questions",
        headers=teacher["headers"],
        json={
            "question_text": "What port does HTTPS use?",
            "question_type": "mcq",
            "options": ["80", "443", "22", "53"],
            "correct_option_index": 1,
            "marks": 5,
        },
    )
    assert q_res.status_code == 201
    qid = q_res.json()["id"]

    # Draft exam must NEVER be accessible or joinable by enrolled students
    assert client.get(f"/api/v1/exams/{eid}", headers=student["headers"]).status_code == 403
    assert client.get(f"/api/v1/exams/{eid}/questions", headers=student["headers"]).status_code == 403
    assert client.post(f"/api/v1/exams/{eid}/join", headers=student["headers"], json={"exam_code": orig_exam_code}).status_code == 403

    # Start exam -> visible in list_exams, but exam_code MUST be masked and has_joined=False
    assert client.post(f"/api/v1/exams/{eid}/start", headers=teacher["headers"]).status_code == 200
    stu_list = client.get("/api/v1/exams", headers=student["headers"])
    assert stu_list.status_code == 200
    listed_exam = next(e for e in stu_list.json() if e["id"] == eid)
    assert listed_exam["exam_code"] == "******"
    assert listed_exam["has_joined"] is False

    stu_detail = client.get(f"/api/v1/exams/{eid}", headers=student["headers"])
    assert stu_detail.status_code == 200
    assert stu_detail.json()["exam_code"] == "******"
    assert stu_detail.json()["has_joined"] is False

    # Direct bypass WITHOUT joining must return 403 across ALL sensitive endpoints
    assert client.get(f"/api/v1/exams/{eid}/questions", headers=student["headers"]).status_code == 403
    assert client.get(f"/api/v1/exams/{eid}/answers", headers=student["headers"]).status_code == 403
    assert client.post(
        f"/api/v1/exams/{eid}/answers",
        headers=student["headers"],
        json={"question_id": qid, "selected_option_index": 1},
    ).status_code == 403
    assert client.post(
        f"/api/v1/exams/{eid}/evaluate-code",
        headers=student["headers"],
        json={"question_id": qid, "language": "python", "code": "print(1)"},
    ).status_code == 403
    assert client.post(f"/api/v1/exams/{eid}/submit", headers=student["headers"], json={"answers": []}).status_code == 403
    assert client.post(f"/api/v1/exams/{eid}/tab-switch", headers=student["headers"], json={"event_id": "e1"}).status_code == 403
    assert client.post(f"/api/v1/exams/{eid}/request-unlock", headers=student["headers"], json={}).status_code == 403
    assert client.post(f"/api/v1/media/{eid}/token", headers=student["headers"]).status_code == 403
    assert client.post(f"/api/v1/media/{eid}/stream-state", headers=student["headers"], json={"is_camera": False}).status_code == 403

    # Teacher disables then regenerates exam PIN -> outsider still blocked
    assert client.patch(f"/api/v1/exams/{eid}/access-code-status", headers=teacher["headers"], json={"enabled": False}).status_code == 200
    assert client.post(f"/api/v1/exams/{eid}/join", headers=student["headers"], json={"exam_code": orig_exam_code}).status_code == 403

    reg_ex = client.post(f"/api/v1/exams/{eid}/regenerate-code", headers=teacher["headers"])
    assert reg_ex.status_code == 200
    new_exam_code = reg_ex.json()["exam_code"]
    assert new_exam_code != orig_exam_code

    # Outsider not in classroom cannot join even with valid PIN
    assert client.post("/api/v1/exams/join-by-code", headers=outsider["headers"], json={"exam_code": new_exam_code}).status_code == 403

    # Old code fails, valid new PIN succeeds via /join-by-code
    assert client.post(f"/api/v1/exams/{eid}/join", headers=student["headers"], json={"exam_code": orig_exam_code}).status_code == 400
    join_ok = client.post("/api/v1/exams/join-by-code", headers=student["headers"], json={"exam_code": new_exam_code})
    assert join_ok.status_code == 200
    assert join_ok.json()["has_joined"] is True
    assert join_ok.json()["exam_code"] == "******"

    # Now student can read sanitized questions and submit
    q_after = client.get(f"/api/v1/exams/{eid}/questions", headers=student["headers"])
    assert q_after.status_code == 200
    assert q_after.json()[0]["correct_option_index"] is None

    sub_ok = client.post(
        f"/api/v1/exams/{eid}/submit",
        headers=student["headers"],
        json={"answers": [{"question_id": qid, "selected_option_index": 1}]},
    )
    assert sub_ok.status_code == 200


def test_webrtc_turn_and_stun_ice_configuration():
    orig_url = settings.WEBRTC_TURN_URL
    orig_user = settings.WEBRTC_TURN_USERNAME
    orig_cred = settings.WEBRTC_TURN_CREDENTIAL
    try:
        settings.WEBRTC_TURN_URL = "turn:turn.examguard.example.com:3478"
        settings.WEBRTC_TURN_USERNAME = "turnuser"
        settings.WEBRTC_TURN_CREDENTIAL = "turnsecret"

        cfg = generate_webrtc_session_config(
            user_id="u1",
            user_name="Student One",
            role="student",
            room_name="room-1",
            exam_id="ex-1",
        )
        urls_list = [entry["urls"] for entry in cfg["ice_servers"]]
        assert any("turn:turn.examguard.example.com:3478" == u for u in urls_list)
        turn_entry = next(e for e in cfg["ice_servers"] if e["urls"] == "turn:turn.examguard.example.com:3478")
        assert turn_entry["username"] == "turnuser"
        assert turn_entry["credential"] == "turnsecret"
    finally:
        settings.WEBRTC_TURN_URL = orig_url
        settings.WEBRTC_TURN_USERNAME = orig_user
        settings.WEBRTC_TURN_CREDENTIAL = orig_cred
