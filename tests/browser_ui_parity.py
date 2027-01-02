#!/usr/bin/env python3
"""
Real Chromium UI Parity, Zero-404 Asset Loading & Optimization Unit Tests
(Tablet 1024x768 @2x touch emulation).
Compares original monolithic `upstream/main:index.html` vs the modular workspace.

Run: python3 tests/browser_ui_parity.py
"""
import http.server
import socketserver
import subprocess
import threading
import unittest
from pathlib import Path
from playwright.sync_api import sync_playwright

REPO_ROOT = Path(__file__).resolve().parent.parent


def get_baseline_html():
    for ref in ("upstream/main", "main"):
        try:
            raw = subprocess.check_output(
                ["git", "show", f"{ref}:index.html"],
                cwd=str(REPO_ROOT),
                stderr=subprocess.DEVNULL,
            )
            if b"FS.ASSETS" in raw:
                return raw
        except subprocess.CalledProcessError:
            continue
    raise RuntimeError("No monolithic baseline ref (upstream/main or main) found")


class ThreadedHTTPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True


SEED_INIT_SCRIPT = r"""
(() => {
  window.__acCreated = 0;
  const OrigAC = window.AudioContext || window.webkitAudioContext;
  if (OrigAC) {
    const WrappedAC = function(...args) {
      window.__acCreated++;
      return new OrigAC(...args);
    };
    WrappedAC.prototype = OrigAC.prototype;
    window.AudioContext = WrappedAC;
    if (window.webkitAudioContext) window.webkitAudioContext = WrappedAC;
  }
  const params = new URLSearchParams(location.search);
  if (params.has('seed')) {
    let a = (parseInt(params.get('seed'), 10) || 42) >>> 0;
    Math.random = function() {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
})();
"""


class BrowserUIParityTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.baseline_bytes = get_baseline_html()

        class DualHandler(http.server.SimpleHTTPRequestHandler):
            def __init__(self, *args, **kwargs):
                super().__init__(*args, directory=str(REPO_ROOT), **kwargs)

            def log_message(self, format, *args):
                pass

            def do_GET(self):
                if self.path.split("?", 1)[0] == "/__baseline.html":
                    self.send_response(200)
                    self.send_header("Content-Type", "text/html; charset=utf-8")
                    self.send_header("Content-Length", str(len(cls.baseline_bytes)))
                    self.end_headers()
                    self.wfile.write(cls.baseline_bytes)
                    return
                super().do_GET()

        cls.server = ThreadedHTTPServer(("127.0.0.1", 0), DualHandler)
        cls.port = cls.server.server_address[1]
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.base_url = f"http://127.0.0.1:{cls.port}"

        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(headless=True)

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.server.shutdown()
        cls.server.server_close()

    def new_tablet_page(self, path_url, seed=None):
        ctx = self.browser.new_context(
            viewport={"width": 1024, "height": 768},
            has_touch=True,
            is_mobile=False,
            device_scale_factor=2,
            user_agent="Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
        )
        ctx.add_init_script(SEED_INIT_SCRIPT)
        page = ctx.new_page()
        errors = []
        failed_http = []
        page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
        page.on("console", lambda m: errors.append(f"console.{m.type}: {m.text}") if m.type == "error" else None)
        page.on(
            "response",
            lambda r: failed_http.append(f"{r.status} {r.url}") if r.status >= 400 and "favicon.ico" not in r.url else None,
        )
        full_url = f"{self.base_url}/{path_url}" + (f"?seed={seed}" if seed is not None else "")
        page.goto(full_url, wait_until="load")
        page.wait_for_selector("#btn-start", state="visible")
        return ctx, page, errors, failed_http

    def test_01_modular_menu_modals_zero_404_and_audio_lifecycle(self):
        ctx, page, errors, failed_http = self.new_tablet_page("index.html")
        try:
            # Verify modular files loaded cleanly (no in-memory FS.ASSETS blob, no extra eco button)
            self.assertEqual(page.locator("#btn-eco").count(), 0)
            self.assertTrue(page.evaluate("window.FS && !window.FS.SINGLE && !window.FS.ASSETS"))

            # Wait briefly for deferred idle preload & check zero 404s across all assets
            page.wait_for_timeout(900)

            # BGM lazy load & zero eager AudioContext
            bgm_info = page.evaluate(
                "(() => { const a = document.getElementById('bgm'); return { preload: a.getAttribute('preload'), src: a.getAttribute('src') || '', paused: a.paused, ac: window.__acCreated }; })()"
            )
            self.assertEqual(bgm_info["preload"], "none")
            self.assertEqual(bgm_info["src"], "")
            self.assertTrue(bgm_info["paused"])
            self.assertEqual(bgm_info["ac"], 0)

            # Rules modal opens & closes cleanly
            page.locator("#btn-rules").click()
            page.wait_for_selector("#modal:not(.hidden)")
            page.locator("#modal .btn").first.click()
            page.wait_for_selector("#modal.hidden", state="attached")

            # Guide modal opens & closes cleanly
            page.locator("#btn-guide").click()
            page.wait_for_selector("#guide:not(.hidden)")
            page.locator("#guide .gclose").click()

            # Cardlist modal opens & closes cleanly
            page.locator("#btn-cards").click()
            page.wait_for_selector("#cardlist:not(.hidden)")
            page.locator("#cardlist .cl-close").click()

            self.assertEqual(failed_http, [], f"HTTP 4xx/5xx failures in modular app: {failed_http}")
            self.assertEqual(errors, [], f"Unexpected console/page errors: {errors}")
        finally:
            ctx.close()

    def test_02_coordinate_and_dom_state_parity_vs_monolith(self):
        def run_ui_session(path_url):
            ctx, page, errors, failed_http = self.new_tablet_page(path_url, seed=2026)
            try:
                page.evaluate("""() => {
                  FS.UI.fx = 0.05;
                  FS.UI.speed = 0.05;
                  const s = JSON.parse(localStorage.getItem('fs-html-settings') || '{}');
                  s.mute = true; s.voice = 0; s.players = 5; s.roles = 1; s.markers = 1; s.agents = 1; s.start = 'human';
                  localStorage.setItem('fs-html-settings', JSON.stringify(s));
                }""")
                page.reload(wait_until="load")
                page.evaluate("() => { FS.UI.fx = 0.05; FS.UI.speed = 0.05; }")

                snap = page.evaluate("""async () => {
                  const g = new FS.Game({ players: 5, markers: true, roles: false, agents: false, humanSeat: 0, startSeat: 0, maxTurns: 4, strict: true });
                  g.setup();
                  g.players.forEach(p => { p.ctrl = FS.AI.controller; p.aiLevel = 'normal'; });
                  FS.AI.attach(g);
                  FS.Main.game = g;
                  FS.Main.show('game');
                  FS.UI.init(g, { humanSeat: 0 });
                  await g.start();
                  await new Promise(r => setTimeout(r, 220));

                  const rectOf = el => {
                    const r = el.getBoundingClientRect();
                    return { x: +r.x.toFixed(2), y: +r.y.toFixed(2), w: +r.width.toFixed(2), h: +r.height.toFixed(2) };
                  };
                  const frames = g.players.map(p => {
                    const f = FS.UI.frames[p.seat];
                    return {
                      seat: p.seat,
                      name: f.querySelector('.nm').textContent,
                      hand: f.querySelector('.st.hand b').textContent,
                      r: f.querySelector('.st.r b').textContent,
                      b: f.querySelector('.st.b b').textContent,
                      k: f.querySelector('.st.k b').textContent,
                      chipIds: Array.from(f.querySelectorAll('.chip[data-cid]')).map(c => c.dataset.cid),
                      rect: rectOf(f)
                    };
                  });
                  const handCards = Array.from(document.querySelectorAll('#hand .card')).map(c => ({
                    cid: c.dataset.cid,
                    rect: rectOf(c)
                  }));

                  g.transit = { card: g.deck[0] || FS.Cards[0], mode: 'mi', sender: 0, holder: 0, faceUp: false, seen: new Set(), known: {} };
                  const transitRects = [];
                  for (let s = 0; s < g.players.length; s++) {
                    FS.UI.refreshTransit(s);
                    const tr = document.getElementById('transit');
                    tr.style.transition = 'none';
                    void tr.offsetWidth;
                    transitRects.push({ seat: s, rect: rectOf(tr) });
                  }
                  FS.UI.removeTransit();

                  await FS.UI.flyGroup({ x: 300, y: 300 }, { x: 700, y: 400 }, 5, null, { ms: 20 });
                  await FS.UI.flyBacks(0, 1, 2);
                  FS.UI.skillPop(1, 'suanji');

                  return {
                    frames,
                    handCards,
                    transitRects,
                    deckText: document.getElementById('deckinfo').textContent.trim(),
                    phaseText: document.getElementById('phases').textContent.trim(),
                    logTexts: Array.from(document.getElementById('log').children).map(e => e.textContent.trim()),
                    acCreated: window.__acCreated
                  };
                }""")
                self.assertEqual(failed_http, [], f"HTTP errors in {path_url}: {failed_http}")
                self.assertEqual(errors, [], f"Console errors in {path_url}: {errors}")
                return snap
            finally:
                ctx.close()

        orig = run_ui_session("__baseline.html")
        mod = run_ui_session("index.html")

        self.assertEqual(mod["deckText"], orig["deckText"])
        self.assertEqual(mod["phaseText"], orig["phaseText"])
        self.assertEqual(mod["logTexts"], orig["logTexts"])
        self.assertEqual(len(mod["frames"]), len(orig["frames"]))
        for f_mod, f_orig in zip(mod["frames"], orig["frames"]):
            for k in ("seat", "name", "hand", "r", "b", "k", "chipIds"):
                self.assertEqual(f_mod[k], f_orig[k], f"Frame field {k} mismatch at seat {f_orig['seat']}")
            for axis in ("x", "y", "w", "h"):
                self.assertAlmostEqual(f_mod["rect"][axis], f_orig["rect"][axis], delta=0.5, msg=f"Frame rect {axis} mismatch")

        self.assertEqual([c["cid"] for c in mod["handCards"]], [c["cid"] for c in orig["handCards"]])
        for c_mod, c_orig in zip(mod["handCards"], orig["handCards"]):
            for axis in ("x", "y", "w", "h"):
                self.assertAlmostEqual(c_mod["rect"][axis], c_orig["rect"][axis], delta=0.5, msg=f"Hand card rect {axis} mismatch")

        for t_mod, t_orig in zip(mod["transitRects"], orig["transitRects"]):
            for axis in ("x", "y", "w", "h"):
                self.assertAlmostEqual(t_mod["rect"][axis], t_orig["rect"][axis], delta=0.5, msg=f"#transit rect {axis} mismatch at seat {t_orig['seat']}")

        self.assertEqual(mod["acCreated"], 0, "Modular build must not eagerly create AudioContext")

    def test_03_zero_infinite_animations_and_background_pause(self):
        ctx, page, errors, failed_http = self.new_tablet_page("index.html", seed=99)
        try:
            res = page.evaluate("""() => {
              const g = new FS.Game({ players: 5, markers: true, roles: true, agents: true, humanSeat: 0, startSeat: 0 });
              g.setup();
              FS.Main.game = g;
              FS.Main.show('game');
              FS.UI.init(g, { humanSeat: 0 });
              const blacks = FS.Cards.filter(c => c.color === 'black');
              g.players[0].intel.push(blacks[0], blacks[1]);
              g.players[1].intel.push(blacks[2], blacks[3]);
              FS.UI.tgt = { seats: [1, 2], cb() {} };
              FS.UI.renderAll();

              const infCount = document.getAnimations().filter(a => {
                const t = a.effect && a.effect.getComputedTiming && a.effect.getComputedTiming();
                return t && t.iterations === Infinity;
              }).length;

              Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
              document.dispatchEvent(new Event('visibilitychange'));
              const bgPaused = document.documentElement.classList.contains('bg-paused');
              const animPlayState = getComputedStyle(document.querySelector('.st.k.warn')).animationPlayState;

              Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
              document.dispatchEvent(new Event('visibilitychange'));
              const bgResumed = !document.documentElement.classList.contains('bg-paused');

              return { infCount, bgPaused, animPlayState, bgResumed };
            }""")
            self.assertEqual(res["infCount"], 0)
            self.assertTrue(res["bgPaused"])
            self.assertEqual(res["animPlayState"], "paused")
            self.assertTrue(res["bgResumed"])
            self.assertEqual(failed_http, [])
            self.assertEqual(errors, [])
        finally:
            ctx.close()

    def test_04_tutorial_spotlight_caching_eliminates_idle_svg_rebuilds(self):
        def measure_tut_mutations(path_url):
            ctx, page, errors, failed_http = self.new_tablet_page(path_url, seed=7)
            try:
                page.evaluate("() => { FS.UI.fx = 0.2; FS.Tut.start('b-table'); }")
                page.wait_for_selector("#tutbox:not(.hidden)")
                page.wait_for_timeout(350)
                mutations = page.evaluate("""() => new Promise(resolve => {
                  const dim = document.getElementById('tutdim');
                  let count = 0;
                  const obs = new MutationObserver(ms => { count += ms.length; });
                  obs.observe(dim, { childList: true, subtree: true, attributes: true });
                  setTimeout(() => { obs.disconnect(); resolve(count); }, 1600);
                })""")
                self.assertEqual(failed_http, [], f"HTTP errors in {path_url}: {failed_http}")
                self.assertEqual(errors, [], f"Errors in {path_url} tutorial: {errors}")
                return mutations
            finally:
                ctx.close()

        orig_muts = measure_tut_mutations("__baseline.html")
        mod_muts = measure_tut_mutations("index.html")
        self.assertGreater(orig_muts, 10)
        self.assertEqual(mod_muts, 0)

    def test_05_hand_dom_reuse_lazy_tutorial_and_pwa(self):
        ctx, page, errors, failed_http = self.new_tablet_page("index.html", seed=123)
        try:
            # 1. Tutorial bundle is lazy-loaded (not parsed eagerly on menu open)
            lazy_before = page.evaluate("Boolean(window.FS && FS.Tut && FS.Tut._lazy)")
            self.assertTrue(lazy_before, "Tutorial bundle should be lazy-loaded before first use")

            # Clicking cardlist button lazy-loads tutorial-lessons.js + tutorial.js cleanly
            page.locator("#btn-cards").click()
            page.wait_for_selector("#cardlist:not(.hidden)")
            lazy_after = page.evaluate("({ lazy: Boolean(FS.Tut._lazy), lessons: (FS.Tut.lessons || []).length })")
            self.assertFalse(lazy_after["lazy"])
            self.assertGreater(lazy_after["lessons"], 10)
            page.locator("#cardlist .cl-close").click()

            # 2. Hand DOM reuse + delegated click handler + dirty-checked layoutSeats + no Image retention
            res = page.evaluate("""() => {
              const g = new FS.Game({ players: 5, markers: true, roles: true, agents: true, humanSeat: 0, startSeat: 0 });
              g.setup();
              FS.Main.game = g;
              FS.Main.show('game');
              FS.UI.init(g, { humanSeat: 0 });
              g.players[0].hand.push(g.deck.pop(), g.deck.pop(), g.deck.pop());

              const clicked = [];
              FS.UI.handState = { enabled: () => true, sel: [], click: c => clicked.push('s1:' + c.id) };
              FS.UI.renderHand();
              const firstNodes = Array.from(document.querySelectorAll('#hand .card'));
              const firstId = g.players[0].hand[0].id;

              // Update handState selection & click handler: DOM nodes must be reused (same object identity)
              FS.UI.handState = { enabled: () => true, sel: [firstId], click: c => clicked.push('s2:' + c.id) };
              FS.UI.renderHand();
              const secondNodes = Array.from(document.querySelectorAll('#hand .card'));
              const reusedAll = firstNodes.length === secondNodes.length && firstNodes.every((n, i) => n === secondNodes[i]);
              const hasSel = secondNodes[0].classList.contains('sel');
              secondNodes[0].click();

              // layoutSeats without dirty flag must skip redundant work & not bump _layoutGen
              const genBefore = FS.UI._layoutGen;
              FS.UI.layoutSeats();
              const genAfter = FS.UI._layoutGen;

              return {
                reusedAll,
                hasSel,
                clicked,
                firstId,
                layoutSkipped: genBefore === genAfter,
                noPreloadRetention: FS.UI._preload === undefined,
                staticRectCached: Boolean(FS.UI.frames[1]._staticRect)
              };
            }""")
            self.assertTrue(res["reusedAll"], "Hand card DOM nodes must be reused across selection/state updates")
            self.assertTrue(res["hasSel"], "Selected class must update on reused hand card")
            self.assertEqual(res["clicked"], [f"s2:{res['firstId']}"], "Delegated click must invoke latest handState.click")
            self.assertTrue(res["layoutSkipped"], "layoutSeats() must skip redundant work when not dirty")
            self.assertTrue(res["noPreloadRetention"], "UI._preload strong Image array must not be retained")
            self.assertTrue(res["staticRectCached"], "Stationary player frames must use cached static rects")

            # 3. PWA manifest.json & Service Worker registration
            pwa = page.evaluate("""async () => {
              const mRes = await fetch('manifest.json');
              const manifest = await mRes.json();
              const reg = navigator.serviceWorker ? await navigator.serviceWorker.getRegistration() : null;
              return { status: mRes.status, name: manifest.name, display: manifest.display, hasSw: Boolean(reg) };
            }""")
            self.assertEqual(pwa["status"], 200)
            self.assertEqual(pwa["display"], "standalone")
            self.assertTrue(pwa["hasSw"], "Service Worker sw.js should register on localhost")

            self.assertEqual(failed_http, [], f"HTTP errors: {failed_http}")
            self.assertEqual(errors, [], f"Console/page errors: {errors}")
        finally:
            ctx.close()

    def test_06_stacking_order_lines_never_cover_prompt_played_or_frames(self):
        def check_stacking(path_url):
            ctx, page, errors, failed_http = self.new_tablet_page(path_url, seed=77)
            try:
                res = page.evaluate("""() => {
                  const g = new FS.Game({ players: 5, markers: true, roles: true, agents: true, humanSeat: 0, startSeat: 0 });
                  g.setup();
                  FS.Main.game = g;
                  FS.Main.show('game');
                  FS.UI.init(g, { humanSeat: 0 });

                  // Reproduce arrows crossing over #toast, #played, and #prompt
                  FS.UI.addPlayedCards([FS.Cards[0]], '灰狼 → 你', false);
                  FS.UI.prompt('試探：依身分棄一張手牌。請選 1 張手牌棄掉（已選 0 張）', true);
                  const toast = document.getElementById('toast');
                  toast.innerHTML = '<div class="tl">秘密下達　灰狼 對 黑貓 喊「日落」</div><div class="sub">黑貓 必須照暗號傳出情報</div>';
                  toast.classList.remove('hidden');
                  FS.UI.drawLine('test1', 2, 0, '試探', '#e9f1ff');
                  FS.UI.drawLine('test2', 2, 3, '秘密下達', '#9fb0ba');

                  // Enable pointer-events on #lines so elementsFromPoint reflects true paint stacking order
                  const lines = document.getElementById('lines');
                  lines.style.pointerEvents = 'auto';
                  lines.querySelectorAll('*').forEach(n => n.style.pointerEvents = 'auto');

                  const tableContain = getComputedStyle(document.getElementById('table')).contain;
                  const topAt = (el) => {
                    const r = el.getBoundingClientRect();
                    const stack = document.elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2);
                    const linesIdx = stack.findIndex(n => n.id === 'lines' || (n.closest && n.closest('#lines')));
                    const elIdx = stack.findIndex(n => n === el || el.contains(n));
                    return { elIdx, linesIdx, aboveLines: elIdx !== -1 && linesIdx !== -1 && elIdx < linesIdx };
                  };
                  return {
                    tableContain,
                    toast: topAt(toast),
                    prompt: topAt(document.getElementById('prompt')),
                    played: topAt(document.getElementById('played')),
                    frame2: topAt(FS.UI.frames[2]),
                  };
                }""")
                self.assertEqual(failed_http, [], f"HTTP errors in {path_url}: {failed_http}")
                self.assertEqual(errors, [], f"Console errors in {path_url}: {errors}")
                return res
            finally:
                ctx.close()

        orig = check_stacking("__baseline.html")
        mod = check_stacking("index.html")
        self.assertEqual(mod["tableContain"], "none", f"#table must have contain: none (got {mod['tableContain']})")
        for key in ("toast", "prompt", "played", "frame2"):
            self.assertTrue(orig[key]["aboveLines"], f"Expected baseline #{key} strictly above #lines (got {orig[key]})")
            self.assertTrue(mod[key]["aboveLines"], f"Regression: #{key} must render strictly above #lines (got {mod[key]})")

    def test_07_smooth_concrete_gpu_animations(self):
        ctx, page, errors, failed_http = self.new_tablet_page("index.html", seed=55)
        try:
            res = page.evaluate(r"""async () => {
              // 1. Verify zero CSS custom-property var() inside @keyframes transform rules (WebKit drops GPU acceleration on var() keyframes)
              const badKeyframes = [];
              for (const sheet of Array.from(document.styleSheets)) {
                let rules;
                try { rules = Array.from(sheet.cssRules || []); } catch { continue; }
                for (const r of rules) {
                  if (r.type === CSSRule.KEYFRAMES_RULE) {
                    const txt = r.cssText || '';
                    if (/transform\s*:[^;]*var\(/.test(txt)) badKeyframes.push(r.name);
                  }
                }
              }

              // 2. Verify #fx .recv-big glides smoothly mid-flight (does NOT teleport to destination)
              const g = new FS.Game({ players: 5, markers: true, roles: false, agents: false, humanSeat: 0, startSeat: 0 });
              g.setup();
              FS.Main.game = g;
              FS.Main.show('game');
              FS.UI.init(g, { humanSeat: 0 });
              FS.UI.fx = 1;

              const recvPromise = FS.UI.ev.receive({ seat: 2, card: FS.Cards[0], ctx: {} }, g);
              await new Promise(r => setTimeout(r, 80));
              const big = document.querySelector('#fx .recv-big');
              const startRect = big.getBoundingClientRect();
              const targetRect = FS.UI.frames[2].querySelector('.stats').getBoundingClientRect();

              // Wait until 1.4s dwell finishes + ~160ms into the 340ms flight
              await new Promise(r => setTimeout(r, 1480));
              const midRect = big.getBoundingClientRect();
              await recvPromise;

              const startCx = startRect.left + startRect.width / 2;
              const startCy = startRect.top + startRect.height / 2;
              const midCx = midRect.left + midRect.width / 2;
              const midCy = midRect.top + midRect.height / 2;
              const tgtCx = targetRect.left + targetRect.width / 2;
              const tgtCy = targetRect.top + targetRect.height / 2;
              const totalDist = Math.hypot(tgtCx - startCx, tgtCy - startCy);
              const movedDist = Math.hypot(midCx - startCx, midCy - startCy);
              const remDist = Math.hypot(tgtCx - midCx, tgtCy - midCy);

              return { badKeyframes, totalDist, movedDist, remDist };
            }""")
            self.assertEqual(res["badKeyframes"], [], f"CSS var() in @keyframes breaks Safari GPU compositing: {res['badKeyframes']}")
            self.assertGreater(res["totalDist"], 50, "Expected non-trivial flight distance for recv-big")
            self.assertGreater(res["movedDist"], 5, f"recv-big should be in motion mid-flight: {res}")
            self.assertGreater(res["remDist"], 5, f"recv-big must glide smoothly instead of teleporting to target: {res}")
            self.assertEqual(failed_http, [])
            self.assertEqual(errors, [])
        finally:
            ctx.close()

    def test_08_match_history_replay_and_prompt_export(self):
        ctx, page, errors, failed_http = self.new_tablet_page("index.html", seed=99)
        try:
            # 1. Verify #btn-history exists in menu without overflowing #menu-panel and history UI is lazy (not loaded on boot)
            boot = page.evaluate("""() => {
              const panel = document.getElementById('menu-panel').getBoundingClientRect();
              const btn = document.getElementById('btn-history').getBoundingClientRect();
              return {
                lazyBeforeClick: !FS.HistoryView && !FS.PromptExport,
                fitsPanel: btn.left >= panel.left - 2 && btn.right <= panel.right + 2 && btn.width > 60
              };
            }""")
            self.assertTrue(boot["lazyBeforeClick"], "history-view.js and prompt-export.js should stay lazy on boot")
            self.assertTrue(boot["fitsPanel"], f"#btn-history must fit cleanly inside #menu-panel: {boot}")

            # 2. Play a full 5-player roles+agents match with FS.Recorder saving into real IndexedDB
            match_id = page.evaluate("""async () => {
              await FS.HistoryStore.clearAll();
              const g = new FS.Game({ players: 5, markers: true, roles: true, agents: true, humanSeat: 0, startSeat: 0 });
              g.setup();
              g.players.forEach(p => {
                if (p.seat === 0) {
                  p.ctrl = { ask(game, me, req) { return FS.AI.ask(game, Object.assign({}, me, { aiLevel: 'novice' }), req); } };
                } else {
                  p.ctrl = FS.AI.controller;
                  p.aiLevel = 'expert';
                }
              });
              FS.AI.attach(g);
              const handle = FS.Recorder.attach(g, { humanSeat: 0, aiLevel: 'expert', save: true });
              await g.start();
              // Ensure IndexedDB write settles
              await FS.HistoryStore.saveMatch(handle.getRecord());
              return handle.getId();
            }""")
            self.assertTrue(match_id.startswith("m_"))

            # 3. Reload page to confirm IndexedDB persists match across full page reload
            page.reload(wait_until="load")
            page.click("#btn-history")
            page.wait_for_selector("#history-overlay:not(.hidden) .hs-match", timeout=5000)

            # 4. Verify IndexedDB stored lightweight summary + gzipped payload, then open match replay lazily
            ui_check = page.evaluate("""async (mid) => {
              const listed = await FS.HistoryStore.listMatches();
              const summary = listed.find(x => x.id === mid);
              const gzExp = await FS.HistoryStore.exportAllGzip();
              document.querySelector('[data-act="open-match"]').click();
              for (let w = 0; w < 25; w++) {
                await new Promise(r => setTimeout(r, 40));
                if (document.querySelector('#history-overlay .hs-seat')) break;
              }
              const godHands = document.querySelectorAll('#history-overlay .hs-seat:not(.me) .hs-card-pill:not(.back)').length;
              // Toggle to Player View
              document.querySelector('[data-act="view-mode"][data-val="player"]').click();
              await new Promise(r => setTimeout(r, 40));
              const playerBacks = document.querySelectorAll('#history-overlay .hs-seat:not(.me) .hs-card-pill.back').length;
              // Step forward
              document.querySelector('[data-act="step-go"][data-val="1"]').click();
              // Decisions tab
              document.querySelector('[data-act="tab"][data-val="decisions"]').click();
              const decTabText = document.getElementById('history-overlay').textContent;
              // Exposure tab
              document.querySelector('[data-act="tab"][data-val="exposure"]').click();
              const hasSvgChart = !!document.querySelector('#history-overlay svg polyline');
              // Export tab + save note
              document.querySelector('[data-act="tab"][data-val="export"]').click();
              const ta = document.getElementById('hs-note-input');
              ta.value = 'E2E 復盤測試筆記';
              document.querySelector('[data-act="save-note"]').click();
              let saved = null;
              for (let w = 0; w < 20; w++) {
                await new Promise(r => setTimeout(r, 50));
                saved = await FS.HistoryStore.getMatch(mid);
                if (saved && saved.note === 'E2E 復盤測試筆記') break;
              }
              const md = FS.PromptExport.buildMarkdown(saved);
              // Test .json.gz round-trip into real IndexedDB
              await FS.HistoryStore.clearAll();
              const impGz = await FS.HistoryStore.importJson(gzExp.bytes);
              const afterGz = await FS.HistoryStore.getMatch(mid);
              return {
                summaryLightweight: Boolean(summary && !summary.steps && summary.enc === 'gzip'),
                rawBytes: summary && summary.rawBytes,
                gzBytes: summary && summary.gzBytes,
                gzExportOk: Boolean(gzExp.compressed && gzExp.bytes[0] === 0x1f && gzExp.bytes[1] === 0x8b),
                gzImportOk: Boolean(impGz.added === 1 && afterGz && afterGz.steps && afterGz.steps.length === saved.steps.length),
                godHands,
                playerBacks,
                hasDecHeader: decTabText.includes('關鍵決策覆盤'),
                hasSvgChart,
                savedNote: saved && saved.note,
                promptLen: md.length,
                promptHasRules: md.includes('遊戲完整規則書') && md.includes('全 15 種功能牌精確效果速查')
              };
            }""", match_id)
            self.assertTrue(ui_check["summaryLightweight"], f"IndexedDB listMatches must return gzipped lightweight summary: {ui_check}")
            self.assertLess(ui_check["gzBytes"], ui_check["rawBytes"] / 8, f"Expected >=8x IndexedDB gzip ratio: {ui_check}")
            self.assertTrue(ui_check["gzExportOk"], f"exportAllGzip must emit valid gzip bytes: {ui_check}")
            self.assertTrue(ui_check["gzImportOk"], f"importJson must restore .json.gz into IndexedDB: {ui_check}")
            self.assertGreater(ui_check["godHands"], 0, "God View must reveal opponent hand cards")
            self.assertGreater(ui_check["playerBacks"], 0, "Player View must mask opponent hand cards")
            self.assertTrue(ui_check["hasDecHeader"])
            self.assertTrue(ui_check["hasSvgChart"], "Exposure tab must render SVG suspicion curve")
            self.assertEqual(ui_check["savedNote"], "E2E 復盤測試筆記")
            self.assertGreater(ui_check["promptLen"], 3500)
            self.assertTrue(ui_check["promptHasRules"])
            self.assertEqual(failed_http, [], f"HTTP errors: {failed_http}")
            self.assertEqual(errors, [], f"Console errors: {errors}")
        finally:
            ctx.close()

    def test_09_apple_hig_edge_to_edge_iphone_and_ipad_safe_areas(self):
        cases = [
            {
                "name": "iphone_land_l",
                "vp": {"width": 852, "height": 393}, "touch": True, "mobile": True,
                "ua": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
                "orient": 90, "insets": {"top": 0, "right": 59, "bottom": 21, "left": 59}, "url": "index.html",
            },
            {
                "name": "iphone_land_r",
                "vp": {"width": 852, "height": 393}, "touch": True, "mobile": True,
                "ua": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
                "orient": -90, "insets": {"top": 0, "right": 59, "bottom": 21, "left": 59}, "url": "index.html",
            },
            {
                "name": "iphone_port",
                "vp": {"width": 393, "height": 852}, "touch": True, "mobile": True,
                "ua": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
                "orient": 0, "insets": {"top": 59, "right": 0, "bottom": 34, "left": 0}, "url": "index.html",
            },
            {
                "name": "ipad_touch_pwa",
                "vp": {"width": 1180, "height": 820}, "touch": True, "mobile": False,
                "ua": "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
                "orient": 90, "insets": {"top": 24, "right": 0, "bottom": 20, "left": 0}, "url": "index.html",
            },
            {
                "name": "ipad_pc_13in",
                "vp": {"width": 1366, "height": 1024}, "touch": False, "mobile": False,
                "ua": "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
                "orient": 90, "insets": {"top": 24, "right": 0, "bottom": 20, "left": 0}, "url": "index.html?mode=pc",
            },
        ]
        for c in cases:
            ctx = self.browser.new_context(viewport=c["vp"], has_touch=c["touch"], is_mobile=c["mobile"], user_agent=c["ua"])
            ctx.add_init_script(f"Object.defineProperty(window, 'orientation', {{ configurable: true, get: () => {c['orient']} }});")
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            try:
                cdp = ctx.new_cdp_session(page)
                cdp.send("Emulation.setSafeAreaInsetsOverride", {"insets": c["insets"]})
                page.goto(f"{self.base_url}/{c['url']}", wait_until="load")
                res = page.evaluate("""() => {
                  const g = new FS.Game({ players: 8, markers: true, roles: true, agents: true, humanSeat: 0, startSeat: 0 });
                  g.setup();
                  FS.Main.game = g;
                  FS.Main.show('game');
                  FS.UI.init(g, { humanSeat: 0 });
                  const rect = el => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, r: r.right, b: r.bottom }; };
                  return {
                    stage: rect(document.getElementById('stage')),
                    me: rect(document.getElementById('me')),
                    deck: rect(document.getElementById('deckinfo')),
                    sideBtn: rect(document.getElementById('btn-side')),
                    poyi: rect(document.getElementById('poyimine')),
                    seats: Array.from(document.querySelectorAll('#seats .pf')).map(rect),
                    safe: window.FSView.safe,
                    rot: window.FSView.rot
                  };
                }""")
                vp = c["vp"]
                self.assertLessEqual(abs(res["stage"]["x"]), 1.5, f"{c['name']} stage x gap")
                self.assertLessEqual(abs(res["stage"]["y"]), 1.5, f"{c['name']} stage y gap")
                self.assertAlmostEqual(res["stage"]["w"], vp["width"], delta=2.0, msg=f"{c['name']} must fill full width")
                self.assertAlmostEqual(res["stage"]["h"], vp["height"], delta=2.0, msg=f"{c['name']} must fill full height")

                if c["name"] == "iphone_land_l":
                    self.assertGreaterEqual(res["me"]["x"], 59, "Left #me must clear Dynamic Island")
                    self.assertGreaterEqual(res["deck"]["x"], 59, "Left #deckinfo must clear Dynamic Island")
                    for s in res["seats"]:
                        self.assertGreaterEqual(s["x"], 59, "Seats must clear left Dynamic Island")
                    self.assertGreaterEqual(res["sideBtn"]["r"], vp["width"] - 25, "Non-island right side must not waste black-bar margin")
                elif c["name"] == "iphone_land_r":
                    for s in res["seats"]:
                        self.assertLessEqual(s["r"], vp["width"] - 59, "Seats must clear right Dynamic Island")
                    self.assertLessEqual(res["sideBtn"]["r"], vp["width"] - 59, "sideBtn must clear right Dynamic Island")
                    self.assertLessEqual(res["me"]["x"], 26, "Non-island left side must stay flush")
                elif c["name"] == "iphone_port":
                    self.assertTrue(res["rot"])
                    self.assertGreaterEqual(res["me"]["y"], 59, "Portrait rotated #me must clear top Dynamic Island")
                    for s in res["seats"]:
                        self.assertGreaterEqual(s["y"], 59, "Portrait rotated seats must clear top Dynamic Island")
                elif c["name"] == "ipad_touch_pwa":
                    for s in res["seats"]:
                        self.assertGreaterEqual(s["y"], 24, "iPad PWA seats must clear top status bar")
                    self.assertLessEqual(res["me"]["b"], vp["height"] - 14, "iPad PWA #me must clear Home Indicator")
                elif c["name"] == "ipad_pc_13in":
                    self.assertLessEqual(res["me"]["b"], vp["height"] - 14, "iPad PC #me must clear Home Indicator")
                    self.assertLessEqual(res["poyi"]["b"], vp["height"] - 18, "iPad PC #poyimine must clear Home Indicator")

                self.assertEqual(errors, [], f"Errors in {c['name']}: {errors}")
            finally:
                ctx.close()

        # Regression test: iPadOS 26 standalone PWA WebKit bug (#254868/#313800) where window.innerHeight under-reports
        # by status-bar height (801 vs true 100lvh 834) on iPad Pro 11" M4 (1210x834)
        ctx = self.browser.new_context(
            viewport={"width": 1210, "height": 834},
            has_touch=True,
            is_mobile=False,
            user_agent="Mozilla/5.0 (iPad; CPU OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1",
        )
        ctx.add_init_script("""
          Object.defineProperty(navigator, 'standalone', { configurable: true, get: () => true });
          Object.defineProperty(window, 'innerHeight', { configurable: true, get: () => 801 });
        """)
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        try:
            cdp = ctx.new_cdp_session(page)
            cdp.send("Emulation.setSafeAreaInsetsOverride", {"insets": {"top": 24, "right": 0, "bottom": 20, "left": 0}})
            page.goto(f"{self.base_url}/index.html", wait_until="load")
            sa = page.evaluate("""() => {
              const st = document.getElementById('stage').getBoundingClientRect();
              const bodyPos = getComputedStyle(document.body).position;
              return {
                iosSa: window.FSView.iosSa,
                hasClass: document.documentElement.classList.contains('ios-sa'),
                bodyPos,
                stageH: Math.round(st.height),
                stageW: Math.round(st.width)
              };
            }""")
            self.assertTrue(sa["iosSa"])
            self.assertTrue(sa["hasClass"])
            self.assertNotEqual(sa["bodyPos"], "fixed", "iOS standalone body must not use position:fixed clipping")
            self.assertAlmostEqual(sa["stageW"], 1210, delta=2.0)
            self.assertAlmostEqual(sa["stageH"], 834, delta=2.0, msg=f"Standalone #stage must recover full 100lvh height (834), got {sa}")
            self.assertEqual(errors, [])
        finally:
            ctx.close()

    def test_10_sw_range_206_lazy_guides_eager_cards_and_prod_bundle(self):
        """Verify all r11 perf optimizations:
        1. All 87 card faces & 25 role images are eagerly preloaded & decoded on startup (0 card fetches on draw!)
           while guides.js remains lazy with full role-pick badges via GuideMeta
        2. Service Worker splits CODE_CACHE vs persistent ASSET_CACHE, caches audio and slices Range into 206 locally
        3. Service Worker serves versioned ?v= CSS/JS Cache-First (0 repeat server hits)
        4. scripts/build-deploy.mjs builds a 3-request minified bundle with full functional & CSS parity
        """
        import tempfile

        # 1. Modular app: eager 87-card preload & decode on startup (zero lazy-load on draw) + lazy guides.js
        ctx, page, errors, _ = self.new_tablet_page("index.html")
        try:
            page.wait_for_function(
                """() => {
                  const d = window.FS && window.FS.UI && window.FS.UI._decoded;
                  if (!d) return false;
                  const cards = Object.keys(d).filter(k => k.includes('assets/cards/full/'));
                  const roles = Object.keys(d).filter(k => k.includes('assets/roles/'));
                  return cards.length === 87 && roles.length >= 25 &&
                    cards.every(k => d[k].complete && d[k].naturalWidth > 0) &&
                    roles.every(k => d[k].complete && d[k].naturalWidth > 0);
                }""",
                timeout=15000,
            )
            menu_state = page.evaluate("""() => {
              const d = window.FS.UI._decoded || {};
              return {
                guideLoaded: !!window.FS.Guide,
                hasGuideMeta: !!(window.FS.GuideMeta && Object.keys(window.FS.GuideMeta).length === 25),
                decodedCardCount: Object.keys(d).filter(k => k.includes('assets/cards/full/') && d[k].complete && d[k].naturalWidth > 0).length,
                decodedRoleCount: Object.keys(d).filter(k => k.includes('assets/roles/') && d[k].complete && d[k].naturalWidth > 0).length
              };
            }""")
            self.assertFalse(menu_state["guideLoaded"], "guides.js must be lazy-loaded, not eager on main menu")
            self.assertTrue(menu_state["hasGuideMeta"], "Lightweight GuideMeta (25 roles) must exist at boot")
            self.assertEqual(menu_state["decodedCardCount"], 87, "All 87 card faces must be eagerly preloaded & decoded before match start")
            self.assertGreaterEqual(menu_state["decodedRoleCount"], 25, "All role portraits must be eagerly preloaded & decoded before match start")

            # Track any new card image network fetches after entering the match (must be 0!)
            draw_card_reqs = []
            page.on("request", lambda r: draw_card_reqs.append(r.url) if "assets/cards/full/" in r.url else None)

            # Start a roles match BEFORE loading guides.js: role picker must still render pos badges, yellow '!' buttons, and flush portraits
            page.locator("#btn-start").click()
            page.wait_for_timeout(600)
            page.evaluate("""() => {
              const id = document.getElementById('idintro');
              if (id && !id.classList.contains('hidden')) id.click();
            }""")
            page.wait_for_selector("#modal .rpick", timeout=8000)
            pick_state = page.evaluate("""() => {
              const cards = [...document.querySelectorAll('#modal .rph-card.has-art')];
              const artChecks = cards.map(card => {
                const art = card.querySelector('.rp-art');
                const cr = card.getBoundingClientRect(), ar = art ? art.getBoundingClientRect() : null;
                return ar ? { leftDiff: Math.abs(ar.left - cr.left), rightDiff: Math.abs(ar.right - cr.right), cardH: cr.height } : null;
              });
              const posTops = [...document.querySelectorAll('#modal .rp-pos')].map(el => el.getBoundingClientRect().top);
              return {
                guideStillLazy: !window.FS.Guide,
                rpickCount: document.querySelectorAll('#modal .rpick').length,
                gbtnCount: document.querySelectorAll('#modal .rpick .gbtn').length,
                posCount: document.querySelectorAll('#modal .rpick .rp-pos .gpos').length,
                firstPosText: (document.querySelector('#modal .rpick .rp-pos .gpos') || {}).textContent || '',
                artChecks,
                posTops
              };
            }""")
            self.assertTrue(pick_state["guideStillLazy"], "guides.js stays unloaded until user actually clicks guide")
            self.assertGreaterEqual(pick_state["rpickCount"], 3)
            self.assertEqual(pick_state["gbtnCount"], pick_state["rpickCount"], "Every role pick card must show '!' button")
            self.assertEqual(pick_state["posCount"], pick_state["rpickCount"], "Every role pick card must show position badge")
            self.assertTrue(len(pick_state["firstPosText"]) >= 2)
            base_h = pick_state["artChecks"][0]["cardH"]
            for ac in pick_state["artChecks"]:
                self.assertIsNotNone(ac)
                self.assertLessEqual(ac["leftDiff"], 2.5, f"Role pick portrait left edge misaligned: {ac}")
                self.assertLessEqual(ac["rightDiff"], 2.5, f"Role pick portrait right edge misaligned (260px vs 330px bug): {ac}")
                self.assertAlmostEqual(ac["cardH"], base_h, delta=1.5, msg=f"Role pick cards must share equal height: {pick_state['artChecks']}")
            for pt in pick_state["posTops"]:
                self.assertAlmostEqual(pt, pick_state["posTops"][0], delta=1.5, msg=f"Role pick position badges must align horizontally: {pick_state['posTops']}")

            # Clicking '!' lazy-loads guides.js and opens the full role guide modal
            page.locator("#modal .rpick .gbtn").first.click()
            page.wait_for_selector("#guide:not(.hidden) .ghead", timeout=5000)
            self.assertTrue(page.evaluate("() => !!window.FS.Guide"), "Clicking '!' must lazy-load FS.Guide")
            page.locator("#guide .gclose").click()

            # Pick a role and enter table: drawing hand cards must trigger 0 new card network fetches!
            page.locator("#modal .rpick").first.click()
            page.wait_for_selector("#hand .card", timeout=8000)
            self.assertEqual(draw_card_reqs, [], f"Cards must NOT lazy-load when drawn; unexpected fetches: {draw_card_reqs}")
            self.assertEqual(errors, [])
        finally:
            ctx.close()

        # 2 & 3. Production minified bundle + real Service Worker 206 Range & versioned Cache-First test
        with tempfile.TemporaryDirectory() as tmpdir:
            subprocess.check_call(
                ["node", str(REPO_ROOT / "scripts" / "build-deploy.mjs"), tmpdir],
                cwd=str(REPO_ROOT),
                stdout=subprocess.DEVNULL,
            )
            tmp_path = Path(tmpdir)
            hits = {}
            hits_lock = threading.Lock()

            class TrackingHandler(http.server.SimpleHTTPRequestHandler):
                def __init__(self, *args, **kwargs):
                    super().__init__(*args, directory=tmpdir, **kwargs)

                def log_message(self, format, *args):
                    pass

                def do_GET(self):
                    with hits_lock:
                        hits[self.path] = hits.get(self.path, 0) + 1
                    super().do_GET()

            srv = ThreadedHTTPServer(("127.0.0.1", 0), TrackingHandler)
            port = srv.server_address[1]
            t = threading.Thread(target=srv.serve_forever, daemon=True)
            t.start()
            bundle_url = f"http://127.0.0.1:{port}"

            ctx = self.browser.new_context(
                viewport={"width": 1024, "height": 768},
                has_touch=True,
                is_mobile=False,
                service_workers="allow",
                user_agent="Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
            )
            page = ctx.new_page()
            errors = []
            failed_http = []
            boot_code_reqs = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.on("response", lambda r: failed_http.append((r.status, r.url)) if r.status >= 400 else None)
            page.on("request", lambda r: boot_code_reqs.append(r.url) if (".css" in r.url or ".js" in r.url) and "/sw.js" not in r.url else None)
            try:
                page.goto(f"{bundle_url}/index.html", wait_until="networkidle")
                # Core boot must load only the 3 bundled CSS/JS files (app.min.css, viewport.min.js, app.min.js)
                non_prefetch = [u for u in boot_code_reqs if any(x in u for x in ("app.min.css", "viewport.min.js", "app.min.js"))]
                self.assertEqual(len(set(non_prefetch)), 3, f"Expected 3 core bundled files, got {boot_code_reqs}")

                # Wait for SW to install & activate, then reload so SW controls the page
                sw_ready = page.evaluate("""async () => {
                  const reg = await navigator.serviceWorker.ready;
                  return !!reg.active;
                }""")
                self.assertTrue(sw_ready, "Service Worker must activate on bundled site")
                page.reload(wait_until="networkidle")
                controlled = page.evaluate("() => !!navigator.serviceWorker.controller")
                self.assertTrue(controlled, "Reloaded page must be controlled by Service Worker")
                cache_names = page.evaluate("() => caches.keys()")
                self.assertTrue(any("fengsheng-code-" in k for k in cache_names), f"Missing CODE_CACHE in {cache_names}")
                self.assertTrue(any("fengsheng-assets-" in k for k in cache_names), f"Missing persistent ASSET_CACHE in {cache_names}")

                # Reset server hit counters and verify Range 206 caching for audio + Cache-First for versioned CSS
                with hits_lock:
                    hits.clear()

                audio_path = "/assets/voice/male/mode_mi.mp3"
                disk_bytes = (tmp_path / audio_path.lstrip("/")).read_bytes()
                total_len = len(disk_bytes)

                range_results = page.evaluate("""async (url) => {
                  const reqs = ['bytes=0-1', 'bytes=0-1023', 'bytes=-16'];
                  const out = [];
                  for (const r of reqs) {
                    const res = await fetch(url, { headers: { Range: r } });
                    const buf = new Uint8Array(await res.arrayBuffer());
                    out.push({
                      range: r,
                      status: res.status,
                      contentRange: res.headers.get('content-range'),
                      contentLength: res.headers.get('content-length'),
                      acceptRanges: res.headers.get('accept-ranges'),
                      bytes: Array.from(buf)
                    });
                  }
                  return out;
                }""", f"{bundle_url}{audio_path}")

                # All 3 Range fetches must return 206 with exact byte slices, and server was hit AT MOST ONCE!
                self.assertEqual(range_results[0]["status"], 206)
                self.assertEqual(range_results[0]["contentRange"], f"bytes 0-1/{total_len}")
                self.assertEqual(bytes(range_results[0]["bytes"]), disk_bytes[0:2])
                self.assertEqual(range_results[1]["status"], 206)
                self.assertEqual(range_results[1]["contentRange"], f"bytes 0-1023/{total_len}")
                self.assertEqual(bytes(range_results[1]["bytes"]), disk_bytes[0:1024])
                self.assertEqual(range_results[2]["status"], 206)
                self.assertEqual(range_results[2]["contentRange"], f"bytes {total_len - 16}-{total_len - 1}/{total_len}")
                self.assertEqual(bytes(range_results[2]["bytes"]), disk_bytes[-16:])

                with hits_lock:
                    audio_server_hits = hits.get(audio_path, 0)
                self.assertEqual(audio_server_hits, 1, f"SW must cache audio after 1st Range request; got {audio_server_hits} server hits")

                # Verify versioned ?v= CSS/JS is Cache-First (0 server hits on subsequent fetches!)
                ver_css = page.evaluate("() => document.querySelector('link[rel=\"stylesheet\"]').getAttribute('href')")
                with hits_lock:
                    hits.clear()
                css_status = page.evaluate("""async (href) => {
                  const r1 = await fetch(href);
                  const r2 = await fetch(href);
                  return [r1.status, r2.status];
                }""", ver_css)
                self.assertEqual(css_status, [200, 200])
                with hits_lock:
                    css_server_hits = hits.get("/" + ver_css, 0)
                self.assertEqual(css_server_hits, 0, f"Versioned CSS ({ver_css}) must serve Cache-First with 0 server hits, got {css_server_hits}")

                # Verify all lazy minified bundles open cleanly (guides.min.js, tutorial.min.js, history.min.js + css)
                page.locator("#btn-guide").click()
                page.wait_for_selector("#guide:not(.hidden) .gl-card", timeout=5000)
                page.locator("#guide .gclose").click()

                page.locator("#btn-cards").click()
                page.wait_for_selector("#cardlist:not(.hidden)", timeout=5000)
                page.locator("#cardlist .cl-close").click()

                page.locator("#btn-history").click()
                page.wait_for_selector("#history-overlay:not(.hidden)", timeout=5000)
                page.locator('#history-overlay [data-act="close"]').click()

                # Verify starting a game works cleanly on the minified production bundle
                page.locator("#btn-start").click()
                page.wait_for_selector("#game:not(.hidden)", timeout=5000)
                page.wait_for_timeout(400)

                self.assertEqual(failed_http, [], f"HTTP errors in production bundle: {failed_http}")
                self.assertEqual(errors, [], f"Page errors in production bundle: {errors}")
            finally:
                ctx.close()
                srv.shutdown()

    def test_11_camp_hint_popover_and_tile_hitbox(self):
        # Verify the baked-in 「陣營筆記」 tile button on #me opens the fair Bayesian #camphint popover cleanly on iPad (8P) & iPhone (5P)
        cases = [
            ("ipad_8p", {"width": 1210, "height": 834}, 8, "Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"),
            ("iphone_5p", {"width": 852, "height": 393}, 5, "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"),
        ]
        for label, vp, n_players, ua in cases:
            ctx = self.browser.new_context(viewport=vp, has_touch=True, is_mobile=("iPhone" in ua), user_agent=ua)
            page = ctx.new_page()
            errors = []
            failed_http = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.on("response", lambda r: failed_http.append((r.status, r.url)) if r.status >= 400 else None)
            try:
                page.goto(f"{self.base_url}/index.html", wait_until="networkidle")
                page.evaluate("""(n) => {
                  const g = new FS.Game({ players: n, markers: true, roles: false, agents: true, humanSeat: 0, startSeat: 0 });
                  g.setup();
                  g.players.forEach(p => { p.ctrl = p.human ? FS.UI.controller : FS.AI.controller; if (!p.human) p.aiLevel = 'expert'; });
                  FS.AI.attach(g);
                  FS.Recorder.attach(g, { humanSeat: 0, aiLevel: 'expert', save: false });
                  FS.Main.game = g;
                  FS.Main.show('game');
                  FS.UI.init(g, { humanSeat: 0 });
                }""", n_players)
                page.wait_for_selector("#me .me-hint-btn", timeout=4000)

                # Click the 「陣營筆記」 tile button on #me
                page.locator("#me .me-hint-btn").click()
                page.wait_for_selector("#camphint", timeout=3000)

                info = page.evaluate("""() => {
                  const box = document.getElementById('camphint');
                  const r = box.getBoundingClientRect();
                  const rows = Array.from(box.querySelectorAll('.ch-row')).map(el => {
                    const nums = Array.from(el.querySelectorAll('.ch-p b')).map(b => parseInt(b.textContent, 10));
                    const sure = el.querySelector('.ch-sure');
                    return { sum: sure ? 100 : nums.reduce((a, b) => a + b, 0), text: el.textContent.trim() };
                  });
                  return {
                    rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height },
                    vw: window.innerWidth,
                    vh: window.innerHeight,
                    rows,
                    btnActive: document.querySelector('#me .me-hint-btn').classList.contains('on'),
                    hasSvgIcon: Boolean(box.querySelector('.ch-ico'))
                  };
                }""")

                self.assertTrue(info["btnActive"], f"{label}: button should have .on class while open")
                self.assertTrue(info["hasSvgIcon"], f"{label}: header should render inline SVG reticle icon")
                self.assertEqual(len(info["rows"]), n_players - 1, f"{label}: expected {n_players - 1} opponent rows")
                for row in info["rows"]:
                    self.assertEqual(row["sum"], 100, f"{label}: row probabilities must sum to 100: {row}")
                r = info["rect"]
                self.assertGreaterEqual(r["left"], -1, f"{label}: #camphint clipped left: {r}")
                self.assertGreaterEqual(r["top"], -1, f"{label}: #camphint clipped top: {r}")
                self.assertLessEqual(r["right"], info["vw"] + 1, f"{label}: #camphint clipped right: {r} vs {info['vw']}")
                self.assertLessEqual(r["bottom"], info["vh"] + 1, f"{label}: #camphint clipped bottom: {r} vs {info['vh']}")

                # Close via close button, reopen, then close via Escape
                page.locator("#camphint .ch-close").click()
                self.assertEqual(page.locator("#camphint").count(), 0, f"{label}: .ch-close must close popover")
                page.locator("#me .me-hint-btn").click()
                page.wait_for_selector("#camphint", timeout=3000)
                page.keyboard.press("Escape")
                self.assertEqual(page.locator("#camphint").count(), 0, f"{label}: Escape must close popover")

                self.assertEqual(failed_http, [], f"{label}: HTTP errors: {failed_http}")
                self.assertEqual(errors, [], f"{label}: page errors: {errors}")
            finally:
                ctx.close()

    def test_12_r17_ui_regression_fixes(self):
        # Verify all r17 UI & controller fixes in real Chromium:
        # P0-8 (老鬼 discard excludes intel cards), P0-9 (#gridpick closes on done/onPoyiMine & guards stale cb),
        # P1-1 (jinji/kaowen UI labels & secretFor), P1-7 (UI.respFilter tactical prompts), P1-9 (UI.tgtWhy clear),
        # P2-10 (老鬼 src:'intel'), P2-11 (target2 line, gain all cards, skOverCard note, ansha keepBlack guard)
        ctx, page, errors, failed_http = self.new_tablet_page("index.html", seed=417)
        try:
            res = page.evaluate("""async () => {
              const g = new FS.Game({ players: 5, markers: true, roles: true, agents: true, humanSeat: 0, startSeat: 0 });
              g.setup();
              g.players[0].role = 'laogui'; g.players[0].rolePublic = true;
              g.players[1].role = 'gangtie'; g.players[1].rolePublic = true;
              g.players[2].role = 'chuzhang'; g.players[2].rolePublic = true;
              g.players[3].role = 'shashou'; g.players[3].rolePublic = true;
              FS.UI.fx = 0.05;
              FS.Main.game = g;
              FS.Main.show('game');
              FS.UI.init(g, { humanSeat: 0 });
              FS.UI.skillSeen.jinji = true;
              g.turn = { seat: 0, sent: false, locked: new Set(), phase: 'main' };

              // P0-8: 老鬼 discard MUST NOT render intel cards into #hand
              const trueIntel = FS.Cards.find(c => c.color === 'red' && !c.lock && c.name === 'zengyuan');
              const h1 = FS.Cards.find(c => c.name === 'shipo' && c.id !== trueIntel.id);
              const h2 = FS.Cards.find(c => c.name === 'poyi' && c.id !== trueIntel.id && c.id !== h1.id);
              g.players[0].intel = [trueIntel];
              g.players[0].hand = [h1, h2];
              const discP = FS.UI.controller.ask(g, g.players[0], { type: 'discard', n: 1 });
              const discardIntelRendered = document.querySelectorAll('#hand .card.jiuji').length;
              document.querySelector('#hand .card').click();
              document.querySelector('#btns button').click();
              const discAns = await discP;

              // P0-9 & P1-9: #gridpick opens on 燒毀->打出->seat1 and auto-closes via #gridpick cancel / send flow
              const blks = FS.Cards.filter(c => c.color === 'black' && !c.lock);
              const blkA = blks[0], blkB = blks[1];
              const shCard = FS.Cards.find(c => c.name === 'shaohui');
              g.players[1].intel = [blkA, blkB];
              g.players[0].hand = [shCard];
              const mainP = FS.UI.controller.ask(g, g.players[0], { type: 'main', options: g.mainOptions(g.players[0]) });
              document.querySelector(`#hand .card[data-cid="${shCard.id}"]`).click();
              const useBtn = Array.from(document.querySelectorAll('#btns button')).find(b => b.textContent.includes('使用') || b.textContent.includes('打出'));
              if (useBtn) useBtn.click();
              FS.UI.frames[1].click();
              const gpOpenBefore = !document.getElementById('gridpick').classList.contains('hidden');
              FS.UI.tgtWhy = () => '沒有假情報';
              const gpCancel = Array.from(document.querySelectorAll('#gridpick button')).find(b => b.textContent.includes('取消'));
              gpCancel.click();
              await new Promise(r => setTimeout(r, 0));
              const gpHiddenAfterDone = document.getElementById('gridpick').classList.contains('hidden');
              const tgtWhyCleared = FS.UI.tgtWhy === null;
              const backBtn = Array.from(document.querySelectorAll('#btns button')).find(b => b.textContent.includes('取消'));
              if (backBtn) backBtn.click();
              const sendBtn = Array.from(document.querySelectorAll('#btns button')).find(b => b.textContent.includes('進入情報傳遞'));
              sendBtn.click();
              await mainP;

              // P1-1: jinji(mimi) does NOT print 'undefined' in say/prompt and is NOT hidden by .secret
              const mimiCard = FS.Cards.find(c => c.name === 'mimi');
              const jinjiEntry = { id: 991, user: 2, card: mimiCard, name: 'mimi', alt: 'jinji', target: 1 };
              await FS.UI.ev.use({ entry: jinjiEntry }, g);
              const promptAfterJinji = document.getElementById('prompt').textContent || '';
              const sayAfterJinji = (FS.UI.frames[2].querySelector('.say') || {}).textContent || '';
              const jinjiCardSecret = Boolean(FS.UI.playedMap[991] && FS.UI.playedMap[991].classList.contains('secret'));

              // P1-7: UI.respFilter shows 燒毀 on enemy 增援
              const zyCard = FS.Cards.find(c => c.name === 'zengyuan');
              const respTop = { id: 992, user: 1, card: zyCard, name: 'zengyuan', target: null };
              const shownOnZy = FS.UI.respFilter({
                type: 'respond',
                trig: { kind: 'use', actor: 1 },
                top: respTop,
                options: [{ cardId: shCard.id, name: 'shaohui', need: 'intel', intels: [{ seat: 1, card: blkA }] }]
              });

              // P2-11: target2 draws second line (993:2), and UI.ev.gain lists all gained cards in #log
              const wxCard = FS.Cards.find(c => c.name === 'weixian');
              const eT2 = { id: 993, user: 1, card: wxCard, name: 'weixian', target: 2, target2: 3 };
              await FS.UI.ev.use({ entry: eT2 }, g);
              const hasSecondLine = Boolean(FS.UI.lineMap['993:2']);
              await FS.UI.ev.gain({ seat: 0, cards: [h1, h2], why: '血染' });
              const feedText = (FS.UI.feedEl() || {}).textContent || '';

              // r20: encrypted black intel padlock (.st.k.has-lock/.all-lock + .chip.lock SVG), revealed status (身分已翻), & 貝雷帽 guide note
              const lockedBlk = FS.Cards.find(c => c.color === 'black' && c.lock);
              g.players[0].role = 'beileimao';
              g.players[0].revealed = false;
              g.players[0].intel = [lockedBlk];
              FS.UI.updateFrame(g.players[0]);
              const stK = document.querySelector('#me .pf.mine .st.k');
              const r20AllLock = stK.classList.contains('has-lock') && stK.classList.contains('all-lock') && stK.title.includes('已加密，無法燒毀');
              const chipLockEl = document.querySelector('#me .me-slots .chip.black.lock');
              const chipLockBg = chipLockEl ? getComputedStyle(chipLockEl, '::after').backgroundImage : '';
              const r20ChipSvg = chipLockBg.includes('svg+xml');
              g.players[0].intel = [lockedBlk, blkA];
              g.players[0].revealed = true;
              FS.UI.updateFrame(g.players[0]);
              const r20MixedLock = stK.classList.contains('has-lock') && !stK.classList.contains('all-lock') && stK.classList.contains('warn');
              const msEl = document.querySelector('#me .me-status');
              const r20Revealed = msEl.classList.contains('revealed') && msEl.textContent.trim() === '身分已翻';
              await FS.Main.ensureGuides();
              FS.UI.openGuide('beileimao');
              const guideText = (document.getElementById('guide') || {}).textContent || '';
              const r20GuideNote = guideText.includes('發動條件：自己面前須存有至少一張「未加密」假情報');
              const gClose = document.querySelector('#guide .gclose');
              if (gClose) gClose.click();

              return {
                discardIntelRendered,
                discAnsLen: discAns.length,
                gpOpenBefore,
                gpHiddenAfterDone,
                jinjiNoUndefined: !promptAfterJinji.includes('undefined') && !sayAfterJinji.includes('undefined') && promptAfterJinji.includes('緊急下達') && !jinjiCardSecret,
                shownOnZyCount: shownOnZy.length,
                tgtWhyCleared,
                hasSecondLine,
                gainShowsBothCards: feedText.includes(FS.NAMES[h1.name]) && feedText.includes(FS.NAMES[h2.name]),
                r20AllLock,
                r20ChipSvg,
                r20MixedLock,
                r20Revealed,
                r20GuideNote
              };
            }""")
            self.assertEqual(res["discardIntelRendered"], 0, "老鬼 discard must NEVER render intel cards in #hand (P0-8)")
            self.assertEqual(res["discAnsLen"], 1)
            self.assertTrue(res["gpOpenBefore"], "Clicking 燒毀 should open #gridpick")
            self.assertTrue(res["gpHiddenAfterDone"], "#gridpick must auto-close on UI.done() (P0-9)")
            self.assertTrue(res["jinjiNoUndefined"], "緊急下達 toast must never say undefined (P1-1)")
            self.assertEqual(res["shownOnZyCount"], 1, "UI.respFilter must surface 燒毀 against enemy 增援 (P1-7)")
            self.assertTrue(res["tgtWhyCleared"], "UI.tgtWhy must clear on UI.done() (P1-9)")
            self.assertTrue(res["hasSecondLine"], "鋼鐵特工 target2 must draw second targeting arrow (P2-11)")
            self.assertTrue(res["gainShowsBothCards"], "UI.ev.gain toast must list all gained cards (P2-11)")
            self.assertTrue(res["r20AllLock"], "st.k must show .has-lock/.all-lock and tooltip when all black intel are encrypted (r20)")
            self.assertTrue(res["r20ChipSvg"], ".chip.lock::after must render antique-brass SVG padlock (r20)")
            self.assertTrue(res["r20MixedLock"], "st.k must show .has-lock + .warn without .all-lock on 1 locked + 1 normal black intel (r20)")
            self.assertTrue(res["r20Revealed"], "#me .me-status must show .revealed + 身分已翻 when identity is revealed (r20)")
            self.assertTrue(res["r20GuideNote"], "貝雷帽 role guide must render non-destructive activation condition note (r20)")
            self.assertEqual(failed_http, [], f"HTTP errors: {failed_http}")
            self.assertEqual(errors, [], f"Page errors: {errors}")
        finally:
            ctx.close()

    def test_13_endgame_cinematic_fx(self):
        # Verify endgame cinematic (Plan 3 cascade flip + Plan 1 real emblem burst/shatter + hijack slash + skip cleanup) on Desktop & iPad
        cases = [
            ("desktop", {"width": 1440, "height": 900}, False, None),
            ("ipad", {"width": 1180, "height": 820}, True, "Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"),
        ]
        for label, vp, is_touch, ua in cases:
            kw = {"viewport": vp, "has_touch": is_touch}
            if ua:
                kw["user_agent"] = ua
            ctx = self.browser.new_context(**kw)
            page = ctx.new_page()
            errors = []
            failed_http = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.on("response", lambda r: failed_http.append((r.status, r.url)) if r.status >= 400 else None)
            try:
                page.goto(f"{self.base_url}/index.html", wait_until="networkidle")
                res = page.evaluate("""async () => {
                  const g = new FS.Game({ players: 5, markers: true, roles: true, agents: true, humanSeat: 0, startSeat: 0 });
                  g.setup();
                  g.players[0].identity = 'jun'; g.players[0].role = 'qibai';
                  g.players[1].identity = 'qian'; g.players[1].role = 'daofeng';
                  g.players[2].identity = 'jun'; g.players[2].role = 'laojin';
                  g.players[3].identity = 'qian'; g.players[3].role = 'huangque';
                  g.players[4].identity = 'te'; g.players[4].role = 'yidianyuan';
                  g.players.forEach(p => { p.ctrl = p.human ? FS.UI.controller : FS.AI.controller; p.revealed = false; });
                  FS.Main.game = g;
                  FS.Main.show('game');
                  FS.UI.init(g, { humanSeat: 0 });
                  FS.UI.fx = 0.28;   // Speed up slightly while keeping full animation path active (> 0.15)
                  await new Promise(r => setTimeout(r, 120));

                  const waitFor = async (fn, lim = 2500) => {
                    const t0 = performance.now();
                    while (performance.now() - t0 < lim) {
                      const v = fn();
                      if (v) return v;
                      await new Promise(r => setTimeout(r, 30));
                    }
                    return fn();
                  };

                  // 1. Victory (軍情大捷) + verify lazy GSAP 3 & Three.js WebGL2 canvas mounted + click-to-skip
                  const winRes = { winners: [0, 2], camp: 'jun', by: 0, reason: 'intel', text: '你 集滿三張軍情（藍色）情報，軍情陣營獲勝' };
                  g.result = winRes;
                  const pWin = FS.UI.ev.over({ result: winRes }, g);
                  const winTitle = await waitFor(() => (document.querySelector('#endgame-fx .eg-title') || {}).textContent || '', 4000);
                  const hasGsapAndThree = Boolean(window.gsap && window.FSTHREE);
                  const winHasGL = Boolean(document.querySelector('#endgame-fx canvas.eg-gl'));
                  const winCharCount = document.querySelectorAll('#endgame-fx .eg-ch').length;
                  const egEl = document.getElementById('endgame-fx');
                  if (egEl) egEl.click();
                  await pWin;
                  const winModalOpen = !document.getElementById('modal').classList.contains('hidden');
                  const winCleaned = !document.getElementById('endgame-fx') && !document.getElementById('game').classList.contains('eg-noir') && !FS.UI._revealMask;
                  document.getElementById('modal').classList.add('hidden');

                  // 2. Defeat (Voronoi 3D碎裂 + 3D浮雕火漆印章 + 行動失敗)
                  g.players.forEach(p => { p.revealed = false; });
                  const loseRes = { winners: [1, 3], camp: 'qian', by: 1, reason: 'intel', text: '夜鶯 集滿三張潛伏（紅色）情報，潛伏陣營獲勝' };
                  g.result = loseRes;
                  const pLose = FS.UI.ev.over({ result: loseRes }, g);
                  const loseNoir = await waitFor(() => document.getElementById('game').classList.contains('eg-noir'), 3000);
                  const loseTitle = await waitFor(() => (document.querySelector('#endgame-fx .eg-title') || {}).textContent || '', 4000);
                  const egEl2 = document.getElementById('endgame-fx');
                  if (egEl2) egEl2.click();
                  await pLose;
                  const loseCleaned = !document.getElementById('endgame-fx') && !document.getElementById('game').classList.contains('eg-noir');
                  document.getElementById('modal').classList.add('hidden');

                  // 3. Agent Hijack Easter Egg (特工截胡奪勝)
                  g.players.forEach(p => { p.revealed = false; });
                  const hijRes = { winners: [4], camp: 'te', by: 4, reason: 'mission', text: '赤狐 完成機密任務（你 的宣勝因此失敗），特工獲勝' };
                  g.result = hijRes;
                  const pHij = FS.UI.ev.over({ result: hijRes }, g);
                  const hijFakeTitle = await waitFor(() => {
                    const t = (document.querySelector('#endgame-fx .eg-title') || {}).textContent || '';
                    return t === '軍情大捷' ? t : '';
                  }, 3000);
                  const hijFinalTitle = await waitFor(() => {
                    const t = (document.querySelector('#endgame-fx .eg-title') || {}).textContent || '';
                    return t === '特工截胡奪勝' ? t : '';
                  }, 4500);
                  const egEl3 = document.getElementById('endgame-fx');
                  if (egEl3) egEl3.click();
                  await pHij;
                  const hijCleaned = !document.getElementById('endgame-fx') && !document.getElementById('modal').classList.contains('hidden');

                  return {
                    hasGsapAndThree, winHasGL, winCharCount, winTitle, winModalOpen, winCleaned,
                    loseNoir, loseTitle, loseCleaned,
                    hijFakeTitle, hijFinalTitle, hijCleaned
                  };
                }""")
                self.assertTrue(res["hasGsapAndThree"], f"{label}: GSAP 3 + slim Three.js must lazy-load cleanly: {res}")
                self.assertTrue(res["winHasGL"] and res["winCharCount"] == 4, f"{label}: WebGL canvas + 4 staggered chars expected: {res}")
                self.assertEqual(res["winTitle"], "軍情大捷", f"{label}: victory banner mismatch: {res}")
                self.assertTrue(res["winModalOpen"] and res["winCleaned"], f"{label}: click-to-skip must clean up and show result modal: {res}")
                self.assertTrue(res["loseNoir"], f"{label}: defeat must enable noir filter: {res}")
                self.assertEqual(res["loseTitle"], "行動失敗", f"{label}: defeat banner mismatch: {res}")
                self.assertTrue(res["loseCleaned"], f"{label}: defeat cleanup must clear noir/overlay: {res}")
                self.assertEqual(res["hijFakeTitle"], "軍情大捷", f"{label}: hijack must fake-out intercepted camp first: {res}")
                self.assertEqual(res["hijFinalTitle"], "特工截胡奪勝", f"{label}: hijack must flip to 特工截胡奪勝: {res}")
                self.assertTrue(res["hijCleaned"], f"{label}: hijack must clean up and open result modal: {res}")
                self.assertEqual(failed_http, [], f"{label}: HTTP errors: {failed_http}")
                self.assertEqual(errors, [], f"{label}: Page errors: {errors}")
            finally:
                ctx.close()


if __name__ == "__main__":
    unittest.main(verbosity=2)




