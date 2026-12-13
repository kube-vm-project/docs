# Installation

This guide explains every way to install, upgrade and remove kube-vm. You can install it from a `.deb` or `.rpm` package, or with the install script, which works on any x86-64 Linux distribution.

**At a glance**

| Task | Command |
| --- | --- |
| Install with a package (Debian, Ubuntu) | `sudo apt install ./kube-vm-linux-amd64.deb` |
| Install with a package (Fedora, RHEL) | `sudo dnf install ./kube-vm-linux-amd64.rpm` |
| Install with the script | `curl -fsSL https://github.com/kube-vm-project/installer/releases/latest/download/install.sh \| sudo bash` |
| Upgrade (script) | `sudo bash /usr/local/share/kube-vm-installer/install.sh --upgrade` |
| Uninstall (script) | `sudo bash /usr/local/share/kube-vm-installer/install.sh --uninstall` |

## Requirements

| Requirement | Why it is needed | Checked by the script |
| --- | --- | --- |
| Linux on x86-64 (amd64) | kube-vm only supports this platform. | Yes, fails if not met |
| `root` access | Services, units and data directories belong to `root`. | Yes, fails if not met |
| Hardware virtualisation and `/dev/kvm` | kube-vm uses KVM to run VMs. | Warns only |
| systemd | The services are systemd units. Without systemd you must start them yourself. | Warns only |
| Docker Engine | kube-vm-builder uses Docker to turn images into disks. | Warns only |
| Linux 6.6 or newer | Needed only for kube-vm-switch. | Warns only |
| `curl` | Downloads releases. Not needed with `--bundle`. | Yes, fails if not met |
| `tar`, `sha256sum`, `install`, `mktemp`, `sed` | Used by the script. | Yes, fails if not met |

## Choose an installation method

| | Packages (`.deb` / `.rpm`) | Install script |
| --- | --- | --- |
| Best for | Servers managed with `apt` or `dnf` | Any x86-64 Linux distribution |
| Upgrades | Through your package manager | `install.sh --upgrade` |
| Removal | `apt remove` / `dnf remove` | `install.sh --uninstall` |
| Programs installed in | `/usr/bin` | `/usr/local/bin` (or your `--prefix`) |
| Units installed in | `/usr/lib/systemd/system` | `/etc/systemd/system` (or your `--systemd-dir`) |
| Custom locations | No | Yes |
| Offline install | Copy the package file across | `--bundle` |

> [!WARNING]
> Pick **one** method and keep to it. The packages refuse to install over a script installation, and the script refuses to touch a package installation. To switch, first remove kube-vm with the method you used to install it.

## Install with a package

Every release publishes `kube-vm-linux-amd64.deb` and `kube-vm-linux-amd64.rpm`, each with a `.sha256` checksum file.

### Install

On Debian or Ubuntu:

```sh
curl -fsSLO https://github.com/kube-vm-project/installer/releases/latest/download/kube-vm-linux-amd64.deb
sudo apt install ./kube-vm-linux-amd64.deb
```

On Fedora and the RHEL family:

```sh
curl -fsSLO https://github.com/kube-vm-project/installer/releases/latest/download/kube-vm-linux-amd64.rpm
sudo dnf install ./kube-vm-linux-amd64.rpm
```

To check the download first, fetch the matching `.sha256` file and run `sha256sum --check`.

### What the package does

On a **first install** the package:

1. Installs the programs, the BPF object, the systemd units, the guest kernel and the ramdisks.
2. Runs `kube-vm config init` if `/etc/kube-vm/config.json` does not exist. If that fails, it prints a warning and carries on.
3. Enables `kube-vm.service`, `kube-vm-builder.service` and `kube-vm.target`, then starts `kube-vm.target`. If the start fails, it tells you to check `journalctl -u kube-vm`.
4. Prints a reminder about turning on kube-vm-switch.

On an **upgrade** it restarts only the services that are already running (`systemctl try-restart`).

### Install without starting services

Set `KUBE_VM_NO_START=1` to skip all service changes, including enabling, starting and restarting:

```sh
sudo KUBE_VM_NO_START=1 apt install ./kube-vm-linux-amd64.deb
```

### Upgrade

Download the new package and install it over the old one:

```sh
sudo apt install ./kube-vm-linux-amd64.deb      # Debian or Ubuntu
sudo dnf upgrade ./kube-vm-linux-amd64.rpm      # Fedora and RHEL family
```

### Remove or purge

```sh
sudo apt remove kube-vm      # Debian or Ubuntu
sudo dnf remove kube-vm      # Fedora and RHEL family
```

Removing stops and disables all kube-vm units. Your configuration and data are kept.

To also delete `/etc/kube-vm`, `/etc/kube-vm-switch.conf` and `/var/lib/kube-vm`, including all VM disks:

- On Debian or Ubuntu, run `sudo apt purge kube-vm`.
- On Fedora and the RHEL family, `dnf` has no purge, so delete those paths yourself.

> [!CAUTION]
> Purging deletes every VM disk, base disk, checkpoint and signing key. It cannot be undone.

### Package version numbers

| Release tag | Package version |
| --- | --- |
| `v1.2.3` | `1.2.3` |
| `v1.2.3-rc.1` | `1.2.3~rc.1` |
| Development build | `0.0.0~dev.<commit>.<run>` |

## Install with the script

### One-line install

```sh
curl -fsSL https://github.com/kube-vm-project/installer/releases/latest/download/install.sh | sudo bash
```

To pass options through a pipe, use `bash -s --`:

```sh
curl -fsSL https://github.com/kube-vm-project/installer/releases/latest/download/install.sh | sudo bash -s -- --no-start
```

If you prefer to read the script first, download it and run it:

```sh
curl -fsSLO https://github.com/kube-vm-project/installer/releases/latest/download/install.sh
less install.sh
sudo bash install.sh
```

### What the script does

<!-- diagram: install-script -->

1. **Checks the host.** It must be Linux on x86-64, you must be `root`, and no kube-vm package may be installed. It warns, but carries on, if `/dev/kvm` or Docker is missing or the kernel is older than 6.6.
2. **Downloads the bundle.** It fetches `kube-vm-installer-linux-amd64.tar.gz` and its `.sha256` file over HTTPS (TLS 1.2 or newer, with three retries).
3. **Verifies checksums.** It checks the bundle against its `.sha256` file, unpacks it, then checks every file against the `SHA256SUMS` list inside.
4. **Compares versions.** With `--upgrade`, it stops if the version is already installed and refuses to downgrade unless you add `--force`.
5. **Installs the files.** Each file is written to a temporary name and then moved into place, so a running service never sees a half-written file.
6. **Adjusts the units** if you chose a prefix other than `/usr/local`, so they point at the right programs.
7. **Creates a configuration** by running `kube-vm config init`, but only if `/etc/kube-vm/config.json` does not exist. An existing configuration is never replaced.
8. **Installs guest assets.** It creates the data directory with its `kernels` and `ramdisks` folders (mode `0700`) and copies in the guest kernel and ramdisks.
9. **Writes a receipt.** It removes files that the new release no longer ships, then records every installed file in `/var/lib/kube-vm-installer/receipt`.
10. **Starts the services.** On a fresh install it enables `kube-vm.service`, `kube-vm-builder.service` and `kube-vm.target` and restarts `kube-vm.target`. On a reinstall or upgrade it restarts only services that are already running.
11. **Prints next steps**, including a reminder to set up kube-vm-switch if `/etc/kube-vm-switch.conf` does not exist.

The script keeps a copy of itself at `/usr/local/share/kube-vm-installer/install.sh` (under your `--prefix`), so you can upgrade and uninstall later without downloading it again.

### Script options

| Option | What it does |
| --- | --- |
| `--version TAG` | Install a particular release, for example `v0.1.0`. The default is the latest release. |
| `--upgrade` | Upgrade an existing installation. Does nothing if that version is already installed, and refuses to downgrade. Fails if kube-vm is not installed. |
| `--force` | With `--upgrade`, reinstall the same version or allow a downgrade. |
| `--uninstall` | Stop and remove kube-vm. Configuration and data are kept. |
| `--purge` | With `--uninstall`, also delete `/etc/kube-vm`, `/etc/kube-vm-switch.conf` and the data directory. Using it without `--uninstall` is an error. |
| `--bundle FILE` | Install from a downloaded bundle instead of downloading one. `FILE.sha256` is checked if it exists. |
| `--repo OWNER/REPO` | Download releases from another GitHub repository, for example a fork. You can also set `KUBE_VM_INSTALLER_REPO`. |
| `--prefix DIR` | Install programs under `DIR` instead of `/usr/local`. |
| `--data-dir DIR` | Keep kube-vm data in `DIR` instead of `/var/lib/kube-vm`. |
| `--systemd-dir DIR` | Install the systemd units into `DIR` instead of `/etc/systemd/system`. |
| `--no-config` | Do not create a configuration file. |
| `--no-start` | Do not enable, start or restart any services. |
| `--no-guest-assets` | Do not install the guest kernel and ramdisks. |
| `--guest-assets` | Install the guest kernel and ramdisks again after an earlier `--no-guest-assets`. |
| `--root DIR` | Install beneath `DIR` instead of `/`. For packaging and tests only. Implies `--no-config` and `--no-start`, and does not need `root`. |
| `-h`, `--help` | Show the help text. |

Rules for paths:

- They must be absolute.
- They must not contain `..` or be `/`.
- They may only contain letters, digits and `. _ / + -`.

### Install a particular version

```sh
curl -fsSLO https://github.com/kube-vm-project/installer/releases/latest/download/install.sh
sudo bash install.sh --version v0.1.0
```

### Install without internet access

1. On a machine with internet access, download the bundle and its checksum, for example with the GitHub CLI:

   ```sh
   gh release download -R kube-vm-project/installer \
     -p 'kube-vm-installer-linux-amd64.tar.gz*' -p install.sh
   ```

2. Copy `install.sh`, `kube-vm-installer-linux-amd64.tar.gz` and `kube-vm-installer-linux-amd64.tar.gz.sha256` to the server.
3. Run the script with `--bundle`:

   ```sh
   sudo bash install.sh --bundle kube-vm-installer-linux-amd64.tar.gz
   ```

> [!IMPORTANT]
> Keep the `.sha256` file next to the bundle. Without it the script prints a warning and skips the outer checksum check. The checksums inside the bundle are always checked.

### Install to custom locations

```sh
sudo bash install.sh --prefix /opt/kube-vm --data-dir /srv/kube-vm --systemd-dir /etc/systemd/system
```

- With a custom `--prefix`, the script rewrites the units so they start the programs from `DIR/bin` and tells `kube-vm-switchd` where to find its BPF object.
- With a custom `--data-dir`, the script passes it to `kube-vm config init`, so the configuration points at the new location.
- The receipt remembers your choices. Upgrades and uninstalls reuse them, so you do not need to repeat them.

> [!NOTE]
> The configuration file is always `/etc/kube-vm/config.json`, and the copy of the script is under your prefix, for example `/opt/kube-vm/share/kube-vm-installer/install.sh`.

### Upgrade

```sh
sudo bash /usr/local/share/kube-vm-installer/install.sh --upgrade
```

Or, without the local copy:

```sh
curl -fsSL https://github.com/kube-vm-project/installer/releases/latest/download/install.sh | sudo bash -s -- --upgrade
```

How upgrades behave:

| Situation | What happens |
| --- | --- |
| Same version already installed | Nothing, unless you add `--force`. |
| Older version requested | Refused with "refusing to downgrade", unless you add `--force`. |
| Newer version | Files are replaced, and files the new release no longer ships (such as an old kernel) are removed. |
| Services | Running services are restarted; disabled services stay disabled. |
| Settings | `--prefix`, `--data-dir`, `--systemd-dir` and the guest-assets choice are read from the receipt. |
| Configuration | Never replaced. |

Add `--version TAG` to upgrade to a particular release. Running the script **without** `--upgrade` also upgrades, but it always reinstalls, even when the version has not changed.

### Uninstall and purge

| Command | Removes | Keeps |
| --- | --- | --- |
| `install.sh --uninstall` | Programs, units, BPF object, script copy, guest kernel and ramdisks, receipt | `/etc/kube-vm`, `/etc/kube-vm-switch.conf`, the data directory |
| `install.sh --uninstall --purge` | All of the above, plus `/etc/kube-vm`, `/etc/kube-vm-switch.conf` and the data directory | Nothing |

```sh
sudo bash /usr/local/share/kube-vm-installer/install.sh --uninstall
sudo bash /usr/local/share/kube-vm-installer/install.sh --uninstall --purge
```

Uninstalling stops and disables every unit first, removes the files listed in the receipt and any empty folders, then reloads systemd. If there is no receipt (for example after an install by an older installer), the script removes a fixed list of known files instead.

> [!CAUTION]
> `--purge` deletes every VM disk, base disk, checkpoint, token and signing key.

### The receipt file

The script records what it installed in `/var/lib/kube-vm-installer/receipt`. It is a plain text file:

| Line | Meaning |
| --- | --- |
| `VERSION=` | The installed release |
| `PREFIX=` | The `--prefix` used |
| `DATA_DIR=` | The `--data-dir` used |
| `SYSTEMD_DIR=` | The `--systemd-dir` used |
| `GUEST_ASSETS=` | `1` if guest assets were installed, otherwise `0` |
| `FILE=` | One line per installed file |

The script reads this file as data and never runs it. Do not edit it by hand.

## What gets installed

| What | Package | Script (default) |
| --- | --- | --- |
| `kube-vm`, `kubevmctl`, `kube-vm-builder`, `kube-vm-switchd`, `kube-vm-switchctl` | `/usr/bin` | `/usr/local/bin` |
| BPF object `switch.bpf.o` | `/usr/lib/kube-vm-switch/` | `/usr/local/lib/kube-vm-switch/` |
| Units `kube-vm.service`, `kube-vm-builder.service`, `kube-vm-switch.service`, `kube-vm.target` | `/usr/lib/systemd/system` | `/etc/systemd/system` |
| Guest kernel `linux-<version>-amd64` | `/var/lib/kube-vm/kernels/` | `/var/lib/kube-vm/kernels/` |
| Ramdisks `initramfs-init.cpio.gz`, `initramfs-busybox.cpio.gz`, `initramfs.cpio.gz` | `/var/lib/kube-vm/ramdisks/` | `/var/lib/kube-vm/ramdisks/` |
| Configuration, TLS files and signing keys | `/etc/kube-vm/` | `/etc/kube-vm/` |
| Copy of the install script | Not installed | `/usr/local/share/kube-vm-installer/install.sh` |
| Receipt | Not used | `/var/lib/kube-vm-installer/receipt` |

The three ramdisks all contain `ginit`, the kube-vm-init program:

| Ramdisk | Contents |
| --- | --- |
| `initramfs-init.cpio.gz` | `ginit` only |
| `initramfs-busybox.cpio.gz` | `ginit` and BusyBox |
| `initramfs.cpio.gz` | `ginit`, BusyBox and Tetragon |

## Check the installation

1. Check that the services are running:

   ```sh
   systemctl status kube-vm.target kube-vm.service kube-vm-builder.service
   ```

2. Check that kubevmctl can reach the daemon. An empty list is fine:

   ```sh
   sudo kubevmctl list
   ```

3. Read the web access token:

   ```sh
   sudo jq -r .kube_vm.web_token /etc/kube-vm/config.json
   ```

4. Open <https://127.0.0.1:9090> and sign in with the token. The certificate is self-signed; see [Configuration](configuration.md#tls-certificates) for how to trust it.

## Turn on kube-vm-switch

kube-vm-switch is installed but **not** started, because it needs to know which network interface to use as its uplink.

1. Set the uplink interface:

   ```sh
   echo 'UPLINK=eth0' | sudo tee /etc/kube-vm-switch.conf   # replace eth0 with your interface
   ```

   The uplink must be an Ethernet interface that is already up and is not part of a bridge.

2. Start the switch:

   ```sh
   sudo systemctl enable --now kube-vm-switch.service
   ```

3. Tell kube-vm where the switch socket is. Add this line to the `kube_vm` section of `/etc/kube-vm/config.json`:

   ```json
   "switch_socket": "/run/kube-vm-switch/control.sock"
   ```

4. Restart kube-vm:

   ```sh
   sudo systemctl restart kube-vm.service
   ```

> [!WARNING]
> kube-vm-switch needs Linux 6.6 or newer and is not yet production-validated. Read [kube-vm-switch](switch.md) before using it on a production network.

## Troubleshooting the installation

| Message | Cause | Fix |
| --- | --- | --- |
| `run as root (for example: sudo bash install.sh), or use --root to stage` | You ran the script without `root`. | Run it with `sudo`. |
| `kube-vm is installed from a .deb/.rpm package; ...` | A package is already installed. | Upgrade with your package manager, or remove the package first. |
| The package refuses to install and mentions `install.sh --uninstall` | kube-vm was installed with the script. | Run `sudo bash /usr/local/share/kube-vm-installer/install.sh --uninstall`, then install the package. |
| `kube-vm requires an x86_64 (amd64) server` | The host is not x86-64. | Use an x86-64 host. |
| `curl is required to download releases (or use --bundle)` | `curl` is missing. | Install `curl`, or use `--bundle`. |
| `bundle checksum mismatch` or `bundle contents failed checksum verification` | The download is corrupt or incomplete. | Download the bundle again. |
| `refusing to downgrade kube-vm from X to Y (use --force)` | `--upgrade` with an older version. | Add `--force` if you really want the older version. |
| `kube-vm is not installed in ...; run without --upgrade to install it` | `--upgrade` on a host without kube-vm. | Run without `--upgrade`. |
| `--purge requires --uninstall` | `--purge` used on its own. | Add `--uninstall`. |
| `... must be an absolute path`, `... contains unsupported characters` | A path option is invalid. | Use a plain absolute path. |
| Warning: `/dev/kvm not found` | Virtualisation is off or the `kvm` module is not loaded. | See [Troubleshooting](troubleshooting.md#host-and-kvm). |
| Warning: `systemd not detected` | The host does not use systemd. | Start `kube-vm` and `kube-vm-builder` yourself. |
| `kube-vm.target` fails to start | Usually a configuration or KVM problem. | Run `journalctl -u kube-vm -u kube-vm-builder -b`. |

For more help, see [Troubleshooting](troubleshooting.md).

## Next steps

- [Quick start](quick-start.md): run your first VM.
- [Configuration](configuration.md): tokens, TLS and directories.
- [Building from source](building-from-source.md): build kube-vm and the installer yourself.
