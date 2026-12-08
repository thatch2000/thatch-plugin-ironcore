---
name: ironcore
description: >-
  Work with IronCore, the Kubernetes-style IaaS (API groups compute, storage, networking, ipam and
  core .ironcore.dev): Machines (VMs), Volumes, NetworkInterfaces, Networks, VirtualIPs (public IPs),
  LoadBalancers, NATGateways, NetworkPolicies, Prefixes and Buckets. Use it when the person asks
  about a VM that does not start, a volume that stays Pending, an unbound network interface, a missing
  public IP, quotas or room by zone, or wants to create, power on or off, restart, resize, attach,
  detach or delete such objects - in Thatch with the IronCore plugin, or with kubectl.
---

<!-- SPDX-FileCopyrightText: Malte Janduda -->
<!-- SPDX-License-Identifier: Apache-2.0 -->

# IronCore

IronCore serves its objects from an aggregated Kubernetes API server, all at `v1alpha1`. You
declare them; schedulers place them on pools, and each pool's poollet and provider make them real.

## The rules

1. **Change nothing on your own.** Changes go only through `propose_change` or one of the IronCore
   plugin's actions (below), which the person reviews and confirms. Read freely; write never.
2. **Whose machine is it?** A machine may carry other people's workloads, or be the very server
   the person (or you) runs on. Before you propose a power off, a restart, a detach or a delete:
   - name the machine, its namespace, what it runs as far as you can tell, and what stops with it;
   - machines named `shoot--<project>--<cluster>-…` are nodes of a Gardener cluster: Gardener's
     machine controller owns them, and changing one takes the cluster's pods with it. Say so, and
     propose the change on the cluster's worker pool instead;
   - check the machine's labels, its owner references and annotations, and the person's own words;
     when in doubt, ask, and do not propose it.
3. **Never read a Secret's values.** Ignition, access keys and encryption keys live in Secrets. Refer
   to a Secret by name and key; list Secrets only by name (metadata). Do not run
   `kubectl get secret -o yaml`, `describe secret` or `-o jsonpath='{.data…}'`.
4. **Ignition is a reference.** Say which Secret and key a machine boots with; do not print, decode
   or summarize its content. A person may paste their own SSH *public* keys: those are fine to use.
5. **Dry run first.** Every create or change is first sent with `dryRun=All`; show what the server
   would make, then ask.

## The objects and how they relate

| Kind | Group | What it is | Refers to | Referred to by |
|---|---|---|---|---|
| Machine | compute | a VM; `spec.power` On/Off | MachineClass (size), MachinePool (where), Volumes, NetworkInterfaces, ignition Secret | Volume `spec.claimRef`, NetworkInterface `spec.machineRef` |
| MachineClass | compute | vCPU and memory (`capabilities`) | | Machines; pools' `status.allocatable["class/machine.<class>"]` |
| MachinePool | compute | hosts in a zone (`topology.ironcore.dev/zone` label) | | Machines' `spec.machinePoolRef` |
| Volume | storage | a block device; empty, from an OS image (`dataSource.osImage`) or a snapshot | VolumeClass, VolumePool | Machine `spec.volumes[].volumeRef` |
| VolumeClass | storage | IOPS, throughput, `resizePolicy` (ExpandOnly or Static) | | Volumes |
| VolumeSnapshot | storage | a copy of a volume | Volume | Volumes' `dataSource.volumeSnapshotRef` |
| Bucket | storage | S3; endpoint in `status.access`, keys in the Secret `status.access.secretRef` | BucketClass | |
| Network | networking | a private network of its own; may peer with others (both sides) | | NICs, NATGateways, LoadBalancers, NetworkPolicies |
| NetworkInterface (NIC) | networking | a machine's interface; private `status.ips`, public `status.virtualIP` | Network, Machine, VirtualIP | Machine `spec.networkInterfaces[].networkInterfaceRef` |
| VirtualIP | networking | a public IP; `status.ip`, points at a NIC by `spec.targetRef` | NIC | NIC `spec.virtualIP.virtualIPRef` |
| NATGateway | networking | outbound internet for a network's NICs without a public IP | Network | |
| LoadBalancer | networking | Public or Internal; ports to the NICs a label selects | Network | |
| NetworkPolicy | networking | a firewall for the NICs a label selects, in one network | Network | |
| Prefix | ipam | an IP range; `status.phase` Allocated | parent Prefix | NICs' ephemeral prefix templates |
| ResourceQuota | core | what a namespace may use | | |

**Ephemeral or referenced.** A machine's disk or NIC is either *referenced* (`volumeRef`,
`networkInterfaceRef`: its own object, which outlives the machine) or *ephemeral* (`ephemeral.volumeTemplate`,
`ephemeral.networkInterfaceTemplate`: made with the machine, deleted with it, annotated
`common.ironcore.dev/ephemeral-managed-by`). `localDisk` and `emptyDisk` go with the machine too.
A public IP on a NIC is likewise ephemeral (`virtualIP.ephemeral`) or a reserved VirtualIP (`virtualIPRef`).

**Zones.** A machine attaches volumes of its own zone only. Pin both with
`machinePoolSelector` and `volumePoolSelector` on `topology.ironcore.dev/zone`.

**No reboot.** IronCore has only `spec.power`. A restart is Off, wait for `Shutdown`, On.

**No cloud-init.** Machines get Ignition JSON from a Secret of type `compute.ironcore.dev/ignition`,
key `ignition.yaml` (JSON despite the name), on their first boot only.

## States and what to do

| Object | State | Meaning | What to do |
|---|---|---|---|
| Machine | Pending, no `spec.machinePoolRef` | no pool has taken it | class without room in its zone, or no pool matches its selector; see diagnosis |
| Machine | Pending, with a pool | disks, NICs or ignition not ready | read its conditions and `status.volumes[]`, `status.networkInterfaces[]` |
| Machine | Running | on | |
| Machine | Running with `spec.power: Off` | stopping | wait |
| Machine | Shutdown | off; disks and addresses kept | power on, if the person wants it |
| Machine | Shutdown with `spec.power: On` | starting, or stuck | wait a few minutes, then diagnose |
| Machine | Terminating / Terminated | being removed / gone from its pool | |
| Volume | Pending | being made (image pull included) or no pool offers its class | see diagnosis |
| Volume | Available, `spec.claimRef` set | in use by that machine | |
| Volume | Available, no claim | free; kept and counted until deleted | attach or delete, the person decides |
| Volume | Error | its pool failed | events; the platform team |
| NIC | Pending, no `spec.machineRef` | **normal**: a NIC is unbound until a machine names it | nothing |
| NIC | Available, `spec.machineRef` set | in use | |
| VirtualIP | no `status.ip` | waiting for an address | |
| VirtualIP | `status.ip`, no `targetRef` | reserved, points at nothing | assign to a NIC or delete |
| LoadBalancer / NATGateway | no `status.ips` | waiting | Network Available? |

The machine's event reasons: `OutOfCapacity`, `MachineClassNotReady`, `IgnitionNotReady`,
`VolumeNotReady`, `NetworkInterfaceNotReady`, `Evicted`. Tenants often cannot read events or
quotas; then go by `status`, conditions and the pools' room.

More: [diagnosis](references/diagnosis.md), [playbooks](references/playbooks.md),
[without Thatch (kubectl)](references/kubectl.md).

## In Thatch: the IronCore plugin

The plugin (`maltej.ironcore`) adds the perspective **IronCore**: an overview (machines by state,
usage and quota, needs attention, room by zone, recent activity), a page for each kind with its
relations, and a timeline for machines. Its actions, each a reviewed and confirmed change:

| Action id | On | What it does |
|---|---|---|
| `power-on` | Machine | `spec.power: On`, follows until Running |
| `power-off` | Machine | `spec.power: Off`, follows until Shutdown; refuses `shoot--` machines |
| `restart` | Machine | Off, wait for Shutdown, On, wait for Running; sets On again if interrupted |
| `attach-volume` | Machine | adds a free volume to `spec.volumes` on the next device |
| `detach-volume` | Machine | removes a non-root disk from `spec.volumes` |
| `attach-nic` / `detach-nic` | Machine | adds / removes an entry of `spec.networkInterfaces` |
| `assign-public-ip` | Machine, NIC | sets a NIC's `spec.virtualIP` (new ephemeral or a reserved VirtualIP) |
| `remove-public-ip` | NIC | clears a NIC's `spec.virtualIP` |
| `resize-volume` | Volume | grows `spec.resources.storage` (class must be ExpandOnly) |
| `attach-to-machine` | Volume | attaches it to a machine of its namespace |
| `delete-machine`, `delete-volume`, `delete-nic`, `delete` | each kind | delete after the person types the name |
| `create-vm` | perspective | flow "Create a VM": image, class, disks, zone, network, public IP, SSH keys or Ignition, review, dry run, create, follow until Running |
| `create-network` | perspective | a network with a NAT gateway and, optionally, a public load balancer |
| `create-bucket` | perspective | a bucket; its keys appear in a Secret |

Prefer pointing the person to the plugin's action over a raw `propose_change`: the action checks
access, shows the diff after a server dry run, and follows the result. Use `propose_change` for what
no action covers (a NetworkPolicy's rules, a peering, labels), with a merge patch and the object's
`resourceVersion`.

The plugin cannot open a machine's serial console yet (Thatch has no exec stream for plugins).
Use SSH to the machine's public IP, or kubectl (see the reference).
