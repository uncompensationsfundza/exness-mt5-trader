# -*- mode: python ; coding: utf-8 -*-
from PyInstaller.utils.hooks import (
    collect_all,
    collect_dynamic_libs,
    collect_submodules,
    copy_metadata,
)

mt5_datas, mt5_binaries, mt5_hiddenimports = collect_all("MetaTrader5")
np_datas, np_binaries, np_hiddenimports = collect_all("numpy")

datas = mt5_datas + np_datas + copy_metadata("MetaTrader5") + copy_metadata("numpy")
binaries = mt5_binaries + np_binaries + collect_dynamic_libs("numpy")
hiddenimports = list(
    dict.fromkeys(
        mt5_hiddenimports
        + np_hiddenimports
        + collect_submodules("numpy._core")
        + [
            "numpy",
            "numpy._core",
            "numpy._core.multiarray",
            "numpy._core._multiarray_umath",
            "numpy._core._dtype_ctypes",
            "numpy._core._multiarray_tests",
            "MetaTrader5",
            "http.server",
            "json",
            "secrets",
            "threading",
        ]
    )
)

a = Analysis(
    ["mt5_bridge.py"],
    pathex=["."],
    binaries=binaries,
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[],
    noarchive=False,
)
pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.datas,
    [],
    name="ExnessMT5Bridge",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    console=False,
    disable_windowed_traceback=False,
)
