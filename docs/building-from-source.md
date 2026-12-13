# Building from source

This guide explains how to build each kube-vm component yourself, and how maintainers build and publish the installer. Most people should use the [installer](installation.md) instead.

**At a glance**

| Component | Repository | Build command | Output |
| --- | --- | --- | --- |
| kube-vm and kubevmctl | `kube-vm-project/kube-vm` | `make build` | `bin/kube-vm`, `bin/kubevmctl` |
| kube-vm-builder | `kube-vm-project/kube-vm-builder` | `make build` | `bin/kube-vm-builder` |
| kube-vm-switch | `kube-vm-project/kube-vm-switch` | `make all` | `bin/kube-vm-switchd`, `bin/kube-vm-switchctl`, `build/switch.bpf.o` |
| kube-vm-init (`ginit` only) | `kube-vm-project/kube-vm-init` | `make build` | `ginit` |
| kube-vm-init (ramdisks) | `kube-vm-project/kube-vm-init` | `bash ginit.sh` | Three ramdisks in `./output` |
| kube-vm-init (kernel) | `kube-vm-project/kube-vm-init` | `kernel/build.sh 7.3.6` | A `bzImage` |
| kube-vm-init (all release assets) | `kube-vm-project/kube-vm-init` | `make release-assets` | Seven assets and `SHA256SUMS` in `./output` |

## Requirements

| Tool | Needed for |
| --- | --- |
| Go 1.26 or newer | kube-vm, kubevmctl and kube-vm-builder |
| Go 1.23 or newer, `clang` and Linux UAPI headers (for example `linux-libc-dev`) | kube-vm-switch |
| Docker with Buildx | kube-vm-init ramdisks and release assets |
| `curl`, `tar`, `xz`, `make` and a C toolchain | The guest kernel |
| `make` | Everything |
| A Linux x86-64 host with `/dev/kvm` | Running what you build |

## kube-vm and kubevmctl

```sh
git clone https://github.com/kube-vm-project/kube-vm.git
cd kube-vm
make build
```

### Make targets

| Target | What it does |
| --- | --- |
| `build` (default) | Builds `bin/kube-vm` and `bin/kubevmctl`. |
| `build-vm` | Builds only the daemon, `bin/kube-vm`. |
| `build-client` | Builds only the client, `bin/kubevmctl`. |
| `build-builder` | Builds `bin/kube-vm-builder` from the module version pinned in `go.mod`. |
| `install` | Installs `kube-vm`, `kubevmctl` and `kube-vm-builder` into `$(DESTDIR)$(BINDIR)`. Run `make build build-builder` first. It does **not** install systemd units or create a configuration. |
| `clean` | Removes the build output. |
| `build-disk` | Builds a disk from a Docker image through the running builder (see below). |
| `demo` / `exit-demo` | Starts or stops a `screen` session that runs the installed services with `CONFIG`. |

### Make variables

| Variable | Default | Meaning |
| --- | --- | --- |
| `OUTDIR` | `bin` | Where binaries are written. |
| `PREFIX` | `/usr/local` | Installation prefix. |
| `BINDIR` | `$(PREFIX)/bin` | Where `install` puts the binaries. |
| `DESTDIR` | empty | Staging root for packaging. |
| `LDFLAGS` | empty | Go linker flags, for example `-s -w` to strip binaries. |
| `CONFIG` | `/etc/kube-vm/config.json` | Configuration used by `demo`. |

For a smaller release-style build:

```sh
make build LDFLAGS="-s -w"
```

### Build a disk with make

The `build-disk` target is a shortcut for `kubevmctl build-disk`:

```sh
make build-disk DOCKER_TAG=alpine:latest DISK_IMG=alpine.img DISK_SIZE=1G
```

| Variable | Default | Meaning |
| --- | --- | --- |
| `DOCKER_TAG` | none (required) | The Docker image to convert. |
| `DOCKERFILE` | empty | A Dockerfile to build first. Only its contents are sent, so `COPY` from a build context does not work. |
| `NO_CACHE` | `false` | Build without the Docker cache. |
| `DISK_DIR` | `disks` | Local folder for the downloaded copy. |
| `DISK_IMG` | `kube-vm-disk.img` | File name of the disk. |
| `DISK_SIZE` | `2500M` | Size of the disk. |
| `BUILDER_SOCKET` | from the configuration | The builder's Unix socket. |

### Set up services after a source build

`make install` installs only the programs. To run them as services:

1. Copy the units from `deploy/systemd/` into `/etc/systemd/system/`.
2. Create a configuration with `sudo kube-vm config init`.
3. Run `sudo systemctl daemon-reload` and `sudo systemctl enable --now kube-vm.target`.

See [Configuration](configuration.md) for details. The units expect the programs in `/usr/local/bin`.

## kube-vm-builder

```sh
git clone https://github.com/kube-vm-project/kube-vm-builder.git
cd kube-vm-builder
make build          # bin/kube-vm-builder
sudo make test      # some tests need a root-owned parent folder
sudo make install
```

Run it with the shared configuration:

```sh
sudo kube-vm-builder serve --config /etc/kube-vm/config.json
```

## kube-vm-switch

```sh
git clone https://github.com/kube-vm-project/kube-vm-switch.git
cd kube-vm-switch
make all            # BPF object and both binaries
```

| Target | What it does |
| --- | --- |
| `all` | Builds `build/switch.bpf.o`, `bin/kube-vm-switchd` and `bin/kube-vm-switchctl`. |
| `build` | Builds only the Go binaries. |
| `bpf` | Builds only the BPF object with `clang`. |
| `test` | Runs the unit tests. |
| `check` | Runs the tests and `go vet`. |
| `integration` | Runs integration tests in isolated network namespaces. Needs `root`. |
| `integration-sudo` | Builds as you and runs only the test binary with `sudo`. |
| `install` | Installs the binaries into `$(PREFIX)/bin` and the BPF object into `$(PREFIX)/lib/kube-vm-switch`. |
| `clean` | Removes `bin/` and `build/`. |

The integration tests never touch a real network interface.

## kube-vm-init

kube-vm-init provides the guest kernel and the ramdisks that contain `ginit`.

```sh
git clone https://github.com/kube-vm-project/kube-vm-init.git
cd kube-vm-init
```

### Build ginit only

```sh
make build          # a static ginit binary
```

### Build the three ramdisks

```sh
bash ginit.sh
```

This uses Docker Buildx and writes `initramfs-init.cpio.gz`, `initramfs-busybox.cpio.gz` and `initramfs.cpio.gz` to `./output`. Set `OUTPUT_DIR` to choose another folder.

### Build the guest kernel

```sh
JOBS=8 kernel/build.sh 7.3.6
```

The script downloads the kernel source from kernel.org, applies `kernel/.config` and builds only a `bzImage`. It prints the path of the bootable image when it finishes.

- The configuration is a slim, VM-only one with virtio, vsock, TPM, BPF and common virtual network cards.
- Options that would be modules (`=m`) are left out. If Kconfig would still build one in, the build fails. To include a feature, set it to `=y` in `kernel/.config`.

### Build all release assets

```sh
make shirudo-check            # check Docker and Buildx access
JOBS=8 make release-assets    # build everything in Docker
```

This builds seven assets plus `SHA256SUMS` in `OUTPUT_DIR` (default `./output`):

| Asset | Contents |
| --- | --- |
| `linux-<version>-amd64` | Guest kernel (`bzImage`) |
| `initramfs-init.cpio.gz` | `ginit` only |
| `initramfs-busybox.cpio.gz` | `ginit` and BusyBox |
| `initramfs.cpio.gz` | `ginit`, BusyBox and Tetragon |
| `linux-shirudo-amd64` | Shirudo-patched kernel (experimental) |
| `initramfs-shirudo.cpio.gz` | `ginit`, BusyBox and signed Shirudo bootstrap settings (experimental) |
| `shirudo-runtime.tar.gz` | Matching signed Shirudo runtime (experimental) |

> [!NOTE]
> The full build can take hours and needs tens of GiB of Docker storage. Only Docker with Buildx is needed on the host. The installer ships only the first four assets.

### Turn a Docker image into a disk without the builder

```sh
./image2disk.sh alpine:latest
```

This pulls the image and writes a raw disk that `ginit` can boot. The [builder](images.md) is the supported way to do this on a kube-vm host.

## For maintainers: building the installer

The `kube-vm-project/installer` repository builds every component, packages them and publishes releases.

### Workflows

| Workflow | Trigger | What it does |
| --- | --- | --- |
| CI (`ci.yml`) | Push to `main`, pull requests | Runs ShellCheck on `install.sh`, `scripts/` and `tests/`, then `tests/install_test.sh` and `tests/package_test.sh` (with package installs in Debian and Fedora containers). |
| Build and release (`release.yml`) | A `v*` tag, or a manual run | Builds the components, packages and smoke-tests them, and on tags publishes a GitHub release. |

### Release jobs

| Job | Builds |
| --- | --- |
| kube-vm | `make build LDFLAGS="-s -w"` |
| kube-vm-builder | `make build` |
| kube-vm-switch | `make all`, with `clang` and `linux-libc-dev` installed |
| kube-vm-init | `bash shirudo/build.sh build` (time limit 360 minutes; it can take hours) |
| package | `scripts/package-bundle.sh`, then `scripts/package-native.sh`, then smoke tests of the script and the `.deb` |
| release | Uploads the bundle, `.deb` and `.rpm` (each with a `.sha256` file) and `install.sh` |

Builds that are not from a tag are versioned `dev-<commit>-<run>`.

### Secrets and variables

| Name | Kind | Default | Purpose |
| --- | --- | --- | --- |
| `KUBE_VM_PROJECT_TOKEN` | Secret (required) | none | A fine-grained token with **Contents: read** on `kube-vm`, `kube-vm-builder`, `kube-vm-switch` and `kube-vm-init`. The default `GITHUB_TOKEN` cannot read other private repositories. |
| `KUBE_VM_REF` | Variable | `main` | Git ref of kube-vm to build. |
| `KUBE_VM_BUILDER_REF` | Variable | `main` | Git ref of kube-vm-builder. |
| `KUBE_VM_SWITCH_REF` | Variable | the repository's default branch | Git ref of kube-vm-switch. |
| `KUBE_VM_INIT_REF` | Variable | `main` | Git ref of kube-vm-init. |
| `KERNEL_VERSION` | Variable | `7.3.6` | Guest kernel version. |

Manual runs can override each of these with the `kube_vm_ref`, `kube_vm_builder_ref`, `kube_vm_switch_ref`, `kube_vm_init_ref` and `kernel_version` inputs.

### Publish a release

```sh
git tag v0.1.0 && git push origin v0.1.0
```

### Build the bundle locally

Each component folder holds `bin/`, `systemd/` and, for kube-vm-switch, `lib/`:

```sh
bash scripts/package-bundle.sh --version v0.1.0 \
  --component kube-vm-out --component kube-vm-builder-out --component kube-vm-switch-out \
  --init-assets kube-vm-init/output --out dist
```

| Option | Meaning |
| --- | --- |
| `--version` | Release version written into the bundle. |
| `--component DIR` | A component folder. Repeat for each component. |
| `--init-assets DIR` | Folder with the guest kernel and ramdisks. |
| `--install-script` | The `install.sh` to embed. |
| `--manifest` | A file recording the source refs, embedded as `SOURCES`. |
| `--out` | Output folder. |

### Build the packages locally

The `.deb` and `.rpm` packages are built from the bundle with [nfpm](https://nfpm.goreleaser.com/) (the workflow uses v2.49.2):

```sh
bash scripts/package-native.sh --bundle dist/kube-vm-installer-linux-amd64.tar.gz --out dist
```

| Option | Meaning |
| --- | --- |
| `--bundle` | The bundle to package. |
| `--out` | Output folder. |
| `--formats` | Package formats, default `deb,rpm`. |
| `--nfpm` | Path to the `nfpm` binary. |

The script stages files by running `install.sh --root <staging> --prefix /usr --systemd-dir /usr/lib/systemd/system`, so packages and the script install the same files. The package hooks live in `scripts/packaging/`:

| Hook | What it does |
| --- | --- |
| pre-install | Refuses to install over a script installation. |
| post-install | Creates the configuration if missing, enables and starts services on first install, restarts them on upgrade, and honours `KUBE_VM_NO_START=1`. |
| pre-remove | Stops and disables all units. |
| post-remove | On `purge`, deletes the configuration and data. |

### Run the tests

```sh
bash tests/install_test.sh
bash tests/package_test.sh                          # needs nfpm
KUBE_VM_PACKAGE_E2E=1 bash tests/package_test.sh    # also installs the packages in Debian and Fedora containers
```

## See also

- [Installation](installation.md)
- [Configuration](configuration.md)
- [Building images](images.md)
