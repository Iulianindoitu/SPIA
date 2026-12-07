# PyInstaller spec for the SPIA desktop application (one folder, ARCHITECTURE §2.2).
# Build with scripts/build-installer.ps1; the folder is then packed by packaging/spia.iss.
from pathlib import Path

from PyInstaller.utils.hooks import collect_all, collect_submodules

ROOT = Path(SPECPATH).parent  # noqa: F821 - defined by PyInstaller

datas = [
    (str(ROOT / "app/frontend/dist"), "frontend/dist"),
    (str(ROOT / "policies"), "policies"),
    (str(ROOT / "datasets"), "datasets"),
    (str(ROOT / "app/backend/spia_app/migrations"), "spia_app/migrations"),
]
binaries = []
hiddenimports = (
    collect_submodules("spia_app")
    + collect_submodules("spia_core")
    + collect_submodules("spia_sdk")
    + collect_submodules("uvicorn")
    + ["keyring.backends.Windows", "sqlalchemy.dialects.sqlite"]
)
for package in ("onnxruntime", "tokenizers", "webview", "alembic"):
    d, b, h = collect_all(package)
    datas += d
    binaries += b
    hiddenimports += h

a = Analysis(  # noqa: F821
    [str(ROOT / "packaging/spia_entry.py")],
    pathex=[str(ROOT / "core"), str(ROOT / "sdk"), str(ROOT / "app/backend")],
    binaries=binaries,
    datas=datas,
    hiddenimports=hiddenimports,
    excludes=["tkinter", "matplotlib", "IPython", "pytest", "hypothesis"],
    noarchive=False,
)
pyz = PYZ(a.pure)  # noqa: F821
exe = EXE(  # noqa: F821
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="SPIA",
    console=False,  # a desktop window, no console
    version=None,
    icon=None,
)
coll = COLLECT(exe, a.binaries, a.datas, name="SPIA")  # noqa: F821
