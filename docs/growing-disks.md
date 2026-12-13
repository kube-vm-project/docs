# Growing disks

This page explains how to give a VM more disk space, either when you start it or later on. It covers the command line, the web UI, the API and what happens inside the guest.

At a glance:

- Only copy-on-write (CoW) disks can grow. The base image is never changed.
- Grow at start with `--disk-size 10G`, or later with `kubevmctl disk resize vm1 --size 20G`.
- Running VMs see the new size straight away. Stopped VMs see it on their next start.
- Disks only grow. They never shrink.
- kube-vm-init grows an ext4 root filesystem automatically at boot. Otherwise, run `resize2fs` in the guest.

## How it works

Growing a disk has two halves:

1. **The host grows the virtual disk.** kube-vm records the new size in the VM's overlay. The base image stays exactly as it was.
2. **The guest grows its filesystem.** The filesystem must be told to use the new space. kube-vm-init can do this for you at boot, or you can do it by hand.

<!-- diagram: disk-grow -->

The extra space reads as zeros and uses no host storage until the guest writes to it. A 3 GiB base can appear to the guest as a 10 GiB disk without the overlay being anywhere near that size.

## Size syntax

Sizes are a number of bytes, or a number with a suffix. Suffixes are case-insensitive and are always powers of 1024.

| You write | Means | Bytes |
|---|---|---|
| `1073741824` | Plain bytes | 1,073,741,824 |
| `512K`, `512KB`, `512KiB` | 512 × 1024 | 524,288 |
| `10M`, `10MiB` | 10 × 1024² | 10,485,760 |
| `10G`, `10GB`, `10GiB` | 10 × 1024³ | 10,737,418,240 |
| `1.5G` | 1.5 × 1024³ | 1,610,612,736 |
| `2T` | 2 × 1024⁴ | 2,199,023,255,552 |
| `1P` | 1024⁵ (the maximum) | 1,125,899,906,842,624 |

Rules:

- The size must be greater than zero and no more than 1 PiB.
- The final number of bytes must be a whole multiple of 512. Decimals are fine if the result is.
- `10G` and `10GB` both mean 10 GiB, not 10 billion bytes.

## Growing a disk at start

### Command line

Add `--disk-size` to `kubevmctl start`:

```sh
kubevmctl start vm1 --detach --base-disk ubuntu.img --disk-size 10G
```

`--disk-size` applies to:

- the base disk's overlay, when you use `--base-disk`, or
- otherwise the VM's only writable CoW disk. This includes a disk made writable by `--auto-cow`.

```sh
kubevmctl start vm2 --detach --kernel /var/lib/kube-vm/kernels/bzImage \
  --cow-block /images/root.img=/vms/vm2.overlay --disk-size 20G
```

The size is a **minimum**. If the overlay is already larger, for example when you restart an existing UID, it is left alone.

To size one of several CoW disks, add `size=` to its block specification instead:

```sh
kubevmctl start vm3 --detach --kernel /var/lib/kube-vm/kernels/bzImage \
  --block "cow:/images/root.img?overlay=/vms/vm3-root.overlay&size=10G" \
  --block "cow:/images/data.img?overlay=/vms/vm3-data.overlay&size=50G"
```

`--disk-size` cannot be combined with `--snapshot`.

### Templates

Templates remember the size, so every VM started from them gets it:

```sh
kubevmctl template save ubuntu --base-disk ubuntu.img --disk-size 10G
kubevmctl template start ubuntu --count 3 --detach
```

### API

Send `disk_size` in the start request. It accepts a size string or a number of bytes:

```sh
curl -sk -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"uid":"vm1","base_disk":"ubuntu.img","disk_size":"10G"}' \
  https://127.0.0.1:9090/api/v1/vms/start
```

### Web UI

In the **Create a virtual machine** form, fill in **Disk size** under **Storage**, for example `10G`. Leave it empty to keep the base image's size.

## Growing an existing disk

### Command line

```sh
kubevmctl disk resize vm1 --size 20G
```

| Flag | Default | Purpose |
|---|---|---|
| `--size` | | New guest-visible size, for example `20G` (required) |
| `--disk` | `-1` | Zero-based block index. Required if the VM has more than one CoW disk. |
| `--json` | `false` | Print the result as JSON |
| `-u`, `--uid` | | The VM, as an alternative to the positional UID. Unique prefixes work. |

You'll see something like this:

```text
uid=vm1 disk=0 size=21474836480 bytes (was 10737418240)
The guest sees the new capacity now; grow its filesystem inside the guest, e.g. resize2fs /dev/vda
```

For a stopped VM, the second line ends with `on its next start` instead of `now`.

To pick a disk on a VM with several CoW disks, use its index in the block list. Indices start at 0, and `--base-disk` is listed after any `--block` disks. `kubevmctl examine vm1` shows the list as `block[0]`, `block[1]` and so on.

```sh
kubevmctl disk resize --uid vm1 --disk 1 --size 20GiB --json
```

```json
{
  "uid": "vm1",
  "disk": 1,
  "block": "cow:/vms/vm1-data.img?overlay=/vms/vm1-data.overlay",
  "previous_bytes": 10737418240,
  "size_bytes": 21474836480,
  "live": true
}
```

`live` is `true` when a running guest was told about the new size.

### API

Send `POST /api/v1/vms/disk-resize`:

```sh
curl -sk -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"uid":"vm1","size":"20G"}' \
  https://127.0.0.1:9090/api/v1/vms/disk-resize
```

| Field | Type | Required | Meaning |
|---|---|---|---|
| `uid` | string | Yes | The VM's UID |
| `size` | string or number | Yes | New size, for example `"20G"` or `21474836480` |
| `disk` | number | No | Zero-based block index; needed when there are several CoW disks |

Unknown fields are rejected. A successful response looks like this:

```json
{
  "ok": true,
  "uid": "vm1",
  "disk_resize": {
    "uid": "vm1",
    "disk": 0,
    "block": "cow:/var/lib/kube-vm/base-disks/ubuntu.img?overlay=/var/lib/kube-vm/vms/vm1/ubuntu.img",
    "previous_bytes": 10737418240,
    "size_bytes": 21474836480,
    "live": true
  }
}
```

| Status | Meaning |
|---|---|
| `200` | The disk was grown |
| `400` | The request was malformed or the size was invalid |
| `405` | The method was not `POST` |
| `409` | The daemon refused the resize; `error` says why |

### Web UI

Open the VM, go to its **Storage** tab and find the **Grow disk** card. Choose the disk, enter the **New size** and select **Grow disk**. A message confirms the old and new sizes and whether the guest sees the change now or on its next start.

## Live or on next start?

| VM state | What happens |
|---|---|
| Running or idle | Grown **live**. kube-vm sends a virtio-blk configuration-change interrupt and the guest kernel picks up the new size at once. |
| Stopped | The overlay is grown on the host. The guest sees the new size on its **next start**. |
| Paused | Refused. Resume the VM first. |
| Starting or stopping | Refused. Wait a moment and try again. |

## Rules and limits

- Only **writable CoW disks** can grow. Raw `--block` files, read-only disks, memory disks, HTTP disks and ISOs cannot.
- Disks only grow. Asking for a smaller size is refused. Asking for the current size does nothing.
- The new size must be a multiple of 512 bytes and no more than 1 PiB.
- A stopped VM's overlay cannot be grown while another running VM is using it.
- The base image is never modified.

## Growing the filesystem in the guest

kube-vm grows the disk, not the filesystem on it. Something inside the guest has to finish the job.

### Automatic growth with kube-vm-init

If the guest boots with kube-vm-init as its initrd, it grows the root filesystem for you. This happens at every boot, after the root is mounted and before your entrypoint starts.

It works when:

- the root is given by `newroot=` (or `root` in the [guest config](guest-init.md#guest-config-over-vsock)),
- the root filesystem is **ext4**, and
- the device already shows the larger size.

kube-vm-init uses the kernel's ext4 online resize directly, so the guest does not need `resize2fs` installed. It does not resize partitions, extend LVM volumes or shrink anything. If growing fails, the error is logged and boot carries on.

To turn automatic growth off, add this to the kernel command line:

```text
ginit.resize_root=0
```

Or set it in the guest configuration:

```json
{"params": {"ginit.resize_root": "0"}}
```

> [!NOTE]
> A very large expansion can use up ext4's reserved space for growth, so the kernel switches on the `meta_bg` feature. `kubevmctl disk inspect` cannot analyse files on such a filesystem; use `--blocks-only`. Disable automatic growth if you need to keep the original layout.

Automatic growth only happens at boot. After a **live** resize, either reboot the guest or grow the filesystem by hand.

### Growing by hand

Run these commands **inside the guest**.

A whole-disk ext4 filesystem with no partition table (the usual kube-vm layout). This works while it is mounted:

```sh
resize2fs /dev/vda
```

A partitioned disk. Grow the partition first, then the filesystem:

```sh
growpart /dev/vda 1
resize2fs /dev/vda1
```

An XFS filesystem. Pass the mount point:

```sh
xfs_growfs /
```

Check the result with `df -h`.

## Compatibility

- **Overlay format.** An overlay keeps CoW format version 1 until it is first grown. Growing upgrades it to version 2.
- **Older releases.** kube-vm releases without disk growth cannot open a version 2 overlay. They fail with `cow storage version 2 unsupported`. Upgrade every daemon that might open a grown overlay first.
- **Checkpoints.** A checkpoint copies the full logical disk. A 10 GiB disk produces a 10 GiB disk image in the checkpoint, even if most of it was never written.
- **Inspection.** `kubevmctl disk inspect` reports the grown size. Its JSON output also counts `resize_records`.

## Troubleshooting

| Message | Cause | What to do |
|---|---|---|
| `invalid disk size "..."; use bytes or a suffix such as 10G` | The size could not be read | Use a number with an optional `K`, `M`, `G`, `T` or `P` suffix |
| `disk size "..." must be a whole multiple of 512 bytes` | The size does not divide by 512 | Round it, for example to a whole number of `M` |
| `disk size "..." exceeds the ... byte limit` | Larger than 1 PiB | Choose a smaller size |
| `cow storage cannot shrink from X to Y bytes` | The new size is smaller than the current one | Disks only grow; pick a larger size |
| `cannot resize a disk while the VM is paused; resume it first` | The VM is paused | `kubevmctl resume vm1`, then try again |
| `vm: instance is starting or stopping; retry shortly` | The VM is changing state | Wait and retry |
| `vm: instance is still stopping; retry shortly` | Clean-up after stopping has not finished | Wait and retry |
| `vm: another instance is starting; retry when startup completes` | Another VM is starting and its disks are not registered yet | Wait and retry |
| `vm: overlay "..." is in use by VM "..."` | Another VM is using the same overlay | Stop the other VM first |
| `vm: VM has no writable copy-on-write disk to resize` | The VM has only raw, read-only or memory disks | Use `--base-disk`, `--cow-block` or `--auto-cow` next time |
| `vm: multiple copy-on-write disks at block indices 0, 1; select one with disk` | More than one CoW disk | Add `--disk N` (or `"disk": N` in the API) |
| `vm: block 2 is not a writable copy-on-write disk` | The chosen index is not a CoW disk | Check `kubevmctl examine vm1` and pick another index |
| `vm: block index 5 is out of range (VM has 2 blocks)` | The index does not exist | Use an index from `examine` |
| `vm: unknown uid "..."` | No VM with that UID | Check `kubevmctl list` |
| `vm: block N grew to X bytes, but the guest was not notified (it will see the new size after a restart)` | The disk grew but the live notification failed | Restart the VM to see the new size |
| `disk_size requires a base disk or exactly one writable copy-on-write block (found N)` | `--disk-size` at start could not pick a disk | Use `--base-disk`, a single CoW disk, or `size=` in each block specification |
| `vm: disk_size is not supported with snapshot restores` | `disk_size` was sent with a snapshot | Restore first, then use `disk resize` |
| `disk resizing is not supported by this daemon; upgrade kube-vm` | The daemon is too old | Upgrade kube-vm |
| `daemon did not report the resized disk; upgrade kube-vm` | The daemon is too old for this kubevmctl | Upgrade kube-vm |

## See also

- [Storage](storage.md)
- [Guest init](guest-init.md#root-file-system-auto-grow)
- [Running VMs](running-vms.md)
- [CLI reference](cli-reference.md#disk-resize)
