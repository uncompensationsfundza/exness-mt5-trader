"""
Automated test suite for Exness MT5 Trader Local Bridge & Packaging Configuration.
Covers all required scenarios from Section 9 using a high-fidelity MockMT5 terminal.
"""

from __future__ import annotations

import json
import sys
import threading
import time
import unittest
import urllib.error
import urllib.request
from pathlib import Path
from types import SimpleNamespace
from typing import Any, Dict, List, Optional

ROOT_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT_DIR / "bridge"))

import mt5_bridge as br  # noqa: E402


class MockMT5:
    """High-fidelity mock of the official MetaTrader5 Python package."""

    TIMEFRAME_M1 = 1
    TIMEFRAME_M5 = 5
    TIMEFRAME_M15 = 15
    TIMEFRAME_M30 = 30
    TIMEFRAME_H1 = 16385
    TIMEFRAME_H4 = 16388

    def __init__(self) -> None:
        self.terminal_installed = True
        self.initialized = False
        self.connected = True
        self.trade_allowed = True
        self.fail_init = False
        self.next_ticket = 5001
        self.force_retcode: Optional[int] = None
        self.force_comment: str = ""
        self.account = SimpleNamespace(
            login=477760915,
            balance=500.00,
            equity=500.00,
            margin=0.00,
            margin_free=500.00,
            leverage=200,
            currency="USD",
            server="Exness-MT5Trial7",
            company="Exness Technologies Ltd",
            trade_mode=br.ACCOUNT_TRADE_MODE_DEMO,
            trade_allowed=True,
        )
        self.symbols: Dict[str, Any] = {
            "XAUUSDm": SimpleNamespace(
                name="XAUUSDm",
                description="Gold vs US Dollar",
                path="Metals\\XAUUSDm",
                digits=2,
                point=0.01,
                trade_tick_size=0.01,
                volume_min=0.01,
                volume_max=50.0,
                volume_step=0.01,
                trade_contract_size=100.0,
                trade_stops_level=10,
                filling_mode=br.SYMBOL_FILLING_IOC,
                trade_mode=br.SYMBOL_TRADE_MODE_FULL,
                visible=True,
                bid=2654.87,
                ask=2655.07,
            ),
            "EURUSDm": SimpleNamespace(
                name="EURUSDm",
                description="Euro vs US Dollar",
                path="Forex\\EURUSDm",
                digits=5,
                point=0.00001,
                trade_tick_size=0.00001,
                volume_min=0.01,
                volume_max=100.0,
                volume_step=0.01,
                trade_contract_size=100000.0,
                trade_stops_level=5,
                filling_mode=br.SYMBOL_FILLING_FOK,
                trade_mode=br.SYMBOL_TRADE_MODE_FULL,
                visible=True,
                bid=1.16750,
                ask=1.16760,
            ),
            "CLOSEDPAIRm": SimpleNamespace(
                name="CLOSEDPAIRm",
                description="Disabled Test Symbol",
                path="Exotics\\CLOSEDPAIRm",
                digits=5,
                point=0.00001,
                trade_tick_size=0.00001,
                volume_min=0.01,
                volume_max=10.0,
                volume_step=0.01,
                trade_contract_size=100000.0,
                trade_stops_level=0,
                filling_mode=br.SYMBOL_FILLING_IOC,
                trade_mode=br.SYMBOL_TRADE_MODE_DISABLED,
                visible=True,
                bid=0.0,
                ask=0.0,
            ),
        }
        self.positions: List[Any] = []
        self.deals: List[Any] = []
        self.sent_requests: List[Dict[str, Any]] = []
        self._last_err = (1, "Success")

    def initialize(self) -> bool:
        if self.fail_init:
            self._last_err = (-1, "Terminal not running")
            return False
        self.initialized = True
        return True

    def shutdown(self) -> None:
        self.initialized = False

    def last_error(self) -> Any:
        return self._last_err

    def terminal_info(self) -> Any:
        if not self.initialized:
            return None
        return SimpleNamespace(connected=self.connected, trade_allowed=self.trade_allowed)

    def account_info(self) -> Any:
        if not self.initialized or not self.connected:
            return None
        return self.account

    def symbols_get(self) -> List[Any]:
        return list(self.symbols.values())

    def symbol_info(self, symbol: str) -> Any:
        return self.symbols.get(symbol)

    def symbol_select(self, symbol: str, enable: bool) -> bool:
        if symbol in self.symbols:
            self.symbols[symbol].visible = enable
            return True
        return False

    def symbol_info_tick(self, symbol: str) -> Any:
        sym = self.symbols.get(symbol)
        if not sym:
            return None
        return SimpleNamespace(bid=sym.bid, ask=sym.ask, time=int(time.time()))

    def copy_rates_from_pos(self, symbol: str, timeframe: int, start: int, count: int) -> List[Dict[str, Any]]:
        sym = self.symbols.get(symbol)
        if not sym:
            return []
        base = sym.bid or 1.0
        now = int(time.time())
        rates = []
        for i in range(count):
            px = base - (count - i) * sym.point * 2
            rates.append(
                {
                    "time": now - (count - i) * 900,
                    "open": px,
                    "high": px + sym.point * 5,
                    "low": px - sym.point * 5,
                    "close": px + sym.point * 2,
                    "tick_volume": 120 + i,
                }
            )
        return rates

    def order_calc_margin(self, action: int, symbol: str, volume: float, price: float) -> float:
        return round(volume * 150.0, 2)

    def positions_get(self, symbol: Optional[str] = None, ticket: Optional[int] = None) -> List[Any]:
        res = self.positions
        if symbol:
            res = [p for p in res if p.symbol == symbol]
        if ticket is not None:
            res = [p for p in res if p.ticket == ticket]
        return list(res)

    def history_deals_get(self, date_from: int, date_to: int) -> List[Any]:
        return list(self.deals)

    def order_send(self, request: Dict[str, Any]) -> Any:
        self.sent_requests.append(dict(request))
        if self.force_retcode is not None:
            return SimpleNamespace(
                retcode=self.force_retcode,
                comment=self.force_comment or "Broker simulated rejection",
                order=0,
                deal=0,
                price=0.0,
            )

        action = request["action"]
        if action == br.TRADE_ACTION_SLTP:
            ticket = request["position"]
            for p in self.positions:
                if p.ticket == ticket:
                    p.sl = request["sl"]
                    p.tp = request["tp"]
                    return SimpleNamespace(retcode=br.TRADE_RETCODE_DONE, comment="Modified", order=ticket, deal=0, price=p.price_open)
            return SimpleNamespace(retcode=br.TRADE_RETCODE_REJECT, comment="Position not found", order=0, deal=0, price=0.0)

        if action == br.TRADE_ACTION_DEAL and "position" in request:
            ticket = request["position"]
            for idx, p in enumerate(self.positions):
                if p.ticket == ticket:
                    closed = self.positions.pop(idx)
                    self.deals.append(
                        SimpleNamespace(
                            ticket=ticket + 1000,
                            position_id=ticket,
                            symbol=closed.symbol,
                            entry=1,
                            type=request["type"],
                            volume=closed.volume,
                            price=request["price"],
                            profit=closed.profit,
                            time=int(time.time()),
                            comment="Closed",
                        )
                    )
                    return SimpleNamespace(retcode=br.TRADE_RETCODE_DONE, comment="Closed", order=ticket, deal=ticket + 1000, price=request["price"])
            return SimpleNamespace(retcode=br.TRADE_RETCODE_REJECT, comment="Position missing", order=0, deal=0, price=0.0)

        ticket = self.next_ticket
        self.next_ticket += 1
        sym = self.symbols[request["symbol"]]
        pos = SimpleNamespace(
            ticket=ticket,
            symbol=request["symbol"],
            type=request["type"],
            volume=request["volume"],
            price_open=request["price"],
            price_current=sym.bid if request["type"] == br.ORDER_TYPE_BUY else sym.ask,
            sl=request["sl"],
            tp=request["tp"],
            profit=0.0,
            swap=0.0,
            time=int(time.time()),
            comment=request.get("comment", ""),
        )
        self.positions.append(pos)
        return SimpleNamespace(
            retcode=br.TRADE_RETCODE_DONE,
            comment="Request executed",
            order=ticket,
            deal=ticket + 100,
            price=request["price"],
        )


class TestMT5Bridge(unittest.TestCase):
    def setUp(self) -> None:
        self.mock_mt5 = MockMT5()
        self.service = br.MT5BridgeService(mt5_module=self.mock_mt5, reconnect_interval_sec=0.1)
        self.token = "test-secure-bridge-token-1234567890"
        self.config = br.BridgeConfig(host="127.0.0.1", port=0, token=self.token)
        self.server = br.create_http_server(self.service, self.config)
        self.port = self.server.server_address[1]
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.service.start_monitor()

    def tearDown(self) -> None:
        self.server.shutdown()
        self.server.server_close()
        self.service.stop()

    def _req(
        self, path: str, method: str = "GET", body: Optional[Dict[str, Any]] = None, auth: bool = True
    ) -> tuple[int, Dict[str, Any]]:
        url = f"http://127.0.0.1:{self.port}{path}"
        headers = {"Content-Type": "application/json"}
        if auth:
            headers["Authorization"] = f"Bearer {self.token}"
        data = json.dumps(body).encode("utf-8") if body is not None else None
        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=5) as resp:
                return resp.status, json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as err:
            return err.code, json.loads(err.read().decode("utf-8"))

    def test_01_startup_auth_and_health(self) -> None:
        code, health = self._req("/health", auth=False)
        self.assertEqual(code, 200)
        self.assertTrue(health["mt5_connected"])

        unauth_code, _ = self._req("/api/mt5/account", auth=False)
        self.assertEqual(unauth_code, 401)

    def test_02_account_info_retrieval(self) -> None:
        code, acct = self._req("/api/mt5/account")
        self.assertEqual(code, 200)
        self.assertEqual(acct["login"], 477760915)
        self.assertEqual(acct["balance"], 500.00)
        self.assertEqual(acct["trade_mode"], "DEMO")
        self.assertEqual(acct["leverage"], 200)

    def test_03_dynamic_symbol_discovery_and_prices(self) -> None:
        code, data = self._req("/api/mt5/symbols")
        self.assertEqual(code, 200)
        by_name = {s["symbol"]: s for s in data["symbols"]}
        self.assertIn("XAUUSDm", by_name)
        self.assertTrue(by_name["XAUUSDm"]["tradable"])
        self.assertEqual(by_name["XAUUSDm"]["bid"], 2654.87)
        self.assertEqual(by_name["XAUUSDm"]["spread_points"], 20)
        self.assertEqual(by_name["EURUSDm"]["spread_points"], 10)
        self.assertFalse(by_name["CLOSEDPAIRm"]["tradable"])
        self.assertIn("disabled", by_name["CLOSEDPAIRm"]["untradable_reason"].lower())

    def test_04_candle_retrieval_with_ema200(self) -> None:
        code, data = self._req("/api/mt5/candles?symbol=XAUUSDm&timeframe=M15&count=40")
        self.assertEqual(code, 200)
        self.assertEqual(len(data["candles"]), 40)
        self.assertIn("ema200", data["candles"][-1])

    def test_05_buy_sell_sl_tp_modify_and_close(self) -> None:
        # BUY
        code, buy_res = self._req(
            "/api/mt5/order",
            method="POST",
            body={
                "symbol": "XAUUSDm",
                "side": "BUY",
                "lots": 0.10,
                "sl_pips": 25,
                "tp_pips": 25,
                "expected_mode": "DEMO",
                "client_order_id": "buy-1",
            },
        )
        self.assertEqual(code, 200)
        self.assertTrue(buy_res["verified"])
        ticket = buy_res["position_ticket"]
        self.assertGreater(buy_res["tp"], buy_res["entry_price"])
        self.assertLess(buy_res["sl"], buy_res["entry_price"])

        # Duplicate order idempotency check
        dup_code, _ = self._req(
            "/api/mt5/order",
            method="POST",
            body={
                "symbol": "XAUUSDm",
                "side": "BUY",
                "lots": 0.10,
                "expected_mode": "DEMO",
                "client_order_id": "buy-1",
            },
        )
        self.assertEqual(dup_code, 409)

        # SELL
        sell_code, sell_res = self._req(
            "/api/mt5/order",
            method="POST",
            body={
                "symbol": "EURUSDm",
                "side": "SELL",
                "lots": 0.10,
                "sl_pips": 25,
                "tp_pips": 25,
                "expected_mode": "DEMO",
                "client_order_id": "sell-1",
            },
        )
        self.assertEqual(sell_code, 200)
        self.assertLess(sell_res["tp"], sell_res["entry_price"])

        # Retrieve positions
        pos_code, pos_data = self._req("/api/mt5/positions")
        self.assertEqual(pos_code, 200)
        self.assertEqual(len(pos_data["positions"]), 2)

        # Modify SL/TP
        mod_code, mod_res = self._req(
            "/api/mt5/position/modify",
            method="POST",
            body={"ticket": ticket, "sl": 2650.00, "tp": 2662.00},
        )
        self.assertEqual(mod_code, 200)
        self.assertEqual(mod_res["sl"], 2650.00)

        # Close position
        close_code, close_res = self._req(
            "/api/mt5/position/close", method="POST", body={"ticket": ticket}
        )
        self.assertEqual(close_code, 200)
        self.assertEqual(close_res["status"], "closed")

        # History retrieval
        hist_code, hist_data = self._req("/api/mt5/history?days=7")
        self.assertEqual(hist_code, 200)
        self.assertEqual(len(hist_data["history"]), 1)

        # Ensure no magic number is attached to any open, modify, or close request
        self.assertGreaterEqual(len(self.mock_mt5.sent_requests), 4)
        for sent_req in self.mock_mt5.sent_requests:
            self.assertNotIn("magic", sent_req)

    def test_06_invalid_volume_and_insufficient_margin(self) -> None:
        bad_vol_code, bad_vol = self._req(
            "/api/mt5/order",
            method="POST",
            body={"symbol": "XAUUSDm", "side": "BUY", "lots": 0.001, "expected_mode": "DEMO"},
        )
        self.assertEqual(bad_vol_code, 400)
        self.assertEqual(bad_vol["retcode"], br.TRADE_RETCODE_INVALID_VOLUME)

        no_money_code, no_money = self._req(
            "/api/mt5/order",
            method="POST",
            body={"symbol": "XAUUSDm", "side": "BUY", "lots": 10.0, "expected_mode": "DEMO"},
        )
        self.assertEqual(no_money_code, 400)
        self.assertEqual(no_money["retcode"], br.TRADE_RETCODE_NO_MONEY)

    def test_07_broker_rejection_handling(self) -> None:
        self.mock_mt5.force_retcode = br.TRADE_RETCODE_MARKET_CLOSED
        self.mock_mt5.force_comment = "Market closed"
        code, data = self._req(
            "/api/mt5/order",
            method="POST",
            body={"symbol": "XAUUSDm", "side": "BUY", "lots": 0.10, "expected_mode": "DEMO"},
        )
        self.assertEqual(code, 422)
        self.assertEqual(data["retcode"], br.TRADE_RETCODE_MARKET_CLOSED)

    def test_08_demo_real_safety_protection(self) -> None:
        # Simulate REAL MT5 account while UI expects DEMO -> blocked
        self.mock_mt5.account.trade_mode = br.ACCOUNT_TRADE_MODE_REAL
        code, data = self._req(
            "/api/mt5/order",
            method="POST",
            body={"symbol": "XAUUSDm", "side": "BUY", "lots": 0.10, "expected_mode": "DEMO"},
        )
        self.assertEqual(code, 403)
        self.assertIn("mismatch", data["error"].lower())

        # REAL mode without explicit confirm_real -> blocked
        code2, data2 = self._req(
            "/api/mt5/order",
            method="POST",
            body={
                "symbol": "XAUUSDm",
                "side": "BUY",
                "lots": 0.10,
                "expected_mode": "REAL",
                "confirm_real": False,
            },
        )
        self.assertEqual(code2, 403)
        self.assertIn("confirmation", data2["error"].lower())

    def test_09_connection_drop_and_reconnection(self) -> None:
        self.mock_mt5.connected = False
        self.mock_mt5.fail_init = True
        code, _ = self._req("/api/mt5/account")
        self.assertEqual(code, 503)

        self.mock_mt5.connected = True
        self.mock_mt5.fail_init = False
        time.sleep(0.25)
        code2, acct2 = self._req("/api/mt5/account")
        self.assertEqual(code2, 200)
        self.assertEqual(acct2["login"], 477760915)

    def test_10_installer_and_workflow_artifacts_present(self) -> None:
        iss = (ROOT_DIR / "installer" / "ExnessTrader.iss").read_text(encoding="utf-8")
        self.assertIn("OutputBaseFilename=ExnessTrader-Setup-1.0.0", iss)
        self.assertIn("ExnessMT5Bridge.exe", iss)
        self.assertIn("server.cjs", iss)
        self.assertIn("IsMT5Installed", iss)

        wf = (ROOT_DIR / ".github" / "workflows" / "build-windows-installer.yml").read_text(
            encoding="utf-8"
        )
        self.assertIn("windows-latest", wf)
        self.assertIn("ExnessTrader-Setup-1.0.0.exe", wf)
        self.assertIn("ExnessTrader-Setup-1.0.0.exe.sha256", wf)

        start_bat = (ROOT_DIR / "scripts" / "start-trader.bat").read_text(encoding="utf-8")
        self.assertIn("launch-trader.ps1", start_bat)
        self.assertIn("18765", start_bat)

        launch_ps1_path = ROOT_DIR / "scripts" / "launch-trader.ps1"
        self.assertTrue(launch_ps1_path.exists())
        launch_ps1 = launch_ps1_path.read_text(encoding="utf-8")
        self.assertIn("18765", launch_ps1)
        self.assertIn("/api/mt5/status", launch_ps1)
        self.assertIn("Bearer", launch_ps1)
        self.assertIn("MT5_TERMINAL_PATH", launch_ps1)
        self.assertIn("terminal64.exe", launch_ps1)
        self.assertIn("reusing existing instance", launch_ps1)
        self.assertIn("launch-trader.ps1", iss)
        self.assertTrue((ROOT_DIR / "scripts" / "stop-trader.bat").exists())
        self.assertTrue((ROOT_DIR / "bridge" / "mt5_bridge.spec").exists())

        reqs = (ROOT_DIR / "bridge" / "requirements.txt").read_text(encoding="utf-8")
        self.assertIn("MetaTrader5==", reqs)
        self.assertIn("numpy==", reqs)
        self.assertIn("pyinstaller==", reqs)

        spec = (ROOT_DIR / "bridge" / "mt5_bridge.spec").read_text(encoding="utf-8")
        self.assertIn('collect_all("numpy")', spec)
        self.assertIn('collect_dynamic_libs("numpy")', spec)
        self.assertIn('copy_metadata("numpy")', spec)
        self.assertIn("numpy._core.multiarray", spec)
        self.assertIn("upx=False", spec)

        self.assertIn("Verify Packaged ExnessMT5Bridge.exe on Windows", wf)
        self.assertIn("Remove-Item -Recurse -Force build, dist", wf)
        self.assertIn("numpy_loaded", wf)
        self.assertIn("mt5_installed -ne $false", wf)

    def test_11_port_consistency_token_creation_and_authenticated_status(self) -> None:
        import re
        import tempfile

        unauth_status, _ = self._req("/api/mt5/status", auth=False)
        self.assertEqual(unauth_status, 401)
        auth_status, status_body = self._req("/api/mt5/status", auth=True)
        self.assertEqual(auth_status, 200)
        self.assertTrue(status_body["bridge_running"])

        with tempfile.TemporaryDirectory() as tmpdir:
            tok_path = Path(tmpdir) / "bridge.token"
            tok1 = br.load_or_create_token(tok_path)
            tok2 = br.load_or_create_token(tok_path)
            self.assertGreaterEqual(len(tok1), 32)
            self.assertEqual(tok1, tok2)

        files_to_check = [
            ROOT_DIR / "bridge" / "mt5_bridge.py",
            ROOT_DIR / "server.ts",
            ROOT_DIR / ".env.example",
            ROOT_DIR / "config" / "bridge.env.example",
            ROOT_DIR / "scripts" / "start-trader.bat",
            ROOT_DIR / "scripts" / "launch-trader.ps1",
            ROOT_DIR / "src" / "App.tsx",
        ]
        for file_path in files_to_check:
            content = file_path.read_text(encoding="utf-8")
            self.assertIn("18765", content, f"Missing 18765 in {file_path}")
            self.assertIsNone(
                re.search(r"(?<!1)8765", content),
                f"Found obsolete 8765 reference in {file_path}",
            )

    def test_12_nonblocking_health_and_status_during_mt5_lock(self) -> None:
        # Simulate slow mt5.initialize() holding service._lock
        slow_mock = MockMT5()
        slow_service = br.MT5BridgeService(mt5_module=slow_mock, reconnect_interval_sec=5.0)
        cfg = br.BridgeConfig(host="127.0.0.1", port=0, token=self.token)
        srv = br.create_http_server(slow_service, cfg)
        port = srv.server_address[1]
        t = threading.Thread(target=srv.serve_forever, daemon=True)
        t.start()
        try:
            t0 = time.monotonic()
            slow_service.start_monitor(wait_initial=False)
            self.assertLess(time.monotonic() - t0, 0.25)

            slow_mock.fail_init = True
            with slow_service._lock:
                start = time.monotonic()
                req_h = urllib.request.Request(f"http://127.0.0.1:{port}/health")
                with urllib.request.urlopen(req_h, timeout=1) as resp_h:
                    health_body = json.loads(resp_h.read().decode("utf-8"))
                self.assertEqual(resp_h.status, 200)
                self.assertTrue(health_body["ok"])

                req_s = urllib.request.Request(
                    f"http://127.0.0.1:{port}/api/mt5/status",
                    headers={"Authorization": f"Bearer {self.token}"},
                )
                with urllib.request.urlopen(req_s, timeout=1) as resp_s:
                    status_body = json.loads(resp_s.read().decode("utf-8"))
                self.assertEqual(resp_s.status, 200)
                self.assertTrue(status_body["bridge_running"])
                self.assertLess(time.monotonic() - start, 0.5)
        finally:
            srv.shutdown()
            srv.server_close()
            slow_service.stop()

    def test_13_mt5_installed_flag_independent_of_connection(self) -> None:
        # 1. terminal64.exe does not exist -> mt5_installed=False, mt5_connected=False
        self.mock_mt5.terminal_installed = False
        self.mock_mt5.connected = False
        self.mock_mt5.fail_init = True
        self.service.ensure_connected()
        code1, st1 = self._req("/api/mt5/status")
        self.assertEqual(code1, 200)
        self.assertTrue(st1["bridge_running"])
        self.assertTrue(st1["numpy_loaded"])
        self.assertTrue(st1["mt5_package_loaded"])
        self.assertFalse(st1["mt5_installed"])
        self.assertFalse(st1["mt5_connected"])

        # 4. MT5 running & logged into DEMO -> mt5_installed=True, mt5_connected=True
        self.mock_mt5.terminal_installed = True
        self.mock_mt5.fail_init = False
        self.mock_mt5.connected = True
        self.mock_mt5.account.trade_mode = br.ACCOUNT_TRADE_MODE_DEMO
        self.service.ensure_connected()
        code4, st4 = self._req("/api/mt5/status")
        self.assertEqual(code4, 200)
        self.assertTrue(st4["mt5_installed"])
        self.assertTrue(st4["mt5_connected"])
        self.assertEqual(st4["account_mode"], "DEMO")

        # 5. MT5 running & logged into REAL -> mt5_installed=True, mt5_connected=True
        self.mock_mt5.account.trade_mode = br.ACCOUNT_TRADE_MODE_REAL
        self.service.ensure_connected()
        code5, st5 = self._req("/api/mt5/status")
        self.assertEqual(code5, 200)
        self.assertTrue(st5["mt5_installed"])
        self.assertTrue(st5["mt5_connected"])
        self.assertEqual(st5["account_mode"], "REAL")

    def test_14_installed_but_not_connected_and_terminal_path_detection(self) -> None:
        import os
        import tempfile

        # 2. terminal64.exe exists but MT5 is closed -> mt5_installed=True, mt5_connected=False
        self.mock_mt5.terminal_installed = True
        self.mock_mt5.fail_init = True
        self.mock_mt5.connected = False
        self.service.ensure_connected()
        code2, st2 = self._req("/api/mt5/status")
        self.assertEqual(code2, 200)
        self.assertTrue(st2["mt5_installed"])
        self.assertFalse(st2["mt5_connected"])

        # 3. MT5 running but not logged in -> mt5_installed=True, mt5_connected=False
        orig_acct = self.mock_mt5.account
        try:
            self.mock_mt5.fail_init = False
            self.mock_mt5.connected = True
            self.mock_mt5.account = None
            self.service.ensure_connected()
            code3, st3 = self._req("/api/mt5/status")
            self.assertEqual(code3, 200)
            self.assertTrue(st3["mt5_installed"])
            self.assertFalse(st3["mt5_connected"])
        finally:
            self.mock_mt5.account = orig_acct

        # Direct filesystem detection via MT5_TERMINAL_PATH (independent of connection)
        old_env = os.environ.get("MT5_TERMINAL_PATH")
        try:
            with tempfile.TemporaryDirectory() as tmpdir:
                exe_path = Path(tmpdir) / "terminal64.exe"
                os.environ["MT5_TERMINAL_PATH"] = str(exe_path)
                self.assertFalse(br._is_mt5_terminal_installed())

                exe_path.write_bytes(b"MZ")
                self.assertTrue(br._is_mt5_terminal_installed())

                svc_closed = br.MT5BridgeService(
                    mt5_module=self.mock_mt5,
                    terminal_installed_detector=br._is_mt5_terminal_installed,
                )
                self.mock_mt5.fail_init = True
                st_direct = svc_closed.get_status(nonblocking=False)
                self.assertTrue(st_direct["mt5_installed"])
                self.assertFalse(st_direct["mt5_connected"])
        finally:
            if old_env is None:
                os.environ.pop("MT5_TERMINAL_PATH", None)
            else:
                os.environ["MT5_TERMINAL_PATH"] = old_env

    def test_15_structured_rates_marketwatch_selection_and_live_tick_candle_updates(self) -> None:
        class ScalarBox:
            def __init__(self, v: Any) -> None:
                self._v = v

            def item(self) -> Any:
                return self._v

        class NumpyVoidRecord:
            """Emulates numpy.void returned by MetaTrader5.copy_rates_from_pos (no attribute access)."""

            dtype = SimpleNamespace(
                names=("time", "open", "high", "low", "close", "tick_volume", "spread", "real_volume")
            )

            def __init__(self, data: Dict[str, Any]) -> None:
                self._data = {k: ScalarBox(v) for k, v in data.items()}

            def __getitem__(self, key: str) -> Any:
                return self._data[key]

        # Hidden symbol outside initial visible MarketWatch
        self.mock_mt5.symbols["USDJPYm"] = SimpleNamespace(
            name="USDJPYm",
            description="US Dollar vs Japanese Yen",
            path="Forex\\USDJPYm",
            digits=3,
            point=0.001,
            trade_tick_size=0.001,
            volume_min=0.01,
            volume_max=100.0,
            volume_step=0.01,
            trade_contract_size=100000.0,
            trade_stops_level=5,
            filling_mode=br.SYMBOL_FILLING_IOC,
            trade_mode=br.SYMBOL_TRADE_MODE_FULL,
            visible=False,
            bid=149.500,
            ask=149.515,
            session_open=149.100,
        )

        orig_copy = self.mock_mt5.copy_rates_from_pos
        now = int(time.time())
        try:
            self.mock_mt5.copy_rates_from_pos = lambda symbol, tf, start, count: [
                NumpyVoidRecord(
                    {
                        "time": now - (count - i) * 900,
                        "open": 149.30 + i * 0.01,
                        "high": 149.35 + i * 0.01,
                        "low": 149.25 + i * 0.01,
                        "close": 149.32 + i * 0.01,
                        "tick_volume": 200 + i,
                        "spread": 10,
                        "real_volume": 0,
                    }
                )
                for i in range(count)
            ]

            # Request USDJPYm via priority symbols parameter even though it started hidden
            code, sym_data = self._req("/api/mt5/symbols?limit=2&symbols=USDJPYm,XAUUSDm")
            self.assertEqual(code, 200)
            returned_names = [s["symbol"] for s in sym_data["symbols"]]
            self.assertEqual(returned_names, ["USDJPYm", "XAUUSDm"])
            usdjpy = sym_data["symbols"][0]
            self.assertGreater(usdjpy["bid"], 149.0)
            self.assertGreater(usdjpy["ask"], usdjpy["bid"])
            self.assertGreater(usdjpy["tick_time"], 0)
            self.assertAlmostEqual(usdjpy["day_change"], 0.4, places=3)
            self.assertTrue(self.mock_mt5.symbols["USDJPYm"].visible)

            # Verify structured numpy.void records produce real OHLC + live tick update
            c_code, c_data = self._req("/api/mt5/candles?symbol=USDJPYm&timeframe=H1&count=20")
            self.assertEqual(c_code, 200)
            self.assertEqual(len(c_data["candles"]), 20)
            last_bar = c_data["candles"][-1]
            self.assertGreater(last_bar["open"], 149.0)
            self.assertGreater(last_bar["ema200"], 149.0)
            self.assertAlmostEqual(last_bar["close"], 149.500, places=3)
            self.assertNotEqual(last_bar["timeLabel"], "")

            # Simulate a live tick movement and confirm bridge candles reflect the updated tick
            self.mock_mt5.symbols["USDJPYm"].bid = 149.820
            self.mock_mt5.symbols["USDJPYm"].ask = 149.835
            c_code2, c_data2 = self._req("/api/mt5/candles?symbol=USDJPYm&timeframe=H1&count=20")
            self.assertEqual(c_code2, 200)
            self.assertAlmostEqual(c_data2["candles"][-1]["close"], 149.820, places=3)
            self.assertGreaterEqual(c_data2["candles"][-1]["high"], 149.820)
        finally:
            self.mock_mt5.copy_rates_from_pos = orig_copy

    def test_16_forex_gold_pip_precision_no_tp_and_stops_level(self) -> None:
        # Gold XAUUSDm (2 digits, point=0.01 -> 1 pip = 0.10): 1 pip SL & 100 pip TP
        code_g, res_g = self._req(
            "/api/mt5/order",
            method="POST",
            body={
                "symbol": "XAUUSDm",
                "side": "BUY",
                "lots": 0.10,
                "sl_pips": 1,
                "tp_pips": 100,
                "expected_mode": "DEMO",
                "client_order_id": "gold-1-100",
            },
        )
        self.assertEqual(code_g, 200)
        self.assertAlmostEqual(res_g["entry_price"], 2655.07, places=2)
        self.assertAlmostEqual(res_g["sl"], 2654.97, places=2)
        self.assertAlmostEqual(res_g["tp"], 2665.07, places=2)

        # Forex EURUSDm (5 digits, point=0.00001 -> 1 pip = 0.0001) with TP OFF (tp_pips=0)
        code_fx, res_fx = self._req(
            "/api/mt5/order",
            method="POST",
            body={
                "symbol": "EURUSDm",
                "side": "SELL",
                "lots": 0.10,
                "sl_pips": 50,
                "tp_pips": 0,
                "expected_mode": "DEMO",
                "client_order_id": "fx-50-notp",
            },
        )
        self.assertEqual(code_fx, 200)
        self.assertAlmostEqual(res_fx["entry_price"], 1.16750, places=5)
        self.assertAlmostEqual(res_fx["sl"], 1.17250, places=5)
        self.assertEqual(res_fx["tp"], 0.0)

        # Broker minimum stops_level check rejects too-close SL without silently altering SL
        orig_stops = self.mock_mt5.symbols["XAUUSDm"].trade_stops_level
        try:
            self.mock_mt5.symbols["XAUUSDm"].trade_stops_level = 30
            code_bad, res_bad = self._req(
                "/api/mt5/order",
                method="POST",
                body={
                    "symbol": "XAUUSDm",
                    "side": "BUY",
                    "lots": 0.10,
                    "sl_pips": 1,
                    "tp_pips": 50,
                    "expected_mode": "DEMO",
                    "client_order_id": "gold-tight-stop",
                },
            )
            self.assertEqual(code_bad, 400)
            self.assertEqual(res_bad["retcode"], br.TRADE_RETCODE_INVALID_STOPS)
        finally:
            self.mock_mt5.symbols["XAUUSDm"].trade_stops_level = orig_stops

    def test_17_position_specs_net_profit_modify_stops_never_worsen_and_real_safety(self) -> None:
        # 1. Symbols expose tick_value, tick_value_profit, and trade_stops_level
        self.mock_mt5.symbols["XAUUSDm"].trade_tick_value = 1.0
        self.mock_mt5.symbols["XAUUSDm"].trade_tick_value_profit = 1.0
        self.mock_mt5.symbols["XAUUSDm"].trade_stops_level = 15
        code_s, data_s = self._req("/api/mt5/symbols?symbols=XAUUSDm,EURUSDm")
        self.assertEqual(code_s, 200)
        gold_spec = [s for s in data_s["symbols"] if s["symbol"] == "XAUUSDm"][0]
        self.assertEqual(gold_spec["tick_value_profit"], 1.0)
        self.assertEqual(gold_spec["trade_stops_level"], 15)

        # 2. Positions expose swap, commission, and net_profit
        code_buy, res_buy = self._req(
            "/api/mt5/order",
            method="POST",
            body={
                "symbol": "XAUUSDm",
                "side": "BUY",
                "lots": 0.10,
                "sl_pips": 25,
                "tp_pips": 60,
                "expected_mode": "DEMO",
                "client_order_id": "prot-buy-1",
            },
        )
        self.assertEqual(code_buy, 200)
        ticket_buy = res_buy["position_ticket"]

        code_sell, res_sell = self._req(
            "/api/mt5/order",
            method="POST",
            body={
                "symbol": "EURUSDm",
                "side": "SELL",
                "lots": 0.10,
                "sl_pips": 25,
                "tp_pips": 60,
                "expected_mode": "DEMO",
                "client_order_id": "prot-sell-1",
            },
        )
        self.assertEqual(code_sell, 200)
        ticket_sell = res_sell["position_ticket"]

        # Inject swap & commission and move price favourably in mock MT5
        for p in self.mock_mt5.positions:
            if p.ticket == ticket_buy:
                p.profit = 18.50
                p.swap = -0.80
                p.commission = -0.70
        self.mock_mt5.symbols["XAUUSDm"].bid = 2657.07
        self.mock_mt5.symbols["XAUUSDm"].ask = 2657.27

        code_pos, pos_data = self._req("/api/mt5/positions")
        self.assertEqual(code_pos, 200)
        buy_pos = [p for p in pos_data["positions"] if p["ticket"] == ticket_buy][0]
        self.assertAlmostEqual(buy_pos["swap"], -0.80, places=2)
        self.assertAlmostEqual(buy_pos["commission"], -0.70, places=2)
        self.assertAlmostEqual(buy_pos["net_profit"], 17.00, places=2)

        # 3. Valid forward SL move on BUY works and preserves TP
        code_mod_ok, res_mod_ok = self._req(
            "/api/mt5/position/modify",
            method="POST",
            body={
                "ticket": ticket_buy,
                "sl": 2655.30,
                "tp": res_buy["tp"],
                "expected_mode": "DEMO",
                "never_worsen": True,
            },
        )
        self.assertEqual(code_mod_ok, 200)
        self.assertAlmostEqual(res_mod_ok["sl"], 2655.30, places=2)
        self.assertAlmostEqual(res_mod_ok["tp"], res_buy["tp"], places=2)

        # 4. Never move BUY SL backwards (never_worsen=True) -> rejected 400
        code_back, _ = self._req(
            "/api/mt5/position/modify",
            method="POST",
            body={
                "ticket": ticket_buy,
                "sl": 2654.00,
                "tp": res_buy["tp"],
                "expected_mode": "DEMO",
                "never_worsen": True,
            },
        )
        self.assertEqual(code_back, 400)

        # 5. Minimum stops_level check on modify rejects SL too close to bid
        code_tight, res_tight = self._req(
            "/api/mt5/position/modify",
            method="POST",
            body={
                "ticket": ticket_buy,
                "sl": 2657.00,  # 0.07 from bid 2657.07 < 15*0.01 (0.15)
                "tp": res_buy["tp"],
                "expected_mode": "DEMO",
                "never_worsen": True,
            },
        )
        self.assertEqual(code_tight, 400)
        self.assertEqual(res_tight["retcode"], br.TRADE_RETCODE_INVALID_STOPS)

        # 6. Valid forward SL move on SELL works (moves SL downward toward profit)
        self.mock_mt5.symbols["EURUSDm"].bid = 1.16450
        self.mock_mt5.symbols["EURUSDm"].ask = 1.16460
        code_sell_mod, res_sell_mod = self._req(
            "/api/mt5/position/modify",
            method="POST",
            body={
                "ticket": ticket_sell,
                "sl": 1.16740,
                "tp": res_sell["tp"],
                "expected_mode": "DEMO",
                "never_worsen": True,
            },
        )
        self.assertEqual(code_sell_mod, 200)
        self.assertAlmostEqual(res_sell_mod["sl"], 1.16740, places=5)

        # Attempting to widen SELL SL upwards -> rejected 400
        code_sell_widen, _ = self._req(
            "/api/mt5/position/modify",
            method="POST",
            body={
                "ticket": ticket_sell,
                "sl": 1.16850,
                "tp": res_sell["tp"],
                "expected_mode": "DEMO",
                "never_worsen": True,
            },
        )
        self.assertEqual(code_sell_widen, 400)

        # 7. REAL safety guard blocks position modify/close without confirm_real=True
        orig_mode = self.mock_mt5.account.trade_mode
        try:
            self.mock_mt5.account.trade_mode = br.ACCOUNT_TRADE_MODE_REAL
            code_real_block, _ = self._req(
                "/api/mt5/position/close",
                method="POST",
                body={
                    "ticket": ticket_buy,
                    "expected_mode": "REAL",
                    "confirm_real": False,
                },
            )
            self.assertEqual(code_real_block, 403)
        finally:
            self.mock_mt5.account.trade_mode = orig_mode

        # 8. Valid Quick TP full position close succeeds
        code_cls, res_cls = self._req(
            "/api/mt5/position/close",
            method="POST",
            body={
                "ticket": ticket_buy,
                "expected_mode": "DEMO",
                "comment": "ExnessMT5-QuickTP",
            },
        )
        self.assertEqual(code_cls, 200)
        self.assertEqual(res_cls["status"], "closed")

    def test_exness_suffix_discovery_quote_pending_and_broker_clock(self) -> None:
        # Simulate broker account with non-default Exness suffixes hidden outside first 80 MarketWatch symbols
        for idx in range(90):
            dummy_name = f"DUMMY{idx:02d}"
            self.mock_mt5.symbols[dummy_name] = SimpleNamespace(
                name=dummy_name,
                description=dummy_name,
                path=f"Exotics\\{dummy_name}",
                digits=5,
                point=0.00001,
                trade_tick_size=0.00001,
                volume_min=0.01,
                volume_max=10.0,
                volume_step=0.01,
                trade_contract_size=100000.0,
                trade_stops_level=0,
                filling_mode=br.SYMBOL_FILLING_IOC,
                trade_mode=br.SYMBOL_TRADE_MODE_FULL,
                visible=True,
                bid=1.0,
                ask=1.0001,
            )

        hidden_pairs = {
            "USDJPY.m": (151.200, 151.215, 3, 0.001),
            "GBPUSD_m": (1.27400, 1.27412, 5, 0.00001),
            "AUDUSDpro": (0.65200, 0.65210, 5, 0.00001),
            "USDCADraw": (1.38400, 1.38411, 5, 0.00001),
        }
        for sym_name, (bid, ask, digits, point) in hidden_pairs.items():
            self.mock_mt5.symbols[sym_name] = SimpleNamespace(
                name=sym_name,
                description=sym_name,
                path=f"Forex\\{sym_name}",
                digits=digits,
                point=point,
                trade_tick_size=point,
                volume_min=0.01,
                volume_max=100.0,
                volume_step=0.01,
                trade_contract_size=100000.0,
                trade_stops_level=5,
                filling_mode=br.SYMBOL_FILLING_IOC,
                trade_mode=br.SYMBOL_TRADE_MODE_FULL,
                visible=False,
                bid=bid,
                ask=ask,
            )

        # Simulate GMT+2 broker server clock on ticks and verify quote warmup for newly selected GBPUSD_m
        utc_now = int(time.time())
        gmt2_server_now = utc_now + 7200
        tick_calls: Dict[str, int] = {}
        orig_tick = self.mock_mt5.symbol_info_tick

        def timed_tick(symbol: str) -> Any:
            sym = self.mock_mt5.symbols.get(symbol)
            if not sym:
                return None
            if symbol == "GBPUSD_m":
                tick_calls[symbol] = tick_calls.get(symbol, 0) + 1
                # First tick immediately after symbol_select returns 0.0; subsequent retry returns live quote
                if tick_calls[symbol] == 1:
                    return SimpleNamespace(bid=0.0, ask=0.0, time=0)
            return SimpleNamespace(bid=sym.bid, ask=sym.ask, time=gmt2_server_now)

        orig_gbp_bid = self.mock_mt5.symbols["GBPUSD_m"].bid
        orig_gbp_ask = self.mock_mt5.symbols["GBPUSD_m"].ask
        self.mock_mt5.symbols["GBPUSD_m"].bid = 0.0
        self.mock_mt5.symbols["GBPUSD_m"].ask = 0.0

        def restore_after_first(symbol: str) -> Any:
            if symbol == "GBPUSD_m" and tick_calls.get("GBPUSD_m", 0) >= 1:
                self.mock_mt5.symbols["GBPUSD_m"].bid = orig_gbp_bid
                self.mock_mt5.symbols["GBPUSD_m"].ask = orig_gbp_ask
            return timed_tick(symbol)

        self.mock_mt5.symbol_info_tick = restore_after_first  # type: ignore[method-assign]
        try:
            code, sym_resp = self._req(
                "/api/mt5/symbols?limit=20&symbols=EURUSDm,USDJPYm,GBPUSDm,AUDUSDm,USDCADm,XAUUSDm"
            )
            self.assertEqual(code, 200)
            returned_names = {s["symbol"]: s for s in sym_resp["symbols"]}
            for expected in ("EURUSDm", "USDJPY.m", "GBPUSD_m", "AUDUSDpro", "USDCADraw", "XAUUSDm"):
                self.assertIn(expected, returned_names)
                self.assertTrue(returned_names[expected]["tradable"], f"{expected} should be tradable after activation retry")

            self.assertGreaterEqual(sym_resp["server_time"], gmt2_server_now - 5)
            self.assertEqual(sym_resp["server_utc_offset_sec"], 7200)

            # Candles endpoint also resolves custom suffixes (.m, pro, raw) without cross-instrument substitution
            for expected in ("USDJPY.m", "AUDUSDpro", "USDCADraw"):
                c_code, c_resp = self._req(f"/api/mt5/candles?symbol={expected}&timeframe=M15&count=40")
                self.assertEqual(c_code, 200)
                self.assertEqual(c_resp["symbol"], expected)
                self.assertEqual(len(c_resp["candles"]), 40)

            # Missing approved instrument never substitutes another symbol
            missing_code, _ = self._req("/api/mt5/candles?symbol=NONEXIST&timeframe=M15&count=40")
            self.assertEqual(missing_code, 404)
        finally:
            self.mock_mt5.symbol_info_tick = orig_tick  # type: ignore[method-assign]

    def test_market_closed_detection_and_reopen_tick_recovery(self) -> None:
        utc_now = int(time.time())
        orig_tick = self.mock_mt5.symbol_info_tick
        gold_tick_ts = [utc_now - 10]
        xau_stale_lag = [0]

        def dynamic_tick(symbol: str) -> Any:
            sym = self.mock_mt5.symbols.get(symbol)
            if not sym:
                return None
            if symbol == "XAUUSDm":
                return SimpleNamespace(bid=sym.bid, ask=sym.ask, time=gold_tick_ts[0] - xau_stale_lag[0])
            return SimpleNamespace(bid=sym.bid, ask=sym.ask, time=utc_now)

        self.mock_mt5.symbol_info_tick = dynamic_tick  # type: ignore[method-assign]
        try:
            # 1. Broker rejects order with TRADE_RETCODE_MARKET_CLOSED (10018)
            self.mock_mt5.force_retcode = br.TRADE_RETCODE_MARKET_CLOSED
            code_closed, _ = self._req(
                "/api/mt5/order",
                method="POST",
                body={
                    "symbol": "XAUUSDm",
                    "side": "BUY",
                    "lots": 0.01,
                    "sl_pips": 25,
                    "tp_pips": 50,
                    "expected_mode": "DEMO",
                    "client_order_id": "xau-closed-10018",
                },
            )
            self.assertEqual(code_closed, 422)

            # Bridge now reports XAUUSDm untradable ("Market closed (broker 10018)") while EURUSDm stays open
            _, sym_resp = self._req("/api/mt5/symbols?symbols=EURUSDm,XAUUSDm")
            by_name = {s["symbol"]: s for s in sym_resp["symbols"]}
            self.assertTrue(by_name["EURUSDm"]["tradable"])
            self.assertFalse(by_name["XAUUSDm"]["tradable"])
            self.assertIn("Market closed", by_name["XAUUSDm"]["untradable_reason"])

            # 2. As soon as live reopen tick advances tick_time, XAUUSDm becomes tradable automatically
            gold_tick_ts[0] = utc_now + 5
            _, sym_reopen = self._req("/api/mt5/symbols?symbols=EURUSDm,XAUUSDm")
            by_reopen = {s["symbol"]: s for s in sym_reopen["symbols"]}
            self.assertTrue(by_reopen["XAUUSDm"]["tradable"])
            self.assertIsNone(by_reopen["XAUUSDm"]["untradable_reason"])

            # 3. Frozen quote (>3600s behind active streaming FX ticks) marks closed-break symbol untradable
            xau_stale_lag[0] = 5400
            _, sym_frozen = self._req("/api/mt5/symbols?symbols=EURUSDm,XAUUSDm")
            by_frozen = {s["symbol"]: s for s in sym_frozen["symbols"]}
            self.assertTrue(by_frozen["EURUSDm"]["tradable"])
            self.assertFalse(by_frozen["XAUUSDm"]["tradable"])
            self.assertIn("Market closed", by_frozen["XAUUSDm"]["untradable_reason"])
        finally:
            self.mock_mt5.force_retcode = None
            self.mock_mt5.symbol_info_tick = orig_tick  # type: ignore[method-assign]

    def test_18_universal_multi_broker_accounts_currencies_and_margin_modes(self) -> None:
        orig_acct = self.mock_mt5.account
        orig_syms = dict(self.mock_mt5.symbols)
        try:
            # 1. Simulate IC Markets NETTING EUR account with .a / micro / + / # broker suffixes
            self.mock_mt5.account = SimpleNamespace(
                login=91020304,
                balance=2500.00,
                equity=2550.00,
                margin=100.00,
                margin_free=2450.00,
                leverage=500,
                currency="EUR",
                server="ICMarketsSC-MT5",
                company="IC Markets Ltd",
                trade_mode=br.ACCOUNT_TRADE_MODE_DEMO,
                margin_mode=br.ACCOUNT_MARGIN_MODE_RETAIL_NETTING,
                trade_allowed=True,
            )
            self.mock_mt5.symbols["EURUSD.a"] = SimpleNamespace(
                name="EURUSD.a",
                description="Euro vs US Dollar",
                path="Forex\\EURUSD.a",
                digits=5,
                point=0.00001,
                trade_tick_size=0.00001,
                trade_tick_value=0.92,
                trade_tick_value_profit=0.92,
                volume_min=0.01,
                volume_max=200.0,
                volume_step=0.01,
                trade_contract_size=100000.0,
                trade_stops_level=5,
                filling_mode=br.SYMBOL_FILLING_IOC | br.SYMBOL_FILLING_FOK,
                trade_mode=br.SYMBOL_TRADE_MODE_FULL,
                visible=True,
                bid=1.08500,
                ask=1.08508,
            )
            self.mock_mt5.symbols["USDJPYmicro"] = SimpleNamespace(
                name="USDJPYmicro",
                description="US Dollar vs Yen Micro",
                path="Forex\\USDJPYmicro",
                digits=3,
                point=0.001,
                trade_tick_size=0.001,
                trade_tick_value=0.61,
                trade_tick_value_profit=0.61,
                volume_min=0.10,
                volume_max=100.0,
                volume_step=0.10,
                trade_contract_size=1000.0,
                trade_stops_level=10,
                filling_mode=br.SYMBOL_FILLING_IOC,
                trade_mode=br.SYMBOL_TRADE_MODE_FULL,
                visible=True,
                bid=152.100,
                ask=152.115,
            )
            self.mock_mt5.symbols["XAUUSD#"] = SimpleNamespace(
                name="XAUUSD#",
                description="Gold Spot",
                path="Metals\\XAUUSD#",
                digits=2,
                point=0.01,
                trade_tick_size=0.01,
                trade_tick_value=0.92,
                trade_tick_value_profit=0.92,
                volume_min=0.01,
                volume_max=50.0,
                volume_step=0.01,
                trade_contract_size=100.0,
                trade_stops_level=10,
                filling_mode=br.SYMBOL_FILLING_FOK,
                trade_mode=br.SYMBOL_TRADE_MODE_FULL,
                visible=True,
                bid=2640.00,
                ask=2640.25,
            )

            code_a, acct_data = self._req("/api/mt5/account")
            self.assertEqual(code_a, 200)
            self.assertEqual(acct_data["company"], "IC Markets Ltd")
            self.assertEqual(acct_data["server"], "ICMarketsSC-MT5")
            self.assertEqual(acct_data["currency"], "EUR")
            self.assertEqual(acct_data["margin_mode"], "NETTING")
            self.assertEqual(acct_data["trade_mode"], "DEMO")

            code_s, sym_data = self._req("/api/mt5/symbols?symbols=EURUSD.a,USDJPYmicro,XAUUSD%23")
            self.assertEqual(code_s, 200)
            by_sym = {s["symbol"]: s for s in sym_data["symbols"]}
            self.assertIn("EURUSD.a", by_sym)
            self.assertIn("USDJPYmicro", by_sym)
            self.assertIn("XAUUSD#", by_sym)
            self.assertIn("IOC", by_sym["EURUSD.a"]["filling_modes"])
            self.assertIn("FOK", by_sym["EURUSD.a"]["filling_modes"])
            self.assertEqual(by_sym["USDJPYmicro"]["volume_min"], 0.10)
            self.assertEqual(by_sym["USDJPYmicro"]["volume_step"], 0.10)
            self.assertEqual(by_sym["XAUUSD#"]["trade_mode_label"], "FULL")

            # Broker rejects volume below USDJPYmicro's broker volume_min=0.10 cleanly
            code_v, bad_v = self._req(
                "/api/mt5/order",
                method="POST",
                body={
                    "symbol": "USDJPYmicro",
                    "side": "BUY",
                    "lots": 0.01,
                    "expected_mode": "DEMO",
                },
            )
            self.assertEqual(code_v, 400)
            self.assertEqual(bad_v["retcode"], br.TRADE_RETCODE_INVALID_VOLUME)

            # Valid order on EURUSD.a places order with zero magic number
            code_ok, ok_res = self._req(
                "/api/mt5/order",
                method="POST",
                body={
                    "symbol": "EURUSD.a",
                    "side": "BUY",
                    "lots": 0.10,
                    "sl_pips": 20,
                    "tp_pips": 40,
                    "expected_mode": "DEMO",
                    "client_order_id": "icm-eur-1",
                },
            )
            self.assertEqual(code_ok, 200)
            self.assertEqual(ok_res["margin_mode"], "NETTING")
            for sent_req in self.mock_mt5.sent_requests:
                self.assertNotIn("magic", sent_req)
        finally:
            self.mock_mt5.account = orig_acct
            self.mock_mt5.symbols = orig_syms
            self.mock_mt5.positions.clear()

    def test_19_terminal_discovery_and_runtime_selection(self) -> None:
        import tempfile

        with tempfile.TemporaryDirectory() as tmpdir:
            ic_dir = Path(tmpdir) / "IC Markets MetaTrader 5"
            pep_dir = Path(tmpdir) / "Pepperstone MetaTrader 5"
            ic_dir.mkdir(parents=True)
            pep_dir.mkdir(parents=True)
            ic_exe = ic_dir / "terminal64.exe"
            pep_exe = pep_dir / "terminal64.exe"
            ic_exe.write_bytes(b"MZ")
            pep_exe.write_bytes(b"MZ")

            detected = br.discover_mt5_terminals([str(ic_exe), str(pep_exe)])
            detected_paths = {d["path"] for d in detected}
            self.assertIn(str(ic_exe.resolve()), detected_paths)
            self.assertIn(str(pep_exe.resolve()), detected_paths)

            # Bridge GET /api/mt5/terminals responds cleanly with detected terminals
            code_t, term_data = self._req("/api/mt5/terminals")
            self.assertEqual(code_t, 200)
            self.assertTrue(isinstance(term_data["detected"], list))
            self.assertTrue(term_data["mt5_installed"])

            # Invalid non-existent executable path returns 400 without breaking bridge
            code_bad, bad_res = self._req(
                "/api/mt5/terminal",
                method="POST",
                body={"path": str(Path(tmpdir) / "missing" / "terminal64.exe")},
            )
            self.assertEqual(code_bad, 400)
            self.assertIn("not found", bad_res["error"].lower())

            # Selecting a valid terminal64.exe path succeeds and updates selected_path
            code_sel, sel_res = self._req(
                "/api/mt5/terminal",
                method="POST",
                body={"path": str(pep_exe)},
            )
            self.assertEqual(code_sel, 200)
            self.assertTrue(sel_res["ok"])
            self.assertTrue(sel_res["connected"])
            self.assertEqual(sel_res["selected_path"], str(pep_exe.resolve()))

            # Resetting back to automatic detection ("") succeeds cleanly
            code_auto, auto_res = self._req(
                "/api/mt5/terminal",
                method="POST",
                body={"path": ""},
            )
            self.assertEqual(code_auto, 200)
            self.assertEqual(auto_res["selected_path"], "")

    def test_20_crypto_pairs_symbol_select_failures_and_disabled_fallback(self) -> None:
        orig_syms = dict(self.mock_mt5.symbols)
        orig_select = self.mock_mt5.symbol_select
        orig_calc_margin = self.mock_mt5.order_calc_margin
        try:
            # Verify varied broker naming conventions for BTCUSD & ETHUSD while excluding BTCUSDT/ETHUSDT
            self.mock_mt5.symbols["BTCUSDm"] = SimpleNamespace(
                name="BTCUSDm",
                description="Bitcoin vs US Dollar",
                path="Crypto\\BTCUSDm",
                digits=2,
                point=0.01,
                trade_tick_size=0.01,
                trade_tick_value=0.01,
                trade_tick_value_profit=0.01,
                volume_min=0.001,
                volume_max=20.0,
                volume_step=0.001,
                trade_contract_size=1.0,
                trade_stops_level=50,
                filling_mode=br.SYMBOL_FILLING_IOC,
                trade_mode=br.SYMBOL_TRADE_MODE_FULL,
                visible=True,
                bid=98500.00,
                ask=98520.00,
            )
            self.mock_mt5.symbols["ETHUSD.r"] = SimpleNamespace(
                name="ETHUSD.r",
                description="Ethereum vs US Dollar Raw",
                path="Crypto\\ETHUSD.r",
                digits=2,
                point=0.01,
                trade_tick_size=0.01,
                trade_tick_value=0.01,
                trade_tick_value_profit=0.01,
                volume_min=0.01,
                volume_max=100.0,
                volume_step=0.01,
                trade_contract_size=1.0,
                trade_stops_level=20,
                filling_mode=br.SYMBOL_FILLING_IOC,
                trade_mode=br.SYMBOL_TRADE_MODE_FULL,
                visible=False,
                bid=3420.00,
                ask=3422.50,
            )
            self.mock_mt5.symbols["BTCUSDT"] = SimpleNamespace(
                name="BTCUSDT",
                description="Bitcoin Tether (unapproved)",
                path="Crypto\\BTCUSDT",
                digits=2,
                point=0.01,
                trade_tick_size=0.01,
                volume_min=0.001,
                volume_max=20.0,
                volume_step=0.001,
                trade_contract_size=1.0,
                trade_stops_level=0,
                filling_mode=br.SYMBOL_FILLING_IOC,
                trade_mode=br.SYMBOL_TRADE_MODE_FULL,
                visible=True,
                bid=98510.00,
                ask=98530.00,
            )

            # Universal separator / trailing-dot suffix parser checks
            self.assertEqual(br._canonical_approved_base("BTCUSD"), "BTCUSD")
            self.assertEqual(br._canonical_approved_base("BTCUSDm"), "BTCUSD")
            self.assertEqual(br._canonical_approved_base("BTCUSDc"), "BTCUSD")
            self.assertEqual(br._canonical_approved_base("BTCUSD.r"), "BTCUSD")
            self.assertEqual(br._canonical_approved_base("BTC/USD"), "BTCUSD")
            self.assertEqual(br._canonical_approved_base("BTCUSD."), "BTCUSD")
            self.assertEqual(br._canonical_approved_base("ETHUSD"), "ETHUSD")
            self.assertEqual(br._canonical_approved_base("ETHUSDm"), "ETHUSD")
            self.assertEqual(br._canonical_approved_base("ETHUSDc"), "ETHUSD")
            self.assertEqual(br._canonical_approved_base("ETHUSD.r"), "ETHUSD")
            self.assertEqual(br._canonical_approved_base("ETH/USD"), "ETHUSD")
            # Never substitute Tether crosses
            self.assertIsNone(br._canonical_approved_base("BTCUSDT"))
            self.assertIsNone(br._canonical_approved_base("ETHUSDT"))

            code_s, sym_data = self._req("/api/mt5/symbols?symbols=BTCUSDm,ETHUSDm")
            self.assertEqual(code_s, 200)
            by_sym = {s["symbol"]: s for s in sym_data["symbols"]}
            self.assertIn("BTCUSDm", by_sym)
            self.assertIn("ETHUSD.r", by_sym)
            self.assertEqual(by_sym["BTCUSDm"]["pip_size"], 1.0)
            self.assertEqual(by_sym["BTCUSDm"]["canonical_base"], "BTCUSD")
            self.assertEqual(by_sym["BTCUSDm"]["availability_status"], "AVAILABLE")
            self.assertEqual(by_sym["ETHUSD.r"]["pip_size"], 1.0)
            self.assertEqual(by_sym["ETHUSD.r"]["availability_status"], "AVAILABLE")

            # Micro crypto volume step (0.003 lots) must preserve 3 decimals instead of rounding to 0.00
            self.mock_mt5.order_calc_margin = lambda action, symbol, vol, price: 25.0  # type: ignore[method-assign]
            code_ord, res_ord = self._req(
                "/api/mt5/order",
                method="POST",
                body={
                    "symbol": "BTCUSD",  # resolves canonically to BTCUSDm
                    "side": "BUY",
                    "lots": 0.003,
                    "sl_pips": 50,
                    "tp_pips": 100,
                    "expected_mode": "DEMO",
                    "client_order_id": "btc-micro-003",
                },
            )
            self.assertEqual(code_ord, 200)
            self.assertEqual(res_ord["symbol"], "BTCUSDm")
            self.assertAlmostEqual(res_ord["lots"], 0.003, places=4)
            self.assertAlmostEqual(res_ord["sl"], 98470.00, places=2)
            self.assertAlmostEqual(res_ord["tp"], 98620.00, places=2)

            # Disabled exact match (`BTCUSD` disabled) falls back cleanly to active `BTCUSDm`
            self.mock_mt5.symbols["BTCUSD"] = SimpleNamespace(
                **{**vars(self.mock_mt5.symbols["BTCUSDm"]), "name": "BTCUSD", "trade_mode": br.SYMBOL_TRADE_MODE_DISABLED}
            )
            resolved_name = self.service._resolve_symbol_name("BTCUSD")
            self.assertEqual(resolved_name, "BTCUSDm")

            # symbol_select returning False surfaces explicit SELECT_FAILED diagnostic
            self.mock_mt5.symbols["ETHUSD.r"].visible = False
            self.mock_mt5.symbol_select = (  # type: ignore[method-assign]
                lambda sym, enable: False if sym == "ETHUSD.r" else orig_select(sym, enable)
            )
            code_sel, sel_data = self._req("/api/mt5/symbols?symbols=ETHUSDm")
            self.assertEqual(code_sel, 200)
            eth_entry = [s for s in sel_data["symbols"] if s["symbol"] == "ETHUSD.r"][0]
            self.assertFalse(eth_entry["tradable"])
            self.assertEqual(eth_entry["availability_status"], "SELECT_FAILED")
            self.assertIn("marketwatch", eth_entry["untradable_reason"].lower())

            # When BTCUSD/BTCUSDm are absent and only BTCUSDT exists on MT5, never silently substitute BTCUSDT
            self.mock_mt5.symbols.pop("BTCUSD", None)
            self.mock_mt5.symbols.pop("BTCUSDm", None)
            code_sub, _ = self._req("/api/mt5/candles?symbol=BTCUSDm&timeframe=M15&count=40")
            self.assertEqual(code_sub, 404)
        finally:
            self.mock_mt5.symbols = orig_syms
            self.mock_mt5.symbol_select = orig_select  # type: ignore[method-assign]
            self.mock_mt5.order_calc_margin = orig_calc_margin  # type: ignore[method-assign]
            self.mock_mt5.positions.clear()

    def test_21_hedge_comments_partial_fills_and_multi_position_matching(self) -> None:
        orig_order_send = self.mock_mt5.order_send
        try:
            # 1. Place original BUY position on EURUSDm
            code1, orig_res = self._req(
                "/api/mt5/order",
                method="POST",
                body={
                    "symbol": "EURUSDm",
                    "side": "BUY",
                    "lots": 0.40,
                    "sl_pips": 0,
                    "tp_pips": 0,
                    "expected_mode": "DEMO",
                    "source": "AUTO",
                    "comment": "ExnessMT5Trader-AUTO",
                    "client_order_id": "hedge-orig-1",
                },
            )
            self.assertEqual(code1, 200)
            orig_ticket = orig_res["position_ticket"]

            # 2. Submit opposite SELL hedge with linked comment & simulate TRADE_RETCODE_DONE_PARTIAL (0.15 of 0.20 filled)
            hedge_comment = f"MT5Trader-HEDGE-{orig_ticket}"

            def partial_fill_order_send(request: Dict[str, Any]) -> Any:
                res = orig_order_send(request)
                if request.get("action") == br.TRADE_ACTION_DEAL and "position" not in request:
                    for pos in self.mock_mt5.positions:
                        if pos.ticket == res.order:
                            pos.volume = 0.15
                            break
                    res.retcode = br.TRADE_RETCODE_DONE_PARTIAL
                    res.comment = "Partial hedge fill"
                return res

            self.mock_mt5.order_send = partial_fill_order_send  # type: ignore[method-assign]
            code2, hedge_res = self._req(
                "/api/mt5/order",
                method="POST",
                body={
                    "symbol": "EURUSDm",
                    "side": "SELL",
                    "lots": 0.20,
                    "sl_pips": 0,
                    "tp_pips": 0,
                    "expected_mode": "DEMO",
                    "source": "AUTO",
                    "comment": hedge_comment,
                    "client_order_id": "hedge-leg-1",
                },
            )
            self.assertEqual(code2, 200)
            self.assertNotEqual(hedge_res["position_ticket"], orig_ticket)
            self.assertAlmostEqual(hedge_res["requested_lots"], 0.20, places=2)
            self.assertAlmostEqual(hedge_res["lots"], 0.15, places=2)
            self.assertTrue(hedge_res["partial_fill"])
            self.assertEqual(hedge_res["position_comment"], hedge_comment[:31])

            # 3. Verify GET /api/mt5/positions includes server_time and preserves exact comments on both legs
            code3, pos_data = self._req("/api/mt5/positions")
            self.assertEqual(code3, 200)
            self.assertIn("server_time", pos_data)
            by_ticket = {p["ticket"]: p for p in pos_data["positions"]}
            self.assertEqual(by_ticket[orig_ticket]["comment"], "ExnessMT5Trader-AUTO")
            self.assertEqual(by_ticket[hedge_res["position_ticket"]]["comment"], hedge_comment[:31])
        finally:
            self.mock_mt5.order_send = orig_order_send  # type: ignore[method-assign]
            self.mock_mt5.positions.clear()

    def test_22_opposite_direction_hedge_and_recovery_enforcement(self) -> None:
        orig_order_send = self.mock_mt5.order_send
        try:
            # 1. Verify Original BUY -> Hedge SELL & Recovery 5x SELL across EURUSDm and XAUUSDm
            for idx, (sym, lots) in enumerate([("EURUSDm", 0.20), ("XAUUSDm", 0.10)], start=1):
                code_orig, orig_res = self._req(
                    "/api/mt5/order",
                    method="POST",
                    body={
                        "symbol": sym,
                        "side": "BUY",
                        "lots": lots,
                        "sl_pips": 0,
                        "tp_pips": 0,
                        "expected_mode": "DEMO",
                        "source": "AUTO",
                        "comment": "ExnessMT5Trader-AUTO",
                        "client_order_id": f"reg-orig-buy-{idx}",
                    },
                )
                self.assertEqual(code_orig, 200)
                self.assertEqual(orig_res["side"], "BUY")
                self.assertEqual(orig_res["order_type"], br.ORDER_TYPE_BUY)
                self.assertEqual(orig_res["position_type"], br.POSITION_TYPE_BUY)
                orig_ticket = orig_res["position_ticket"]

                # Reject same-direction hedge (BUY against BUY) BEFORE mt5.order_send
                pre_sent_count = len(self.mock_mt5.sent_requests)
                bad_hedge_code, bad_hedge = self._req(
                    "/api/mt5/order",
                    method="POST",
                    body={
                        "symbol": sym,
                        "side": "BUY",
                        "lots": 0.10,
                        "sl_pips": 0,
                        "tp_pips": 0,
                        "expected_mode": "DEMO",
                        "source": "AUTO",
                        "comment": f"MT5Trader-HEDGE-{orig_ticket}",
                        "original_ticket": orig_ticket,
                        "opposite_of_side": "BUY",
                        "client_order_id": f"reg-bad-hedge-buy-{idx}",
                    },
                )
                self.assertEqual(bad_hedge_code, 400)
                self.assertIn("direction", bad_hedge["error"].lower())
                self.assertEqual(len(self.mock_mt5.sent_requests), pre_sent_count)

                # Valid opposite SELL hedge submits ORDER_TYPE_SELL (1) and creates SELL position
                ok_hedge_code, ok_hedge = self._req(
                    "/api/mt5/order",
                    method="POST",
                    body={
                        "symbol": sym,
                        "side": "SELL",
                        "lots": 0.10,
                        "sl_pips": 0,
                        "tp_pips": 0,
                        "expected_mode": "DEMO",
                        "source": "AUTO",
                        "comment": f"MT5Trader-HEDGE-{orig_ticket}",
                        "original_ticket": orig_ticket,
                        "opposite_of_side": "BUY",
                        "client_order_id": f"reg-ok-hedge-sell-{idx}",
                    },
                )
                self.assertEqual(ok_hedge_code, 200)
                self.assertEqual(ok_hedge["side"], "SELL")
                self.assertEqual(ok_hedge["order_type"], br.ORDER_TYPE_SELL)
                self.assertEqual(ok_hedge["position_type"], br.POSITION_TYPE_SELL)
                self.assertEqual(self.mock_mt5.sent_requests[-1]["type"], br.ORDER_TYPE_SELL)

                # Reject same-direction recovery (BUY against BUY) via comment tag alone too
                pre_rec_count = len(self.mock_mt5.sent_requests)
                bad_rec_code, bad_rec = self._req(
                    "/api/mt5/order",
                    method="POST",
                    body={
                        "symbol": sym,
                        "side": "BUY",
                        "lots": lots,
                        "sl_pips": 0,
                        "tp_pips": 0,
                        "expected_mode": "DEMO",
                        "source": "AUTO",
                        "comment": f"MT5-REC-{orig_ticket}-B1",
                        "client_order_id": f"reg-bad-rec-buy-{idx}",
                    },
                )
                self.assertEqual(bad_rec_code, 400)
                self.assertIn("direction", bad_rec["error"].lower())
                self.assertEqual(len(self.mock_mt5.sent_requests), pre_rec_count)

                # Valid Automatic Recovery batch of 5 opposite SELL trades submits ORDER_TYPE_SELL (1)
                for leg in range(1, 6):
                    ok_rec_code, ok_rec = self._req(
                        "/api/mt5/order",
                        method="POST",
                        body={
                            "symbol": sym,
                            "side": "SELL",
                            "lots": lots,
                            "sl_pips": 0,
                            "tp_pips": 0,
                            "expected_mode": "DEMO",
                            "source": "AUTO",
                            "comment": f"MT5-REC-{orig_ticket}-B1",
                            "original_ticket": orig_ticket,
                            "opposite_of_side": "BUY",
                            "client_order_id": f"reg-ok-rec-sell-{idx}-{leg}",
                        },
                    )
                    self.assertEqual(ok_rec_code, 200)
                    self.assertEqual(ok_rec["side"], "SELL")
                    self.assertEqual(ok_rec["order_type"], br.ORDER_TYPE_SELL)
                    self.assertEqual(ok_rec["position_type"], br.POSITION_TYPE_SELL)
                    self.assertEqual(self.mock_mt5.sent_requests[-1]["type"], br.ORDER_TYPE_SELL)

            # 2. Verify Original SELL -> Hedge BUY & Recovery 5x BUY across EURUSDm and XAUUSDm
            self.mock_mt5.positions.clear()
            for idx, (sym, lots) in enumerate([("EURUSDm", 0.20), ("XAUUSDm", 0.10)], start=1):
                code_orig, orig_res = self._req(
                    "/api/mt5/order",
                    method="POST",
                    body={
                        "symbol": sym,
                        "side": "SELL",
                        "lots": lots,
                        "sl_pips": 0,
                        "tp_pips": 0,
                        "expected_mode": "DEMO",
                        "source": "AUTO",
                        "comment": "ExnessMT5Trader-AUTO",
                        "client_order_id": f"reg-orig-sell-{idx}",
                    },
                )
                self.assertEqual(code_orig, 200)
                self.assertEqual(orig_res["side"], "SELL")
                self.assertEqual(orig_res["order_type"], br.ORDER_TYPE_SELL)
                self.assertEqual(orig_res["position_type"], br.POSITION_TYPE_SELL)
                orig_ticket = orig_res["position_ticket"]

                # Reject same-direction SELL against SELL
                bad_code, _ = self._req(
                    "/api/mt5/order",
                    method="POST",
                    body={
                        "symbol": sym,
                        "side": "SELL",
                        "lots": 0.10,
                        "sl_pips": 0,
                        "tp_pips": 0,
                        "expected_mode": "DEMO",
                        "source": "AUTO",
                        "comment": f"MT5Trader-HEDGE-{orig_ticket}",
                        "original_ticket": orig_ticket,
                        "opposite_of_side": "SELL",
                        "client_order_id": f"reg-bad-hedge-sell-{idx}",
                    },
                )
                self.assertEqual(bad_code, 400)

                # Valid opposite BUY hedge & 5x BUY recovery legs submit ORDER_TYPE_BUY (0)
                ok_hedge_code, ok_hedge = self._req(
                    "/api/mt5/order",
                    method="POST",
                    body={
                        "symbol": sym,
                        "side": "BUY",
                        "lots": 0.10,
                        "sl_pips": 0,
                        "tp_pips": 0,
                        "expected_mode": "DEMO",
                        "source": "AUTO",
                        "comment": f"MT5Trader-HEDGE-{orig_ticket}",
                        "original_ticket": orig_ticket,
                        "opposite_of_side": "SELL",
                        "client_order_id": f"reg-ok-hedge-buy-{idx}",
                    },
                )
                self.assertEqual(ok_hedge_code, 200)
                self.assertEqual(ok_hedge["side"], "BUY")
                self.assertEqual(ok_hedge["order_type"], br.ORDER_TYPE_BUY)
                self.assertEqual(ok_hedge["position_type"], br.POSITION_TYPE_BUY)
                self.assertEqual(self.mock_mt5.sent_requests[-1]["type"], br.ORDER_TYPE_BUY)

                for leg in range(1, 6):
                    ok_rec_code, ok_rec = self._req(
                        "/api/mt5/order",
                        method="POST",
                        body={
                            "symbol": sym,
                            "side": "BUY",
                            "lots": lots,
                            "sl_pips": 0,
                            "tp_pips": 0,
                            "expected_mode": "DEMO",
                            "source": "AUTO",
                            "comment": f"MT5-REC-{orig_ticket}-B1",
                            "original_ticket": orig_ticket,
                            "opposite_of_side": "SELL",
                            "client_order_id": f"reg-ok-rec-buy-{idx}-{leg}",
                        },
                    )
                    self.assertEqual(ok_rec_code, 200)
                    self.assertEqual(ok_rec["side"], "BUY")
                    self.assertEqual(ok_rec["order_type"], br.ORDER_TYPE_BUY)
                    self.assertEqual(ok_rec["position_type"], br.POSITION_TYPE_BUY)
                    self.assertEqual(self.mock_mt5.sent_requests[-1]["type"], br.ORDER_TYPE_BUY)

            # 3. Verify Pass 4 position verification NEVER grabs a pre-existing same-volume BUY position
            self.mock_mt5.positions.clear()
            _, pre_buy = self._req(
                "/api/mt5/order",
                method="POST",
                body={
                    "symbol": "EURUSDm",
                    "side": "BUY",
                    "lots": 0.10,
                    "sl_pips": 0,
                    "tp_pips": 0,
                    "expected_mode": "DEMO",
                    "source": "AUTO",
                    "comment": "ExnessMT5Trader-AUTO",
                    "client_order_id": "pass4-orig-buy",
                },
            )
            pre_buy_ticket = pre_buy["position_ticket"]

            def no_ticket_wrong_type_order_send(request: Dict[str, Any]) -> Any:
                # Broker returns DONE with ticket=0 and only the pre-existing BUY exists (no SELL opened)
                self.mock_mt5.sent_requests.append(dict(request))
                return SimpleNamespace(
                    retcode=br.TRADE_RETCODE_DONE,
                    comment="Simulated async mismatch",
                    order=0,
                    deal=0,
                    price=request["price"],
                )

            self.mock_mt5.order_send = no_ticket_wrong_type_order_send  # type: ignore[method-assign]
            mismatch_code, mismatch_body = self._req(
                "/api/mt5/order",
                method="POST",
                body={
                    "symbol": "EURUSDm",
                    "side": "SELL",
                    "lots": 0.10,
                    "sl_pips": 0,
                    "tp_pips": 0,
                    "expected_mode": "DEMO",
                    "source": "AUTO",
                    "comment": f"MT5Trader-HEDGE-{pre_buy_ticket}",
                    "original_ticket": pre_buy_ticket,
                    "opposite_of_side": "BUY",
                    "client_order_id": "pass4-reject-mismatch",
                },
            )
            self.assertEqual(mismatch_code, 502)
            self.assertIn("verified", mismatch_body["error"].lower())

            # 4. /api/mt5/positions exposes ticket, type, and comment without requiring Magic Numbers
            code_p, pos_resp = self._req("/api/mt5/positions")
            self.assertEqual(code_p, 200)
            self.assertGreaterEqual(len(pos_resp["positions"]), 1)
            first_pos = pos_resp["positions"][0]
            self.assertEqual(first_pos["ticket"], pre_buy_ticket)
            self.assertEqual(first_pos["type"], "BUY")
            self.assertEqual(first_pos["comment"], "ExnessMT5Trader-AUTO")
            self.assertNotIn("magic", first_pos)
        finally:
            self.mock_mt5.order_send = orig_order_send  # type: ignore[method-assign]
            self.mock_mt5.positions.clear()


if __name__ == "__main__":
    unittest.main()
