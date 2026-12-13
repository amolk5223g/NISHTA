import uuid
from fastapi.testclient import TestClient
from backend.app.main import app

client = TestClient(app)


def _create_verified_teacher_and_student():
    uid = uuid.uuid4().hex[:8]
    t_email = f"coding_teacher_{uid}@example.com"
    s_email = f"coding_student_{uid}@example.com"
    s_usn = f"1CR24CS{uid[:4].upper()}"

    t_reg = client.post("/api/v1/auth/register", json={
        "email": t_email,
        "password": "Password123!",
        "full_name": "Strict Eval Teacher",
        "role": "teacher",
        "teacher_provisioning_key": "TEACHER-SECURE-KEY-2026"
    })
    assert t_reg.status_code in (200, 201), t_reg.text
    t_login = client.post("/api/v1/auth/login", json={"email": t_email, "password": "Password123!"})
    assert t_login.status_code == 200, t_login.text
    t_token = t_login.json()["access_token"]

    s_reg = client.post("/api/v1/auth/register", json={
        "email": s_email,
        "password": "Password123!",
        "full_name": "Strict Eval Student",
        "role": "student",
        "usn": s_usn,
    })
    assert s_reg.status_code in (200, 201), s_reg.text
    s_login = client.post("/api/v1/auth/login", json={"email": s_email, "password": "Password123!"})
    assert s_login.status_code == 200, s_login.text
    s_token = s_login.json()["access_token"]
    s_user_id = s_login.json()["user"]["id"]

    # Create classroom & enroll student
    cr_resp = client.post(
        "/api/v1/classrooms",
        json={"title": f"Coding Lab {uid}", "subject_code": "CS201"},
        headers={"Authorization": f"Bearer {t_token}"}
    )
    assert cr_resp.status_code in (200, 201), cr_resp.text
    cr = cr_resp.json()

    join_resp = client.post(
        "/api/v1/classrooms/join",
        json={"join_code": cr["join_code"]},
        headers={"Authorization": f"Bearer {s_token}"}
    )
    assert join_resp.status_code in (200, 201), join_resp.text

    return {
        "teacher_token": t_token,
        "student_token": s_token,
        "student_id": s_user_id,
        "student_usn": s_usn,
        "classroom_id": cr["id"],
    }


def _create_active_lab_exam(t_token: str, s_token: str, classroom_id: str):
    ex_resp = client.post(
        "/api/v1/exams",
        json={
            "classroom_id": classroom_id,
            "title": "Strict Coding Assessment",
            "duration_minutes": 45,
            "exam_type": "lab",
        },
        headers={"Authorization": f"Bearer {t_token}"}
    )
    assert ex_resp.status_code in (200, 201), ex_resp.text
    return ex_resp.json()


def test_strict_coding_evaluation_and_weighted_marks():
    ctx = _create_verified_teacher_and_student()
    t_hdr = {"Authorization": f"Bearer {ctx['teacher_token']}"}
    s_hdr = {"Authorization": f"Bearer {ctx['student_token']}"}

    exam = _create_active_lab_exam(ctx["teacher_token"], ctx["student_token"], ctx["classroom_id"])
    exam_id = exam["id"]

    # 1. Question with weighted public + hidden test cases (2 + 3 + 5 = 10 marks)
    q1_resp = client.post(
        f"/api/v1/exams/{exam_id}/questions",
        json={
            "title": "Sum of Two Integers",
            "question_text": "Read two space-separated integers and print their sum.",
            "question_type": "coding",
            "marks": 10,
            "input_format": "Two integers a b",
            "output_format": "Single integer a + b",
            "sample_input": "2 3",
            "sample_output": "5",
            "allowed_languages": ["python"],
            "test_cases": [
                {"input": "2 3", "expected_output": "5", "is_hidden": False, "marks": 2},
                {"input": "10 25", "expected_output": "35", "is_hidden": True, "marks": 3},
                {"input": "-4 9", "expected_output": "5", "is_hidden": True, "marks": 5},
            ],
        },
        headers=t_hdr
    )
    assert q1_resp.status_code in (200, 201), q1_resp.text
    q1 = q1_resp.json()
    assert q1["title"] == "Sum of Two Integers"
    assert q1["input_format"] == "Two integers a b"
    assert q1["output_format"] == "Single integer a + b"

    # 2. Question WITHOUT test_cases array (only sample_input / sample_output)
    q2_resp = client.post(
        f"/api/v1/exams/{exam_id}/questions",
        json={
            "title": "Square Number",
            "question_text": "Print n * n",
            "question_type": "coding",
            "marks": 5,
            "sample_input": "4",
            "sample_output": "16",
            "allowed_languages": ["python"],
            "test_cases": [],
        },
        headers=t_hdr
    )
    assert q2_resp.status_code in (200, 201), q2_resp.text
    q2 = q2_resp.json()

    # 3. Question with neither test_cases nor sample_output (compile-only must NOT pass!)
    q3_resp = client.post(
        f"/api/v1/exams/{exam_id}/questions",
        json={
            "title": "Unspecified Output",
            "question_text": "No expected output configured",
            "question_type": "coding",
            "marks": 5,
            "allowed_languages": ["python"],
            "test_cases": [],
        },
        headers=t_hdr
    )
    assert q3_resp.status_code in (200, 201), q3_resp.text
    q3 = q3_resp.json()

    # Start exam & join student
    assert client.post(f"/api/v1/exams/{exam_id}/start", headers=t_hdr).status_code == 200
    assert client.post(f"/api/v1/exams/{exam_id}/join", json={"exam_code": exam["exam_code"]}, headers=s_hdr).status_code == 200

    # Student fetches questions -> hidden test case inputs/outputs MUST be redacted
    stu_qs = client.get(f"/api/v1/exams/{exam_id}/questions", headers=s_hdr).json()
    q1_stu = next(item for item in stu_qs if item["id"] == q1["id"])
    assert len(q1_stu["test_cases"]) == 3
    hidden_cases = [tc for tc in q1_stu["test_cases"] if tc["is_hidden"]]
    assert len(hidden_cases) == 2
    for hc in hidden_cases:
        assert "input" not in hc
        assert "expected_output" not in hc

    # Wrong output program that compiles & runs with exit code 0 -> MUST score 0
    bad_eval = client.post(
        f"/api/v1/exams/{exam_id}/evaluate-code",
        json={"question_id": q1["id"], "language": "python", "code": "print('999')"},
        headers=s_hdr
    )
    assert bad_eval.status_code == 200
    bad_data = bad_eval.json()
    assert bad_data["passed"] is False
    assert bad_data["passed_test_cases"] == 0
    assert bad_data["marks_awarded"] == 0.0
    # Hidden cases must stay redacted in evaluation response
    for tc_r in bad_data["test_cases"]:
        if tc_r["is_hidden"]:
            assert tc_r["input"] == "[HIDDEN TEST CASE]"
            assert tc_r["expected_output"] == "[HIDDEN TEST CASE]"

    # Partial solution passing Case 1 ONLY (marks=2) -> must get 2.0/10 marks
    partial_code = "line = input().strip()\nprint(5 if line == '2 3' else 0)\n"
    part_eval = client.post(
        f"/api/v1/exams/{exam_id}/evaluate-code",
        json={"question_id": q1["id"], "language": "python", "code": partial_code},
        headers=s_hdr
    )
    assert part_eval.status_code == 200
    part_data = part_eval.json()
    assert part_data["passed"] is False
    assert part_data["passed_test_cases"] == 1
    assert part_data["marks_awarded"] == 2.0

    # Sample-only question must FAIL when output != sample_output
    q2_bad = client.post(
        f"/api/v1/exams/{exam_id}/evaluate-code",
        json={"question_id": q2["id"], "language": "python", "code": "print('wrong')"},
        headers=s_hdr
    ).json()
    assert q2_bad["passed"] is False
    assert q2_bad["marks_awarded"] == 0.0

    # Question without test cases or sample_output must NEVER auto-pass on print('ok')
    q3_bad = client.post(
        f"/api/v1/exams/{exam_id}/evaluate-code",
        json={"question_id": q3["id"], "language": "python", "code": "print('ok')"},
        headers=s_hdr
    ).json()
    assert q3_bad["passed"] is False
    assert q3_bad["marks_awarded"] == 0.0

    # Compilation/syntax error and infinite-loop timeout must return 0 marks without hanging
    err_eval = client.post(
        f"/api/v1/exams/{exam_id}/evaluate-code",
        json={"question_id": q1["id"], "language": "python", "code": "def broken(:\n  pass\n"},
        headers=s_hdr
    ).json()
    assert err_eval["passed"] is False
    assert err_eval["marks_awarded"] == 0.0

    # Empty code must score 0 marks cleanly
    empty_eval = client.post(
        f"/api/v1/exams/{exam_id}/evaluate-code",
        json={"question_id": q1["id"], "language": "python", "code": "   "},
        headers=s_hdr
    ).json()
    assert empty_eval["passed"] is False
    assert empty_eval["marks_awarded"] == 0.0

    # Trailing spaces/newlines handled cleanly & correct solution passes all 3 cases (10/10)
    good_q1_code = "a, b = map(int, input().split())\nprint(f'{a + b}   \\n')\n"
    good_eval = client.post(
        f"/api/v1/exams/{exam_id}/evaluate-code",
        json={"question_id": q1["id"], "language": "python", "code": good_q1_code},
        headers=s_hdr
    ).json()
    assert good_eval["passed"] is True
    assert good_eval["passed_test_cases"] == 3
    assert good_eval["marks_awarded"] == 10.0

    # Final submission: q1 passes (10), q2 gets wrong output -> MUST score 0 (total 10/20), q3 print -> 0
    sub_resp = client.post(
        f"/api/v1/exams/{exam_id}/submit",
        json={
            "answers": [
                {"question_id": q1["id"], "language": "python", "code": good_q1_code},
                {"question_id": q2["id"], "language": "python", "code": "print('0')"},
                {"question_id": q3["id"], "language": "python", "code": "print('hello')"},
            ]
        },
        headers=s_hdr
    )
    assert sub_resp.status_code == 200, sub_resp.text

    # Teacher views automatically calculated coding marks (10/20: q1=10, q2=0, q3=0)
    subs_resp = client.get(f"/api/v1/exams/{exam_id}/submissions", headers=t_hdr)
    assert subs_resp.status_code == 200, subs_resp.text
    teacher_sub = subs_resp.json()[0]
    assert teacher_sub["score"] == 10
    assert teacher_sub["total_marks"] == 20


def test_camera_status_usn_and_exam_end_stream_reset():
    ctx = _create_verified_teacher_and_student()
    t_hdr = {"Authorization": f"Bearer {ctx['teacher_token']}"}
    s_hdr = {"Authorization": f"Bearer {ctx['student_token']}"}

    exam = _create_active_lab_exam(ctx["teacher_token"], ctx["student_token"], ctx["classroom_id"])
    exam_id = exam["id"]
    assert client.post(f"/api/v1/exams/{exam_id}/start", headers=t_hdr).status_code == 200
    assert client.post(
        f"/api/v1/exams/{exam_id}/join",
        json={"exam_code": exam["exam_code"]},
        headers=s_hdr,
    ).status_code == 200

    # Student reports camera unavailable (e.g., no camera or permission denied)
    st_unavail = client.post(
        f"/api/v1/media/{exam_id}/stream-state",
        json={
            "is_sharing": False,
            "is_camera": False,
            "is_camera_streaming": False,
            "camera_status": "unavailable",
            "connection_status": "connected",
        },
        headers=s_hdr
    )
    assert st_unavail.status_code == 200, st_unavail.text
    assert st_unavail.json()["camera_status"] == "unavailable"

    ov = client.get(f"/api/v1/media/{exam_id}/overview", headers=t_hdr).json()
    card = next(c for c in ov["students"] if c["student_id"] == ctx["student_id"])
    assert card["usn"] == ctx["student_usn"]
    assert card["roll_number"] == ctx["student_usn"]
    assert card["camera_status"] == "unavailable"
    assert card["is_camera_streaming"] is False
    assert card["connection_status"] == "connected"

    # Student grants camera & screen
    st_live = client.post(
        f"/api/v1/media/{exam_id}/stream-state",
        json={
            "is_sharing": True,
            "is_camera": True,
            "is_camera_streaming": True,
            "camera_status": "enabled",
        },
        headers=s_hdr
    )
    assert st_live.status_code == 200
    ov_live = client.get(f"/api/v1/media/{exam_id}/overview", headers=t_hdr).json()
    card_live = next(c for c in ov_live["students"] if c["student_id"] == ctx["student_id"])
    assert card_live["camera_status"] == "enabled"
    assert card_live["is_camera_streaming"] is True
    assert card_live["is_sharing_screen"] is True

    # End exam resets participant stream flags cleanly
    end_resp = client.post(f"/api/v1/exams/{exam_id}/end", headers=t_hdr)
    assert end_resp.status_code == 200
    ov_end = client.get(f"/api/v1/media/{exam_id}/overview", headers=t_hdr).json()
    card_end = next(c for c in ov_end["students"] if c["student_id"] == ctx["student_id"])
    assert card_end["is_sharing_screen"] is False
    assert card_end["is_camera_streaming"] is False
    assert card_end["connection_status"] == "offline"
