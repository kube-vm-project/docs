# Networking

kube-vm gives each VM one or more virtio network cards. You choose how each card reaches the outside world: through built-in NAT, through a TAP device that you wire up yourself, or through kube-vm-switch.

At a glance:

- `--nat` is the quickest way to get a VM online. kube-vm sets up addressing, DHCP and masquerading for you.
- `--tap` hands you a plain TAP device to bridge or route however you like.
- `--switch` puts a TAP device on the kube-vm-switch layer-2 switch, so the guest appears directly on your LAN.
- vsock gives you a private host-to-guest channel that needs no network at all.

## Choose a network mode

| Mode | Flag | Who sets up addressing | Guest reachable from LAN | Good for |
| --- | --- | --- | --- | --- |
| NAT | `--nat` | kube-vm (built-in DHCP) | No, outbound only | Most VMs, quick tests, sandboxes |
| TAP | `--tap NAME` | You (bridge, routes, DHCP) | Depends on your set-up | Custom bridges and routing |
| TAP + vhost-net | `--tap NAME --vhost-net` | You | Depends on your set-up | Not available yet (see below) |
| Switch | `--tap NAME --mac MAC --switch` | Your LAN (for example its DHCP server) | Yes | VMs that need their own LAN address |

`--nat` and `--tap` cannot be used together on the same card.

> [!NOTE]
> `--vhost-net` is accepted on the command line, but the VM fails to start with "vhost-net is not implemented". It also needs `--tap` and cannot be used with NAT.

## NAT

NAT is the easiest option. kube-vm creates a TAP device, gives it a tiny private subnet, runs a DHCP server on it and masquerades the guest's traffic out of the host.

```bash
kubevmctl start --uid web --kernel bzImage --initrd initramfs.cpio.gz \
  --block disk.img --nat --detach
```

NAT needs the `ip` and `iptables` commands on the host.

### Addressing

Every NAT card gets its own `/30` subnet from `10.249.0.0/16`. That range holds 16,384 such subnets.

| Address | Role |
| --- | --- |
| `.0` of the /30 | Network |
| `.1` of the /30 | Host side (the guest's gateway) |
| `.2` of the /30 | Guest |
| `.3` of the /30 | Broadcast |

The guest's netmask is `255.255.255.252`. kube-vm picks the slot from a hash of the VM UID, so a VM usually gets the same subnet each time. If that subnet clashes with an address already on the host, the next free one is used.

kube-vm takes a lock on `/run/kube-vm/nat.lock` while it allocates, so VMs starting at the same time never share a subnet.

### How traffic flows

<!-- diagram: nat -->

1. The guest sends a packet to its gateway, the `.1` address.
2. The packet arrives on the host TAP device, named `kvn` followed by 12 random hex characters.
3. The host forwards it, and iptables rewrites the source to the host's own address (masquerading).
4. Replies come back, are matched to the connection and are forwarded back to the guest.

kube-vm turns on IP forwarding and adds iptables rules tagged with the comment `kube-vm:nat:<tap>`:

| Table and chain | What the rule does |
| --- | --- |
| `filter FORWARD` | Accepts traffic coming from the guest's TAP |
| `filter FORWARD` | Accepts established and related replies going back to the guest |
| `nat POSTROUTING` | Masquerades traffic from the guest's `/32` address |
| `filter INPUT` and `OUTPUT` | Allows DHCP (UDP ports 67 and 68) on the TAP |

The rules are removed when the VM stops. The TAP name changes on every start, so old rules never match a new VM.

> [!TIP]
> If kube-vm is killed and cannot clean up, stale rules can remain. Run `scripts/prune-nat-rules.py` to list them, then add `--apply` to remove them.

### DHCP

kube-vm runs a small DHCP server on each NAT TAP. It hands out the guest address with these settings:

| Setting | Value |
| --- | --- |
| DNS servers | `1.1.1.1` and `8.8.8.8` |
| Lease time | 3,600 seconds |
| Renewal (T1) | 1,800 seconds |
| Rebinding (T2) | 3,240 seconds |

How the guest learns to use DHCP depends on whether you supply a guest config:

- **Without a guest config**, kube-vm adds `ip=dhcp dhcp=true` to the kernel command line.
- **With a guest config**, kube-vm removes those options and adds a `dhcp` entry for each NAT card you have not configured yourself. The guest then needs a kube-vm-init that reads its config over vsock. See [Guest init](guest-init.md).

### Finding the guest address

`kubevmctl examine` and the API's VM stats show these fields:

| Field | Meaning |
| --- | --- |
| `nat_guest_ip` | The guest's address (`.2`) |
| `nat_gateway` | The host side (`.1`) |
| `nat_subnet` | The `/30` subnet |
| `network_interfaces` | Every card and its settings |
| `nics` | Traffic counters for each card |

## TAP

A TAP device is a virtual Ethernet port on the host. Whatever the guest sends comes out of the TAP, and whatever you send into the TAP reaches the guest.

```bash
kubevmctl start --uid lab --kernel bzImage --initrd initramfs.cpio.gz \
  --block disk.img --tap tap0 --detach
```

kube-vm opens the device through `/dev/net/tun` and creates it if it does not exist yet. With plain `--tap`, the rest is up to you:

- bring the TAP up
- add it to a bridge, or route to it
- give the guest an address, for example from your own DHCP server or a static setting

For example, to put `tap0` on an existing bridge called `br0`:

```bash
sudo ip link set tap0 master br0
sudo ip link set tap0 up
```

> [!TIP]
> If you want the guest on your LAN without building a bridge, use [kube-vm-switch](switch.md) instead.

## MAC addresses

Use `--mac` to give the guest card a fixed MAC address. It works with `--nat` or `--tap`.

```bash
kubevmctl start --uid lab --tap tap0 --mac 02:00:00:00:00:10 --detach
```

- The address must be a valid unicast MAC and must not be all zeros.
- Each card needs its own unique MAC.
- Addresses starting `02:` are locally administered, so they will not clash with real hardware.
- Without `--mac`, kube-vm does not suggest an address and the guest kernel picks a random one.

The host-side TAP has its own, separate MAC. Do not confuse the two.

## Multiple network cards

The command-line flags configure one card. To add more, use the API, a saved template or the web UI.

The API and saved configs take a `nics` array. Each entry is one card:

```json
{
  "nics": [
    {"nat": true},
    {"tap": "tap1", "mac": "02:00:00:00:00:11", "switch": true}
  ]
}
```

| Field | Type | Meaning |
| --- | --- | --- |
| `nat` | boolean | Use built-in NAT |
| `tap` | string | Use this TAP device |
| `vhost` | boolean | Ask for vhost-net (needs `tap`; not implemented yet) |
| `mac` | string | Guest MAC address |
| `switch` | boolean | Register the card on kube-vm-switch |

Each entry must use either `nat` or `tap`, not both. Two entries cannot share a TAP name.

In the web UI, open **New machine** → **Network** and add rows. Each row is NAT or TAP. If you leave the TAP name empty, the UI generates one from the VM UID (`<uid>-1`, `<uid>-2` and so on, shortened with a hash to fit Linux's 15-character limit). The refresh button next to the MAC field generates a random, locally administered address.

Keep in mind:

- Each card is a separate virtio device. The guest sees them as `eth0`, `eth1` and so on.
- The guest must configure every card. A guest config can do this for you.
- You cannot add or remove cards while the VM runs.

## vsock

vsock is a socket type for talking between a host and its VMs. It needs no network card, no IP address and no firewall rules. kube-vm uses it for the guest config, the init logs and file injection.

### Enabling vsock

```bash
kubevmctl start --uid app --kernel bzImage --initrd initramfs.cpio.gz \
  --block disk.img --nat --vsock 1024 --detach
```

`--vsock 1024` adds a vsock device and appends `ginit.vsock_port=1024` to the kernel command line. kube-vm-init listens on that port inside the guest.

| Flag | Default | Meaning |
| --- | --- | --- |
| `--vsock PORT` | `0` (off) | Guest port for the socket proxy. If `--cmdline` already sets `ginit.vsock_port`, the two must match. |
| `--vsock-cid CID` | `3` | Guest address on the vsock bus. Must be greater than 2. |

In the web UI, set **vsock port** under **New machine** → **Advanced**. `kubevmctl examine` shows the port as `vsock_port`.

### Reaching a guest Unix socket

`kubevmctl vsock` exposes a Unix socket inside the guest as a Unix socket on the host:

```bash
kubevmctl vsock --uid app --listen /tmp/app.sock /run/app.sock
```

This listens on `/tmp/app.sock` on the host (mode `0600`). Each connection is forwarded to `/run/app.sock` inside the guest. Both paths must be absolute. Clients that want a URI can use `unix:///tmp/app.sock`.

The command keeps running until you press Ctrl-C.

### Reserved ports

kube-vm uses some vsock ports for itself:

| Port | Kernel parameter | Used for |
| --- | --- | --- |
| 1024 (your choice) | `ginit.vsock_port` | The guest socket proxy and `kubevmctl inject-file` |
| 1025 | `ginit.log_port` | Init logs from kube-vm-init |
| 1026 | `ginit.config_port` | The guest config |

kube-vm adds the log port when the VM has a vsock port or a guest config. The log and config ports must be different.

### Letting the guest call the host

In local mode only (`kube-vm --server=false`), `--vsock-connect` lets the guest open a connection to a Unix socket on the host:

```bash
kube-vm --server=false --kernel bzImage --initrd initramfs.cpio.gz \
  --vsock 1024 --vsock-connect 5000=/run/myservice.sock
```

The guest connects to CID 2 (the host) on port 5000. You can repeat the flag. The host path must be absolute, and you cannot use the reserved log or config ports. Each device allows up to 256 open streams.

### vsock and checkpoints

> [!IMPORTANT]
> A VM with a vsock device cannot be checkpointed. That includes every VM with a guest config, because a guest config always adds a vsock device. Pausing to disk still works.

## Opening a guest web page

The web UI can show a web page served by the guest, without exposing a port on the host. Open **Guest web ports**, pick a machine, enter the guest port and click **Open port**.

This works for running NAT VMs that have a guest address. Each session lasts 15 minutes.

The same feature is available through the API:

```bash
curl -k -H "Authorization: Bearer $TOKEN" -X POST \
  "https://127.0.0.1:9090/api/v1/vms/port?uid=web&port=80"
```

The reply contains a `url` such as `/vm-port/<id>/`. Anyone with that URL can reach the guest port until it expires, so keep it private. Revoke it early with `DELETE /api/v1/vms/port?id=<id>`.

## See also

- [kube-vm-switch](switch.md)
- [Guest init](guest-init.md)
- [How it works](how-it-works.md)
