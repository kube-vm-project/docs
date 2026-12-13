# Images

This page shows how to turn a Docker image into a disk that a kube-vm VM can boot, and how to sign and verify those disks. The work is done by kube-vm-builder, a separate service.

At a glance:

- `kubevmctl build-disk --tag IMAGE` asks kube-vm-builder to build a raw ext4 disk from a Docker image or Dockerfile.
- Finished disks are published to `/var/lib/kube-vm/base-disks`, ready for `--base-disk`, and a copy is downloaded to `./disks`.
- Disks can be signed with an Ed25519 key. Signatures sit beside the disk as `.manifest` and `.sig` files.
- The builder has its own web UI at `http://127.0.0.1:9091`, also linked from the kube-vm web UI as **Image builder**.
- The disk holds a root filesystem only. The VM still needs a kernel and an init process.

## How the pipeline works

A Docker image is a handy recipe for a root filesystem. kube-vm-builder flattens it into a plain ext4 disk; no container ever runs.

<!-- diagram: image-pipeline -->

1. **Build (optional).** If you supply a Dockerfile, the builder builds it with BuildKit and tags the result.
2. **Export.** It creates a stopped container from the image and exports its filesystem as a tar stream.
3. **Create the disk.** It makes a sparse file of the size you asked for, formats it as ext4 and loop-mounts it.
4. **Fill it.** It extracts the tar stream into the disk.
5. **Finish.** It syncs, unmounts and checks the disk with `e2fsck`, then signs it if asked.
6. **Publish.** It moves the disk (and any signature files) into the base disk directory.

The disk is a whole-disk ext4 filesystem with no partition table. The first disk is therefore `/dev/vda`, not `/dev/vda1`.

## The builder service

kube-vm-builder runs as its own service, with the privileges it needs to use Docker and loop devices. The kube-vm daemon and kubevmctl never build images themselves.

| Setting | Default |
|---|---|
| systemd unit | `kube-vm-builder.service` (runs `kube-vm-builder serve --config /etc/kube-vm/config.json`) |
| Unix socket | `/run/kube-vm-builder/builder.sock` (mode `0600`) |
| Web UI and API | `http://127.0.0.1:9091` |
| Output directory | `/var/lib/kube-vm/base-disks` |
| Workspace | `/var/lib/kube-vm/builder` when set up by `kube-vm config init` |
| Largest disk | `64G` (change with `--max-size`, 16M to 1T) |

The builder needs Docker Engine on the host. It refuses to start a TCP listener without a token of at least 32 characters, even on localhost. Listening on anything other than loopback also requires HTTPS.

> [!WARNING]
> Anyone who can use the builder can run arbitrary build commands on the host. Treat builder token holders and socket users as host administrators.

## Building a disk

### From a Dockerfile

```sh
kubevmctl build-disk --tag myimage:latest \
  --dockerfile ./Dockerfile \
  --disk-image myimage.img --disk-size 4G
```

Build output streams to your terminal. When it finishes, you'll see:

```text
Downloaded disks/myimage.img
```

The disk is now in `/var/lib/kube-vm/base-disks/myimage.img`, and a copy is in `./disks/`. Start a VM from it:

```sh
kubevmctl start vm1 --detach --nat \
  --kernel /var/lib/kube-vm/kernels/bzImage \
  --base-disk myimage.img
```

### From an existing image

Leave out `--dockerfile` to export an image that Docker already has:

```sh
kubevmctl build-disk --tag ubuntu:24.04 --disk-image ubuntu.img
```

### Read the Dockerfile from standard input

```sh
kubevmctl build-disk --tag myimage:latest --dockerfile - --disk-image myimage.img < Dockerfile
```

### build-disk options

| Flag | Default | Purpose |
|---|---|---|
| `-t`, `--tag` | | Docker image tag to export, or to give the built image (required) |
| `-f`, `--dockerfile` | | Dockerfile path, or `-` for standard input |
| `--no-cache` | `false` | Build without Docker's layer cache |
| `--disk-image` | `kube-vm-disk.img` | File name for the disk (no directories) |
| `--disk-size` | `2500M` | Size of the ext4 disk |
| `--disk-dir` | `disks` | Local directory to download the disk into |
| `--sign` | `false` | Sign the disk with the builder's key |

### Things to know about Dockerfiles

- **Only the Dockerfile is sent.** There is no build context, so `COPY` and `ADD` of local files do not work. `RUN` commands and `ADD` from a URL do.
- **BuildKit is used**, so multi-line `RUN` heredocs work.
- **Names are protected.** The builder will not overwrite an existing disk. To rebuild one, tick **Replace existing disk image and its signing sidecars** in the builder UI, or send `"replace": true` in the API.
- **`CMD` and `ENTRYPOINT` are ignored.** The kernel starts `/sbin/init` or whatever `init=` says. Install an init system (such as systemd) in the image, or boot with [kube-vm-init](guest-init.md).
- **Drivers must be available.** Without an initrd, the kernel needs virtio and ext4 built in.

## Signing and verification

Signing records a hash of the whole disk and signs it with an Ed25519 private key. It lets you check later that a disk is exactly what the builder produced.

### Keys

`kube-vm config init` creates the builder's signing key pair:

| File | Contents |
|---|---|
| `/etc/kube-vm/keys/image.key` | Private key (hex), only readable by its owner |
| `/etc/kube-vm/keys/image.pub` | Public key (hex) |

Private keys never leave the builder. They are not sent through the API or shown in the browser. If no key is configured yet, create one through the service:

```sh
kubevmctl image keygen
```

This prints the public key. It only works once.

### Signature files

A signed disk has two extra files beside it:

| File | Contents |
|---|---|
| `NAME.manifest` | 60 bytes: a format marker, version 1, the disk's length and its SHA-256 hash |
| `NAME.sig` | 64-byte Ed25519 signature of the manifest |

The hash covers the entire logical disk, including empty sparse regions. `kubevmctl base-disk list` hides these files.

### Sign a disk

Sign when you build:

```sh
kubevmctl build-disk --tag myimage:latest --dockerfile ./Dockerfile \
  --disk-image myimage.img --sign
```

Or sign a disk built earlier in the same builder session, then download its signature files:

```sh
kubevmctl image sign myimage.img
kubevmctl image download myimage.img.manifest
kubevmctl image download myimage.img.sig
```

After the builder restarts, it can only sign or download disks it has built since.

### Verify a disk

Check a disk offline against a public key you trust:

```sh
kube-vm-builder local-image verify /var/lib/kube-vm/base-disks/myimage.img \
  --public-key /etc/kube-vm/keys/image.pub
```

`local-image` also has `keygen` and `sign` for working fully offline, without the service.

> [!IMPORTANT]
> The kube-vm daemon does not check signatures when it starts a VM. Run `local-image verify` yourself if you need that guarantee.

## The builder web UI

Open `http://127.0.0.1:9091`, or select **Image builder** in the kube-vm web UI (served at `/builder/`). Paste or write a Dockerfile, choose a tag, disk name and size, and optionally tick signing. Build output streams live, and you can download the disk and signature files when it finishes.

For large disks, use `kubevmctl image download` instead of the browser. The browser holds the whole download in memory.

## The builder API

The same API is served on the Unix socket and on port 9091. TCP requests need `Authorization: Bearer $TOKEN`.

| Request | Purpose |
|---|---|
| `POST /api/operate` | Run an action: `build`, `sign` or `keygen` |
| `GET /api/artifacts/NAME` | Download a disk or one of its signature files |

A build request looks like this:

```json
{"action": "build", "name": "guest.img", "tag": "guest:latest", "size": "2500M",
 "dockerfile": "FROM ubuntu:24.04\n", "sign": true}
```

The response is a stream of JSON lines: `log` events, then exactly one `result` or `error`. Always check that final event, not just the HTTP status. Requests are limited to 1 MiB and operations time out after 30 minutes.

The kube-vm web API forwards `/api/v1/builder/` to the builder, so you can reach it through port 9090 as well.

## Base disks

Published disks appear in the base disk catalogue straight away:

```sh
kubevmctl base-disk list
```

Use them with `--base-disk NAME`. Each VM gets a private overlay, so the disk itself never changes. See [Storage](storage.md#base-disks).

## Next steps

- [Storage](storage.md)
- [Running VMs](running-vms.md)
- [Provisioning](provisioning.md)
- [Guest init](guest-init.md)
- [CLI reference](cli-reference.md#build-disk)
