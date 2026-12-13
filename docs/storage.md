# Storage

This page explains the kinds of disk you can give a kube-vm VM, and how copy-on-write (CoW) disks keep a shared base image unchanged. It also covers base disks, where overlays live, inspecting changes and cleaning up.

At a glance:

- Each disk appears in the guest as a virtio block device: `/dev/vda`, `/dev/vdb` and so on, in the order you attach them.
- A CoW disk pairs a read-only **base** image with a private, writable **overlay** for each VM.
- `--base-disk NAME` picks an image from `/var/lib/kube-vm/base-disks` and creates the overlay for you.
- `kubevmctl disk inspect` shows exactly what a VM changed compared with its base.
- CoW disks can grow beyond their base. See [Growing disks](growing-disks.md).

## Disk types

| Type | How to attach | Writable? | Notes |
|---|---|---|---|
| Raw file | `--block /path/disk.img` | Yes | Writes change the file in place. Append `:ro` for read-only. |
| Base disk + automatic overlay | `--base-disk NAME` | Yes (overlay) | The usual choice. kube-vm creates the overlay. |
| Explicit CoW pair | `--cow-block BASE=OVERLAY` | Yes (overlay) | You choose the overlay path. Repeatable. |
| Automatic CoW for raw files | `--block /path/disk.img --auto-cow` | Yes (overlay) | Protects writable local `--block` images with managed overlays. |
| Memory disk | `--block mem:BYTES` | Yes | Lives in RAM. Lost when the VM stops. |
| Remote image | `--block https://host/disk.img` | No | HTTP and HTTPS images are always read-only. |
| ISO image | `--iso PATH_OR_URL` | No | Attached as a read-only block device. |

`--block` accepts a local path, a `file://` URL, an `http://` or `https://` URL, or `mem:<bytes>`. You can repeat `--block` and `--cow-block` to attach several disks.

### Block specification reference

Internally every disk is a block specification. You can pass these forms to `--block` directly:

| Specification | Meaning |
|---|---|
| `/path/disk.img` or `file:///path/disk.img` | Local raw file |
| `/path/disk.img:ro` | Local raw file, read-only |
| `mem:1073741824` | 1 GiB RAM disk |
| `https://example.com/disk.img` | Remote image, read-only |
| `cow:/path/base.img?overlay=/path/vm.overlay` | CoW pair (what `--cow-block BASE=OVERLAY` produces) |
| `cow:/path/base.img?overlay=/path/vm.overlay&size=10G` | CoW pair that the guest sees as at least 10 GiB |

### Raw disks

A raw disk is a plain file that the guest reads and writes directly.

```sh
kubevmctl start vm1 --detach --kernel /var/lib/kube-vm/kernels/bzImage --block /images/data.img
```

> [!WARNING]
> Never attach the same writable raw file to two running VMs. Use CoW overlays instead.

### Base disks with automatic overlays

Put a raw ext4 image in `/var/lib/kube-vm/base-disks` (the builder does this for you; see [Images](images.md)). Then start a VM from it by name:

```sh
kubevmctl start vm1 --detach --base-disk ubuntu.img
```

kube-vm opens the base read-only and creates a private overlay for `vm1`. The guest sees one ordinary disk at `/dev/vda`. If you also pass `--block` disks, the base disk is attached after them.

The name must refer to a file in the base disk directory. An absolute path outside it is rejected with `base disk "..." must live under /var/lib/kube-vm/base-disks`.

### Explicit CoW pairs

Choose the overlay path yourself with `--cow-block`:

```sh
kubevmctl start worker-a --detach --kernel /var/lib/kube-vm/kernels/bzImage \
  --cmdline "console=hvc0 root=/dev/vda rw" \
  --cow-block /srv/disks/base.img=/srv/disks/worker-a.overlay
```

If the overlay does not exist, kube-vm creates it. If it does exist, the VM carries on from the changes already stored in it.

### Automatic CoW for raw files

`--auto-cow` wraps every writable local `--block` image in a managed overlay. The original file is no longer changed.

```sh
kubevmctl start vm1 --detach --kernel /var/lib/kube-vm/kernels/bzImage --block /images/root.img --auto-cow
```

Read-only (`:ro`), memory, HTTP and explicit `--cow-block` disks are left as they are. `--auto-cow` needs `--base-disk` or a block input and cannot be combined with `--snapshot`.

### ISO images

```sh
kubevmctl start vm1 --detach --kernel /var/lib/kube-vm/kernels/bzImage --iso /srv/iso/install.iso
```

The ISO is attached as a read-only block device after the other disks.

## How copy-on-write works

kube-vm uses its own simple CoW format, not qcow2. The idea is that the base never changes and each VM writes only to its own overlay.

<!-- diagram: cow -->

1. The disk is divided into 4 KiB **clusters**.
2. When the guest reads a cluster that it has never written, kube-vm reads it from the base.
3. When the guest writes, kube-vm reads the whole cluster, applies the change and **appends** the complete cluster to the end of the overlay. The overlay is an append-only log.
4. An in-memory **index** records where the latest copy of each changed cluster lives. Later reads of that cluster come from the overlay.

When kube-vm opens an existing overlay, it scans the log to rebuild the index. The overlay starts with a small header that records a format marker (`kubevm-cow-v1`), the format version, the cluster size and the size of the base.

Things worth knowing:

- **Overlays only grow.** Writing the same cluster twice appends two copies. Deleting files in the guest does not shrink the overlay.
- **Small writes cost a whole cluster.** A 10-byte write still appends 4 KiB.
- **The base must never change.** The overlay records the base size and refuses to open if it differs (`cow storage base size mismatch`). Editing a base in place corrupts every VM built on it.
- **Overlays are not encrypted.** Earlier versions of changed data stay in the log until the overlay is deleted.

> [!CAUTION]
> Keep a base and its overlays together. Do not edit the base, share one writable overlay between running VMs, or run an ext4 checker on the overlay file itself.

### CoW format versions

| Version | When it is used | Readable by |
|---|---|---|
| 1 | Every new overlay | All kube-vm releases |
| 2 | Written the first time the disk is grown beyond its current size | Only releases that support disk growth |

Version 2 adds a resize record to the log. Older kube-vm releases fail with `cow storage version 2 unsupported`, so upgrade every daemon that may open a grown overlay. See [Growing disks](growing-disks.md#compatibility).

## Base disks

The base disk directory is `/var/lib/kube-vm/base-disks` by default. You can change it with the daemon's `--image-dir` flag, the shared configuration or the `KUBE_VM_BASE_DISK_DIR` environment variable.

List what is available:

```sh
kubevmctl base-disk list
```

Signing sidecars (`.manifest` and `.sig`) are hidden from the list. If the directory is empty, you'll see `no base disks found`.

The web UI shows the same list in its **Base disk** picker. The API equivalent is `GET /api/v1/disks/base`.

## Where overlays live

| Disk | Overlay location |
|---|---|
| `--base-disk NAME` | `/var/lib/kube-vm/vms/<uid>/NAME` |
| `--auto-cow` on a `--block` file | `/var/lib/kube-vm/vms/<uid>/`, named with the block index and a hash of the base path |
| `--cow-block BASE=OVERLAY` | Wherever you said |

The VM directory can be changed with the daemon's `--vm-dir` flag or `KUBE_VM_VM_DIR`. Overlays created by `--auto-cow` use file mode `0600`, and the VM directories it creates use `0700`.

Starting a VM again with the **same UID** reuses its overlay, so its changes are kept. Use a new UID, or delete the VM first, to start from a clean base.

## Sharing a base between VMs

Many VMs can use one base at the same time, because each one writes only to its own overlay:

```sh
kubevmctl start web-1 --detach --base-disk ubuntu.img
kubevmctl start web-2 --detach --base-disk ubuntu.img
kubevmctl start web-3 --detach --base-disk ubuntu.img
```

Templates make this quicker. `kubevmctl template start NAME --count 3` starts three VMs, each with a private overlay. See [Running VMs](running-vms.md#templates-and-the-catalogue).

## Inspecting what changed

`kubevmctl disk inspect` compares an overlay with its base. It reports which clusters were written and which ext4 files were added, changed or removed, with metadata and content hashes. It is useful for audits and forensics.

Inspect a daemon-managed VM by UID. The VM must be stopped or paused, and must stay that way during the inspection:

```sh
kubevmctl disk inspect --uid vm1
```

Or inspect offline copies directly:

```sh
kubevmctl disk inspect --base base.img --overlay vm.overlay
```

| Flag | Default | Purpose |
|---|---|---|
| `--uid` | | Find the base and overlay from a daemon-managed VM (unique prefixes work) |
| `--base` | | Exact original raw base image |
| `--overlay` | | The overlay to inspect |
| `--disk` | `-1` | Zero-based block index, needed with `--uid` when the VM has several CoW disks |
| `--json` | `false` | Print a structured report |
| `--blocks` | `false` | Include every touched cluster and its record history |
| `--blocks-only` | `false` | Skip filesystem analysis; works with any guest filesystem |
| `--max-files` | `1000000` | Maximum inventory entries per filesystem |

Use `--blocks-only` for filesystems other than ext4. Use it too if the filesystem has features the inspector cannot read, such as `meta_bg` after a large resize.

The inspector does not mount images, replay journals or recover deleted files. Only inspect images you trust.

## Faster raw disks with io_uring

`--io-uring-block` asks kube-vm to use Linux io_uring for raw, file-backed disks. It is off by default and is experimental.

```sh
kubevmctl start vm1 --detach --kernel /var/lib/kube-vm/kernels/bzImage \
  --block /var/lib/kube-vm/guest.img \
  --io-uring-block --io-uring-queue-depth 32
```

- `--io-uring-queue-depth` accepts 1 to 256. `0` means the default of 32.
- CoW overlays, memory disks and HTTP disks keep their normal implementation.
- If the host does not support io_uring, kube-vm quietly falls back to synchronous I/O.
- It is a launch choice, not saved in checkpoints. Ask for it again when restoring.

## Deleting VMs and overlays

`kubevmctl delete` removes stopped VMs and their managed overlays:

```sh
kubevmctl delete vm1 vm2
```

| Deleted | Kept |
|---|---|
| The VM's inventory record | Base images |
| Overlays directly inside `/var/lib/kube-vm/vms/<uid>/` | Raw `--block` disks |
| The `<uid>/` directory, if it is then empty | Overlays outside the VM directory |
| | Snapshots, templates and unrecognised files |

Running, paused, starting or stopping VMs cannot be deleted. Stop them first. Overlays that another registered VM also uses are refused.

> [!WARNING]
> Deletion is permanent and does not ask for confirmation. Run `disk inspect` or copy the overlay first if you might need it.

## See also

- [Growing disks](growing-disks.md)
- [Images](images.md)
- [Provisioning](provisioning.md)
- [Running VMs](running-vms.md)
- [CLI reference](cli-reference.md#disk)
