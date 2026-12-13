import os
import time
import socket
import json
import urllib.request
from urllib.parse import urlparse
from pathlib import Path
from sqlalchemy import create_engine, event, text, exc as sqla_exc
from sqlalchemy.engine import Engine
from sqlalchemy.orm import declarative_base, sessionmaker
from backend.app.core.config import settings

# Determine workspace root
PROJECT_ROOT = Path(__file__).resolve().parent.parent.parent.parent
DEFAULT_SQLITE_PATH = PROJECT_ROOT / "data" / "satark.db"


def _resolve_supabase_ipv6_fallback(hostname: str, port: int) -> str | None:
    """Resolve IPv6 AAAA cleanly (with DNS-over-HTTPS fallback) for db.*.supabase.co hosts."""
    try:
        infos = socket.getaddrinfo(hostname, port, type=socket.SOCK_STREAM)
        # If OS DNS returned IPv6-only, pin hostaddr so intermittent Windows DNS drops don't break pooled conns
        if infos and all(i[0] == socket.AF_INET6 for i in infos):
            return infos[0][4][0]
        return None
    except OSError:
        try:
            url = f"https://dns.google/resolve?name={hostname}&type=AAAA"
            with urllib.request.urlopen(url, timeout=4.0) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            for ans in data.get("Answer", []):
                if ans.get("type") == 28 and ans.get("data"):
                    return ans["data"]
        except Exception:
            pass
    return None


# Normalize database URL
db_url = settings.DATABASE_URL or f"sqlite:///{DEFAULT_SQLITE_PATH.as_posix()}"

if db_url.startswith("sqlite"):
    # If using relative sqlite path, anchor to project root data directory
    if "satark.db" in db_url or "smart_classroom.db" in db_url:
        db_url = f"sqlite:///{DEFAULT_SQLITE_PATH.as_posix()}"
    connect_args = {"check_same_thread": False, "timeout": 15}
    pool_kwargs = {}
elif db_url.startswith("postgresql") or db_url.startswith("postgres://"):
    if db_url.startswith("postgres://"):
        db_url = db_url.replace("postgres://", "postgresql+psycopg2://", 1)
    elif db_url.startswith("postgresql://"):
        db_url = db_url.replace("postgresql://", "postgresql+psycopg2://", 1)
    connect_args = {"connect_timeout": 10}
    if ("supabase" in db_url or "pooler" in db_url) and "sslmode=" not in db_url:
        connect_args["sslmode"] = "require"
    if "hostaddr=" not in db_url:
        parsed = urlparse(db_url.replace("postgresql+psycopg2://", "postgresql://"))
        if parsed.hostname and parsed.hostname.startswith("db.") and "supabase.co" in parsed.hostname:
            ip6 = _resolve_supabase_ipv6_fallback(parsed.hostname, parsed.port or 5432)
            if ip6:
                connect_args["hostaddr"] = ip6
    pool_kwargs = {
        "pool_pre_ping": False,
        "pool_size": 10,
        "max_overflow": 20,
        "pool_recycle": 240
    }
else:
    connect_args = {}
    pool_kwargs = {}

engine = create_engine(
    db_url,
    connect_args=connect_args,
    echo=False,
    **pool_kwargs
)


@event.listens_for(engine, "checkout")
def _ping_idle_postgres_connection(dbapi_connection, connection_record, connection_proxy):
    """Only pre-ping PostgreSQL connections that sat idle >= 30s (saves ~200ms RTT per active API request)."""
    if engine.dialect.name != "postgresql":
        return
    last_used = connection_record.info.get("last_used")
    now_mono = time.monotonic()
    if last_used is not None and (now_mono - last_used) < 30.0:
        return
    try:
        cursor = dbapi_connection.cursor()
        cursor.execute("SELECT 1")
        cursor.close()
    except Exception:
        raise sqla_exc.DisconnectionError()


@event.listens_for(engine, "checkin")
def _record_postgres_checkin(dbapi_connection, connection_record):
    if engine.dialect.name == "postgresql":
        connection_record.info["last_used"] = time.monotonic()


# Enable SQLite foreign key constraints, WAL mode, and busy timeout (only for SQLite)
@event.listens_for(Engine, "connect")
def set_sqlite_pragma(dbapi_connection, connection_record):
    if type(dbapi_connection).__module__.startswith("sqlite3"):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.execute("PRAGMA busy_timeout=5000")
        cursor.execute("PRAGMA synchronous=NORMAL")
        cursor.close()


SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base = declarative_base()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def init_db():
    # Ensure data directory exists
    DEFAULT_SQLITE_PATH.parent.mkdir(parents=True, exist_ok=True)

    # Import all models to register with Base.metadata
    import backend.app.models  # noqa: F401

    if engine.dialect.name == "sqlite":
        with engine.begin() as conn:
            tables = {
                r[0]
                for r in conn.execute(
                    text("SELECT name FROM sqlite_master WHERE type='table';")
                ).fetchall()
            }
            views = {
                r[0]
                for r in conn.execute(
                    text("SELECT name FROM sqlite_master WHERE type='view';")
                ).fetchall()
            }
            if "profiles" in views:
                conn.execute(text("DROP VIEW IF EXISTS profiles;"))
            if "users" in tables and "profiles" not in tables:
                conn.execute(text("PRAGMA legacy_alter_table=OFF;"))
                conn.execute(text("ALTER TABLE users RENAME TO profiles;"))

            # Recreate empty legacy exam_questions if correct_option_index was NOT NULL
            if "exam_questions" in tables:
                info = conn.execute(text("PRAGMA table_info(exam_questions);")).fetchall()
                cnt = conn.execute(text("SELECT COUNT(*) FROM exam_questions;")).fetchone()[0]
                if cnt == 0 and any(r[1] == "correct_option_index" and r[3] == 1 for r in info):
                    conn.execute(text("DROP TABLE exam_questions;"))

    Base.metadata.create_all(bind=engine)

    # Incremental column migrations across SQLite and PostgreSQL
    with engine.begin() as conn:
        if engine.dialect.name == "sqlite":
            conn.execute(text("CREATE VIEW IF NOT EXISTS users AS SELECT * FROM profiles;"))

            def _migrate_col(table: str, col: str, col_type: str):
                try:
                    res = conn.execute(text(f"PRAGMA table_info({table});")).fetchall()
                    cols = [r[1] for r in res]
                    if cols and col not in cols:
                        conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {col} {col_type};"))
                except Exception:
                    pass

            _migrate_col("profiles", "phone_number", "VARCHAR(30)")
            _migrate_col("profiles", "face_enrolled", "BOOLEAN DEFAULT 0 NOT NULL")
            _migrate_col("profiles", "face_biometric_data", "TEXT")
            _migrate_col("profiles", "face_recovery_code_hash", "VARCHAR(255)")
            _migrate_col("profiles", "hashed_password", "VARCHAR(255)")

            _migrate_col("student_profiles", "usn", "VARCHAR(50)")
            _migrate_col("student_profiles", "phone_number", "VARCHAR(30)")
            _migrate_col("student_profiles", "college_name", "VARCHAR(150)")
            _migrate_col("student_profiles", "department", "VARCHAR(100)")
            _migrate_col("student_profiles", "division", "VARCHAR(20)")
            _migrate_col("student_profiles", "updated_at", "DATETIME")
            conn.execute(text("UPDATE student_profiles SET updated_at = created_at WHERE updated_at IS NULL;"))
            conn.execute(text("CREATE UNIQUE INDEX IF NOT EXISTS ix_student_profiles_usn ON student_profiles(usn);"))

            _migrate_col("teacher_profiles", "phone_number", "VARCHAR(30)")

            _migrate_col("classrooms", "join_code_hash", "VARCHAR(128)")
            _migrate_col("classrooms", "is_join_code_enabled", "BOOLEAN DEFAULT 1 NOT NULL")

            _migrate_col("exam_sessions", "exam_type", "VARCHAR(20) DEFAULT 'normal'")
            _migrate_col("exam_sessions", "exam_code_hash", "VARCHAR(128)")
            _migrate_col("exam_sessions", "is_access_code_enabled", "BOOLEAN DEFAULT 1 NOT NULL")
            _migrate_col("exam_sessions", "is_results_published", "BOOLEAN DEFAULT 0 NOT NULL")
            _migrate_col("exam_sessions", "passing_percentage", "INTEGER DEFAULT 40 NOT NULL")
            _migrate_col("exam_sessions", "is_archived", "BOOLEAN DEFAULT 0 NOT NULL")
            _migrate_col("exam_sessions", "archived_at", "DATETIME")
            _migrate_col("class_notes", "topic", "VARCHAR(150)")

            for idx_stmt in [
                "CREATE INDEX IF NOT EXISTS ix_exam_part_exam_stu ON exam_participations(exam_id, student_id);",
                "CREATE INDEX IF NOT EXISTS ix_stu_ans_exam_stu ON student_answers(exam_id, student_id);",
                "CREATE INDEX IF NOT EXISTS ix_alerts_sess_created ON alerts(session_id, created_at);",
                "CREATE INDEX IF NOT EXISTS ix_act_ev_sess_stu_type ON activity_events(session_id, student_id, event_type);",
                "CREATE INDEX IF NOT EXISTS ix_notes_cls_pub_created ON class_notes(classroom_id, is_published, created_at);",
            ]:
                try:
                    conn.execute(text(idx_stmt))
                except Exception:
                    pass

            _migrate_col("exam_questions", "question_type", "VARCHAR(20) DEFAULT 'mcq'")
            _migrate_col("exam_questions", "title", "VARCHAR(200)")
            _migrate_col("exam_questions", "correct_answers", "JSON DEFAULT '[]'")
            _migrate_col("exam_questions", "explanation", "TEXT")
            _migrate_col("exam_questions", "test_cases", "JSON DEFAULT '[]'")
            _migrate_col("exam_questions", "input_format", "TEXT")
            _migrate_col("exam_questions", "output_format", "TEXT")
            _migrate_col("exam_questions", "constraints", "TEXT")
            _migrate_col("exam_questions", "sample_input", "TEXT")
            _migrate_col("exam_questions", "sample_output", "TEXT")
            _migrate_col("exam_questions", "allowed_languages", 'JSON DEFAULT \'["c", "cpp", "java", "python"]\'')
            _migrate_col("exam_questions", "starter_code", "JSON DEFAULT '{}'")

            _migrate_col("student_answers", "selected_options", "JSON DEFAULT '[]'")
            _migrate_col("student_answers", "text_answer", "TEXT")
            _migrate_col("student_answers", "manual_score", "INTEGER")
            _migrate_col("student_answers", "feedback", "TEXT")
            _migrate_col("student_answers", "code_submission", "TEXT")
            _migrate_col("student_answers", "code_language", "VARCHAR(20)")
            _migrate_col("student_answers", "test_case_results", "JSON DEFAULT '[]'")

            _migrate_col("exam_submissions", "is_passed", "BOOLEAN")
            _migrate_col("exam_submissions", "tab_switch_count", "INTEGER DEFAULT 0")
            _migrate_col("exam_submissions", "is_blocked", "BOOLEAN DEFAULT 0")

            _migrate_col("media_session_participants", "is_camera_streaming", "BOOLEAN DEFAULT 0")
            _migrate_col("media_session_participants", "camera_status", "VARCHAR(30) DEFAULT 'disabled'")

            _migrate_col("focus_sessions", "focus_class_id", "VARCHAR(36)")
            _migrate_col("focus_sessions", "tab_switch_count", "INTEGER DEFAULT 0 NOT NULL")
            _migrate_col("focus_sessions", "away_from_desk_count", "INTEGER DEFAULT 0 NOT NULL")
            _migrate_col("focus_sessions", "distraction_count", "INTEGER DEFAULT 0 NOT NULL")
            _migrate_col("focus_sessions", "focus_score", "INTEGER DEFAULT 100 NOT NULL")
            _migrate_col("focus_sessions", "last_presence_status", "VARCHAR(30) DEFAULT 'focused' NOT NULL")
            _migrate_col("focus_sessions", "last_heartbeat_at", "DATETIME")
        elif engine.dialect.name == "postgresql":
            pg_cols_rows = conn.execute(text("""
                SELECT table_name, column_name
                FROM information_schema.columns
                WHERE table_schema = 'public';
            """)).fetchall()
            pg_existing = {(r[0], r[1]) for r in pg_cols_rows}

            pg_ddl_statements = [
                "ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_id_fkey;",
                "ALTER TABLE public.student_profiles ALTER COLUMN student_id_number DROP NOT NULL;",
                "ALTER TABLE public.exam_questions ALTER COLUMN correct_option_index DROP NOT NULL;",
                "ALTER TABLE public.exam_submissions DROP CONSTRAINT IF EXISTS exam_submissions_status_check;",
                "ALTER TABLE public.exam_submissions ADD CONSTRAINT exam_submissions_status_check CHECK (status IN ('in_progress', 'submitted', 'auto_graded', 'reviewed', 'graded', 'terminated'));",
            ]

            pg_columns = [
                ("profiles", "hashed_password", "VARCHAR(255)"),
                ("profiles", "phone_number", "VARCHAR(30)"),
                ("profiles", "face_enrolled", "BOOLEAN DEFAULT FALSE NOT NULL"),
                ("profiles", "face_biometric_data", "TEXT"),
                ("profiles", "face_recovery_code_hash", "VARCHAR(255)"),
                ("student_profiles", "usn", "VARCHAR(50)"),
                ("student_profiles", "phone_number", "VARCHAR(30)"),
                ("student_profiles", "college_name", "VARCHAR(150)"),
                ("student_profiles", "department", "VARCHAR(100)"),
                ("student_profiles", "division", "VARCHAR(20)"),
                ("student_profiles", "updated_at", "TIMESTAMPTZ DEFAULT NOW()"),
                ("teacher_profiles", "phone_number", "VARCHAR(30)"),
                ("classrooms", "join_code_hash", "VARCHAR(128)"),
                ("classrooms", "is_join_code_enabled", "BOOLEAN DEFAULT TRUE NOT NULL"),
                ("exam_sessions", "exam_type", "VARCHAR(20) DEFAULT 'normal'"),
                ("exam_sessions", "exam_code_hash", "VARCHAR(128)"),
                ("exam_sessions", "is_access_code_enabled", "BOOLEAN DEFAULT TRUE NOT NULL"),
                ("exam_sessions", "is_results_published", "BOOLEAN DEFAULT FALSE NOT NULL"),
                ("exam_sessions", "passing_percentage", "INTEGER DEFAULT 40 NOT NULL"),
                ("exam_sessions", "is_archived", "BOOLEAN DEFAULT FALSE NOT NULL"),
                ("exam_sessions", "archived_at", "TIMESTAMPTZ"),
                ("class_notes", "topic", "VARCHAR(150)"),
                ("exam_questions", "title", "VARCHAR(200)"),
                ("exam_questions", "input_format", "TEXT"),
                ("exam_questions", "output_format", "TEXT"),
                ("media_session_participants", "camera_status", "VARCHAR(30) DEFAULT 'disabled'"),
                ("focus_sessions", "focus_class_id", "UUID REFERENCES public.focus_classes(id) ON DELETE SET NULL"),
                ("focus_sessions", "tab_switch_count", "INTEGER DEFAULT 0 NOT NULL"),
                ("focus_sessions", "away_from_desk_count", "INTEGER DEFAULT 0 NOT NULL"),
                ("focus_sessions", "distraction_count", "INTEGER DEFAULT 0 NOT NULL"),
                ("focus_sessions", "focus_score", "INTEGER DEFAULT 100 NOT NULL"),
                ("focus_sessions", "last_presence_status", "VARCHAR(30) DEFAULT 'focused' NOT NULL"),
                ("focus_sessions", "last_heartbeat_at", "TIMESTAMPTZ"),
            ]
            for tbl, col, col_def in pg_columns:
                if (tbl, col) not in pg_existing:
                    pg_ddl_statements.append(f"ALTER TABLE public.{tbl} ADD COLUMN IF NOT EXISTS {col} {col_def};")

            pg_ddl_statements.extend([
                "CREATE INDEX IF NOT EXISTS ix_exam_part_exam_stu ON public.exam_participations(exam_id, student_id);",
                "CREATE INDEX IF NOT EXISTS ix_stu_ans_exam_stu ON public.student_answers(exam_id, student_id);",
                "CREATE INDEX IF NOT EXISTS ix_alerts_sess_created ON public.alerts(session_id, created_at);",
                "CREATE INDEX IF NOT EXISTS ix_act_ev_sess_stu_type ON public.activity_events(session_id, student_id, event_type);",
                "CREATE INDEX IF NOT EXISTS ix_notes_cls_pub_created ON public.class_notes(classroom_id, is_published, created_at);",
            ])

            for stmt in pg_ddl_statements:
                try:
                    conn.execute(text(stmt))
                except Exception:
                    pass

    # Backfill HMAC access code hashes for legacy rows without hashes
    try:
        from backend.app.core.security import hash_access_code
        from backend.app.models import Classroom, ExamSession
        db = SessionLocal()
        try:
            dirty = False
            for cr in db.query(Classroom).filter(Classroom.join_code_hash.is_(None)).all():
                cr.join_code_hash = hash_access_code(cr.join_code)
                dirty = True
            for ex in db.query(ExamSession).filter(ExamSession.exam_code_hash.is_(None)).all():
                ex.exam_code_hash = hash_access_code(ex.exam_code)
                dirty = True
            if dirty:
                db.commit()
        finally:
            db.close()
    except Exception:
        pass
