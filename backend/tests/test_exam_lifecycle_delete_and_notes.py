import io
import uuid
from fastapi.testclient import TestClient
from backend.app.main import app
from backend.app.core.config import settings

client = TestClient(app)


def _register_and_login(prefix: str, role: str):
    unique = uuid.uuid4().hex[:8]
    email = f"{prefix}_{unique}@satark.edu"
    password = "SecurePassword123!"
    payload = {
        "email": email,
        "password": password,
        "full_name": f"{prefix.replace('_', ' ').title()} {unique}",
        "role": role,
    }
    if role == "teacher":
        payload["teacher_provisioning_key"] = settings.TEACHER_PROVISIONING_KEY
    reg = client.post("/api/v1/auth/register", json=payload)
    assert reg.status_code == 201, reg.text

    login = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert login.status_code == 200, login.text
    token = login.json()["access_token"]
    return reg.json(), {"Authorization": f"Bearer {token}"}


def test_exam_delete_hard_vs_safe_archive_and_student_blocking():
    teacher, t_headers = _register_and_login("t_arch", "teacher")
    _, other_t_headers = _register_and_login("t_other", "teacher")
    student, s_headers = _register_and_login("s_arch", "student")

    cls_res = client.post("/api/v1/classrooms", headers=t_headers, json={
        "title": "Networks Architecture",
        "subject_code": "CS-410",
        "description": "Core networking",
    })
    assert cls_res.status_code == 201
    classroom_id = cls_res.json()["id"]
    join_code = cls_res.json()["join_code"]

    assert client.post("/api/v1/classrooms/join", headers=s_headers, json={"join_code": join_code}).status_code == 200

    # 1) Empty draft exam -> hard deleted
    draft_res = client.post("/api/v1/exams", headers=t_headers, json={
        "classroom_id": classroom_id,
        "title": "Disposable Draft Exam",
        "duration_minutes": 30,
    })
    assert draft_res.status_code == 201
    draft_id = draft_res.json()["id"]

    # Unauthorized delete attempts
    assert client.delete(f"/api/v1/exams/{draft_id}", headers=s_headers).status_code == 403
    assert client.delete(f"/api/v1/exams/{draft_id}", headers=other_t_headers).status_code == 403

    del_draft = client.delete(f"/api/v1/exams/{draft_id}", headers=t_headers)
    assert del_draft.status_code == 200, del_draft.text
    assert del_draft.json()["status"] == "deleted"
    assert del_draft.json()["deleted"] is True
    assert client.get(f"/api/v1/exams/{draft_id}", headers=t_headers).status_code == 404

    # 2) Exam with submission -> safely archived & blocked from student access
    ex_res = client.post("/api/v1/exams", headers=t_headers, json={
        "classroom_id": classroom_id,
        "title": "TCP Routing Evaluation",
        "duration_minutes": 45,
        "policy_config": {"strict_mode": True},
    })
    assert ex_res.status_code == 201
    exam_id = ex_res.json()["id"]
    exam_code = ex_res.json()["exam_code"]

    q_res = client.post(f"/api/v1/exams/{exam_id}/questions", headers=t_headers, json={
        "question_text": "Which protocol provides reliable byte-stream delivery?",
        "question_type": "mcq",
        "options": ["UDP", "TCP", "ICMP", "ARP"],
        "correct_option_index": 1,
        "marks": 10,
        "order_num": 1,
    })
    assert q_res.status_code == 201
    q_id = q_res.json()["id"]

    assert client.post(f"/api/v1/exams/{exam_id}/start", headers=t_headers).status_code == 200
    assert client.post(f"/api/v1/exams/{exam_id}/join", headers=s_headers, json={"exam_code": exam_code}).status_code == 200
    sub_res = client.post(f"/api/v1/exams/{exam_id}/submit", headers=s_headers, json={
        "answers": [{"question_id": q_id, "selected_option_index": 1}]
    })
    assert sub_res.status_code == 200
    sub_id = sub_res.json()["id"]

    stats_before = client.get("/api/v1/exams/dashboard/stats", headers=t_headers)
    assert stats_before.status_code == 200
    assert stats_before.json()["submissions_by_exam"].get(exam_id) == 1

    # Archive active/ended exam with submission
    del_arch = client.delete(f"/api/v1/exams/{exam_id}", headers=t_headers)
    assert del_arch.status_code == 200, del_arch.text
    assert del_arch.json()["status"] == "archived"
    assert del_arch.json()["archived"] is True

    # Removed from teacher and student dashboards + dashboard stats
    t_list_ids = [e["id"] for e in client.get("/api/v1/exams", headers=t_headers).json()]
    s_list_ids = [e["id"] for e in client.get("/api/v1/exams", headers=s_headers).json()]
    assert exam_id not in t_list_ids
    assert exam_id not in s_list_ids

    stats_after = client.get("/api/v1/exams/dashboard/stats", headers=t_headers)
    assert stats_after.status_code == 200
    assert exam_id not in stats_after.json()["submissions_by_exam"]

    # Direct URL/API access blocked across exam routes
    assert client.get(f"/api/v1/exams/{exam_id}", headers=s_headers).status_code == 404
    assert client.get(f"/api/v1/exams/{exam_id}/questions", headers=s_headers).status_code == 404
    assert client.get(f"/api/v1/exams/{exam_id}/answers", headers=s_headers).status_code == 404
    assert client.get(f"/api/v1/exams/{exam_id}/submissions", headers=s_headers).status_code == 404
    assert client.get(f"/api/v1/exams/{exam_id}/submissions/{sub_id}/review", headers=s_headers).status_code == 404
    assert client.get(f"/api/v1/exams/{exam_id}/submissions/{sub_id}/pdf", headers=s_headers).status_code == 404
    assert client.get(f"/api/v1/reports/exams/{exam_id}/submissions/{sub_id}/pdf", headers=s_headers).status_code == 404
    assert client.post(f"/api/v1/media/{exam_id}/token", headers=s_headers, json={"can_publish": True}).status_code == 404


def test_submit_auto_stops_media_and_hides_results_until_published():
    _, t_headers = _register_and_login("t_sub", "teacher")
    student, s_headers = _register_and_login("s_sub", "student")

    cls_res = client.post("/api/v1/classrooms", headers=t_headers, json={
        "title": "Compiler Design",
        "subject_code": "CS-502",
    })
    classroom_id = cls_res.json()["id"]
    client.post("/api/v1/classrooms/join", headers=s_headers, json={"join_code": cls_res.json()["join_code"]})

    ex_res = client.post("/api/v1/exams", headers=t_headers, json={
        "classroom_id": classroom_id,
        "title": "Parsing & Codegen Test",
        "duration_minutes": 40,
        "policy_config": {"require_camera": True, "require_screen_share": True},
    })
    exam_id = ex_res.json()["id"]
    exam_code = ex_res.json()["exam_code"]

    q_res = client.post(f"/api/v1/exams/{exam_id}/questions", headers=t_headers, json={
        "question_text": "Which parser handles LL(1) grammars without backtracking?",
        "question_type": "mcq",
        "options": ["Recursive Descent Predictive", "CYK", "Earley", "SLR(1)"],
        "correct_option_index": 0,
        "marks": 5,
        "order_num": 1,
        "explanation": "Predictive LL(1) uses 1 lookahead token.",
    })
    q_id = q_res.json()["id"]

    assert client.post(f"/api/v1/exams/{exam_id}/start", headers=t_headers).status_code == 200
    assert client.post(f"/api/v1/exams/{exam_id}/join", headers=s_headers, json={"exam_code": exam_code}).status_code == 200

    # Student starts camera + screen share stream
    stream_up = client.post(f"/api/v1/media/{exam_id}/stream-state", headers=s_headers, json={
        "is_sharing": True,
        "is_camera": True,
        "is_camera_streaming": True,
        "camera_status": "enabled",
        "connection_status": "connected",
    })
    assert stream_up.status_code == 200, stream_up.text

    ov_before = client.get(f"/api/v1/media/{exam_id}/overview", headers=t_headers)
    assert ov_before.status_code == 200
    stu_ov_before = next(s for s in ov_before.json()["students"] if s["student_id"] == student["id"])
    assert stu_ov_before["connection_status"] == "connected"
    assert stu_ov_before["is_sharing_screen"] is True
    assert stu_ov_before["is_camera_streaming"] is True

    # Student submits exam
    sub_res = client.post(f"/api/v1/exams/{exam_id}/submit", headers=s_headers, json={
        "answers": [{"question_id": q_id, "selected_option_index": 0}]
    })
    assert sub_res.status_code == 200, sub_res.text
    sub_data = sub_res.json()
    sub_id = sub_data["id"]

    # Marks must remain masked until teacher publishes results
    assert sub_data["score"] is None
    assert sub_data["total_marks"] is None
    assert sub_data["percentage"] is None
    assert sub_data["is_passed"] is None

    me_before = client.get(f"/api/v1/exams/{exam_id}/submissions", headers=s_headers)
    assert me_before.status_code == 200
    assert len(me_before.json()) == 1
    assert me_before.json()[0]["score"] is None

    # Media stream state is automatically cleared and disconnected after submission
    ov_after = client.get(f"/api/v1/media/{exam_id}/overview", headers=t_headers)
    assert ov_after.status_code == 200
    stu_ov_after = next(s for s in ov_after.json()["students"] if s["student_id"] == student["id"])
    assert stu_ov_after["connection_status"] == "offline"
    assert stu_ov_after["is_sharing_screen"] is False
    assert stu_ov_after["is_camera_streaming"] is False

    # Student cannot re-acquire media token, and stream-state forces disconnected after submission
    assert client.post(f"/api/v1/media/{exam_id}/token", headers=s_headers, json={"can_publish": True}).status_code == 400
    forced_off = client.post(f"/api/v1/media/{exam_id}/stream-state", headers=s_headers, json={
        "is_sharing": True,
        "connection_status": "connected",
    })
    assert forced_off.status_code == 200
    assert forced_off.json()["is_sharing"] is False
    assert forced_off.json()["is_camera"] is False
    assert forced_off.json()["is_camera_streaming"] is False
    assert forced_off.json()["camera_status"] == "disabled"
    ov_still_off = client.get(f"/api/v1/media/{exam_id}/overview", headers=t_headers).json()
    stu_still_off = next(s for s in ov_still_off["students"] if s["student_id"] == student["id"])
    assert stu_still_off["connection_status"] == "offline"

    # Even if teacher ends exam before publishing, correct_option_index must NOT leak
    assert client.post(f"/api/v1/exams/{exam_id}/end", headers=t_headers).status_code == 200
    q_blocked = client.get(f"/api/v1/exams/{exam_id}/questions", headers=s_headers)
    assert q_blocked.status_code == 403

    # Publish results -> student now sees score + review
    pub_res = client.post(f"/api/v1/exams/{exam_id}/publish-results", headers=t_headers, json={"passing_percentage": 50})
    assert pub_res.status_code == 200
    assert pub_res.json()["is_results_published"] is True

    me_after = client.get(f"/api/v1/exams/{exam_id}/submissions", headers=s_headers)
    assert me_after.status_code == 200
    assert len(me_after.json()) == 1
    assert me_after.json()[0]["score"] == 5
    assert me_after.json()[0]["is_passed"] is True

    rev_after = client.get(f"/api/v1/exams/{exam_id}/submissions/{sub_id}/review", headers=s_headers)
    assert rev_after.status_code == 200
    assert rev_after.json()["score"] == 5


def test_teacher_end_exam_finalizes_saved_answers_and_blocks_reentry():
    _, t_headers = _register_and_login("t_end", "teacher")
    student, s_headers = _register_and_login("s_end", "student")

    cls_res = client.post("/api/v1/classrooms", headers=t_headers, json={
        "title": "Operating Systems",
        "subject_code": "CS-304",
    })
    classroom_id = cls_res.json()["id"]
    client.post("/api/v1/classrooms/join", headers=s_headers, json={"join_code": cls_res.json()["join_code"]})

    ex_res = client.post("/api/v1/exams", headers=t_headers, json={
        "classroom_id": classroom_id,
        "title": "CPU Scheduling Quiz",
        "duration_minutes": 30,
        "policy_config": {"finalize_on_end": True},
    })
    exam_id = ex_res.json()["id"]
    exam_code = ex_res.json()["exam_code"]

    q1 = client.post(f"/api/v1/exams/{exam_id}/questions", headers=t_headers, json={
        "question_text": "Which algorithm is preemptive?",
        "question_type": "mcq",
        "options": ["Round Robin", "FCFS"],
        "correct_option_index": 0,
        "marks": 5,
        "order_num": 1,
    }).json()["id"]
    q2 = client.post(f"/api/v1/exams/{exam_id}/questions", headers=t_headers, json={
        "question_text": "Default time unit of quantum?",
        "question_type": "mcq",
        "options": ["Seconds", "Milliseconds"],
        "correct_option_index": 1,
        "marks": 5,
        "order_num": 2,
    }).json()["id"]

    assert client.post(f"/api/v1/exams/{exam_id}/start", headers=t_headers).status_code == 200
    assert client.post(f"/api/v1/exams/{exam_id}/join", headers=s_headers, json={"exam_code": exam_code}).status_code == 200

    # Student saves partial answer without hitting submit, while streaming media
    assert client.post(f"/api/v1/exams/{exam_id}/answers", headers=s_headers, json={
        "question_id": q1,
        "selected_option_index": 0,
    }).status_code == 200
    assert client.post(f"/api/v1/media/{exam_id}/stream-state", headers=s_headers, json={
        "is_sharing": True,
        "is_camera": True,
        "is_camera_streaming": True,
        "connection_status": "connected",
    }).status_code == 200

    # Teacher stops examination immediately
    end_res = client.post(f"/api/v1/exams/{exam_id}/end", headers=t_headers)
    assert end_res.status_code == 200, end_res.text
    assert end_res.json()["status"] == "ended"

    # Media connections disconnected automatically
    ov = client.get(f"/api/v1/media/{exam_id}/overview", headers=t_headers).json()
    stu_ov = next(s for s in ov["students"] if s["student_id"] == student["id"])
    assert stu_ov["connection_status"] == "offline"
    assert stu_ov["is_sharing_screen"] is False
    assert stu_ov["is_camera_streaming"] is False

    # Student cannot continue answering, submit late, or re-open questions on refresh
    assert client.post(f"/api/v1/exams/{exam_id}/answers", headers=s_headers, json={
        "question_id": q2,
        "selected_option_index": 1,
    }).status_code in (400, 403)
    assert client.post(f"/api/v1/exams/{exam_id}/submit", headers=s_headers, json={"answers": []}).status_code in (400, 403)
    assert client.get(f"/api/v1/exams/{exam_id}/questions", headers=s_headers).status_code == 403

    # Saved answer was finalized for teacher review and masked until publish
    t_subs = client.get(f"/api/v1/exams/{exam_id}/submissions", headers=t_headers).json()
    assert len(t_subs) == 1
    assert t_subs[0]["score"] == 5

    s_me = client.get(f"/api/v1/exams/{exam_id}/submissions", headers=s_headers)
    assert s_me.status_code == 200
    assert len(s_me.json()) == 1
    assert s_me.json()[0]["score"] is None


def test_study_materials_topic_subject_teacher_all_and_webp():
    teacher1, t1_headers = _register_and_login("t1_note", "teacher")
    _, t2_headers = _register_and_login("t2_note", "teacher")
    _, s_enrolled_headers = _register_and_login("s1_note", "student")
    _, s_other_headers = _register_and_login("s2_note", "student")

    cls_res = client.post("/api/v1/classrooms", headers=t1_headers, json={
        "title": "Operating Systems 2026",
        "subject_code": "CS-305",
    })
    classroom_id = cls_res.json()["id"]
    client.post("/api/v1/classrooms/join", headers=s_enrolled_headers, json={"join_code": cls_res.json()["join_code"]})

    # Teacher 1 uploads published .webp note with topic & subject
    webp_bytes = io.BytesIO(b"RIFF\x24\x00\x00\x00WEBPVP8 ")
    pub_upload = client.post(
        f"/api/v1/classrooms/{classroom_id}/notes",
        headers=t1_headers,
        data={
            "title": "Virtual Memory Paging Diagram",
            "description": "TLB hit vs miss visual flow",
            "subject": "Operating Systems",
            "topic": "Paging & TLB",
            "category": "Lecture Slides",
            "is_published": "true",
        },
        files={"file": ("tlb_flow.webp", webp_bytes, "image/webp")},
    )
    assert pub_upload.status_code == 201, pub_upload.text
    pub_note = pub_upload.json()
    assert pub_note["topic"] == "Paging & TLB"
    assert pub_note["subject"] == "Operating Systems"

    # Teacher 1 uploads unpublished draft note
    draft_pdf = io.BytesIO(b"%PDF-1.4 draft handout")
    draft_upload = client.post(
        f"/api/v1/classrooms/{classroom_id}/notes",
        headers=t1_headers,
        data={
            "title": "Unpublished Quiz Keys",
            "subject": "Operating Systems",
            "topic": "Midterm Prep",
            "category": "Reference",
            "is_published": "false",
        },
        files={"file": ("keys.pdf", draft_pdf, "application/pdf")},
    )
    assert draft_upload.status_code == 201, draft_upload.text

    # Teacher 1 sees both in /notes/teacher/all; Teacher 2 sees none
    t1_all = client.get("/api/v1/notes/teacher/all", headers=t1_headers)
    assert t1_all.status_code == 200
    assert len(t1_all.json()) == 2
    t2_all = client.get("/api/v1/notes/teacher/all", headers=t2_headers)
    assert t2_all.status_code == 200
    assert len(t2_all.json()) == 0

    # Student enrolled notes: filters by subject, excludes drafts, includes teacher_name & topic
    s_notes = client.get("/api/v1/notes/student/enrolled?subject=Operating", headers=s_enrolled_headers)
    assert s_notes.status_code == 200
    assert len(s_notes.json()) == 1
    assert s_notes.json()[0]["id"] == pub_note["id"]
    assert s_notes.json()[0]["topic"] == "Paging & TLB"
    assert s_notes.json()[0]["teacher_name"] == teacher1["full_name"]

    assert client.get("/api/v1/notes/student/enrolled?subject=Chemistry", headers=s_enrolled_headers).json() == []

    # Authorization: unenrolled student blocked from viewing or downloading
    assert client.get("/api/v1/notes/student/enrolled", headers=s_other_headers).json() == []
    assert client.get(f"/api/v1/notes/{pub_note['id']}/download", headers=s_other_headers).status_code == 403

    # Enrolled student can download .webp
    dl = client.get(f"/api/v1/notes/{pub_note['id']}/download", headers=s_enrolled_headers)
    assert dl.status_code == 200
    assert dl.headers["content-type"].startswith("image/webp")



def test_cloud_cors_allows_netlify_and_vercel_rejects_untrusted():
    from backend.app.core.config import Settings

    # Upgrade legacy template regex automatically so Netlify & Vercel both work
    s_legacy = Settings(CORS_ORIGIN_REGEX=r"^https://.*\.vercel\.app$")
    assert "netlify\\.app" in s_legacy.effective_cors_origin_regex()

    # Preflight checks against configured FastAPI app
    for origin in [
        "https://sensational-scone-5ab780.netlify.app",
        "https://nishtha-student.vercel.app",
        "http://172.20.10.4:5173",
    ]:
        res = client.options(
            "/api/v1/auth/register",
            headers={
                "Origin": origin,
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "content-type",
            },
        )
        assert res.status_code == 200, f"CORS rejected {origin}: {res.text}"
        assert res.headers.get("access-control-allow-origin") == origin

    evil = client.options(
        "/api/v1/auth/register",
        headers={
            "Origin": "https://netlify.app.evil-attacker.com",
            "Access-Control-Request-Method": "POST",
        },
    )
    assert evil.status_code == 400
