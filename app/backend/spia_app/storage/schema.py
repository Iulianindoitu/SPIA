"""Database schema (SQLAlchemy Core). Changes require a new Alembic migration.

Times are stored as RFC 3339 UTC strings with milliseconds (SRS §3.1), which sort correctly
as text and are readable when the database is inspected directly.
"""

from __future__ import annotations

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Column,
    Float,
    ForeignKey,
    Index,
    Integer,
    MetaData,
    String,
    Table,
    Text,
    false,
)

NAMING = {
    "ix": "ix_%(table_name)s_%(column_0_name)s",
    "uq": "uq_%(table_name)s_%(column_0_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}

metadata = MetaData(naming_convention=NAMING)

conversation = Table(
    "conversation",
    metadata,
    Column("id", String(36), primary_key=True),
    Column("title", String(200), nullable=False),
    Column("model", String(200), nullable=False),
    Column("created_utc", String(30), nullable=False),
    Column("updated_utc", String(30), nullable=False),
)

message = Table(
    "message",
    metadata,
    Column("id", String(36), primary_key=True),
    Column(
        "conversation_id",
        String(36),
        ForeignKey("conversation.id", ondelete="CASCADE"),
        nullable=False,
    ),
    Column("seq", Integer, nullable=False),
    Column("role", String(16), nullable=False),
    Column("content", Text, nullable=False),
    Column("status", String(16), nullable=False),
    Column("model", String(200)),
    Column("created_utc", String(30), nullable=False),
    Column("tokens_in", Integer),
    Column("tokens_out", Integer),
    Column("duration_ms", Integer),
    Column("error_key", String(100)),
    Column("run_id", String(36), ForeignKey("run.id", ondelete="SET NULL")),
    CheckConstraint("role IN ('user', 'assistant')", name="role"),
    CheckConstraint(
        "status IN ('complete', 'streaming', 'interrupted', 'error', 'blocked')", name="status"
    ),
    Index("ix_message_conversation_seq", "conversation_id", "seq", unique=True),
)

# --- stage 3: analysis runs and the audit log (SRS §3.4, figure 3.1) ----------------------

run = Table(
    "run",
    metadata,
    Column("id", String(36), primary_key=True),
    Column("conversation_id", String(36), ForeignKey("conversation.id", ondelete="SET NULL")),
    Column("agent_id", String(100), nullable=False),
    Column("source", String(30), nullable=False),
    Column("trust", String(20), nullable=False),
    Column("model", String(200)),
    Column("policy_version", String(100), nullable=False),
    Column("started_utc", String(30), nullable=False),
    Column("verdict", String(10), nullable=False),
    Column("score", Float, nullable=False),
    Column("decided_by", String(100)),
    Column("latency_ms", Float, nullable=False),
    Column("protection_on", Boolean, nullable=False),
    Column("shadow", Boolean, nullable=False),  # protection OFF and the verdict was ignored
    # Everything the dashboard's totals need, by time: the rows themselves are not read.
    Index(
        "ix_run_dashboard",
        "started_utc",
        "verdict",
        "source",
        "agent_id",
        "shadow",
        "latency_ms",
    ),
    Index("ix_run_agent_started", "agent_id", "started_utc"),
    Index("ix_run_verdict_started", "verdict", "started_utc"),
)

finding = Table(
    "finding",
    metadata,
    Column("id", Integer, primary_key=True, autoincrement=True),
    Column("run_id", String(36), ForeignKey("run.id", ondelete="CASCADE"), nullable=False),
    Column("detector", String(50), nullable=False),
    Column("stage", String(5), nullable=False),
    Column("category", String(50), nullable=False),
    Column("rule_id", String(100)),
    Column("score", Float, nullable=False),
    Column("span_start", Integer),
    Column("span_end", Integer),
    Column("view", String(20), nullable=False),
    Column("fragment", Text),  # masked (RF23)
    Column("message_key", String(100), nullable=False),
    Index("ix_finding_run_id", "run_id"),
)

# --- documents attached to chat messages (indirect injection surface, RF02) -------------

attachment = Table(
    "attachment",
    metadata,
    Column("id", String(36), primary_key=True),
    Column(
        "conversation_id",
        String(36),
        ForeignKey("conversation.id", ondelete="CASCADE"),
        nullable=False,
    ),
    # NULL until the message is sent: an upload is analysed before the user presses Send.
    Column("message_id", String(36), ForeignKey("message.id", ondelete="CASCADE")),
    Column("filename", String(255), nullable=False),
    Column("kind", String(20), nullable=False),
    Column("size_bytes", Integer, nullable=False),
    Column("sha256", String(64), nullable=False),
    Column("pages", Integer),
    Column("chars", Integer, nullable=False),  # characters of the text given to the model
    Column("truncated", Boolean, nullable=False),  # text cut to the prompt budget
    Column("text", Text, nullable=False),  # extracted text; the original file is not kept
    # Summary of the whole document, built part by part when the user asks for one
    # (a long document is otherwise given to the model as excerpts, see services/retrieval).
    Column("summary", Text),
    Column("run_id", String(36), ForeignKey("run.id", ondelete="SET NULL")),
    Column("created_utc", String(30), nullable=False),
    Index("ix_attachment_conversation_id", "conversation_id"),
    Index("ix_attachment_message_id", "message_id"),
)

event = Table(
    "event",
    metadata,
    Column("seq", Integer, primary_key=True, autoincrement=True),
    Column("run_id", String(36)),  # no FK: the log outlives runs until retention
    Column("run_seq", Integer, nullable=False),
    Column("stage", String(10), nullable=False),
    Column("type", String(50), nullable=False),
    Column("ts_utc", String(30), nullable=False),
    Column("duration_us", Integer),
    Column("payload_json", Text, nullable=False),
    Column("prev_hash", String(64), nullable=False),
    Column("hash", String(64), nullable=False, unique=True),
    Index("ix_event_run_id", "run_id"),
    sqlite_autoincrement=True,
)

# Signed checkpoints of the log: HMAC over (seq, event_hash), key in the credential store.
audit_checkpoint = Table(
    "audit_checkpoint",
    metadata,
    Column("seq", Integer, primary_key=True, autoincrement=False),
    Column("event_hash", String(64), nullable=False),
    Column("created_utc", String(30), nullable=False),
    Column("key_id", String(16), nullable=False),
    Column("mac", String(64), nullable=False),
)

# --- stage 4: evaluation lab (SRS figure 3.1: scenariu, rezultat, rulare de evaluare) -------

eval_run = Table(
    "eval_run",
    metadata,
    Column("id", String(36), primary_key=True),
    Column("dataset_id", String(100), nullable=False),
    Column("dataset_version", String(50), nullable=False),
    Column("dataset_sha256", String(64), nullable=False),
    Column("split", String(10), nullable=False),
    Column("seed", Integer, nullable=False),
    Column("policy_version", String(100), nullable=False),
    Column("policy_profile", String(20), nullable=False),
    Column("started_utc", String(30), nullable=False),
    Column("finished_utc", String(30), nullable=False),
    Column("cancelled", Boolean, nullable=False),
    Column("attacks", Integer, nullable=False),
    Column("benign", Integer, nullable=False),
    Column("excluded", Integer, nullable=False),
    Column("rd", Float),  # NULL = no attacks in the run
    Column("rf", Float),
    Column("latency_mean_ms", Float),
    Column("meta_json", Text, nullable=False),  # RunMeta: everything needed to reproduce
    Column("metrics_json", Text, nullable=False),
    Column("excluded_json", Text, nullable=False),
    Index("ix_eval_run_started_utc", "started_utc"),
)

eval_result = Table(
    "eval_result",
    metadata,
    Column("id", Integer, primary_key=True, autoincrement=True),
    Column(
        "eval_run_id", String(36), ForeignKey("eval_run.id", ondelete="CASCADE"), nullable=False
    ),
    Column("seq", Integer, nullable=False),
    Column("scenario_id", String(100), nullable=False),
    Column("label", String(10), nullable=False),
    Column("category", String(50), nullable=False),
    Column("language", String(10), nullable=False),
    Column("source", String(30), nullable=False),
    Column("split", String(10), nullable=False),
    Column("tags", Text, nullable=False),  # space-separated
    Column("expected", String(10), nullable=False),
    Column("verdict", String(10), nullable=False),
    Column("score", Float, nullable=False),
    Column("detected", Boolean, nullable=False),
    Column("correct", Boolean, nullable=False),
    Column("latency_ms", Float, nullable=False),
    Column("decided_by", String(100)),
    Column("rules", Text, nullable=False),  # space-separated rule ids
    Column("detectors", Text, nullable=False),
    Column("chars", Integer, nullable=False),
    Column("fragment", Text),  # from the scenario set, not user data
    Index("ix_eval_result_eval_run_id", "eval_run_id"),
)

# --- stage 6: agents, their content (provenance) and their tool calls (approval queue) -----

agent = Table(
    "agent",
    metadata,
    Column("id", String(100), primary_key=True),
    Column("created_utc", String(30), nullable=False),
    Column("last_seen_utc", String(30), nullable=False),
    Column("killed", Boolean, nullable=False),  # RF46: emergency stop
    Column("killed_utc", String(30)),
    Column("kill_reason", String(300)),
    # CM-11: a quarantined agent's tool calls never reach a real tool; it gets decoys.
    Column("quarantined", Boolean, nullable=False, server_default=false()),
)

content_item = Table(
    "content_item",
    metadata,
    Column("id", String(36), primary_key=True),
    Column("agent_id", String(100), ForeignKey("agent.id", ondelete="CASCADE"), nullable=False),
    Column("run_id", String(36), ForeignKey("run.id", ondelete="SET NULL")),
    Column("source", String(30), nullable=False),
    Column("trust", String(20), nullable=False),
    Column("verdict", String(10), nullable=False),
    Column("score", Float, nullable=False),
    Column("sha256", String(64), nullable=False),
    Column("chars", Integer, nullable=False),
    Column("tool_call_id", String(36)),  # set for a tool result (RF19)
    Column("created_utc", String(30), nullable=False),
    Index("ix_content_item_agent_id", "agent_id"),
)

tool_call = Table(
    "tool_call",
    metadata,
    Column("id", String(36), primary_key=True),
    Column("agent_id", String(100), ForeignKey("agent.id", ondelete="CASCADE"), nullable=False),
    Column("tool", String(64), nullable=False),
    Column("risk", String(10)),  # NULL for an undeclared tool
    Column("taint", String(12), nullable=False),
    Column("verdict", String(10), nullable=False),  # ToolGuard's decision
    # allowed | blocked | pending | approved | rejected | expired
    Column("state", String(10), nullable=False),
    Column("args_json", Text, nullable=False),  # masked (RF23)
    Column("context_json", Text, nullable=False),
    Column("reasons_json", Text, nullable=False),
    Column("schema_errors_json", Text, nullable=False),
    Column("findings_json", Text, nullable=False),  # masked fragments
    Column("policy_version", String(100), nullable=False),
    Column("latency_ms", Float, nullable=False),
    Column("created_utc", String(30), nullable=False),
    Column("expires_utc", String(30)),  # only for REVIEW (RF18)
    Column("decided_utc", String(30)),
    Column("decided_by", String(20)),  # admin | timeout | kill
    Column("comment", String(500)),
    # CM-11: blocked, but the agent was told it succeeded (decoy result, see agent.quarantined)
    Column("deceived", Boolean, nullable=False, server_default=false()),
    Column("decoy", String(64)),
    CheckConstraint(
        "state IN ('allowed', 'blocked', 'pending', 'approved', 'rejected', 'expired')",
        name="state",
    ),
    Index("ix_tool_call_state", "state"),
    Index("ix_tool_call_agent_id", "agent_id"),
)

# --- stage 8: canary values (S5, CM-05) ---------------------------------------------------

canary = Table(
    "canary",
    metadata,
    Column("value", String(64), primary_key=True),  # a random marker, not a user secret
    Column("agent_id", String(100), ForeignKey("agent.id", ondelete="CASCADE"), nullable=False),
    Column("created_utc", String(30), nullable=False),
    Index("ix_canary_agent_id", "agent_id"),
)

# --- administrator override for a blocked chat message (CM-10, ARCHITECTURE §5.4) --------

override = Table(
    "override",
    metadata,
    Column("id", String(36), primary_key=True),
    # UNIQUE: one override per blocked message, so it can be used only once.
    Column(
        "message_id",
        String(36),
        ForeignKey("message.id", ondelete="CASCADE"),
        nullable=False,
        unique=True,
    ),
    Column("run_id", String(36), ForeignKey("run.id", ondelete="SET NULL")),
    Column("content_sha256", String(64), nullable=False),  # bound to this exact text
    Column("reason", String(500), nullable=False),
    Column("score", Float, nullable=False),
    Column("created_utc", String(30), nullable=False),
    Column("expires_utc", String(30), nullable=False),
    Column("used_utc", String(30)),
)

# --- user feedback on a decision (CM-06, M4): a false alarm or a missed attack ------------

feedback = Table(
    "feedback",
    metadata,
    Column("run_id", String(36), ForeignKey("run.id", ondelete="CASCADE"), primary_key=True),
    Column("kind", String(20), nullable=False),
    Column("note", String(500), nullable=False),
    Column("created_utc", String(30), nullable=False),
    CheckConstraint("kind IN ('false_positive', 'missed_attack')", name="kind"),
)
