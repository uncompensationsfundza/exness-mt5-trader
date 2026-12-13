"""
MT5 Multi-Broker Trader - Local Windows Desktop Bridge

Binds strictly to 127.0.0.1 (localhost) and bridges authenticated HTTP JSON requests
to the locally running and authenticated MetaTrader 5 terminal (any compatible
MT5 broker) using the official MetaTrader5 Python package.

Security & Safety guarantees:
- Binds only to 127.0.0.1 (never exposed publicly).
- Requires Bearer token authentication on all non-health endpoints.
- Never stores or accepts MT5 passwords; relies on the user's open MT5 terminal.
- Enforces DEMO/REAL explicit confirmation checks before order submission.
- Validates symbol trading permissions, volume bounds/step, margin, tick-size
  normalization, filling modes, idempotency keys, and post-execution verification.
"""

from __future__ import annotations

import hmac
import json
import logging
import os
import re
import secrets
import subprocess
import sys
import threading
import time
from dataclasses import dataclass
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple
from urllib.parse import parse_qs, urlparse

# MT5 Constants (aligned with MetaQuotes MetaTrader5 Python package)
TIMEFRAME_MAP_FALLBACK: Dict[str, int] = {
    "M1": 1,
    "M5": 5,
    "M15": 15,
    "M30": 30,
    "H1": 16385,
    "H4": 16388,
    "D1": 16408,
}

ORDER_TYPE_BUY = 0
ORDER_TYPE_SELL = 1
POSITION_TYPE_BUY = 0
POSITION_TYPE_SELL = 1

TRADE_ACTION_DEAL = 1
TRADE_ACTION_SLTP = 6

ORDER_TIME_GTC = 0
ORDER_FILLING_FOK = 0
ORDER_FILLING_IOC = 1
ORDER_FILLING_RETURN = 2

SYMBOL_FILLING_FOK = 1
SYMBOL_FILLING_IOC = 2

TRADE_RETCODE_DONE = 10009
TRADE_RETCODE_PLACED = 10008
TRADE_RETCODE_DONE_PARTIAL = 10010
TRADE_RETCODE_REQUOTE = 10004
TRADE_RETCODE_REJECT = 10006
TRADE_RETCODE_INVALID_VOLUME = 10014
TRADE_RETCODE_INVALID_PRICE = 10015
TRADE_RETCODE_INVALID_STOPS = 10016
TRADE_RETCODE_TRADE_DISABLED = 10017
TRADE_RETCODE_MARKET_CLOSED = 10018
TRADE_RETCODE_NO_MONEY = 10019

ACCOUNT_TRADE_MODE_DEMO = 0
ACCOUNT_TRADE_MODE_CONTEST = 1
ACCOUNT_TRADE_MODE_REAL = 2

ACCOUNT_MARGIN_MODE_RETAIL_NETTING = 0
ACCOUNT_MARGIN_MODE_EXCHANGE = 1
ACCOUNT_MARGIN_MODE_RETAIL_HEDGING = 2

SYMBOL_TRADE_MODE_DISABLED = 0
SYMBOL_TRADE_MODE_LONGONLY = 1
SYMBOL_TRADE_MODE_SHORTONLY = 2
SYMBOL_TRADE_MODE_CLOSEONLY = 3
SYMBOL_TRADE_MODE_FULL = 4


def _default_data_dir() -> Path:
    if sys.platform == "win32":
        base = Path(os.environ.get("LOCALAPPDATA", Path.home() / "AppData" / "Local"))
        return base / "ExnessMT5Trader"
    return Path.home() / ".exness_mt5_trader"


def _read_persisted_terminal_path() -> str:
    override_dir = os.environ.get("EXNESS_DATA_DIR", "").strip()
    data_dir = Path(override_dir) if override_dir else _default_data_dir()
    settings_file = data_dir / "settings.json"
    try:
        if settings_file.is_file():
            raw = json.loads(settings_file.read_text(encoding="utf-8"))
            if isinstance(raw, dict):
                val = raw.get("mt5TerminalPath")
                if isinstance(val, str):
                    return val.strip().strip('"')
    except Exception:
        pass
    return ""


def _resolve_terminal_exe(raw_path: str) -> Optional[Path]:
    cleaned = str(raw_path or "").strip().strip('"')
    if not cleaned:
        return None
    cand = Path(cleaned)
    if cand.is_file():
        return cand
    if cand.is_dir():
        for exe_name in ("terminal64.exe", "terminal.exe"):
            exe_path = cand / exe_name
            if exe_path.is_file():
                return exe_path
    return None


def _infer_terminal_label(exe_path: Path) -> str:
    folder = exe_path.parent.name or "MetaTrader 5"
    lowered = str(exe_path).lower()
    if "exness" in lowered:
        return f"Exness ({folder})"
    if "icmarkets" in lowered or "ic markets" in lowered:
        return f"IC Markets ({folder})"
    if "pepperstone" in lowered:
        return f"Pepperstone ({folder})"
    if "tickmill" in lowered:
        return f"Tickmill ({folder})"
    if "xm" in lowered:
        return f"XM ({folder})"
    if "ftmo" in lowered:
        return f"FTMO ({folder})"
    if "roboforex" in lowered:
        return f"RoboForex ({folder})"
    if "octa" in lowered:
        return f"OctaFX ({folder})"
    return folder


def discover_mt5_terminals(extra_paths: Optional[List[str]] = None) -> List[Dict[str, str]]:
    """Discover installed MetaTrader 5 terminal executables across any broker on Windows."""
    seen: Dict[str, Dict[str, str]] = {}

    def _add_candidate(raw: str, source: str) -> None:
        exe = _resolve_terminal_exe(raw)
        if exe is None:
            return
        try:
            resolved = str(exe.resolve())
        except OSError:
            resolved = str(exe)
        key = resolved.lower() if sys.platform == "win32" else resolved
        if key not in seen:
            seen[key] = {
                "path": resolved,
                "name": _infer_terminal_label(exe),
                "source": source,
            }

    for extra in extra_paths or []:
        _add_candidate(extra, "configured")

    env_path = os.environ.get("MT5_TERMINAL_PATH", "").strip().strip('"')
    if env_path:
        _add_candidate(env_path, "environment")

    persisted_path = _read_persisted_terminal_path()
    if persisted_path:
        _add_candidate(persisted_path, "saved")

    if sys.platform != "win32":
        return list(seen.values())

    roots = [
        os.environ.get("ProgramFiles", ""),
        os.environ.get("ProgramFiles(x86)", ""),
        str(Path(os.environ.get("LOCALAPPDATA", "")) / "Programs")
        if os.environ.get("LOCALAPPDATA")
        else "",
    ]
    for root in roots:
        if not root:
            continue
        root_path = Path(root)
        if not root_path.is_dir():
            continue
        try:
            for sub in root_path.iterdir():
                if not sub.is_dir():
                    continue
                direct = sub / "terminal64.exe"
                if direct.is_file():
                    _add_candidate(str(direct), "program_files")
                    continue
                # Check 1 nested directory (e.g. Program Files\Broker\MetaTrader 5\terminal64.exe)
                try:
                    for nested in sub.iterdir():
                        if nested.is_dir() and (nested / "terminal64.exe").is_file():
                            _add_candidate(str(nested / "terminal64.exe"), "program_files")
                except OSError:
                    pass
        except OSError:
            pass

    # Scan MetaQuotes Terminal origin.txt markers in %APPDATA%\MetaQuotes\Terminal\<hash>
    appdata = os.environ.get("APPDATA", "")
    if appdata:
        mq_dir = Path(appdata) / "MetaQuotes" / "Terminal"
        if mq_dir.is_dir():
            try:
                for inst_dir in mq_dir.iterdir():
                    origin_file = inst_dir / "origin.txt"
                    if origin_file.is_file():
                        try:
                            origin_text = origin_file.read_text(encoding="utf-16", errors="ignore").strip()
                            if not origin_text:
                                origin_text = origin_file.read_text(encoding="utf-8", errors="ignore").strip()
                            origin_text = origin_text.lstrip("\ufeff").strip()
                            if origin_text:
                                _add_candidate(origin_text, "metaquotes_origin")
                        except OSError:
                            pass
            except OSError:
                pass

    # Check MetaQuotes / Windows Uninstall registry keys across all MT5 brokers
    try:
        import winreg  # type: ignore

        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\MetaQuotes\Terminal") as key:
                sub_count = winreg.QueryInfoKey(key)[0]
                for idx in range(sub_count):
                    sub_name = winreg.EnumKey(key, idx)
                    with winreg.OpenKey(key, sub_name) as sub_key:
                        for val_name in ("InstallPath", "Path", "ExePath", ""):
                            try:
                                val, _ = winreg.QueryValueEx(sub_key, val_name)
                                if isinstance(val, str) and val.strip():
                                    _add_candidate(val, "registry_metaquotes")
                            except OSError:
                                pass
        except OSError:
            pass

        broker_hints = (
            "metatrader",
            "exness",
            "ic markets",
            "icmarkets",
            "pepperstone",
            "tickmill",
            "xm",
            "roboforex",
            "octa",
            "ftmo",
            "fxpro",
        )
        for hive, reg_path in (
            (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
            (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall"),
            (winreg.HKEY_CURRENT_USER, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
        ):
            try:
                with winreg.OpenKey(hive, reg_path) as key:
                    sub_count = winreg.QueryInfoKey(key)[0]
                    for idx in range(sub_count):
                        sub_name = winreg.EnumKey(key, idx)
                        try:
                            with winreg.OpenKey(key, sub_name) as sub_key:
                                try:
                                    disp, _ = winreg.QueryValueEx(sub_key, "DisplayName")
                                except OSError:
                                    disp = ""
                                disp_l = disp.lower() if isinstance(disp, str) else ""
                                if disp_l and any(h in disp_l for h in broker_hints):
                                    for val_name in ("InstallLocation", "DisplayIcon"):
                                        try:
                                            val, _ = winreg.QueryValueEx(sub_key, val_name)
                                            if isinstance(val, str) and val.strip():
                                                raw = val.split(",")[0].strip().strip('"')
                                                _add_candidate(raw, "registry_uninstall")
                                        except OSError:
                                            pass
                        except OSError:
                            pass
            except OSError:
                pass
    except Exception:
        pass

    return list(seen.values())


def _is_mt5_terminal_installed() -> bool:
    return len(discover_mt5_terminals()) > 0


def setup_logging(log_dir: Optional[Path] = None) -> logging.Logger:
    logger = logging.getLogger("exness_mt5_bridge")
    if logger.handlers:
        return logger
    logger.setLevel(logging.INFO)
    fmt = logging.Formatter("%(asctime)s [%(levelname)s] %(message)s")
    if sys.stdout is not None:
        stream_h = logging.StreamHandler(sys.stdout)
        stream_h.setFormatter(fmt)
        logger.addHandler(stream_h)

    try:
        target_dir = log_dir or (_default_data_dir() / "logs")
        target_dir.mkdir(parents=True, exist_ok=True)
        file_h = logging.FileHandler(target_dir / "mt5_bridge.log", encoding="utf-8")
        file_h.setFormatter(fmt)
        logger.addHandler(file_h)
    except OSError:
        pass
    return logger


def load_or_create_token(token_file: Optional[Path] = None) -> str:
    env_token = os.environ.get("MT5_BRIDGE_TOKEN", "").strip()
    if env_token:
        return env_token
    path = token_file or (_default_data_dir() / "bridge.token")
    try:
        if path.exists():
            existing = path.read_text(encoding="utf-8").strip()
            if len(existing) >= 32:
                return existing
        path.parent.mkdir(parents=True, exist_ok=True)
        generated = secrets.token_urlsafe(32)
        path.write_text(generated, encoding="utf-8")
        if sys.platform == "win32":
            username = os.environ.get("USERNAME", "")
            if username:
                creation_flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
                subprocess.run(
                    ["icacls", str(path), "/inheritance:r", "/grant:r", f"{username}:F"],
                    check=False,
                    capture_output=True,
                    creationflags=creation_flags,
                )
        else:
            os.chmod(path, 0o600)
        return generated
    except OSError:
        return secrets.token_urlsafe(32)


def _attr(obj: Any, key: str, default: Any = None) -> Any:
    if obj is None:
        return default
    if isinstance(obj, dict):
        val = obj.get(key, default)
    else:
        dtype = getattr(obj, "dtype", None)
        names = getattr(dtype, "names", None)
        if names and key in names:
            val = obj[key]
        elif hasattr(obj, key):
            val = getattr(obj, key, default)
        else:
            try:
                val = obj[key]
            except (KeyError, IndexError, TypeError):
                val = default
    if hasattr(val, "item") and callable(getattr(val, "item", None)):
        try:
            return val.item()
        except Exception:
            return val
    return val


def _account_mode_label(trade_mode: Any) -> str:
    if trade_mode == ACCOUNT_TRADE_MODE_REAL:
        return "REAL"
    if trade_mode == ACCOUNT_TRADE_MODE_DEMO:
        return "DEMO"
    if trade_mode == ACCOUNT_TRADE_MODE_CONTEST:
        return "CONTEST"
    return "UNKNOWN"


def _margin_mode_label(margin_mode: Any) -> str:
    if margin_mode == ACCOUNT_MARGIN_MODE_RETAIL_HEDGING:
        return "HEDGING"
    if margin_mode == ACCOUNT_MARGIN_MODE_RETAIL_NETTING:
        return "NETTING"
    if margin_mode == ACCOUNT_MARGIN_MODE_EXCHANGE:
        return "EXCHANGE"
    return "UNKNOWN"


def _symbol_trade_mode_label(trade_mode: Any) -> str:
    if trade_mode == SYMBOL_TRADE_MODE_FULL:
        return "FULL"
    if trade_mode == SYMBOL_TRADE_MODE_LONGONLY:
        return "LONGONLY"
    if trade_mode == SYMBOL_TRADE_MODE_SHORTONLY:
        return "SHORTONLY"
    if trade_mode == SYMBOL_TRADE_MODE_CLOSEONLY:
        return "CLOSEONLY"
    if trade_mode == SYMBOL_TRADE_MODE_DISABLED:
        return "DISABLED"
    return "UNKNOWN"


def _filling_modes_list(filling_flags: int) -> List[str]:
    modes: List[str] = []
    if filling_flags & SYMBOL_FILLING_IOC:
        modes.append("IOC")
    if filling_flags & SYMBOL_FILLING_FOK:
        modes.append("FOK")
    if not modes:
        modes.append("RETURN")
    else:
        modes.append("RETURN")
    return modes


APPROVED_BASES: Tuple[str, ...] = (
    "EURUSD",
    "USDJPY",
    "GBPUSD",
    "AUDUSD",
    "USDCAD",
    "XAUUSD",
    "BTCUSD",
    "ETHUSD",
)

_APPROVED_SUFFIX_RE = re.compile(
    r"^(?:\.|[._-]?(?:M|C|R|Z|A|B|E|I|S|P|F|K|V|X|PRO|RAW|ECN|STD|CENT|MINI|MICRO|ZERO|PRIME|VIP|CASH|CFD|\d+)(?:\.[A-Z0-9]+)?|#|\+)$",
    re.IGNORECASE,
)

_SPLIT_PAIR_RE = re.compile(r"^([A-Z]{3})[/-]?([A-Z]{3})(.*)$")

_SUFFIX_PRIORITY: Tuple[str, ...] = (
    ".M",
    "_M",
    "M",
    "",
    "C",
    "R",
    "Z",
    ".",
    ".C",
    ".R",
    ".Z",
    "_C",
    "_R",
    "_Z",
    ".A",
    ".B",
    ".E",
    ".I",
    ".S",
    ".P",
    ".F",
    ".V",
    ".X",
    "PRO",
    ".PRO",
    "_PRO",
    "-PRO",
    "RAW",
    ".RAW",
    "_RAW",
    "-RAW",
    "ECN",
    ".ECN",
    "_ECN",
    "-ECN",
    "STD",
    ".STD",
    "_STD",
    "MICRO",
    ".MICRO",
    "MINI",
    "CASH",
    ".CASH",
    "VIP",
    "+",
    "#",
)


def _split_approved_base_and_suffix(raw_symbol: str) -> Optional[Tuple[str, str]]:
    cleaned = str(raw_symbol or "").strip().upper()
    if not cleaned:
        return None
    for base in APPROVED_BASES:
        if cleaned == base:
            return base, ""
        if cleaned.startswith(base):
            rest = cleaned[len(base) :]
            if _APPROVED_SUFFIX_RE.match(rest):
                return base, rest
    m = _SPLIT_PAIR_RE.match(cleaned)
    if m:
        joined = f"{m.group(1)}{m.group(2)}"
        rest = m.group(3)
        if joined in APPROVED_BASES and (not rest or _APPROVED_SUFFIX_RE.match(rest)):
            return joined, rest
    return None


def _canonical_approved_base(raw_symbol: str) -> Optional[str]:
    split_res = _split_approved_base_and_suffix(raw_symbol)
    return split_res[0] if split_res is not None else None


def _symbols_match_canonical_or_exact(sym_a: str, sym_b: str) -> bool:
    a = str(sym_a or "").strip().upper()
    b = str(sym_b or "").strip().upper()
    if not a or not b:
        return False
    if a == b:
        return True
    base_a = _canonical_approved_base(a)
    base_b = _canonical_approved_base(b)
    return base_a is not None and base_a == base_b


_LINKED_ORIG_TICKET_RE = re.compile(
    r"(?:MT5Trader-HEDGE-|ExnessMT5Trader-HEDGE-|MT5-HG-|MT5-REC-|MT5Trader-REC-|ExnessMT5Trader-REC-)(\d+)"
)


def _extract_linked_original_ticket(payload: Dict[str, Any], comment_text: str) -> Optional[int]:
    raw_orig = payload.get("original_ticket")
    if raw_orig is not None and str(raw_orig).strip() != "":
        try:
            parsed = int(raw_orig)
            if parsed > 0:
                return parsed
        except (TypeError, ValueError):
            pass
    m = _LINKED_ORIG_TICKET_RE.search(str(comment_text or "").strip())
    if m:
        parsed = int(m.group(1))
        if parsed > 0:
            return parsed
    return None


def _suffix_sort_key(symbol_name: str, base: str, preferred_suffix: str = "") -> Tuple[int, int, str]:
    split_res = _split_approved_base_and_suffix(symbol_name)
    rest = split_res[1] if split_res is not None else str(symbol_name or "").strip().upper()[len(base) :]
    pref = preferred_suffix.strip().upper()
    pref_rank = 0 if (pref and rest == pref) else 1
    if rest in _SUFFIX_PRIORITY:
        return (pref_rank, _SUFFIX_PRIORITY.index(rest), rest)
    return (pref_rank, len(_SUFFIX_PRIORITY) + len(rest), rest)


def _resolve_pip_size(symbol: str, digits: int, point: float) -> float:
    safe_point = float(point) if point and point > 0 else 0.00001
    canon = _canonical_approved_base(symbol)
    upper = str(symbol or "").upper()
    if canon in ("BTCUSD", "ETHUSD") or "BTC" in upper or "ETH" in upper:
        return safe_point if safe_point > 1.0 else 1.0
    if canon == "XAUUSD" or "XAU" in upper or "XAG" in upper:
        if digits == 3:
            return safe_point * 100.0
        return safe_point * 10.0
    if digits in (2, 4):
        return safe_point
    return safe_point * 10.0


def _volume_precision(vol_step: float) -> int:
    if not vol_step or vol_step <= 0:
        return 2
    formatted = f"{vol_step:.8f}".rstrip("0").rstrip(".")
    if "." in formatted:
        return min(6, max(2, len(formatted.split(".", 1)[1])))
    return 2


def _symbol_untradable_reason(
    sym: Any,
    quote_pending: bool = False,
    select_failed: bool = False,
) -> Optional[str]:
    if select_failed:
        return "MarketWatch selection failed (symbol_select returned false)"
    trade_mode = _attr(sym, "trade_mode", SYMBOL_TRADE_MODE_FULL)
    if trade_mode == SYMBOL_TRADE_MODE_DISABLED:
        return "Trading disabled on symbol"
    if trade_mode == SYMBOL_TRADE_MODE_CLOSEONLY:
        return "Close-only mode active"
    bid = float(_attr(sym, "bid", 0.0) or 0.0)
    ask = float(_attr(sym, "ask", 0.0) or 0.0)
    if bid <= 0.0 or ask <= 0.0:
        if quote_pending:
            return "Waiting for initial quote after MarketWatch activation"
        return "Market closed or no live quote"
    return None


def _symbol_availability_status(
    sym: Any,
    quote_pending: bool = False,
    select_failed: bool = False,
) -> str:
    if select_failed:
        return "SELECT_FAILED"
    trade_mode = _attr(sym, "trade_mode", SYMBOL_TRADE_MODE_FULL)
    if trade_mode == SYMBOL_TRADE_MODE_DISABLED:
        return "TRADING_DISABLED"
    if trade_mode == SYMBOL_TRADE_MODE_CLOSEONLY:
        return "CLOSE_ONLY"
    bid = float(_attr(sym, "bid", 0.0) or 0.0)
    ask = float(_attr(sym, "ask", 0.0) or 0.0)
    if bid <= 0.0 or ask <= 0.0:
        return "WAITING_QUOTE" if quote_pending else "MARKET_CLOSED"
    return "AVAILABLE"


def _normalize_price(price: float, tick_size: float, digits: int) -> float:
    if tick_size and tick_size > 0:
        steps = round(price / tick_size)
        return round(steps * tick_size, digits)
    return round(price, digits)


def _resolve_filling_mode(sym: Any) -> int:
    filling_mode = int(_attr(sym, "filling_mode", 0) or 0)
    if filling_mode & SYMBOL_FILLING_IOC:
        return ORDER_FILLING_IOC
    if filling_mode & SYMBOL_FILLING_FOK:
        return ORDER_FILLING_FOK
    return ORDER_FILLING_RETURN


def _calculate_ema(closes: List[float], period: int = 200) -> List[float]:
    if not closes:
        return []
    k = 2.0 / (period + 1.0)
    ema_vals: List[float] = []
    ema = closes[0]
    for c in closes:
        ema = c * k + ema * (1.0 - k)
        ema_vals.append(ema)
    return ema_vals


@dataclass
class BridgeConfig:
    host: str = "127.0.0.1"
    port: int = 18765
    token: str = ""
    reconnect_interval_sec: float = 3.0
    idempotency_ttl_sec: float = 15.0
    allowed_origins: Tuple[str, ...] = (
        "http://127.0.0.1:3000",
        "http://localhost:3000",
        "http://127.0.0.1:4173",
        "http://localhost:4173",
        "http://127.0.0.1:18766",
        "http://localhost:18766",
    )


class MT5BridgeService:
    """Thread-safe service wrapping MetaTrader5 API calls, validation, and reconnection."""

    def __init__(
        self,
        mt5_module: Any = None,
        logger: Optional[logging.Logger] = None,
        reconnect_interval_sec: float = 3.0,
        idempotency_ttl_sec: float = 15.0,
        terminal_installed_detector: Optional[Callable[[], bool]] = None,
    ) -> None:
        self.logger = logger or setup_logging()
        self._mt5 = mt5_module
        self._mt5_injected = mt5_module is not None
        self._terminal_installed_detector = terminal_installed_detector
        self._numpy_loaded = self._mt5_injected
        self._mt5_import_error: Optional[str] = None
        if self._mt5 is None:
            try:
                import numpy as _np  # noqa: F401
                import numpy._core.multiarray  # noqa: F401

                self._numpy_loaded = True
                import MetaTrader5 as mt5_pkg  # type: ignore

                self._mt5 = mt5_pkg
            except Exception as exc:
                self._mt5_import_error = str(exc)
                self._mt5 = None
                self.logger.exception("Failed to import NumPy/MetaTrader5 runtime: %s", exc)

        self._lock = threading.RLock()
        self._connected = False
        self._last_error: Optional[str] = self._mt5_import_error
        self._reconnect_attempts = 0
        self._reconnect_interval_sec = reconnect_interval_sec
        self._idempotency_ttl_sec = idempotency_ttl_sec
        self._recent_orders: Dict[str, Tuple[float, Dict[str, Any]]] = {}
        self._market_closed_until: Dict[str, Tuple[int, float]] = {}
        self._newly_selected_at: Dict[str, float] = {}
        self._selected_terminal_path: str = (
            os.environ.get("MT5_TERMINAL_PATH", "").strip().strip('"')
            or _read_persisted_terminal_path()
        )
        self._active_terminal_path: str = ""
        self._stop_event = threading.Event()
        self._monitor_thread: Optional[threading.Thread] = None

    def start_monitor(self, wait_initial: bool = True) -> None:
        if wait_initial:
            self.ensure_connected()
        if self._monitor_thread and self._monitor_thread.is_alive():
            return
        self._stop_event.clear()
        self._monitor_thread = threading.Thread(
            target=self._monitor_loop, name="mt5-connection-monitor", daemon=True
        )
        self._monitor_thread.start()

    def stop(self) -> None:
        self._stop_event.set()
        if self._monitor_thread and self._monitor_thread.is_alive():
            self._monitor_thread.join(timeout=2.0)
        with self._lock:
            if self._mt5 is not None and self._connected:
                try:
                    self._mt5.shutdown()
                except Exception:
                    pass
            self._connected = False

    def _monitor_loop(self) -> None:
        while not self._stop_event.is_set():
            try:
                self.check_connection()
            except Exception as exc:
                self.logger.warning("Monitor check failed: %s", exc)
            self._stop_event.wait(self._reconnect_interval_sec)

    def _effective_terminal_path(self) -> Optional[Path]:
        env_path = os.environ.get("MT5_TERMINAL_PATH", "").strip().strip('"')
        raw = env_path or self._selected_terminal_path or _read_persisted_terminal_path()
        if not raw:
            return None
        return _resolve_terminal_exe(raw)

    def ensure_connected(self) -> bool:
        with self._lock:
            if self._mt5 is None:
                self._connected = False
                self._last_error = (
                    self._mt5_import_error
                    or "MetaTrader5 Python package is unavailable on this platform."
                )
                return False

            if self._connected:
                term = self._mt5.terminal_info()
                acct = self._mt5.account_info()
                if term is not None and acct is not None and bool(_attr(term, "connected", True)):
                    return True
                self._connected = False
                self._last_error = "Lost connection to MetaTrader 5 terminal."
                self.logger.warning("MT5 terminal disconnected; attempting reconnect...")

            # Attempt initialize without passing passwords (uses open authenticated terminal)
            chosen_exe = self._effective_terminal_path()
            if chosen_exe is not None and chosen_exe.exists():
                try:
                    ok = bool(self._mt5.initialize(path=str(chosen_exe)))
                except TypeError:
                    ok = bool(self._mt5.initialize())
            else:
                ok = bool(self._mt5.initialize())
            if not ok:
                err = self._mt5.last_error()
                self._connected = False
                self._reconnect_attempts += 1
                self._last_error = f"MT5 initialize failed: {err}"
                return False

            term = self._mt5.terminal_info()
            acct = self._mt5.account_info()
            if term is None or acct is None:
                self._connected = False
                self._reconnect_attempts += 1
                self._last_error = "MT5 terminal running, but no trading account is logged in."
                return False

            if not bool(_attr(term, "connected", True)):
                self._connected = False
                self._reconnect_attempts += 1
                self._last_error = "MT5 terminal is not connected to your broker trade server."
                return False

            term_path_val = str(_attr(term, "path", "") or "")
            if not term_path_val and chosen_exe is not None:
                term_path_val = str(chosen_exe)
            self._active_terminal_path = term_path_val

            if not self._connected:
                self.logger.info(
                    "Connected to MT5 terminal (broker=%s, account=%s, server=%s, mode=%s, margin=%s)",
                    _attr(acct, "company", ""),
                    _attr(acct, "login"),
                    _attr(acct, "server"),
                    _account_mode_label(_attr(acct, "trade_mode")),
                    _margin_mode_label(_attr(acct, "margin_mode", ACCOUNT_MARGIN_MODE_RETAIL_HEDGING)),
                )
            self._connected = True
            self._reconnect_attempts = 0
            self._last_error = None
            return True

    def check_connection(self) -> bool:
        return self.ensure_connected()

    def _terminal_installed_flag(self) -> bool:
        if self._terminal_installed_detector is not None:
            return bool(self._terminal_installed_detector())
        if self._mt5_injected:
            return bool(getattr(self._mt5, "terminal_installed", True))
        return _is_mt5_terminal_installed()

    def get_terminals(self) -> Tuple[int, Dict[str, Any]]:
        with self._lock:
            extra = [p for p in (self._selected_terminal_path, self._active_terminal_path) if p]
            detected = discover_mt5_terminals(extra_paths=extra)
            if self._mt5_injected and not detected and self._terminal_installed_flag():
                mock_path = self._active_terminal_path or self._selected_terminal_path or r"C:\Program Files\MetaTrader 5\terminal64.exe"
                detected = [{"path": mock_path, "name": "MetaTrader 5", "source": "detected"}]
            return 200, {
                "detected": detected,
                "selected_path": self._selected_terminal_path,
                "active_path": self._active_terminal_path,
                "mt5_installed": self._terminal_installed_flag(),
            }

    def select_terminal(self, terminal_path: str) -> Tuple[int, Dict[str, Any]]:
        cleaned = str(terminal_path or "").strip().strip('"')
        with self._lock:
            if cleaned:
                resolved = _resolve_terminal_exe(cleaned)
                if resolved is None:
                    return 400, {
                        "error": f"Selected MetaTrader 5 terminal executable was not found: {cleaned}"
                    }
                try:
                    self._selected_terminal_path = str(resolved.resolve())
                except OSError:
                    self._selected_terminal_path = str(resolved)
            else:
                self._selected_terminal_path = ""

            if self._mt5 is not None:
                try:
                    self._mt5.shutdown()
                except Exception:
                    pass
            self._connected = False
            self._active_terminal_path = ""

        connected = self.ensure_connected()
        status = self.get_status(nonblocking=True)
        return 200, {
            "ok": True,
            "connected": connected,
            "selected_path": self._selected_terminal_path,
            "active_path": self._active_terminal_path,
            "status": status,
        }

    def get_status(self, nonblocking: bool = False) -> Dict[str, Any]:
        installed = self._terminal_installed_flag()
        if nonblocking:
            acquired = self._lock.acquire(blocking=False)
            if not acquired:
                return {
                    "bridge_running": True,
                    "numpy_loaded": self._numpy_loaded,
                    "mt5_package_loaded": self._mt5 is not None,
                    "mt5_installed": installed,
                    "mt5_connected": self._connected,
                    "trade_allowed": False,
                    "account_mode": "UNKNOWN",
                    "margin_mode": "UNKNOWN",
                    "server": "",
                    "company": "",
                    "terminal_path": self._active_terminal_path or self._selected_terminal_path,
                    "reconnect_attempts": self._reconnect_attempts,
                    "last_error": self._last_error or "Checking MetaTrader 5 terminal connection...",
                }
            try:
                term = self._mt5.terminal_info() if (self._mt5 and self._connected) else None
                acct = self._mt5.account_info() if (self._mt5 and self._connected) else None
                clock = self._detect_broker_server_clock() if (self._mt5 and self._connected) else {"server_time": 0, "server_utc_offset_sec": 0}
                return {
                    "bridge_running": True,
                    "numpy_loaded": self._numpy_loaded,
                    "mt5_package_loaded": self._mt5 is not None,
                    "mt5_installed": installed,
                    "mt5_connected": self._connected,
                    "trade_allowed": bool(_attr(term, "trade_allowed", False)) and bool(
                        _attr(acct, "trade_allowed", False)
                    ),
                    "account_mode": _account_mode_label(_attr(acct, "trade_mode")) if acct else "UNKNOWN",
                    "margin_mode": _margin_mode_label(_attr(acct, "margin_mode")) if acct else "UNKNOWN",
                    "server": _attr(acct, "server", "") if acct else "",
                    "company": _attr(acct, "company", "") if acct else "",
                    "terminal_path": self._active_terminal_path or str(_attr(term, "path", "") or self._selected_terminal_path),
                    "reconnect_attempts": self._reconnect_attempts,
                    "last_error": self._last_error,
                    "server_time": clock["server_time"],
                    "server_utc_offset_sec": clock["server_utc_offset_sec"],
                }
            finally:
                self._lock.release()

        connected = self.ensure_connected()
        with self._lock:
            term = self._mt5.terminal_info() if (self._mt5 and connected) else None
            acct = self._mt5.account_info() if (self._mt5 and connected) else None
            clock = self._detect_broker_server_clock() if (self._mt5 and connected) else {"server_time": 0, "server_utc_offset_sec": 0}
            return {
                "bridge_running": True,
                "numpy_loaded": self._numpy_loaded,
                "mt5_package_loaded": self._mt5 is not None,
                "mt5_installed": self._terminal_installed_flag(),
                "mt5_connected": connected,
                "trade_allowed": bool(_attr(term, "trade_allowed", False)) and bool(
                    _attr(acct, "trade_allowed", False)
                ),
                "account_mode": _account_mode_label(_attr(acct, "trade_mode")) if acct else "UNKNOWN",
                "margin_mode": _margin_mode_label(_attr(acct, "margin_mode")) if acct else "UNKNOWN",
                "server": _attr(acct, "server", "") if acct else "",
                "company": _attr(acct, "company", "") if acct else "",
                "terminal_path": self._active_terminal_path or str(_attr(term, "path", "") or self._selected_terminal_path),
                "reconnect_attempts": self._reconnect_attempts,
                "last_error": self._last_error,
                "server_time": clock["server_time"],
                "server_utc_offset_sec": clock["server_utc_offset_sec"],
            }

    def get_account_info(self) -> Tuple[int, Dict[str, Any]]:
        if not self.ensure_connected():
            return 503, {"error": self._last_error or "MT5 not connected"}
        with self._lock:
            acct = self._mt5.account_info()
            term = self._mt5.terminal_info()
            if acct is None:
                return 503, {"error": "Unable to read MT5 account info"}
            mode = _account_mode_label(_attr(acct, "trade_mode"))
            margin_mode = _margin_mode_label(_attr(acct, "margin_mode"))
            return 200, {
                "login": int(_attr(acct, "login", 0)),
                "balance": round(float(_attr(acct, "balance", 0.0)), 2),
                "equity": round(float(_attr(acct, "equity", 0.0)), 2),
                "margin": round(float(_attr(acct, "margin", 0.0)), 2),
                "free_margin": round(float(_attr(acct, "margin_free", 0.0)), 2),
                "leverage": int(_attr(acct, "leverage", 0)),
                "currency": str(_attr(acct, "currency", "USD")),
                "server": str(_attr(acct, "server", "")),
                "company": str(_attr(acct, "company", "MT5 Broker") or "MT5 Broker"),
                "trade_mode": mode,
                "margin_mode": margin_mode,
                "terminal_path": self._active_terminal_path or str(_attr(term, "path", "") or self._selected_terminal_path),
                "trade_allowed": bool(_attr(acct, "trade_allowed", False)),
            }

    def _detect_broker_server_clock(self, tick_times: Optional[List[int]] = None) -> Dict[str, int]:
        samples: List[int] = [int(t) for t in (tick_times or []) if t and int(t) > 1_000_000_000]
        if not samples and self._mt5 is not None:
            try:
                all_syms = self._mt5.symbols_get() or []
            except Exception:
                all_syms = []
            # Sample visible or approved symbols quickly to read the terminal's Market Watch broker clock
            checked = 0
            for s in all_syms:
                name = str(_attr(s, "name", ""))
                if not name:
                    continue
                if not bool(_attr(s, "visible", True)) and _canonical_approved_base(name) is None:
                    continue
                tick = self._mt5.symbol_info_tick(name)
                t_sec = int(_attr(tick, "time", 0) or 0)
                if t_sec > 1_000_000_000:
                    samples.append(t_sec)
                checked += 1
                if checked >= 12 and samples:
                    break

        if not samples:
            return {"server_time": 0, "server_utc_offset_sec": 0}

        server_time = max(samples)
        utc_now = int(time.time())
        raw_offset = server_time - utc_now
        # Broker server offsets align on 30-minute (1800s) increments; ignore transient few-second tick lag
        snapped_offset = int(round(raw_offset / 1800.0) * 1800) if abs(raw_offset) >= 900 else 0
        return {
            "server_time": server_time,
            "server_utc_offset_sec": snapped_offset,
        }

    def _resolve_symbol_name(
        self,
        symbol: str,
        all_syms: Optional[List[Any]] = None,
        by_lower: Optional[Dict[str, str]] = None,
        canon_groups: Optional[Dict[str, List[Any]]] = None,
    ) -> Optional[str]:
        sym_info = self._mt5.symbol_info(symbol)
        if sym_info is not None and _attr(sym_info, "trade_mode", SYMBOL_TRADE_MODE_FULL) != SYMBOL_TRADE_MODE_DISABLED:
            return str(_attr(sym_info, "name", symbol) or symbol)

        syms = all_syms if all_syms is not None else (self._mt5.symbols_get() or [])
        lower_map = (
            by_lower
            if by_lower is not None
            else {
                str(_attr(s, "name", "")).lower(): str(_attr(s, "name", ""))
                for s in syms
                if _attr(s, "name", "")
            }
        )
        exact_ci_name = lower_map.get(symbol.lower())
        if exact_ci_name:
            ci_info = sym_info if sym_info is not None else self._mt5.symbol_info(exact_ci_name)
            if ci_info is not None and _attr(ci_info, "trade_mode", SYMBOL_TRADE_MODE_FULL) != SYMBOL_TRADE_MODE_DISABLED:
                return exact_ci_name

        split_res = _split_approved_base_and_suffix(symbol)
        canonical = split_res[0] if split_res is not None else None
        if canonical is not None:
            req_suffix = split_res[1] if split_res is not None else ""
            if canon_groups is not None:
                candidates = list(canon_groups.get(canonical, []))
            else:
                candidates = [
                    s
                    for s in syms
                    if _attr(s, "name", "") and _canonical_approved_base(str(_attr(s, "name", ""))) == canonical
                ]
            if candidates:
                candidates.sort(
                    key=lambda s: (
                        0 if _attr(s, "trade_mode", SYMBOL_TRADE_MODE_FULL) != SYMBOL_TRADE_MODE_DISABLED else 1,
                        0 if bool(_attr(s, "visible", True)) else 1,
                        *_suffix_sort_key(str(_attr(s, "name", "")), canonical, req_suffix),
                    )
                )
                best_name = str(_attr(candidates[0], "name", ""))
                best_mode = _attr(candidates[0], "trade_mode", SYMBOL_TRADE_MODE_FULL)
                if best_mode != SYMBOL_TRADE_MODE_DISABLED:
                    return best_name
            if exact_ci_name:
                return exact_ci_name
            if sym_info is not None:
                return str(_attr(sym_info, "name", symbol) or symbol)
            if candidates:
                return str(_attr(candidates[0], "name", ""))
            return None

        if sym_info is not None:
            return str(_attr(sym_info, "name", symbol) or symbol)
        if exact_ci_name:
            return exact_ci_name

        base = symbol[:-1] if len(symbol) > 3 and symbol[-1] in ("m", "c", "r", "z") else symbol
        for cand in (base, f"{base}m", f"{base}c", f"{base}r", f"{base}z"):
            matched = lower_map.get(cand.lower())
            if matched:
                return matched
        return None

    def get_symbols(
        self,
        limit: int = 80,
        search: str = "",
        priority_symbols: Optional[List[str]] = None,
    ) -> Tuple[int, Dict[str, Any]]:
        if not self.ensure_connected():
            return 503, {"error": self._last_error or "MT5 not connected"}
        with self._lock:
            all_syms = self._mt5.symbols_get() or []
            sym_by_name: Dict[str, Any] = {}
            by_lower: Dict[str, str] = {}
            canon_groups: Dict[str, List[Any]] = {}
            for s in all_syms:
                s_name = str(_attr(s, "name", ""))
                if not s_name:
                    continue
                sym_by_name[s_name] = s
                by_lower[s_name.lower()] = s_name
                s_canon = _canonical_approved_base(s_name)
                if s_canon is not None:
                    canon_groups.setdefault(s_canon, []).append(s)

            q = search.strip().lower()
            now_wall = time.time()
            ordered_syms: List[Any] = []
            seen_names: set[str] = set()
            newly_selected: set[str] = set()
            select_failed: set[str] = set()

            def _enqueue_symbol(sym_obj: Any) -> None:
                name = str(_attr(sym_obj, "name", ""))
                if not name or name in seen_names:
                    return
                if not bool(_attr(sym_obj, "visible", True)):
                    selected_ok = bool(self._mt5.symbol_select(name, True))
                    refreshed = self._mt5.symbol_info(name)
                    if refreshed is not None:
                        sym_obj = refreshed
                    still_hidden = not bool(_attr(sym_obj, "visible", False))
                    if not selected_ok and still_hidden:
                        select_failed.add(name)
                    else:
                        newly_selected.add(name)
                        self._newly_selected_at[name] = now_wall
                elif name in self._newly_selected_at and (now_wall - self._newly_selected_at[name]) <= 8.0:
                    newly_selected.add(name)
                seen_names.add(name)
                ordered_syms.append(sym_obj)

            if priority_symbols and not q:
                for req_sym in priority_symbols:
                    req_clean = req_sym.strip()
                    if not req_clean:
                        continue
                    resolved = self._resolve_symbol_name(req_clean, all_syms, by_lower, canon_groups)
                    if not resolved or resolved in seen_names:
                        continue
                    sym_obj = sym_by_name.get(resolved) or self._mt5.symbol_info(resolved)
                    if sym_obj is None:
                        continue
                    _enqueue_symbol(sym_obj)

            # Always ensure every available approved base (Forex, Gold, BTCUSD, ETHUSD)
            # is discovered with any broker suffix before applying limit truncation,
            # unless the caller explicitly requested a smaller limit than the universe size.
            if not q and int(limit) >= len(APPROVED_BASES):
                for base in APPROVED_BASES:
                    if any(_canonical_approved_base(n) == base for n in seen_names):
                        continue
                    resolved = self._resolve_symbol_name(base, all_syms, by_lower, canon_groups)
                    if resolved and resolved not in seen_names:
                        sym_obj = sym_by_name.get(resolved) or self._mt5.symbol_info(resolved)
                        if sym_obj is not None:
                            _enqueue_symbol(sym_obj)

            approved_count = len(ordered_syms)
            effective_limit = max(int(limit), approved_count) if not q and int(limit) >= len(APPROVED_BASES) else int(limit)

            for s in all_syms:
                if len(ordered_syms) >= effective_limit:
                    break
                name = str(_attr(s, "name", ""))
                if not name or name in seen_names:
                    continue
                if q and q not in name.lower():
                    continue
                visible = bool(_attr(s, "visible", True))
                if not visible and not q:
                    continue
                _enqueue_symbol(s)

            results: List[Dict[str, Any]] = []
            tick_times: List[int] = []
            for s in ordered_syms:
                name = str(_attr(s, "name", ""))
                if not bool(_attr(s, "visible", True)) and name not in select_failed:
                    selected_ok = bool(self._mt5.symbol_select(name, True))
                    s = self._mt5.symbol_info(name) or s
                    if not selected_ok and not bool(_attr(s, "visible", False)):
                        select_failed.add(name)
                    else:
                        newly_selected.add(name)
                        self._newly_selected_at[name] = time.time()

                tick = self._mt5.symbol_info_tick(name)
                tick_bid = float(_attr(tick, "bid", 0.0) or 0.0)
                tick_ask = float(_attr(tick, "ask", 0.0) or 0.0)
                sym_bid = float(_attr(s, "bid", 0.0) or 0.0)
                sym_ask = float(_attr(s, "ask", 0.0) or 0.0)
                bid = tick_bid if tick_bid > 0.0 else sym_bid
                ask = tick_ask if tick_ask > 0.0 else sym_ask

                # Newly added MarketWatch symbols often need a brief tick poll for the initial quote to arrive
                if (
                    (bid <= 0.0 or ask <= 0.0)
                    and name in newly_selected
                    and name not in select_failed
                    and _attr(s, "trade_mode", SYMBOL_TRADE_MODE_FULL) != SYMBOL_TRADE_MODE_DISABLED
                ):
                    for _ in range(5):
                        time.sleep(0.06)
                        tick = self._mt5.symbol_info_tick(name)
                        s = self._mt5.symbol_info(name) or s
                        tick_bid = float(_attr(tick, "bid", 0.0) or 0.0)
                        tick_ask = float(_attr(tick, "ask", 0.0) or 0.0)
                        sym_bid = float(_attr(s, "bid", 0.0) or 0.0)
                        sym_ask = float(_attr(s, "ask", 0.0) or 0.0)
                        bid = tick_bid if tick_bid > 0.0 else sym_bid
                        ask = tick_ask if tick_ask > 0.0 else sym_ask
                        if bid > 0.0 and ask > 0.0:
                            break

                if bid > 0.0 and ask > 0.0:
                    self._newly_selected_at.pop(name, None)

                tick_time = int(_attr(tick, "time", 0) or 0)
                tick_time_msc = int(_attr(tick, "time_msc", 0) or 0)
                if tick_time > 1_000_000_000:
                    tick_times.append(tick_time)

                quote_pending = (name in newly_selected) and (bid <= 0.0 or ask <= 0.0) and (name not in select_failed)
                digits = int(_attr(s, "digits", 5) or 5)
                point = float(_attr(s, "point", 0.00001) or 0.00001)
                tick_size = float(_attr(s, "trade_tick_size", point) or point)
                pip_size = _resolve_pip_size(name, digits, point)
                sym_state_info = {
                    "trade_mode": _attr(s, "trade_mode", SYMBOL_TRADE_MODE_FULL),
                    "bid": bid,
                    "ask": ask,
                }
                reason = _symbol_untradable_reason(
                    sym_state_info,
                    quote_pending=quote_pending,
                    select_failed=(name in select_failed),
                )
                availability_status = _symbol_availability_status(
                    sym_state_info,
                    quote_pending=quote_pending,
                    select_failed=(name in select_failed),
                )

                closed_entry = self._market_closed_until.get(name)
                if closed_entry is not None:
                    closed_tick_ts, closed_until_wall = closed_entry
                    if (tick_time > 1_000_000_000 and tick_time > closed_tick_ts) or time.time() >= closed_until_wall:
                        self._market_closed_until.pop(name, None)
                    elif reason is None:
                        reason = "Market closed (broker 10018)"
                        availability_status = "MARKET_CLOSED"

                spread_pips = round((ask - bid) / pip_size, 1) if (pip_size > 0 and ask >= bid > 0.0) else 0.0
                if point > 0 and ask >= bid > 0.0:
                    spread_points = int(round((ask - bid) / point))
                else:
                    spread_points = int(_attr(s, "spread", 0) or 0)

                session_open = float(_attr(s, "session_open", 0.0) or 0.0)
                raw_pct = _attr(s, "price_change", None)
                if session_open > 0.0 and bid > 0.0:
                    day_change = round(bid - session_open, digits)
                    day_change_pct = round(((bid - session_open) / session_open) * 100.0, 2)
                elif raw_pct is not None and float(raw_pct) != 0.0 and bid > 0.0:
                    day_change_pct = round(float(raw_pct), 2)
                    day_change = round(bid * (day_change_pct / 100.0), digits)
                else:
                    day_change = 0.0
                    day_change_pct = 0.0

                results.append(
                    {
                        "symbol": name,
                        "canonical_base": _canonical_approved_base(name),
                        "description": str(_attr(s, "description", name)),
                        "path": str(_attr(s, "path", "")),
                        "digits": digits,
                        "point": point,
                        "pip_size": pip_size,
                        "tick_size": tick_size,
                        "tick_value": float(_attr(s, "trade_tick_value", 0.0) or 0.0),
                        "tick_value_profit": float(
                            _attr(s, "trade_tick_value_profit", _attr(s, "trade_tick_value", 0.0)) or 0.0
                        ),
                        "trade_stops_level": int(_attr(s, "trade_stops_level", 0) or 0),
                        "volume_min": float(_attr(s, "volume_min", 0.01) or 0.01),
                        "volume_max": float(_attr(s, "volume_max", 100.0) or 100.0),
                        "volume_step": float(_attr(s, "volume_step", 0.01) or 0.01),
                        "contract_size": float(_attr(s, "trade_contract_size", 100000.0) or 100000.0),
                        "spread_pips": spread_pips,
                        "spread_points": spread_points,
                        "bid": round(bid, digits),
                        "ask": round(ask, digits),
                        "tick_time": tick_time,
                        "tick_time_msc": tick_time_msc,
                        "day_change": day_change,
                        "day_change_pct": day_change_pct,
                        "filling_modes": _filling_modes_list(int(_attr(s, "filling_mode", 0) or 0)),
                        "trade_mode_label": _symbol_trade_mode_label(
                            _attr(s, "trade_mode", SYMBOL_TRADE_MODE_FULL)
                        ),
                        "visible": bool(_attr(s, "visible", True)),
                        "availability_status": availability_status,
                        "quote_pending": quote_pending,
                        "tradable": reason is None,
                        "untradable_reason": reason,
                    }
                )
                if len(results) >= effective_limit:
                    break

            clock = self._detect_broker_server_clock(tick_times)
            active_server_time = clock["server_time"]
            if active_server_time > 1_000_000_000:
                for item in results:
                    t_sec = int(item.get("tick_time") or 0)
                    if (
                        item.get("tradable")
                        and not item.get("quote_pending")
                        and t_sec > 1_000_000_000
                        and (active_server_time - t_sec) > 3600
                    ):
                        item["tradable"] = False
                        item["untradable_reason"] = "Market closed (no recent live quote)"
                        item["availability_status"] = "MARKET_CLOSED"

            return 200, {
                "total_available": len(all_syms),
                "server_time": active_server_time,
                "server_utc_offset_sec": clock["server_utc_offset_sec"],
                "symbols": results,
            }

    def get_candles(
        self, symbol: str, timeframe: str = "M15", count: int = 100
    ) -> Tuple[int, Dict[str, Any]]:
        if not self.ensure_connected():
            return 503, {"error": self._last_error or "MT5 not connected"}
        tf_key = timeframe.upper()
        with self._lock:
            tf_const = getattr(self._mt5, f"TIMEFRAME_{tf_key}", TIMEFRAME_MAP_FALLBACK.get(tf_key))
            if tf_const is None:
                return 400, {"error": f"Unsupported timeframe: {timeframe}"}

            resolved_symbol = self._resolve_symbol_name(symbol)
            if not resolved_symbol:
                return 404, {"error": f"Symbol not found in MT5: {symbol}"}
            sym_info = self._mt5.symbol_info(resolved_symbol)
            if sym_info is None:
                return 404, {"error": f"Symbol not found in MT5: {symbol}"}

            just_selected = False
            if not bool(_attr(sym_info, "visible", True)):
                self._mt5.symbol_select(resolved_symbol, True)
                just_selected = True
                sym_info = self._mt5.symbol_info(resolved_symbol) or sym_info

            digits = int(_attr(sym_info, "digits", 5) or 5)
            safe_count = max(10, min(500, int(count)))
            rates = self._mt5.copy_rates_from_pos(resolved_symbol, tf_const, 0, safe_count)
            if (rates is None or len(rates) == 0) and just_selected:
                for _ in range(3):
                    time.sleep(0.08)
                    rates = self._mt5.copy_rates_from_pos(resolved_symbol, tf_const, 0, safe_count)
                    if rates is not None and len(rates) > 0:
                        break
            if rates is None or len(rates) == 0:
                return 502, {"error": f"No historical candles returned for {resolved_symbol} {tf_key}"}

            parsed_bars: List[Dict[str, Any]] = []
            for r in rates:
                ts = int(_attr(r, "time", 0) or 0)
                o_val = float(_attr(r, "open", 0.0) or 0.0)
                h_val = float(_attr(r, "high", 0.0) or 0.0)
                l_val = float(_attr(r, "low", 0.0) or 0.0)
                c_val = float(_attr(r, "close", 0.0) or 0.0)
                v_val = int(_attr(r, "tick_volume", 0) or 0)
                parsed_bars.append(
                    {
                        "time": ts,
                        "open": o_val,
                        "high": h_val,
                        "low": l_val,
                        "close": c_val,
                        "volume": v_val,
                    }
                )

            tick = self._mt5.symbol_info_tick(resolved_symbol)
            tick_bid = float(_attr(tick, "bid", 0.0) or 0.0)
            tick_time = int(_attr(tick, "time", 0) or 0)
            if parsed_bars and tick_bid > 0.0:
                last_bar = parsed_bars[-1]
                if tick_time == 0 or tick_time >= last_bar["time"]:
                    last_bar["close"] = tick_bid
                    if tick_bid > last_bar["high"]:
                        last_bar["high"] = tick_bid
                    if last_bar["low"] <= 0.0 or tick_bid < last_bar["low"]:
                        last_bar["low"] = tick_bid

            closes: List[float] = [b["close"] for b in parsed_bars]
            ema200_series = _calculate_ema(closes, 200)
            candles: List[Dict[str, Any]] = []
            for idx, b in enumerate(parsed_bars):
                ts = b["time"]
                time_label = time.strftime("%H:%M", time.gmtime(ts)) if ts else ""
                candles.append(
                    {
                        "time": ts,
                        "timeLabel": time_label,
                        "open": round(b["open"], digits),
                        "high": round(b["high"], digits),
                        "low": round(b["low"], digits),
                        "close": round(b["close"], digits),
                        "volume": b["volume"],
                        "ema200": round(ema200_series[idx], digits),
                    }
                )

            return 200, {
                "symbol": resolved_symbol,
                "timeframe": tf_key,
                "digits": digits,
                "tick_time": tick_time,
                "candles": candles,
            }

    def get_positions(self) -> Tuple[int, Dict[str, Any]]:
        if not self.ensure_connected():
            return 503, {"error": self._last_error or "MT5 not connected"}
        with self._lock:
            raw = self._mt5.positions_get() or []
            positions: List[Dict[str, Any]] = []
            for p in raw:
                p_type = int(_attr(p, "type", POSITION_TYPE_BUY))
                p_sym = str(_attr(p, "symbol", ""))
                p_sym_info = self._mt5.symbol_info(p_sym)
                vol_prec = _volume_precision(float(_attr(p_sym_info, "volume_step", 0.01) or 0.01))
                raw_profit = float(_attr(p, "profit", 0.0) or 0.0)
                raw_swap = float(_attr(p, "swap", 0.0) or 0.0)
                raw_commission = float(_attr(p, "commission", 0.0) or 0.0)
                positions.append(
                    {
                        "ticket": int(_attr(p, "ticket", 0)),
                        "symbol": p_sym,
                        "type": "BUY" if p_type == POSITION_TYPE_BUY else "SELL",
                        "lots": round(float(_attr(p, "volume", 0.0)), vol_prec),
                        "entry_price": float(_attr(p, "price_open", 0.0)),
                        "current_price": float(_attr(p, "price_current", 0.0)),
                        "sl": float(_attr(p, "sl", 0.0)),
                        "tp": float(_attr(p, "tp", 0.0)),
                        "profit": round(raw_profit, 2),
                        "swap": round(raw_swap, 2),
                        "commission": round(raw_commission, 2),
                        "net_profit": round(raw_profit + raw_swap + raw_commission, 2),
                        "time": int(_attr(p, "time", 0)),
                        "time_msc": int(_attr(p, "time_msc", 0) or 0),
                        "magic": int(_attr(p, "magic", 0) or 0),
                        "comment": str(_attr(p, "comment", "")),
                    }
                )
            clock = self._detect_broker_server_clock()
            return 200, {"positions": positions, "server_time": clock["server_time"]}

    def get_history(self, days: int = 7) -> Tuple[int, Dict[str, Any]]:
        if not self.ensure_connected():
            return 503, {"error": self._last_error or "MT5 not connected"}
        with self._lock:
            now = int(time.time())
            date_from = now - max(1, min(90, int(days))) * 86400
            deals = self._mt5.history_deals_get(date_from, now) or []
            closed: List[Dict[str, Any]] = []
            for d in deals:
                entry_type = int(_attr(d, "entry", 0))
                if entry_type != 1:  # DEAL_ENTRY_OUT (closing deal)
                    continue
                d_type = int(_attr(d, "type", ORDER_TYPE_BUY))
                d_sym = str(_attr(d, "symbol", ""))
                d_sym_info = self._mt5.symbol_info(d_sym)
                vol_prec = _volume_precision(float(_attr(d_sym_info, "volume_step", 0.01) or 0.01))
                closed.append(
                    {
                        "ticket": int(_attr(d, "position_id", _attr(d, "ticket", 0))),
                        "symbol": d_sym,
                        "type": "SELL" if d_type == ORDER_TYPE_BUY else "BUY",
                        "lots": round(float(_attr(d, "volume", 0.0)), vol_prec),
                        "price": float(_attr(d, "price", 0.0)),
                        "profit": round(float(_attr(d, "profit", 0.0)), 2),
                        "time": int(_attr(d, "time", 0)),
                        "comment": str(_attr(d, "comment", "")),
                    }
                )
            return 200, {"history": list(reversed(closed))}

    def place_order(self, payload: Dict[str, Any]) -> Tuple[int, Dict[str, Any]]:
        if not self.ensure_connected():
            return 503, {"error": self._last_error or "MT5 not connected"}

        symbol = str(payload.get("symbol", "")).strip()
        side = str(payload.get("side", "")).strip().upper()
        expected_mode = str(payload.get("expected_mode", "DEMO")).strip().upper()
        confirm_real = bool(payload.get("confirm_real", False))
        client_order_id = str(payload.get("client_order_id", "")).strip()
        source = str(payload.get("source", "MANUAL")).strip().upper()

        try:
            volume = float(payload.get("lots", 0.0))
        except (TypeError, ValueError):
            return 400, {"error": "Invalid lot size value"}

        sl_pips = float(payload.get("sl_pips", 0.0) or 0.0)
        tp_pips = float(payload.get("tp_pips", 0.0) or 0.0)
        explicit_sl = payload.get("sl")
        explicit_tp = payload.get("tp")

        if not symbol or side not in ("BUY", "SELL"):
            return 400, {"error": "Symbol and valid side (BUY or SELL) are required"}

        with self._lock:
            # 1. Duplicate order idempotency protection
            now = time.time()
            self._recent_orders = {
                k: v for k, v in self._recent_orders.items() if now - v[0] < self._idempotency_ttl_sec
            }
            if client_order_id and client_order_id in self._recent_orders:
                return 409, {
                    "error": "Duplicate order request blocked",
                    "client_order_id": client_order_id,
                    "original_result": self._recent_orders[client_order_id][1],
                }

            # 2. Account DEMO/REAL verification
            acct = self._mt5.account_info()
            term = self._mt5.terminal_info()
            if acct is None or term is None:
                return 503, {"error": "MT5 account or terminal info unavailable"}

            actual_mode = _account_mode_label(_attr(acct, "trade_mode"))
            if actual_mode == "UNKNOWN":
                return 403, {"error": "Refusing order: MT5 account mode (DEMO/REAL) is uncertain"}

            if expected_mode != actual_mode:
                return 403, {
                    "error": f"Mode mismatch blocked: UI expects {expected_mode}, MT5 account is {actual_mode}"
                }

            if actual_mode == "REAL" and not confirm_real:
                return 403, {
                    "error": "Explicit user confirmation required before executing orders on a REAL account"
                }

            if not bool(_attr(term, "trade_allowed", False)) or not bool(
                _attr(acct, "trade_allowed", False)
            ):
                return 403, {"error": "AutoTrading or account trading is disabled in MT5 terminal"}

            # 3. Symbol validation & MarketWatch activation
            resolved_symbol = self._resolve_symbol_name(symbol) or symbol
            sym = self._mt5.symbol_info(resolved_symbol)
            if sym is None:
                return 404, {"error": f"Symbol {symbol} does not exist in connected MT5 terminal"}
            symbol = resolved_symbol
            select_failed = False
            if not bool(_attr(sym, "visible", True)):
                selected_ok = bool(self._mt5.symbol_select(symbol, True))
                sym = self._mt5.symbol_info(symbol) or sym
                if not selected_ok and not bool(_attr(sym, "visible", False)):
                    select_failed = True

            tick = self._mt5.symbol_info_tick(symbol)
            bid = float(_attr(tick, "bid", _attr(sym, "bid", 0.0)) or 0.0)
            ask = float(_attr(tick, "ask", _attr(sym, "ask", 0.0)) or 0.0)
            reason = _symbol_untradable_reason(
                {
                    "trade_mode": _attr(sym, "trade_mode", SYMBOL_TRADE_MODE_FULL),
                    "bid": bid,
                    "ask": ask,
                },
                select_failed=select_failed,
            )
            if reason:
                return 400, {"error": f"Symbol {symbol} cannot be traded: {reason}"}

            # 4. Volume validation (min, max, step)
            vol_min = float(_attr(sym, "volume_min", 0.01) or 0.01)
            vol_max = float(_attr(sym, "volume_max", 100.0) or 100.0)
            vol_step = float(_attr(sym, "volume_step", 0.01) or 0.01)
            vol_precision = _volume_precision(vol_step)
            if volume + 1e-9 < vol_min or volume - 1e-9 > vol_max:
                return 400, {
                    "error": f"Invalid volume {volume}: allowed range is {vol_min} to {vol_max}",
                    "retcode": TRADE_RETCODE_INVALID_VOLUME,
                }
            step_units = round(volume / vol_step)
            if abs(volume - step_units * vol_step) > 1e-6:
                return 400, {
                    "error": f"Invalid volume {volume}: must align with volume step {vol_step}",
                    "retcode": TRADE_RETCODE_INVALID_VOLUME,
                }
            normalized_volume = round(step_units * vol_step, vol_precision)

            # 5. Price & SL/TP tick-size normalization
            digits = int(_attr(sym, "digits", 5) or 5)
            point = float(_attr(sym, "point", 0.00001) or 0.00001)
            tick_size = float(_attr(sym, "trade_tick_size", point) or point)
            pip_size = _resolve_pip_size(symbol, digits, point)
            order_type = ORDER_TYPE_BUY if side == "BUY" else ORDER_TYPE_SELL
            raw_price = ask if side == "BUY" else bid
            price = _normalize_price(raw_price, tick_size, digits)

            sl_val = 0.0
            tp_val = 0.0
            if explicit_sl is not None:
                sl_val = _normalize_price(float(explicit_sl), tick_size, digits)
            elif sl_pips > 0:
                raw_sl = price - sl_pips * pip_size if side == "BUY" else price + sl_pips * pip_size
                sl_val = _normalize_price(raw_sl, tick_size, digits)

            if explicit_tp is not None:
                tp_val = _normalize_price(float(explicit_tp), tick_size, digits)
            elif tp_pips > 0:
                raw_tp = price + tp_pips * pip_size if side == "BUY" else price - tp_pips * pip_size
                tp_val = _normalize_price(raw_tp, tick_size, digits)

            # Enforce broker minimum stops level if defined
            stops_level = int(_attr(sym, "trade_stops_level", 0) or 0)
            min_stop_dist = stops_level * point
            if min_stop_dist > 0:
                if sl_val > 0 and abs(price - sl_val) + 1e-12 < min_stop_dist:
                    return 400, {
                        "error": f"Stop Loss too close to market (min {stops_level} points)",
                        "retcode": TRADE_RETCODE_INVALID_STOPS,
                    }
                if tp_val > 0 and abs(price - tp_val) + 1e-12 < min_stop_dist:
                    return 400, {
                        "error": f"Take Profit too close to market (min {stops_level} points)",
                        "retcode": TRADE_RETCODE_INVALID_STOPS,
                    }

            # 6. Opposite-direction guard for linked hedge/recovery trades
            custom_comment = payload.get("comment")
            if isinstance(custom_comment, str) and custom_comment.strip():
                order_comment_text = custom_comment.strip()[:31]
            else:
                order_comment_text = f"ExnessMT5Trader-{source}"[:31]

            opposite_of_side = str(payload.get("opposite_of_side", "")).strip().upper()
            if opposite_of_side in ("BUY", "SELL") and side == opposite_of_side:
                return 400, {
                    "error": f"Opposite-trade direction blocked: original trade is {opposite_of_side}, cannot submit same-direction {side}"
                }

            linked_orig_ticket = _extract_linked_original_ticket(payload, order_comment_text)
            if linked_orig_ticket is not None:
                all_open_for_guard = self._mt5.positions_get() or []
                orig_pos = next(
                    (
                        p
                        for p in all_open_for_guard
                        if int(_attr(p, "ticket", 0) or 0) == linked_orig_ticket
                    ),
                    None,
                )
                if orig_pos is not None:
                    orig_symbol = str(_attr(orig_pos, "symbol", "") or "")
                    if not _symbols_match_canonical_or_exact(orig_symbol, symbol):
                        return 400, {
                            "error": f"Opposite-trade symbol mismatch for original #{linked_orig_ticket}: original is {orig_symbol}, requested {symbol}"
                        }
                    orig_pos_type = int(_attr(orig_pos, "type", -1))
                    if orig_pos_type not in (POSITION_TYPE_BUY, POSITION_TYPE_SELL):
                        return 400, {
                            "error": f"Invalid MT5 position type {orig_pos_type} on original position #{linked_orig_ticket}"
                        }
                    orig_side_label = "BUY" if orig_pos_type == POSITION_TYPE_BUY else "SELL"
                    required_order_type = (
                        ORDER_TYPE_SELL if orig_pos_type == POSITION_TYPE_BUY else ORDER_TYPE_BUY
                    )
                    required_side = "SELL" if orig_pos_type == POSITION_TYPE_BUY else "BUY"
                    if order_type != required_order_type or side != required_side:
                        self.logger.warning(
                            "Blocked wrong opposite-trade direction for #%s (%s %s): got %s (type=%s), expected %s (type=%s)",
                            linked_orig_ticket,
                            orig_side_label,
                            orig_symbol,
                            side,
                            order_type,
                            required_side,
                            required_order_type,
                        )
                        return 400, {
                            "error": (
                                f"Opposite-trade direction blocked for #{linked_orig_ticket} "
                                f"({orig_side_label} {orig_symbol}): required {required_side} "
                                f"(type={required_order_type}), got {side} (type={order_type})"
                            )
                        }

            # 7. Margin validation
            free_margin = float(_attr(acct, "margin_free", 0.0) or 0.0)
            req_margin = self._mt5.order_calc_margin(order_type, symbol, normalized_volume, price)
            if req_margin is not None and float(req_margin) > free_margin:
                return 400, {
                    "error": f"Insufficient free margin: required {float(req_margin):.2f}, available {free_margin:.2f}",
                    "retcode": TRADE_RETCODE_NO_MONEY,
                }

            # 8. Send order to MT5 (snapshot pre-existing symbol tickets for safe hedge/partial verification)
            pre_positions = self._mt5.positions_get(symbol=symbol) or []
            pre_tickets = {int(_attr(p, "ticket", 0) or 0) for p in pre_positions}

            filling_mode = _resolve_filling_mode(sym)
            request = {
                "action": TRADE_ACTION_DEAL,
                "symbol": symbol,
                "volume": normalized_volume,
                "type": order_type,
                "price": price,
                "sl": sl_val,
                "tp": tp_val,
                "deviation": 20,
                "comment": order_comment_text,
                "type_time": ORDER_TIME_GTC,
                "type_filling": filling_mode,
            }

            result = self._mt5.order_send(request)
            if result is None:
                err = self._mt5.last_error()
                return 502, {"error": f"MT5 order_send returned None: {err}"}

            retcode = int(_attr(result, "retcode", -1))
            comment = str(_attr(result, "comment", ""))
            order_ticket = int(_attr(result, "order", 0) or 0)
            deal_ticket = int(_attr(result, "deal", 0) or 0)
            result_filled_vol = float(_attr(result, "volume", 0.0) or 0.0)

            if retcode not in (TRADE_RETCODE_DONE, TRADE_RETCODE_PLACED, TRADE_RETCODE_DONE_PARTIAL):
                if retcode in (TRADE_RETCODE_MARKET_CLOSED, TRADE_RETCODE_TRADE_DISABLED):
                    tick_ts = int(_attr(tick, "time", 0) or 0)
                    self._market_closed_until[symbol] = (tick_ts, time.time() + 180.0)
                self.logger.warning(
                    "Order rejected by broker: symbol=%s side=%s retcode=%s comment=%s",
                    symbol,
                    side,
                    retcode,
                    comment,
                )
                return 422, {
                    "error": f"Broker rejected order (retcode {retcode}): {comment}",
                    "retcode": retcode,
                    "comment": comment,
                }

            # 9. Verify resulting position in MT5 (strictly enforcing executed BUY/SELL type)
            verified_positions = self._mt5.positions_get(symbol=symbol) or []
            matched_pos = None
            for pos in verified_positions:
                p_ticket = int(_attr(pos, "ticket", 0) or 0)
                p_identifier = int(_attr(pos, "identifier", 0) or 0)
                p_type = int(_attr(pos, "type", -1))
                if p_type == order_type and (
                    p_ticket == order_ticket
                    or (deal_ticket > 0 and p_ticket == deal_ticket)
                    or (order_ticket > 0 and p_identifier == order_ticket)
                ):
                    matched_pos = pos
                    break
            if matched_pos is None:
                for pos in verified_positions:
                    p_ticket = int(_attr(pos, "ticket", 0) or 0)
                    p_type = int(_attr(pos, "type", -1))
                    p_comment = str(_attr(pos, "comment", ""))
                    if p_ticket not in pre_tickets and p_type == order_type and (
                        not order_comment_text or p_comment == order_comment_text
                    ):
                        matched_pos = pos
                        break
            if matched_pos is None:
                for pos in verified_positions:
                    p_ticket = int(_attr(pos, "ticket", 0) or 0)
                    p_type = int(_attr(pos, "type", -1))
                    if p_ticket not in pre_tickets and p_type == order_type:
                        matched_pos = pos
                        break
            if matched_pos is None:
                target_vol = result_filled_vol if result_filled_vol > 0 else normalized_volume
                for pos in verified_positions:
                    p_ticket = int(_attr(pos, "ticket", 0) or 0)
                    p_type = int(_attr(pos, "type", -1))
                    p_vol = float(_attr(pos, "volume", 0.0) or 0.0)
                    if (
                        p_ticket not in pre_tickets
                        and p_type == order_type
                        and (abs(p_vol - target_vol) < 1e-6 or abs(p_vol - normalized_volume) < 1e-6)
                    ):
                        matched_pos = pos
                        break

            if matched_pos is None:
                return 502, {
                    "error": (
                        f"Order retcode returned DONE for {side} (type={order_type}), "
                        "but matching open position could not be verified in MT5"
                    ),
                    "retcode": retcode,
                    "order_ticket": order_ticket,
                }

            actual_pos_type = int(_attr(matched_pos, "type", -1))
            if actual_pos_type != order_type or actual_pos_type not in (
                POSITION_TYPE_BUY,
                POSITION_TYPE_SELL,
            ):
                return 502, {
                    "error": (
                        f"MT5 position direction mismatch: requested {side} (type={order_type}), "
                        f"verified position #{_attr(matched_pos, 'ticket', 0)} has type={actual_pos_type}"
                    ),
                    "retcode": retcode,
                    "order_ticket": order_ticket,
                }
            actual_side = "BUY" if actual_pos_type == POSITION_TYPE_BUY else "SELL"

            actual_lots = round(float(_attr(matched_pos, "volume", result_filled_vol or normalized_volume)), vol_precision)
            is_partial = bool(
                retcode == TRADE_RETCODE_DONE_PARTIAL
                or (actual_lots > 0 and actual_lots + 1e-9 < normalized_volume)
            )
            exec_payload = {
                "status": "executed",
                "verified": True,
                "retcode": retcode,
                "comment": comment,
                "position_comment": str(_attr(matched_pos, "comment", order_comment_text)),
                "order_ticket": order_ticket,
                "deal_ticket": deal_ticket,
                "position_ticket": int(_attr(matched_pos, "ticket", order_ticket)),
                "symbol": symbol,
                "side": actual_side,
                "order_type": order_type,
                "position_type": actual_pos_type,
                "requested_lots": normalized_volume,
                "lots": actual_lots,
                "partial_fill": is_partial,
                "entry_price": float(_attr(matched_pos, "price_open", _attr(result, "price", price))),
                "sl": float(_attr(matched_pos, "sl", sl_val)),
                "tp": float(_attr(matched_pos, "tp", tp_val)),
                "open_time": int(_attr(matched_pos, "time", int(_attr(tick, "time", 0) or 0)) or 0),
                "server_time": int(_attr(tick, "time", 0) or 0),
                "account_mode": actual_mode,
                "margin_mode": _margin_mode_label(_attr(acct, "margin_mode")),
            }
            if client_order_id:
                self._recent_orders[client_order_id] = (now, exec_payload)

            self.logger.info(
                "Verified %s %s %s lots%s @ %.5f (ticket=%s, mode=%s)",
                actual_side,
                symbol,
                exec_payload["lots"],
                f" (partial of {normalized_volume})" if is_partial else "",
                exec_payload["entry_price"],
                exec_payload["position_ticket"],
                actual_mode,
            )
            return 200, exec_payload

    def _check_account_safety(self, payload: Dict[str, Any]) -> Optional[Tuple[int, Dict[str, Any]]]:
        acct = self._mt5.account_info()
        term = self._mt5.terminal_info()
        if acct is None or term is None:
            return 503, {"error": "MT5 account or terminal info unavailable"}

        actual_mode = _account_mode_label(_attr(acct, "trade_mode"))
        if "expected_mode" in payload and payload.get("expected_mode"):
            expected_mode = str(payload.get("expected_mode", "")).strip().upper()
            if actual_mode == "UNKNOWN":
                return 403, {"error": "Refusing action: MT5 account mode (DEMO/REAL) is uncertain"}
            if expected_mode != actual_mode:
                return 403, {
                    "error": f"Mode mismatch blocked: UI expects {expected_mode}, MT5 account is {actual_mode}"
                }

        if actual_mode == "REAL" and ("confirm_real" in payload or "expected_mode" in payload):
            if not bool(payload.get("confirm_real", False)):
                return 403, {
                    "error": "Explicit user confirmation required before managing positions on a REAL account"
                }

        if not bool(_attr(term, "trade_allowed", False)) or not bool(
            _attr(acct, "trade_allowed", False)
        ):
            return 403, {"error": "AutoTrading or account trading is disabled in MT5 terminal"}

        return None

    def modify_position(self, payload: Dict[str, Any]) -> Tuple[int, Dict[str, Any]]:
        if not self.ensure_connected():
            return 503, {"error": self._last_error or "MT5 not connected"}
        try:
            ticket = int(payload.get("ticket", 0))
            sl = float(payload.get("sl", 0.0))
            tp = float(payload.get("tp", 0.0))
        except (TypeError, ValueError):
            return 400, {"error": "Invalid ticket, sl, or tp value"}

        never_worsen = bool(payload.get("never_worsen", False))

        with self._lock:
            safety_err = self._check_account_safety(payload)
            if safety_err is not None:
                return safety_err

            positions = self._mt5.positions_get(ticket=ticket) or []
            if not positions:
                return 404, {"error": f"Position ticket {ticket} not found"}
            pos = positions[0]
            symbol = str(_attr(pos, "symbol", ""))
            p_type = int(_attr(pos, "type", ORDER_TYPE_BUY))
            existing_sl = float(_attr(pos, "sl", 0.0) or 0.0)
            sym = self._mt5.symbol_info(symbol)
            if sym is None:
                return 404, {"error": f"Symbol info unavailable for {symbol}"}
            tick = self._mt5.symbol_info_tick(symbol)
            bid = float(_attr(tick, "bid", _attr(sym, "bid", 0.0)) or 0.0)
            ask = float(_attr(tick, "ask", _attr(sym, "ask", 0.0)) or 0.0)

            digits = int(_attr(sym, "digits", 5) or 5)
            point = float(_attr(sym, "point", 0.00001) or 0.00001)
            tick_size = float(_attr(sym, "trade_tick_size", point) or point)
            stops_level = int(_attr(sym, "trade_stops_level", 0) or 0)
            min_stop_dist = stops_level * point

            norm_sl = _normalize_price(sl, tick_size, digits) if sl > 0 else 0.0
            norm_tp = _normalize_price(tp, tick_size, digits) if tp > 0 else 0.0

            ref_price = bid if p_type == ORDER_TYPE_BUY else ask
            if norm_sl > 0 and ref_price > 0:
                if p_type == ORDER_TYPE_BUY and norm_sl >= ref_price:
                    return 400, {
                        "error": f"Invalid BUY Stop Loss {norm_sl}: must remain below bid {ref_price}",
                        "retcode": TRADE_RETCODE_INVALID_STOPS,
                    }
                if p_type == ORDER_TYPE_SELL and norm_sl <= ref_price:
                    return 400, {
                        "error": f"Invalid SELL Stop Loss {norm_sl}: must remain above ask {ref_price}",
                        "retcode": TRADE_RETCODE_INVALID_STOPS,
                    }
                if min_stop_dist > 0 and abs(ref_price - norm_sl) + 1e-12 < min_stop_dist:
                    return 400, {
                        "error": f"Stop Loss too close to market (min {stops_level} points)",
                        "retcode": TRADE_RETCODE_INVALID_STOPS,
                    }

            if norm_tp > 0 and ref_price > 0 and min_stop_dist > 0:
                if abs(norm_tp - ref_price) + 1e-12 < min_stop_dist:
                    return 400, {
                        "error": f"Take Profit too close to market (min {stops_level} points)",
                        "retcode": TRADE_RETCODE_INVALID_STOPS,
                    }

            if never_worsen:
                if existing_sl > 0 and norm_sl == 0:
                    return 400, {"error": "Refusing to remove existing Stop Loss protection"}
                if existing_sl > 0 and norm_sl > 0:
                    if p_type == ORDER_TYPE_BUY and norm_sl <= existing_sl:
                        return 400, {"error": "Refusing to move BUY Stop Loss backwards or increase risk"}
                    if p_type == ORDER_TYPE_SELL and norm_sl >= existing_sl:
                        return 400, {"error": "Refusing to move SELL Stop Loss backwards or increase risk"}

            req = {
                "action": TRADE_ACTION_SLTP,
                "position": ticket,
                "symbol": symbol,
                "sl": norm_sl,
                "tp": norm_tp,
            }
            res = self._mt5.order_send(req)
            retcode = int(_attr(res, "retcode", -1))
            if retcode != TRADE_RETCODE_DONE:
                return 422, {
                    "error": f"Modify SL/TP failed (retcode {retcode}): {_attr(res, 'comment', '')}",
                    "retcode": retcode,
                }
            return 200, {"status": "modified", "ticket": ticket, "sl": norm_sl, "tp": norm_tp}

    def close_position(self, payload: Dict[str, Any]) -> Tuple[int, Dict[str, Any]]:
        if not self.ensure_connected():
            return 503, {"error": self._last_error or "MT5 not connected"}
        try:
            ticket = int(payload.get("ticket", 0))
        except (TypeError, ValueError):
            return 400, {"error": "Invalid position ticket"}

        with self._lock:
            safety_err = self._check_account_safety(payload)
            if safety_err is not None:
                return safety_err

            positions = self._mt5.positions_get(ticket=ticket) or []
            if not positions:
                return 404, {"error": f"Open position #{ticket} not found"}
            pos = positions[0]
            symbol = str(_attr(pos, "symbol", ""))
            volume = float(_attr(pos, "volume", 0.0))
            p_type = int(_attr(pos, "type", ORDER_TYPE_BUY))

            sym = self._mt5.symbol_info(symbol)
            tick = self._mt5.symbol_info_tick(symbol)
            digits = int(_attr(sym, "digits", 5) or 5)
            point = float(_attr(sym, "point", 0.00001) or 0.00001)
            tick_size = float(_attr(sym, "trade_tick_size", point) or point)
            vol_precision = _volume_precision(float(_attr(sym, "volume_step", 0.01) or 0.01))

            close_type = ORDER_TYPE_SELL if p_type == ORDER_TYPE_BUY else ORDER_TYPE_BUY
            raw_price = float(_attr(tick, "bid" if close_type == ORDER_TYPE_SELL else "ask", 0.0) or 0.0)
            close_price = _normalize_price(raw_price, tick_size, digits)

            req = {
                "action": TRADE_ACTION_DEAL,
                "position": ticket,
                "symbol": symbol,
                "volume": round(volume, vol_precision),
                "type": close_type,
                "price": close_price,
                "deviation": 20,
                "comment": str(payload.get("comment", "ExnessMT5Trader-Close"))[:31],
                "type_time": ORDER_TIME_GTC,
                "type_filling": _resolve_filling_mode(sym),
            }
            res = self._mt5.order_send(req)
            retcode = int(_attr(res, "retcode", -1))
            if retcode not in (TRADE_RETCODE_DONE, TRADE_RETCODE_DONE_PARTIAL):
                return 422, {
                    "error": f"Failed to close #{ticket} (retcode {retcode}): {_attr(res, 'comment', '')}",
                    "retcode": retcode,
                }
            remaining = self._mt5.positions_get(ticket=ticket) or []
            remaining_lots = (
                round(float(_attr(remaining[0], "volume", 0.0) or 0.0), vol_precision)
                if remaining
                else 0.0
            )
            return 200, {
                "status": "partial_close" if remaining_lots > 0 else "closed",
                "ticket": ticket,
                "symbol": symbol,
                "close_price": float(_attr(res, "price", close_price)),
                "closed_lots": round(max(0.0, volume - remaining_lots), vol_precision),
                "remaining_lots": remaining_lots,
                "partial_close": remaining_lots > 0,
                "retcode": retcode,
            }


def create_http_server(
    service: MT5BridgeService, config: BridgeConfig
) -> ThreadingHTTPServer:
    """Create a localhost-only ThreadingHTTPServer with Bearer auth & CORS validation."""

    class BridgeHandler(BaseHTTPRequestHandler):
        server_version = "ExnessMT5Bridge/1.0"

        def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
            service.logger.debug(format, *args)

        def _send_json(self, status_code: int, body: Dict[str, Any]) -> None:
            payload = json.dumps(body).encode("utf-8")
            self.send_response(status_code)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(payload)))
            origin = self.headers.get("Origin", "")
            if origin in config.allowed_origins:
                self.send_header("Access-Control-Allow-Origin", origin)
                self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Headers", "Authorization, Content-Type")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.end_headers()
            self.wfile.write(payload)

        def _is_authorized(self) -> bool:
            auth = self.headers.get("Authorization", "")
            if not auth.startswith("Bearer "):
                return False
            supplied = auth[len("Bearer ") :].strip()
            return hmac.compare_digest(supplied, config.token)

        def _read_json_body(self) -> Optional[Dict[str, Any]]:
            length = int(self.headers.get("Content-Length", "0") or "0")
            if length <= 0 or length > 1_048_576:
                return {} if length == 0 else None
            raw = self.rfile.read(length)
            try:
                parsed = json.loads(raw.decode("utf-8"))
                return parsed if isinstance(parsed, dict) else None
            except Exception:
                return None

        def do_OPTIONS(self) -> None:  # noqa: N802
            self._send_json(200, {"ok": True})

        def do_GET(self) -> None:  # noqa: N802
            parsed = urlparse(self.path)
            path = parsed.path
            qs = parse_qs(parsed.query)

            if path == "/health":
                st = service.get_status(nonblocking=True)
                self._send_json(
                    200,
                    {
                        "ok": True,
                        "mt5_connected": st["mt5_connected"],
                        "account_mode": st["account_mode"],
                    },
                )
                return

            if not self._is_authorized():
                self._send_json(401, {"error": "Unauthorized: invalid or missing bridge token"})
                return

            routes: Dict[str, Callable[[], Tuple[int, Dict[str, Any]]]] = {
                "/api/mt5/status": lambda: (200, service.get_status(nonblocking=True)),
                "/api/mt5/terminals": service.get_terminals,
                "/api/mt5/account": service.get_account_info,
                "/api/mt5/symbols": lambda: service.get_symbols(
                    limit=int(qs.get("limit", ["80"])[0]),
                    search=qs.get("search", [""])[0],
                    priority_symbols=[
                        s.strip()
                        for s in qs.get("symbols", [""])[0].split(",")
                        if s.strip()
                    ],
                ),
                "/api/mt5/candles": lambda: service.get_candles(
                    symbol=qs.get("symbol", ["XAUUSDm"])[0],
                    timeframe=qs.get("timeframe", ["M15"])[0],
                    count=int(qs.get("count", ["100"])[0]),
                ),
                "/api/mt5/positions": service.get_positions,
                "/api/mt5/history": lambda: service.get_history(
                    days=int(qs.get("days", ["7"])[0])
                ),
            }

            if path == "/api/mt5/status":
                self._send_json(200, service.get_status(nonblocking=True))
                return

            handler = routes.get(path)
            if handler is None:
                self._send_json(404, {"error": f"Unknown endpoint: {path}"})
                return
            code, data = handler()
            self._send_json(code, data)

        def do_POST(self) -> None:  # noqa: N802
            if not self._is_authorized():
                self._send_json(401, {"error": "Unauthorized: invalid or missing bridge token"})
                return

            body = self._read_json_body()
            if body is None:
                self._send_json(400, {"error": "Invalid JSON payload"})
                return

            path = urlparse(self.path).path
            if path == "/api/mt5/terminal":
                code, data = service.select_terminal(str(body.get("path", "")))
                self._send_json(code, data)
            elif path == "/api/mt5/order":
                code, data = service.place_order(body)
                self._send_json(code, data)
            elif path == "/api/mt5/position/modify":
                code, data = service.modify_position(body)
                self._send_json(code, data)
            elif path == "/api/mt5/position/close":
                code, data = service.close_position(body)
                self._send_json(code, data)
            else:
                self._send_json(404, {"error": f"Unknown endpoint: {path}"})

    return ThreadingHTTPServer((config.host, config.port), BridgeHandler)


def main() -> None:
    logger = setup_logging()
    port = int(os.environ.get("MT5_BRIDGE_PORT", "18765"))
    token = load_or_create_token()
    config = BridgeConfig(host="127.0.0.1", port=port, token=token)
    service = MT5BridgeService(logger=logger)
    server = create_http_server(service, config)
    service.start_monitor(wait_initial=False)
    logger.info("MT5 Multi-Broker Bridge listening strictly on http://%s:%s", config.host, config.port)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        logger.info("Shutting down MT5 Multi-Broker Bridge...")
    finally:
        server.shutdown()
        server.server_close()
        service.stop()


if __name__ == "__main__":
    main()
