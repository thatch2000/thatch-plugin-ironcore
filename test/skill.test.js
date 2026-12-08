// SPDX-FileCopyrightText: Malte Janduda
// SPDX-License-Identifier: Apache-2.0

// The skill for Claude: a Claude Code skill (SKILL.md with name and
// description), Markdown only, small, in the package, and saying the
// rules that matter.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { files } from '../scripts/build.js';
import { host } from './host.js';

const root = new URL('..', import.meta.url).pathname;
const m = JSON.parse(fs.readFileSync(path.join(root, 'thatch-plugin.json'), 'utf8'));
const dir = path.join(root, 'skills', 'ironcore');
const all = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? all(path.join(d, e.name)) : [path.join(d, e.name)]));
const skill = fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf8');
const text = all(dir).map((f) => fs.readFileSync(f, 'utf8')).join('\n');

test('SKILL.md: YAML frontmatter with its name and when it applies', () => {
  const fm = /^---\n([\s\S]*?)\n---\n/.exec(skill);
  assert.ok(fm, 'frontmatter first');
  assert.match(fm[1], /^name: ironcore$/m);
  const desc = fm[1].slice(fm[1].indexOf('description:'));
  for (const w of ['Machines', 'Volumes', 'Networks', 'VirtualIPs', 'LoadBalancers', 'NATGateways', 'Buckets']) assert.ok(desc.includes(w), w);
  assert.ok(desc.length < 1024, 'a short description');
});

test('Markdown only, nothing that runs, under 256 KB', () => {
  let size = 0;
  for (const f of all(dir)) {
    assert.match(f, /\.md$/, f);
    const st = fs.statSync(f);
    assert.equal(st.mode & 0o111, 0, `${f} is not executable`);
    size += st.size;
    const body = fs.readFileSync(f, 'utf8');
    assert.ok(!body.startsWith('#!'), f);
  }
  assert.ok(size < 256 * 1024, `${size} bytes`);
});

test('its links lead to its own files', () => {
  for (const [, link] of skill.matchAll(/\]\((references\/[^)]+)\)/g)) assert.ok(fs.existsSync(path.join(dir, link)), link);
});

test('it says the rules: confirmed changes only, no Secret values, whose machine it is', () => {
  assert.match(text, /propose_change/);
  assert.match(text, /confirm/);
  assert.match(text, /Never read a Secret's values/);
  assert.match(text, /Ignition is a reference/);
  assert.match(text, /Whose machine is it\?/);
  assert.match(text, /shoot--/);
  assert.match(text, /Without Thatch \(kubectl\)/i);
});

test('it names each of the plugin\'s actions, and only those', () => {
  const ids = m.contributions.actions.map((a) => a.id);
  for (const id of ids) assert.ok(skill.includes(`\`${id}\``), id);
  for (const [, id] of skill.matchAll(/^\| `([a-z-]+)`/gm)) assert.ok(ids.includes(id), id);
});

test('the manifest names it, and the package holds it', () => {
  assert.deepEqual(m.contributions.skills, [{ id: 'ironcore', path: 'skills/ironcore' }]);
  const names = files().files.map((f) => f.name);
  for (const f of all(dir)) assert.ok(names.includes(path.relative(root, f)), f);
});

test('Thatch\'s own check of a package\'s skills finds nothing wrong', { skip: host && host.skills ? false : 'no Thatch with skills (set THATCH_SRC)' }, () => {
  const pkg = files().files.map((f) => ({ path: f.name, bytes: [...f.data], mode: 0o644 }));
  assert.deepEqual(host.skills.problems(m, pkg), []);
  assert.equal(host.skills.frontmatter(skill).name, 'ironcore');
});
