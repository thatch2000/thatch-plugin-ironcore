// SPDX-FileCopyrightText: Malte Janduda
// SPDX-License-Identifier: Apache-2.0

// The IronCore plugin's code, which Thatch runs in a frame of its own: no
// network, the cluster only through Thatch, and only as far as the
// manifest's permissions, which the person granted, allow.
//
// values.*   list columns that need more than a path
// views.*    the parts of pages that the host's widgets cannot draw
// steps.*    the forms of the actions (their ask steps' schemaFrom)

import {
  GROUPS, addressesOf, bytes, classWords, cpus, imageOfVolume, machineDisks, machineImage, machineState,
  nicState, quantity, shortImage, usedImages, volumeClassWords, volumeState,
} from './ironcore.js';
import * as F from './forms.js';
import * as V from './views.js';
import { listOf, nsOf } from './read.js';

const arr = (v) => (Array.isArray(v) ? v : []);
const C = `/apis/${GROUPS.compute}/v1alpha1`;
const S = `/apis/${GROUPS.storage}/v1alpha1`;
const N = `/apis/${GROUPS.networking}/v1alpha1`;
const P = `/apis/${GROUPS.ipam}/v1alpha1`;
const api0 = () => globalThis.thatch;
const in_ = (base, ns, res) => (ns ? `${base}/namespaces/${encodeURIComponent(ns)}/${res}` : `${base}/${res}`);

// ---------------------------------------------------------- values --

export const values = {
  // state: a machine's state in words.
  state: (m) => { const s = machineState(m); return { text: s.label, title: s.text, tone: s.tone }; },
  // size: "4 vCPU · 32 GiB" of its class.
  size: async (m, ctx, api = api0()) => {
    const name = m.spec && m.spec.machineClassRef && m.spec.machineClassRef.name;
    const cls = api ? (await listOf(api, `${C}/machineclasses`)).find((c) => c.metadata.name === name) : null;
    return { text: cls ? classWords(cls) : name || '—', title: name };
  },
  // addresses: "10.0.0.4 · 203.0.113.7", private and public.
  addresses: async (m, ctx, api = api0()) => {
    if (!api) return '—';
    const nics = await listOf(api, in_(N, m.metadata.namespace, 'networkinterfaces'));
    const a = addressesOf(m, nics);
    if (!a.private.length && !a.public.length) return '—';
    return { text: [...a.private, ...a.public].join(' · '), title: `Private: ${a.private.join(', ') || '—'}\nPublic: ${a.public.join(', ') || '—'}` };
  },
  // image: the OS it boots, short.
  image: async (m, ctx, api = api0()) => {
    let img = machineImage(m);
    if (!img && api) {
      const root = machineDisks(m).find((d) => d.root);
      if (root && root.volume) {
        const vols = await listOf(api, in_(S, m.metadata.namespace, 'volumes'));
        img = imageOfVolume(vols.find((v) => v.metadata.name === root.volume));
      }
    }
    return img ? { text: shortImage(img), title: img } : '—';
  },
  // disks: "2 · 192 GiB".
  disks: async (m, ctx, api = api0()) => {
    const ds = machineDisks(m);
    if (!ds.length) return '—';
    let total = 0;
    const vols = api ? await listOf(api, in_(S, m.metadata.namespace, 'volumes')) : [];
    for (const d of ds) {
      const v = vols.find((x) => x.metadata.name === d.volume);
      const q = quantity(v ? v.spec && v.spec.resources && v.spec.resources.storage : d.size);
      if (Number.isFinite(q)) total += q;
    }
    return { text: `${ds.length} · ${total ? bytes(total) : '?'}`, title: ds.map((d) => `${d.device || '—'} ${d.name}: ${d.kind}${d.volume ? ` ${d.volume}` : ''}`).join('\n') };
  },
  // volumeState: "In use" for a volume a machine claims.
  volumeState: (v) => { const s = volumeState(v); return { text: s.label, title: s.text, tone: s.tone }; },
  size_: (v) => bytes(quantity(v.spec && v.spec.resources && v.spec.resources.storage)),
  volumeImage: (v) => { const i = imageOfVolume(v); return i ? { text: shortImage(i), title: i } : '—'; },
  nicState: (n) => { const s = nicState(n); return { text: s.label, title: s.text, tone: s.tone }; },
  nicAddresses: (n) => {
    const ips = arr(n.status && n.status.ips);
    const vip = n.status && n.status.virtualIP;
    return ips.length || vip ? { text: [...ips, ...(vip ? [vip] : [])].join(' · '), title: `Private: ${ips.join(', ') || '—'}\nPublic: ${vip || '—'}` } : '—';
  },
  // interfaces: the number of interfaces in a network.
  interfaces: async (net, ctx, api = api0()) => {
    if (!api) return '—';
    const nics = await listOf(api, in_(N, net.metadata.namespace, 'networkinterfaces'));
    const n = nics.filter((x) => x.spec && x.spec.networkRef && x.spec.networkRef.name === net.metadata.name).length;
    return String(n);
  },
  ports: (lb) => arr(lb.spec && lb.spec.ports).map((p) => `${p.protocol || 'TCP'} ${p.port}${p.endPort ? `-${p.endPort}` : ''}`).join(', ') || '—',
  lbAddresses: (lb) => arr(lb.status && lb.status.ips).join(', ') || arr(lb.spec && lb.spec.ips).map((x) => x.value || '').filter(Boolean).join(', ') || '—',
  policyRules: (p) => V.policyWords(p).short,
  classSize: (c) => classWords(c) || '—',
  volumeClassWords: (c) => volumeClassWords(c) || '—',
  // room: how many more machines of each class a pool takes.
  room: (p) => {
    const a = (p.status && p.status.allocatable) || {};
    const parts = Object.entries(a).filter(([k]) => k.startsWith('class/machine.')).map(([k, v]) => [k.slice('class/machine.'.length), quantity(v)]);
    if (!parts.length) return '—';
    parts.sort((x, y) => x[0].localeCompare(y[0]));
    return { text: parts.map(([k, v]) => `${v} × ${k.replace(/^.*-(?=\d+cpu$)/, '')}`).join(' · '), title: parts.map(([k, v]) => `${k}: room for ${v}`).join('\n') };
  },
  zone: (p) => ((p.metadata.labels || {})['topology.ironcore.dev/zone']) || '—',
  cpus: (c) => cpus(c.capabilities && c.capabilities.cpu),
};

// ---------------------------------------------------------- views --

export const views = {
  machine: V.machineOverview,
  machineDisks: V.machineDisks,
  machineNetwork: V.machineNetwork,
  ignition: V.ignitionView,
  console: V.consoleView,
  volume: V.volumeOverview,
  nic: V.nicOverview,
  network: V.networkOverview,
  policy: V.policyView,
  bucket: V.bucketAccess,
  usage: V.usageView,
  zones: V.zonesView,
};

// ---------------------------------------------------------- steps --

const answersNs = (ctx) => (ctx.answers && ctx.answers.namespace) || nsOf(ctx);

// withNamespace puts the namespace into a create's form: hidden, the
// picker's, when the picker is on one; asked, when it is on all. The
// change steps read it as answers.namespace.
export function withNamespace(form, ns) {
  const field = ns
    ? { type: 'string', 'x-hidden': true, default: ns }
    : { type: 'string', title: 'Namespace', pattern: '^[a-z0-9]([-a-z0-9]*[a-z0-9])?$', 'x-patternWords': 'a namespace', 'x-mono': true, description: 'The namespace picker is on all namespaces: name the one it goes into.' };
  return { ...form, required: ns ? form.required || [] : ['namespace', ...(form.required || [])], properties: { namespace: field, ...form.properties } };
}

export const steps = {
  async vmBasics(ctx, api) {
    const ns = answersNs(ctx);
    const [classes, pools, machines] = await Promise.all([
      listOf(api, `${C}/machineclasses`), listOf(api, `${C}/machinepools`), ns ? listOf(api, in_(C, ns, 'machines')) : [],
    ]);
    return withNamespace(F.vmBasics({ classes, pools, taken: machines.map((m) => m.metadata.name) }), ns);
  },
  async vmImage(ctx, api) {
    const ns = answersNs(ctx);
    const [machines, volumes, volumeClasses] = await Promise.all([
      listOf(api, in_(C, ns, 'machines')), listOf(api, in_(S, ns, 'volumes')), listOf(api, `${S}/volumeclasses`),
    ]);
    return F.vmImage({ images: usedImages(machines, volumes), volumeClasses });
  },
  async vmZone(ctx, api) {
    const [machinePools, volumePools] = await Promise.all([listOf(api, `${C}/machinepools`), listOf(api, `${S}/volumepools`)]);
    return F.vmZone({ machinePools, volumePools, machineClass: ctx.answers.machineClass, volumeClass: ctx.answers.volumeClass });
  },
  async vmNetwork(ctx, api) {
    const ns = answersNs(ctx);
    const [networks, prefixes, natGateways] = await Promise.all([
      listOf(api, in_(N, ns, 'networks')), listOf(api, in_(P, ns, 'prefixes')), listOf(api, in_(N, ns, 'natgateways')),
    ]);
    return F.vmNetwork({ networks, prefixes, natGateways, name: ctx.answers.name });
  },
  async vmAccess(ctx, api) {
    const ns = answersNs(ctx);
    const secrets = await listOf(api, `/api/v1/namespaces/${encodeURIComponent(ns)}/secrets`, { metadataOnly: true });
    return F.vmAccess({ secrets, name: ctx.answers.name });
  },
  async vmReview(ctx, api) {
    const ns = answersNs(ctx);
    const natGateways = await listOf(api, in_(N, ns, 'natgateways'), { fresh: true });
    return F.vmReview({ answers: ctx.answers, ns, natGateways });
  },
  async attachVolume(ctx, api) {
    const m = ctx.object;
    return F.attachVolumeForm({ machine: m, volumes: await listOf(api, in_(S, m.metadata.namespace, 'volumes'), { fresh: true }) });
  },
  detachVolume: (ctx) => F.detachVolumeForm({ machine: ctx.object }),
  async attachToMachine(ctx, api) {
    const v = ctx.object;
    return F.attachToMachineForm({ volume: v, machines: await listOf(api, in_(C, v.metadata.namespace, 'machines'), { fresh: true }) });
  },
  async attachNic(ctx, api) {
    const m = ctx.object;
    return F.attachNicForm({ machine: m, nics: await listOf(api, in_(N, m.metadata.namespace, 'networkinterfaces'), { fresh: true }) });
  },
  detachNic: (ctx) => F.detachNicForm({ machine: ctx.object }),
  async publicIp(ctx, api) {
    const o = ctx.object;
    const ns = o.metadata.namespace;
    const [nics, vips] = await Promise.all([listOf(api, in_(N, ns, 'networkinterfaces'), { fresh: true }), listOf(api, in_(N, ns, 'virtualips'), { fresh: true })]);
    return o.kind === 'NetworkInterface' ? F.publicIpForm({ nic: o, vips }) : F.publicIpForm({ machine: o, nics, vips });
  },
  async resizeVolume(ctx, api) {
    const v = ctx.object;
    const name = v.spec && v.spec.volumeClassRef && v.spec.volumeClassRef.name;
    const cls = name ? await api.json(`${S}/volumeclasses/${encodeURIComponent(name)}`).catch(() => null) : null;
    return F.resizeForm({ volume: v, volumeClass: cls });
  },
  confirmDeletion: (ctx) => F.deleteForm({ object: ctx.object }),
  confirmMachineDeletion: (ctx) => {
    const m = ctx.object;
    const keep = machineDisks(m).filter((d) => d.kind === 'volume').map((d) => d.volume);
    const gone = machineDisks(m).filter((d) => d.kind !== 'volume').map((d) => d.name);
    const list = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}` : xs[0]);
    const words = [
      keep.length ? `${keep.length > 1 ? 'Its volumes' : 'Its volume'} ${list(keep)} ${keep.length > 1 ? 'are' : 'is'} kept.` : '',
      gone.length ? `${gone.length > 1 ? 'Its disks' : 'Its disk'} ${list(gone)} ${gone.length > 1 ? 'go' : 'goes'} with it, with the data on ${gone.length > 1 ? 'them' : 'it'}.` : '',
    ].filter(Boolean).join(' ');
    return F.deleteForm({ object: m, words });
  },
  async network(ctx, api) {
    const ns = answersNs(ctx);
    return withNamespace(F.networkForm({ taken: ns ? (await listOf(api, in_(N, ns, 'networks'))).map((n) => n.metadata.name) : [] }), ns);
  },
  networkReview: (ctx) => F.networkReview({ answers: ctx.answers }),
  async bucket(ctx, api) {
    const ns = answersNs(ctx);
    const [classes, buckets] = await Promise.all([listOf(api, `${S}/bucketclasses`), ns ? listOf(api, in_(S, ns, 'buckets')) : []]);
    const form = F.bucketForm({ classes, taken: buckets.map((b) => b.metadata.name) });
    if (!classes.length) {
      // The class list is not readable (or empty): type it.
      form.properties.bucketClass = { type: 'string', title: 'Bucket class', 'x-mono': true, description: 'Your account may not list bucket classes: type the name of one.' };
    }
    return withNamespace(form, ns);
  },
};
