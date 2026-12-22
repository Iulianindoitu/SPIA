"""Application settings, read from environment variables prefixed with ``SPIA_``."""

from __future__ import annotations

import ipaddress
import os
import shutil
import sys
from pathlib import Path
from typing import Literal

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# Installed (PyInstaller): the UI, the policies and the datasets are bundled next to the
# executable, under sys._MEIPASS. From the source tree they are found in the repository.
FROZEN = bool(getattr(sys, "frozen", False))
_BUNDLE = Path(getattr(sys, "_MEIPASS", "."))
_REPO = Path(__file__).resolve().parents[3]

_DEFAULT_FRONTEND_DIST = (
    _BUNDLE / "frontend" / "dist" if FROZEN else _REPO / "app" / "frontend" / "dist"
)
BUNDLED_POLICY_DIR = _BUNDLE / "policies" if FROZEN else _REPO / "policies"
_DEFAULT_DATASETS_DIR = _BUNDLE / "datasets" if FROZEN else _REPO / "datasets"


def seed_policies(policy_dir: Path) -> None:
    """Copy the shipped policies to ``policy_dir`` if it has none yet (never overwrites)."""
    if policy_dir != BUNDLED_POLICY_DIR and not (policy_dir / "balanced.yaml").is_file():
        shutil.copytree(BUNDLED_POLICY_DIR, policy_dir, dirs_exist_ok=True)


def _default_data_dir() -> Path:
    """Per-user application data: %LOCALAPPDATA%\\SPIA on Windows."""
    base = os.environ.get("LOCALAPPDATA") or str(Path.home() / ".local" / "share")
    return Path(base) / "SPIA"


class Settings(BaseSettings):
    """Runtime configuration. Ports and addresses are configurable (RNF23)."""

    model_config = SettingsConfigDict(env_prefix="SPIA_", env_file=".env", extra="ignore")

    host: str = "127.0.0.1"
    port: int = Field(default=8765, ge=1024, le=65535)
    ollama_url: str = "http://127.0.0.1:11434"
    ollama_timeout_s: float = Field(default=5.0, gt=0)
    frontend_dist: Path = _DEFAULT_FRONTEND_DIST
    data_dir: Path = Field(default_factory=_default_data_dir)
    # User studies (RNF17, RNF18): results of ALL participants, outside the data folder,
    # which the protocol renews for every participant.
    study_dir: Path = Field(default_factory=lambda: Path.home() / "Documents" / "SPIA-studii")

    # Chat (stage 2)
    chat_model: str = "gemma4:12b-it-qat"
    chat_num_ctx: int = Field(default=16384, ge=2048)
    chat_timeout_s: float = Field(default=60.0, gt=0, description="RF44: provider timeout")
    chat_think: bool = False  # Qwen "thinking" off by default: faster answers for the demo
    # Per-model GPU layers for Ollama (missing = Ollama decides, 0 = CPU only). JSON in the
    # environment, e.g. SPIA_CHAT_NUM_GPU_BY_MODEL='{"qwen3.6:35b": 0}': on the development
    # laptop the Radeon 890M cannot load qwen3.6:35b (ROCm load times out) but loads
    # gemma4:12b-it-qat fine, so the override must apply per model, not globally.
    chat_num_gpu_by_model: dict[str, int] = Field(default_factory=dict)
    # GPU layers for models without an entry above (None = Ollama decides, 0 = CPU only).
    # Measured 2026-12-06 with gemma4:12b-it-qat: CPU-only with 8 threads gives the same
    # 9 tok/s as the Radeon 890M, uses ~2 GB less RAM, keeps the iGPU (which also draws the
    # screen) free and loads reliably, so the local .env sets 0.
    chat_num_gpu_default: int | None = Field(default=None, ge=0)
    # CPU threads for generation. None = derived from ``cpu_share`` (spia_app.resources);
    # a number here overrides the share, e.g. for measurements.
    chat_num_thread: int | None = Field(default=None, ge=1, le=64)
    # Share of the processor the model may use (0.55 = up to ~55% of all logical CPUs), so
    # the rest of the computer stays responsive while SPIA answers.
    cpu_share: float = Field(default=0.55, gt=0.0, le=1.0)
    # How long the model stays in RAM after the last answer ("10m", "1h", "0" = unload at
    # once, "-1" = never). Ollama's default is 5 minutes.
    chat_keep_alive: str = Field(default="10m", pattern=r"^(-1|0|\d+(\.\d+)?(s|m|h))$")

    def num_gpu_for(self, model: str) -> int | None:
        return self.chat_num_gpu_by_model.get(model, self.chat_num_gpu_default)

    # Attached documents (stage 3 extension)
    doc_max_bytes: int = Field(default=100 * 1024 * 1024, ge=1024)
    # Characters of document text placed in one prompt (all attachments together). None =
    # derived from chat_num_ctx, leaving room for the conversation and the answer.
    doc_context_chars: int | None = Field(default=None, ge=1000)

    @property
    def doc_budget_chars(self) -> int:
        if self.doc_context_chars is not None:
            return self.doc_context_chars
        # ~3 characters per token for Romanian/English prose; 55% of the window for documents.
        return int(self.chat_num_ctx * 3 * 0.55)

    # Protection (stage 3)
    policy_dir: Path = BUNDLED_POLICY_DIR
    policy_profile: Literal["permissive", "balanced", "strict"] = "balanced"  # SRS §2.1.8

    # S2 classifier (stage 5): downloaded once into models_dir, verified by SHA-256
    s2_enabled: bool = True
    s2_model: str = "hl-pig-small-v2.7.1-q"
    # ONNX Runtime threads. None = the same share of the processor as the chat model
    # (spia_app.resources), so SPIA stays within the user's ~50-60% CPU plan.
    s2_threads: int | None = Field(default=None, ge=1, le=64)

    # Where downloaded models live (default: data_dir/models). The smoke test points a
    # temporary data folder at the user's real models, so it needs no second download.
    s2_models_dir: Path | None = None

    @property
    def models_dir(self) -> Path:
        return self.s2_models_dir or self.data_dir / "models"

    # S3 judge master switch (CM-01); profiles decide when it runs. Off in the test suite.
    s3_enabled: bool = True
    # Demonstration mode (protection OFF for agents, simulated tools only). False removes it.
    demo_mode_allowed: bool = True

    # Audit log retention (SRS §3.4, RF43): events older than this are removed, with a
    # retention anchor so the hash chain stays verifiable; a warning past ``audit_warn_mb``.
    audit_retention_days: int = Field(default=30, ge=1, le=3650)
    audit_warn_mb: int = Field(default=200, ge=1)
    # A signed checkpoint of the log after this many events, and at closing.
    audit_checkpoint_every: int = Field(default=100, ge=1)

    # Where API keys of external providers live (RNF12). "memory" is for tests only.
    secrets: Literal["keyring", "memory"] = "keyring"

    # Evaluation lab (stage 4): one folder per scenario set (datasets/README.md)
    datasets_dir: Path = _DEFAULT_DATASETS_DIR

    @property
    def policy_file(self) -> Path:
        return self.policy_dir / f"{self.policy_profile}.yaml"

    @field_validator("host")
    @classmethod
    def _loopback_only(cls, value: str) -> str:
        """The service must never listen on a network interface (RNF10)."""
        if value == "localhost":
            return value
        try:
            if ipaddress.ip_address(value).is_loopback:
                return value
        except ValueError:
            pass
        raise ValueError("SPIA listens only on a loopback address (127.0.0.1 / ::1 / localhost)")

    @field_validator("ollama_url")
    @classmethod
    def _strip_trailing_slash(cls, value: str) -> str:
        return value.rstrip("/")

    @model_validator(mode="after")
    def _installed_policy_dir(self) -> Settings:
        """Installed: the policies live in the data folder (an editable copy, made from the
        bundled ones on first start), because Program Files is read-only for the editor."""
        if FROZEN and "policy_dir" not in self.model_fields_set:
            self.policy_dir = self.data_dir / "policies"
        return self

    @property
    def base_url(self) -> str:
        return f"http://{self.host}:{self.port}"

    @property
    def database_url(self) -> str:
        return f"sqlite:///{(self.data_dir / 'spia.sqlite').as_posix()}"
