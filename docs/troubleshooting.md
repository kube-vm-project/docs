# Troubleshooting

This guide lists common problems with kube-vm, what causes them and how to fix them. Each section is a table of symptoms; start with the one that matches what you see.

**At a glance**

| Area | Jump to |
| --- | --- |
| Installing | [Installation problems](#installation-problems) |
| KVM and the host | [Host and KVM](#host-and-kvm) |
| Services and configuration | [Services and configuration](#services-and-configuration) |
| kubevmctl | [kubevmctl](#kubevmctl) |
| Browser and API | [Web UI and API](#web-ui-and-api) |
| Building disks | [Image builder](#image-builder) |
| Booting guests | [VMs that do not boot](#vms-that-do-not-boot) |
| Disks | [Growing disks](#growing-disks) |
| Pause and checkpoints | [Checkpoints](#checkpoints) |
| Networking | [Networking and the switch](#networking-and-the-switch) |
| Logs | [Collect logs](#collect-logs) |

## Installation problems

See [Troubleshooting the installation](installation.md#troubleshooting-the-installation) for every installer message. The most common are:

| Symptom | Cause | Fix |
| --- | --- | --- |
| `run as root ...` | The script was run without `root`. | Use `sudo bash install.sh`. |
| `kube-vm is installed from a .deb/.rpm package` | You are mixing install methods. | Use your package manager, or remove the package first. |
| `bundle checksum mismatch` | Corrupt or incomplete download. | Download the bundle and its `.sha256` file again. |
| `refusing to downgrade` | `--upgrade` with an older version. | Add `--force` if you mean it. |

## Host and KVM

| Symptom | Cause | Fix |
| --- | --- | --- |
| Installer warns `/dev/kvm not found`; VMs fail with `vmm: KVM is not available` | Hardware virtualisation is off, the `kvm` modules are not loaded, or the host is a VM without nested virtualisation. | Turn on VT-x or AMD-V in the firmware. Load the module with `sudo modprobe kvm_intel` or `sudo modprobe kvm_amd`. On a cloud VM, choose an instance type with nested virtualisation. |
| `vmm: incompatible KVM` | The host's KVM lacks a feature kube-vm needs. | Use a newer host kernel. |
| `kube-vm requires an x86_64 (amd64) server` | The host is Arm or 32-bit. | Use an x86-64 host. |

Check KVM quickly:

```sh
ls -l /dev/kvm
lsmod | grep kvm
grep -Ec '(vmx|svm)' /proc/cpuinfo    # more than 0 means the CPU supports it
```

## Services and configuration

| Symptom | Cause | Fix |
| --- | --- | --- |
| `configuration must be a regular operator/root-owned 0600 file` | `config.json` has the wrong owner or mode. | `sudo chown root:root /etc/kube-vm/config.json && sudo chmod 0600 /etc/kube-vm/config.json` |
| `configuration ancestors must be operator/root-owned and not group/world writable` | A parent folder, such as `/etc/kube-vm`, is writable by others. | `sudo chmod 0700 /etc/kube-vm` and check the owner of each parent folder. |
| `configuration must be one JSON object with known fields` | A typing mistake, an unknown field or broken JSON. | Check the file with `sudo jq . /etc/kube-vm/config.json`. Compare it with [Configuration](configuration.md#example-configuration). |
| `configuration already exists or cannot be inspected` | You ran `config init` but a configuration exists. | Keep it, or use `config reset --force`. |
| `signing identity already exists or cannot be inspected` | `config init` found existing signing keys. | Keep them, or use `config reset --force`, which keeps them. |
| `reset requires --force (stop services first)` | `config reset` without `--force`. | Stop the services, then run `sudo kube-vm config reset --force`. |
| `kube-vm.target` fails to start after install | Usually a configuration or KVM problem. | See [Collect logs](#collect-logs). |
| The web UI is not listening | `web_port` is `0` or missing, or another program uses the port. | Check `web_port`, then `sudo ss -ltnp 'sport = :9090'`. Change `web_port` if the port is taken. |
| `address already in use` in the log | Another program, or a second kube-vm, uses the port or socket. | Find it with `sudo ss -ltnp` and stop it, or change `web_port` or `builder.http`. |

## kubevmctl

| Symptom | Cause | Fix |
| --- | --- | --- |
| `permission denied` when connecting to the socket | The control socket is in `/run/kube-vm`, which only `root` can open. | Run kubevmctl with `sudo`. |
| `no such file or directory` for `control.sock` | The daemon is not running. | `sudo systemctl start kube-vm.target`, then check the log. |
| `vm: unknown uid "..."` or `vm: instance is not running` | Wrong UID, or the VM is stopped. | Check with `sudo kubevmctl list`. |
| You cannot leave the console | The detach key is not obvious. | Press **Ctrl+]**. |

## Web UI and API

| Symptom | Cause | Fix |
| --- | --- | --- |
| "That token was rejected by the daemon." | Wrong token, or the token was changed by `config reset`. | Read it again with `sudo jq -r .kube_vm.web_token /etc/kube-vm/config.json`. |
| "Your token was rejected. Sign in again to continue." | The token changed while you were signed in. | Sign in with the new token. |
| API calls return `401` | Missing or wrong token. | Send `Authorization: Bearer <token>`. |
| Browser certificate warning | The generated certificate is self-signed. | Accept it, or [trust the certificate](configuration.md#tls-certificates). |
| `curl: (60) SSL certificate problem` | curl does not trust the self-signed certificate. | Add `--cacert <path from tls_cert>`. |
| Certificate expired | The generated certificate lasts 1 year. | Stop the services, run `sudo kube-vm config reset --force`, start them. This also changes both tokens. |
| `tls: peer doesn't support any of the certificate's signature algorithms` | Old Ed25519 TLS files from an earlier release. | Stop the services, run `sudo kube-vm config reset --force`, start them. |
| **Import key** is unavailable on **Memory keys** | The UI is served over plain HTTP. | Use HTTPS. |
| **Image builder** link is greyed out | The builder is turned off, or you are not signed in. | Set `builder.enabled` to `true`, restart, and sign in. |

## Image builder

| Symptom | Cause | Fix |
| --- | --- | --- |
| Installer warns `docker not found` | Docker Engine is not installed. | Install Docker, then `sudo systemctl restart kube-vm-builder`. |
| `docker create ...` or `docker client` errors | The image is not in the host's Docker, or Docker is not running. | Run `sudo docker pull <image>` first, and check `systemctl status docker`. |
| A Dockerfile with `COPY` fails | Only the Dockerfile's contents are sent; there is no build context. | Build the image with `docker build` yourself, then use `--tag`. |
| The disk is too large | `--disk-size` is above `builder.max_size` (default `64G`). | Use a smaller size, or raise `max_size` and restart the builder. |
| `invalid --disk-image name` | The name contains a path. | Use a plain file name such as `alpine.img`. |

## VMs that do not boot

First look at what the guest said:

```sh
sudo kubevmctl init-logs <uid>       # messages from ginit
sudo kubevmctl console <uid>         # the console; Ctrl+] to detach
```

In the web UI, use the **Init logs** and **Console** tabs.

| Symptom | Cause | Fix |
| --- | --- | --- |
| Kernel panic: unable to mount root | The command line uses `root=` with a disk that the kernel cannot mount, or the disk is not ext4. | With kube-vm-init ramdisks, use `newroot=/dev/vda` instead of `root=`. |
| ginit starts but nothing runs | No entrypoint, or the entrypoint does not exist in the image. | Add `entrypoint=/path/to/program`, or `ginit.entrypoints=/sbin/init,/init,/bin/sh` to try several. |
| The guest drops to a rescue shell | The entrypoint exited. | Check the program, then restart the VM. |
| VM stops with `virtio <device> ... guest driver failed` | The guest kernel could not set up a virtio device. | Use the shipped kernel, or a kernel with that virtio driver built in. |
| "Guest init logs are not enabled" | The VM has no vsock port, so ginit cannot send logs. | Use the console instead, or start the VM with a vsock port. |
| No network inside a NAT guest | The guest is not running DHCP. | With kube-vm-init, NAT adds `ip=dhcp dhcp=true` for you; check `init-logs`. Other inits must run a DHCP client. |
| `guest configuration requires local mode without a snapshot` | `--guest-config` was used with a direct run in server mode, or with `--snapshot`. | Use `kubevmctl start --guest-config` for daemon VMs; do not combine it with a checkpoint. |

## Growing disks

| Symptom | Cause | Fix |
| --- | --- | --- |
| `vm: VM has no writable copy-on-write disk to resize` | Only CoW overlays can grow; this VM has raw disks. | Use `--base-disk` or `--cow-block` for disks you want to grow. |
| `vm: block N is not a writable copy-on-write disk` | The chosen disk is raw or read-only. | Choose a CoW disk with `--disk`. |
| `vm: multiple copy-on-write disks ...; select one with disk` | The VM has several CoW disks. | Add `--disk N`. |
| `vm: instance is starting or stopping; retry shortly` | The VM is changing state. | Wait and try again. |
| `cannot resize a disk while the VM is paused; resume it first` | Paused VMs cannot grow. | Resume the VM first. |
| `vm: overlay "..." is in use by VM "..."` | Another running VM shares the overlay. | Stop the other VM first. |
| Size rejected | Disks can only grow; sizes must be multiples of 512 bytes and at most 1 PiB. | Choose a larger, valid size such as `20G`. |
| The guest still sees the old filesystem size | kube-vm grows the disk, not the filesystem. | kube-vm-init grows an ext4 root at boot. Otherwise run `resize2fs /dev/vda` in the guest. |
| An older kube-vm cannot open a grown overlay | Growing upgrades the overlay to CoW format version 2. | Upgrade every kube-vm that may open the overlay. |

See [Growing disks](growing-disks.md).

## Checkpoints

| Symptom | Cause | Fix |
| --- | --- | --- |
| `checkpoints are not supported with nested virtualization enabled` | Nested virtualisation is on. | Start the VM without nested virtualisation if you need checkpoints. |
| `snapshots with vhost-net or live VSock devices are not supported` | The VM uses vhost-net or vsock. A guest config also attaches a vsock device. | Start the VM without vhost-net, vsock and guest config if you need checkpoints. |
| `vm: guest_config is not supported with snapshot restores` | You passed a guest config when restoring. | Restore without it. |
| Old checkpoint will not resume | Version 1 and 2 checkpoints cannot be resumed safely. | Create a new checkpoint with the current release. |
| Restore fails on another host | Different CPU features or KVM capabilities. | Test target hosts in advance; use similar hardware. |

See [Lifecycle](lifecycle.md).

## Networking and the switch

| Symptom | Cause | Fix |
| --- | --- | --- |
| `-nat and -tap are mutually exclusive` | NAT and TAP cannot be combined on one interface. | Choose one. |
| `--vhost-net` rejected | It needs `--tap`. | Add `--tap`. |
| `attach ... (Linux 6.6+ TCX required)` | kube-vm-switch needs Linux 6.6 or newer. | Upgrade the host kernel. |
| `kube-vm-switch.service` fails to start | `UPLINK` is missing, wrong, down, or part of a bridge. | Check `/etc/kube-vm-switch.conf` and `ip link`. |
| **Switch unavailable** in the web UI | The switch is not running, or `switch_socket` is not set. | See [Installation](installation.md#turn-on-kube-vm-switch). |
| NAT guest gets no lease after a crash | Stale firewall rules from a killed daemon. | See [Networking](networking.md). |

## Collect logs

| Source | Command |
| --- | --- |
| kube-vm daemon | `journalctl -u kube-vm -b` |
| kube-vm-builder | `journalctl -u kube-vm-builder -b` |
| kube-vm-switch | `journalctl -u kube-vm-switch -b` |
| All of them, live | `journalctl -u kube-vm -u kube-vm-builder -u kube-vm-switch -f` |
| Daemon log file | `sudo less /run/kube-vm/kube-vm.log` |
| One guest's boot messages | `sudo kubevmctl init-logs <uid>` |
| VM state | `sudo kubevmctl status <uid>` |

### Turn on debug logging

1. Create a systemd drop-in:

   ```sh
   sudo systemctl edit kube-vm.service
   ```

2. Add these lines, keeping the original command:

   ```ini
   [Service]
   ExecStart=
   ExecStart=/usr/local/bin/kube-vm --config /etc/kube-vm/config.json --server --log-level debug --log-format text
   ```

   With a package install, the path is `/usr/bin/kube-vm`.

3. Restart: `sudo systemctl restart kube-vm.service`.

Remove the drop-in with `sudo systemctl revert kube-vm.service` when you have finished.

> [!CAUTION]
> Logs can contain VM names, paths and addresses. Remove tokens and anything private before you share them.

## See also

- [Installation](installation.md)
- [Configuration](configuration.md)
- [Web UI](web-ui.md)
- [Glossary](glossary.md)
