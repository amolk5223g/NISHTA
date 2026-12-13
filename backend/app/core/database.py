import os
from pathlib import Path
from sqlalchemy import create_engine, event, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import declarative_base, sessionmaker
from backend.app.core.config import settings

# Determine workspace root
PROJECT_ROOT = Path(__file__).resolve().parent.parent.parent.parent
DEFAULT_SQLITE_PATH = PROJECT_ROOT / "data" / "satark.db"

# Normalize database URL
db_url = settings.DATABASE_URL or f"sqlite:///{DEFAULT_SQLITE_PATH.as_posix()}"

if db_url.startswith("sqlite"):
    # If using relative sqlite path, anchor to project root data directory
    if "satark.db" in db_url or "smart_classroom.db" in db_url:
        db_url = f"sqlite:///{DEFAULT_SQLITE_PATH.as_posix()}"
    connect_args = {"check_same_thread": False, "timeout": 15}
    pool_kwargs = {}
elif db_url.startswith("postgresql"):
    if db_url.startswith("postgresql://"):
        db_url = db_url.replace("postgresql://", "postgresql+psycopg2://", 1)
    connect_args = {}
    pool_kwargs = {
        "pool_pre_ping": True,
        "pool_size": 5,
        "max_overflow": 10,
        "pool_recycle": 300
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
            # Upgrade legacy Oct-30 'profiles' table -> 'users' table before create_all
            if "profiles" in tables and "users" not in tables:
                conn.execute(text("PRAGMA legacy_alter_table=OFF;"))
                conn.execute(text("ALTER TABLE profiles RENAME TO users;"))

            # Recreate empty legacy exam_questions if correct_option_index was NOT NULL
            if "exam_questions" in tables:
                info = conn.execute(text("PRAGMA table_info(exam_questions);")).fetchall()
                cnt = conn.execute(text("SELECT COUNT(*) FROM exam_questions;")).fetchone()[0]
                if cnt == 0 and any(r[1] == "correct_option_index" and r[3] == 1 for r in info):
                    conn.execute(text("DROP TABLE exam_questions;"))

    Base.metadata.create_all(bind=engine)

    # Ensure compatibility view 'profiles' and incremental column migrations
    with engine.begin() as conn:
        if engine.dialect.name == "sqlite":
            conn.execute(text("CREATE VIEW IF NOT EXISTS profiles AS SELECT * FROM users;"))

            def _migrate_col(table: str, col: str, col_type: str):
                try:
                    res = conn.execute(text(f"PRAGMA table_info({table});")).fetchall()
                    cols = [r[1] for r in res]
                    if cols and col not in cols:
                        conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {col} {col_type};"))
                except Exception:
                    pass

            _migrate_col("users", "face_enrolled", "BOOLEAN DEFAULT 0 NOT NULL")
            _migrate_col("users", "face_biometric_data", "TEXT")
            _migrate_col("users", "face_recovery_code_hash", "VARCHAR(255)")

            _migrate_col("student_profiles", "usn", "VARCHAR(50)")
            _migrate_col("student_profiles", "college_name", "VARCHAR(150)")
            _migrate_col("student_profiles", "department", "VARCHAR(100)")
            _migrate_col("student_profiles", "division", "VARCHAR(20)")
            _migrate_col("student_profiles", "updated_at", "DATETIME")
            conn.execute(text("UPDATE student_profiles SET updated_at = created_at WHERE updated_at IS NULL;"))
            conn.execute(text("CREATE UNIQUE INDEX IF NOT EXISTS ix_student_profiles_usn ON student_profiles(usn);"))

            _migrate_col("exam_sessions", "exam_type", "VARCHAR(20) DEFAULT 'normal'")
            _migrate_col("exam_sessions", "is_results_published", "BOOLEAN DEFAULT 0 NOT NULL")
            _migrate_col("exam_sessions", "passing_percentage", "INTEGER DEFAULT 40 NOT NULL")

            _migrate_col("exam_questions", "question_type", "VARCHAR(20) DEFAULT 'mcq'")
            _migrate_col("exam_questions", "correct_answers", "JSON DEFAULT '[]'")
            _migrate_col("exam_questions", "explanation", "TEXT")
            _migrate_col("exam_questions", "test_cases", "JSON DEFAULT '[]'")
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

            _migrate_col("focus_sessions", "focus_class_id", "VARCHAR(36)")
            _migrate_col("focus_sessions", "tab_switch_count", "INTEGER DEFAULT 0 NOT NULL")
            _migrate_col("focus_sessions", "away_from_desk_count", "INTEGER DEFAULT 0 NOT NULL")
            _migrate_col("focus_sessions", "distraction_count", "INTEGER DEFAULT 0 NOT NULL")
            _migrate_col("focus_sessions", "focus_score", "INTEGER DEFAULT 100 NOT NULL")
            _migrate_col("focus_sessions", "last_presence_status", "VARCHAR(30) DEFAULT 'focused' NOT NULL")
            _migrate_col("focus_sessions", "last_heartbeat_at", "DATETIME")
        elif "postgresql" in db_url:
            conn.execute(text("CREATE OR REPLACE VIEW profiles AS SELECT * FROM users;"))
