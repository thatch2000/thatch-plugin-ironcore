<!--
SPDX-FileCopyrightText: Malte Janduda
SPDX-License-Identifier: Apache-2.0
-->

# The IronCore plugin for Thatch

What [Thatch](https://github.com/thatch2000/thatch) knows about
[IronCore](https://github.com/ironcore-dev/ironcore), kept out of Thatch's
core (Thatch's ADR 0008): machines, volumes, networks and the rest of an
IronCore namespace, as an IronCore console. It is active in a window whose
cluster serves `compute.ironcore.dev`, `storage.ironcore.dev`,
`networking.ironcore.dev`, `ipam.ironcore.dev` or `core.ironcore.dev`.
It needs Thatch 0.4.

## What it brings

- **The IronCore perspective**: pick it with the switcher top left. The
  namespace picker is labelled *Namespace* and offers the namespaces with
  machines, volumes or networks first. The sidebar:
  - *Overview* and *Needs attention*;
  - **Compute**: Machines, Stopped, Create a VM;
  - **Storage**: Volumes, Unattached, Snapshots, Buckets, Create a bucket;
  - **Network**: Networks, Network interfaces, Public IPs, Load
    balancers, NAT gateways, Firewalls, Prefixes, Create a network;
  - **Classes and pools**: machine, volume and bucket classes and pools,
    Quotas.
- **Overview** of a namespace: machines running, pending or changing,
  stopped; public IPs; usage (machines on, vCPU, memory, storage) against
  the namespace's quota when it may be read; what needs attention; the
  machines; room by zone (how many more machines of each class each zone
  takes); recent activity.
- **Needs attention**: a machine no pool has taken, a disk or interface
  not attached, a machine off though asked to be on, a volume in error or
  pending, an unbound interface, a reserved public IP that points
  nowhere, a load balancer without an address, a failed snapshot.
- **Lists** with words, not raw fields: a machine's state (Running,
  Stopping, Starting, Stopped, Pending, Deleting), size (vCPU, memory),
  image, private and public addresses, disks; a volume's state (*In use*
  when a machine has it), size, machine and image; an interface's
  machine, network and addresses.
- **A machine's page**: *Overview* (power, size, image, disks, addresses,
  the SSH command with a copy button, class, pool, zone, Ignition by
  name), *Disks*, *Network* (interfaces, public IPs, the firewall rules
  that select them), *Console*, *Ignition* (a reference: Thatch never
  reads the Secret), *Timeline*, *Events*, *YAML*. Relations link the
  class, pool, volumes and interfaces.
- **Pages** for volumes, interfaces, networks, firewalls and buckets, and
  every kind's relations as links.
- **Actions**. Each explains what it does, checks your rights, does a
  dry run on the server, shows the diff, asks you to confirm, and follows
  the result:
  - on a machine: *Power on*, *Power off*, *Restart* (Off, wait, On; it
    never leaves the machine off), *Attach a volume…*, *Detach a disk…*,
    *Attach a network interface…*, *Detach a network interface…*,
    *Assign a public IP…*, *Delete*;
  - on a volume: *Resize…* (only larger, only when its class may grow),
    *Attach to a machine…*, *Delete*;
  - on an interface: *Assign a public IP…*, *Remove its public IP*,
    *Delete*; on the other kinds, *Delete*.
  - Deleting needs the name typed. Power off, restart, detach and delete
    refuse machines named `shoot--…` (nodes of a Gardener cluster), and
    say whose machine it may be.
- **Flows**:
  - *Create a VM*: name, class (with room), power; image, boot disk
    (its own volume, ephemeral or local), class and size, a data disk;
    zone; network (new or existing), address, public IP, NAT gateway,
    firewall; SSH keys for a user (Thatch writes the Ignition), Ignition
    of your own, or a Secret that is there. Then a summary, a server dry
    run of every object, creating what the machine needs and then the
    machine, and following it until it runs.
  - *Create a network*, with a NAT gateway and a public load balancer.
  - *Create a bucket*.
- **A skill for Claude** (`skills/ironcore`): IronCore's objects and
  their relations, states, diagnosis and playbooks, the plugin's actions,
  and the same without Thatch. Thatch loads it into a Claude session
  (Thatch 0.4).

## The console

A machine's serial console is IronCore's `machines/exec` subresource, a
WebSocket. Thatch does not give a plugin a stream to it yet: the
*Console* tab shows how it will look, what it needs, and how to reach the
machine meanwhile (SSH, or kubectl proxy with a WebSocket client).

## What it may do

It reads IronCore's kinds, the namespace's events and namespaces, and
Secrets **by name only** (metadata). It changes machines, volumes,
buckets, snapshots and the networking kinds, and creates Secrets (the
Ignition of a new machine), always through an action you confirm.

## Build and test

```sh
npm test          # node --test test/*.test.js
npm run manifest  # writes thatch-plugin.json from scripts/manifest.js
npm run build     # dist/maltej.ironcore-<version>.thatch, the same bytes each time
```

To try it in Thatch's dev mode, from a Thatch checkout next to this one:

```sh
THATCH_DEV_PLUGINS=../thatch-plugin-ironcore npm run dev
```

## Release

Tag `v<version>` (the manifest's version): the release workflow tests,
builds and attaches the package and its SHA-256 to the GitHub release.
Then add the version to the marketplace's entry `plugins/maltej.ironcore.json`.

## Licence

Apache-2.0. Copyright Malte Janduda.
