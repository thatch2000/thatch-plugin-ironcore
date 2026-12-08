<!-- SPDX-FileCopyrightText: Malte Janduda -->
<!-- SPDX-License-Identifier: Apache-2.0 -->

# Diagnosis

Work from the symptom to the cause. Read only: `get`, `list`, `watch`. Many tenants cannot read
events, quotas or pool details; say what you could not read instead of guessing.

## A machine is not Running

1. **No `spec.machinePoolRef`**: no pool took it.
   - Does `spec.machineClassRef.name` exist (`machineclasses`)?
   - Is there room? Each MachinePool says `status.allocatable["class/machine.<class>"]`: how many
     more machines of that class it takes. Zero in every pool of its zone means no room: choose
     another class or zone. Event reason: `OutOfCapacity`.
   - Does `spec.machinePoolSelector` match a pool's labels (`topology.ironcore.dev/zone`)? Are
     the pools `Ready`? Do the machine's `tolerations` cover the pools' taints?
2. **Placed, but Pending**: read its conditions (`VolumesReady`, `NetworkInterfacesReady`, `Ready`)
   and `status.volumes[].state`, `status.networkInterfaces[].state`.
   - `IgnitionNotReady`: the Secret in `spec.ignitionRef` is missing in the machine's namespace, or
     lacks its key (`ignition.yaml` by default). Check by name only; do not read it.
   - `VolumeNotReady`: a referenced Volume is missing, still Pending, or **in another zone** (it
     never attaches across zones). Compare the zone labels of `spec.machinePoolRef` and the
     volume's `spec.volumePoolRef`. The fix is to recreate one of them pinned to the other's zone;
     that is a delete: propose it only after the person agrees, and keep the volume.
   - `NetworkInterfaceNotReady`: the referenced NIC is missing, in a Network that is not Available,
     or used by another machine (`spec.machineRef`).
   - `MachineClassNotReady`: the class is missing or being deleted.
3. **`Shutdown` while `spec.power` is `On`** for minutes: the provider did not start it; see the
   pool's state, then the platform team.
4. **Running, but no SSH**: no public IP (NIC `status.virtualIP` empty) and no route from where the
   person is; a NetworkPolicy without port 22; or the image does not evaluate Ignition, or the keys
   went to another user. Ignition runs on the first boot only: a fixed Secret needs a new machine.
5. **`Evicted`**: its pool gave it up; it may come back on another pool or stay Pending.

## A volume stays Pending

- No `spec.volumePoolRef`: no VolumePool offers its class (`status.availableVolumeClasses`) in
  the selected zone, or taints are not tolerated.
- With a pool: it is being made. From an OS image that includes the pool pulling the image: a
  registry the pool cannot reach, or a wrong architecture, keeps it Pending. `status.resources.storage`
  of `0` for long points to the provider.
- From a snapshot: the snapshot must be `Ready`.
- Encrypted: the Secret in `spec.encryption.secretRef` must exist (by name; do not read it).

## A volume does not grow

Only growth, and only when its VolumeClass has `resizePolicy: ExpandOnly`. After it grew, the
file system in the guest must be grown there (`growpart`, `resize2fs`, `xfs_growfs`).

## A network interface is "unbound" or Pending

**Without `spec.machineRef` this is normal**: a NIC is Pending until a machine names it. Only
worry when a machine names it and it stays Pending:
- its Network is not Available;
- an ephemeral address from a Prefix: the parent Prefix is missing, not `Allocated`, or full;
- a static address in `spec.ips` already used in the network.

## No public IP

- The NIC has no `spec.virtualIP`: assign one (`assign-public-ip`).
- A VirtualIP without `status.ip`: still waiting; its target NIC must be Available.
- A reserved VirtualIP's `targetRef` points to a NIC by UID: a recreated NIC orphans it.
- Outbound only, without a public IP: the network needs a NATGateway
  (`portsPerNetworkInterface` a power of two).

## A load balancer sends nowhere

`networkInterfaceSelector` must match labels of NICs **in the same network**. No `status.ips`:
its Network is not Available, or an Internal one lacks `spec.ips`. It has no health checks.

## A firewall does nothing

A NetworkPolicy selects NICs of its own network only, by labels. Rules without ports match little:
name the ports. `policyTypes: [Ingress]` without ingress rules lets nothing in.

## Peering stays Pending

Both networks must list each other in `spec.peerings` (with `networkRef.namespace` across
namespaces). Watch `status.peerings[].state`.

## Deletion hangs

Finalizers hold while the pool tears the object down; a pool that is down keeps it. Classes in use
cannot be deleted. Referenced volumes and NICs outlive a deleted machine: clean them up separately,
after asking.

## What to hand to the platform team

Namespace, object names, their pools (`spec.machinePoolRef`, `spec.volumePoolRef`), `status.volumeID`
or `status.machineID`, the state and since when, and the conditions' messages. Never Secret contents.
