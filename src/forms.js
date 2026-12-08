// SPDX-FileCopyrightText: Malte Janduda
// SPDX-License-Identifier: Apache-2.0

// The forms of the plugin's actions (their ask steps' schemaFrom), as JSON
// Schemas that Thatch draws. Each is a pure function of what main.js read
// (classes, pools, the namespace's objects) and of the answers before.
// What templates cannot make (a new machine's objects, a machine's list
// of disks with one more) is worked out here, into hidden fields that the
// manifest's change steps put into the objects.

import {
  ANY_ZONE, NAME, NAME_WORDS, NEW, bytes, classWords, entryName, freeNics, freeVolumes, gib, ignitionProblem,
  machineDisks, machineNics, nextDevice, quantity, roomFor, shortImage, sshKeys, suggestName, volumeClassWords, vmObjects,
  withVolume, withoutNic, withoutVolume, zonesOf,
} from './ironcore.js';

const arr = (v) => (Array.isArray(v) ? v : []);
const names = (xs) => arr(xs).map((x) => x.metadata.name);
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const list = (xs, max = 6) => (xs.length > max ? `${xs.slice(0, max).join(', ')} and ${xs.length - max} more` : xs.join(', '));

// ---------------------------------------------------------- create a VM --

// vmBasics: its name, its machine class (its size) and its power.
export function vmBasics({ classes = [], pools = [], taken = [] }) {
  const usable = arr(classes).map((c) => ({ name: c.metadata.name, words: classWords(c), cpu: quantity(c.capabilities && c.capabilities.cpu), room: roomFor(pools, c.metadata.name) }))
    .sort((a, b) => ((a.cpu || 0) - (b.cpu || 0)) || a.name.localeCompare(b.name));
  const best = usable.find((c) => c.room === null || c.room > 0);
  return {
    type: 'object',
    description: 'A machine is a virtual machine. Its size is its machine class; its disks are volumes; its network interface is in a network. What it needs is named after it: <name>-root, <name>-net, <name>-ignition.',
    required: ['name', 'machineClass'],
    properties: {
      name: { type: 'string', title: 'Name', pattern: NAME, maxLength: 50, 'x-patternWords': NAME_WORDS, 'x-mono': true, default: suggestName(taken) },
      machineClass: {
        type: 'string', title: 'Machine class', enum: usable.map((c) => c.name), default: best ? best.name : undefined,
        enumLabels: usable.map((c) => `${c.name} · ${c.words || '?'}${c.room === 0 ? ' · no pool has room' : c.room !== null ? ` · room for ${c.room}` : ''}`),
        description: usable.length ? 'Room: how many more of the class the Ready machine pools can take.' : 'No machine class is readable.',
      },
      powerOn: { type: 'boolean', title: 'Power on', description: 'Power it on once it is made', default: true },
    },
  };
}

// vmImage: the OS image, the boot disk and a data disk.
export function vmImage({ images = [], volumeClasses = [] }) {
  const vc = arr(volumeClasses);
  const grow = vc.find((c) => c.resizePolicy === 'ExpandOnly') || vc[0];
  const vcLabels = vc.map((c) => `${c.metadata.name} · ${volumeClassWords(c) || '?'}`);
  return {
    type: 'object',
    description: 'IronCore boots an OCI image made for it, which must evaluate Ignition: IronCore has no cloud-init.',
    required: ['image', 'architecture', 'boot', 'size'],
    properties: {
      image: {
        type: 'string', title: 'OS image', 'x-mono': true, 'x-wide': true, 'x-section': 'Image', default: images[0] || '',
        'x-placeholder': 'registry.example.com/os-images/debian:13',
        description: images.length ? `Used in this namespace: ${list(images, 4)}.` : 'An OCI reference: registry/repository:tag or @sha256:…',
      },
      architecture: { type: 'string', title: 'Architecture', enum: ['amd64', 'arm64'], default: 'amd64', 'x-section': 'Image' },
      boot: {
        type: 'string', title: 'Boot disk', enum: ['persistent', 'ephemeral', 'local'], default: 'persistent', 'x-section': 'Boot disk',
        enumLabels: ['A volume of its own, <name>-root, which outlives it', 'An ephemeral volume, which goes with it', 'A disk on its host: fastest, gone with it'],
      },
      volumeClass: { type: 'string', title: 'Volume class', enum: names(vc), enumLabels: vcLabels, default: grow ? grow.metadata.name : undefined, 'x-section': 'Boot disk', description: vc.length ? '' : 'No volume class is readable.' },
      size: { type: 'integer', title: 'Size (GiB)', minimum: 1, maximum: 65536, default: 20, 'x-section': 'Boot disk', description: 'A volume of a class that can grow may grow later; none shrinks.' },
      dataSize: { type: 'integer', title: 'Data disk (GiB)', minimum: 0, maximum: 65536, default: 0, 'x-section': 'Data disk', description: '0: none. Else a volume <name>-data on vdb, which outlives the machine.' },
      dataVolumeClass: { type: 'string', title: 'Its volume class', enum: names(vc), enumLabels: vcLabels, default: grow ? grow.metadata.name : undefined, 'x-section': 'Data disk' },
    },
  };
}

// vmZone: pin the machine and its volumes to one zone, or not.
export function vmZone({ machinePools = [], volumePools = [], machineClass = '', volumeClass = '' }) {
  const zones = zonesOf(machinePools, volumePools).map((z) => {
    const room = roomFor(z.machinePools, machineClass);
    const vols = z.volumePools.filter((p) => !volumeClass || arr(p.status && p.status.availableVolumeClasses).some((c) => c.name === volumeClass));
    return { ...z, room, vols };
  });
  const usable = zones.filter((z) => (z.room === null || z.room > 0) && z.vols.length);
  const best = [...usable].sort((a, b) => (b.room ?? 0) - (a.room ?? 0))[0];
  return {
    type: 'object',
    description: 'A machine attaches volumes of its own zone only. Pinned to a zone, the machine and its volumes are placed together; else they may land in different zones, the attach hangs and the machine stays Pending.',
    required: ['zone'],
    properties: {
      zone: {
        type: 'string', title: 'Zone', enum: [...zones.map((z) => z.zone), ANY_ZONE], default: best ? best.zone : ANY_ZONE,
        enumLabels: [...zones.map((z) => `${z.zone} · ${z.room === null ? 'room unknown' : z.room === 0 ? `no room for ${machineClass}` : `room for ${z.room} ${machineClass}`} · ${z.vols.length ? `${z.vols.length} volume pool${z.vols.length > 1 ? 's' : ''}` : 'no volume pool for the class'}`), 'Any zone: not pinned'],
        description: zones.length ? `${zones.length} zones, from the pools' ${ZONE_LABEL} labels.` : 'No pool has a zone label.',
      },
    },
  };
}

const ZONE_LABEL = 'topology.ironcore.dev/zone';

// vmNetwork: the network, the address, a public IP, outbound internet
// and a firewall.
export function vmNetwork({ networks = [], prefixes = [], natGateways = [], name = '' }) {
  const nets = names(networks);
  const withNat = new Set(arr(natGateways).map((g) => g.spec && g.spec.networkRef && g.spec.networkRef.name));
  return {
    type: 'object',
    description: 'Its network interface is in a network. A public IP (a virtual IP) makes it reachable from the internet; a NAT gateway lets the network reach the internet.',
    required: ['network', 'ipFamily', 'nicLifetime'],
    properties: {
      network: {
        type: 'string', title: 'Network', enum: [NEW, ...nets], default: NEW, 'x-section': 'Network',
        enumLabels: [`A new network, ${name ? `${name}-net` : '<name>-net'}`, ...nets.map((n) => `${n}${withNat.has(n) ? ' · has a NAT gateway' : ''}`)],
      },
      ipFamily: { type: 'string', title: 'IP family', enum: ['IPv4', 'IPv6'], default: 'IPv4', 'x-section': 'Network' },
      nicLifetime: { type: 'string', title: 'Interface', enum: ['ephemeral', 'persistent'], default: 'ephemeral', 'x-section': 'Address', enumLabels: ['Ephemeral: it goes with the machine', 'Persistent: <name>-nic, which keeps its address'] },
      ip: { type: 'string', title: 'Static IP', 'x-mono': true, 'x-placeholder': 'IronCore picks one', 'x-section': 'Address', pattern: '^[0-9a-fA-F:.]+$', 'x-patternWords': 'an IPv4 or IPv6 address' },
      prefix: { type: 'string', title: 'Or from a prefix', enum: names(prefixes), 'x-mono': true, 'x-section': 'Address', 'x-placeholder': 'none' },
      publicIp: { type: 'boolean', title: 'Public IP', description: 'A public IP on its interface', default: true, 'x-section': 'Internet' },
      nat: { type: 'boolean', title: 'NAT gateway', description: 'Outbound internet for its network (unless it has a NAT gateway)', default: true, 'x-section': 'Internet' },
      allowSsh: { type: 'boolean', title: 'SSH', description: 'Allow SSH (TCP 22)', default: true, 'x-section': 'Firewall' },
      allowWeb: { type: 'boolean', title: 'HTTP and HTTPS', description: 'Allow HTTP and HTTPS (TCP 80, 443)', default: false, 'x-section': 'Firewall' },
      extraPorts: { type: 'string', title: 'More ports', 'x-mono': true, 'x-placeholder': '8080, 5000-5010/udp', pattern: '^\\s*\\d+(-\\d+)?(/(tcp|udp|TCP|UDP))?(\\s*,\\s*\\d+(-\\d+)?(/(tcp|udp|TCP|UDP))?)*\\s*$', 'x-patternWords': 'ports or ranges, /udp where not TCP, with commas', 'x-section': 'Firewall' },
      from: { type: 'string', title: 'From', 'x-mono': true, 'x-placeholder': 'anywhere', 'x-section': 'Firewall', description: 'A CIDR. With no port allowed, it gets no network policy.', pattern: '^[0-9a-fA-F:.]+/\\d+$', 'x-patternWords': 'a CIDR such as 203.0.113.0/24' },
    },
  };
}

// vmAccess: SSH keys for a user, Ignition of one's own, or an Ignition
// Secret that is there.
export function vmAccess({ secrets = [], name = '' }) {
  return {
    type: 'object',
    description: 'IronCore hands the machine an Ignition config on its first boot, from a Secret. Thatch writes one with your SSH keys, or takes yours.',
    required: ['access'],
    properties: {
      access: {
        type: 'string', title: 'Access', enum: ['ssh', 'ignition', 'secret', 'none'], default: 'ssh',
        enumLabels: ['SSH keys for a user', 'Ignition JSON of my own', 'An Ignition Secret that is there', 'No Ignition'],
      },
      user: { type: 'string', title: 'User', default: 'core', pattern: '^[a-z_][a-z0-9_-]*$', 'x-patternWords': 'a user name', 'x-mono': true, 'x-section': 'SSH keys' },
      groups: { type: 'string', title: 'Groups', default: 'wheel', 'x-mono': true, 'x-section': 'SSH keys', description: 'Groups the image has: wheel, or sudo on Debian.' },
      hostname: { type: 'string', title: 'Hostname', default: name, pattern: NAME, 'x-patternWords': NAME_WORDS, 'x-mono': true, 'x-section': 'SSH keys' },
      sshService: { type: 'string', title: 'SSH service', enum: ['ssh.service', 'sshd.service'], default: 'ssh.service', 'x-section': 'SSH keys', enumLabels: ['ssh.service (Debian, Ubuntu)', 'sshd.service (Fedora, Garden Linux)'] },
      sshKeys: {
        type: 'string', title: 'Public keys', 'x-multiline': true, 'x-mono': true, 'x-wide': true, 'x-section': 'SSH keys',
        'x-placeholder': 'ssh-ed25519 AAAA… you@example.com',
        pattern: '(^|\\n)\\s*(ssh-(ed25519|rsa)|ecdsa-sha2-nistp\\d+|sk-[a-z0-9-]+@openssh\\.com) [A-Za-z0-9+/=]+', 'x-patternWords': 'at least one public key: ssh-ed25519 AAAA…',
        description: 'One a line.',
      },
      ignition: { type: 'string', title: 'Ignition JSON', 'x-multiline': true, 'x-mono': true, 'x-wide': true, 'x-section': 'Ignition of your own', 'x-placeholder': '{"ignition":{"version":"3.3.0"}, …}', description: 'Rendered Ignition (spec 3), not Butane. It stays with the flow\'s answers until the flow ends: no passwords.' },
      ignitionSecret: { type: 'string', title: 'Secret', enum: names(secrets), 'x-mono': true, 'x-section': 'A Secret that is there', description: 'Thatch reads their names only, never a value.' },
      ignitionKey: { type: 'string', title: 'Its key', default: 'ignition.yaml', 'x-mono': true, 'x-section': 'A Secret that is there' },
    },
  };
}

// vmReview: what will be made, in words, and the objects as hidden
// fields (JSON) for the change steps. Hidden fields are made anew each
// time the form is (Thatch 0.4), so going back and changing an answer
// changes them too.
export function vmReview({ answers = {}, ns = '', natGateways = [] }) {
  const a = { ...answers };
  if (a.network && a.network !== NEW && arr(natGateways).some((g) => g.spec && g.spec.networkRef && g.spec.networkRef.name === a.network)) a.nat = false;
  const { before, machine } = vmObjects(a, ns);
  const keys = sshKeys(a.sshKeys);
  const warn = [];
  if (a.access === 'ssh' && !keys.keys.length) warn.push('No SSH key: nobody can log in with SSH.');
  if (a.access === 'ssh' && keys.bad.length) warn.push(`${keys.bad.length} line(s) of the keys are not a public key: left out.`);
  if (a.access === 'ignition' && ignitionProblem(a.ignition)) warn.push(`The Ignition: ${ignitionProblem(a.ignition)}.`);
  if (a.access === 'secret' && !a.ignitionSecret) warn.push('No Ignition Secret is chosen.');
  if ((!a.zone || a.zone === ANY_ZONE) && a.boot !== 'local') warn.push('No zone: the machine and its volumes may land in different zones.');
  const by = (kind) => before.filter((o) => o.kind === kind);
  const pol = by('NetworkPolicy')[0];
  const lines = [
    `**${a.name}**: ${a.machineClass}, ${a.powerOn === false ? 'powered off' : 'powered on'}, ${a.zone && a.zone !== ANY_ZONE ? `in ${a.zone}` : 'in any zone'}.`,
    `Disks: ${a.boot} boot disk of ${a.size} GiB from ${shortImage(a.image)}${Number(a.dataSize) > 0 ? `, ${a.dataSize} GiB of data` : ''}.`,
    `Network: ${by('Network').length ? `a new one, ${by('Network')[0].metadata.name}` : a.network}; ${a.publicIp ? 'a public IP' : 'no public IP'}; ${by('NATGateway').length ? 'a NAT gateway' : 'no new NAT gateway'}; ${pol ? `a firewall open to ${pol.spec.ingress[0].ports.map((p) => `${p.protocol} ${p.port}${p.endPort ? `-${p.endPort}` : ''}`).join(', ')}` : 'no firewall'}.`,
    `Access: ${a.access === 'ssh' ? `${a.user} with ${keys.keys.length} key(s)` : a.access === 'secret' ? `the Secret ${a.ignitionSecret}` : a.access === 'ignition' ? 'your Ignition' : 'none'}.`,
    `First ${before.length ? before.map((o) => `${o.kind} ${o.metadata.name}`).join(', ') : 'nothing'}; then the Machine ${machine.metadata.name}.`,
    ...warn.map((p) => `⚠ ${p}`),
  ].map((l) => `- ${l}`);
  const hidden = (v) => ({ type: 'string', 'x-hidden': true, default: v ? JSON.stringify(v) : '' });
  const one = (kind) => before.find((o) => o.kind === kind);
  const vol = (n) => before.find((o) => o.kind === 'Volume' && o.metadata.name === `${a.name}-${n}`);
  return {
    type: 'object',
    description: `Thatch has worked out the ${before.length + 1} objects of ${a.name}. Next: what they are, then the server's dry run of each.`,
    properties: {
      review: { type: 'string', 'x-hidden': true, default: lines.join('\n') },
      oSecret: hidden(one('Secret')),
      oNetwork: hidden(one('Network')),
      oNat: hidden(one('NATGateway')),
      oPolicy: hidden(one('NetworkPolicy')),
      oNic: hidden(one('NetworkInterface')),
      oRoot: hidden(vol('root')),
      oData: hidden(vol('data')),
      oMachine: hidden(machine),
      sshUser: { type: 'string', 'x-hidden': true, default: a.access === 'ssh' ? a.user || 'core' : '' },
    },
  };
}

// ---------------------------------------------------------- machines --

// attachVolumeForm: one of the namespace's free volumes, on the next free
// device. The machine's new list of volumes is worked out as the form
// changes (x-derive): its volumes now, then the new one.
export function attachVolumeForm({ machine, volumes = [] }) {
  const free = freeVolumes(volumes);
  const taken = arr(machine.spec && machine.spec.volumes).map((v) => v.name);
  const first = free[0];
  const now = arr(machine.spec && machine.spec.volumes).map((v) => JSON.stringify(v));
  return {
    type: 'object',
    description: free.length
      ? 'Volumes of this namespace that no machine uses. A machine attaches volumes of its own zone only; the guest sees the disk at once, but mounts it itself.'
      : 'No volume is free: each is attached to a machine, or there is none. Make a volume first.',
    required: ['volume', 'entry', 'device'],
    properties: {
      volume: {
        type: 'string', title: 'Volume', enum: names(free), 'x-mono': true, default: first ? first.metadata.name : undefined,
        enumLabels: free.map((v) => `${v.metadata.name} · ${bytes(quantity(v.spec && v.spec.resources && v.spec.resources.storage))}${v.spec && v.spec.volumePoolRef ? ` · ${v.spec.volumePoolRef.name}` : ''}`),
      },
      entry: { type: 'string', title: 'Name on the machine', default: entryName(first ? first.metadata.name.replace(/^.*-(?=[^-]+$)/, '') : 'data', taken), pattern: NAME, 'x-patternWords': NAME_WORDS, 'x-mono': true, description: taken.length ? `It has ${taken.join(', ')}.` : '' },
      device: { type: 'string', title: 'Device', default: nextDevice(machine), pattern: '^vd[b-z]$', 'x-patternWords': 'vdb … vdz', 'x-mono': true },
      before: { type: 'string', 'x-hidden': true, default: now.length ? `${now.join(',')},` : '' },
      volumes: { type: 'string', 'x-hidden': true, 'x-derive': '[{{ answers.before }}{"name":"{{ answers.entry }}","device":"{{ answers.device }}","volumeRef":{"name":"{{ answers.volume }}"}}]' },
    },
  };
}

// attachToMachineForm: a volume's page offers the machines of its
// namespace. Each choice's value is the machine and its new list of
// volumes, the volume on the machine's next free device.
export function attachToMachineForm({ volume, machines = [] }) {
  const vname = volume.metadata.name;
  const ok = arr(machines).filter((m) => !(m.metadata && m.metadata.deletionTimestamp) && !/^shoot--/.test(m.metadata.name));
  const entry = (m) => entryName(vname.replace(/^.*-(?=[^-]+$)/, ''), arr(m.spec && m.spec.volumes).map((v) => v.name));
  const choice = (m) => JSON.stringify({ machine: m.metadata.name, volumes: withVolume(m, { entry: entry(m), device: nextDevice(m), volume: vname }) });
  return {
    type: 'object',
    description: ok.length
      ? `A machine attaches volumes of its own zone only. The guest sees ${vname} at once, and mounts it itself. Nodes of Gardener clusters (shoot--…) are not offered.`
      : 'No machine of this namespace can take it.',
    required: ['choice'],
    properties: {
      choice: {
        type: 'string', title: 'Machine', enum: ok.map(choice), default: ok[0] ? choice(ok[0]) : undefined,
        enumLabels: ok.map((m) => `${m.metadata.name} · as ${nextDevice(m)}${(m.status && m.status.state) ? ` · ${m.status.state}` : ''}`),
      },
    },
  };
}

// detachVolumeForm: one of the machine's disks, not its root disk. Each
// choice's value is the machine's list of volumes without it.
export function detachVolumeForm({ machine }) {
  const disks = machineDisks(machine).filter((d) => !d.root);
  const what = (d) => (d.kind === 'volume' ? `the volume ${d.volume} is kept` : d.kind === 'ephemeral' ? 'an ephemeral volume: deleted, with its data' : 'a local disk: gone, with its data');
  return {
    type: 'object',
    description: disks.length
      ? 'Unmount it in the machine first: the disk goes away under the guest. The root disk is not offered: the machine boots from it.'
      : 'It has no disk but its root disk.',
    required: ['volumes'],
    properties: {
      volumes: {
        type: 'string', title: 'Disk', enum: disks.map((d) => JSON.stringify(withoutVolume(machine, d.name))),
        enumLabels: disks.map((d) => `${d.name} (${d.device || 'no device'}): ${what(d)}`),
        default: disks[0] ? JSON.stringify(withoutVolume(machine, disks[0].name)) : undefined,
      },
    },
  };
}

// attachNicForm: one of the namespace's free network interfaces.
export function attachNicForm({ machine, nics = [] }) {
  const free = freeNics(nics);
  const taken = arr(machine.spec && machine.spec.networkInterfaces).map((n) => n.name);
  const first = free[0];
  const now = arr(machine.spec && machine.spec.networkInterfaces).map((n) => JSON.stringify(n));
  return {
    type: 'object',
    description: free.length ? 'Network interfaces of this namespace that no machine uses.' : 'No network interface is free. Make one first.',
    required: ['nic', 'entry'],
    properties: {
      nic: {
        type: 'string', title: 'Network interface', enum: names(free), default: first ? first.metadata.name : undefined, 'x-mono': true,
        enumLabels: free.map((n) => `${n.metadata.name} · ${(n.spec && n.spec.networkRef && n.spec.networkRef.name) || '?'}${n.spec && arr(n.spec.ips).length && n.spec.ips[0].value ? ` · ${n.spec.ips[0].value}` : ''}`),
      },
      entry: { type: 'string', title: 'Name on the machine', default: entryName('nic', taken), pattern: NAME, 'x-patternWords': NAME_WORDS, 'x-mono': true },
      before: { type: 'string', 'x-hidden': true, default: now.length ? `${now.join(',')},` : '' },
      nics: { type: 'string', 'x-hidden': true, 'x-derive': '[{{ answers.before }}{"name":"{{ answers.entry }}","networkInterfaceRef":{"name":"{{ answers.nic }}"}}]' },
    },
  };
}

// detachNicForm: one of the machine's interfaces; each choice's value is
// the list without it.
export function detachNicForm({ machine }) {
  const all = machineNics(machine);
  return {
    type: 'object',
    description: all.length > 1
      ? 'The machine loses the interface\'s addresses, and its public IP with an ephemeral one.'
      : 'It has one network interface: without it the machine cannot be reached. Detach it only to replace it.',
    required: ['nics'],
    properties: {
      nics: {
        type: 'string', title: 'Interface', enum: all.map((n) => JSON.stringify(withoutNic(machine, n.name))),
        enumLabels: all.map((n) => `${n.name}: ${n.kind === 'ref' ? `${n.nic} is kept` : 'ephemeral: deleted, with its addresses'}`),
        default: all.length ? JSON.stringify(withoutNic(machine, all[all.length - 1].name)) : undefined,
      },
    },
  };
}

// publicIpForm: a public IP for an interface: a new one that lives and
// goes with it, or a reserved virtual IP that points at none. Each
// choice's value is the interface's spec.virtualIP.
export function publicIpForm({ nics = [], vips = [], machine = null, nic = null }) {
  const mine = nic ? [nic] : arr(nics).filter((n) => machine && n.spec && n.spec.machineRef && n.spec.machineRef.name === machine.metadata.name);
  const without = mine.filter((n) => !(n.spec && n.spec.virtualIP));
  const reserved = arr(vips).filter((v) => !(v.spec && v.spec.targetRef) && v.status && v.status.ip);
  const choices = [
    { v: { ephemeral: { virtualIPTemplate: { spec: { type: 'Public', ipFamily: 'IPv4' } } } }, l: 'A new public IPv4 address, which goes with the interface' },
    { v: { ephemeral: { virtualIPTemplate: { spec: { type: 'Public', ipFamily: 'IPv6' } } } }, l: 'A new public IPv6 address, which goes with the interface' },
    ...reserved.map((v) => ({ v: { virtualIPRef: { name: v.metadata.name } }, l: `${v.status.ip}: the reserved virtual IP ${v.metadata.name}` })),
  ];
  return {
    type: 'object',
    description: without.length ? 'The interface becomes reachable from the internet at this address. Its network policy, if it has one, still decides which ports are open.' : 'Every interface of it has a public IP already.',
    required: ['nic', 'virtualIP'],
    properties: {
      nic: { type: 'string', title: 'Interface', enum: names(without), default: without[0] ? without[0].metadata.name : undefined, 'x-mono': true, enumLabels: without.map((n) => `${n.metadata.name} · ${arr(n.status && n.status.ips).join(', ') || 'no address yet'}`) },
      virtualIP: { type: 'string', title: 'Public IP', enum: choices.map((c) => JSON.stringify(c.v)), enumLabels: choices.map((c) => c.l), default: JSON.stringify(choices[0].v) },
    },
  };
}

// ---------------------------------------------------------- volumes --

// resizeForm: a larger size, if the volume's class lets it grow.
export function resizeForm({ volume, volumeClass = null }) {
  const now = gib(volume.spec && volume.spec.resources && volume.spec.resources.storage);
  const policy = volumeClass && volumeClass.resizePolicy;
  return {
    type: 'object',
    description: policy === 'Static'
      ? `Its class ${volumeClass.metadata.name} has a static size: it cannot grow.`
      : `It has ${Number.isFinite(now) ? `${now} GiB` : 'an unknown size'}. A volume grows and never shrinks; the file system in the machine is grown there (growpart, resize2fs or xfs_growfs).`,
    required: ['size'],
    properties: {
      size: { type: 'integer', title: 'New size (GiB)', minimum: Number.isFinite(now) ? now + 1 : 1, maximum: 65536, default: Number.isFinite(now) ? Math.max(now + 1, Math.ceil(now * 1.5)) : 20 },
    },
  };
}

// ---------------------------------------------------------- deletes --

// deleteForm: the object's name, typed.
export function deleteForm({ object, words = '' }) {
  const name = (object && object.metadata && object.metadata.name) || '';
  return {
    type: 'object',
    description: `${words ? `${words} ` : ''}Type its name, ${name}, to delete it.`,
    required: ['confirm'],
    properties: {
      confirm: { type: 'string', title: 'Name', pattern: `^${esc(name)}$`, 'x-mono': true, 'x-patternWords': `the name, ${name}`, 'x-placeholder': name },
    },
  };
}

// ---------------------------------------------------------- networks and buckets --

export function networkForm({ taken = [] }) {
  return {
    type: 'object',
    description: 'A network is a private layer of its own: interfaces in it reach each other. A NAT gateway gives it outbound internet; a load balancer spreads a public address\'s ports over the interfaces with a label.',
    required: ['name', 'ipFamily'],
    properties: {
      name: { type: 'string', title: 'Name', default: suggestName(taken, 'net'), pattern: NAME, 'x-patternWords': NAME_WORDS, 'x-mono': true, 'x-section': 'Network' },
      ipFamily: { type: 'string', title: 'IP family', enum: ['IPv4', 'IPv6'], default: 'IPv4', 'x-section': 'Network' },
      nat: { type: 'boolean', title: 'NAT gateway', description: 'A NAT gateway: outbound internet for its interfaces', default: true, 'x-section': 'Internet' },
      lb: { type: 'boolean', title: 'Load balancer', description: 'A public load balancer', default: false, 'x-section': 'Load balancer' },
      lbPorts: { type: 'string', title: 'Ports', default: '80, 443', 'x-mono': true, pattern: '^\\s*\\d+(\\s*,\\s*\\d+)*\\s*$', 'x-patternWords': 'ports separated by commas', 'x-section': 'Load balancer' },
      lbTarget: { type: 'string', title: 'Interfaces with the label', default: 'app=web', 'x-mono': true, pattern: '^[A-Za-z0-9./_-]+=[A-Za-z0-9._-]*$', 'x-patternWords': 'key=value', 'x-section': 'Load balancer', description: 'It sends to the interfaces in the network with this label.' },
    },
  };
}

// networkReview works out the load balancer's ports and selector.
export function networkReview({ answers = {} }) {
  const ports = String(answers.lbPorts || '').split(/[\s,]+/).filter(Boolean).map((p) => ({ port: Number(p) }));
  const [k, v = ''] = String(answers.lbTarget || '').split('=');
  return {
    type: 'object',
    description: `${answers.name}: a network${answers.nat ? ', a NAT gateway' : ''}${answers.lb ? `, and a public load balancer on ${ports.map((p) => p.port).join(', ')} to the interfaces labelled ${k}=${v}` : ''}.`,
    properties: {
      lbPortsJson: { type: 'string', 'x-hidden': true, default: JSON.stringify(ports) },
      lbSelectorJson: { type: 'string', 'x-hidden': true, default: JSON.stringify({ matchLabels: { [k]: v } }) },
    },
  };
}

export function bucketForm({ classes = [], taken = [] }) {
  return {
    type: 'object',
    description: 'A bucket is S3 object storage. Once it is available, its endpoint is in its status and its access keys in a Secret IronCore makes for it.',
    required: ['name', 'bucketClass'],
    properties: {
      name: { type: 'string', title: 'Name', default: suggestName(taken, 'bucket'), pattern: NAME, 'x-patternWords': NAME_WORDS, 'x-mono': true },
      bucketClass: { type: 'string', title: 'Bucket class', enum: names(classes), default: classes[0] ? classes[0].metadata.name : undefined, 'x-mono': true, description: classes.length ? classes.map((c) => `${c.metadata.name}: ${volumeClassWords(c) || '?'}`).join(' · ') : 'No bucket class is readable: type one in the YAML later, or ask who runs IronCore.' },
    },
  };
}
