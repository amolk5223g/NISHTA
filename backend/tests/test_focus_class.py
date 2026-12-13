import uuid
import sqlite3
from pathlib import Path
from fastapi.testclient import TestClient
from backend.app.main import app


def test_focus_class_lifecycle_and_distraction_alerts():
    uid = uuid.uuid4().hex[:8]
    t_email = f"fc_teacher_{uid}@example.com"
    s_email = f"fc_student_{uid}@example.com"
    pw = "FocusPass123!"
    fc_id = cls_id = t_id = s_id = None

    try:
        with TestClient(app) as client:
            # 1. Register & login teacher
            tr = client.post("/api/v1/auth/register", json={
                "email": t_email,
                "password": pw,
                "full_name": "Focus Teacher",
                "role": "teacher",
                "teacher_provisioning_key": "TEACHER-SECURE-KEY-2026",
            })
            assert tr.status_code == 201
            t_id = tr.json()["id"]
            t_tok = client.post("/api/v1/auth/login", json={"email": t_email, "password": pw}).json()["access_token"]
            t_hdr = {"Authorization": f"Bearer {t_tok}"}

            # 2. Register & login student
            sr = client.post("/api/v1/auth/register", json={
                "email": s_email,
                "password": pw,
                "full_name": "Focus Student",
                "role": "student",
            })
            assert sr.status_code == 201
            s_id = sr.json()["id"]
            s_tok = client.post("/api/v1/auth/login", json={"email": s_email, "password": pw}).json()["access_token"]
            s_hdr = {"Authorization": f"Bearer {s_tok}"}

            # 3. Create classroom & enroll student
            cls = client.post("/api/v1/classrooms", json={
                "title": f"CN Focus Room {uid}",
                "description": "Focus class test",
            }, headers=t_hdr).json()
            cls_id = cls["id"]
            assert client.post("/api/v1/classrooms/join", json={"join_code": cls["join_code"]}, headers=s_hdr).status_code == 200

            # 4. Teacher opens Focus Class Lobby
            fc_res = client.post("/api/v1/focus/classes", json={
                "classroom_id": cls_id,
                "title": f"Unit 3 Focus Class {uid}",
                "duration_minutes": 30,
                "require_camera": True,
                "allow_tab_switch": False,
                "start_immediately": False,
            }, headers=t_hdr)
            assert fc_res.status_code == 201
            fc = fc_res.json()
            fc_id = fc["id"]
            assert fc["status"] == "waiting"

            # 5. Student lists & joins Focus Class Lobby via code
            s_list = client.get("/api/v1/focus/classes", headers=s_hdr).json()
            assert any(c["id"] == fc_id for c in s_list)

            join_res = client.post("/api/v1/focus/classes/join-by-code", json={"class_code": fc["class_code"]}, headers=s_hdr)
            assert join_res.status_code == 200
            assert join_res.json()["my_participant_status"] == "joined"

            # 6. Teacher starts Focus Class -> student auto-receives active FocusSession
            start_res = client.post(f"/api/v1/focus/classes/{fc_id}/start", headers=t_hdr)
            assert start_res.status_code == 200
            assert start_res.json()["status"] == "active"

            fc_student = client.get(f"/api/v1/focus/classes/{fc_id}", headers=s_hdr).json()
            sess_id = fc_student["my_session_id"]
            assert sess_id is not None

            # 7. Student reports focused presence
            pres = client.post(f"/api/v1/focus/sessions/{sess_id}/presence", json={
                "presence_status": "focused",
                "actual_focus_seconds": 12,
            }, headers=s_hdr)
            assert pres.status_code == 200
            assert pres.json()["presence_status"] == "focused"

            # 8. Student switches tab & moves away from desk -> Teacher notified & alerted
            d1 = client.post(f"/api/v1/focus/sessions/{sess_id}/distraction", json={
                "event_type": "tab_switch",
                "description": "Opened YouTube tab",
            }, headers=s_hdr)
            assert d1.status_code == 200
            assert d1.json()["tab_switch_count"] == 1

            d2 = client.post(f"/api/v1/focus/sessions/{sess_id}/distraction", json={
                "event_type": "moved_from_desk",
                "description": "No face detected for 6s",
            }, headers=s_hdr)
            assert d2.status_code == 200
            assert d2.json()["away_from_desk_count"] == 1
            assert d2.json()["focus_score"] < 100

            # 9. Verify Teacher Roster, Focus Class Alerts & Teacher Notifications
            parts = client.get(f"/api/v1/focus/classes/{fc_id}/participants", headers=t_hdr).json()
            assert len(parts) == 1
            assert parts[0]["tab_switch_count"] == 1
            assert parts[0]["away_from_desk_count"] == 1
            assert parts[0]["presence_status"] == "moved_from_desk"

            alerts = client.get(f"/api/v1/focus/classes/{fc_id}/alerts", headers=t_hdr).json()
            assert len(alerts) == 2
            assert {a["alert_type"] for a in alerts} == {"tab_switch", "moved_from_desk"}

            notifs = client.get("/api/v1/notifications", headers=t_hdr).json()
            assert any(n["notification_type"] == "focus_tab_switch" for n in notifs)
            assert any(n["notification_type"] == "focus_moved_from_desk" for n in notifs)

            # Acknowledge & end Focus Class
            ack = client.post(f"/api/v1/focus/alerts/{alerts[0]['id']}/acknowledge", headers=t_hdr)
            assert ack.status_code == 200
            assert ack.json()["is_acknowledged"] is True

            end_res = client.post(f"/api/v1/focus/classes/{fc_id}/end", headers=t_hdr)
            assert end_res.status_code == 200
            assert end_res.json()["status"] == "ended"
    finally:
        db_path = Path(__file__).resolve().parents[2] / "data" / "satark.db"
        if db_path.exists():
            con = sqlite3.connect(str(db_path))
            if fc_id:
                con.execute("DELETE FROM focus_class_alerts WHERE focus_class_id = ?", (fc_id,))
                con.execute("DELETE FROM focus_class_participants WHERE focus_class_id = ?", (fc_id,))
                con.execute("DELETE FROM focus_sessions WHERE focus_class_id = ?", (fc_id,))
                con.execute("DELETE FROM focus_classes WHERE id = ?", (fc_id,))
            if cls_id:
                con.execute("DELETE FROM classroom_enrollments WHERE classroom_id = ?", (cls_id,))
                con.execute("DELETE FROM classrooms WHERE id = ?", (cls_id,))
            for uid_row in [x for x in (t_id, s_id) if x]:
                con.execute("DELETE FROM activity_events WHERE student_id = ?", (uid_row,))
                con.execute("DELETE FROM notifications WHERE user_id = ?", (uid_row,))
                con.execute("DELETE FROM audit_logs WHERE actor_user_id = ?", (uid_row,))
            ids = [x for x in (t_id, s_id) if x]
            if ids:
                con.execute(f"DELETE FROM users WHERE id IN ({','.join('?' * len(ids))})", ids)
            con.commit()
            con.close()
