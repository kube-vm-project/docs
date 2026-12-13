# Running VMs

This page shows how to start, watch, stop and restart VMs with kube-vm. It also covers templates, consoles and the more specialised start options.

At a glance:

- `kubevmctl start` asks the kube-vm daemon to start a VM. `kube-vm --server=false` runs a single VM directly, without a daemon.
- Every VM has a UID. Commands accept the full UID or any unique prefix of it.
- `kubevmctl list`, `status`, `examine` and `stats` show what is running.
- Stopped VMs are remembered, even across host reboots. `kubevmctl start UID` boots them again.
- Templates save a start configuration so you can launch many identical VMs.

## Your first VM

With the daemon running (see [Installation](installation.md)), start a VM from a base disk:

```sh
kubevmctl start vm1 --detach --nat \
  --kernel /var/lib/kube-vm/kernels/bzImage \
  --base-disk ubuntu.img
```

kubevmctl prints the VM's UID and returns. Without `--detach`, it attaches your terminal to the VM's console instead.

> [!NOTE]
> The daemon, not kubevmctl, opens `--kernel`, `--initrd` and `--block` paths. Use absolute paths. If you leave out `--kernel`, it defaults to `bzImage` and the daemon must be able to find that file. Later examples leave out `--kernel` to stay short.

If you leave out the UID, kube-vm makes up a six-character one, such as `k3x9qa`. UIDs you give to `start` are used exactly as written. Every other command also accepts a unique prefix, so `kubevmctl stop k3` works if only one UID starts with `k3`.

## How a VM boots

kube-vm loads a Linux kernel straight into guest memory and starts it. There is no BIOS or bootloader on the normal path.

<!-- diagram: boot -->

1. kube-vm loads the kernel (`--kernel`) and, optionally, an initial ramdisk (`--initrd`).
2. It passes the kernel command line (`--cmdline`).
3. The kernel finds its root filesystem on the first disk, `/dev/vda`, and starts init.

If you use kube-vm-init as your initrd, it prepares the guest before handing over to your init. See [Guest init](guest-init.md).

The default command line is `console=hvc0 root=/dev/vda reboot=t`. `hvc0` is the virtio console and `/dev/vda` is the first disk.

## Start options

All of these flags work with `kubevmctl start` (alias `run`). Most also work with `kube-vm` direct runs and `kubevmctl template save`.

### Compute

| Flag | Default | Purpose |
|---|---|---|
| `--cpu` | `1` | Number of vCPUs |
| `--mem` | `1024` | Memory in MiB |
| `--memory-balancing` | `false` | Let kube-vm move unused guest memory back to the host. See [Memory balancing](#memory-balancing). |
| `--memory-min` | half of `--mem` | Smallest size balancing may shrink the guest to, in MiB |
| `--nested-virtualization` | `false` | Let the guest run its own VMs. See [Nested virtualisation](#nested-virtualisation). |

### Boot

| Flag | Default | Purpose |
|---|---|---|
| `--kernel` | `bzImage` | Kernel image (bzImage), as a path or URL |
| `--initrd` | | Initial ramdisk, as a path or URL |
| `--cmdline` | `console=hvc0 root=/dev/vda reboot=t` | Kernel command line |
| `--serial-console` | `false` | Add a COM1 serial port and switch the default command line to `ttyS0` |
| `--firmware` | | Boot from a BIOS or UEFI firmware image instead of a kernel (experimental) |
| `--iso` | | Attach an ISO image, as a path or URL, as a read-only disk |

#### Boot artefact directories

kube-vm keeps three directories for boot files. `kube-vm config init` creates them.

| Directory | Holds |
|---|---|
| `/var/lib/kube-vm/kernels/` | Kernel images |
| `/var/lib/kube-vm/ramdisks/` | Initial ramdisks |
| `/var/lib/kube-vm/unified-kernels/` | Unified kernel images (UKIs) |

Files placed here appear in the web UI's boot pickers. The API lists them with `GET /api/v1/boot/artifacts`.

#### Unified kernel images

A UKI bundles the kernel, initrd and command line in one file. kube-vm reads the parts out of the UKI and boots them directly. It does not run the UKI's EFI stub or check Secure Boot signatures.

UKI boot is available from the web UI and the API (`"uki": "/var/lib/kube-vm/unified-kernels/NAME"`), not from a kubevmctl flag. A UKI cannot be combined with a kernel, initrd, firmware or snapshot. If you give no command line, the one inside the UKI is used.

### Disks

| Flag | Purpose |
|---|---|
| `--base-disk NAME` | Boot from a base disk in `/var/lib/kube-vm/base-disks`, with a private CoW overlay |
| `--block SPEC` | Attach a disk. Repeatable. Append `:ro` for read-only. |
| `--cow-block BASE=OVERLAY` | Attach a CoW disk with an overlay path you choose. Repeatable. |
| `--auto-cow` | Protect writable `--block` files with automatic overlays |
| `--disk-size SIZE` | Grow the CoW root disk to at least this size, for example `10G` |
| `--io-uring-block` | Use io_uring for raw file-backed disks (experimental) |
| `--io-uring-queue-depth` | io_uring queue depth, 1 to 256 (default `32`) |

Disks appear in the guest as `/dev/vda`, `/dev/vdb` and so on. See [Storage](storage.md) and [Growing disks](growing-disks.md).

### Network

| Flag | Purpose |
|---|---|
| `--nat` | Add a network card with host NAT. The easiest option. |
| `--tap [NAME]` | Add a network card backed by a TAP device |
| `--mac` | Set the guest MAC address (needs `--tap` or `--nat`) |
| `--switch` | Register the TAP and MAC with kube-vm-switch (needs `--tap` and `--mac`) |
| `--vhost-net` | Request vhost-net acceleration (needs `--tap`; not implemented yet) |

`--nat` and `--tap` cannot be used together. See [Networking](networking.md).

### Guest

| Flag | Default | Purpose |
|---|---|---|
| `--guest-config FILE` | | JSON guest configuration (network, DNS, hostname, root and entrypoints) served to kube-vm-init |
| `--vsock PORT` | `0` | Add a vsock device and a guest socket proxy on this port |
| `--vsock-cid` | `3` when enabled | Guest vsock context ID |
| `--ssh-access` | `false` | Authorise this VM's generated SSH key in the guest |
| `--ssh-user`, `--ssh-home` | | The existing guest account for `--ssh-access` |
| `--file HOST=GUEST`, `--directory` | | Copy files into the disk before boot |

See [Provisioning](provisioning.md) for the file and SSH options.

### Lifecycle and advanced

| Flag | Default | Purpose |
|---|---|---|
| `-d`, `--detach` | `false` | Return straight away instead of attaching the console |
| `-u`, `--uid` | | The VM's UID (same as the positional argument) |
| `--activity-timeout` | `0` (off) | Pause automatically after this much idle time, for example `5m` |
| `--activity-disk-timeout` | `0` (off) | Move paused RAM to disk after this much idle time. Must be longer than `--activity-timeout`. |
| `--wake-on-network` | `true` | Resume an automatically paused VM when network traffic arrives |
| `--snapshot PATH` | | Start by restoring a saved checkpoint |
| `--no-encryption` | `false` | Read a plaintext checkpoint (needs `--snapshot`) |

Pausing, idle timeouts and checkpoints are covered in [Lifecycle](lifecycle.md).

## Direct runs without the daemon

The `kube-vm` binary can run one VM in the foreground, without a daemon. This is handy for testing a kernel or image:

```sh
kube-vm --server=false \
  --kernel ./bzImage \
  --initrd ./initrd.cpio.gz \
  --cmdline "console=hvc0 reboot=t"
```

The guest console is attached to your terminal in raw mode, so `Ctrl+C` goes to the guest. The VM runs until the guest powers off, or until kube-vm receives `SIGTERM` (for example `kill <pid>` from another terminal).

Direct runs take the same compute, boot, disk and network flags as `kubevmctl start`. A few options only work here:

| Flag | Purpose |
|---|---|
| `--vsock-connect PORT=/host.sock` | Let the guest connect to a host Unix socket on vsock CID 2. Repeatable. |
| `--guest-config FILE` | Serve a guest configuration (also available through kubevmctl) |

Anything more than a quick test is easier with the daemon, because VMs are tracked, can run detached and survive your terminal closing.

## Watching VMs

### List VMs

```sh
kubevmctl list
```

```text
UID    STATE    IP          UPTIME  BASE DISK
vm1    running  10.249.0.2  5m12s   ubuntu.img
web-0  stopped  -           0s      ubuntu.img
```

States are `running`, `idle` (running but quiet), `paused` and `stopped`. Use `kubevmctl list -u` to print only the UIDs.

### Status and details

```sh
kubevmctl status vm1
kubevmctl examine vm1
kubevmctl examine vm1 --json
```

`status` prints the UID and state. `examine` prints everything kube-vm knows, as `key=value` lines: memory, CPUs, kernel, command line, disks (`block[0]`, `block[1]`), network cards (`nic[0].name` and so on), NAT addresses and counters.

### Live statistics

`kubevmctl stats` opens a dashboard in your terminal with graphs of CPU, memory, network and disk activity:

```sh
kubevmctl stats
kubevmctl stats vm1
kubevmctl stats --source vm:vm1:disk:0 --metric throughput,iops
```

| Key | Action |
|---|---|
| `n` or `Space` | Next page of graphs |
| `p` | Previous page |
| `s` | Next source (all VMs, one VM, one disk or one network card) |
| `q` or `Ctrl+C` | Quit |

Use `--sources` to list source names, `--once` for a single plain-text snapshot, and `--interval` to change the refresh rate (default `5s`). See the [CLI reference](cli-reference.md#stats) for every option.

## Consoles

Attach to a running VM's console:

```sh
kubevmctl console vm1
```

Press `Ctrl+]` to detach. The VM keeps running.

By default the guest console is `hvc0`, a virtio console. Some guests, such as installers or kernels without virtio console support, expect a serial port. Add `--serial-console` to give the VM a COM1 serial port; kube-vm then switches the default command line to `console=ttyS0`. If you set `--cmdline` yourself, include the right `console=` entry.

The console is also available as a Unix socket at `/run/kube-vm/control.sock.<uid>.console`, and in the web UI.

To log in over the network instead, see `kubevmctl ssh` in [Provisioning](provisioning.md#connecting-with-ssh).

## Guest configuration

`--guest-config` passes a JSON file to kube-vm-init over vsock when the VM boots. It can set the hostname, network cards, DNS, root device and entrypoint, without rebuilding the image.

```sh
kubevmctl start vm1 --detach --nat --base-disk ubuntu.img \
  --kernel /var/lib/kube-vm/kernels/bzImage --initrd /var/lib/kube-vm/ramdisks/kube-vm-init.cpio.gz \
  --guest-config ./vm1.json
```

It cannot be combined with `--snapshot`. See [Guest init](guest-init.md#guest-config-over-vsock) for the format.

## Stopping VMs

```sh
kubevmctl stop vm1
kubevmctl stop vm1 vm2 vm3
```

Each stopped VM prints `uid=<uid>`. Its disks and configuration are kept, so you can start it again later.

## Restarting stopped VMs

Start a stopped VM with its UID and no boot options:

```sh
kubevmctl start vm1 --detach
```

kube-vm cold-boots it with its saved configuration and existing disks. Provisioned files, disk sizes, SSH keys, guest configuration, network cards and idle settings are kept. Memory and CPU state are not; use [checkpoints](lifecycle.md) for that.

kube-vm keeps a record of every VM in `/var/lib/kube-vm/vms/.instances/`. These records survive daemon restarts and host reboots. After a reboot, VMs are listed as `stopped` and stay stopped until you start them.

> [!NOTE]
> Passing boot options to `start` with an existing UID replaces the VM's configuration. Use this when you deliberately want to change it.

In the web UI, stopped VMs have a **Start** button. The API equivalent is `POST /api/v1/vms/start` with only `{"uid": "vm1"}`.

## Deleting VMs

```sh
kubevmctl delete vm1
kubevmctl rm vm2 vm3
```

`delete` (aliases `remove` and `rm`) removes stopped VMs, their inventory records and their managed overlays. It does not ask for confirmation. Base images, raw disks, snapshots and templates are kept. Stop a VM before deleting it.

See [Storage](storage.md#deleting-vms-and-overlays) for exactly what is removed.

## Templates and the catalogue

A template is a saved start configuration. The catalogue holds your templates, saved configurations and recent launches, and is shared with the web UI. It is stored in `saved-configs.json` in the VM directory.

### Save a template

`template save` takes the same boot, disk, network and guest flags as `start`:

```sh
kubevmctl template save ubuntu \
  --base-disk ubuntu.img --disk-size 10G \
  --mem 2048 --cpu 2 --nat
```

You'll see `saved template ubuntu id=<id>`.

### Start from a template

```sh
kubevmctl template start ubuntu --detach
kubevmctl template start ubuntu --count 3 --uid web --detach
```

With `--count 3`, kube-vm starts `web-0`, `web-1` and `web-2`, each with its own overlay. Without `--uid`, the template name is used as the prefix.

| Flag | Purpose |
|---|---|
| `-c`, `--count` | Number of VMs to start (default `1`) |
| `-u`, `--uid` | UID for one VM, or the prefix when `--count` is more than 1 |
| `-d`, `--detach` | Return without attaching a console |
| `--memory-balancing`, `--memory-min` | Override the template's memory balancing for this launch |
| `--nested-virtualization` | Enable nested virtualisation for this launch |
| `--guest-config FILE` | Replace the template's guest configuration; each VM gets a unique hostname |

### Manage templates

```sh
kubevmctl template list
kubevmctl template promote my-recent-config
kubevmctl template delete ubuntu
```

`template list` shows every catalogue entry with a TYPE of `saved`, `template`, `recent` or `global`. `promote` turns a saved or recent configuration into a template.

## Nested virtualisation

`--nested-virtualization` lets the guest use Intel VMX or AMD SVM to run its own VMs:

```sh
kubevmctl start vm1 --detach --base-disk ubuntu.img --nested-virtualization
```

The host CPU and KVM must already support nested virtualisation; kube-vm does not turn it on for the host. If KVM does not offer VMX or SVM, the VM fails to start.

> [!IMPORTANT]
> VMs with nested virtualisation cannot be checkpointed or restored, because kube-vm cannot capture the nested CPU state.

## Faster disks with io_uring

`--io-uring-block` uses Linux io_uring for raw, file-backed disks. It is off by default and falls back to normal I/O when unavailable. CoW overlays are not affected. See [Storage](storage.md#faster-raw-disks-with-io_uring).

## Memory balancing

With `--memory-balancing`, kube-vm uses the virtio balloon to take unused memory back from the guest and give it out again when needed:

```sh
kubevmctl start vm1 --detach --base-disk ubuntu.img \
  --mem 2048 --memory-balancing --memory-min 1024
```

The guest never drops below `--memory-min`, which defaults to half of `--mem`. The guest needs a virtio balloon driver. `kubevmctl examine` shows the balloon's target and actual sizes. See [Lifecycle](lifecycle.md) for details.

## Next steps

- [Storage](storage.md)
- [Growing disks](growing-disks.md)
- [Networking](networking.md)
- [Provisioning](provisioning.md)
- [Lifecycle](lifecycle.md)
- [CLI reference](cli-reference.md)
