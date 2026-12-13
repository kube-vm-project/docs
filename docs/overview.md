# kube-vm overview

kube-vm is a small virtual machine manager for Linux hosts with KVM. It boots Linux guests directly from a kernel and ramdisk, and you control them from a command-line tool, a web UI or an HTTP API.

**At a glance**

| | |
| --- | --- |
| Host | Linux on x86-64 (amd64) with `/dev/kvm` |
| Guests | Linux, booted directly (kernel + initramfs, or a unified kernel image) |
| Written in | Go |
| Interfaces | `kubevmctl` CLI, web UI, authenticated HTTP API |
| Install | `.deb` / `.rpm` packages or an install script (see [Installation](installation.md)) |

## Who kube-vm is for

kube-vm suits people who want lightweight, disposable or long-lived VMs without a full virtualisation stack. Typical users include:

- **Developers** who want a clean Linux machine in seconds, built from a Docker image.
- **Platform teams** who run small fleets of VMs, for example Kubernetes nodes, on a single host.
- **Anyone running AI coding agents** who wants each agent sealed inside its own VM with limited network access.

## How it fits together

kube-vm is made up of several small programs. The daemon runs the VMs; everything else either talks to it or prepares things for it.

<!-- diagram: architecture -->

| Component | What it does | Runs as |
| --- | --- | --- |
| **kube-vm** | The daemon. It creates and runs VMs using KVM, serves the web UI and API, and keeps the VM inventory. It can also run a single VM directly, without a daemon. | `kube-vm.service` |
| **kubevmctl** | The command-line client. It starts, stops, inspects and connects to VMs through the daemon's Unix socket. | A command you run |
| **Web UI** | A browser interface served by the daemon on `https://127.0.0.1:9090` by default. | Part of `kube-vm` |
| **kube-vm-builder** | A separate, privileged service that turns Docker images into ext4 disk images (base disks) and can sign them. | `kube-vm-builder.service` |
| [**kube-vm-switch**](switch.md) | An optional layer-2 network switch built on eBPF. It lets VMs talk to each other and to your physical network. | `kube-vm-switch.service` (off by default) |
| **kube-vm-init** | The guest side: a Linux kernel and initramfs files containing `ginit`, a small init program that mounts the guest's disk, sets up networking and starts its real init. | Inside each VM |

All of the host services are grouped under `kube-vm.target`, so one `systemctl` command starts or stops them together.

## Key concepts

| Concept | What it means |
| --- | --- |
| **VM** (machine) | One running or stopped guest. The web UI calls VMs "machines". |
| **UID** | The unique name of a VM, for example `web-01`. You pass it to most `kubevmctl` commands. If you do not choose one, kube-vm makes one up. |
| **Base disk** | A read-only ext4 disk image that many VMs can share, usually built from a Docker image. Stored in `/var/lib/kube-vm/base-disks`. |
| **CoW overlay** | A per-VM copy-on-write file that records only the blocks a VM changes. The base disk is never modified. Overlays can be larger than their base disk. |
| **Template** | A saved launch configuration in the library. You can start one or many VMs from it. |
| **Checkpoint** | A complete saved copy of a VM: memory, CPU state and disks. You can restore it later or on another compatible host. |
| **Guest config** | A JSON document that kube-vm hands to the guest over vsock at boot. It sets the hostname, network addresses, DNS and the program to start. |
| **Boot artefacts** | The kernels, ramdisks and unified kernel images that the daemon offers in its pickers. They live in `/var/lib/kube-vm/kernels`, `ramdisks` and `unified-kernels`. |

See the [Glossary](glossary.md) for more terms.

## Feature highlights

| Feature | Summary | Read more |
| --- | --- | --- |
| Fast direct boot | Choose a kernel, ramdisk, CPUs, memory and kernel command line. | [Quick start](quick-start.md) |
| Disks from Docker images | Build a bootable ext4 disk from any Docker image with kube-vm-builder. | [Building images](images.md) |
| Copy-on-write storage | Share one base disk between many VMs; each VM writes to its own overlay. | [Storage](storage.md) |
| Growing disks | Give a VM a disk larger than its base, or grow it later, even while it runs. | [Growing disks](growing-disks.md) |
| Networking | User-space NAT with DHCP, TAP devices, vhost-net and the kube-vm-switch. | [Networking](networking.md) |
| Guest configuration | Typed hostname, addresses, DNS and entrypoint delivered over vsock. | [Guest config](guest-init.md#guest-config-over-vsock) |
| Pause and checkpoints | Pause in memory or to disk, wake on network traffic, save and restore full checkpoints. | [Lifecycle](lifecycle.md) |
| Memory encryption at rest | Memory written to disk is encrypted by default. | [Lifecycle](lifecycle.md) |
| Provisioning and automation | Inject files and SSH access, and launch groups of VMs from automations. | [Provisioning](provisioning.md) |
| Agentic VMs | Run coding agents in VMs with a key vault, an egress allowlist and an audit trail. | [Agentic VMs](agentic-vms.md) |
| Web UI | Launch, watch and manage machines from your browser. | [Web UI](web-ui.md) |

## What kube-vm is not

- It is **not** a Kubernetes add-on, despite the name. It runs on a plain Linux host.
- It does **not** run Windows or other non-Linux guests in normal use. Firmware and ISO boot exist but are experimental.
- It does **not** support Arm or other non-x86-64 hosts.

## Next steps

- [Quick start](quick-start.md): run your first VM in about five steps.
- [Installation](installation.md): every installation option in detail.
- [Configuration](configuration.md): the configuration file, tokens and TLS.
- [How it works](how-it-works.md): the internals, from boot to virtio devices.
- [Use cases](use-cases.md): examples of what people build with kube-vm.
