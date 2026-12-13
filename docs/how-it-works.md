# How it works

This page explains what happens inside kube-vm, in plain language. You do not need any of it to use kube-vm, but it helps when you are debugging or curious.

At a glance:

- kube-vm is a small virtual machine monitor that uses Linux **KVM**.
- It boots a Linux kernel directly, without a BIOS or bootloader.
- Guests see a handful of **virtio-mmio** devices: disks, network cards, a console, vsock and, optionally, a memory balloon.
- Disks can be **copy-on-write** overlays on top of shared, read-only base disks.
- A running VM can be saved to a **checkpoint** and restored later.

## KVM basics

KVM is the part of the Linux kernel that lets an ordinary program run a virtual machine using the CPU's hardware virtualisation (Intel VT-x or AMD-V).

kube-vm uses KVM like this:

1. It opens `/dev/kvm` and creates a VM.
2. It allocates the guest's RAM as ordinary memory in its own process and tells KVM where it is.
3. It creates one virtual CPU (vCPU) per `--cpu`, each running in its own thread.
4. Each vCPU runs guest code at full speed until the guest touches something kube-vm must handle, such as a device register. KVM then **exits** to kube-vm.
5. kube-vm handles the exit, for example by reading a disk block, and lets the vCPU carry on.

Because devices are emulated in kube-vm's own process, the code paths are short and easy to follow.

## Boot process

kube-vm normally boots a Linux `bzImage` directly. There is no firmware and no bootloader. kube-vm plays the role of the bootloader itself.

<!-- diagram: boot -->

kube-vm lays out guest memory like this before the first instruction runs:

| Guest address | Contents |
| --- | --- |
| `0x1000` | Global descriptor table (GDT) |
| `0x2000`–`0x4000` | Page tables |
| `0x10000` | **Zero page**: the Linux boot parameters, including the memory map |
| `0x20000` | **Kernel command line** (must end below `0xf0000`) |
| `0xf0000` | MP table, which describes the CPUs |
| `0x100000` (1 MiB) | **Kernel** (the protected-mode part of the bzImage) |
| Top of low RAM | **initrd**, page aligned |

Then:

1. kube-vm sets up the page tables so the first 1 GiB of memory is mapped one-to-one, using 2 MiB pages.
2. It puts the vCPU straight into 64-bit long mode.
3. It points the instruction pointer at the kernel's 64-bit entry, `0x100000 + 0x200`, with the `RSI` register pointing at the zero page.
4. The kernel starts, reads the zero page and command line, unpacks the initrd and runs kube-vm-init.

### Memory map

The zero page includes an E820 memory map that tells the kernel where RAM is:

| Range | Use |
| --- | --- |
| Below 640 KiB | RAM |
| 640 KiB to 1 MiB | Not listed (legacy PC area) |
| 1 MiB up to `0xd0000000` | RAM |
| `0xd0000000` to 4 GiB | Hole for device registers (MMIO) |
| Above 4 GiB | The rest of the RAM, for large VMs |

### Command line

The default command line is `console=hvc0 root=/dev/vda reboot=t`. With `--serial-console`, the console becomes `ttyS0`.

kube-vm adds a `virtio_mmio.device=...` entry to the front of the command line for every device, for example `virtio_mmio.device=0x1000@0xd0000000:5`. This tells the kernel where each device is, since there is no PCI bus to discover them.

## virtio-mmio devices

**virtio** is the standard way for a guest to talk to fast, paravirtual devices. kube-vm uses the **MMIO** transport: each device is a small block of registers at a fixed memory address.

| Property | Value |
| --- | --- |
| First device | `0xd0000000` |
| Window per device | 4 KiB, one after the other |
| Interrupts | Start at IRQ 5 and count up, skipping IRQ 8 (used by the real-time clock) |
| Virtqueue format | Packed rings only |
| Required features | virtio 1.0 (modern), packed rings, indirect descriptors, event index |

The guest kernel must support packed virtqueues. Recent kernels, including the kube-vm kernel, do.

### Devices

| Device | virtio ID | When it appears |
| --- | --- | --- |
| Block | 2 | One per `--block`, `--cow-block` or base disk |
| Network | 1 | One per NAT or TAP card. Uses queue 0 for receive and queue 1 for send. |
| Console | 3 | When kube-vm attaches a console (the guest's `hvc0`) |
| vsock | 19 | With `--vsock` or a guest config |
| Memory balloon | 5 | Only when memory balancing is turned on |

kube-vm also emulates an 8250 serial port (for `--serial-console`) and a real-time clock. There is no virtio random-number device.

### How a request flows

<!-- diagram: virtio -->

Here is what happens when the guest reads a disk block:

1. The guest driver writes a request into a **descriptor** in the shared virtqueue: which sector, and where in guest memory to put the data.
2. It writes to the device's **notify** register. That write causes a KVM exit.
3. kube-vm reads the descriptor directly from guest memory.
4. It performs the read on the host file and copies the data into the guest buffer.
5. It marks the descriptor as used and raises the device's interrupt.
6. The guest driver sees the completed request and wakes up whoever was waiting.

The same pattern works for every device. A network card sends with queue 1 and receives with queue 0, and the console and vsock work the same way.

## Copy-on-write disks

A copy-on-write (CoW) disk lets many VMs share one read-only **base disk**. Each VM gets a small **overlay** file that holds only the parts it has changed.

<!-- diagram: cow -->

- The disk is split into **clusters**, 4 KiB by default.
- The overlay is an append-only log of changed clusters, with an index kept in memory.
- **Reads** use the overlay if the cluster has changed, and the base disk otherwise.
- **Writes** append the new cluster to the overlay. A partial write reads the old cluster, merges in the new bytes and appends the whole cluster.
- The base disk is never written.

There are two overlay formats. Version 1 has a fixed size; version 2 can be resized, which is what [growing a disk](growing-disks.md) uses.

## Checkpoints

A checkpoint saves a running VM's complete state to disk so you can restore it later.

<!-- diagram: checkpoint -->

To capture a checkpoint, kube-vm:

1. Pauses every vCPU.
2. Stops new disk and network I/O.
3. Saves the CPU registers, RAM, interrupt and timer state, the serial port, and each virtio device's registers and queue positions.
4. Saves the disks into a sibling directory, with a SHA-256 hash for each.

| Property | Value |
| --- | --- |
| Format | gob-encoded, gzip-compressed, magic `kube-vm-snapshot-v1`, version 3 |
| Encryption | AES-256-GCM when a memory key is active |
| Disk files | Stored next to the state file, checked by SHA-256 on restore |
| Restore copies | Working copies named `.kube-vm-restore-*` |

Commands:

| Task | Command |
| --- | --- |
| Save | `kubevmctl save --uid web --path /var/lib/kube-vm/ckpt/web` |
| Inspect | `kubevmctl snapshot inspect /var/lib/kube-vm/ckpt/web` |
| Start a new VM from it | `kubevmctl start --snapshot /var/lib/kube-vm/ckpt/web` |
| Restore into a VM | `kubevmctl restore --uid web --path /var/lib/kube-vm/ckpt/web` |

Checkpoints are **not** supported for VMs with:

- a vsock device (this includes every VM with a guest config)
- vhost-net
- nested virtualisation
- sensitive injected files, unless encryption is on

Pausing to disk is different from a checkpoint and works with vsock.

## See also

- [Networking](networking.md)
- [Guest init](guest-init.md)
- [Growing disks](growing-disks.md)
- [Building from source](building-from-source.md)
