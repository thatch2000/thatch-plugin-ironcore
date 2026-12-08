// SPDX-FileCopyrightText: Malte Janduda
// SPDX-License-Identifier: Apache-2.0

// IronCore's rules, as the plugin's views, values and forms need them:
// what a machine's, a disk's or an interface's state means in words, how
// big things are, which disks and interfaces a machine has, what a new
// machine's objects look like. Pure functions of objects: no DOM, no
// requests. The words follow IronCore's own (Machine, Volume, Network
// interface, Virtual IP), as its dashboard says them.

const arr = (v) => (Array.isArray(v) ? v : []);
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

export const GROUPS = {
  compute: 'compute.ironcore.dev',
  storage: 'storage.ironcore.dev',
  networking: 'networking.ironcore.dev',
  ipam: 'ipam.ironcore.dev',
  core: 'core.ironcore.dev',
};

export const ZONE = 'topology.ironcore.dev/zone';
export const REGION = 'topology.ironcore.dev/region';
export const EPHEMERAL = 'common.ironcore.dev/ephemeral-managed-by';
// SSH_USER names, on a machine made by this plugin, the user its SSH keys are for.
export const SSH_USER = 'thatch-plugin-ironcore/ssh-user';

// NAME is a DNS label, as IronCore's names are.
export const NAME = '^[a-z0-9]([-a-z0-9]*[a-z0-9])?$';
export const NAME_WORDS = 'lower case letters, digits and -, starting and ending with a letter or digit';

// ------------------------------------------------------------ sizes --

const BIN = { Ki: 2 ** 10, Mi: 2 ** 20, Gi: 2 ** 30, Ti: 2 ** 40, Pi: 2 ** 50, Ei: 2 ** 60 };
const DEC = { n: 1e-9, u: 1e-6, m: 1e-3, '': 1, k: 1e3, K: 1e3, M: 1e6, G: 1e9, T: 1e12, P: 1e15, E: 1e18 };

// quantity reads a Kubernetes quantity (128Gi, 500m, 16k, 1e3) as a
// number; NaN when it is none.
export function quantity(v) {
  if (typeof v === 'number') return v;
  const m = /^\s*([+-]?\d+(?:\.\d+)?)(?:[eE]([+-]?\d+))?\s*([a-zA-Z]{0,2})\s*$/.exec(String(v ?? ''));
  if (!m) return NaN;
  const n = Number(m[1]) * (m[2] ? 10 ** Number(m[2]) : 1);
  if (m[3] in BIN) return n * BIN[m[3]];
  if (m[3] in DEC) return n * DEC[m[3]];
  return NaN;
}

// bytes says a size for people: 128 GiB, 1.5 TiB, 512 MiB.
export function bytes(n) {
  if (!Number.isFinite(n)) return '—';
  if (n === 0) return '0 B';
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  const s = v >= 100 || Number.isInteger(v) ? String(Math.round(v)) : v.toFixed(1).replace(/\.0$/, '');
  return `${s} ${units[i]}`;
}

// gib is a size in whole GiB, for a form: 128Gi → 128.
export const gib = (v) => {
  const n = quantity(v);
  return Number.isFinite(n) ? Math.round(n / 2 ** 30) : NaN;
};

// cpus says a CPU quantity: 4, 0.5.
export function cpus(v) {
  const n = quantity(v);
  if (!Number.isFinite(n)) return '—';
  return Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, '');
}

// ------------------------------------------------------------ states --

// The tones of Thatch: good, wait, warn, sleep, bad, off.
const T = (label, tone, text = '') => ({ label, tone, text });

const deleting = (o) => !!(o && o.metadata && o.metadata.deletionTimestamp);

// falseCondition is the first condition that is not True: what holds a
// machine back, in its controllers' words.
export function falseCondition(o) {
  return arr(o && o.status && o.status.conditions).find((c) => c && c.status && c.status !== 'True') || null;
}

// machineState is what a machine is doing, in a word, a tone and a line.
export function machineState(m) {
  const s = obj(m && m.status);
  const power = (m && m.spec && m.spec.power) || 'On';
  const pool = m && m.spec && m.spec.machinePoolRef && m.spec.machinePoolRef.name;
  if (deleting(m)) return T('Deleting', 'wait', 'IronCore shuts it down and takes it from its pool. Its ephemeral disks and interfaces go with it.');
  switch (s.state) {
    case 'Running':
      if (power === 'Off') return T('Stopping', 'wait', 'Asked to power off: its guest is being shut down.');
      return T('Running', 'good', `Powered on${pool ? `, on the pool ${pool}` : ''}.`);
    case 'Shutdown':
      if (power === 'On') return T('Starting', 'wait', 'Asked to power on: it boots.');
      return T('Stopped', 'sleep', 'Powered off. Its disks, interfaces and addresses are kept; it costs only their storage and addresses.');
    case 'Terminating':
      return T('Terminating', 'wait', 'Its pool tears it down.');
    case 'Terminated':
      return T('Terminated', 'off', 'It is gone from its pool.');
    case 'Pending':
    default: {
      const c = falseCondition(m);
      if (!pool) return T('Pending', 'wait', 'Waiting for a pool: no machine pool that offers its class, matches its zone and has room has taken it yet.');
      if (c) return T('Pending', 'wait', `${c.reason || c.type}: ${c.message || 'not ready yet'}`);
      return T('Pending', 'wait', `Placed on the pool ${pool}; its disks and interfaces are being attached.`);
    }
  }
}

// volumeState: Available volumes are "In use" when a machine claims them.
export function volumeState(v) {
  const s = obj(v && v.status);
  if (deleting(v)) return T('Deleting', 'wait', 'Its pool deletes it and its data.');
  const claim = v && v.spec && v.spec.claimRef && v.spec.claimRef.name;
  switch (s.state) {
    case 'Available': return claim ? T('In use', 'good', `Attached to the machine ${claim}.`) : T('Available', 'good', 'Ready, and not attached to a machine.');
    case 'Error': return T('Error', 'bad', 'Its pool could not make it. Its events say why.');
    case 'Pending':
    default:
      if (!(v && v.spec && v.spec.volumePoolRef)) return T('Pending', 'wait', 'Waiting for a volume pool that offers its class.');
      return T('Pending', 'wait', 'Its pool makes it; from an image, that includes pulling the image.');
  }
}

// nicState: a network interface stays Pending until a machine uses it.
export function nicState(n) {
  const s = obj(n && n.status);
  const machine = n && n.spec && n.spec.machineRef && n.spec.machineRef.name;
  if (deleting(n)) return T('Deleting', 'wait', '');
  if (s.state === 'Error') return T('Error', 'bad', 'Its network could not make it.');
  if (s.state === 'Available') return machine ? T('In use', 'good', `Attached to the machine ${machine}.`) : T('Available', 'good', 'Ready, not attached to a machine.');
  if (!machine) return T('Unbound', 'off', 'No machine uses it: an interface stays Pending until a machine names it.');
  return T('Attaching', 'wait', `Being attached to the machine ${machine}.`);
}

export function vipState(v) {
  const ip = v && v.status && v.status.ip;
  const target = v && v.spec && v.spec.targetRef && v.spec.targetRef.name;
  if (deleting(v)) return T('Deleting', 'wait', '');
  if (!ip) return T('Pending', 'wait', 'Waiting for an address.');
  if (!target) return T('Unassigned', 'off', `${ip} is reserved and points at no interface.`);
  return T('Assigned', 'good', `${ip} reaches the interface ${target}.`);
}

// genericState reads status.state or status.phase, in IronCore's tones.
const TONES = {
  Available: 'good', Ready: 'good', Running: 'good', Allocated: 'good', Attached: 'good', Bound: 'good', Succeeded: 'good',
  Pending: 'wait', Attaching: 'wait', Detaching: 'wait', Terminating: 'wait', Processing: 'wait',
  Shutdown: 'sleep', Terminated: 'off', Unbound: 'off',
  Error: 'bad', Failed: 'bad', Offline: 'bad',
};
export function genericState(o) {
  if (deleting(o)) return T('Deleting', 'wait', '');
  const s = obj(o && o.status);
  const v = s.state || s.phase;
  if (!v) return T('—', 'off', 'It reports no state.');
  return T(v, TONES[v] || 'off', '');
}

export const toneOf = (word) => TONES[word] || 'off';

// ------------------------------------------------------------ machines --

// machineDisks are a machine's volumes, as its spec names them, with
// their state on the machine and the volume each is: [{ name, device,
// kind: 'volume' | 'ephemeral' | 'local' | 'empty', volume, size, image,
// state, root }].
export function machineDisks(m) {
  const spec = arr(m && m.spec && m.spec.volumes);
  const st = new Map(arr(m && m.status && m.status.volumes).map((v) => [v.name, v]));
  const name = m && m.metadata && m.metadata.name;
  return spec.map((v, i) => {
    const s = st.get(v.name) || {};
    let kind = 'volume';
    let volume = v.volumeRef && v.volumeRef.name;
    let size = '';
    let image = '';
    if (v.ephemeral) {
      kind = 'ephemeral';
      volume = `${name}-${v.name}`;
      const t = obj(v.ephemeral.volumeTemplate && v.ephemeral.volumeTemplate.spec);
      size = (t.resources && t.resources.storage) || '';
      image = (t.dataSource && t.dataSource.osImage && t.dataSource.osImage.image) || (t.image) || '';
    } else if (v.localDisk) {
      kind = 'local';
      volume = '';
      size = v.localDisk.sizeLimit || '';
      image = v.localDisk.image || '';
    } else if (v.emptyDisk) {
      kind = 'empty';
      volume = '';
      size = v.emptyDisk.sizeLimit || '';
    }
    return { name: v.name, device: v.device || '', kind, volume: volume || '', size, image, state: s.state || 'Pending', root: i === 0 || v.device === 'vda', index: i };
  });
}

// machineNics are a machine's network interfaces: [{ name, kind:
// 'ref' | 'ephemeral', nic, network, state }].
export function machineNics(m) {
  const spec = arr(m && m.spec && m.spec.networkInterfaces);
  const st = new Map(arr(m && m.status && m.status.networkInterfaces).map((v) => [v.name, v]));
  const name = m && m.metadata && m.metadata.name;
  return spec.map((n, i) => {
    const s = st.get(n.name) || {};
    if (n.ephemeral) {
      const t = obj(n.ephemeral.networkInterfaceTemplate && n.ephemeral.networkInterfaceTemplate.spec);
      return { name: n.name, kind: 'ephemeral', nic: `${name}-${n.name}`, network: (t.networkRef && t.networkRef.name) || '', state: s.state || 'Pending', index: i };
    }
    return { name: n.name, kind: 'ref', nic: (n.networkInterfaceRef && n.networkInterfaceRef.name) || '', network: '', state: s.state || 'Pending', index: i };
  });
}

// machineImage is the OS a machine boots: its spec.image, or the image
// of its first disk.
export function machineImage(m) {
  if (m && m.spec && m.spec.image) return m.spec.image;
  const root = machineDisks(m).find((d) => d.root);
  return (root && root.image) || '';
}

// imageOfVolume is the OS image a volume was made from.
export const imageOfVolume = (v) => (v && v.spec && v.spec.dataSource && v.spec.dataSource.osImage && v.spec.dataSource.osImage.image) || (v && v.spec && v.spec.image) || '';

// shortImage: ghcr.io/org/os-images/debian:13 → debian:13.
export const shortImage = (ref) => String(ref || '').replace(/^.*\//, '');

// addressesOf are a machine's addresses, from its interfaces: { private:
// [ip], public: [ip] }. nics: the namespace's NetworkInterfaces.
export function addressesOf(m, nics) {
  const by = new Map(arr(nics).map((n) => [n.metadata.name, n]));
  const out = { private: [], public: [], nics: [] };
  for (const x of machineNics(m)) {
    const n = by.get(x.nic) || arr(nics).find((y) => y.spec && y.spec.machineRef && y.spec.machineRef.name === m.metadata.name && y.metadata.annotations && y.metadata.annotations[EPHEMERAL] && y.metadata.name.endsWith(`-${x.name}`));
    if (!n) continue;
    out.nics.push(n);
    out.private.push(...arr(n.status && n.status.ips));
    if (n.status && n.status.virtualIP) out.public.push(n.status.virtualIP);
  }
  return out;
}

// sshCommand is how to reach a machine: ssh user@address.
export function sshCommand(user, address) {
  return address ? `ssh ${user || 'core'}@${address}` : '';
}

// ------------------------------------------------------------ attach --

// nextDevice is the first virtio disk not taken: vda, vdb, … vdz.
export function nextDevice(m) {
  const taken = new Set(arr(m && m.spec && m.spec.volumes).map((v) => v.device).filter(Boolean));
  for (let c = 'a'.charCodeAt(0); c <= 'z'.charCodeAt(0); c++) {
    const d = `vd${String.fromCharCode(c)}`;
    if (!taken.has(d)) return d;
  }
  return '';
}

// entryName is a name for a machine's new entry that it does not have.
export function entryName(base, taken) {
  const t = new Set(taken);
  const clean = String(base || 'disk').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'disk';
  if (!t.has(clean)) return clean;
  for (let i = 2; i < 100; i++) if (!t.has(`${clean}-${i}`)) return `${clean}-${i}`;
  return `${clean}-${Date.now() % 1000}`;
}

// withVolume is a machine's spec.volumes with one more: a volume it
// refers to.
export function withVolume(m, { entry, volume, device }) {
  return [...arr(m.spec && m.spec.volumes), { name: entry, ...(device ? { device } : {}), volumeRef: { name: volume } }];
}

export const withoutVolume = (m, entry) => arr(m.spec && m.spec.volumes).filter((v) => v.name !== entry);

export function withNic(m, { entry, nic }) {
  return [...arr(m.spec && m.spec.networkInterfaces), { name: entry, networkInterfaceRef: { name: nic } }];
}

export const withoutNic = (m, entry) => arr(m.spec && m.spec.networkInterfaces).filter((n) => n.name !== entry);

// freeVolumes are the volumes a machine may attach: available, claimed by
// no machine, and claimable.
export const freeVolumes = (vols) => arr(vols).filter((v) => !deleting(v) && !(v.spec && v.spec.claimRef && v.spec.claimRef.name) && !(v.spec && v.spec.unclaimable) && !(v.metadata.annotations && v.metadata.annotations[EPHEMERAL]));

export const freeNics = (nics) => arr(nics).filter((n) => !deleting(n) && !(n.spec && n.spec.machineRef && n.spec.machineRef.name) && !(n.metadata.annotations && n.metadata.annotations[EPHEMERAL]));

// ------------------------------------------------------------ classes and pools --

// classWords: "4 vCPU · 32 GiB".
export function classWords(c) {
  const cap = obj(c && c.capabilities);
  const parts = [];
  if (cap.cpu !== undefined) parts.push(`${cpus(cap.cpu)} vCPU`);
  if (cap.memory !== undefined) parts.push(bytes(quantity(cap.memory)));
  return parts.join(' · ');
}

// volumeClassWords: "16k IOPS · 250Mi/s · grows".
export function volumeClassWords(c) {
  const cap = obj(c && c.capabilities);
  const parts = [];
  if (cap.iops) parts.push(`${cap.iops} IOPS`);
  if (cap.tps) parts.push(`${bytes(quantity(cap.tps))}/s`);
  if (c && c.resizePolicy) parts.push(c.resizePolicy === 'ExpandOnly' ? 'can grow' : 'fixed size');
  return parts.join(' · ');
}

// zonesOf are the zones of pools (their topology label), with the pools
// in each: [{ zone, region, machinePools, volumePools }].
export function zonesOf(machinePools, volumePools) {
  const zones = new Map();
  const add = (p, key) => {
    const l = obj(p && p.metadata && p.metadata.labels);
    const z = l[ZONE];
    if (!z) return;
    if (!zones.has(z)) zones.set(z, { zone: z, region: l[REGION] || '', machinePools: [], volumePools: [] });
    zones.get(z)[key].push(p);
  };
  arr(machinePools).forEach((p) => add(p, 'machinePools'));
  arr(volumePools).forEach((p) => add(p, 'volumePools'));
  return [...zones.values()].sort((a, b) => a.zone.localeCompare(b.zone));
}

// roomFor is how many machines of a class the pools can still take: the
// sum of their allocatable class/machine.<class>, of Ready pools.
export function roomFor(pools, cls) {
  let n = 0;
  let any = false;
  for (const p of arr(pools)) {
    const s = obj(p.status);
    if (s.state && s.state !== 'Ready') continue;
    const v = obj(s.allocatable)[`class/machine.${cls}`];
    if (v === undefined) continue;
    any = true;
    const q = quantity(v);
    if (Number.isFinite(q)) n += q;
  }
  return any ? n : null;
}

// capacityOf is the room per class, over all Ready pools and per zone:
// [{ class, total, capacity, zones: { zone: n } }].
export function capacityOf(pools, classes) {
  const names = arr(classes).map((c) => c.metadata.name);
  return names.map((cls) => {
    const zones = {};
    let capacity = 0;
    for (const p of arr(pools)) {
      const s = obj(p.status);
      if (s.state && s.state !== 'Ready') continue;
      const z = obj(p.metadata.labels)[ZONE] || '—';
      const a = quantity(obj(s.allocatable)[`class/machine.${cls}`]);
      const c = quantity(obj(s.capacity)[`class/machine.${cls}`]);
      if (Number.isFinite(a)) zones[z] = (zones[z] || 0) + a;
      if (Number.isFinite(c)) capacity += c;
    }
    const total = Object.values(zones).reduce((x, y) => x + y, 0);
    return { class: cls, total, capacity, zones };
  });
}

// usageOf is what a namespace uses: machines (by power), vCPU and memory
// of the machines that are not off, storage of its volumes, public IPs.
export function usageOf({ machines = [], classes = [], volumes = [], vips = [], nics = [] }) {
  const cls = new Map(arr(classes).map((c) => [c.metadata.name, obj(c.capabilities)]));
  let cpu = 0;
  let mem = 0;
  let on = 0;
  for (const m of arr(machines)) {
    if (deleting(m)) continue;
    const c = cls.get(m.spec && m.spec.machineClassRef && m.spec.machineClassRef.name);
    if ((m.spec && m.spec.power) === 'Off') continue;
    on++;
    if (!c) continue;
    const a = quantity(c.cpu);
    const b = quantity(c.memory);
    if (Number.isFinite(a)) cpu += a;
    if (Number.isFinite(b)) mem += b;
  }
  let storage = 0;
  for (const v of arr(volumes)) {
    const q = quantity(v.spec && v.spec.resources && v.spec.resources.storage);
    if (Number.isFinite(q)) storage += q;
  }
  const publicIps = new Set([...arr(vips).map((v) => v.status && v.status.ip), ...arr(nics).map((n) => n.status && n.status.virtualIP)].filter(Boolean));
  return { machines: arr(machines).length, on, cpu, memory: mem, storage, volumes: arr(volumes).length, publicIps: publicIps.size };
}

// quotaRows reads ResourceQuotas: [{ name, resource, used, hard }], each
// as numbers and as IronCore writes them.
export function quotaRows(quotas) {
  const out = [];
  for (const q of arr(quotas)) {
    const hard = obj(q.status && q.status.hard);
    const used = obj(q.status && q.status.used);
    const spec = obj(q.spec && q.spec.hard);
    for (const r of Object.keys({ ...spec, ...hard })) {
      const h = hard[r] ?? spec[r];
      out.push({ name: q.metadata.name, resource: r, hard: h, used: used[r] ?? '0', ratio: quantity(used[r] ?? 0) / quantity(h) });
    }
  }
  return out;
}

// quotaWords: requests.storage → Storage; count/machines.compute.ironcore.dev → Machines.
export function quotaWords(r) {
  const known = { cpu: 'vCPU', 'requests.cpu': 'vCPU', memory: 'Memory', 'requests.memory': 'Memory', storage: 'Storage', 'requests.storage': 'Storage', iops: 'IOPS', 'requests.iops': 'IOPS', tps: 'Throughput', 'requests.tps': 'Throughput' };
  if (known[r]) return known[r];
  const m = /^count\/([a-z]+)\.([a-z.]+)$/.exec(r);
  if (m) return `${m[1][0].toUpperCase()}${m[1].slice(1)}`;
  const c = /^class\/(machine|volume|bucket)\.(.+)$/.exec(r);
  if (c) return `${c[1]}s of ${c[2]}`;
  return r;
}

export const isBytesResource = (r) => /(memory|storage|tps)$/.test(r);

// ------------------------------------------------------------ ignition --

// ignition is the Ignition (spec 3.3.0) of a machine reached with SSH:
// its user with keys and groups, its hostname, its SSH service on. The
// JSON that goes into the Secret's key, as Butane would render it.
export function ignition({ user = 'core', groups = ['wheel'], keys = [], hostname = '', sshService = 'ssh.service' }) {
  const ks = arr(keys).map((k) => String(k).trim()).filter(Boolean);
  const out = {
    ignition: { version: '3.3.0' },
    passwd: { users: [{ name: user, ...(arr(groups).length ? { groups: arr(groups) } : {}), shell: '/bin/bash', sshAuthorizedKeys: ks }] },
  };
  if (hostname) out.storage = { files: [{ path: '/etc/hostname', mode: 420, overwrite: true, contents: { source: `data:,${encodeURIComponent(hostname)}` } }] };
  if (sshService) out.systemd = { units: [{ name: sshService, enabled: true }] };
  return out;
}

const KEY = /^(ssh-(ed25519|rsa|dss)|ecdsa-sha2-nistp(256|384|521)|sk-(ssh-ed25519|ecdsa-sha2-nistp256)@openssh\.com) [A-Za-z0-9+/=]+( .*)?$/;

// sshKeys reads keys, one a line: { keys, bad } (bad: the lines that are
// not a public key).
export function sshKeys(text) {
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  return { keys: lines.filter((l) => KEY.test(l)), bad: lines.filter((l) => !KEY.test(l)) };
}

// ignitionProblem says what is wrong with pasted Ignition JSON, or ''.
export function ignitionProblem(text) {
  const t = String(text || '').trim();
  if (!t) return 'it is empty';
  if (/^variant:\s/m.test(t)) return 'this is Butane, not Ignition: render it with butane first';
  let j;
  try { j = JSON.parse(t); } catch { return 'it is not JSON'; }
  const v = j && j.ignition && j.ignition.version;
  if (!v) return 'it has no ignition.version';
  if (!/^3\./.test(v)) return `its version ${v} is not 3.x`;
  return '';
}

// ------------------------------------------------------------ a new machine --

// vmObjects are the objects that make a machine from a form's answers, in
// the order IronCore needs them: what it refers to first, the machine
// last. a: the answers (see forms.js, vmForm…), ns: the namespace.
export function vmObjects(a, ns) {
  const n = a.name;
  const fam = a.ipFamily || 'IPv4';
  const zoneSel = a.zone && a.zone !== ANY_ZONE ? { [ZONE]: a.zone } : undefined;
  const pre = [];
  const meta = (name, extra = {}) => ({ name, namespace: ns, ...extra });
  const labels = { 'app.kubernetes.io/managed-by': 'thatch', vm: n };

  // ignition
  let ignitionRef = null;
  if (a.access === 'ssh' || a.access === 'ignition') {
    const text = a.access === 'ssh'
      ? JSON.stringify(ignition({ user: a.user, groups: String(a.groups || '').split(/[\s,]+/).filter(Boolean), keys: sshKeys(a.sshKeys).keys, hostname: a.hostname || n, sshService: a.sshService }))
      : String(a.ignition || '').trim();
    pre.push({ apiVersion: 'v1', kind: 'Secret', metadata: meta(`${n}-ignition`, { labels }), type: 'compute.ironcore.dev/ignition', stringData: { 'ignition.yaml': text } });
    ignitionRef = { name: `${n}-ignition`, key: 'ignition.yaml' };
  } else if (a.access === 'secret' && a.ignitionSecret) {
    ignitionRef = { name: a.ignitionSecret, key: a.ignitionKey || 'ignition.yaml' };
  }

  // network
  const net = a.network === '' || a.network === undefined || a.network === NEW ? `${n}-net` : a.network;
  if (a.network === NEW || !a.network) pre.push({ apiVersion: `${GROUPS.networking}/v1alpha1`, kind: 'Network', metadata: meta(net, { labels }), spec: {} });
  if (a.nat) pre.push({ apiVersion: `${GROUPS.networking}/v1alpha1`, kind: 'NATGateway', metadata: meta(`${net}-nat`, { labels }), spec: { type: 'Public', ipFamily: fam, networkRef: { name: net } } });

  // firewall
  const rules = [];
  if (a.allowSsh) rules.push({ protocol: 'TCP', port: 22 });
  if (a.allowWeb) rules.push({ protocol: 'TCP', port: 80 }, { protocol: 'TCP', port: 443 });
  for (const p of String(a.extraPorts || '').split(/[\s,]+/).filter(Boolean)) {
    const m = /^(\d+)(?:-(\d+))?(?:\/(tcp|udp))?$/i.exec(p);
    if (m) rules.push({ protocol: (m[3] || 'tcp').toUpperCase(), port: Number(m[1]), ...(m[2] ? { endPort: Number(m[2]) } : {}) });
  }
  if (rules.length) {
    pre.push({
      apiVersion: `${GROUPS.networking}/v1alpha1`, kind: 'NetworkPolicy', metadata: meta(`${n}-firewall`, { labels }),
      spec: { networkRef: { name: net }, networkInterfaceSelector: { matchLabels: { vm: n } }, policyTypes: ['Ingress'], ingress: [{ from: [{ ipBlock: { cidr: a.from || (fam === 'IPv6' ? '::/0' : '0.0.0.0/0') } }], ports: rules }] },
    });
  }

  // the interface
  const ips = a.ip ? [{ value: a.ip }] : a.prefix ? [{ ephemeral: { prefixTemplate: { spec: { ipFamily: fam, prefixLength: fam === 'IPv6' ? 128 : 32, parentRef: { name: a.prefix } } } } }] : undefined;
  const nicSpec = {
    networkRef: { name: net }, ipFamilies: [fam], ...(ips ? { ips } : {}),
    ...(a.publicIp ? { virtualIP: { ephemeral: { virtualIPTemplate: { spec: { type: 'Public', ipFamily: fam } } } } } : {}),
  };
  let nicEntry;
  if (a.nicLifetime === 'persistent') {
    pre.push({ apiVersion: `${GROUPS.networking}/v1alpha1`, kind: 'NetworkInterface', metadata: meta(`${n}-nic`, { labels }), spec: nicSpec });
    nicEntry = { name: 'primary', networkInterfaceRef: { name: `${n}-nic` } };
  } else {
    nicEntry = { name: 'primary', ephemeral: { networkInterfaceTemplate: { metadata: { labels }, spec: nicSpec } } };
  }

  // disks
  const rootSpec = {
    volumeClassRef: { name: a.volumeClass }, resources: { storage: `${a.size}Gi` },
    dataSource: { osImage: { image: a.image, architecture: a.architecture || 'amd64' } },
    ...(zoneSel ? { volumePoolSelector: zoneSel } : {}),
  };
  const volumes = [];
  if (a.boot === 'ephemeral') volumes.push({ name: 'root', device: 'vda', ephemeral: { volumeTemplate: { metadata: { labels }, spec: rootSpec } } });
  else if (a.boot === 'local') volumes.push({ name: 'root', device: 'vda', localDisk: { image: a.image, ...(a.size ? { sizeLimit: `${a.size}Gi` } : {}) } });
  else {
    pre.push({ apiVersion: `${GROUPS.storage}/v1alpha1`, kind: 'Volume', metadata: meta(`${n}-root`, { labels }), spec: rootSpec });
    volumes.push({ name: 'root', device: 'vda', volumeRef: { name: `${n}-root` } });
  }
  const data = Number(a.dataSize || 0);
  if (data > 0) {
    pre.push({ apiVersion: `${GROUPS.storage}/v1alpha1`, kind: 'Volume', metadata: meta(`${n}-data`, { labels }), spec: { volumeClassRef: { name: a.dataVolumeClass || a.volumeClass }, resources: { storage: `${data}Gi` }, ...(zoneSel ? { volumePoolSelector: zoneSel } : {}) } });
    volumes.push({ name: 'data', device: 'vdb', volumeRef: { name: `${n}-data` } });
  }

  const machine = {
    apiVersion: `${GROUPS.compute}/v1alpha1`, kind: 'Machine', metadata: meta(n, { labels, ...(a.access === 'ssh' ? { annotations: { [SSH_USER]: a.user || 'core' } } : {}) }),
    spec: {
      machineClassRef: { name: a.machineClass },
      ...(zoneSel ? { machinePoolSelector: zoneSel } : {}),
      power: a.powerOn === false ? 'Off' : 'On',
      ...(ignitionRef ? { ignitionRef } : {}),
      guestConfig: { hostname: a.hostname || n },
      networkInterfaces: [nicEntry],
      volumes,
    },
  };
  return { before: pre, machine };
}

export const NEW = 'new';
export const ANY_ZONE = 'any';

// suggestName is a name not taken: vm-1, vm-2, …
export function suggestName(taken, base = 'vm') {
  const t = new Set(taken);
  for (let i = 1; i < 1000; i++) if (!t.has(`${base}-${i}`)) return `${base}-${i}`;
  return `${base}-${Date.now() % 10000}`;
}

// usedImages are the OS images a namespace's machines and volumes use,
// most used first.
export function usedImages(machines, volumes) {
  const count = new Map();
  const add = (i) => { if (i) count.set(i, (count.get(i) || 0) + 1); };
  arr(machines).forEach((m) => add(machineImage(m)));
  arr(volumes).forEach((v) => add(imageOfVolume(v)));
  return [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([i]) => i);
}
