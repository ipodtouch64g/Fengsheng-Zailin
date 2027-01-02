import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { execSync } from 'node:child_process';

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function getBaselineRef(repoRoot) {
  // Prefer original upstream/main (pre-optimization monolith), else main (pre-modularization monolith)
  for (const ref of ['upstream/main', 'main']) {
    try {
      const html = execSync(`git show ${ref}:index.html`, {
        cwd: repoRoot,
        maxBuffer: 64 * 1024 * 1024,
        stdio: ['ignore', 'pipe', 'ignore']
      }).toString('utf8');
      if (html.includes('FS.ASSETS')) return { ref, html };
    } catch {
      // Try next ref
    }
  }
  return null;
}

export function extractScriptsFromHtml(html, baseDir = null) {
  const scripts = [];
  const lazy = [];
  const stripQ = (u) => u.split('?')[0];
  if (baseDir) {
    const preRe = /<link\b[^>]*rel=["']prefetch["'][^>]*as=["']script["'][^>]*href=["']([^"']+)["'][^>]*>/gi;
    let pm;
    while ((pm = preRe.exec(html)) !== null) {
      const rel = stripQ(pm[1]);
      if (rel.startsWith('js/vendor/')) continue;
      lazy.push({ name: rel, code: fs.readFileSync(path.join(baseDir, rel), 'utf8') });
    }
  }
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const attrs = m[1] || '';
    const srcMatch = attrs.match(/\bsrc=["']([^"']+)["']/i);
    if (srcMatch) {
      if (!baseDir) throw new Error(`External script ${srcMatch[1]} requires baseDir`);
      const rel = stripQ(srcMatch[1]);
      if (rel === 'js/app/main.js' && lazy.length) {
        scripts.push(...lazy);
        lazy.length = 0;
      }
      const filePath = path.join(baseDir, rel);
      scripts.push({ name: rel, code: fs.readFileSync(filePath, 'utf8') });
    } else if (m[2].trim()) {
      scripts.push({ name: `inline_${scripts.length}.js`, code: m[2] });
    }
  }
  if (lazy.length) scripts.push(...lazy);
  return scripts;
}

export function loadFSIntoVM(scripts, { seed = null } = {}) {
  const prng = seed != null ? mulberry32(seed) : null;
  const blobStore = new Map();
  let blobSeq = 0;

  class MockBlob {
    constructor(parts, opts = {}) {
      this.parts = parts;
      this.type = opts.type || '';
      const bufs = parts.map((p) => (p instanceof Uint8Array ? Buffer.from(p) : Buffer.from(String(p))));
      this.buffer = Buffer.concat(bufs);
      this.size = this.buffer.length;
    }
  }

  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    innerWidth: 1024,
    innerHeight: 768,
    atob: (b64) => Buffer.from(b64, 'base64').toString('binary'),
    btoa: (bin) => Buffer.from(bin, 'binary').toString('base64'),
    TextEncoder,
    TextDecoder,
    CompressionStream,
    DecompressionStream,
    Blob: MockBlob,
    URL: {
      createObjectURL(blob) {
        const u = `blob:mock/${++blobSeq}`;
        blobStore.set(u, blob);
        return u;
      },
      revokeObjectURL(u) {
        blobStore.delete(u);
      }
    },
    location: { href: 'http://localhost/', protocol: 'http:' },
    navigator: { userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)', maxTouchPoints: 5 },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    addEventListener() {},
    removeEventListener() {},
    localStorage: {
      _m: new Map(),
      getItem(k) { return this._m.has(k) ? this._m.get(k) : null; },
      setItem(k, v) { this._m.set(k, String(v)); },
      removeItem(k) { this._m.delete(k); }
    },
    document: {
      documentElement: { classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, style: { setProperty() {} } },
      addEventListener() {},
      removeEventListener() {},
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      hidden: false
    }
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;

  const ctx = vm.createContext(sandbox);
  if (prng) {
    sandbox.__rand = prng;
    vm.runInContext('Math.random = __rand;', ctx);
  }
  for (const s of scripts) {
    new vm.Script(s.code, { filename: s.name }).runInContext(ctx);
  }
  return { FS: sandbox.FS, prng, blobStore };
}
