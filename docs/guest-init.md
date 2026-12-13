# Guest init (kube-vm-init)

kube-vm-init, also called **ginit**, is the small program that runs first inside a kube-vm guest. It lives in the initramfs, prepares the machine, mounts your real root disk and then starts your operating system or application.

At a glance:

- ginit is PID 1 in the initramfs. It sets up networking, mounts the root disk and hands over to your entrypoint.
- You control it with `ginit.*` and a few other kernel command-line options.
- It can fetch a richer **guest config** from kube-vm over vsock.
- It sends its own logs to the host, where you read them with `kubevmctl init-logs`.
- It shuts the guest down cleanly, so disks are always flushed.
- It can also run a software TPM ([vTPM](tpm.md)) and [Shirudo](shirudo.md).

## Boot sequence

<!-- diagram: guest-init -->

When the kernel starts ginit, it works through these steps:

1. **Basic mounts.** Mounts `/dev`, `/proc`, `/tmp`, `/run`, `/sys` and `/var`, and creates device nodes.
2. **Signals.** Installs signal handlers and routes Ctrl-Alt-Del to a clean restart.
3. **Command line.** Reads `/proc/cmdline` and connects its log stream to the host.
4. **Guest config.** If `ginit.config_port` is set, fetches the guest config from the host.
5. **Network.** Configures each interface from the guest config. Otherwise, `dhcp=true` starts a DHCP client.
6. **Protections.** Makes mounts private and starts the bpffs guard, which stops the guest from tampering with pinned eBPF objects.
7. **Tetragon.** Starts `/usr/local/bin/tetragon` if the initramfs contains it.
8. **Root disk.** Mounts the `newroot` device (ext4) at `/mnt` and grows the file system to fill the disk.
9. **Security services.** Starts the vTPM and Shirudo, if you asked for them.
10. **Identity.** Writes the hostname and DNS settings into the new root.
11. **Hand-over.** Starts the guest in its own PID and mount namespaces, chrooted into `/mnt`. This stage also starts the vsock service, then runs the first entrypoint that works.
12. **Watch.** Waits for the guest to exit or for a shutdown signal, then shuts down cleanly.

The guest never sees ginit, the vTPM service or Tetragon: they stay in the initramfs's own namespaces.

### Entrypoints

ginit tries each candidate in order and runs the first one that the kernel accepts:

1. `entrypoint` from the guest config, or else `entrypoint=` from the command line.
2. `entrypoints` from the guest config, or else the comma-separated `ginit.entrypoints=` list.

Programs must be absolute paths. Duplicates are skipped, and at most 16 candidates are tried.

> [!NOTE]
> ginit can only tell whether a program started. If your entrypoint starts and then exits, ginit opens a rescue shell and then restarts the VM.

## Kernel command-line parameters

Pass these with `--cmdline`. ginit reads tokens in the form `key=value`, splitting on spaces but respecting quotes. Anything else is ignored.

| Parameter | Example | What it does |
| --- | --- | --- |
| `newroot` | `newroot=/dev/vda` | Block device to mount as the root file system (ext4) |
| `entrypoint` | `entrypoint="/sbin/init splash"` | Program to run in the new root. Quoted arguments are allowed. |
| `ginit.entrypoints` | `ginit.entrypoints=/sbin/init,/bin/sh` | Fallback programs, comma separated, no arguments |
| `hostname` | `hostname=web1` | Guest hostname. Also written to `/etc/hostname` and `/etc/hosts`. |
| `dns` | `dns=1.1.1.1` | Nameserver written to `/etc/resolv.conf` |
| `dhcp` | `dhcp=true` | Run a DHCP client on `eth0` |
| `ginit.resize_root` | `ginit.resize_root=0` | `0` turns off automatic growth of the root file system |
| `ginit.shutdown_timeout` | `ginit.shutdown_timeout=60s` | How long the guest gets to stop. Seconds or a duration. Default 30 seconds. |
| `ginit.vsock_port` | `ginit.vsock_port=1024` | Port for the guest socket proxy and file injection. Set by `--vsock`. |
| `ginit.log_port` | `ginit.log_port=1025` | Port for sending init logs to the host. Set by kube-vm. |
| `ginit.config_port` | `ginit.config_port=1026` | Port for fetching the guest config. Set by kube-vm. |
| `ginit.vtpm` | `ginit.vtpm=1` | Starts a software TPM. See [vTPM](tpm.md). |
| `ginit.vtpm_state` | `ginit.vtpm_state=/var/lib/myvtpm` | Where a persistent vTPM keeps its state |
| `ginit.shirudo` | `ginit.shirudo=init` | Starts Shirudo. See [Shirudo](shirudo.md). |

kube-vm sets the three port parameters for you. You rarely need to type them.

## Guest config over vsock

The command line is short and awkward for structured settings. A **guest config** is a small JSON document that kube-vm serves to ginit at boot, over vsock. It can set up several network cards, static addresses, DNS, the hostname, the root device and the entrypoint.

<!-- diagram: guest-config -->

How it works:

1. You give kube-vm a guest config when you start the VM.
2. kube-vm checks it, adds a vsock device and sets `ginit.config_port=1026` on the command line.
3. Early in boot, ginit connects to the host (CID 2) on that port and reads the document.
4. ginit applies it on top of the command line and carries on booting.

The config is served from inside the kube-vm process. No socket file is created on the host.

ginit tries to connect 10 times, 300 ms apart. If it cannot read the config, it boots with the command line alone.

### Supplying a guest config

| Where | How |
| --- | --- |
| `kubevmctl` | `kubevmctl start --guest-config guest.json ...` |
| Local mode | `kube-vm --server=false --guest-config guest.json ...` |
| Templates | `kubevmctl template save NAME --guest-config guest.json ...`, or `kubevmctl template start --guest-config guest.json` to replace the template's config |
| API | The `guest_config` field of the start request |
| Web UI | **New machine** → **Guest config** → **Deliver configuration over vsock** |

`kubevmctl status` shows the port in use as `guest_config_port`.

### Example

```json
{
  "version": 1,
  "hostname": "web1",
  "root": "/dev/vda",
  "entrypoint": ["/sbin/init"],
  "entrypoints": [["/init"], ["/bin/sh"]],
  "network": {
    "interfaces": [
      {"name": "eth0", "mode": "dhcp"},
      {
        "mac": "02:00:00:00:00:11",
        "mode": "static",
        "addresses": ["192.168.10.5/24"],
        "gateway": "192.168.10.1",
        "mtu": 1500
      }
    ],
    "nameservers": ["1.1.1.1"],
    "search": ["example.internal"]
  },
  "params": {
    "ginit.vtpm": "1"
  }
}
```

```bash
kubevmctl start --uid web1 --kernel bzImage --initrd initramfs.cpio.gz \
  --block disk.img --nat --guest-config guest.json --detach
```

### Fields

| Field | Type | Meaning |
| --- | --- | --- |
| `version` | number | Schema version. Use `1`. |
| `hostname` | string | Guest hostname (same as `hostname=`) |
| `root` | string | Root block device (same as `newroot=`) |
| `entrypoint` | array of strings | Program and arguments, passed as is with no shell quoting |
| `entrypoints` | array of arrays | Fallback commands, tried in order |
| `network.interfaces` | array | One entry per card (see below) |
| `network.nameservers` | array | Up to 3 nameservers, written to `/etc/resolv.conf` |
| `network.search` | array | Up to 6 search domains, 256 bytes in total |
| `params` | object | Extra command-line options, such as `ginit.vtpm` or `ginit.resize_root` |

Each interface entry:

| Field | Meaning |
| --- | --- |
| `name` | Interface name in the guest, for example `eth0`. Up to 15 characters of letters, digits, `_`, `.` and `-`. |
| `mac` | Matches the card by MAC. Used instead of `name` when both are set. |
| `mode` | `dhcp`, `static` or `none` |
| `addresses` | CIDR addresses such as `192.168.10.5/24`. Static mode only. |
| `gateway` | Default route. Static mode only, and must be the same IP family as one of the addresses. |
| `mtu` | 68 to 65535. Applied when set. |

### Rules and limits

| Limit | Value |
| --- | --- |
| Whole document | 64 KiB |
| Interfaces | 16, each with up to 16 addresses |
| Fallback entrypoints | 8 |
| Entrypoint arguments | 64, up to 4,096 bytes in total |
| `params` entries | 32, each value up to 256 bytes |

kube-vm also checks that:

- unknown fields are not present (ginit itself ignores them, so newer hosts can add fields)
- interface names and MACs are not repeated
- `params` does not contain options that have their own field or are managed by kube-vm: `hostname`, `newroot`, `entrypoint`, `ginit.entrypoints`, `dns`, `dhcp`, `ip`, `ginit.config_port`, `ginit.log_port` and `ginit.vsock_port`

When the same setting appears in several places, later ones win: the command line first, then `params`, then the typed fields.

### NAT cards and DHCP

With a guest config, kube-vm drops `ip=dhcp dhcp=true` from the command line. Instead, it adds a `dhcp` interface entry for every NAT card you did not configure yourself, matched by MAC or else named `eth<index>`.

> [!IMPORTANT]
> The guest needs a ginit that understands guest configs. An older initramfs ignores the config and, without `dhcp=true`, may come up with no network.

### Things to know

- `--guest-config` cannot be combined with `--snapshot`.
- With `template start --count`, hostnames get a numeric suffix, and static addresses are refused because they would clash.
- Agent sessions must keep DHCP on their NAT card.
- A guest config always adds a vsock device, so the VM **cannot be checkpointed**. Pausing to disk still works.

## Init logs

ginit does not print to the console. Instead, it sends every log record to the host over vsock port 1025 (`ginit.log_port`). kube-vm keeps the newest 500 records for each VM.

Read them in any of these ways:

| Where | How |
| --- | --- |
| CLI | `kubevmctl init-logs web1` |
| CLI, live | `kubevmctl init-logs web1 --follow` |
| CLI, JSON | `kubevmctl init-logs web1 --json` (one record per line with `--follow`) |
| Web UI | The **Init logs** tab on a machine's page |
| API | `GET /api/v1/vms/init-logs?uid=web1&after=<seq>` |

Each record has a level, a message, optional attributes and a `stage`:

| Stage | Meaning |
| --- | --- |
| `init` | ginit itself, before hand-over |
| `chroot` | The stage that starts your entrypoint |
| `vsock-service` | The vsock service inside the guest |

Logging is enabled when the VM has a vsock port or a guest config. Records are cleared when you restart or delete the VM.

Limits worth knowing:

- Inside the guest, up to 64 records wait if the host cannot be reached yet. Older ones are dropped.
- String values longer than 2 KiB are cut short.
- The host accepts lines up to 8 KiB, with up to 32 attributes each.
- The API's `after` cursor lets you fetch only new records. Pass the previous `next` value.

> [!TIP]
> If a VM boots but has no network or no root disk, check `kubevmctl init-logs` first. Most boot problems show up there.

## Clean shutdown

ginit makes sure your disks are consistent when the VM stops.

### What triggers a shutdown

| Trigger | Result |
| --- | --- |
| The guest calls `reboot` or `poweroff` | ginit follows the request |
| SIGTERM or SIGINT to ginit (including Ctrl-Alt-Del) | Restart |
| SIGUSR2 or SIGPWR to ginit | Power off |
| The entrypoint exits | Rescue shell, then restart |
| Shirudo is required and fails | Power off |

### What ginit does

1. Asks the guest to stop. systemd gets its native signals; other entrypoints get SIGTERM.
2. If the guest has not stopped after two thirds of the timeout, kills everything left in the guest.
3. Stops helper services such as Tetragon and the vTPM (SIGTERM, then SIGKILL after 5 seconds). The vTPM saves its state at this point.
4. Flushes data to disk (`sync`).
5. Remounts disk-backed file systems read-only, then unmounts them, deepest first.
6. Flushes again, then restarts or powers off.

The timeout is 30 seconds by default. Change it with `ginit.shutdown_timeout`, for example `ginit.shutdown_timeout=90` or `ginit.shutdown_timeout=2m`. A watchdog forces the shutdown 10 seconds after the timeout, in case something hangs.

## Root file system auto-grow

At every boot, ginit grows the ext4 root file system to fill its disk. This means that after you enlarge a disk, the guest uses the new space on the next boot with no manual steps.

- It works online, with the file system mounted.
- It grows the file system only. It does not change partitions or LVM.
- Turn it off with `ginit.resize_root=0`.

If growing fails, ginit logs a warning and keeps booting. See [Growing disks](growing-disks.md) for the full workflow.

## Tetragon

If the initramfs contains `/usr/local/bin/tetragon`, ginit starts it before mounting the root. Tetragon then watches the guest from outside the guest's namespaces. The `initramfs.cpio.gz` build includes it; the plain `initramfs-init` and `initramfs-busybox` builds do not.

## Building your own initramfs

The kube-vm-init repository builds several initramfs flavours:

| Image | Contents |
| --- | --- |
| `initramfs-init` | ginit only |
| `initramfs-busybox` | ginit plus BusyBox tools |
| `initramfs.cpio.gz` | ginit plus Tetragon |
| `initramfs-shirudo` | ginit plus Shirudo |

See [Building from source](building-from-source.md) for the steps.

## See also

- [vTPM](tpm.md)
- [Shirudo](shirudo.md)
- [Networking](networking.md)
- [Growing disks](growing-disks.md)
- [Building from source](building-from-source.md)
