// SPDX-FileCopyrightText: Malte Janduda
// SPDX-License-Identifier: Apache-2.0

// Synthetic IronCore objects: the namespace demo, zones zone-a and
// zone-b, example.com. Nothing of a real IronCore.

const C = 'compute.ironcore.dev/v1alpha1';
const S = 'storage.ironcore.dev/v1alpha1';
const N = 'networking.ironcore.dev/v1alpha1';
const ZONE = 'topology.ironcore.dev/zone';
const EPH = 'common.ironcore.dev/ephemeral-managed-by';
const ns = 'demo';
const meta = (name, extra = {}) => ({ name, namespace: ns, uid: `uid-${name}`, resourceVersion: '1', creationTimestamp: '2026-11-01T10:00:00Z', ...extra });
const cond = (type, status, message = '') => ({ type, status, reason: type, message, lastTransitionTime: '2026-11-01T10:05:00Z' });

export const classes = [
  { apiVersion: C, kind: 'MachineClass', metadata: { name: 'general-2cpu' }, capabilities: { cpu: '2', memory: '8Gi' } },
  { apiVersion: C, kind: 'MachineClass', metadata: { name: 'general-4cpu' }, capabilities: { cpu: '4', memory: '16Gi' } },
];

export const pools = [
  { apiVersion: C, kind: 'MachinePool', metadata: { name: 'pool-a1', labels: { [ZONE]: 'zone-a' } }, status: { state: 'Ready', allocatable: { 'class/machine.general-2cpu': '6', 'class/machine.general-4cpu': '3' } } },
  { apiVersion: C, kind: 'MachinePool', metadata: { name: 'pool-b1', labels: { [ZONE]: 'zone-b' } }, status: { state: 'Ready', allocatable: { 'class/machine.general-2cpu': '2', 'class/machine.general-4cpu': '0' } } },
];

export const volumeClasses = [
  { apiVersion: S, kind: 'VolumeClass', metadata: { name: 'standard' }, capabilities: { iops: '3000', tps: '150Mi' }, resizePolicy: 'ExpandOnly' },
  { apiVersion: S, kind: 'VolumeClass', metadata: { name: 'fixed' }, capabilities: { iops: '1000', tps: '50Mi' }, resizePolicy: 'Static' },
];

export const volumePools = [
  { apiVersion: S, kind: 'VolumePool', metadata: { name: 'vpool-a', labels: { [ZONE]: 'zone-a' } }, status: { state: 'Available', availableVolumeClasses: [{ name: 'standard' }] } },
  { apiVersion: S, kind: 'VolumePool', metadata: { name: 'vpool-b', labels: { [ZONE]: 'zone-b' } }, status: { state: 'Available', availableVolumeClasses: [{ name: 'standard' }] } },
];

export const web = {
  apiVersion: C, kind: 'Machine',
  metadata: meta('web-1', { labels: { app: 'web' }, annotations: { 'thatch-plugin-ironcore/ssh-user': 'core' } }),
  spec: {
    machineClassRef: { name: 'general-2cpu' }, machinePoolRef: { name: 'pool-a1' }, machinePoolSelector: { [ZONE]: 'zone-a' }, power: 'On',
    ignitionRef: { name: 'web-1-ignition', key: 'ignition.yaml' },
    networkInterfaces: [{ name: 'primary', networkInterfaceRef: { name: 'web-1-nic' } }],
    volumes: [{ name: 'root', device: 'vda', volumeRef: { name: 'web-1-root' } }, { name: 'scratch', device: 'vdb', emptyDisk: { sizeLimit: '10Gi' } }],
  },
  status: {
    state: 'Running', machineID: 'libvirt://abc123',
    conditions: [cond('VolumesReady', 'True'), cond('NetworkInterfacesReady', 'True'), cond('Ready', 'True')],
    volumes: [{ name: 'root', state: 'Attached' }, { name: 'scratch', state: 'Attached' }],
    networkInterfaces: [{ name: 'primary', state: 'Attached' }],
  },
};

export const stopped = {
  apiVersion: C, kind: 'Machine', metadata: meta('batch-1'),
  spec: {
    machineClassRef: { name: 'general-4cpu' }, machinePoolRef: { name: 'pool-a1' }, power: 'Off',
    networkInterfaces: [{ name: 'primary', ephemeral: { networkInterfaceTemplate: { spec: { networkRef: { name: 'demo-net' }, ipFamilies: ['IPv4'] } } } }],
    volumes: [{ name: 'root', device: 'vda', ephemeral: { volumeTemplate: { spec: { volumeClassRef: { name: 'standard' }, resources: { storage: '20Gi' }, dataSource: { osImage: { image: 'registry.example.com/os/debian:13', architecture: 'amd64' } } } } } }],
  },
  status: { state: 'Shutdown', conditions: [cond('VolumesReady', 'True'), cond('NetworkInterfacesReady', 'True')] },
};

export const pending = {
  apiVersion: C, kind: 'Machine', metadata: meta('big-1'),
  spec: { machineClassRef: { name: 'general-4cpu' }, machinePoolSelector: { [ZONE]: 'zone-b' }, power: 'On', networkInterfaces: [], volumes: [] },
  status: { state: 'Pending' },
};

export const shootWorker = {
  apiVersion: C, kind: 'Machine', metadata: meta('shoot--demo--alpha-worker-z1-abcde'),
  spec: { machineClassRef: { name: 'general-2cpu' }, machinePoolRef: { name: 'pool-a1' }, power: 'On', networkInterfaces: [], volumes: [] },
  status: { state: 'Running' },
};

export const machines = [web, stopped, pending, shootWorker];

export const volumes = [
  { apiVersion: S, kind: 'Volume', metadata: meta('web-1-root'), spec: { volumeClassRef: { name: 'standard' }, volumePoolRef: { name: 'vpool-a' }, resources: { storage: '40Gi' }, claimRef: { name: 'web-1', uid: 'uid-web-1' }, dataSource: { osImage: { image: 'registry.example.com/os/debian:13', architecture: 'amd64' } } }, status: { state: 'Available', resources: { storage: '40Gi' } } },
  { apiVersion: S, kind: 'Volume', metadata: meta('spare'), spec: { volumeClassRef: { name: 'standard' }, volumePoolRef: { name: 'vpool-a' }, resources: { storage: '100Gi' } }, status: { state: 'Available' } },
  { apiVersion: S, kind: 'Volume', metadata: meta('batch-1-root', { annotations: { [EPH]: 'compute.ironcore.dev/Machine/batch-1' } }), spec: { volumeClassRef: { name: 'standard' }, volumePoolRef: { name: 'vpool-a' }, resources: { storage: '20Gi' }, claimRef: { name: 'batch-1' } }, status: { state: 'Available' } },
  { apiVersion: S, kind: 'Volume', metadata: meta('broken'), spec: { volumeClassRef: { name: 'standard' }, volumePoolRef: { name: 'vpool-b' }, resources: { storage: '5Gi' } }, status: { state: 'Error' } },
];

export const nics = [
  { apiVersion: N, kind: 'NetworkInterface', metadata: meta('web-1-nic', { labels: { vm: 'web-1', app: 'web' } }), spec: { networkRef: { name: 'demo-net' }, machineRef: { name: 'web-1' }, ipFamilies: ['IPv4'], virtualIP: { ephemeral: { virtualIPTemplate: { spec: { type: 'Public', ipFamily: 'IPv4' } } } } }, status: { state: 'Available', ips: ['10.0.0.4'], virtualIP: '203.0.113.10' } },
  { apiVersion: N, kind: 'NetworkInterface', metadata: meta('spare-nic'), spec: { networkRef: { name: 'demo-net' }, ipFamilies: ['IPv4'] }, status: { state: 'Pending' } },
];

export const vips = [
  { apiVersion: N, kind: 'VirtualIP', metadata: meta('reserved-ip'), spec: { type: 'Public', ipFamily: 'IPv4' }, status: { ip: '203.0.113.20' } },
];

export const networks = [{ apiVersion: N, kind: 'Network', metadata: meta('demo-net'), spec: {}, status: { state: 'Available' } }];
export const natGateways = [{ apiVersion: N, kind: 'NATGateway', metadata: meta('demo-net-nat'), spec: { type: 'Public', ipFamily: 'IPv4', networkRef: { name: 'demo-net' } }, status: { ips: ['203.0.113.30'] } }];
export const policies = [{
  apiVersion: N, kind: 'NetworkPolicy', metadata: meta('web-firewall'),
  spec: { networkRef: { name: 'demo-net' }, networkInterfaceSelector: { matchLabels: { app: 'web' } }, policyTypes: ['Ingress'], ingress: [{ from: [{ ipBlock: { cidr: '0.0.0.0/0' } }], ports: [{ protocol: 'TCP', port: 22 }, { protocol: 'TCP', port: 443 }] }] },
}];

export const secrets = [{ metadata: { name: 'web-1-ignition', namespace: ns } }, { metadata: { name: 'demo-ignition', namespace: ns } }];

export const quotas = [{ apiVersion: 'core.ironcore.dev/v1alpha1', kind: 'ResourceQuota', metadata: meta('demo-quota'), spec: { hard: { 'requests.cpu': '16', 'requests.memory': '64Gi', 'requests.storage': '1Ti', 'count/machines.compute.ironcore.dev': '10' } }, status: { hard: { 'requests.cpu': '16', 'requests.memory': '64Gi', 'requests.storage': '1Ti', 'count/machines.compute.ironcore.dev': '10' }, used: { 'requests.cpu': '6', 'requests.memory': '24Gi', 'requests.storage': '165Gi', 'count/machines.compute.ironcore.dev': '3' } } }];

// fakeApi answers a frame's api.json from the objects above; paths it
// does not know are refused (403), as a cluster that may not be read.
export function fakeApi({ deny = [] } = {}) {
  const lists = {
    '/apis/compute.ironcore.dev/v1alpha1/machineclasses': classes,
    '/apis/compute.ironcore.dev/v1alpha1/machinepools': pools,
    '/apis/storage.ironcore.dev/v1alpha1/volumeclasses': volumeClasses,
    '/apis/storage.ironcore.dev/v1alpha1/volumepools': volumePools,
    '/apis/storage.ironcore.dev/v1alpha1/bucketclasses': [],
    [`/apis/compute.ironcore.dev/v1alpha1/namespaces/${ns}/machines`]: machines,
    [`/apis/storage.ironcore.dev/v1alpha1/namespaces/${ns}/volumes`]: volumes,
    [`/apis/storage.ironcore.dev/v1alpha1/namespaces/${ns}/buckets`]: [],
    [`/apis/networking.ironcore.dev/v1alpha1/namespaces/${ns}/networkinterfaces`]: nics,
    [`/apis/networking.ironcore.dev/v1alpha1/namespaces/${ns}/virtualips`]: vips,
    [`/apis/networking.ironcore.dev/v1alpha1/namespaces/${ns}/networks`]: networks,
    [`/apis/networking.ironcore.dev/v1alpha1/namespaces/${ns}/natgateways`]: natGateways,
    [`/apis/networking.ironcore.dev/v1alpha1/namespaces/${ns}/networkpolicies`]: policies,
    [`/apis/networking.ironcore.dev/v1alpha1/namespaces/${ns}/loadbalancers`]: [],
    [`/apis/ipam.ironcore.dev/v1alpha1/namespaces/${ns}/prefixes`]: [],
    [`/apis/core.ironcore.dev/v1alpha1/namespaces/${ns}/resourcequotas`]: quotas,
    [`/api/v1/namespaces/${ns}/secrets`]: secrets,
  };
  const calls = [];
  return {
    calls,
    async json(path, opts = {}) {
      calls.push({ path, opts });
      if (deny.includes(path)) throw Object.assign(new Error('forbidden'), { status: 403 });
      if (lists[path]) return { items: lists[path] };
      const one = Object.values(lists).flat().find((o) => path.endsWith(`/${o.metadata.name}`));
      if (one) return one;
      throw Object.assign(new Error('not found'), { status: 404 });
    },
  };
}
