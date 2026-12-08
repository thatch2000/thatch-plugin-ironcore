<!-- SPDX-FileCopyrightText: Malte Janduda -->
<!-- SPDX-License-Identifier: Apache-2.0 -->

# Playbooks

Each playbook ends in a change the person confirms: one of the IronCore plugin's actions, or
`propose_change`. Explore first (read only), then propose with every open decision named.

## Create a VM (`create-vm`)

Ask, or propose with defaults the person can change:

1. **Name**, **machine class** (offer the classes with room: pools' `allocatable`), power on.
2. **OS image** (an OCI reference such as `registry.example.com/os/debian:13`; see which images the
   namespace's machines and volumes use), **architecture**, the **boot disk**: a Volume of its own
   (outlives the machine; the default), ephemeral (goes with it) or a local disk; its **volume
   class** and **size**; an optional **data volume**.
3. **Zone**: one where the class has room and the volume class is offered. Without a zone the
   machine and its volumes may land in different zones and never attach.
4. **Network**: a new `<name>-net` or an existing one; IPv4 or IPv6; an address from a Prefix,
   static, or automatic; the NIC persistent or ephemeral; a **public IP**; a **NAT gateway** if the
   network has none; a **firewall**: SSH, HTTP/HTTPS, more ports, from where.
5. **Access**: SSH public keys for a user (default `core`, group `wheel`; the plugin renders the
   Ignition), Ignition JSON of the person's own, or an existing Secret by name.

The order of objects: ignition Secret, Network, NATGateway, NetworkPolicy, NetworkInterface,
Volumes, then the Machine. Dry-run each, show them, create, and follow the machine until Running.
Then give the SSH command (`ssh core@<public IP>`).

## A network with a load balancer (`create-network`)

Network, a NATGateway (outbound), a LoadBalancer (Public, ports, `networkInterfaceSelector` with a
label such as `app=web`). Then the machines' NICs need that label to receive traffic.

## A bucket with access (`create-bucket`)

A Bucket of a BucketClass. When Available, its endpoint is in `status.access.endpoint` and its keys
in the Secret `status.access.secretRef`: tell the person where; do not read the keys.

## Power off, power on, restart (`power-off`, `power-on`, `restart`)

Before power off or restart, **name the machine and what runs on it** (see the rules: shoot
workers, the person's own server, other people's workloads). Restart is Off, Shutdown, On, Running.

## Resize a volume (`resize-volume`)

Check the class's `resizePolicy`; only larger. Then the guest's partition and file system.

## Attach or detach a volume (`attach-volume`, `attach-to-machine`, `detach-volume`)

Attach: the volume must be Available, unclaimed, and in the machine's zone. Detach: **unmount it in
the guest first**; the root disk is never detached. An ephemeral disk is deleted with its data when
detached: say so.

## Attach or detach a NIC (`attach-nic`, `detach-nic`)

A machine's only NIC detached makes it unreachable. A referenced NIC is kept; an ephemeral one is
deleted with its public IP.

## Assign or remove a public IP (`assign-public-ip`, `remove-public-ip`)

A new ephemeral VirtualIP lives with the NIC; a reserved one (`virtualIPRef`) survives. Removing it
ends reachability at that address; a later new one is likely another address.

## Delete (`delete-machine`, `delete-volume`, `delete-nic`, `delete`)

Name what goes with it: a machine takes its ephemeral disks and NICs (and their data and public
IPs); referenced volumes and NICs stay. A volume or NIC in use cannot be deleted: detach first.
The person types the name to confirm.
