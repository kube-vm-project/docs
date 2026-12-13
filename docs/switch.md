# kube-vm-switch

kube-vm-switch is a small layer-2 switch that puts your VMs directly on the host's physical network. Each VM gets its own MAC address on the LAN, so it can pick up an address from your router just like a real machine.

At a glance:

- It is built from eBPF programs attached with TCX, not a Linux bridge.
- It needs Linux 6.6 or later.
- You attach one TAP device per VM card, each with a fixed guest MAC.
- It runs as its own service, `kube-vm-switchd`, with a command-line tool, `kube-vm-switchctl`.
- It is a switch, not a firewall.

## What it is

A normal Linux bridge makes the host's network card part of a software switch. kube-vm-switch does the same job with a few small eBPF programs that run in the kernel's traffic-control layer (TCX). It never takes the uplink away from the host, so the host keeps its own address and routes.

Because it knows every guest MAC in advance, it does not need to learn addresses or flood unknown traffic.

| Part | What it does |
| --- | --- |
| `kube-vm-switchd` | The daemon. Loads the eBPF programs and owns the port table. |
| `kube-vm-switchctl` | Command-line client for registering, removing and listing ports. |
| `/run/kube-vm-switch/control.sock` | The daemon's control socket. |
| kube-vm | Registers VM TAP devices with the daemon when you use `--switch`. |

## Requirements

- Linux 6.6 or later, with TCX and BPF support.
- An **uplink**: the Ethernet interface that leads to your LAN. It must be up and must not already belong to a bridge or bond.
- An upstream network that accepts several MAC addresses on one port.

> [!WARNING]
> Many Wi-Fi networks and most cloud networks block extra MAC addresses (anti-spoofing). On those networks, guest traffic is silently dropped. Use NAT there instead.

## Enable the switch

The packages install a systemd unit but do not start it. You must tell it which uplink to use.

1. Write the uplink name to `/etc/kube-vm-switch.conf`:

   ```bash
   echo 'UPLINK=eth0' | sudo tee /etc/kube-vm-switch.conf
   ```

2. Start the service:

   ```bash
   sudo systemctl enable --now kube-vm-switch
   ```

3. Check that it is running:

   ```bash
   sudo kube-vm-switchctl list
   ```

The service runs `kube-vm-switchd --uplink ${UPLINK} --manage-promisc`. The uplink is never guessed; you always name it.

### Daemon options

| Flag | Default | Meaning |
| --- | --- | --- |
| `--uplink` | none (required) | The Ethernet interface that leads to the LAN |
| `--socket` | `/run/kube-vm-switch/control.sock` | Control socket path |
| `--bpf-object` | `/usr/local/lib/kube-vm-switch/switch.bpf.o` | The compiled eBPF programs |
| `--mark-bit` | `1<<30` | A packet mark bit reserved for the switch |
| `--manage-promisc` | off | Lets the daemon turn on promiscuous mode on the uplink until it shuts down |

The socket's directory is mode `0700` and the socket itself is `0600`, so only root can use it. Sockets under `/tmp` are refused.

## Use it with kube-vm

### Connect kube-vm to the switch

Tell the kube-vm daemon where the switch socket is, either with a flag or in `/etc/kube-vm/config.json`:

| Where | Setting |
| --- | --- |
| Command line | `kube-vm --switch-socket /run/kube-vm-switch/control.sock` |
| Config file | `kube_vm.switch_socket` |

Leave it empty to turn switch support off.

### Start a VM on the switch

Use `--tap`, `--mac` and `--switch` together:

```bash
kubevmctl start --uid lab --kernel bzImage --initrd initramfs.cpio.gz \
  --block disk.img --tap tap0 --mac 02:00:00:00:00:10 --switch --detach
```

Before any guest CPU runs, kube-vm:

1. Brings the TAP up.
2. Registers it with the switch as port `<uid>.eth<index>` (for example `lab.eth0`) with your guest MAC.

If registration fails, the VM does not start. When the VM stops, kube-vm removes the port. If that removal fails, the error is reported and you can stop the VM again to retry.

Rules for switch cards:

- They need a TAP and a guest MAC.
- They cannot use NAT.
- The guest gets its address from your LAN, for example from your router's DHCP server.

### In the web UI

- **New machine** → **Network**: tick **kube-vm-switch** on a TAP row. The UI fills in a MAC if you left it empty.
- **Network switch** (under Infrastructure): see every port, inspect one, and connect or disconnect a running VM's TAP card.

Switch features in the UI need both a switch socket and a web token. Without them, the controls are shown but disabled.

### In the API

| Request | What it does |
| --- | --- |
| `GET /api/v1/switch/ports` | Lists ports: `id`, `interface`, `mac`, `ifindex` and, if set, `cleanup_pending` |
| `POST /api/v1/switch/ports` | Connects a running VM's card |
| `DELETE /api/v1/switch/ports` | Disconnects it |

POST and DELETE take a body such as:

```json
{"uid": "lab", "nic_index": 0}
```

`nic_index` counts from zero through the VM's `network_interfaces`. kube-vm works out the TAP itself. On POST you can add `guest_mac`: it must match the configured MAC, or give the guest's real MAC if none was configured.

```bash
curl -k -H "Authorization: Bearer $TOKEN" -X POST \
  -d '{"uid":"lab","nic_index":0}' \
  https://127.0.0.1:9090/api/v1/switch/ports
```

## kube-vm-switchctl

You can also manage ports by hand. This is handy for veth pairs or for debugging.

| Command | What it does |
| --- | --- |
| `kube-vm-switchctl list` | Shows all ports with ID, interface, MAC, interface index and state |
| `kube-vm-switchctl register --id ID --interface NAME --mac MAC` | Adds a port |
| `kube-vm-switchctl remove --id ID` | Removes a port |

To use another socket, put `--socket PATH` before the command:

```bash
sudo kube-vm-switchctl --socket /run/kube-vm-switch/control.sock list
```

Port rules:

- IDs are 1 to 64 characters of letters, digits, `.`, `_` and `-`, starting with a letter or digit.
- Each port is an existing TAP or veth device that is up, with an MTU no larger than the uplink's.
- Each port has exactly one unicast MAC.
- Up to 128 ports.

A port shown as `cleanup-pending` was only partly removed. Run `remove` again.

### Control API

`kube-vm-switchctl` talks to the daemon over its Unix socket with a small HTTP API:

| Request | Result |
| --- | --- |
| `GET /healthz` | Health check |
| `GET /v1/ports` | List ports |
| `POST /v1/ports` with `{"id", "interface", "mac"}` | Register a port |
| `DELETE /v1/ports/{id}` | Remove a port (returns 204) |

Request bodies are limited to 4 KiB. Errors return 400 for bad input, 409 for conflicts and 500 for kernel or eBPF failures.

## How forwarding works

<!-- diagram: switch -->

The switch keeps a table of guest MACs and their ports. Every frame is handled in the kernel, with no copy to user space.

**Frames arriving from the LAN:**

- A frame for a known guest MAC goes straight to that guest's TAP.
- A frame for the host's MAC carries on to the host as normal.
- Broadcast and multicast frames are copied to every guest, and the original carries on to the host.

**Frames sent by a guest:**

- The source MAC must be the one registered for that port. Anything else is dropped.
- A frame for another guest goes straight to that guest.
- A frame for the host is handed to the host as if it came in on the uplink.
- Everything else goes out on the uplink.

**Always dropped:**

- frames sent back to the port they came from
- VLAN-tagged frames (only untagged traffic is supported)
- reserved bridge-control multicast, such as STP

## Limits

kube-vm-switch keeps things small on purpose. It does **not** provide:

- flooding of unknown unicast
- MAC learning
- spanning tree (STP)
- DHCP or NAT
- VLANs
- XDP acceleration

> [!CAUTION]
> The switch only checks the source MAC. It is not a firewall, and redirected frames may skip host firewall rules. Filter traffic inside the guest or upstream.

## Troubleshooting

| Problem | What to check |
| --- | --- |
| The VM fails to start with a switch error | Is the service running? Is `--switch-socket` set? Does the card have a TAP and a MAC? |
| The guest gets no address | Does your network allow extra MACs? Wi-Fi and cloud networks often do not. |
| VMs lost their network after the switch restarted | Ports live only in the daemon's memory. Stop and start the affected VMs. |
| The daemon exited | It shuts down if the uplink is deleted, goes down or changes MAC. Fix the uplink and restart the service. |
| A port says `cleanup-pending` | Run `kube-vm-switchctl remove --id ID` again, or stop the VM again. |
| Registration is refused | Check the TAP is up, the MTU is not larger than the uplink's, and the MAC is not already in use. |

## See also

- [Networking](networking.md)
- [How it works](how-it-works.md)
