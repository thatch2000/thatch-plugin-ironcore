// SPDX-FileCopyrightText: Malte Janduda
// SPDX-License-Identifier: Apache-2.0

// The repository is public: nothing in it may come from a real IronCore
// or a real person's setup. Examples use the namespace demo, the zones
// zone-a and zone-b, example.com and the documentation addresses
// (192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24, 10.0.0.0/8).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  if (['.git', 'node_modules', 'dist'].includes(e.name)) return [];
  const p = path.join(dir, e.name);
  return e.isDirectory() ? files(p) : [p];
});
const texts = files(root).filter((f) => /\.(js|json|md|yml|css|txt)$/.test(f) && !f.endsWith('privacy.test.js')).map((f) => [path.relative(root, f), fs.readFileSync(f, 'utf8')]);

test('no mail address but example.com', () => {
  for (const [f, text] of texts) {
    for (const [mail] of text.matchAll(/[\w.+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}/gi)) {
      assert.match(mail, /@(example\.com|anthropic\.com)$|^noreply@/, `${f}: ${mail}`);
    }
  }
});

test('no public address but the documentation ranges', () => {
  for (const [f, text] of texts) {
    for (const [ip] of text.matchAll(/\b(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\b/g)) {
      const ok = /^(10\.|127\.|0\.0\.0\.0|192\.0\.2\.|198\.51\.100\.|203\.0\.113\.)/.test(ip);
      assert.ok(ok, `${f}: ${ip}`);
    }
  }
});

test('no real names: hosts, namespaces, zones, landscapes, companies', () => {
  // Real names are not listed here, since this file is public too: a
  // maintainer keeps them in .privacy-local (one pattern a line, not in git).
  const local = new URL('../.privacy-local', import.meta.url);
  const extra = fs.existsSync(local) ? fs.readFileSync(local, 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')) : [];
  const banned = new RegExp(['\\bkube-system\\b.*secret', ...extra].join('|'), 'i');
  for (const [f, text] of texts) {
    if (f === 'LICENSE') continue;
    const hit = banned.exec(text.replace(/SPDX-FileCopyrightText: Malte Janduda/g, ''));
    assert.equal(hit, null, `${f}: ${hit && hit[0]}`);
  }
});

test('namespaces in examples are demo', () => {
  for (const [f, text] of texts) {
    for (const [, ns] of text.matchAll(/kubectl -n ([a-z0-9-]+)/g)) assert.equal(ns, 'demo', f);
    if (/\.(md|yml)$/.test(f)) for (const [, ns] of text.matchAll(/namespace: ([a-z0-9-]+) \}/g)) assert.equal(ns, 'demo', f);
  }
});
