# Quick start

This guide takes you from a fresh Linux host to a running VM in five steps. It uses the install script, the kernel and ramdisk that ship with kube-vm, and a disk built from a Docker image.

**At a glance**

| Step | What you do | Time |
| --- | --- | --- |
| 1 | Check the host | 1 minute |
| 2 | Install kube-vm | 2 minutes |
| 3 | Open the web UI | 1 minute |
| 4 | Build a disk from a Docker image | 1–2 minutes |
| 5 | Start, use and remove a VM | 2 minutes |

## Before you begin

You need:

- A Linux x86-64 host with hardware virtualisation and `/dev/kvm` (a bare-metal machine, or a cloud VM with nested virtualisation).
- `root` access, through `sudo`.
- systemd.
- Docker, which kube-vm-builder uses to turn images into disks.
- `curl` and `jq`.

## Step 1: Check the host

Confirm that KVM is available and Docker is running:

```sh
ls -l /dev/kvm
sudo docker info --format '{{.ServerVersion}}'
```

If `/dev/kvm` is missing, see [Troubleshooting](troubleshooting.md#host-and-kvm).

## Step 2: Install kube-vm

Run the install script:

```sh
curl -fsSL https://github.com/kube-vm-project/installer/releases/latest/download/install.sh | sudo bash
```

The script installs the binaries, the systemd units, a guest kernel and three ramdisks. It also creates a configuration file and starts the services.

Check that the services are running:

```sh
systemctl status kube-vm.target kube-vm.service kube-vm-builder.service
```

> [!TIP]
> You can install from a `.deb` or `.rpm` package instead. See [Installation](installation.md#install-with-a-package).

## Step 3: Open the web UI

1. Read the web access token from the configuration file:

   ```sh
   sudo jq -r .kube_vm.web_token /etc/kube-vm/config.json
   ```

2. Open <https://127.0.0.1:9090> in a browser on the host.
3. Accept the certificate warning. The installer created a self-signed certificate for `localhost`.
4. Paste the token into **Access token** and choose **Sign in**.

You see the **Dashboard**. It is empty until you start a VM. For a tour, see [Web UI](web-ui.md).

> [!NOTE]
> The web UI listens only on `127.0.0.1`. To reach it from another machine, use an SSH tunnel, for example `ssh -L 9090:127.0.0.1:9090 user@host`.

## Step 4: Build a disk from a Docker image

kube-vm-builder exports a Docker image's filesystem into an ext4 disk image. The image must already exist in the host's Docker.

1. Pull a small image:

   ```sh
   sudo docker pull alpine:latest
   ```

2. Build a 1 GiB disk called `alpine.img`:

   ```sh
   sudo kubevmctl build-disk --tag alpine:latest --disk-image alpine.img --disk-size 1G
   ```

The builder publishes the finished disk in `/var/lib/kube-vm/base-disks`. kubevmctl also downloads a copy into `./disks` in your current directory; you can delete it.

Check that the disk is listed:

```sh
sudo kubevmctl base-disk list
```

## Step 5: Start, use and remove a VM

### Find the shipped kernel and ramdisk

```sh
ls /var/lib/kube-vm/kernels /var/lib/kube-vm/ramdisks
```

You should see a kernel such as `linux-7.3.6-amd64` and these ramdisks:

| Ramdisk | Contains |
| --- | --- |
| `initramfs-init.cpio.gz` | `ginit` only |
| `initramfs-busybox.cpio.gz` | `ginit` and BusyBox |
| `initramfs.cpio.gz` | `ginit`, BusyBox and Tetragon |

### Start the VM

```sh
sudo kubevmctl start demo --detach \
  --kernel /var/lib/kube-vm/kernels/linux-7.3.6-amd64 \
  --initrd /var/lib/kube-vm/ramdisks/initramfs-busybox.cpio.gz \
  --base-disk alpine.img \
  --nat \
  --cmdline "console=hvc0 reboot=t newroot=/dev/vda entrypoint=/bin/sh"
```

What the options do:

| Option | Meaning |
| --- | --- |
| `demo` | The VM's UID. |
| `--detach` | Return straight away instead of attaching to the console. |
| `--kernel`, `--initrd` | The guest kernel and ramdisk. Change `7.3.6` if your kernel has a different version. |
| `--base-disk` | The base disk to boot from. kube-vm creates a private copy-on-write overlay for this VM automatically. |
| `--nat` | Give the VM outbound network access through user-space NAT. kube-vm adds `ip=dhcp dhcp=true` to the command line. |
| `--cmdline` | Tells `ginit` to mount `/dev/vda` as the root filesystem (`newroot=`) and run `/bin/sh` in it (`entrypoint=`). |

### Use the VM

```sh
sudo kubevmctl list               # show all VMs
sudo kubevmctl status demo        # state and details of one VM
sudo kubevmctl console demo       # attach to the console; press Ctrl+] to detach
sudo kubevmctl init-logs demo     # messages from ginit, useful if boot fails
```

You can also open the VM in the web UI: choose **Machines**, then **demo**, then the **Console** tab.

### Stop and delete the VM

```sh
sudo kubevmctl stop demo
sudo kubevmctl delete demo
```

`delete` removes a stopped VM and its overlay. The base disk stays, so you can start more VMs from it.

> [!TIP]
> To start a stopped VM again with its existing disk, run `sudo kubevmctl start demo --detach` with no other options.

## Next steps

- [Web UI](web-ui.md): launch machines from the browser.
- [Configuration](configuration.md): tokens, TLS and directories.
- [Running VMs](running-vms.md): every `kubevmctl start` option.
- [Networking](networking.md): NAT, TAP devices and the [kube-vm-switch](switch.md).
- [Guest config](guest-init.md#guest-config-over-vsock): set hostnames, static addresses and entrypoints.
- [Troubleshooting](troubleshooting.md): what to do if the VM does not boot.
