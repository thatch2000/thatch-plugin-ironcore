// SPDX-FileCopyrightText: Malte Janduda
// SPDX-License-Identifier: Apache-2.0

// The plugin's views: the parts of a machine's, a volume's, an
// interface's or a network's page, and of the IronCore home, that the
// host's widgets cannot draw. Each draws into its frame's root with
// Thatch's theme, reads the cluster only through the window (api), and
// draws again when the host gives it the object anew.

import { CSS, ICON, h, svg, useStyles } from './styles.js';
import {
  EPHEMERAL, GROUPS, SSH_USER, ZONE, addressesOf, bytes, capacityOf, classWords, cpus, imageOfVolume, isBytesResource, machineDisks, machineNics,
  machineState, nicState, quantity, quotaRows, quotaWords, shortImage, sshCommand, toneOf, usageOf, volumeClassWords, volumeState,
} from './ironcore.js';
import { listOf, readOr } from './read.js';

export { CSS };

const arr = (v) => (Array.isArray(v) ? v : []);
const enc = encodeURIComponent;
const C = `/apis/${GROUPS.compute}/v1alpha1`;
const S = `/apis/${GROUPS.storage}/v1alpha1`;
const N = `/apis/${GROUPS.networking}/v1alpha1`;
const Q = `/apis/${GROUPS.core}/v1alpha1`;
const in_ = (base, ns, res) => (ns ? `${base}/namespaces/${enc(ns)}/${res}` : `${base}/${res}`);

// ---------------------------------------------------------- pieces --

const dot = (tone) => h('span.i-dot', { class: tone });
const chip = (text, tone = '', title) => h('span.i-chip', { class: tone, title }, tone ? dot(tone) : null, text);
const fact = (label, ...value) => h('div.i-fact', h('dt', label), h('dd', ...value));
const dash = () => h('span.i-faint', '—');
const mono = (t, title) => h('span.i-mono', { title }, t);

// link opens an object's page in the window.
const link = (api, group, kind, ns, name, text) => (name
  ? h('a.i-link.i-mono', { href: '#', title: `${kind} ${name}`, onclick: (e) => { e.preventDefault(); api.navigate({ group, kind, namespace: ns, name }).catch(() => {}); } }, text || name)
  : dash());

// copyButton copies a text through the window (Thatch 0.4), or says it
// cannot.
function copyButton(api, text, label = 'Copy') {
  const b = h('button.i-btn.small', { title: 'Copy to the clipboard' }, svg(ICON.copy), label);
  b.addEventListener('click', async () => {
    try {
      await api.clipboard.writeText(text);
      b.lastChild.textContent = 'Copied';
    } catch {
      b.lastChild.textContent = 'Select it to copy';
    }
    setTimeout(() => { b.lastChild.textContent = label; }, 1600);
  });
  return b;
}

const command = (api, text) => h('div.i-cmd', h('span.i-prompt', '$'), h('code', { title: text }, text), copyButton(api, text));

// mount draws a view with draw(props) → node, and again on update.
function mount(root, props, draw) {
  useStyles();
  let alive = true;
  let seq = 0;
  const run = async (p) => {
    const my = ++seq;
    try {
      const node = await draw(p);
      if (alive && my === seq) root.replaceChildren(node);
    } catch (e) {
      if (alive && my === seq) root.replaceChildren(h('div.i-note.warn', `This view failed: ${e.message}`));
    }
  };
  run(props);
  return { update: (p) => run(p), dispose: () => { alive = false; } };
}

const table = (head, rows, empty) => (rows.length
  ? h('div.i-tablebox', h('table.i-table', h('thead', h('tr', head.map((x) => h('th', { class: x.r ? 'i-r' : '' }, x.t || x)))), h('tbody', rows)))
  : h('div.i-empty', empty));

// ---------------------------------------------------------- machine --

// machineOverview: its power, size, OS, place and addresses, and how to
// reach it.
export function machineOverview(root, props, api) {
  return mount(root, props, async ({ object: m }) => {
    const ns = m.metadata.namespace;
    const [nics, classes, vols] = await Promise.all([
      listOf(api, in_(N, ns, 'networkinterfaces')), listOf(api, `${C}/machineclasses`), listOf(api, in_(S, ns, 'volumes')),
    ]);
    const st = machineState(m);
    const cls = classes.find((c) => c.metadata.name === (m.spec.machineClassRef || {}).name);
    const disks = machineDisks(m);
    const root0 = disks.find((d) => d.root);
    const rootVol = root0 && vols.find((v) => v.metadata.name === root0.volume);
    const image = m.spec.image || (root0 && root0.image) || imageOfVolume(rootVol);
    const addr = addressesOf(m, nics);
    let total = 0;
    for (const d of disks) {
      const v = vols.find((x) => x.metadata.name === d.volume);
      const q = quantity(v ? v.spec.resources && v.spec.resources.storage : d.size);
      if (Number.isFinite(q)) total += q;
    }
    const zone = (m.spec.machinePoolSelector || {})[ZONE] || '';
    const user = ((m.metadata.annotations || {})[SSH_USER]) || 'core';
    const ssh = sshCommand(user, addr.public[0] || addr.private[0]);
    return h('div.i',
      h('div.i-hero-top',
        h('div.i-power', h('span.i-power-ring', { class: st.tone }, svg(ICON.power)),
          h('div', h('div.i-big', st.label), h('div.i-small.i-muted', st.text))),
        h('span.i-grow'),
        chip(`Power: ${m.spec.power || 'On'}`, m.spec.power === 'Off' ? 'sleep' : 'good', 'spec.power: what it is asked to be')),
      h('dl.i-strip',
        h('div', h('dt', 'Size'), h('dd', { title: (m.spec.machineClassRef || {}).name }, cls ? classWords(cls) : (m.spec.machineClassRef || {}).name || '—')),
        h('div', h('dt', 'Image'), h('dd.i-mono', { title: image }, image ? shortImage(image) : '—')),
        h('div', h('dt', 'Disks'), h('dd', `${disks.length} · ${total ? bytes(total) : '?'}`)),
        h('div', h('dt', 'Private IP'), h('dd.i-mono', addr.private.join(', ') || '—')),
        h('div', h('dt', 'Public IP'), h('dd.i-mono', addr.public.join(', ') || '—'))),
      ssh ? h('div.i-section', h('span.i-label', 'Connect'), command(api, ssh),
        !addr.public.length ? h('p.i-small.i-muted', 'It has no public IP: this reaches it from its network only. Assign a public IP to reach it from outside.') : null) : null,
      h('dl.i-facts',
        fact('Machine class', link(api, GROUPS.compute, 'MachineClass', '', (m.spec.machineClassRef || {}).name)),
        fact('Pool', m.spec.machinePoolRef ? link(api, GROUPS.compute, 'MachinePool', '', m.spec.machinePoolRef.name) : h('span.i-muted', 'not placed yet')),
        fact('Zone', zone ? mono(zone) : h('span.i-muted', 'not pinned')),
        fact('Hostname', m.spec.guestConfig && m.spec.guestConfig.hostname ? mono(m.spec.guestConfig.hostname) : dash()),
        fact('Ignition', m.spec.ignitionRef ? h('span', link(api, '', 'Secret', ns, m.spec.ignitionRef.name), h('span.i-muted.i-small', ` · key ${m.spec.ignitionRef.key || 'ignition.yaml'}`)) : h('span.i-muted', 'none')),
        fact('Machine ID', m.status && m.status.machineID ? h('div.i-mono.i-ellipsis', { title: m.status.machineID }, m.status.machineID.replace(/^.*:\/\//, '')) : dash())));
  });
}

// machineDisks: its disks, root first, each with what it is and whether
// it outlives the machine.
export function machineDisks_(root, props, api) {
  return mount(root, props, async ({ object: m }) => {
    const ns = m.metadata.namespace;
    const vols = await listOf(api, in_(S, ns, 'volumes'), { fresh: true });
    const rows = machineDisks(m).map((d) => {
      const v = vols.find((x) => x.metadata.name === d.volume);
      const vs = v ? volumeState(v) : null;
      const size = v ? bytes(quantity(v.spec.resources && v.spec.resources.storage)) : d.size ? bytes(quantity(d.size)) : '—';
      const kind = { volume: 'Volume', ephemeral: 'Ephemeral volume', local: 'Local disk', empty: 'Empty disk' }[d.kind];
      return h('tr',
        h('td', h('div.i-row', h('span.i-mono', d.name), d.root ? chip('root') : null)),
        h('td.i-mono', d.device || '—'),
        h('td', kind, h('div.i-tiny.i-muted', d.kind === 'volume' ? 'outlives the machine' : 'goes with the machine')),
        h('td', d.volume ? link(api, GROUPS.storage, 'Volume', ns, d.volume) : dash()),
        h('td.i-r.i-num', size),
        h('td', v ? h('span.i-muted.i-small', (v.spec.volumeClassRef || {}).name || '—') : dash()),
        h('td', chip(d.state, toneOf(d.state), vs ? vs.text : '')));
    });
    return h('div.i',
      table([{ t: 'Disk' }, { t: 'Device' }, { t: 'Kind' }, { t: 'Volume' }, { t: 'Size', r: true }, { t: 'Class' }, { t: 'On the machine' }], rows, 'It has no disks.'),
      h('p.i-small.i-muted', 'Attach a volume, detach one or resize it with the actions above. The guest sees a new disk at once and mounts it itself; a grown volume needs its file system grown in the guest.'));
  });
}

// machineNetwork: its interfaces, their network, addresses and public IP,
// and the network policies that select them.
export function machineNetwork(root, props, api) {
  return mount(root, props, async ({ object: m }) => {
    const ns = m.metadata.namespace;
    const [nics, pols] = await Promise.all([listOf(api, in_(N, ns, 'networkinterfaces'), { fresh: true }), listOf(api, in_(N, ns, 'networkpolicies'))]);
    const entries = machineNics(m);
    const rows = [];
    const selected = new Set();
    for (const e of entries) {
      const n = nics.find((x) => x.metadata.name === e.nic);
      const st = n ? nicState(n) : null;
      if (n) for (const p of pols) if (selects(p, n)) selected.add(p);
      rows.push(h('tr',
        h('td.i-mono', e.name),
        h('td', link(api, GROUPS.networking, 'NetworkInterface', ns, e.nic), h('div.i-tiny.i-muted', e.kind === 'ref' ? 'outlives the machine' : 'ephemeral')),
        h('td', link(api, GROUPS.networking, 'Network', ns, (n && n.spec.networkRef && n.spec.networkRef.name) || e.network)),
        h('td.i-mono', arr(n && n.status && n.status.ips).join(', ') || '—'),
        h('td.i-mono', (n && n.status && n.status.virtualIP) || h('span.i-faint', 'none')),
        h('td', chip(e.state, toneOf(e.state), st ? st.text : ''))));
    }
    return h('div.i',
      table(['Name', 'Interface', 'Network', 'Private IP', 'Public IP', 'On the machine'], rows, 'It has no network interface.'),
      h('div.i-section', h('span.i-label', 'Firewall'),
        selected.size
          ? h('div.i', [...selected].map((p) => policyTable(p, p.metadata.name)))
          : h('p.i-small.i-muted', 'No network policy selects its interfaces: what its network lets in reaches it.')));
  });
}

// selects says whether a network policy selects an interface: same
// network, labels matching.
export function selects(p, n) {
  if (!p.spec || !n.spec || (p.spec.networkRef || {}).name !== (n.spec.networkRef || {}).name) return false;
  const want = (p.spec.networkInterfaceSelector || {}).matchLabels || {};
  const have = n.metadata.labels || {};
  return Object.entries(want).every(([k, v]) => have[k] === v);
}

// policyRules are a network policy's rules, one a row: { dir, ports,
// peers }, in words.
export function policyRules(p) {
  const s = p.spec || {};
  const port = (x) => `${x.protocol || 'TCP'}${x.port ? ` ${x.port}${x.endPort ? `-${x.endPort}` : ''}` : ''}`;
  const ports = (r) => {
    const xs = arr(r.ports);
    if (!xs.length) return 'all traffic';
    return xs.every((x) => !x.port) ? `all ${xs.map((x) => x.protocol || 'TCP').join(' and ')}` : xs.map(port).join(', ');
  };
  const sel = (o) => Object.entries(o.matchLabels || {}).map(([k, v]) => `${k}=${v}`).join(', ');
  const peer = (x) => (x.ipBlock ? (['0.0.0.0/0', '::/0'].includes(x.ipBlock.cidr) ? 'anywhere' : x.ipBlock.cidr)
    : x.objectSelector ? `${x.objectSelector.kind === 'NetworkInterface' ? 'interfaces' : x.objectSelector.kind === 'LoadBalancer' ? 'load balancers' : 'objects'} labelled ${sel(x.objectSelector)}` : '?');
  const peers = (xs) => [...new Set(arr(xs).map(peer))].join(', ') || 'anywhere';
  return [
    ...arr(s.ingress).map((r) => ({ dir: 'in', ports: ports(r), peers: peers(r.from) })),
    ...arr(s.egress).map((r) => ({ dir: 'out', ports: ports(r), peers: peers(r.to) })),
  ];
}

// policyWords says a network policy in words: { short, long, selector }.
export function policyWords(p) {
  const s = p.spec || {};
  const rules = policyRules(p);
  const types = arr(s.policyTypes);
  const ins = rules.filter((r) => r.dir === 'in');
  const outs = rules.filter((r) => r.dir === 'out');
  const selector = Object.entries((s.networkInterfaceSelector || {}).matchLabels || {}).map(([k, v]) => `${k}=${v}`).join(', ');
  const short = [
    ins.length ? `in: ${ins.map((r) => r.ports).join('; ')}` : types.includes('Ingress') ? 'in: nothing' : '',
    outs.length ? `out: ${outs.map((r) => r.ports).join('; ')}` : types.includes('Egress') ? 'out: nothing' : '',
  ].filter(Boolean).join(' · ') || '—';
  const long = `For the interfaces labelled ${selector || '(any)'} in ${(s.networkRef || {}).name || '?'}: ${[
    ins.length ? `lets in ${ins.map((r) => `${r.ports} from ${r.peers}`).join('; ')}` : types.includes('Ingress') ? 'lets nothing in' : '',
    outs.length ? `lets out ${outs.map((r) => `${r.ports} to ${r.peers}`).join('; ')}` : types.includes('Egress') ? 'lets nothing out' : '',
  ].filter(Boolean).join('; ') || 'no rules'}.`;
  return { short, long, selector };
}

// policyTable draws a network policy's rules.
function policyTable(p, title) {
  const w = policyWords(p);
  const rows = policyRules(p).map((r) => h('tr', h('td', chip(r.dir === 'in' ? 'In' : 'Out', r.dir === 'in' ? 'wait' : '')), h('td.i-mono', r.ports), h('td', r.peers)));
  return h('div.i-section',
    title ? h('div.i-row', h('b.i-small', title), h('span.i-tiny.i-muted', `interfaces labelled ${w.selector || '(any)'}`)) : null,
    table(['', 'Ports', 'From / to'], rows, 'It has no rules: with its policy types, it lets nothing through.'));
}

// ignitionView: a machine's Ignition, as a reference only.
export function ignitionView(root, props, api) {
  return mount(root, props, async ({ object: m }) => {
    const ref = m.spec.ignitionRef;
    return h('div.i',
      ref
        ? h('dl.i-facts', fact('Secret', link(api, '', 'Secret', m.metadata.namespace, ref.name)), fact('Key', mono(ref.key || 'ignition.yaml')), fact('Hostname', mono((m.spec.guestConfig || {}).hostname || '—')))
        : h('div.i-empty', 'It has no Ignition: it boots with what its image has.'),
      h('div.i-note', h('b', 'Thatch does not read the Secret. '),
        'Ignition is the machine\'s first-boot configuration (users, SSH keys, files, services), rendered JSON despite the key\'s name. It is read once, on the first boot: changing the Secret later changes nothing on this machine. If the machine is Pending with IgnitionNotReady, the Secret or its key is missing in this namespace.'));
  });
}

// consoleView: the machine's serial console. IronCore serves it at the
// machine's exec subresource, a WebSocket (v4.channel.k8s.io) that the
// machine's pool proxies to its host. Thatch 0.4 gives a plugin's frame
// no WebSocket and no exec, so this view shows the console as it will
// be, says what it needs, and what reaches the machine meanwhile.
export function consoleView(root, props, api) {
  return mount(root, props, async ({ object: m }) => {
    const ns = m.metadata.namespace;
    const st = machineState(m);
    const nics = await listOf(api, in_(N, ns, 'networkinterfaces'));
    const addr = addressesOf(m, nics);
    const path = `/apis/${GROUPS.compute}/v1alpha1/namespaces/${ns}/machines/${m.metadata.name}/exec`;
    const running = (m.status || {}).state === 'Running';
    const body = h('div.i-term-body',
      h('span.c', `# serial console of ${m.metadata.name} (ttyS0)\n`),
      h('span.c', `# ${path}\n`),
      h('span.c', '# subprotocol v4.channel.k8s.io: 0 stdin · 1 stdout · 2 stderr · 3 status · 4 resize\n\n'),
      running ? h('span.y', 'Not connected: this Thatch cannot open the console yet.\n') : h('span.y', `The machine is ${st.label.toLowerCase()}: the console needs it running.\n`),
      h('span', '\n'), h('span.cursor'));
    return h('div.i',
      h('div.i-term',
        h('div.i-term-bar', h('span.i-dots', h('i'), h('i'), h('i')), h('b', `Console · ${m.metadata.name}`), h('span.i-grow'), chip(running ? 'running' : st.label.toLowerCase(), running ? 'good' : st.tone), h('span', '80 × 24')),
        body,
        h('div.i-term-foot',
          h('button.i-btn.small.primary', { disabled: true, title: 'Needs a stream to machines/exec, which Thatch does not give a plugin yet' }, svg(ICON.terminal), 'Connect'),
          h('span', 'Keys typed in the console, Tab and Escape too, go to the machine.'))),
      h('div.i-note.warn', h('b', 'Not available in this Thatch. '),
        `The console is a WebSocket to the API server at machines/exec, which IronCore's machine pool forwards to the VM's serial port. A plugin's frame has no network, and Thatch gives it no exec stream yet (its own pod console, ADR 0006, is not built either). It needs the permission compute.ironcore.dev machines/exec (create, get).`),
      addr.public.length || addr.private.length
        ? h('div.i-section', h('span.i-label', 'Meanwhile, with SSH'), command(api, sshCommand(((m.metadata.annotations || {})[SSH_USER]) || 'core', addr.public[0] || addr.private[0])))
        : null,
      h('div.i-section', h('span.i-label', 'Or with kubectl and a WebSocket client'),
        h('ol.i-steps',
          h('li', 'Run ', h('code', 'kubectl proxy'), ' on your machine.'),
          h('li', 'Connect with the subprotocol ', h('code', 'v4.channel.k8s.io'), ' to ', h('code', `ws://127.0.0.1:8001${path}`), '; the first byte of each frame is its channel.'))));
  });
}

// ---------------------------------------------------------- volume --

export function volumeOverview(root, props, api) {
  return mount(root, props, async ({ object: v }) => {
    const ns = v.metadata.namespace;
    const st = volumeState(v);
    const cls = v.spec.volumeClassRef && await api.json(`${S}/volumeclasses/${enc(v.spec.volumeClassRef.name)}`).catch(() => null);
    const want = quantity(v.spec.resources && v.spec.resources.storage);
    const have = quantity(v.status && v.status.resources && v.status.resources.storage);
    const image = imageOfVolume(v);
    const eph = (v.metadata.annotations || {})[EPHEMERAL];
    return h('div.i',
      h('div.i-hero-top',
        h('div', h('div.i-big', bytes(want)), h('div.i-small.i-muted', st.text)),
        h('span.i-grow'), chip(st.label, st.tone)),
      Number.isFinite(have) && have > 0 && Math.abs(have - want) > 1 ? h('div.i-note', `It is ${bytes(have)} now; it grows to ${bytes(want)}.`) : null,
      h('dl.i-facts',
        fact('Attached to', v.spec.claimRef && v.spec.claimRef.name ? link(api, GROUPS.compute, 'Machine', ns, v.spec.claimRef.name) : h('span.i-muted', 'no machine')),
        fact('Volume class', h('span', link(api, GROUPS.storage, 'VolumeClass', '', (v.spec.volumeClassRef || {}).name), cls ? h('div.i-tiny.i-muted', volumeClassWords(cls)) : null)),
        fact('Pool', v.spec.volumePoolRef ? link(api, GROUPS.storage, 'VolumePool', '', v.spec.volumePoolRef.name) : h('span.i-muted', 'not placed yet')),
        fact('Made from', image ? mono(shortImage(image), image) : v.spec.dataSource && v.spec.dataSource.volumeSnapshotRef ? link(api, GROUPS.storage, 'VolumeSnapshot', ns, v.spec.dataSource.volumeSnapshotRef.name) : h('span.i-muted', 'empty')),
        fact('Encryption', v.spec.encryption && v.spec.encryption.secretRef ? h('span', 'with the key in ', link(api, '', 'Secret', ns, v.spec.encryption.secretRef.name)) : h('span.i-muted', 'the pool\'s')),
        fact('Lifetime', eph ? h('span', 'ephemeral: goes with ', mono(String(eph).replace(/^.*\//, ''))) : 'its own: outlives any machine'),
        fact('Driver', v.status && v.status.access ? mono(`${v.status.access.driver || '?'} · ${v.status.access.handle || ''}`) : dash())));
  });
}

// ---------------------------------------------------------- interface, network --

export function nicOverview(root, props, api) {
  return mount(root, props, async ({ object: n }) => {
    const ns = n.metadata.namespace;
    const [vips, pols, lbs] = await Promise.all([listOf(api, in_(N, ns, 'virtualips')), listOf(api, in_(N, ns, 'networkpolicies')), listOf(api, in_(N, ns, 'loadbalancers'))]);
    const st = nicState(n);
    const vip = vips.find((v) => (v.spec.targetRef || {}).name === n.metadata.name) || (n.spec.virtualIP && n.spec.virtualIP.virtualIPRef && vips.find((v) => v.metadata.name === n.spec.virtualIP.virtualIPRef.name));
    const myPols = pols.filter((p) => selects(p, n));
    const myLbs = lbs.filter((l) => (l.spec.networkRef || {}).name === (n.spec.networkRef || {}).name && Object.entries(((l.spec.networkInterfaceSelector || {}).matchLabels) || {}).every(([k, v]) => (n.metadata.labels || {})[k] === v) && Object.keys(((l.spec.networkInterfaceSelector || {}).matchLabels) || {}).length);
    return h('div.i',
      h('div.i-hero-top', h('div', h('div.i-big.i-mono', arr(n.status && n.status.ips).join(', ') || 'no address yet'), h('div.i-small.i-muted', st.text)), h('span.i-grow'), chip(st.label, st.tone)),
      h('dl.i-facts',
        fact('Network', link(api, GROUPS.networking, 'Network', ns, (n.spec.networkRef || {}).name)),
        fact('Machine', n.spec.machineRef && n.spec.machineRef.name ? link(api, GROUPS.compute, 'Machine', ns, n.spec.machineRef.name) : h('span.i-muted', 'none')),
        fact('Public IP', n.status && n.status.virtualIP ? h('span', mono(n.status.virtualIP), vip ? h('span.i-muted.i-small', ' · ', link(api, GROUPS.networking, 'VirtualIP', ns, vip.metadata.name)) : null) : h('span.i-muted', 'none')),
        fact('IP families', arr(n.spec.ipFamilies).join(', ') || '—'),
        fact('Load balancers', myLbs.length ? h('span', myLbs.map((l, i) => [i ? ', ' : '', link(api, GROUPS.networking, 'LoadBalancer', ns, l.metadata.name)])) : h('span.i-muted', 'none')),
        fact('Lifetime', (n.metadata.annotations || {})[EPHEMERAL] ? 'ephemeral: goes with its machine' : 'its own')),
      h('div.i-section', h('span.i-label', 'Firewall'),
        myPols.length ? h('div.i', myPols.map((p) => policyTable(p, p.metadata.name))) : h('p.i-small.i-muted', 'No network policy selects it.')));
  });
}

export function networkOverview(root, props, api) {
  return mount(root, props, async ({ object: net }) => {
    const ns = net.metadata.namespace;
    const [nics, nats, lbs, pols, machines] = await Promise.all(['networkinterfaces', 'natgateways', 'loadbalancers', 'networkpolicies'].map((r) => listOf(api, in_(N, ns, r))).concat(listOf(api, in_(C, ns, 'machines'))));
    const mine = (xs) => xs.filter((x) => (x.spec.networkRef || {}).name === net.metadata.name);
    const ifs = mine(nics);
    const rows = ifs.map((n) => {
      const st = nicState(n);
      const m = n.spec.machineRef && n.spec.machineRef.name;
      return h('tr',
        h('td', link(api, GROUPS.networking, 'NetworkInterface', ns, n.metadata.name)),
        h('td', m ? link(api, GROUPS.compute, 'Machine', ns, m) : h('span.i-faint', 'none')),
        h('td.i-mono', arr(n.status && n.status.ips).join(', ') || '—'),
        h('td.i-mono', (n.status && n.status.virtualIP) || h('span.i-faint', '—')),
        h('td', chip(st.label, st.tone, st.text)));
    });
    const peers = arr(net.spec && net.spec.peerings);
    return h('div.i',
      h('div.i-tiles',
        h('div.i-tile', h('span.i-small.i-muted', 'Interfaces'), h('span.i-v', String(ifs.length))),
        h('div.i-tile', h('span.i-small.i-muted', 'Machines'), h('span.i-v', String(new Set(ifs.map((n) => n.spec.machineRef && n.spec.machineRef.name).filter((x) => x && machines.some((m) => m.metadata.name === x))).size))),
        h('div.i-tile', h('span.i-small.i-muted', 'NAT gateways'), h('span.i-v', String(mine(nats).length))),
        h('div.i-tile', h('span.i-small.i-muted', 'Load balancers'), h('span.i-v', String(mine(lbs).length))),
        h('div.i-tile', h('span.i-small.i-muted', 'Policies'), h('span.i-v', String(mine(pols).length)))),
      table(['Interface', 'Machine', 'Private IP', 'Public IP', 'State'], rows, 'No interface is in this network.'),
      !mine(nats).length ? h('div.i-note', 'It has no NAT gateway: machines without a public IP cannot reach the internet.') : null,
      peers.length ? h('div.i-section', h('span.i-label', 'Peered with'), h('div.i-row', peers.map((p) => chip(`${p.networkRef.namespace ? `${p.networkRef.namespace}/` : ''}${p.networkRef.name}`, toneOf(((arr(net.status && net.status.peerings).find((x) => x.name === p.name)) || {}).state || 'Pending'))))) : null);
  });
}

export function policyView(root, props) {
  return mount(root, props, async ({ object: p }) => {
    return h('div.i', h('p.i-small.i-muted', policyWords(p).long), policyTable(p));
  });
}

// ---------------------------------------------------------- bucket --

export function bucketAccess(root, props, api) {
  return mount(root, props, async ({ object: b }) => {
    const s = b.status || {};
    const acc = s.access || {};
    const ns = b.metadata.namespace;
    return h('div.i',
      h('dl.i-facts',
        fact('State', chip(s.state || 'Pending', toneOf(s.state || 'Pending'))),
        fact('Endpoint', acc.endpoint ? mono(acc.endpoint) : h('span.i-muted', 'once it is available')),
        fact('Access keys', acc.secretRef ? link(api, '', 'Secret', ns, acc.secretRef.name) : h('span.i-muted', 'once it is available')),
        fact('Bucket class', link(api, GROUPS.storage, 'BucketClass', '', (b.spec.bucketClassRef || {}).name))),
      acc.endpoint ? command(api, `aws --endpoint-url https://${String(acc.endpoint).replace(/^https?:\/\//, '')} s3 ls`) : null,
      acc.secretRef ? h('p.i-small.i-muted', 'Its access key and secret are in the Secret above; Thatch does not read it. With kubectl: ', h('code', `kubectl -n ${ns} get secret ${acc.secretRef.name} -o yaml`), '.') : null);
  });
}

// ---------------------------------------------------------- home --

// usageView: what the namespace uses, against its quotas if they may be
// read.
export function usageView(root, props, api) {
  return mount(root, props, async ({ ns }) => {
    const [machines, classes, volumes, vips, nics, quotas] = await Promise.all([
      listOf(api, in_(C, ns, 'machines')), listOf(api, `${C}/machineclasses`), listOf(api, in_(S, ns, 'volumes')),
      listOf(api, in_(N, ns, 'virtualips')), listOf(api, in_(N, ns, 'networkinterfaces')), readOr(api, in_(Q, ns, 'resourcequotas')),
    ]);
    const u = usageOf({ machines, classes, volumes, vips, nics });
    const rows = quotaRows(quotas.items);
    const limit = (re) => rows.find((r) => re.test(r.resource));
    const tile = (label, value, unit, q) => {
      const ratio = q ? Math.min(1, q.ratio || 0) : null;
      return h('div.i-tile',
        h('span.i-small.i-muted', label),
        h('span.i-v', value, unit ? h('small', unit) : null),
        q ? h('div.i-meter', h('div.i-meter-bar', { class: ratio > 0.9 ? 'bad' : ratio > 0.75 ? 'warn' : 'good' }, h('i', { style: { width: `${Math.round(ratio * 100)}%` } })),
          h('span.i-tiny.i-muted', `of ${isBytesResource(q.resource) ? bytes(quantity(q.hard)) : q.hard} (quota)`)) : null);
    };
    const mem = bytes(u.memory).split(' ');
    const sto = bytes(u.storage).split(' ');
    return h('div.i',
      h('div.i-tiles',
        tile('Machines on', `${u.on}`, `of ${u.machines}`, limit(/^count\/machines/)),
        tile('vCPU', cpus(u.cpu), '', limit(/^(requests\.)?cpu$/)),
        tile('Memory', mem[0], mem[1], limit(/^(requests\.)?memory$/)),
        tile('Storage', sto[0], sto[1], limit(/^(requests\.)?storage$/))),
      quotas.denied
        ? h('p.i-tiny.i-muted', 'Your account may not read the namespace\'s quotas: IronCore refuses a create beyond them with "exceeded quota".')
        : !rows.length ? h('p.i-tiny.i-muted', 'The namespace has no quota.') : h('p.i-tiny.i-muted', `${rows.length} quota limits: ${rows.map((r) => `${quotaWords(r.resource)} ${isBytesResource(r.resource) ? bytes(quantity(r.used)) : r.used}/${isBytesResource(r.resource) ? bytes(quantity(r.hard)) : r.hard}`).join(' · ')}`));
  });
}

// zonesView: how many more machines of each class each zone takes.
export function zonesView(root, props, api) {
  return mount(root, props, async () => {
    const [pools, classes] = await Promise.all([readOr(api, `${C}/machinepools`), listOf(api, `${C}/machineclasses`)]);
    if (pools.denied) return h('div.i-empty', 'Your account may not read machine pools.');
    const cap = capacityOf(pools.items, classes).filter((c) => c.capacity > 0 || c.total > 0);
    const zones = [...new Set(pools.items.map((p) => (p.metadata.labels || {})[ZONE] || '—'))].sort();
    if (!cap.length) return h('div.i-empty', 'The pools report no room per class.');
    const max = Math.max(1, ...cap.flatMap((c) => Object.values(c.zones)));
    const cls = new Map(classes.map((c) => [c.metadata.name, c]));
    const cells = [h('div.i-hd', 'Class'), ...zones.map((z) => h('div.i-hd.i-mono', z)), h('div.i-hd', 'Total')];
    for (const c of cap) {
      cells.push(h('div', h('span.i-mono', c.class), h('div.i-tiny.i-muted', classWords(cls.get(c.class)))));
      for (const z of zones) {
        const n = c.zones[z] || 0;
        cells.push(h('div.i-cell', { class: n ? '' : 'zero' }, h('span', String(n)), n ? h('i', { style: { width: `${Math.max(4, Math.round((n / max) * 60))}px` } }) : null));
      }
      cells.push(h('div.i-num', h('b', String(c.total))));
    }
    return h('div.i',
      h('div.i-heat', { style: { gridTemplateColumns: `minmax(140px, 1.4fr) repeat(${zones.length}, 1fr) 70px` } }, cells),
      h('p.i-tiny.i-muted', `Room: how many more machines of a class the Ready pools of a zone can take (${pools.items.length} pools).`));
  });
}

export { machineDisks_ as machineDisks };
