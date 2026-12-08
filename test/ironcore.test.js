// SPDX-FileCopyrightText: Malte Janduda
// SPDX-License-Identifier: Apache-2.0

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as I from '../src/ironcore.js';
import * as fx from './fixtures.js';

test('quantities and sizes in words', () => {
  assert.equal(I.quantity('40Gi'), 40 * 2 ** 30);
  assert.equal(I.quantity('1Ti'), 2 ** 40);
  assert.equal(I.quantity('500m'), 0.5);
  assert.equal(I.bytes(I.quantity('40Gi')), '40 GiB');
  assert.equal(I.gib('20Gi'), 20);
  assert.equal(I.classWords(fx.classes[0]), '2 vCPU · 8 GiB');
});

test('a machine\'s state, in words', () => {
  assert.equal(I.machineState(fx.web).label, 'Running');
  assert.equal(I.machineState(fx.stopped).label, 'Stopped');
  assert.equal(I.machineState(fx.pending).label, 'Pending');
  const stopping = { ...fx.web, spec: { ...fx.web.spec, power: 'Off' } };
  assert.equal(I.machineState(stopping).label, 'Stopping');
  const starting = { ...fx.stopped, spec: { ...fx.stopped.spec, power: 'On' } };
  assert.equal(I.machineState(starting).label, 'Starting');
});

test('a volume a machine uses is In use; an interface without a machine is unbound', () => {
  assert.equal(I.volumeState(fx.volumes[0]).label, 'In use');
  assert.equal(I.volumeState(fx.volumes[1]).label, 'Available');
  assert.equal(I.volumeState(fx.volumes[3]).tone, 'bad');
  assert.equal(I.nicState(fx.nics[0]).label, 'In use');
  assert.equal(I.nicState(fx.nics[1]).label, 'Unbound');
});

test('a machine\'s disks and interfaces, root first, with what outlives it', () => {
  const d = I.machineDisks(fx.web);
  assert.deepEqual(d.map((x) => [x.name, x.kind, x.root]), [['root', 'volume', true], ['scratch', 'empty', false]]);
  assert.equal(I.machineDisks(fx.stopped)[0].kind, 'ephemeral');
  assert.equal(I.machineImage(fx.stopped), 'registry.example.com/os/debian:13');
  const a = I.addressesOf(fx.web, fx.nics);
  assert.deepEqual([a.private, a.public], [['10.0.0.4'], ['203.0.113.10']]);
  assert.equal(I.sshCommand('core', '203.0.113.10'), 'ssh core@203.0.113.10');
  assert.equal(I.nextDevice(fx.web), 'vdc');
});

test('free volumes and interfaces: not claimed, not ephemeral', () => {
  assert.deepEqual(I.freeVolumes(fx.volumes).map((v) => v.metadata.name), ['spare', 'broken']);
  assert.deepEqual(I.freeNics(fx.nics).map((n) => n.metadata.name), ['spare-nic']);
});

test('room by class and zone, from the pools', () => {
  assert.equal(I.roomFor(fx.pools, 'general-4cpu'), 3);
  const cap = I.capacityOf(fx.pools, fx.classes);
  const two = cap.find((c) => c.class === 'general-2cpu');
  assert.equal(two.total, 8);
  assert.deepEqual(two.zones, { 'zone-a': 6, 'zone-b': 2 });
  const zones = I.zonesOf(fx.pools, fx.volumePools);
  assert.deepEqual(zones.map((z) => [z.zone, z.machinePools.length, z.volumePools.length]), [['zone-a', 1, 1], ['zone-b', 1, 1]]);
});

test('usage and quota', () => {
  const u = I.usageOf({ machines: fx.machines, classes: fx.classes, volumes: fx.volumes, vips: fx.vips, nics: fx.nics });
  assert.equal(u.machines, 4);
  assert.equal(u.on, 3, 'machines asked to be on');
  assert.equal(u.cpu, 2 + 4 + 2, 'vCPU of the machines that are on');
  const rows = I.quotaRows(fx.quotas);
  assert.ok(rows.some((r) => r.resource === 'requests.cpu' && r.used === '6' && r.hard === '16'));
});

test('Ignition for SSH keys: users, keys, hostname; bad lines are left out', () => {
  const k = I.sshKeys('ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIExample person@example.com\nnot a key\n');
  assert.equal(k.keys.length, 1);
  assert.equal(k.bad.length, 1);
  const ign = I.ignition({ user: 'core', groups: ['wheel'], keys: k.keys, hostname: 'web-2' });
  assert.equal(ign.ignition.version, '3.3.0');
  assert.deepEqual(ign.passwd.users[0].sshAuthorizedKeys, k.keys);
  assert.equal(I.ignitionProblem('{"ignition":{"version":"3.3.0"}}'), '');
  assert.ok(I.ignitionProblem('variant: fcos'));
});

test('a new VM\'s objects, in order, pinned to its zone', () => {
  const { before, machine } = I.vmObjects({
    name: 'web-2', machineClass: 'general-2cpu', powerOn: true, image: 'registry.example.com/os/debian:13', architecture: 'amd64', boot: 'volume', volumeClass: 'standard', size: 20, dataSize: 50,
    zone: 'zone-a', network: I.NEW, ipFamily: 'IPv4', nicLifetime: 'persistent', publicIp: true, nat: true, allowSsh: true,
    access: 'ssh', user: 'core', groups: 'wheel', sshKeys: 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIExample person@example.com',
  }, 'demo');
  assert.deepEqual(before.map((o) => `${o.kind}/${o.metadata.name}`), [
    'Secret/web-2-ignition', 'Network/web-2-net', 'NATGateway/web-2-net-nat', 'NetworkPolicy/web-2-firewall',
    'NetworkInterface/web-2-nic', 'Volume/web-2-root', 'Volume/web-2-data',
  ]);
  assert.ok(before.every((o) => o.metadata.namespace === 'demo'));
  assert.equal(before[0].type, 'compute.ironcore.dev/ignition');
  assert.deepEqual(machine.spec.machinePoolSelector, { [I.ZONE]: 'zone-a' });
  assert.deepEqual(before[5].spec.volumePoolSelector, { [I.ZONE]: 'zone-a' });
  assert.deepEqual(machine.spec.ignitionRef, { name: 'web-2-ignition', key: 'ignition.yaml' });
  assert.deepEqual(machine.spec.volumes.map((v) => v.device), ['vda', 'vdb']);
  assert.equal(machine.spec.power, 'On');
  assert.ok(before[4].spec.virtualIP.ephemeral, 'a public IP on its interface');
  assert.deepEqual(before[3].spec.networkInterfaceSelector.matchLabels, { vm: 'web-2' });
  assert.equal(before[4].metadata.labels.vm, 'web-2', 'the firewall selects its interface');
});

test('a VM in any zone is not pinned; one with a Secret that is there makes none', () => {
  const { before, machine } = I.vmObjects({ name: 'x', machineClass: 'c', image: 'i', boot: 'ephemeral', volumeClass: 'standard', size: 10, zone: I.ANY_ZONE, network: 'demo-net', nicLifetime: 'ephemeral', access: 'secret', ignitionSecret: 'demo-ignition' }, 'demo');
  assert.equal(machine.spec.machinePoolSelector, undefined);
  assert.deepEqual(before, []);
  assert.deepEqual(machine.spec.ignitionRef, { name: 'demo-ignition', key: 'ignition.yaml' });
  assert.ok(machine.spec.volumes[0].ephemeral);
  assert.ok(machine.spec.networkInterfaces[0].ephemeral);
});
