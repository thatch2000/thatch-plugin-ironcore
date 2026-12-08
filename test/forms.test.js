// SPDX-FileCopyrightText: Malte Janduda
// SPDX-License-Identifier: Apache-2.0

// The actions' forms, made by the plugin's code from synthetic objects,
// and what Thatch makes of their answers.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { steps, values } from '../src/main.js';
import { clearCache } from '../src/read.js';
import * as fx from './fixtures.js';
import { host, needsHost } from './host.js';

const ctxOf = (extra = {}) => ({ ns: 'demo', answers: {}, ...extra });
const defaults = (form) => Object.fromEntries(Object.entries(form.properties).filter(([, f]) => f.default !== undefined).map(([k, f]) => [k, f.default]));
const run = async (name, ctx, api = fx.fakeApi()) => { clearCache(); return steps[name](ctx, api); };

test('every enum has a label for each choice, and a default among them', async () => {
  const forms = [
    await run('vmBasics', ctxOf()), await run('vmImage', ctxOf({ answers: { name: 'web-2' } })),
    await run('vmZone', ctxOf({ answers: { machineClass: 'general-2cpu', volumeClass: 'standard' } })),
    await run('vmNetwork', ctxOf({ answers: { name: 'web-2' } })), await run('vmAccess', ctxOf({ answers: { name: 'web-2' } })),
    await run('attachVolume', ctxOf({ object: fx.web })), await run('detachVolume', ctxOf({ object: fx.web })),
    await run('attachNic', ctxOf({ object: fx.web })), await run('detachNic', ctxOf({ object: fx.web })),
    await run('publicIp', ctxOf({ object: fx.stopped })), await run('attachToMachine', ctxOf({ object: fx.volumes[1] })),
  ];
  for (const f of forms) {
    for (const [k, p] of Object.entries(f.properties)) {
      if (!p.enum) continue;
      if (p.enumLabels) assert.equal(p.enumLabels.length, p.enum.length, k);
      if (p.default !== undefined) assert.ok(p.enum.includes(p.default), `${k}: its default is a choice`);
    }
  }
});

test('Create a VM: classes with their room, a name not taken, the namespace hidden', async () => {
  const f = await run('vmBasics', ctxOf());
  assert.deepEqual(f.properties.namespace, { type: 'string', 'x-hidden': true, default: 'demo' });
  assert.ok(!['web-1', 'batch-1', 'big-1'].includes(f.properties.name.default));
  const i = f.properties.machineClass.enum.indexOf('general-4cpu');
  assert.match(f.properties.machineClass.enumLabels[i], /4 vCPU · 16 GiB/);
  assert.match(f.properties.machineClass.enumLabels[i], /room for 3/);
  const all = await run('vmBasics', { ns: '', answers: {} });
  assert.ok(all.required.includes('namespace'), 'on all namespaces, it asks');
});

test('Create a VM: zones where the class has room', async () => {
  const f = await run('vmZone', ctxOf({ answers: { machineClass: 'general-4cpu', volumeClass: 'standard' } }));
  assert.equal(f.properties.zone.default, 'zone-a', 'zone-b has no room for general-4cpu');
});

test('Create a VM: the review holds the objects, and says what is missing', async () => {
  const answers = {
    namespace: 'demo', name: 'web-2', machineClass: 'general-2cpu', powerOn: true, image: 'registry.example.com/os/debian:13', architecture: 'amd64', boot: 'volume',
    volumeClass: 'standard', size: 20, dataSize: 0, zone: 'zone-a', network: 'demo-net', ipFamily: 'IPv4', nicLifetime: 'ephemeral', publicIp: true, nat: true,
    allowSsh: true, access: 'ssh', user: 'core', sshKeys: '',
  };
  const f = await run('vmReview', ctxOf({ answers }));
  const d = defaults(f);
  assert.equal(d.oNat, '', 'demo-net has a NAT gateway: none is made');
  assert.equal(d.oNetwork, '', 'an existing network');
  const m = JSON.parse(d.oMachine);
  assert.equal(m.metadata.name, 'web-2');
  assert.equal(JSON.parse(d.oSecret).stringData['ignition.yaml'].includes('"version":"3.3.0"'), true);
  assert.match(d.review, /No SSH key/);
  assert.ok(Object.values(f.properties).every((p) => p['x-hidden']));
});

test('Create a VM: Secrets are read by name only', async () => {
  const api = fx.fakeApi();
  await run('vmAccess', ctxOf({ answers: { name: 'web-2' } }), api);
  const s = api.calls.find((c) => c.path.endsWith('/secrets'));
  assert.match(s.opts.accept, /^application\/json;as=PartialObjectMetadataList;g=meta\.k8s\.io;v=v1$/);
});

test('detach: the root disk is never offered; each choice is the list without it', async () => {
  const f = await run('detachVolume', ctxOf({ object: fx.web }));
  assert.equal(f.properties.volumes.enum.length, 1);
  assert.deepEqual(JSON.parse(f.properties.volumes.enum[0]).map((v) => v.name), ['root']);
  assert.match(f.properties.volumes.enumLabels[0], /scratch.*deleted, with its data|scratch.*gone/);
});

test('attach to a machine: shoot workers and deleting machines are not offered', async () => {
  const f = await run('attachToMachine', ctxOf({ object: fx.volumes[1] }));
  const choices = f.properties.choice.enum.map((x) => JSON.parse(x));
  assert.ok(!choices.some((c) => c.machine.startsWith('shoot--')));
  const web = choices.find((c) => c.machine === 'web-1');
  assert.deepEqual(web.volumes.at(-1), { name: 'spare', device: 'vdc', volumeRef: { name: 'spare' } });
  assert.equal(web.volumes.length, 3, 'its disks stay');
});

test('a public IP: interfaces without one, new or reserved', async () => {
  const f = await run('publicIp', ctxOf({ object: fx.web }));
  assert.deepEqual(f.properties.nic.enum, [], 'web-1-nic has one');
  const n = await run('publicIp', ctxOf({ object: fx.nics[1] }));
  assert.deepEqual(n.properties.nic.enum, ['spare-nic']);
  assert.ok(n.properties.virtualIP.enum.some((v) => JSON.parse(v).virtualIPRef && JSON.parse(v).virtualIPRef.name === 'reserved-ip'));
});

test('resize: only larger; a static class says it cannot grow', async () => {
  const f = await run('resizeVolume', ctxOf({ object: fx.volumes[1] }));
  assert.equal(f.properties.size.minimum, 101);
  const fixed = { ...fx.volumes[1], spec: { ...fx.volumes[1].spec, volumeClassRef: { name: 'fixed' } } };
  assert.match((await run('resizeVolume', ctxOf({ object: fixed }))).description, /cannot grow/);
});

test('delete: the name, typed', async () => {
  const f = await run('confirmMachineDeletion', ctxOf({ object: fx.web }));
  assert.ok(new RegExp(f.properties.confirm.pattern).test('web-1'));
  assert.ok(!new RegExp(f.properties.confirm.pattern).test('web-10'));
  assert.match(f.description, /Its volume web-1-root is kept. Its disk scratch goes with it/);
});

test('bucket classes that may not be read: typed', async () => {
  const f = await run('bucket', ctxOf(), fx.fakeApi({ deny: ['/apis/storage.ironcore.dev/v1alpha1/bucketclasses'] }));
  assert.equal(f.properties.bucketClass.enum, undefined);
});

test('values: a machine\'s columns', async () => {
  clearCache();
  const api = fx.fakeApi();
  assert.equal((await values.addresses(fx.web, {}, api)).text, '10.0.0.4 · 203.0.113.10');
  assert.equal((await values.size(fx.web, {}, api)).text, '2 vCPU · 8 GiB');
  assert.equal((await values.image(fx.web, {}, api)).text, 'debian:13');
  assert.equal((await values.disks(fx.web, {}, api)).text, '2 · 50 GiB');
  assert.equal(values.state(fx.stopped).text, 'Stopped');
  assert.match(values.room(fx.pools[0]).text, /6 × 2cpu/);
});

test('attach a volume: Thatch derives the machine\'s new list from the answers', needsHost, async () => {
  const f = await run('attachVolume', ctxOf({ object: fx.web }));
  const vals = host.schemafrom.derive(f, defaults(f), { object: fx.web, ns: 'demo' });
  const list = host.template.renderValue('{{ answers.volumes | fromJson }}', { answers: vals });
  assert.deepEqual(list.map((v) => v.name), ['root', 'scratch', 'spare']);
  assert.deepEqual(list[2], { name: 'spare', device: 'vdc', volumeRef: { name: 'spare' } });
});

test('attach an interface: the same', needsHost, async () => {
  const f = await run('attachNic', ctxOf({ object: fx.web }));
  const vals = host.schemafrom.derive(f, defaults(f), { object: fx.web, ns: 'demo' });
  const list = host.template.renderValue('{{ answers.nics | fromJson }}', { answers: vals });
  assert.deepEqual(list.at(-1), { name: 'nic', networkInterfaceRef: { name: 'spare-nic' } });
  assert.equal(list.length, 2);
});
