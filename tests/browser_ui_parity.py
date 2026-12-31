#!/usr/bin/env python3
"""
Real Chromium UI Parity & Optimization Unit Tests (Tablet 1024x768 touch emulation).
Compares original `main:index.html` vs optimized `index.html` side by side.
Run: python3 tests/browser_ui_parity.py
"""
import http.server
import os
import socketserver
import subprocess
import tempfile
import threading
import unittest
from pathlib import Path
from playwright.sync_api import sync_playwright

REPO_ROOT = Path(__file__).resolve().parent.parent


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format, *args):
        pass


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
  // Deterministic PRNG injected before page scripts run when ?seed= is present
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
        cls.tmpdir = tempfile.TemporaryDirectory()
        tmp_path = Path(cls.tmpdir.name)
        orig_bytes = subprocess.check_output(
            ["git", "show", "main:index.html"], cwd=str(REPO_ROOT)
        )
        (tmp_path / "orig.html").write_bytes(orig_bytes)
        (tmp_path / "opt.html").write_bytes((REPO_ROOT / "index.html").read_bytes())

        handler = lambda *a, **kw: QuietHandler(*a, directory=str(tmp_path), **kw)
        cls.server = ThreadedHTTPServer(("127.0.0.1", 0), handler)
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
        cls.tmpdir.cleanup()

    def new_tablet_page(self, url, seed=None):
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
        page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
        page.on("console", lambda m: errors.append(f"console.{m.type}: {m.text}") if m.type == "error" else None)
        full_url = f"{self.base_url}/{url}" + (f"?seed={seed}" if seed is not None else "")
        page.goto(full_url, wait_until="load")
        page.wait_for_selector("#btn-start", state="visible")
        return ctx, page, errors

    def test_01_menu_modals_and_audio_lifecycle(self):
        ctx, page, errors = self.new_tablet_page("opt.html")
        try:
            # No extra Eco toggle button; menu stays identical to original
            self.assertEqual(page.locator("#btn-eco").count(), 0)

            # BGM lazy load & zero eager AudioContext
            bgm_info = page.evaluate("(() => { const a = document.getElementById('bgm'); return { preload: a.getAttribute('preload'), src: a.getAttribute('src') || '', paused: a.paused, ac: window.__acCreated }; })()")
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

            self.assertEqual(errors, [], f"Unexpected console/page errors: {errors}")
        finally:
            ctx.close()

    def test_02_coordinate_and_dom_state_parity_vs_main(self):
        """
        Start identical deterministic 5P games in orig.html and opt.html, run 3 full AI-driven turns
        through the real UI layer, and assert identical DOM state & sub-pixel bounding boxes for
        frames, hand cards, and translate3d-positioned #transit at every seat.
        """
        def run_ui_session(filename):
            ctx, page, errors = self.new_tablet_page(filename, seed=2026)
            try:
                # Speed up UI animations so multi-turn real UI simulation runs quickly and deterministically
                page.evaluate("""() => {
                  // Disable eco for pixel-exact layout parity comparison
                  document.documentElement.classList.remove('eco');
                  FS.UI.fx = 0.05;
                  FS.UI.speed = 0.05;
                  // Mute audio so headless playback never blocks
                  const s = JSON.parse(localStorage.getItem('fs-html-settings') || '{}');
                  s.mute = true; s.voice = 0; s.players = 5; s.roles = 1; s.markers = 1; s.agents = 1; s.start = 'human';
                  localStorage.setItem('fs-html-settings', JSON.stringify(s));
                }""")
                page.reload(wait_until="load")
                page.evaluate("() => { document.documentElement.classList.remove('eco'); FS.UI.fx = 0.05; FS.UI.speed = 0.05; }")

                # Start deterministic 5P match driven by AI on all seats (so both pages execute identical turns)
                snap = page.evaluate("""async () => {
                  const g = new FS.Game({ players: 5, markers: true, roles: false, agents: false, humanSeat: 0, startSeat: 0, maxTurns: 4, strict: true });
                  g.setup();
                  // Drive all 5 seats with identical AI controller while rendering through real FS.UI!
                  g.players.forEach(p => { p.ctrl = FS.AI.controller; p.aiLevel = 'normal'; });
                  FS.AI.attach(g);
                  FS.Main.game = g;
                  FS.Main.show('game');
                  FS.UI.init(g, { humanSeat: 0 });
                  await g.start();
                  await new Promise(r => setTimeout(r, 220));

                  // Capture bounding boxes of all player frames and hand cards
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

                  // Test #transit positioning at every seat with transition disabled for immediate final coordinate read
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

                  // Exercise flyGroup (with flymore n=5), flyBacks, and skillPop
                  await FS.UI.flyGroup({ x: 300, y: 300 }, { x: 700, y: 400 }, 5, null, { ms: 20 });
                  await FS.UI.flyBacks(0, 1, 2);
                  FS.UI.skillPop(1, 'suanji');

                  return {
                    frames,
                    handCards,
                    transitRects,
                    deckText: document.getElementById('deckinfo').textContent.trim(),
                    phaseText: document.getElementById('phases').textContent.trim(),
                    logCount: document.getElementById('log').children.length,
                    logTexts: Array.from(document.getElementById('log').children).map(e => e.textContent.trim()),
                    remainingAssets: Object.keys(FS.ASSETS).length,
                    acCreated: window.__acCreated
                  };
                }""")
                self.assertEqual(errors, [], f"Errors in {filename}: {errors}")
                return snap
            finally:
                ctx.close()

        orig = run_ui_session("orig.html")
        opt = run_ui_session("opt.html")

        # 1. Exact DOM content parity
        self.assertEqual(opt["deckText"], orig["deckText"])
        self.assertEqual(opt["phaseText"], orig["phaseText"])
        self.assertEqual(opt["logTexts"], orig["logTexts"])
        self.assertEqual(len(opt["frames"]), len(orig["frames"]))
        for f_opt, f_orig in zip(opt["frames"], orig["frames"]):
            for k in ("seat", "name", "hand", "r", "b", "k", "chipIds"):
                self.assertEqual(f_opt[k], f_orig[k], f"Frame field {k} mismatch at seat {f_orig['seat']}")
            for axis in ("x", "y", "w", "h"):
                self.assertAlmostEqual(f_opt["rect"][axis], f_orig["rect"][axis], delta=0.5, msg=f"Frame rect {axis} mismatch")

        # 2. Exact hand card parity
        self.assertEqual([c["cid"] for c in opt["handCards"]], [c["cid"] for c in orig["handCards"]])
        for c_opt, c_orig in zip(opt["handCards"], orig["handCards"]):
            for axis in ("x", "y", "w", "h"):
                self.assertAlmostEqual(c_opt["rect"][axis], c_orig["rect"][axis], delta=0.5, msg=f"Hand card rect {axis} mismatch")

        # 3. Exact #transit translate3d vs left/top bounding box parity across all 5 seats!
        for t_opt, t_orig in zip(opt["transitRects"], orig["transitRects"]):
            for axis in ("x", "y", "w", "h"):
                self.assertAlmostEqual(
                    t_opt["rect"][axis], t_orig["rect"][axis], delta=0.5,
                    msg=f"#transit rect {axis} mismatch at seat {t_orig['seat']}: opt={t_opt['rect']} orig={t_orig['rect']}"
                )

        # 4. Memory release & AudioContext check
        self.assertEqual(orig["remainingAssets"], 199)
        self.assertLess(opt["remainingAssets"], 199, "Optimized build must release decoded base64 strings from FS.ASSETS")
        self.assertEqual(opt["acCreated"], 0, "Optimized build must not eagerly create AudioContext")

    def test_03_zero_infinite_animations_and_background_pause(self):
        ctx, page, errors = self.new_tablet_page("opt.html", seed=99)
        try:
            # Start a real game and force warn, pickable, and dirpick SVG flow states
            res = page.evaluate("""() => {
              const g = new FS.Game({ players: 5, markers: true, roles: true, agents: true, humanSeat: 0, startSeat: 0 });
              g.setup();
              FS.Main.game = g;
              FS.Main.show('game');
              FS.UI.init(g, { humanSeat: 0 });
              // Force black >= 2 warning on player 0 and player 1, plus pickable state
              g.players[0].intel.push(FS.Cards.find(c => c.color === 'black'), FS.Cards.filter(c => c.color === 'black')[1]);
              g.players[1].intel.push(FS.Cards.filter(c => c.color === 'black')[2], FS.Cards.filter(c => c.color === 'black')[3]);
              FS.UI.tgt = { seats: [1, 2], cb() {} };
              FS.UI.renderAll();

              const infCount = document.getAnimations().filter(a => {
                const t = a.effect && a.effect.getComputedTiming && a.effect.getComputedTiming();
                return t && t.iterations === Infinity;
              }).length;

              // Simulate tab going to background
              Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
              document.dispatchEvent(new Event('visibilitychange'));
              const bgPaused = document.documentElement.classList.contains('bg-paused');
              const animPlayState = getComputedStyle(document.querySelector('.st.k.warn')).animationPlayState;

              // Restore foreground
              Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
              document.dispatchEvent(new Event('visibilitychange'));
              const bgResumed = !document.documentElement.classList.contains('bg-paused');

              return { infCount, bgPaused, animPlayState, bgResumed };
            }""")
            self.assertEqual(res["infCount"], 0, "Zero infinite animations expected during gameplay")
            self.assertTrue(res["bgPaused"], "html.bg-paused must be set when tab hides")
            self.assertEqual(res["animPlayState"], "paused")
            self.assertTrue(res["bgResumed"], "html.bg-paused must clear when tab resumes")
            self.assertEqual(errors, [])
        finally:
            ctx.close()

    def test_04_tutorial_spotlight_caching_eliminates_idle_svg_rebuilds(self):
        def measure_tut_mutations(filename):
            ctx, page, errors = self.new_tablet_page(filename, seed=7)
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
                self.assertEqual(errors, [], f"Errors in {filename} tutorial: {errors}")
                return mutations
            finally:
                ctx.close()

        orig_muts = measure_tut_mutations("orig.html")
        opt_muts = measure_tut_mutations("opt.html")
        self.assertGreater(orig_muts, 10, f"Expected baseline tutorial to rebuild SVG repeatedly, got {orig_muts}")
        self.assertEqual(opt_muts, 0, f"Expected 0 idle SVG mutations in optimized tutorial, got {opt_muts}")


if __name__ == "__main__":
    unittest.main(verbosity=2)
