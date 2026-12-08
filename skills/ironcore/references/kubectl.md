<!-- SPDX-FileCopyrightText: Malte Janduda -->
<!-- SPDX-License-Identifier: Apache-2.0 -->

# Without Thatch (kubectl)

The same, with kubectl against the IronCore API server. Reads are safe; every write below is
**shown to the person to run** (or proposed), never run on your own. Use `--dry-run=server` first.

## Read

```bash
kubectl api-resources | grep ironcore.dev        # it is an IronCore API server
kubectl -n demo get machines -o wide
kubectl -n demo get machine web-1 -o yaml          # spec, status, conditions
kubectl -n demo get volumes,networkinterfaces,virtualips -o wide
kubectl -n demo get networks,natgateways,loadbalancers,networkpolicies.networking.ironcore.dev
kubectl get machineclasses,volumeclasses
kubectl get machinepools -L topology.ironcore.dev/zone \
  -o custom-columns='NAME:.metadata.name,ZONE:.metadata.labels.topology\.ironcore\.dev/zone,STATE:.status.state'
kubectl get machinepool <pool> -o jsonpath='{.status.allocatable}'   # room per class
kubectl -n demo get events --field-selector involvedObject.name=web-1   # if allowed
kubectl -n demo get secrets -o name                 # names only; never -o yaml
```

`networkpolicies` alone may mean Kubernetes' own: say `networkpolicies.networking.ironcore.dev`.

## Power

```bash
kubectl -n demo patch machine web-1 --type merge -p '{"spec":{"power":"Off"}}' --dry-run=server
kubectl -n demo wait machine/web-1 --for=jsonpath='{.status.state}'=Shutdown --timeout=5m
kubectl -n demo patch machine web-1 --type merge -p '{"spec":{"power":"On"}}'
```

## Resize a volume

```bash
kubectl -n demo patch volume data-1 --type merge -p '{"spec":{"resources":{"storage":"200Gi"}}}' --dry-run=server
```

## Attach and detach

`spec.volumes` and `spec.networkInterfaces` are lists: a merge patch replaces the whole list, so
write all entries. A JSON patch appends or removes one:

```bash
kubectl -n demo patch machine web-1 --type json --dry-run=server \
  -p '[{"op":"add","path":"/spec/volumes/-","value":{"name":"data","device":"vdb","volumeRef":{"name":"data-1"}}}]'
kubectl -n demo patch machine web-1 --type json --dry-run=server \
  -p '[{"op":"test","path":"/spec/volumes/1/name","value":"data"},{"op":"remove","path":"/spec/volumes/1"}]'
```

## Public IP

```bash
kubectl -n demo patch networkinterface web-1-nic --type merge --dry-run=server \
  -p '{"spec":{"virtualIP":{"ephemeral":{"virtualIPTemplate":{"spec":{"type":"Public","ipFamily":"IPv4"}}}}}}'
kubectl -n demo get networkinterface web-1-nic -o jsonpath='{.status.virtualIP}'
```

## Create a VM

A minimal set, in order; apply each with `--dry-run=server` first:

```yaml
apiVersion: v1
kind: Secret
metadata: { name: web-1-ignition, namespace: demo }
type: compute.ironcore.dev/ignition
stringData:
  ignition.yaml: |
    {"ignition":{"version":"3.3.0"},"passwd":{"users":[{"name":"core","groups":["wheel"],"sshAuthorizedKeys":["ssh-ed25519 AAAA... person@example.com"]}]},"systemd":{"units":[{"name":"ssh.service","enabled":true}]}}
---
apiVersion: networking.ironcore.dev/v1alpha1
kind: Network
metadata: { name: web-1-net, namespace: demo }
---
apiVersion: storage.ironcore.dev/v1alpha1
kind: Volume
metadata: { name: web-1-root, namespace: demo }
spec:
  volumeClassRef: { name: standard }
  volumePoolSelector: { topology.ironcore.dev/zone: zone-a }
  resources: { storage: 20Gi }
  dataSource: { osImage: { image: registry.example.com/os/debian:13, architecture: amd64 } }
---
apiVersion: compute.ironcore.dev/v1alpha1
kind: Machine
metadata: { name: web-1, namespace: demo }
spec:
  machineClassRef: { name: general-2cpu }
  machinePoolSelector: { topology.ironcore.dev/zone: zone-a }
  power: On
  ignitionRef: { name: web-1-ignition, key: ignition.yaml }
  volumes:
    - { name: root, device: vda, volumeRef: { name: web-1-root } }
  networkInterfaces:
    - name: primary
      ephemeral:
        networkInterfaceTemplate:
          spec:
            networkRef: { name: web-1-net }
            ipFamilies: [IPv4]
            virtualIP: { ephemeral: { virtualIPTemplate: { spec: { type: Public, ipFamily: IPv4 } } } }
```

Ignition is JSON in a key named `.yaml`. Write it in Butane and transpile it with `butane` if it is
more than users and keys.

## Serial console

The machine's `exec` subresource is a WebSocket (`v4.channel.k8s.io`; the first byte of each frame
is its channel: 0 stdin, 1 stdout, 2 stderr, 3 status, 4 resize):

```bash
kubectl proxy &
# then a WebSocket client with that subprotocol, to
#   ws://127.0.0.1:8001/apis/compute.ironcore.dev/v1alpha1/namespaces/demo/machines/web-1/exec
```

It needs the permission `create` on `machines/exec`. Usually SSH to the public IP is simpler.

## Delete

```bash
kubectl -n demo delete machine web-1 --dry-run=server
```

Referenced volumes and NICs remain; delete them separately once the person agrees.
