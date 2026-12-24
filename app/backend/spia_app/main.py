"""FastAPI application factory."""

from __future__ import annotations

import asyncio
import contextlib
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import Engine
from starlette.middleware.trustedhost import TrustedHostMiddleware

from spia_app import __version__
from spia_app.adapters.judge import OllamaJudge
from spia_app.adapters.ollama import OllamaClient
from spia_app.adapters.openai_compat import KeyringStore, MemoryKeyStore, ModelRouter
from spia_app.api import admin as admin_api
from spia_app.api import agent as agent_api
from spia_app.api import audit as audit_api
from spia_app.api import chat, models, system
from spia_app.api import classifier as classifier_api
from spia_app.api import evaluation as evaluation_api
from spia_app.api import feedback as feedback_api
from spia_app.api import insights as insights_api
from spia_app.api import live as live_api
from spia_app.api import onboarding as onboarding_api
from spia_app.api import providers as providers_api
from spia_app.api import shell as shell_api
from spia_app.api import study as study_api
from spia_app.config import Settings
from spia_app.resources import make_plan
from spia_app.security import SecurityHeaders, new_token
from spia_app.services.agents import AgentService
from spia_app.services.chat import ChatService
from spia_app.services.classifier import ClassifierManager
from spia_app.services.demo_mode import DemoMode
from spia_app.services.evaluation import EvalService
from spia_app.services.insights import InsightsService
from spia_app.services.live import LiveFeed
from spia_app.services.policy_editor import PolicyEditor
from spia_app.services.preferences import PreferenceStore
from spia_app.services.protection import Protection
from spia_app.services.providers import ProviderRegistry
from spia_app.services.status import ProtectionMonitor
from spia_app.services.study import StudyService
from spia_app.storage.agents_repo import AgentRepository
from spia_app.storage.attachments_repo import AttachmentRepository
from spia_app.storage.audit_repo import AuditLog, load_or_create_key
from spia_app.storage.chat_repo import ChatRepository
from spia_app.storage.db import make_engine, migrate
from spia_app.storage.eval_repo import EvalRepository
from spia_app.storage.feedback_repo import FeedbackRepository
from spia_app.storage.overrides_repo import OverrideRepository
from spia_app.storage.runs_repo import RunRepository
from spia_app.tokens import make_audit_signer
from spia_core.detectors.classifier import Scorer
from spia_core.masking import Masker
from spia_core.pipeline import Pipeline

API_PREFIX = "/api/v1"
WARM_UP_AFTER_S = 3.0  # the window comes first (RNF05)
log = logging.getLogger(__name__)


def create_app(
    settings: Settings,
    ui_token: str,
    ollama: OllamaClient | None = None,
    engine: Engine | None = None,
    agent_token: str | None = None,
) -> FastAPI:
    ollama_client = ollama or OllamaClient(settings.ollama_url, settings.ollama_timeout_s)
    db = engine or make_engine(settings.database_url)
    chat_repo = ChatRepository(db)
    model_router = ModelRouter(ollama_client)
    providers = ProviderRegistry(
        settings.data_dir,
        model_router,
        KeyringStore() if settings.secrets == "keyring" else MemoryKeyStore(),
    )
    # An unusable policy stops the start-up: SPIA never runs unprotected by accident (RF12).
    # S0 + S1 until the S2 model is verified and loaded (lifespan), then S0 + S1 + S2.
    plan = make_plan(settings)
    preferences = PreferenceStore(settings)
    # S3 (CM-01) on the chat model, with the chat's context size and CPU plan; it only runs
    # when the active profile enables it, and only for WARN decisions.
    judge = (
        OllamaJudge(
            settings.ollama_url,
            preferences.chat_model,  # the chat's model: already in memory, no reload
            num_ctx=settings.chat_num_ctx,
            num_thread=plan.num_thread,
            num_gpu=settings.num_gpu_for(preferences.chat_model),
            keep_alive=plan.keep_alive,
        )
        if settings.s3_enabled
        else None
    )
    protection = Protection(settings, judge=judge)
    masker = Masker(load_or_create_key(settings.data_dir))
    audit_log = AuditLog(
        db,
        masker,
        make_audit_signer(settings.data_dir, use_keyring=settings.secrets == "keyring"),
        settings.audit_checkpoint_every,
    )
    runs = RunRepository(db, masker)
    attachments = AttachmentRepository(db)

    classifier = ClassifierManager(
        settings, settings.s2_threads or plan.num_thread, protection.set_scorer
    )
    demo_mode = DemoMode(audit_log, allowed=settings.demo_mode_allowed)
    agents = AgentService(AgentRepository(db), protection, runs, audit_log, masker, demo_mode)
    agents.gate = classifier.wait_loaded

    async def audit_retention() -> None:
        from spia_app.api.audit import cutoff

        while True:  # RF43: at start-up, then every 6 hours
            # A failure is retried at the next tick; the log itself stays intact.
            with contextlib.suppress(Exception):
                await asyncio.to_thread(
                    audit_log.apply_retention, cutoff(settings.audit_retention_days)
                )
            await asyncio.sleep(6 * 3600)

    async def expire_approvals() -> None:
        while True:  # RF18: an unanswered REVIEW is rejected when its time is over
            await asyncio.sleep(2)
            try:
                await asyncio.to_thread(agents.expire_due)
            except Exception:  # noqa: S112 - keep the loop alive; the next tick retries
                continue

    async def warm_up(loading: asyncio.Task[None]) -> None:
        """What the first visit to the dashboard and the lab would otherwise wait for."""
        await asyncio.sleep(WARM_UP_AFTER_S)
        await asyncio.wait([loading])
        try:
            await asyncio.to_thread(app.state.insights.warm_up)
            await asyncio.to_thread(app.state.eval_service.datasets)
        except Exception:
            log.exception("warm-up failed")  # the screens read the data themselves

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        migrate(db)
        chat_repo.mark_streaming_interrupted()
        # S2 (hash check + ONNX, ~3 s) loads in the background: the window shows at once
        # (RNF05); an analysis arriving meanwhile waits for it (classifier.wait_loaded).
        classifier.start_loading()
        loading = asyncio.create_task(asyncio.to_thread(classifier.load))
        expiry = asyncio.create_task(expire_approvals())
        retention = asyncio.create_task(audit_retention())
        warming = asyncio.create_task(warm_up(loading))
        yield
        warming.cancel()
        expiry.cancel()
        retention.cancel()
        with contextlib.suppress(Exception):
            await loading
        await ollama_client.aclose()
        await providers.aclose()
        try:
            await asyncio.to_thread(audit_log.checkpoint)  # sign what was logged since the last
        except Exception:
            log.exception("audit checkpoint at closing failed")
        db.dispose()

    app = FastAPI(
        title="SPIA local API",
        version=__version__,
        lifespan=lifespan,
        docs_url=None,  # no public docs UI on the desktop service
        redoc_url=None,
        openapi_url=f"{API_PREFIX}/openapi.json",
    )
    app.state.settings = settings
    app.state.preferences = preferences
    app.state.ui_token = ui_token
    # Separate token for agents (SDK). The desktop passes the persisted one (keyring);
    # without it a fresh token is made for this run.
    app.state.agent_token = agent_token or new_token()
    app.state.ollama = ollama_client
    app.state.providers = providers
    app.state.chat_repo = chat_repo
    app.state.protection = protection
    app.state.policy_editor = PolicyEditor(protection)
    protection.on_change(lambda pr: setattr(app.state, "pipeline", pr.pipeline))
    app.state.agent_service = agents
    app.state.demo_mode = demo_mode
    monitor = ProtectionMonitor(protection, classifier, demo_mode, audit_log)
    app.state.protection_monitor = monitor
    app.state.live = LiveFeed(monitor, demo_mode, agents, audit_log, ollama_client)
    app.state.busy_port = None  # set by the desktop shell when it had to use another port
    app.state.insights = InsightsService(db)
    app.state.feedback = FeedbackRepository(db)
    app.state.study = StudyService(settings.study_dir, db)
    app.state.audit = audit_log
    app.state.runs = runs
    app.state.attachments = attachments
    app.state.resources = plan
    app.state.classifier = classifier

    def loaded_scorer() -> Scorer | None:
        classifier.wait_loaded()  # never analyse without S2 while it is still loading
        return classifier.scorer

    def loaded_pipeline() -> Pipeline:
        classifier.wait_loaded()
        pipeline: Pipeline = app.state.pipeline
        return pipeline

    app.state.eval_service = EvalService(
        EvalRepository(db), settings, scorer=loaded_scorer, judge=judge
    )
    overrides = OverrideRepository(db)
    app.state.overrides = overrides
    app.state.chat_service = ChatService(
        chat_repo,
        model_router,
        settings,
        loaded_pipeline,
        runs,
        audit_log,
        attachments,
        plan,
        overrides,
    )

    # Reject requests whose Host header is not the loopback service (DNS-rebinding defence).
    app.add_middleware(
        TrustedHostMiddleware,
        allowed_hosts=["127.0.0.1", "localhost", "[::1]"],
    )

    app.add_middleware(SecurityHeaders)  # last added = outermost: also on refusals

    app.include_router(system.router, prefix=API_PREFIX)
    app.include_router(models.router, prefix=API_PREFIX)
    app.include_router(chat.router, prefix=API_PREFIX)
    app.include_router(audit_api.router, prefix=API_PREFIX)
    app.include_router(evaluation_api.router, prefix=API_PREFIX)
    app.include_router(classifier_api.router, prefix=API_PREFIX)
    app.include_router(agent_api.router, prefix=API_PREFIX)
    app.include_router(admin_api.router, prefix=API_PREFIX)
    app.include_router(insights_api.router, prefix=API_PREFIX)
    app.include_router(providers_api.router, prefix=API_PREFIX)
    app.include_router(onboarding_api.router, prefix=API_PREFIX)
    app.include_router(feedback_api.router, prefix=API_PREFIX)
    app.include_router(study_api.router, prefix=API_PREFIX)
    app.include_router(shell_api.router, prefix=API_PREFIX)
    app.include_router(live_api.router, prefix=API_PREFIX)

    _mount_frontend(app, settings.frontend_dist)
    return app


def _mount_frontend(app: FastAPI, dist: Path) -> None:
    """Serve the built React UI (single-page app) if it exists."""
    index = dist / "index.html"
    if not index.is_file():
        return
    assets = dist / "assets"
    if assets.is_dir():
        app.mount("/assets", StaticFiles(directory=assets), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    async def spa(path: str) -> FileResponse:
        candidate = (dist / path).resolve()
        if path and candidate.is_file() and candidate.is_relative_to(dist.resolve()):
            return FileResponse(candidate)
        # index.html must be revalidated so an updated UI is never hidden by the WebView cache;
        # the hashed files under /assets can be cached normally.
        return FileResponse(index, headers={"Cache-Control": "no-cache"})
