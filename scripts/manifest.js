// SPDX-FileCopyrightText: Malte Janduda
// SPDX-License-Identifier: Apache-2.0

// The plugin's manifest, thatch-plugin.json, written from this file:
// `node scripts/manifest.js` writes it, and the tests check that the
// committed one is this one. Predicates, kinds and actions repeat across
// the manifest (a machine's state is in its status rules, its lists and
// the home's attention); here they are written once.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;

const COMPUTE = 'compute.ironcore.dev';
const STORAGE = 'storage.ironcore.dev';
const NET = 'networking.ironcore.dev';
const IPAM = 'ipam.ironcore.dev';
const CORE = 'core.ironcore.dev';

const K = {
  Machine: { group: COMPUTE, kind: 'Machine' },
  MachineClass: { group: COMPUTE, kind: 'MachineClass' },
  MachinePool: { group: COMPUTE, kind: 'MachinePool' },
  Volume: { group: STORAGE, kind: 'Volume' },
  VolumeSnapshot: { group: STORAGE, kind: 'VolumeSnapshot' },
  VolumeClass: { group: STORAGE, kind: 'VolumeClass' },
  VolumePool: { group: STORAGE, kind: 'VolumePool' },
  Bucket: { group: STORAGE, kind: 'Bucket' },
  BucketClass: { group: STORAGE, kind: 'BucketClass' },
  BucketPool: { group: STORAGE, kind: 'BucketPool' },
  Network: { group: NET, kind: 'Network' },
  NetworkInterface: { group: NET, kind: 'NetworkInterface' },
  VirtualIP: { group: NET, kind: 'VirtualIP' },
  LoadBalancer: { group: NET, kind: 'LoadBalancer' },
  NATGateway: { group: NET, kind: 'NATGateway' },
  NetworkPolicy: { group: NET, kind: 'NetworkPolicy' },
  Prefix: { group: IPAM, kind: 'Prefix' },
  ResourceQuota: { group: CORE, kind: 'ResourceQuota' },
  Secret: { group: '', kind: 'Secret' },
};

// ---------------------------------------------------------- predicates --

const P = {
  deleting: { path: '.metadata.deletionTimestamp', exists: true },
  notDeleting: { path: '.metadata.deletionTimestamp', exists: false },
  state: (...v) => (v.length === 1 ? { path: '.status.state', equals: v[0] } : { path: '.status.state', in: v }),
  powerOff: { path: '.spec.power', equals: 'Off' },
  powerOn: { path: '.spec.power', notIn: ['Off'] },
  noState: { path: '.status.state', exists: false },
  shoot: { path: '.metadata.name', matches: '^shoot--' },
  any: { path: '.metadata.name', exists: true },
};
const all = (...xs) => ({ all: xs });
const any = (...xs) => ({ any: xs });
const not = (x) => ({ not: x });
const FALSE_MSG = '{{ object.status.conditions[?(@.status=="False")].message | default:\'its disks and interfaces are being attached\' }}';

// A machine that is a Gardener shoot's worker, or this person's own
// server, is not to be switched off by accident: changes say so.
const CAREFUL = '**Whose machine is it?** A machine may be someone\'s server or run other people\'s workloads. Machines named `shoot--…` are the nodes of a Gardener cluster: Gardener\'s machine controller owns them, and changing them here takes the cluster\'s workloads with them.';
const notShoot = { not: P.shoot, message: 'This machine is a node of a Gardener cluster (its name starts with shoot--). Gardener manages it: change the cluster\'s worker pool instead, not the machine.' };

// ---------------------------------------------------------- kinds --

const stateRules = (extra = []) => [
  { when: P.deleting, tone: 'wait', label: 'Deleting', text: 'Its pool deletes it.' },
  ...extra,
  { when: P.state('Available', 'Ready', 'Allocated'), tone: 'good', label: '{{ object.status.state }}' },
  { when: P.state('Error', 'Failed', 'Offline'), tone: 'bad', label: '{{ object.status.state }}', text: 'Its events say why.' },
  { when: P.state('Pending'), tone: 'wait', label: 'Pending' },
  { when: P.any, tone: 'off', label: '{{ object.status.state | default:\'—\' }}' },
];

const machine = {
  ...K.Machine,
  displayName: 'machine', plural: 'machines',
  description: 'A virtual machine: its size is its machine class, its disks are volumes, its network interfaces are in networks. spec.power switches it on and off.',
  columns: [
    { name: 'State', value: 'state' },
    { name: 'Size', value: 'size', description: 'Its machine class: vCPU and memory.' },
    { name: 'Image', value: 'image' },
    { name: 'Addresses', value: 'addresses', description: 'Private, then public, of its interfaces.' },
    { name: 'Disks', value: 'disks' },
    { name: 'Age', path: '.metadata.creationTimestamp', type: 'age' },
  ],
  status: [
    { when: P.deleting, tone: 'wait', label: 'Deleting', text: 'IronCore shuts it down. Its ephemeral disks and interfaces go with it; volumes it refers to stay.' },
    { when: all(P.state('Running'), P.powerOff), tone: 'wait', label: 'Stopping', text: 'Asked to power off: its guest is being shut down.' },
    { when: all(P.state('Shutdown'), P.powerOn), tone: 'wait', label: 'Starting', text: 'Asked to power on: it boots.' },
    { when: P.state('Running'), tone: 'good', label: 'Running', text: 'Powered on, on the pool {{ object.spec.machinePoolRef.name }}.' },
    { when: P.state('Shutdown'), tone: 'sleep', label: 'Stopped', text: 'Powered off. Its disks and addresses are kept.' },
    { when: P.state('Terminating'), tone: 'wait', label: 'Terminating', text: 'Its pool tears it down.' },
    { when: P.state('Terminated'), tone: 'off', label: 'Terminated', text: 'It is gone from its pool.' },
    { when: all(any(P.state('Pending'), P.noState), { path: '.spec.machinePoolRef', exists: false }), tone: 'wait', label: 'Pending', text: 'Waiting for a pool: none that offers its class, matches its zone and has room has taken it yet.' },
    { when: P.any, tone: 'wait', label: 'Pending', text: `Placed on {{ object.spec.machinePoolRef.name }}: ${FALSE_MSG}.` },
  ],
  notices: [
    { when: all(P.notDeleting, { condition: 'VolumesReady', status: 'False' }), tone: 'warn', title: 'A disk is not attached', text: '{{ object.status.conditions[?(@.type=="VolumesReady")].message }}. A volume in another zone than the machine never attaches: pin both to one zone.' },
    { when: all(P.notDeleting, { condition: 'NetworkInterfacesReady', status: 'False' }), tone: 'warn', title: 'A network interface is not attached', text: '{{ object.status.conditions[?(@.type=="NetworkInterfacesReady")].message }}' },
    { when: all(P.state('Shutdown'), P.powerOff), tone: 'sleep', title: 'It is powered off', text: 'Its disks, interfaces and addresses are kept.', action: 'power-on' },
  ],
  relations: [
    { name: 'Volumes', target: K.Volume, refersBack: '.spec.claimRef.name', show: 'links' },
    { name: 'Network interfaces', target: K.NetworkInterface, refersBack: '.spec.machineRef.name', show: 'links' },
    { name: 'Machine class', target: K.MachineClass, namePath: '.spec.machineClassRef.name', namespace: '', show: 'links' },
    { name: 'Pool', target: K.MachinePool, namePath: '.spec.machinePoolRef.name', namespace: '', show: 'links' },
  ],
  layout: {
    tabs: [
      'overview',
      { id: 'disks', label: 'Disks', icon: 'layers', view: 'machineDisks' },
      { id: 'network', label: 'Network', icon: 'network', view: 'machineNetwork' },
      { id: 'console', label: 'Console', icon: 'terminal', view: 'console' },
      { id: 'ignition', label: 'Ignition', icon: 'key', view: 'ignition' },
      'timeline', 'yaml',
    ],
    first: 'overview',
    overview: [
      { widget: 'view', view: 'machine', title: 'Machine', span: 2 },
      { widget: 'conditions', title: 'Conditions', span: 1 },
      { widget: 'relations', title: 'Related', span: 1 },
      { widget: 'events', title: 'Latest events', span: 2, limit: 6 },
    ],
  },
  timeline: {
    phaseField: 'status.state',
    quiet: ['Shutdown', 'Terminated'],
    tones: {
      Running: 'good', Pending: 'wait', Shutdown: 'sleep', Terminating: 'wait', Terminated: 'off',
      OutOfCapacity: 'bad', MachineClassNotReady: 'warn', IgnitionNotReady: 'warn', VolumeNotReady: 'warn', NetworkInterfaceNotReady: 'warn', Evicted: 'bad',
    },
    icons: {
      Running: 'play', Pending: 'refresh', Shutdown: 'pause', Terminating: 'trash', Terminated: 'x',
      OutOfCapacity: 'alert', MachineClassNotReady: 'cpu', IgnitionNotReady: 'key', VolumeNotReady: 'layers', NetworkInterfaceNotReady: 'network', Evicted: 'alert',
    },
  },
};

const volume = {
  ...K.Volume,
  displayName: 'volume', plural: 'volumes',
  description: 'A block device for machines, from a volume pool, of a volume class. Made empty, from an OS image or from a snapshot.',
  columns: [
    { name: 'State', value: 'volumeState' },
    { name: 'Size', value: 'size_' },
    { name: 'Machine', path: '.spec.claimRef.name' },
    { name: 'Class', path: '.spec.volumeClassRef.name' },
    { name: 'Image', value: 'volumeImage' },
    { name: 'Pool', path: '.spec.volumePoolRef.name' },
    { name: 'Age', path: '.metadata.creationTimestamp', type: 'age' },
  ],
  status: [
    { when: P.deleting, tone: 'wait', label: 'Deleting', text: 'Its pool deletes it and its data.' },
    { when: all(P.state('Available'), { path: '.spec.claimRef.name', exists: true }), tone: 'good', label: 'In use', text: 'Attached to the machine {{ object.spec.claimRef.name }}.' },
    { when: P.state('Available'), tone: 'good', label: 'Available', text: 'Ready, and not attached to a machine.' },
    { when: P.state('Error'), tone: 'bad', label: 'Error', text: 'Its pool could not make it: its events say why.' },
    { when: { path: '.spec.volumePoolRef', exists: false }, tone: 'wait', label: 'Pending', text: 'Waiting for a volume pool that offers its class.' },
    { when: P.any, tone: 'wait', label: 'Pending', text: 'Its pool makes it; from an image that includes pulling the image.' },
  ],
  notices: [
    { when: all(P.state('Available'), { path: '.spec.claimRef.name', exists: false }, { path: `.metadata.annotations['common.ironcore.dev/ephemeral-managed-by']`, exists: false }), tone: 'off', title: 'No machine uses it', text: 'It is kept, and its storage counts, until it is deleted.', action: 'attach-to-machine' },
  ],
  relations: [
    { name: 'Machine', target: K.Machine, namePath: '.spec.claimRef.name', show: 'links' },
    { name: 'Volume class', target: K.VolumeClass, namePath: '.spec.volumeClassRef.name', namespace: '', show: 'links' },
    { name: 'Pool', target: K.VolumePool, namePath: '.spec.volumePoolRef.name', namespace: '', show: 'links' },
    { name: 'Made from snapshot', target: K.VolumeSnapshot, namePath: '.spec.dataSource.volumeSnapshotRef.name', show: 'links' },
    { name: 'Snapshots', target: K.VolumeSnapshot, refersBack: '.spec.volumeRef.name', show: 'both' },
  ],
  layout: {
    tabs: ['overview', 'timeline', 'yaml'],
    first: 'overview',
    overview: [
      { widget: 'view', view: 'volume', title: 'Volume', span: 2 },
      { widget: 'relations', title: 'Related', span: 1 },
      { widget: 'events', title: 'Latest events', span: 1, limit: 6 },
    ],
  },
  timeline: { phaseField: 'status.state', tones: { Available: 'good', Pending: 'wait', Error: 'bad', OutOfCapacity: 'bad', VolumeClassNotReady: 'warn', VolumeSnapshotNotReady: 'warn', VolumeEncryptionSecretNotReady: 'warn' } },
};

const nic = {
  ...K.NetworkInterface,
  displayName: 'network interface', plural: 'network interfaces',
  description: 'A machine\'s interface in a network, with its private addresses and, optionally, a public IP (a virtual IP).',
  columns: [
    { name: 'State', value: 'nicState' },
    { name: 'Machine', path: '.spec.machineRef.name' },
    { name: 'Network', path: '.spec.networkRef.name' },
    { name: 'Addresses', value: 'nicAddresses' },
    { name: 'Age', path: '.metadata.creationTimestamp', type: 'age' },
  ],
  status: [
    { when: P.deleting, tone: 'wait', label: 'Deleting' },
    { when: P.state('Error'), tone: 'bad', label: 'Error', text: 'Its network could not make it.' },
    { when: all(P.state('Available'), { path: '.spec.machineRef.name', exists: true }), tone: 'good', label: 'In use', text: 'Attached to {{ object.spec.machineRef.name }}.' },
    { when: P.state('Available'), tone: 'good', label: 'Available' },
    { when: { path: '.spec.machineRef.name', exists: false }, tone: 'off', label: 'Unbound', text: 'No machine uses it: an interface stays Pending until a machine names it. That is expected.' },
    { when: P.any, tone: 'wait', label: 'Attaching', text: 'Being attached to {{ object.spec.machineRef.name }}.' },
  ],
  relations: [
    { name: 'Network', target: K.Network, namePath: '.spec.networkRef.name', show: 'links' },
    { name: 'Machine', target: K.Machine, namePath: '.spec.machineRef.name', show: 'links' },
    { name: 'Virtual IP', target: K.VirtualIP, refersBack: '.spec.targetRef.name', show: 'links' },
    { name: 'Reserved virtual IP', target: K.VirtualIP, namePath: '.spec.virtualIP.virtualIPRef.name', show: 'links' },
  ],
  layout: {
    tabs: ['overview', 'events', 'yaml'],
    first: 'overview',
    overview: [
      { widget: 'view', view: 'nic', title: 'Network interface', span: 2 },
      { widget: 'relations', title: 'Related', span: 1 },
      { widget: 'labels', title: 'Labels', span: 1 },
    ],
  },
};

const network = {
  ...K.Network,
  displayName: 'network', plural: 'networks',
  description: 'A private network of its own: its interfaces reach each other. NAT gateways, load balancers and network policies belong to one.',
  columns: [
    { name: 'State', path: '.status.state', type: 'status' },
    { name: 'Interfaces', value: 'interfaces' },
    { name: 'Peerings', path: '.spec.peerings[*].name' },
    { name: 'Age', path: '.metadata.creationTimestamp', type: 'age' },
  ],
  status: stateRules(),
  relations: [
    { name: 'Interfaces', target: K.NetworkInterface, refersBack: '.spec.networkRef.name', show: 'children', detail: '.status.ips' },
    { name: 'NAT gateways', target: K.NATGateway, refersBack: '.spec.networkRef.name', show: 'links' },
    { name: 'Load balancers', target: K.LoadBalancer, refersBack: '.spec.networkRef.name', show: 'links' },
    { name: 'Network policies', target: K.NetworkPolicy, refersBack: '.spec.networkRef.name', show: 'links' },
    { name: 'Peered with', target: K.Network, namePath: '.spec.peerings[*].networkRef.name', show: 'links' },
  ],
  layout: {
    tabs: ['overview', 'children', 'events', 'yaml'],
    first: 'overview',
    overview: [
      { widget: 'view', view: 'network', title: 'Network', span: 2 },
      { widget: 'relations', title: 'Related', span: 1 },
      { widget: 'events', title: 'Latest events', span: 1, limit: 6 },
    ],
  },
};

const simple = (k, displayName, plural, description, columns, extra = {}) => ({ ...k, displayName, plural, description, columns, ...extra });
const age = { name: 'Age', path: '.metadata.creationTimestamp', type: 'age' };

const kinds = [
  machine, volume, nic, network,
  simple(K.VirtualIP, 'virtual IP', 'virtual IPs', 'A public IP address, pointing at one network interface.', [
    { name: 'IP', path: '.status.ip' }, { name: 'Interface', path: '.spec.targetRef.name' }, { name: 'Family', path: '.spec.ipFamily' }, age,
  ], {
    status: [
      { when: P.deleting, tone: 'wait', label: 'Deleting' },
      { when: { path: '.status.ip', exists: false }, tone: 'wait', label: 'Pending', text: 'Waiting for an address.' },
      { when: { path: '.spec.targetRef.name', exists: false }, tone: 'off', label: 'Unassigned', text: '{{ object.status.ip }} is reserved and points at no interface.' },
      { when: P.any, tone: 'good', label: 'Assigned', text: '{{ object.status.ip }} reaches {{ object.spec.targetRef.name }}.' },
    ],
    relations: [{ name: 'Interface', target: K.NetworkInterface, namePath: '.spec.targetRef.name', show: 'links' }],
  }),
  simple(K.LoadBalancer, 'load balancer', 'load balancers', 'Spreads its address\'s ports over the network\'s interfaces with a label. IronCore\'s load balancer has no health checks.', [
    { name: 'Type', path: '.spec.type' }, { name: 'Addresses', value: 'lbAddresses' }, { name: 'Ports', value: 'ports' }, { name: 'Network', path: '.spec.networkRef.name' }, age,
  ], {
    status: [
      { when: P.deleting, tone: 'wait', label: 'Deleting' },
      { when: { path: '.status.ips', exists: true }, tone: 'good', label: 'Active', text: 'At {{ object.status.ips | list }}.' },
      { when: P.any, tone: 'wait', label: 'Pending', text: 'Waiting for an address.' },
    ],
    relations: [{ name: 'Network', target: K.Network, namePath: '.spec.networkRef.name', show: 'links' }],
  }),
  simple(K.NATGateway, 'NAT gateway', 'NAT gateways', 'Outbound internet for a network\'s interfaces that have no public IP.', [
    { name: 'Addresses', path: '.status.ips' }, { name: 'Network', path: '.spec.networkRef.name' }, { name: 'Ports each', path: '.spec.portsPerNetworkInterface' }, age,
  ], {
    status: [
      { when: P.deleting, tone: 'wait', label: 'Deleting' },
      { when: { path: '.status.ips', exists: true }, tone: 'good', label: 'Active' },
      { when: P.any, tone: 'wait', label: 'Pending' },
    ],
    relations: [{ name: 'Network', target: K.Network, namePath: '.spec.networkRef.name', show: 'links' }],
  }),
  simple(K.NetworkPolicy, 'network policy', 'network policies', 'A firewall: which traffic reaches (or leaves) the network\'s interfaces with a label.', [
    { name: 'Network', path: '.spec.networkRef.name' }, { name: 'Rules', value: 'policyRules' }, age,
  ], {
    relations: [{ name: 'Network', target: K.Network, namePath: '.spec.networkRef.name', show: 'links' }],
    layout: { tabs: ['overview', 'events', 'yaml'], first: 'overview', overview: [{ widget: 'view', view: 'policy', title: 'Rules', span: 2 }, { widget: 'relations', title: 'Related', span: 1 }, { widget: 'labels', title: 'Labels', span: 1 }] },
  }),
  simple(K.Prefix, 'prefix', 'prefixes', 'An IP range (IPAM), from which interfaces and child prefixes take addresses.', [
    { name: 'Prefix', path: '.spec.prefix' }, { name: 'Length', path: '.spec.prefixLength' }, { name: 'Parent', path: '.spec.parentRef.name' }, { name: 'Phase', path: '.status.phase', type: 'status' }, age,
  ], {
    status: [
      { when: P.deleting, tone: 'wait', label: 'Deleting' },
      { when: { path: '.status.phase', equals: 'Allocated' }, tone: 'good', label: 'Allocated' },
      { when: P.any, tone: 'wait', label: '{{ object.status.phase | default:\'Pending\' }}' },
    ],
    relations: [
      { name: 'Parent', target: K.Prefix, namePath: '.spec.parentRef.name', show: 'links' },
      { name: 'Children', target: K.Prefix, refersBack: '.spec.parentRef.name', show: 'children', detail: '.status.prefix' },
    ],
  }),
  simple(K.Bucket, 'bucket', 'buckets', 'S3 object storage. Its endpoint is in its status, its access keys in a Secret.', [
    { name: 'State', path: '.status.state', type: 'status' }, { name: 'Class', path: '.spec.bucketClassRef.name' }, { name: 'Endpoint', path: '.status.access.endpoint' }, age,
  ], {
    status: stateRules(),
    relations: [
      { name: 'Bucket class', target: K.BucketClass, namePath: '.spec.bucketClassRef.name', namespace: '', show: 'links' },
      { name: 'Pool', target: K.BucketPool, namePath: '.spec.bucketPoolRef.name', namespace: '', show: 'links' },
    ],
    layout: { tabs: ['overview', 'events', 'yaml'], first: 'overview', overview: [{ widget: 'view', view: 'bucket', title: 'Access', span: 2 }, { widget: 'relations', title: 'Related', span: 1 }, { widget: 'events', title: 'Latest events', span: 1, limit: 6 }] },
  }),
  simple(K.VolumeSnapshot, 'snapshot', 'snapshots', 'A point-in-time copy of a volume, from which new volumes are made.', [
    { name: 'State', path: '.status.state', type: 'status' }, { name: 'Volume', path: '.spec.volumeRef.name' }, age,
  ], {
    status: stateRules([{ when: P.state('Ready'), tone: 'good', label: 'Ready' }, { when: P.state('Failed'), tone: 'bad', label: 'Failed' }]),
    relations: [{ name: 'Volume', target: K.Volume, namePath: '.spec.volumeRef.name', show: 'links' }],
  }),
  simple(K.MachineClass, 'machine class', 'machine classes', 'A machine\'s size: vCPU and memory.', [
    { name: 'Size', value: 'classSize' }, { name: 'vCPU', value: 'cpus' }, { name: 'Memory', path: '.capabilities.memory' }, age,
  ]),
  simple(K.MachinePool, 'machine pool', 'machine pools', 'Hosts that run machines, in a zone, with room per machine class.', [
    { name: 'State', path: '.status.state', type: 'status' }, { name: 'Zone', value: 'zone' }, { name: 'Room', value: 'room', description: 'How many more machines of each class it can take.' }, age,
  ], { status: stateRules() }),
  simple(K.VolumeClass, 'volume class', 'volume classes', 'A volume\'s performance (IOPS, throughput) and whether it may grow.', [
    { name: 'Performance', value: 'volumeClassWords' }, { name: 'Resize', path: '.resizePolicy' }, age,
  ]),
  simple(K.VolumePool, 'volume pool', 'volume pools', 'Storage that holds volumes, in a zone.', [
    { name: 'State', path: '.status.state', type: 'status' }, { name: 'Zone', value: 'zone' }, { name: 'Classes', path: '.status.availableVolumeClasses[*].name' }, age,
  ], { status: stateRules() }),
  simple(K.BucketClass, 'bucket class', 'bucket classes', 'A bucket\'s performance.', [{ name: 'Performance', value: 'volumeClassWords' }, age]),
  simple(K.BucketPool, 'bucket pool', 'bucket pools', 'Object storage that holds buckets.', [
    { name: 'State', path: '.status.state', type: 'status' }, { name: 'Classes', path: '.status.availableBucketClasses[*].name' }, age,
  ], { status: stateRules() }),
  simple(K.ResourceQuota, 'quota', 'quotas', 'What a namespace may use: vCPU, memory, storage, counts of objects.', [
    { name: 'Hard', path: '.status.hard' }, { name: 'Used', path: '.status.used' }, age,
  ]),
];

// ---------------------------------------------------------- actions --

const check = (...predicates) => ({ type: 'check', access: 'change', ...(predicates.length ? { predicates } : {}) });
const patch = (title, p, extra = {}) => ({ type: 'change', title, objects: [{ op: 'patch', patch: p, ...extra }] });
const follow = (title, until, timeout = '5m', progress = '.status.state') => ({ type: 'follow', title, until, timeout, progress });
const onMachine = { kinds: [K.Machine] };

const deleteAction = (id, kindsOf, words, extra = {}) => ({
  id, title: 'Delete', icon: 'trash', danger: true, kinds: kindsOf, on: ['page'], when: P.notDeleting, order: 99,
  description: 'Delete it, after you type its name.',
  steps: [
    { type: 'explain', text: words },
    { type: 'ask', title: 'Its name', schemaFrom: extra.form || 'confirmDeletion' },
    check(...(extra.predicates || [])),
    { type: 'change', title: 'Delete it', objects: [{ op: 'delete' }] },
    { type: 'follow', title: 'until it is gone', gone: true, timeout: extra.timeout || '10m', progress: '.status.state' },
  ],
});

// The objects a new machine needs, then the machine: hidden fields of
// the review form (forms.js, vmReview), each an object as JSON.
const fromAnswer = (key, apiVersion, kind, fields) => ({
  op: 'create', if: `{{ answers.${key} }}`,
  object: { apiVersion, kind, metadata: `{{ answers.${key} | fromJson | get:'.metadata' }}`, ...Object.fromEntries(fields.map((f) => [f, `{{ answers.${key} | fromJson | get:'.${f}' }}`])) },
});

const actions = [
  {
    id: 'power-on', title: 'Power on', icon: 'play', ...onMachine, on: ['page', 'row', 'notice'], primary: true, order: 1,
    description: 'Boot it: spec.power On.',
    when: all(P.notDeleting, P.powerOff),
    steps: [
      { type: 'explain', text: 'It boots from its first disk, with the disks, interfaces and addresses it has. Ignition does not run again: it ran on its first boot.\n\nThis sets `spec.power` to `On`; IronCore follows with the machine\'s state.' },
      check(),
      patch('Power on', { spec: { power: 'On' } }),
      follow('until it runs', P.state('Running')),
    ],
  },
  {
    id: 'power-off', title: 'Power off', icon: 'pause', ...onMachine, on: ['page', 'row'], primary: true, order: 2,
    description: 'Shut it down: spec.power Off. Its disks and addresses stay.',
    when: all(P.notDeleting, P.powerOn),
    steps: [
      { type: 'explain', text: `${CAREFUL}\n\n**{{ object.metadata.name }}** is shut down: its guest gets the signal to power off, and whatever runs in it stops. Its disks, interfaces and public IP are kept, and it can be powered on again. While it is off it does not use its machine class's vCPU and memory.\n\nThis sets \`spec.power\` to \`Off\`.` },
      check(notShoot),
      patch('Power off', { spec: { power: 'Off' } }),
      follow('until it is stopped', P.state('Shutdown')),
    ],
  },
  {
    id: 'restart', title: 'Restart', icon: 'refresh', ...onMachine, on: ['page'], primary: true, order: 3,
    description: 'Power off, wait until it is stopped, power on.',
    when: all(P.notDeleting, P.powerOn, P.state('Running')),
    steps: [
      { type: 'explain', text: `${CAREFUL}\n\nIronCore has no reboot: a machine has only \`spec.power\`. So this:\n\n1. sets \`spec.power\` to \`Off\` and waits until the machine is stopped;\n2. sets it to \`On\` and waits until it runs.\n\nShould you close this in between, Thatch sets \`spec.power\` back to \`On\` on its own: it is never left off.` },
      check(notShoot),
      patch('Power off', { spec: { power: 'Off' } }),
      follow('until it is stopped', P.state('Shutdown')),
      patch('Power on', { spec: { power: 'On' } }),
      follow('until it runs', P.state('Running')),
    ],
    finally: [patch('Power on again', { spec: { power: 'On' } })],
  },
  {
    id: 'attach-volume', title: 'Attach a volume…', icon: 'layers', ...onMachine, on: ['page'], order: 10,
    description: 'Attach a volume that no machine uses.',
    when: P.notDeleting,
    steps: [
      { type: 'ask', title: 'The volume', schemaFrom: 'attachVolume' },
      check(notShoot),
      patch('Attach it', { spec: { volumes: '{{ answers.volumes | fromJson }}' } }),
      follow('until it is attached', { condition: 'VolumesReady' }, '5m', '.status.volumes[*].state'),
    ],
  },
  {
    id: 'detach-volume', title: 'Detach a disk…', icon: 'x', ...onMachine, on: ['page'], order: 11,
    description: 'Take a disk from the machine. A volume it refers to is kept.',
    when: all(P.notDeleting, { path: '.spec.volumes[1]', exists: true }),
    steps: [
      { type: 'explain', text: `${CAREFUL}\n\nThe disk goes away under the running guest: **unmount it in the machine first**, or what is not written yet is lost. A volume the machine refers to is kept and can be attached again; an ephemeral volume or a local disk is deleted, with its data.` },
      { type: 'ask', title: 'The disk', schemaFrom: 'detachVolume' },
      check(notShoot),
      patch('Detach it', { spec: { volumes: '{{ answers.volumes | fromJson }}' } }),
      follow('until the machine has let it go', { condition: 'VolumesReady' }, '5m', '.status.volumes[*].state'),
    ],
  },
  {
    id: 'attach-nic', title: 'Attach a network interface…', icon: 'network', ...onMachine, on: ['page'], order: 12,
    description: 'Attach a network interface that no machine uses.',
    when: P.notDeleting,
    steps: [
      { type: 'ask', title: 'The interface', schemaFrom: 'attachNic' },
      check(notShoot),
      patch('Attach it', { spec: { networkInterfaces: '{{ answers.nics | fromJson }}' } }),
      follow('until it is attached', { condition: 'NetworkInterfacesReady' }, '5m', '.status.networkInterfaces[*].state'),
    ],
  },
  {
    id: 'detach-nic', title: 'Detach a network interface…', icon: 'x', ...onMachine, on: ['page'], order: 13,
    description: 'Take an interface from the machine. One it refers to is kept.',
    when: P.notDeleting,
    steps: [
      { type: 'explain', text: `${CAREFUL}\n\nThe machine loses the interface's addresses at once: connections over it break. **Detaching its only interface makes it unreachable.** An interface it refers to is kept; an ephemeral one is deleted, with its public IP.` },
      { type: 'ask', title: 'The interface', schemaFrom: 'detachNic' },
      check(notShoot),
      patch('Detach it', { spec: { networkInterfaces: '{{ answers.nics | fromJson }}' } }),
      follow('until the machine has let it go', { condition: 'NetworkInterfacesReady' }, '5m', '.status.networkInterfaces[*].state'),
    ],
  },
  {
    id: 'assign-public-ip', title: 'Assign a public IP…', icon: 'globe', kinds: [K.Machine, K.NetworkInterface], on: ['page'], order: 14,
    description: 'A public IP on one of its interfaces.',
    when: all(P.notDeleting, { path: '.spec.virtualIP', exists: false }),
    steps: [
      { type: 'explain', text: 'The interface gets a public address: a new virtual IP that lives and goes with the interface, or a reserved one. It is reachable from the internet at once, on the ports its network policy lets in (all, without one).' },
      { type: 'ask', title: 'The interface and its address', schemaFrom: 'publicIp' },
      check(),
      { type: 'change', title: 'Assign it', objects: [{ op: 'patch', target: { group: NET, kind: 'NetworkInterface', namespace: '{{ object.metadata.namespace }}', name: '{{ answers.nic }}' }, patch: { spec: { virtualIP: '{{ answers.virtualIP | fromJson }}' } } }] },
      follow('until it has the address', { path: '.status.virtualIP', exists: true }, '3m', '.status.virtualIP'),
    ],
  },
  {
    id: 'remove-public-ip', title: 'Remove its public IP', icon: 'x', kinds: [K.NetworkInterface], on: ['page'], order: 15,
    description: 'The interface keeps its private addresses only.',
    when: all(P.notDeleting, { path: '.spec.virtualIP', exists: true }),
    steps: [
      { type: 'explain', text: 'The interface loses its public address **{{ object.status.virtualIP }}**: the machine cannot be reached from the internet at it any more. A new one later is likely another address. A reserved virtual IP is kept and points at nothing; an ephemeral one is deleted.' },
      check({ path: '.spec.machineRef.name', notIn: [], message: '' }),
      patch('Remove it', { spec: { virtualIP: null } }),
      follow('until it is gone', { path: '.status.virtualIP', exists: false }, '3m', '.status.virtualIP'),
    ],
  },
  {
    id: 'resize-volume', title: 'Resize…', icon: 'layers', kinds: [K.Volume], on: ['page', 'row'], primary: true, order: 1,
    description: 'Grow it. A volume never shrinks.',
    when: all(P.notDeleting, P.state('Available')),
    steps: [
      { type: 'ask', title: 'Its new size', schemaFrom: 'resizeVolume' },
      check(),
      patch('Grow it', { spec: { resources: { storage: '{{ answers.size }}Gi' } } }),
      follow('until its pool has grown it', P.state('Available'), '5m', '.status.resources.storage'),
    ],
  },
  {
    id: 'attach-to-machine', title: 'Attach to a machine…', icon: 'server', kinds: [K.Volume], on: ['page', 'notice'], order: 2,
    description: 'Attach it to a machine of its namespace.',
    when: all(P.notDeleting, { path: '.spec.claimRef.name', exists: false }),
    steps: [
      { type: 'ask', title: 'The machine', schemaFrom: 'attachToMachine' },
      check(notShoot),
      { type: 'change', title: 'Attach it', objects: [{ op: 'patch', target: { group: COMPUTE, kind: 'Machine', namespace: '{{ object.metadata.namespace }}', name: "{{ answers.choice | fromJson | get:'.machine' }}" }, patch: { spec: { volumes: "{{ answers.choice | fromJson | get:'.volumes' }}" } } }] },
      follow('until it is attached', { condition: 'VolumesReady' }, '5m', '.status.volumes[*].state'),
    ],
  },
  {
    id: 'create-vm', title: 'Create a VM', icon: 'plus', on: ['perspective', 'flow'], entries: ['machines'], first: true, primary: true,
    description: 'A machine with its image, size, disks, network, public IP and SSH access.',
    steps: [
      { type: 'explain', text: 'A **machine** is a virtual machine. You choose:\n\n1. its name, **machine class** (its size) and power;\n2. its **OS image** and boot disk, and a data disk if you like;\n3. its **zone**, so that it and its volumes are placed together;\n4. its **network**, address, **public IP**, **NAT gateway** and firewall;\n5. how you reach it: **SSH keys** for a user (Thatch writes the **Ignition**), Ignition of your own, or a Secret that is there.\n\nThen you see everything it makes, the server checks each object with a dry run and shows it, and you apply: first what the machine needs, then the machine. Thatch follows it until it runs.' },
      { type: 'ask', title: 'Name and size', schemaFrom: 'vmBasics' },
      { type: 'ask', title: 'Image and disks', schemaFrom: 'vmImage' },
      { type: 'ask', title: 'Zone', schemaFrom: 'vmZone' },
      { type: 'ask', title: 'Network', schemaFrom: 'vmNetwork' },
      { type: 'ask', title: 'Access', schemaFrom: 'vmAccess' },
      { type: 'ask', title: 'The objects', schemaFrom: 'vmReview' },
      { type: 'explain', title: 'Summary', text: '{{ answers.review }}\n\nNext, the server checks each object with a dry run: you see them as IronCore would make them, before anything is made.' },
      check(),
      {
        type: 'change', title: 'What the machine needs',
        objects: [
          fromAnswer('oSecret', 'v1', 'Secret', ['type', 'stringData']),
          fromAnswer('oNetwork', `${NET}/v1alpha1`, 'Network', ['spec']),
          fromAnswer('oNat', `${NET}/v1alpha1`, 'NATGateway', ['spec']),
          fromAnswer('oPolicy', `${NET}/v1alpha1`, 'NetworkPolicy', ['spec']),
          fromAnswer('oNic', `${NET}/v1alpha1`, 'NetworkInterface', ['spec']),
          fromAnswer('oRoot', `${STORAGE}/v1alpha1`, 'Volume', ['spec']),
          fromAnswer('oData', `${STORAGE}/v1alpha1`, 'Volume', ['spec']),
        ],
      },
      { type: 'change', title: 'The machine', objects: [fromAnswer('oMachine', `${COMPUTE}/v1alpha1`, 'Machine', ['spec'])] },
      follow('until it runs', P.state('Running'), '15m'),
    ],
  },
  {
    id: 'create-network', title: 'Create a network', icon: 'plus', on: ['perspective', 'flow'], entries: ['networks'], primary: true,
    description: 'A network, with a NAT gateway and a public load balancer if you like.',
    steps: [
      { type: 'ask', title: 'The network', schemaFrom: 'network' },
      { type: 'ask', title: 'Review', schemaFrom: 'networkReview' },
      check(),
      {
        type: 'change', title: 'The network',
        objects: [
          { op: 'create', object: { apiVersion: `${NET}/v1alpha1`, kind: 'Network', metadata: { name: '{{ answers.name }}', namespace: '{{ answers.namespace }}', labels: { 'app.kubernetes.io/managed-by': 'thatch' } }, spec: {} } },
          { op: 'create', if: '{{ answers.nat }}', object: { apiVersion: `${NET}/v1alpha1`, kind: 'NATGateway', metadata: { name: '{{ answers.name }}-nat', namespace: '{{ answers.namespace }}' }, spec: { type: 'Public', ipFamily: '{{ answers.ipFamily }}', networkRef: { name: '{{ answers.name }}' } } } },
          { op: 'create', if: '{{ answers.lb }}', object: { apiVersion: `${NET}/v1alpha1`, kind: 'LoadBalancer', metadata: { name: '{{ answers.name }}-lb', namespace: '{{ answers.namespace }}' }, spec: { type: 'Public', ipFamilies: ['{{ answers.ipFamily }}'], networkRef: { name: '{{ answers.name }}' }, networkInterfaceSelector: '{{ answers.lbSelectorJson | fromJson }}', ports: '{{ answers.lbPortsJson | fromJson }}' } } },
        ],
      },
      follow('until it is available', P.state('Available'), '2m'),
    ],
  },
  {
    id: 'create-bucket', title: 'Create a bucket', icon: 'plus', on: ['perspective', 'flow'], entries: ['buckets'], primary: true,
    description: 'S3 object storage, with its access keys in a Secret.',
    steps: [
      { type: 'ask', title: 'The bucket', schemaFrom: 'bucket' },
      check(),
      { type: 'change', title: 'The bucket', objects: [{ op: 'create', object: { apiVersion: `${STORAGE}/v1alpha1`, kind: 'Bucket', metadata: { name: '{{ answers.name }}', namespace: '{{ answers.namespace }}', labels: { 'app.kubernetes.io/managed-by': 'thatch' } }, spec: { bucketClassRef: { name: '{{ answers.bucketClass }}' } } } }] },
      follow('until it is available', P.state('Available'), '5m'),
    ],
  },
  deleteAction('delete-machine', [K.Machine],
    `${CAREFUL}\n\n**{{ object.metadata.name }}** is shut down and deleted. Its **ephemeral** disks and interfaces (and their public IPs) go with it, with their data. **Volumes and interfaces it refers to are kept**, and can be attached to another machine. It cannot be undone.`,
    { form: 'confirmMachineDeletion', predicates: [notShoot], timeout: '15m' }),
  deleteAction('delete-volume', [K.Volume],
    '**{{ object.metadata.name }}** and **all its data** are deleted. It cannot be undone. A volume a machine uses cannot be deleted: detach it first.',
    { predicates: [{ path: '.spec.claimRef.name', exists: false, message: 'The machine {{ object.spec.claimRef.name }} uses it: detach it there first.' }] }),
  deleteAction('delete-nic', [K.NetworkInterface],
    '**{{ object.metadata.name }}** is deleted, with its addresses and an ephemeral public IP. An interface a machine uses cannot be deleted: detach it first.',
    { predicates: [{ path: '.spec.machineRef.name', exists: false, message: 'The machine {{ object.spec.machineRef.name }} uses it: detach it there first.' }] }),
  deleteAction('delete', [K.Network, K.VirtualIP, K.LoadBalancer, K.NATGateway, K.NetworkPolicy, K.Bucket, K.VolumeSnapshot],
    '**{{ object.metadata.name }}** is deleted. It cannot be undone. A network still used by interfaces stays until they are gone; a bucket\'s objects are deleted with it.'),
];

// fix the one predicate above that is only a placeholder
actions.find((a) => a.id === 'remove-public-ip').steps[1] = check();

// ---------------------------------------------------------- flows --

const flows = [
  {
    id: 'create-vm', title: 'Create a VM', icon: 'plus', perspective: 'ironcore',
    description: 'Image, size, disks, zone, network, public IP and SSH, then a dry run of every object, then the machine, followed until it runs.',
    steps: [{ id: 'vm', title: 'The machine and what it needs', action: 'create-vm' }],
    end: {
      title: 'The VM runs',
      text: '{{ steps.vm.object.metadata.name }} runs. Its page has its addresses, its disks and the command to connect. It may take a minute after Running until SSH answers.',
      links: [{ label: 'The machine {{ steps.vm.object.metadata.name }}', ...K.Machine, namespace: '{{ steps.vm.object.metadata.namespace }}', name: '{{ steps.vm.object.metadata.name }}' }],
      results: [{ type: 'text', label: 'Its public IP, with kubectl', value: 'kubectl -n {{ steps.vm.object.metadata.namespace }} get networkinterfaces -l vm={{ steps.vm.object.metadata.name }} -o jsonpath=\'{.items[*].status.virtualIP}\'' }],
    },
  },
  {
    id: 'create-network', title: 'Create a network', icon: 'network', perspective: 'ironcore',
    description: 'A network, a NAT gateway and a public load balancer.',
    steps: [{ id: 'net', title: 'The network', action: 'create-network' }],
    end: {
      title: 'The network is available',
      text: 'Interfaces in it reach each other. A load balancer sends to the interfaces with its label: give a machine\'s interface that label.',
      links: [{ label: 'The network {{ steps.net.object.metadata.name }}', ...K.Network, namespace: '{{ steps.net.object.metadata.namespace }}', name: '{{ steps.net.object.metadata.name }}' }],
    },
  },
  {
    id: 'create-bucket', title: 'Create a bucket', icon: 'box', perspective: 'ironcore',
    description: 'S3 object storage and its access keys.',
    steps: [{ id: 'bucket', title: 'The bucket', action: 'create-bucket' }],
    end: {
      title: 'The bucket is available',
      text: 'Its endpoint is on its page; its access keys are in the Secret its status names. Thatch does not read that Secret.',
      links: [{ label: 'The bucket {{ steps.bucket.object.metadata.name }}', ...K.Bucket, namespace: '{{ steps.bucket.object.metadata.namespace }}', name: '{{ steps.bucket.object.metadata.name }}' }],
      results: [{ type: 'text', label: 'Its access keys, with kubectl', value: 'kubectl -n {{ steps.bucket.object.metadata.namespace }} get secret $(kubectl -n {{ steps.bucket.object.metadata.namespace }} get bucket {{ steps.bucket.object.metadata.name }} -o jsonpath=\'{.status.access.secretRef.name}\') -o yaml' }],
    },
  },
];

// ---------------------------------------------------------- the perspective --

// What needs attention, by kind: Thatch links an attention widget's
// objects as its query's kind, so each widget is of one kind.
const attention = {
  Machine: [
    { when: all(P.notDeleting, any(P.state('Pending'), P.noState), { path: '.spec.machinePoolRef', exists: false }), tone: 'warn', title: 'Pending: no pool has taken it (its class has no room in its zone, or no pool matches)' },
    { when: all(P.notDeleting, { condition: 'VolumesReady', status: 'False' }), tone: 'warn', title: 'Disk not attached: {{ object.status.conditions[?(@.type=="VolumesReady")].message }}' },
    { when: all(P.notDeleting, { condition: 'NetworkInterfacesReady', status: 'False' }), tone: 'warn', title: 'Interface not attached: {{ object.status.conditions[?(@.type=="NetworkInterfacesReady")].message }}' },
    { when: all(P.notDeleting, any(P.state('Pending'), P.noState)), tone: 'wait', title: `Pending: ${FALSE_MSG}` },
    { when: all(P.state('Shutdown'), P.powerOn), tone: 'warn', title: 'Off, though asked to be on' },
    { when: P.state('Terminated'), tone: 'bad', title: 'Terminated: gone from its pool' },
  ],
  Volume: [
    { when: P.state('Error'), tone: 'bad', title: 'Its pool could not make it' },
    { when: all(P.notDeleting, any(P.state('Pending'), P.noState), { path: '.spec.volumePoolRef', exists: false }), tone: 'warn', title: 'Pending: no pool offers its class in its zone' },
    { when: all(P.notDeleting, any(P.state('Pending'), P.noState)), tone: 'wait', title: 'Pending: its pool {{ object.spec.volumePoolRef.name }} makes it' },
  ],
  NetworkInterface: [
    { when: P.state('Error'), tone: 'bad', title: 'Its network could not make it' },
    { when: all(P.notDeleting, any(P.state('Pending'), P.noState), { path: '.spec.machineRef.name', exists: true }), tone: 'wait', title: 'Pending, though {{ object.spec.machineRef.name }} uses it' },
  ],
  VirtualIP: [
    { when: all(P.notDeleting, { path: '.status.ip', exists: true }, { path: '.spec.targetRef.name', exists: false }), tone: 'off', title: '{{ object.status.ip }} is reserved and points at no interface' },
  ],
  LoadBalancer: [
    { when: all(P.notDeleting, { path: '.status.ips', exists: false }), tone: 'wait', title: 'No address yet' },
  ],
  VolumeSnapshot: [{ when: P.state('Failed'), tone: 'bad', title: 'The snapshot failed' }],
  Bucket: [{ when: P.state('Error'), tone: 'bad', title: 'Its pool could not make it' }],
};
const attentionWidget = (kind, title, span, empty) => ({ widget: 'attention', id: `attention-${kind.toLowerCase()}`, title, span, query: K[kind], rules: attention[kind], empty });

const machinesList = {
  widget: 'list', id: 'machines-list', title: 'Machines', span: 4, query: K.Machine, link: 'machines', filter: true, limit: 12,
  columns: [{ name: 'Class', path: '.spec.machineClassRef.name' }, { name: 'Power', path: '.spec.power' }, { name: 'Pool', path: '.spec.machinePoolRef.name' }, { name: 'Age', path: '.metadata.creationTimestamp', type: 'age' }],
  sort: { path: '.metadata.creationTimestamp', desc: true },
  empty: 'No machine here yet: Create a VM makes one.',
};

const home = (allNs) => ({
  widgets: [
    { widget: 'stat', id: 'running', title: 'Running', tone: 'good', link: 'machines', query: { ...K.Machine, where: all(P.state('Running'), P.powerOn, P.notDeleting) }, of: K.Machine },
    { widget: 'stat', id: 'pending', title: 'Pending or changing', tone: 'wait', link: 'attention', query: { ...K.Machine, where: any(P.deleting, P.state('Pending', 'Terminating'), P.noState, all(P.state('Running'), P.powerOff), all(P.state('Shutdown'), P.powerOn)) } },
    { widget: 'stat', id: 'stopped', title: 'Stopped', tone: 'sleep', link: 'machines', query: { ...K.Machine, where: all(P.state('Shutdown'), P.powerOff) } },
    { widget: 'stat', id: 'public-ips', title: 'Public IPs', link: 'virtual-ips', query: { ...K.VirtualIP, where: { path: '.status.ip', exists: true } } },
    { widget: 'view', id: 'usage', title: allNs ? 'Usage, all namespaces' : 'Usage and quota', span: 2, view: 'usage' },
    { ...attentionWidget('Machine', 'Needs attention', 2, 'Nothing: every machine is as it should be.'), id: 'attention' },
    machinesList,
    { widget: 'view', id: 'zones', title: 'Room by zone', span: 2, view: 'zones' },
    { widget: 'activity', id: 'activity', title: 'Recent activity', span: 2, query: K.Machine, limit: 8, empty: 'No recent events, or your account may not read them.' },
  ],
});

const item = (id, label, icon, k, description, extra = {}) => ({ id, label, icon, kind: k, description, ...extra });

const perspective = {
  id: 'ironcore', title: 'IronCore', description: 'Machines, volumes, networks', icon: 'server',
  namespace: { label: 'Namespace', all: 'All namespaces', from: [{ ...K.Machine, namespace: 'all' }, { ...K.Volume, namespace: 'all' }, { ...K.Network, namespace: 'all' }] },
  sidebar: [
    {
      items: [
        { id: 'home', label: 'Overview', icon: 'home', home: true },
        { id: 'attention', label: 'Needs attention', icon: 'alert', page: 'attention', description: 'Machines, disks and interfaces that are not as they should be.' },
      ],
    },
    {
      title: 'Compute',
      items: [
        item('machines', 'Machines', 'server', K.Machine, 'Virtual machines: their power, size, disks and interfaces.'),
        { id: 'stopped', label: 'Stopped', icon: 'pause', list: { ...K.Machine, where: all(P.state('Shutdown'), P.powerOff) }, description: 'Machines that are powered off.' },
        { id: 'new-vm', label: 'Create a VM', icon: 'plus', flow: 'create-vm' },
      ],
    },
    {
      title: 'Storage',
      items: [
        item('volumes', 'Volumes', 'layers', K.Volume, 'Disks of machines: their size, class and the machine that uses them.'),
        { id: 'unattached', label: 'Unattached', icon: 'box', list: { ...K.Volume, where: all(P.state('Available'), { path: '.spec.claimRef.name', exists: false }) }, description: 'Volumes that no machine uses: they are kept, and cost, until deleted.' },
        item('snapshots', 'Snapshots', 'history', K.VolumeSnapshot, 'Point-in-time copies of volumes.'),
        item('buckets', 'Buckets', 'box', K.Bucket, 'S3 object storage.'),
        { id: 'new-bucket', label: 'Create a bucket', icon: 'plus', flow: 'create-bucket' },
      ],
    },
    {
      title: 'Network',
      items: [
        item('networks', 'Networks', 'network', K.Network, 'Private networks of their own.'),
        item('interfaces', 'Network interfaces', 'link', K.NetworkInterface, 'Machines\' interfaces: their addresses and public IPs.'),
        item('virtual-ips', 'Public IPs', 'globe', K.VirtualIP, 'Virtual IPs: public addresses of interfaces.'),
        item('load-balancers', 'Load balancers', 'route', K.LoadBalancer, 'Public or internal addresses whose ports go to interfaces with a label.'),
        item('nat-gateways', 'NAT gateways', 'route', K.NATGateway, 'Outbound internet for a network.'),
        item('policies', 'Firewalls', 'shield', K.NetworkPolicy, 'Network policies: which traffic reaches interfaces.'),
        item('prefixes', 'Prefixes', 'tag', K.Prefix, 'IP ranges that addresses come from.'),
        { id: 'new-network', label: 'Create a network', icon: 'plus', flow: 'create-network' },
      ],
    },
    {
      title: 'Classes and pools',
      items: [
        item('machine-classes', 'Machine classes', 'cpu', K.MachineClass, 'Machine sizes.', { count: false }),
        item('machine-pools', 'Machine pools', 'blocks', K.MachinePool, 'Hosts by zone, with room per class.', { count: false }),
        item('volume-classes', 'Volume classes', 'gauge', K.VolumeClass, 'Volume performance and resize policy.', { count: false }),
        item('volume-pools', 'Volume pools', 'blocks', K.VolumePool, 'Storage by zone.', { count: false }),
        item('bucket-classes', 'Bucket classes', 'gauge', K.BucketClass, 'Bucket performance.', { count: false }),
        item('bucket-pools', 'Bucket pools', 'blocks', K.BucketPool, 'Object storage.', { count: false }),
        item('quotas', 'Quotas', 'gauge', K.ResourceQuota, 'What the namespace may use.'),
      ],
    },
  ],
  home: home(false),
  homeAll: home(true),
  pages: [
    {
      id: 'attention', title: 'Needs attention', description: 'Machines, disks and interfaces that are not as they should be, worst first.',
      widgets: [
        attentionWidget('Machine', 'Machines', 2, 'Every machine is as it should be.'),
        attentionWidget('Volume', 'Volumes', 2, 'Every volume is as it should be.'),
        attentionWidget('NetworkInterface', 'Network interfaces', 2, 'Every interface a machine uses is attached. (An interface no machine uses is Pending: that is expected.)'),
        attentionWidget('VirtualIP', 'Public IPs', 2, 'Every reserved public IP points at an interface.'),
        attentionWidget('LoadBalancer', 'Load balancers', 2, 'Every load balancer has its address.'),
        attentionWidget('VolumeSnapshot', 'Snapshots', 2, 'No snapshot failed.'),
        { widget: 'text', id: 'attention-help', title: 'What to do', span: 4, text: 'A machine *Pending* without a pool: its class has no room in its zone, or no pool matches its zone; choose another class or zone. *Disk not attached*: the volume is in another zone, still being made, or used by another machine. An *unbound interface* is expected until a machine names it.' },
      ],
    },
  ],
};

// ---------------------------------------------------------- the manifest --

const r = (group, resources, verbs, extra = {}) => ({ group, resources, verbs, ...extra });
const READ = ['get', 'list', 'watch'];

export const manifest = {
  $schema: 'https://maltej.github.io/thatch/plugin-manifest.schema.json',
  id: 'maltej.ironcore',
  name: 'IronCore',
  version: VERSION,
  publisher: 'maltej',
  description: 'IronCore as IronCore means it: machines with their power, disks, interfaces and public IPs; volumes, networks, load balancers, NAT gateways, firewalls, prefixes and buckets; what needs attention; actions to power on, power off, restart, resize, attach, detach, assign a public IP and delete; and flows to create a VM, a network and a bucket.',
  homepage: 'https://github.com/thatch2000/thatch-plugin-ironcore',
  repository: 'https://github.com/thatch2000/thatch-plugin-ironcore',
  license: 'Apache-2.0',
  engines: { thatch: '>=0.4.0' },
  activation: { apiGroups: [COMPUTE, STORAGE, NET, IPAM, CORE] },
  main: 'src/main.js',
  permissions: {
    kube: [
      r(COMPUTE, ['machines'], [...READ, 'create', 'patch', 'delete']),
      r(COMPUTE, ['machineclasses', 'machinepools'], READ),
      r(STORAGE, ['volumes'], [...READ, 'create', 'patch', 'delete']),
      r(STORAGE, ['buckets'], [...READ, 'create', 'delete']),
      r(STORAGE, ['volumesnapshots'], [...READ, 'delete']),
      r(STORAGE, ['volumeclasses', 'volumepools', 'bucketclasses', 'bucketpools'], READ),
      r(NET, ['networks', 'networkinterfaces', 'virtualips', 'loadbalancers', 'natgateways', 'networkpolicies'], [...READ, 'create', 'patch', 'delete']),
      r(NET, ['loadbalancerroutings'], READ),
      r(IPAM, ['prefixes'], READ),
      r(CORE, ['resourcequotas'], READ),
      r('', ['secrets'], ['get', 'list'], { metadataOnly: true }),
      r('', ['secrets'], ['create']),
      r('', ['events'], ['list', 'watch']),
      r('', ['namespaces'], READ),
    ],
  },
  contributions: {
    perspectives: [perspective],
    kinds,
    actions,
    flows,
    skills: [{ id: 'ironcore', path: 'skills/ironcore' }],
    glossary: {
      machine: 'A virtual machine in IronCore. Its size is its machine class; spec.power switches it on and off.',
      'machine class': 'A machine\'s size: vCPU and memory. Pools say how many more of each they can take.',
      'machine pool': 'Hosts in a zone that run machines.',
      volume: 'A block device of a machine, from a volume pool. A volume it refers to outlives the machine.',
      'volume class': 'A volume\'s performance (IOPS, throughput) and whether it may grow.',
      ephemeral: 'Made with a machine (or an interface) from its template, and deleted with it.',
      'network interface': 'A machine\'s interface in a network, with its addresses. Pending until a machine uses it.',
      'virtual IP': 'A public IP address that points at one network interface.',
      'public IP': 'A virtual IP: reachable from the internet, on the ports the firewall lets in.',
      'NAT gateway': 'Outbound internet for a network\'s interfaces that have no public IP.',
      'load balancer': 'An address whose ports IronCore spreads over the interfaces with a label; without health checks.',
      'network policy': 'A firewall for the interfaces of a network that have a label.',
      prefix: 'An IP range from which addresses and smaller prefixes are taken.',
      Ignition: 'A machine\'s first-boot configuration (users, SSH keys, files, services), in a Secret. IronCore has no cloud-init.',
      zone: 'Where a pool is (topology.ironcore.dev/zone). A machine attaches volumes of its own zone only.',
      bucket: 'S3 object storage; its keys are in a Secret.',
    },
  },
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  fs.writeFileSync(path.join(ROOT, 'thatch-plugin.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log('thatch-plugin.json written');
}
