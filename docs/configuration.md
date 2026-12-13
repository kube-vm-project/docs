# Configuration

kube-vm and kube-vm-builder share one protected JSON file, `/etc/kube-vm/config.json`. This guide explains how it is created, what every field does, and how to manage tokens, TLS certificates and signing keys.

**At a glance**

| Item | Location |
| --- | --- |
| Configuration file | `/etc/kube-vm/config.json` (mode `0600`) |
| TLS certificate and key | `/etc/kube-vm/tls-<id>.crt` and `/etc/kube-vm/tls-<id>.key` |
| Image signing keys | `/etc/kube-vm/keys/image.key` and `image.pub` |
| Data directory | `/var/lib/kube-vm` |
| Runtime directories | `/run/kube-vm`, `/run/kube-vm-builder` |
| Web UI | `https://127.0.0.1:9090` |
| Builder HTTP API | `https://127.0.0.1:9091` |

## Create the configuration

The installer and the packages create the configuration for you. To create it yourself, for example after a [source build](building-from-source.md), run:

```sh
sudo kube-vm config init
```

`config init` does all of this in one step:

- Creates the directories listed in [Directory layout](#directory-layout), each with mode `0700`.
- Generates a random web token and a separate random builder token.
- Generates a self-signed TLS certificate and key for `localhost`.
- Generates an Ed25519 key pair for signing images.
- Writes `/etc/kube-vm/config.json` with mode `0600`.

It refuses to run if a configuration or signing keys already exist, so it never overwrites your settings.

### Options

```text
kube-vm config init|reset [--config PATH] [--data-dir PATH] [--runtime-dir PATH] [--memory-key-dir PATH] [--force]
```

| Option | Default | Meaning |
| --- | --- | --- |
| `--config PATH` | `/etc/kube-vm/config.json` | Where to write the configuration. |
| `--data-dir PATH` | `/var/lib/kube-vm` | Where VMs, base disks, checkpoints and builder work go. |
| `--runtime-dir PATH` | `/run/kube-vm` | Where the control socket and log file go. |
| `--memory-key-dir PATH` | not written | Where memory-encryption keys are kept. If not set, kube-vm uses `/var/lib/kube-vm/keys`. |
| `--force` | off | Required by `reset`. |

## Reset tokens and certificates

Use `config reset` to replace both tokens and the TLS certificate, for example if a token leaked or the certificate has expired.

1. Stop the services:

   ```sh
   sudo systemctl stop kube-vm.target
   ```

2. Reset the configuration:

   ```sh
   sudo kube-vm config reset --force
   ```

3. Start the services again:

   ```sh
   sudo systemctl start kube-vm.target
   ```

What `reset` changes and keeps:

| Changed | Kept |
| --- | --- |
| Web token | Image signing keys |
| Builder token | Data and runtime directories |
| TLS certificate and key (new files) | Memory-key directory |
| `config.json` (rewritten) | A backup, `config.json.backup-<id>`, and the old TLS files |

> [!NOTE]
> `reset` cannot move the data or runtime directories. If `config.json` is damaged and cannot be read, pass `--data-dir`, `--runtime-dir` and `--memory-key-dir` explicitly so `reset` knows the layout.

## File rules

kube-vm refuses to read a configuration file that could have been changed by someone else. The file must:

- Be a regular file owned by `root` (or by the user running kube-vm), with mode `0600`.
- Sit in folders that are owned by `root` (or that user) and are not group- or world-writable.
- Be at most 64 KiB.
- Contain one JSON object with only known fields. Unknown fields are an error, so typing mistakes are caught.

Command-line flags override values in the file.

## Example configuration

This is what `config init` writes, with the secrets replaced by placeholders:

```json
{
  "kube_vm": {
    "server": true,
    "socket": "/run/kube-vm/control.sock",
    "switch_socket": null,
    "web_host": "127.0.0.1",
    "web_port": 9090,
    "web_token": "<64 hex characters>",
    "tls_cert": "/etc/kube-vm/tls-<id>.crt",
    "tls_key": "/etc/kube-vm/tls-<id>.key",
    "vm_dir": "/var/lib/kube-vm/vms",
    "image_dir": "/var/lib/kube-vm/base-disks",
    "snapshot_dir": "/var/lib/kube-vm/snapshots"
  },
  "builder": {
    "enabled": true,
    "socket": "/run/kube-vm-builder/builder.sock",
    "http": "127.0.0.1:9091",
    "token": "<64 hex characters>",
    "work_dir": "/var/lib/kube-vm/builder",
    "signing_key": "/etc/kube-vm/keys/image.key",
    "max_size": "64G",
    "tls_cert": "/etc/kube-vm/tls-<id>.crt",
    "tls_key": "/etc/kube-vm/tls-<id>.key"
  },
  "layout": {
    "data_dir": "/var/lib/kube-vm",
    "runtime_dir": "/run/kube-vm"
  }
}
```

## The `kube_vm` section

These settings are used by the kube-vm daemon. Each one matches a daemon flag.

| Field | Flag | Generated value | Meaning |
| --- | --- | --- | --- |
| `server` | `--server` | `true` | Run as a daemon that accepts requests on the control socket. `false` runs one VM directly. |
| `socket` | `--socket` | `/run/kube-vm/control.sock` | Unix control socket used by kubevmctl. |
| `switch_socket` | `--switch-socket` | not set | kube-vm-switch control socket. Empty turns switch support off. Set it to `/run/kube-vm-switch/control.sock` to use the switch. |
| `web_host` | `--web-host` | `127.0.0.1` | Address the web UI listens on. |
| `web_port` | `--web-port` | `9090` | Port of the web UI. `0` turns the web UI off. |
| `web_token` | `--web-token` | random | Token for the web UI and API. |
| `tls_cert` | `--tls-cert` | generated | TLS certificate (PEM). Needs `tls_key`. |
| `tls_key` | `--tls-key` | generated | TLS private key (PEM). Needs `tls_cert`. |
| `vm_dir` | `--vm-dir` | `/var/lib/kube-vm/vms` | VM overlays, inventory and saved configurations. |
| `image_dir` | `--image-dir` | `/var/lib/kube-vm/base-disks` | Base disks offered to VMs. The builder publishes finished disks here. |
| `snapshot_dir` | `--snapshot-dir` | `/var/lib/kube-vm/snapshots` | Base folder for relative checkpoint paths. |
| `memory_key_dir` | `--memory-key-dir` | not written | Memory-encryption keys. kube-vm uses `/var/lib/kube-vm/keys` if it is not set. |

> [!NOTE]
> Older configurations that set `image_dir` to `<data_dir>/images` are mapped to `base-disks` automatically.

## The `builder` section

These settings are used by kube-vm-builder, and `enabled` and `socket` also tell kube-vm how to reach it.

| Field | Generated value | Meaning |
| --- | --- | --- |
| `enabled` | `true` | Whether kube-vm connects to the builder (for example for the web UI's **Image builder**). `false` turns this off even if `socket` is set. |
| `socket` | `/run/kube-vm-builder/builder.sock` | The builder's private Unix socket. |
| `http` | `127.0.0.1:9091` | Address of the builder's HTTP API. Must be a literal IP address. An empty string turns the TCP listener off. Addresses other than loopback need TLS. |
| `token` | random | Bearer token for the builder's HTTP API. |
| `work_dir` | `/var/lib/kube-vm/builder` | The builder's private workspace. |
| `signing_key` | `/etc/kube-vm/keys/image.key` | Private key used to sign images. |
| `max_size` | `64G` | Largest disk the builder will create (between `16M` and `1T`). |
| `tls_cert`, `tls_key` | same as `kube_vm` | TLS files for the builder's HTTP API. |

The builder reads its token from `--token` first, then the `KUBEVM_BUILDER_TOKEN` environment variable, then the configuration.

## The `layout` section

| Field | Generated value | Meaning |
| --- | --- | --- |
| `data_dir` | `/var/lib/kube-vm` | The data root chosen at `config init`. |
| `runtime_dir` | `/run/kube-vm` | The runtime root chosen at `config init`. |

`reset` uses these to keep the same layout.

## Tokens

There are two tokens:

| Token | Field | Used by |
| --- | --- | --- |
| Web token | `kube_vm.web_token` | The web UI and the kube-vm HTTP API |
| Builder token | `builder.token` | The builder's HTTP API |

Read them with `jq`:

```sh
sudo jq -r .kube_vm.web_token /etc/kube-vm/config.json
sudo jq -r .builder.token /etc/kube-vm/config.json
```

API clients can send the web token in any of these ways:

- An `Authorization: Bearer <token>` header (recommended).
- An `X-Auth-Token: <token>` header.
- A `?token=<token>` query parameter.

kubevmctl does not need a token. It talks to the Unix socket, which only `root` can open.

> [!IMPORTANT]
> Treat both tokens like passwords. To replace them, use [`config reset`](#reset-tokens-and-certificates).

## TLS certificates

`config init` creates one certificate for both the web UI and the builder:

| Property | Value |
| --- | --- |
| Key type | ECDSA P-256 |
| Common name | `kube-vm localhost` |
| Names | `localhost`, `127.0.0.1`, `::1` |
| Valid for | 1 year |
| Files | `/etc/kube-vm/tls-<id>.crt` and `.key` (mode `0600`) |

Browsers show a warning because the certificate is self-signed. To trust it explicitly, use the certificate file named in `tls_cert`:

```sh
CERT=$(sudo jq -r .kube_vm.tls_cert /etc/kube-vm/config.json)
TOKEN=$(sudo jq -r .kube_vm.web_token /etc/kube-vm/config.json)
sudo curl --cacert "$CERT" -H "Authorization: Bearer $TOKEN" https://127.0.0.1:9090/api/v1/stats
```

To use your own certificate, set `tls_cert` and `tls_key` in both sections to your PEM files, then restart the services. When the generated certificate expires, run [`config reset`](#reset-tokens-and-certificates).

## Image signing keys

`config init` creates an Ed25519 key pair for signing images built by kube-vm-builder:

| File | Contents | Mode |
| --- | --- | --- |
| `/etc/kube-vm/keys/image.key` | Private key, hex-encoded | `0600` |
| `/etc/kube-vm/keys/image.pub` | Public key, hex-encoded | |

Keep a backup of the private key. `config reset` keeps it. See [Building images](images.md) for signing and verifying.

## Daemon flags

The systemd unit runs `kube-vm --config /etc/kube-vm/config.json --server`. You can add any of these flags to override the configuration.

### General

| Flag | Default | Meaning |
| --- | --- | --- |
| `--config` | `/etc/kube-vm/config.json` | Configuration file. |
| `--server` | `false` (`true` in the configuration) | Run as a daemon. |
| `--socket` | `/run/kube-vm/control.sock` | Control socket. |
| `--log-level` | `info` | Minimum log level: `debug`, `info`, `warn` or `error`. |
| `--log-format` | `json` | `json` or `text`. |

### Web UI and integrations

| Flag | Default | Meaning |
| --- | --- | --- |
| `--web-host` | `127.0.0.1` | Web UI address. |
| `--web-port` | `0` (off) | Web UI port. The configuration sets `9090`. |
| `--web-token` | | Web token. |
| `--tls-cert`, `--tls-key` | | TLS files. |
| `--switch-socket` | empty (off) | kube-vm-switch socket. |

### Directories

| Flag | Default | Meaning |
| --- | --- | --- |
| `--vm-dir` | | VM overlays and inventory. |
| `--image-dir` | | Base disks. |
| `--snapshot-dir` | | Base for relative checkpoint paths. |
| `--memory-key-dir` | `/var/lib/kube-vm/keys` | Memory-encryption keys. |

### Running a single VM directly

With `--server=false` (or the `start`, `run` or `boot` subcommands), kube-vm runs one VM in the foreground. These flags describe that VM. With the daemon, use the matching `kubevmctl start` options instead.

| Flag | Meaning |
| --- | --- |
| `--mem`, `--cpu` | Memory in MiB (default 1024) and number of vCPUs (default 1). |
| `--memory-balancing`, `--memory-min` | Turn on the virtio balloon and set a minimum memory size. |
| `--nested-virtualization` | Let the guest run its own VMs. Checkpoints are not supported. |
| `--kernel`, `--initrd`, `--cmdline` | Kernel, ramdisk and kernel command line. Files or URLs. |
| `--firmware`, `--iso` | Boot from firmware, or attach an ISO (experimental). |
| `--snapshot`, `--no-encryption` | Resume a checkpoint; allow a plaintext checkpoint. |
| `--serial-console` | Add a COM1 serial console. |
| `--tap`, `--nat`, `--mac`, `--vhost-net` | Networking. |
| `--vsock-cid`, `--vsock`, `--vsock-connect PORT=/path.sock` | vsock device and socket forwarding. |
| `--guest-config FILE` | Serve a [guest config](guest-init.md#guest-config-over-vsock) to the VM. |
| `--block`, `--cow-block BASE=OVERLAY` | Extra raw and copy-on-write disks. |
| `--io-uring-block`, `--io-uring-queue-depth` | io_uring disk acceleration (queue depth 1–256, default 32). |

## Systemd units

| Unit | Runs | Notes |
| --- | --- | --- |
| `kube-vm.service` | `kube-vm --config /etc/kube-vm/config.json --server` | Starts after the builder. Runtime directory `/run/kube-vm`. |
| `kube-vm-builder.service` | `kube-vm-builder serve --config /etc/kube-vm/config.json` | Starts after Docker. Runtime directory `/run/kube-vm-builder`. |
| `kube-vm.target` | Both services above | Enabled at boot. Use it to start and stop kube-vm as a whole. |
| `kube-vm-switch.service` | `kube-vm-switchd --uplink ${UPLINK} --manage-promisc` | Reads `UPLINK` from `/etc/kube-vm-switch.conf`. Not enabled by default. |

Common commands:

```sh
sudo systemctl restart kube-vm.target      # restart kube-vm and the builder
sudo systemctl stop kube-vm.target         # stop both
journalctl -u kube-vm -f                   # follow the daemon log
```

After you edit `config.json`, restart the services so the change takes effect.

## Change the web address or port

The web UI listens on `127.0.0.1:9090` by default. To change it:

1. Edit `web_host` and `web_port` in the `kube_vm` section.
2. Run `sudo systemctl restart kube-vm.service`.

> [!WARNING]
> Setting `web_host` to `0.0.0.0` exposes the web UI to your network. Use a strong token and a trusted certificate, and consider an SSH tunnel instead.

## Connect kube-vm-switch

1. Turn on the switch as described in [Installation](installation.md#turn-on-kube-vm-switch).
2. Add `"switch_socket": "/run/kube-vm-switch/control.sock"` to the `kube_vm` section.
3. Run `sudo systemctl restart kube-vm.service`.

## Directory layout

| Path | Contents | Created by |
| --- | --- | --- |
| `/etc/kube-vm/` | Configuration, TLS files | `config init` |
| `/etc/kube-vm/keys/` | Image signing keys | `config init` |
| `/etc/kube-vm-switch.conf` | Switch uplink (`UPLINK=...`) | You |
| `/var/lib/kube-vm/vms/` | VM overlays, inventory, `saved-configs.json` | `config init` |
| `/var/lib/kube-vm/base-disks/` | Base disks | `config init` |
| `/var/lib/kube-vm/snapshots/` | Checkpoints with relative paths | `config init` |
| `/var/lib/kube-vm/builder/` | Builder workspace | `config init` |
| `/var/lib/kube-vm/kernels/` | Guest kernels for the pickers | Installer, daemon |
| `/var/lib/kube-vm/ramdisks/` | Ramdisks for the pickers | Installer, daemon |
| `/var/lib/kube-vm/unified-kernels/` | Unified kernel images for the pickers | Daemon |
| `/var/lib/kube-vm/keys/` | Memory-encryption keys | Daemon |
| `/run/kube-vm/` | `control.sock`, `kube-vm.log` | systemd |
| `/run/kube-vm-builder/` | `builder.sock` | systemd |
| `/run/kube-vm-switch/` | `control.sock` | kube-vm-switch |

## See also

- [Installation](installation.md)
- [Web UI](web-ui.md)
- [Troubleshooting](troubleshooting.md)
