# Glossary

This page explains the terms used throughout the kube-vm documentation. Terms are in alphabetical order.

| Term | Meaning | Read more |
| --- | --- | --- |
| **Automation** | A saved plan that launches a group of VMs and provisions them, for example a K3s cluster. | [Provisioning](provisioning.md) |
| **Balloon** (virtio-balloon) | A virtual device that lets the host take back memory the guest is not using, and give it back later. kube-vm calls this memory balancing. | [Lifecycle](lifecycle.md) |
| **Base disk** | A read-only ext4 disk image, usually built from a Docker image, that many VMs can share. Kept in `/var/lib/kube-vm/base-disks`. | [Storage](storage.md) |
| **Boot artefact** | A kernel, ramdisk or unified kernel image offered in the launch pickers. | [Web UI](web-ui.md#new-machine) |
| **bzImage** | The standard compressed format of a bootable x86 Linux kernel. | [Building from source](building-from-source.md#build-the-guest-kernel) |
| **Checkpoint** | A complete saved copy of a VM's memory, CPU state, devices and disks, which you can restore later or on another host. | [Lifecycle](lifecycle.md) |
| **CID** (context ID) | The address of a machine on vsock. The host is always CID 2; each guest has its own CID, 3 or higher. | [Guest config](guest-init.md#guest-config-over-vsock) |
| **Control socket** | The Unix socket, `/run/kube-vm/control.sock`, that kubevmctl uses to talk to the daemon. | [Configuration](configuration.md) |
| **CoW** (copy-on-write) | A way of sharing data where changes are written somewhere new, leaving the original untouched. | [Storage](storage.md) |
| **CoW overlay** | A per-VM file that stores only the blocks a VM has changed on top of a base disk. It can be larger than its base. | [Growing disks](growing-disks.md) |
| **Daemon** | The `kube-vm` program running as a background service (`kube-vm.service`). | [Overview](overview.md) |
| **Entrypoint** | The program `ginit` starts inside the guest's root filesystem, such as `/sbin/init`. | [Guest config](guest-init.md#guest-config-over-vsock) |
| **ginit** | The small init program in kube-vm-init ramdisks. It sets up devices and networking, mounts the root disk and starts the entrypoint. | [Overview](overview.md#how-it-fits-together) |
| **Guest** | The operating system running inside a VM. | |
| **Guest config** | A JSON document kube-vm sends to `ginit` over vsock at boot, setting the hostname, network, DNS and entrypoint. | [Guest config](guest-init.md#guest-config-over-vsock) |
| **Host** | The physical (or cloud) Linux machine that runs kube-vm. | |
| **initramfs** (ramdisk, initrd) | A small compressed filesystem loaded into memory at boot. kube-vm's ramdisks contain `ginit`. | [Installation](installation.md#what-gets-installed) |
| **io_uring** | A fast Linux interface for asynchronous I/O, which kube-vm can use for disks. | [Storage](storage.md) |
| **KVM** | Kernel-based Virtual Machine: the part of Linux that uses the CPU's virtualisation features. kube-vm opens it through `/dev/kvm`. | [Troubleshooting](troubleshooting.md#host-and-kvm) |
| **Library** | The web UI's collection of saved launch configurations and templates. | [Web UI](web-ui.md#library) |
| **Memory encryption at rest** | Encryption of VM memory written to disk by pause-to-disk and checkpoints. On by default. | [Lifecycle](lifecycle.md) |
| **MMIO** (memory-mapped I/O) | A way for the guest to reach devices by reading and writing special memory addresses. kube-vm's virtio devices use it. | |
| **NAT** (network address translation) | A network mode where kube-vm gives the guest a private address and shares the host's connection with it. | [Networking](networking.md) |
| **Nested virtualisation** | Letting a guest run its own VMs. Checkpoints are not supported when it is on. | [Lifecycle](lifecycle.md) |
| **Overlay** | See *CoW overlay*. | |
| **Pause to disk** | Pausing a VM and writing its memory to disk to free host RAM. | [Lifecycle](lifecycle.md) |
| **PCR** (platform configuration register) | A TPM register that records measurements of what has run, used to prove a system's state. | [TPM](tpm.md) |
| **Receipt** | The installer's record of installed files, `/var/lib/kube-vm-installer/receipt`. | [Installation](installation.md#the-receipt-file) |
| **Shirudo** | An experimental hardened guest kernel and runtime built by kube-vm-init. Not shipped by the installer. | [Shirudo](shirudo.md) |
| **Signing key** | The Ed25519 key pair in `/etc/kube-vm/keys` used to sign images built by kube-vm-builder. | [Configuration](configuration.md#image-signing-keys) |
| **TAP** | A virtual network interface on the host that carries a VM's network traffic. | [Networking](networking.md) |
| **TCX** | The Linux 6.6+ way of attaching eBPF programs to network interfaces. kube-vm-switch needs it. | [kube-vm-switch](switch.md) |
| **Template** | A named, saved launch configuration that can start one or many VMs. | [Web UI](web-ui.md#library) |
| **Tetragon** | An eBPF-based security tool included in the full `initramfs.cpio.gz` ramdisk. | [Installation](installation.md#what-gets-installed) |
| **Token** | A secret string that grants access to the web UI and API (web token) or the builder API (builder token). | [Configuration](configuration.md#tokens) |
| **UID** | The unique name of a VM, such as `web-01`. | [Overview](overview.md#key-concepts) |
| **UKI** (unified kernel image) | A single file that bundles a kernel, ramdisk and command line. kube-vm boots it directly. | [Web UI](web-ui.md#new-machine) |
| **Uplink** | The physical Ethernet interface that kube-vm-switch connects VMs to. | [kube-vm-switch](switch.md) |
| **vhost-net** | A Linux kernel feature that speeds up TAP networking by handling packets in the kernel. | [Networking](networking.md) |
| **virtio** | A standard family of simple virtual devices (disk, network, console and others) designed for VMs. | |
| **VM** (virtual machine, machine) | A guest computer run by kube-vm. | [Overview](overview.md) |
| **vsock** | A socket-based channel between the host and a guest that needs no network. kube-vm uses it for guest config, init logs and socket forwarding. | [Guest config](guest-init.md#guest-config-over-vsock) |
| **vTPM** (virtual TPM) | A software Trusted Platform Module inside the guest, provided by kube-vm-init. | [TPM](tpm.md) |
| **Wake on network** | Resuming a paused VM automatically when network traffic arrives for it. | [Lifecycle](lifecycle.md) |

## See also

- [Overview](overview.md)
- [Troubleshooting](troubleshooting.md)
