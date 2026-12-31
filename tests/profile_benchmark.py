#!/usr/bin/env python3
"""
Before vs After Real Chromium CDP Profiler for Fengsheng-Zailin (Tablet 1024x768 @2x).

Captures:
- Real Chrome DevTools Trace JSONs (*.trace.json) compatible with Chrome DevTools & Perfetto UI
- Real V8 CPU Profiles (*.cpuprofile) compatible with Chrome DevTools & Speedscope
- CDP Performance.getMetrics deltas (LayoutCount, RecalcStyleCount, ScriptDuration, TaskDuration, JSHeapUsedSize, etc.)
- Trace event histograms (UpdateLayoutTree, Layout, Paint, CompositeLayers, UpdateLayerTree, EvaluateScript)
- DOM MutationObserver churn, infinite CSS animations, GPU filter/backdrop-filter counts, AudioContext creation

Usage:
  python3 tests/profile_benchmark.py --out-dir <output_dir>
"""
import argparse
import collections
import http.server
import json
import os
import socketserver
import subprocess
import tempfile
import threading
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

REPO_ROOT = Path(__file__).resolve().parent.parent


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format, *args):
        pass


class ThreadedHTTPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True


INIT_HOOK = r"""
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
    let a = (parseInt(params.get('seed'), 10) || 2026) >>> 0;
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


def get_cdp_metrics(cdp):
    raw = cdp.send("Performance.getMetrics")["metrics"]
    return {m["name"]: m["value"] for m in raw}


def summarize_trace(events):
    counts = collections.Counter()
    dur_us = collections.Counter()
    forced_reflows = 0
    for ev in events:
        name = ev.get("name", "")
        ph = ev.get("ph", "")
        if ph in ("X", "B", "I"):
            counts[name] += 1
        if ph == "X" and "dur" in ev:
            dur_us[name] += ev["dur"]
        if name in ("Layout", "UpdateLayoutTree") and ev.get("args", {}).get("beginData", {}).get("stackTrace"):
            forced_reflows += 1

    keys = [
        "UpdateLayoutTree",
        "Layout",
        "Paint",
        "PrePaint",
        "Layerize",
        "Commit",
        "CompositeLayers",
        "UpdateLayerTree",
        "FunctionCall",
        "FireAnimationFrame",
        "TimerFire",
        "RasterTask",
    ]
    return {
        "totalEvents": len(events),
        "forcedReflows": forced_reflows,
        "counts": {k: counts[k] for k in keys},
        "durMs": {k: round(dur_us[k] / 1000.0, 2) for k in keys},
    }


def collect_trace_events(page, cdp, action_fn):
    state = {"done": False, "stream": None}

    def on_complete(params):
        state["stream"] = params.get("stream")
        state["done"] = True

    cdp.on("Tracing.tracingComplete", on_complete)
    cdp.send(
        "Tracing.start",
        {
            "categories": ",".join(
                [
                    "devtools.timeline",
                    "disabled-by-default-devtools.timeline",
                    "blink.user_timing",
                ]
            ),
            "transferMode": "ReturnAsStream",
        },
    )
    res = action_fn()
    cdp.send("Tracing.end")
    deadline = time.monotonic() + 20.0
    while not state["done"] and time.monotonic() < deadline:
        page.wait_for_timeout(50)

    chunks = []
    if state["stream"]:
        while True:
            part = cdp.send("IO.read", {"handle": state["stream"]})
            chunks.append(part.get("data", ""))
            if part.get("eof"):
                break
        cdp.send("IO.close", {"handle": state["stream"]})

    raw = "".join(chunks)
    if not raw:
        return res, []
    parsed = json.loads(raw)
    events = parsed.get("traceEvents", parsed) if isinstance(parsed, dict) else parsed
    return res, events


def profile_variant(browser, base_url, variant_key, filename, force_eco, out_dir):
    ctx = browser.new_context(
        viewport={"width": 1024, "height": 768},
        has_touch=True,
        is_mobile=False,
        device_scale_factor=2,
        user_agent="Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
    )
    ctx.add_init_script(INIT_HOOK)
    page = ctx.new_page()
    cdp = ctx.new_cdp_session(page)
    cdp.send("Performance.enable")
    cdp.send("Profiler.enable")
    cdp.send("HeapProfiler.enable")

    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)

    t0 = time.perf_counter()
    page.goto(f"{base_url}/{filename}?seed=2026", wait_until="load")
    page.wait_for_selector("#btn-start", state="visible")
    load_ms = round((time.perf_counter() - t0) * 1000.0, 1)
    print(f"  [{variant_key}] loaded in {load_ms}ms", flush=True)

    # Apply requested Eco setting for opt variants
    if force_eco is True:
        page.evaluate("() => { document.documentElement.classList.add('eco'); }")
    elif force_eco is False:
        page.evaluate("() => { document.documentElement.classList.remove('eco'); }")

    # Configure silent/fast settings for deterministic gameplay profiling
    page.evaluate("""() => {
      FS.UI.fx = 0.05;
      FS.UI.speed = 0.05;
      const a = document.getElementById('bgm');
      if (a) a.muted = true;
      FS.UI.voiceVol = 0;
    }""")

    # Menu idle stats
    menu_info = page.evaluate("""() => {
      const a = document.getElementById('bgm');
      const bf = getComputedStyle(document.querySelector('#menu-panel'), '::after').backdropFilter;
      return {
        ecoClass: document.documentElement.classList.contains('eco'),
        menuBackdropFilter: bf,
        bgmPreload: a ? (a.getAttribute('preload') || 'auto') : null,
        bgmSrcLoaded: !!(a && a.getAttribute('src')),
        acCreatedOnLoad: window.__acCreated
      };
    }""")

    # ---------------- Scenario A: Active 5P Roles Gameplay (6 turns) ----------------
    print(f"  [{variant_key}] Scenario A: active 5P roles gameplay...", flush=True)
    cdp.send("HeapProfiler.collectGarbage")
    m_before = get_cdp_metrics(cdp)
    cdp.send("Profiler.start")

    def run_active_gameplay():
        return page.evaluate("""async () => {
          const st = document.getElementById('stage');
          let domMutations = 0, childListMut = 0, attrMut = 0, charMut = 0;
          const obs = new MutationObserver(ms => {
            domMutations += ms.length;
            for (const m of ms) {
              if (m.type === 'childList') childListMut += m.addedNodes.length + m.removedNodes.length;
              else if (m.type === 'attributes') attrMut++;
              else if (m.type === 'characterData') charMut++;
            }
          });
          obs.observe(st, { childList: true, subtree: true, attributes: true, characterData: true });

          // Wrap UI.fitText to count forced-reflow text fit invocations
          let fitCalls = 0;
          const origFit = FS.UI.fitText;
          FS.UI.fitText = function() { fitCalls++; return origFit.apply(this, arguments); };

          // Auto-acknowledge blocking skill-intro / identity / gridPick popups so AI match runs continuously
          const origToastWait = FS.UI.toastWait;
          const origShowId = FS.UI.showIdentity;
          const origGridPick = FS.UI.gridPick;
          const origModal = FS.UI.modal;
          FS.UI.toastWait = () => Promise.resolve();
          FS.UI.showIdentity = () => Promise.resolve();
          FS.UI.gridPick = (_t, _it, btns) => Promise.resolve(btns && btns[0] ? btns[0].value : true);
          FS.UI.modal = () => Promise.resolve(null);

          const g = new FS.Game({ players: 5, markers: true, roles: true, agents: true, humanSeat: 0, startSeat: 0, maxTurns: 8, strict: true });
          g.setup();
          g.players.forEach(p => { p.ctrl = FS.AI.controller; p.aiLevel = 'normal'; });
          FS.AI.attach(g);
          FS.Main.game = g;
          FS.Main.show('game');
          FS.UI.init(g, { humanSeat: 0 });
          await g.start();
          await new Promise(r => setTimeout(r, 150));
          obs.disconnect();

          FS.UI.toastWait = origToastWait;
          FS.UI.showIdentity = origShowId;
          FS.UI.gridPick = origGridPick;
          FS.UI.modal = origModal;

          return {
            turns: g.turnNo,
            domMutations,
            childListMut,
            attrMut,
            charMut,
            fitCalls,
            logLines: g.logLines.length,
            remainingAssets: Object.keys(FS.ASSETS || {}).length,
            acCreatedAfterGame: window.__acCreated
          };
        }""")

    gameplay_js, gameplay_trace = collect_trace_events(page, cdp, run_active_gameplay)
    print(f"  [{variant_key}] Scenario A done: {len(gameplay_trace)} trace events, {gameplay_js['domMutations']} DOM muts", flush=True)
    cpu_profile = cdp.send("Profiler.stop")["profile"]
    m_after = get_cdp_metrics(cdp)

    # Save real Chrome DevTools trace + V8 CPU profile
    (out_dir / f"{variant_key}_gameplay.trace.json").write_text(
        json.dumps({"traceEvents": gameplay_trace}, separators=(",", ":")),
        encoding="utf-8",
    )
    (out_dir / f"{variant_key}_gameplay.cpuprofile").write_text(
        json.dumps(cpu_profile, separators=(",", ":")),
        encoding="utf-8",
    )

    gameplay_metrics = {
        "layoutCount": int(round(m_after["LayoutCount"] - m_before["LayoutCount"])),
        "recalcStyleCount": int(round(m_after["RecalcStyleCount"] - m_before["RecalcStyleCount"])),
        "layoutDurationMs": round((m_after["LayoutDuration"] - m_before["LayoutDuration"]) * 1000.0, 2),
        "recalcStyleDurationMs": round((m_after["RecalcStyleDuration"] - m_before["RecalcStyleDuration"]) * 1000.0, 2),
        "scriptDurationMs": round((m_after["ScriptDuration"] - m_before["ScriptDuration"]) * 1000.0, 2),
        "taskDurationMs": round((m_after["TaskDuration"] - m_before["TaskDuration"]) * 1000.0, 2),
        "nodes": int(m_after["Nodes"]),
        "jsHeapUsedMB": round(m_after["JSHeapUsedSize"] / (1024 * 1024), 2),
        "js": gameplay_js,
        "trace": summarize_trace(gameplay_trace),
    }

    # ---------------- Scenario B: Mid-Game Idle / Thinking State (4.0s with warn + pickable active) ----------------
    page.evaluate("""() => {
      const g = FS.Main.game;
      if (!g) return;
      g.result = null;
      const blacks = FS.Cards.filter(c => c.color === 'black');
      g.players[0].alive = true;
      g.players[1].alive = true;
      g.players[0].intel = [blacks[0], blacks[1]];
      g.players[1].intel = [blacks[2], blacks[3]];
      g.turn = { seat: 0, phase: 'main1', locked: new Set() };
      FS.UI.tgt = { seats: [1, 2, 3], cb() {} };
      FS.UI.renderAll();
    }""")
    page.wait_for_timeout(300)

    m_idle0 = get_cdp_metrics(cdp)

    def run_idle_thinking():
        # Wait 4.0s while user thinks (with warning + pickable states visible)
        info_start = page.evaluate("""() => {
          const allAnims = document.getAnimations();
          const infAnims = allAnims.filter(a => {
            const t = a.effect && a.effect.getComputedTiming && a.effect.getComputedTiming();
            return t && t.iterations === Infinity && a.playState === 'running';
          });
          // Count elements with active CSS filter or backdrop-filter
          let filterEls = 0, backdropEls = 0;
          document.querySelectorAll('#stage *').forEach(el => {
            if (!el.offsetParent && el.id !== 'me') return;
            const cs = getComputedStyle(el);
            if (cs.filter && cs.filter !== 'none') filterEls++;
            if (cs.backdropFilter && cs.backdropFilter !== 'none') backdropEls++;
          });
          return {
            totalAnimations: allAnims.length,
            infiniteAnimations: infAnims.length,
            infiniteNames: infAnims.map(a => a.animationName || 'unnamed'),
            filterElements: filterEls,
            backdropFilterElements: backdropEls
          };
        }""")
        page.wait_for_timeout(4000)
        info_end = page.evaluate("""() => {
          const infAnims = document.getAnimations().filter(a => {
            const t = a.effect && a.effect.getComputedTiming && a.effect.getComputedTiming();
            return t && t.iterations === Infinity && a.playState === 'running';
          });
          return { infiniteAnimationsAfter4s: infAnims.length };
        }""")
        return {**info_start, **info_end}

    idle_js, idle_trace = collect_trace_events(page, cdp, run_idle_thinking)
    m_idle1 = get_cdp_metrics(cdp)

    (out_dir / f"{variant_key}_idle.trace.json").write_text(
        json.dumps({"traceEvents": idle_trace}, separators=(",", ":")),
        encoding="utf-8",
    )

    idle_metrics = {
        "durationSec": 4.0,
        "layoutCount": int(round(m_idle1["LayoutCount"] - m_idle0["LayoutCount"])),
        "recalcStyleCount": int(round(m_idle1["RecalcStyleCount"] - m_idle0["RecalcStyleCount"])),
        "layoutDurationMs": round((m_idle1["LayoutDuration"] - m_idle0["LayoutDuration"]) * 1000.0, 2),
        "recalcStyleDurationMs": round((m_idle1["RecalcStyleDuration"] - m_idle0["RecalcStyleDuration"]) * 1000.0, 2),
        "scriptDurationMs": round((m_idle1["ScriptDuration"] - m_idle0["ScriptDuration"]) * 1000.0, 2),
        "taskDurationMs": round((m_idle1["TaskDuration"] - m_idle0["TaskDuration"]) * 1000.0, 2),
        "js": idle_js,
        "trace": summarize_trace(idle_trace),
    }

    # ---------------- Scenario C: Tutorial Spotlight Idle (3.0s reading step 1) ----------------
    page.evaluate("() => { FS.Tut.start('b-table'); }")
    page.wait_for_selector("#tutbox:not(.hidden)")
    page.wait_for_timeout(350)
    m_tut0 = get_cdp_metrics(cdp)

    def run_tutorial_idle():
        return page.evaluate("""() => new Promise(resolve => {
          const dim = document.getElementById('tutdim');
          let svgMutations = 0;
          const obs = new MutationObserver(ms => { svgMutations += ms.length; });
          obs.observe(dim, { childList: true, subtree: true, attributes: true });
          setTimeout(() => { obs.disconnect(); resolve({ svgMutations }); }, 3000);
        })""")

    tut_js, tut_trace = collect_trace_events(page, cdp, run_tutorial_idle)
    m_tut1 = get_cdp_metrics(cdp)
    page.evaluate("() => { if (FS.Tut) FS.Tut.stop(); }")

    tutorial_metrics = {
        "durationSec": 3.0,
        "layoutCount": int(round(m_tut1["LayoutCount"] - m_tut0["LayoutCount"])),
        "recalcStyleCount": int(round(m_tut1["RecalcStyleCount"] - m_tut0["RecalcStyleCount"])),
        "taskDurationMs": round((m_tut1["TaskDuration"] - m_tut0["TaskDuration"]) * 1000.0, 2),
        "js": tut_js,
        "trace": summarize_trace(tut_trace),
    }

    # ---------------- Scenario D: JS Heap After Full Asset Decode ----------------
    cdp.send("HeapProfiler.collectGarbage")
    heap_before_all = round(get_cdp_metrics(cdp)["JSHeapUsedSize"] / (1024 * 1024), 2)
    assets_stat = page.evaluate("""() => {
      const keys = Object.keys(FS.ASSETS || {});
      keys.forEach(k => FS.asset(k));
      return { decodedNow: keys.length, remainingKeys: Object.keys(FS.ASSETS || {}).length };
    }""")
    cdp.send("HeapProfiler.collectGarbage")
    page.wait_for_timeout(100)
    cdp.send("HeapProfiler.collectGarbage")
    heap_after_all = round(get_cdp_metrics(cdp)["JSHeapUsedSize"] / (1024 * 1024), 2)

    memory_metrics = {
        "jsHeapBeforeFullDecodeMB": heap_before_all,
        "jsHeapAfterFullDecodeMB": heap_after_all,
        "remainingBase64Entries": assets_stat["remainingKeys"],
    }

    ctx.close()
    return {
        "variant": variant_key,
        "loadMs": load_ms,
        "menu": menu_info,
        "gameplay": gameplay_metrics,
        "idleThinking": idle_metrics,
        "tutorialIdle": tutorial_metrics,
        "memory": memory_metrics,
        "errors": errors,
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out-dir", default=str(REPO_ROOT / "profile_out"))
    args = parser.parse_args()
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    baseline_bytes = None
    for ref in ("upstream/main", "main"):
        try:
            raw = subprocess.check_output(
                ["git", "show", f"{ref}:index.html"],
                cwd=str(REPO_ROOT),
                stderr=subprocess.DEVNULL,
            )
            if b"FS.ASSETS" in raw:
                baseline_bytes = raw
                break
        except subprocess.CalledProcessError:
            continue
    assert baseline_bytes, "No monolithic baseline git ref found"

    class DualHandler(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *a, **kw):
            super().__init__(*a, directory=str(REPO_ROOT), **kw)

        def log_message(self, format, *args):
            pass

        def do_GET(self):
            if self.path.split("?", 1)[0] == "/__baseline.html":
                self.send_response(200)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(baseline_bytes)))
                self.end_headers()
                self.wfile.write(baseline_bytes)
                return
            super().do_GET()

    server = ThreadedHTTPServer(("127.0.0.1", 0), DualHandler)
    port = server.server_address[1]
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base_url = f"http://127.0.0.1:{port}"

    results = {
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "viewport": "1024x768 @2x (iPad touch emulation)",
        "browser": "Chromium Headless (Playwright + CDP)",
        "variants": {},
    }

    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True)
        for key, fname in [
            ("baseline_main", "__baseline.html"),
            ("optimized", "index.html"),
        ]:
            print(f"[profile] Running {key}...", flush=True)
            results["variants"][key] = profile_variant(browser, base_url, key, fname, None, out_dir)
        browser.close()

    server.shutdown()
    server.server_close()

    summary_path = out_dir / "profile_summary.json"
    summary_path.write_text(json.dumps(results, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"[profile] Wrote {summary_path}", flush=True)
    print(json.dumps(results, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
