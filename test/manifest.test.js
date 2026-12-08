// SPDX-FileCopyrightText: Malte Janduda
// SPDX-License-Identifier: Apache-2.0

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { steps, values, views } from '../src/main.js';
import { manifest as generated } from '../scripts/manifest.js';
import * as fx from './fixtures.js';
import { host, needsHost } from './host.js';

const m = JSON.parse(fs.readFileSync(new URL('../thatch-plugin.json', import.meta.url)));
const c = m.contributions;
const walk = (o, f) => { if (o && typeof o === 'object') { f(o); for (const v of Object.values(o)) walk(v, f); } };
const kindOf = (kind) => c.kinds.find((k) => k.kind === kind);

test('the manifest is the one scripts/manifest.js writes', () => {
  assert.deepEqual(m, JSON.parse(JSON.stringify(generated)), 'run npm run manifest');
});

test('the manifest: its id, Thatch 0.4, IronCore\'s groups', () => {
  assert.equal(m.id, 'maltej.ironcore');
  assert.equal(m.version, '0.1.0');
  assert.equal(m.engines.thatch, '>=0.4.0');
  assert.deepEqual(m.activation.apiGroups, ['compute.ironcore.dev', 'storage.ironcore.dev', 'networking.ironcore.dev', 'ipam.ironcore.dev', 'core.ironcore.dev']);
  assert.equal(c.perspectives.length, 1);
  assert.equal(c.perspectives[0].title, 'IronCore');
  assert.equal(c.perspectives[0].namespace.label, 'Namespace');
  assert.deepEqual(c.perspectives[0].sidebar.map((s) => s.title).filter(Boolean), ['Compute', 'Storage', 'Network', 'Classes and pools']);
  assert.deepEqual(c.skills, [{ id: 'ironcore', path: 'skills/ironcore' }]);
});

test('Thatch\'s validator finds nothing wrong', needsHost, () => {
  assert.deepEqual(host.plugins.problems(m), []);
});

test('what it may do: Secrets by name, and created; nothing it does not use', () => {
  const secrets = m.permissions.kube.filter((r) => r.resources.includes('secrets'));
  for (const r of secrets) {
    const reads = r.verbs.filter((v) => ['get', 'list', 'watch'].includes(v));
    if (reads.length) assert.equal(r.metadataOnly, true, 'a Secret is read by its metadata only');
    assert.ok(!r.verbs.some((v) => ['patch', 'update', 'delete'].includes(v)));
  }
  for (const r of m.permissions.kube) {
    assert.ok(!r.verbs.includes('*') && !r.resources.includes('*') && !r.verbs.includes('update'));
    assert.ok(!r.resources.some((x) => x.includes('/')), 'no subresource: no exec yet');
  }
  // every change step's kind may be changed
  const may = (group, verb) => m.permissions.kube.some((r) => r.group === group && r.verbs.includes(verb));
  for (const a of c.actions) {
    for (const s of a.steps.concat(a.finally || [])) {
      if (s.type !== 'change') continue;
      for (const o of s.objects) {
        const group = o.object ? (o.object.apiVersion.includes('/') ? o.object.apiVersion.split('/')[0] : '') : o.target ? o.target.group : (a.kinds || [])[0].group;
        assert.ok(may(group, o.op), `${a.id}: ${o.op} in ${group || 'core'}`);
      }
    }
  }
});

test('every value, view and form it names is in its code', () => {
  walk(c, (o) => {
    if (typeof o.value === 'string' && o.name) assert.ok(values[o.value], `the value ${o.value}`);
    if (typeof o.view === 'string') assert.ok(views[o.view], `the view ${o.view}`);
    if (typeof o.schemaFrom === 'string') assert.ok(steps[o.schemaFrom], `the form ${o.schemaFrom}`);
  });
});

test('every action and flow it names is declared, and ids are unique', () => {
  const actions = new Set(c.actions.map((a) => a.id));
  const flows = new Set(c.flows.map((f) => f.id));
  assert.equal(actions.size, c.actions.length);
  assert.equal(flows.size, c.flows.length);
  for (const k of c.kinds) for (const n of k.notices || []) if (n.action) assert.ok(actions.has(n.action), n.action);
  for (const f of c.flows) for (const s of f.steps) if (s.action) assert.ok(actions.has(s.action), s.action);
  walk(c.perspectives, (o) => { if (typeof o.flow === 'string') assert.ok(flows.has(o.flow), o.flow); });
  const p = c.perspectives[0];
  const entries = new Set(p.sidebar.flatMap((s) => s.items.map((i) => i.id)));
  walk([p.home, p.homeAll], (o) => { if (typeof o.link === 'string') assert.ok(entries.has(o.link), o.link); });
});

test('the actions the brief asks for', () => {
  const ids = c.actions.map((a) => a.id);
  for (const id of ['power-on', 'power-off', 'restart', 'resize-volume', 'attach-volume', 'detach-volume', 'attach-nic', 'detach-nic', 'assign-public-ip', 'delete-machine', 'delete-volume', 'create-vm', 'create-network', 'create-bucket']) {
    assert.ok(ids.includes(id), id);
  }
  for (const a of c.actions.filter((x) => x.danger)) assert.ok(a.steps.some((s) => s.schemaFrom === 'confirmDeletion' || s.schemaFrom === 'confirmMachineDeletion'), `${a.id}: the name is typed`);
  const restart = c.actions.find((a) => a.id === 'restart');
  assert.deepEqual(restart.steps.filter((s) => s.type === 'change').map((s) => s.objects[0].patch.spec.power), ['Off', 'On']);
  assert.equal(restart.finally[0].objects[0].patch.spec.power, 'On', 'never left off');
});

test('changes to a machine refuse a Gardener cluster\'s nodes', needsHost, () => {
  for (const id of ['power-off', 'restart', 'attach-volume', 'detach-volume', 'attach-nic', 'detach-nic', 'delete-machine']) {
    const a = c.actions.find((x) => x.id === id);
    const check = a.steps.find((s) => s.type === 'check');
    const ok = (o) => (check.predicates || []).every((p) => host.predicate.holds(p, o));
    assert.ok(!ok(fx.shootWorker), id);
    assert.ok(ok(fx.web), id);
  }
});

test('create-vm: what the machine needs, then the machine', () => {
  const a = c.actions.find((x) => x.id === 'create-vm');
  const changes = a.steps.filter((s) => s.type === 'change');
  assert.deepEqual(changes[0].objects.map((o) => o.object.kind), ['Secret', 'Network', 'NATGateway', 'NetworkPolicy', 'NetworkInterface', 'Volume', 'Volume']);
  assert.deepEqual(changes[1].objects.map((o) => o.object.kind), ['Machine']);
  assert.equal(a.steps.at(-1).type, 'follow');
});

test('status rules and words, on synthetic objects', needsHost, () => {
  const label = (kind, o) => {
    const r = kindOf(kind).status.find((x) => host.predicate.holds(x.when, o));
    return r && host.template.renderText(r.label, { object: o });
  };
  assert.equal(label('Machine', fx.web), 'Running');
  assert.equal(label('Machine', fx.stopped), 'Stopped');
  assert.equal(label('Machine', fx.pending), 'Pending');
  assert.equal(label('Machine', { ...fx.web, spec: { ...fx.web.spec, power: 'Off' } }), 'Stopping');
  assert.equal(label('Volume', fx.volumes[0]), 'In use');
  assert.equal(label('Volume', fx.volumes[1]), 'Available');
  assert.equal(label('NetworkInterface', fx.nics[1]), 'Unbound');
  assert.equal(label('VirtualIP', fx.vips[0]), 'Unassigned');
  assert.equal(label('Network', fx.networks[0]), 'Available');
});

test('every template renders on synthetic objects', needsHost, () => {
  const objects = [...fx.machines, ...fx.volumes, ...fx.nics, ...fx.vips, ...fx.networks, ...fx.natGateways, ...fx.policies];
  const env = (o) => ({ object: o, answers: {}, ns: 'demo', steps: { vm: { object: fx.web }, net: { object: fx.networks[0] }, bucket: { object: fx.web } } });
  walk(c, (o) => {
    for (const v of Object.values(o)) {
      if (typeof v !== 'string' || !v.includes('{{')) continue;
      for (const x of objects) assert.doesNotThrow(() => host.template.renderText(v, env(x)), v);
    }
  });
  const pend = c.perspectives[0].pages[0].widgets.filter((w) => w.widget === 'attention').flatMap((w) => w.rules.map((r) => ({ ...r, query: w.query })));
  const first = (o) => pend.find((r) => r.query.kind === o.kind && host.predicate.holds(r.when, o));
  assert.match(host.template.renderText(first(fx.pending).title, { object: fx.pending }), /no pool/);
  assert.equal(first(fx.web), undefined, 'a running machine needs nothing');
  assert.match(host.template.renderText(first(fx.vips[0]).title, { object: fx.vips[0] }), /203\.0\.113\.20 is reserved and points at no interface/);
});

test('nothing of a real IronCore: synthetic names only', () => {
  const text = fs.readFileSync(new URL('../thatch-plugin.json', import.meta.url), 'utf8');
  for (const [, mail] of text.matchAll(/([\w.+-]+@[\w-]+(\.[\w-]+)+)/g)) assert.match(mail, /@example\.com$/);
});
