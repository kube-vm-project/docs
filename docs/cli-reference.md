# CLI reference

This page lists every `kubevmctl` command and flag, followed by the `kube-vm` daemon and `kube-vm-builder` binaries. For worked examples, follow the links to the topic pages.

At a glance:

- Most commands talk to the daemon over its control socket, `/run/kube-vm/control.sock`.
- Commands that act on one VM take its UID as an argument or with `-u`. A unique prefix of the UID is enough.
- `build-disk` and `image` talk to kube-vm-builder instead. `provision-disk`, `disk inspect` (with `--base` and `--overlay`) and `snapshot inspect` work offline.
- Run `kubevmctl COMMAND --help` for the built-in help.

## Global flags

These work with every command.

| Flag | Default | Purpose |
|---|---|---|
| `-s`, `--socket` | `/run/kube-vm/control.sock` | kube-vm control socket |
| `-u`, `--uid` | | VM UID, or a unique prefix, to act on. `start` uses it as the literal new UID. |
| `--config` | `/etc/kube-vm/config.json` | Shared configuration file |
| `--builder-socket` | `/run/kube-vm-builder/builder.sock` | kube-vm-builder socket |
| `-h`, `--help` | | Show help |

`kubevmctl completion SHELL` prints a shell completion script for bash, zsh, fish or PowerShell.

## Command summary

| Command | Purpose |
|---|---|
| [start](#start) | Start a new VM, or restart a stopped one |
| [list](#list) | List VMs and their state |
| [status](#status) | Show a VM's state |
| [examine](#examine) | Show detailed information about a VM |
| [console](#console) | Attach to a VM's console |
| [stats](#stats) | Live statistics dashboard |
| [stop](#stop) | Stop running VMs |
| [delete](#delete) | Delete stopped VMs and their overlays |
| [pause](#pause) | Pause a running VM |
| [resume](#resume) | Resume a paused VM |
| [activity-timeout](#activity-timeout) | Set a VM's idle-pause timeout |
| [save](#save) | Save a VM to a snapshot |
| [restore](#restore) | Restore a VM from a snapshot |
| [snapshot inspect](#snapshot-inspect) | Show snapshot metadata |
| [template](#template) | Manage saved templates |
| [base-disk list](#base-disk-list) | List base disks |
| [disk](#disk) | Inspect or grow CoW disks |
| [build-disk](#build-disk) | Build a disk from a Docker image |
| [image](#image) | Sign and download builder disks |
| [provision-disk](#provision-disk) | Write files into a new overlay offline |
| [inject-file](#inject-file) | Place a memory-only file in a running VM |
| [ssh](#ssh) | Open an SSH session to a VM |
| [ssh-key](#ssh-key) | Print a VM's SSH key |
| [vsock](#vsock) | Forward a Unix socket into a VM |
| [init-logs](#init-logs) | Show kube-vm-init log records from a guest |
| [memory-key](#memory-key) | Manage memory-encryption keys |
| [agent](#agent) | Run AI coding agents in VMs |

## VM lifecycle

### start

Start a new VM, or cold-boot a stopped VM from its saved configuration. Alias: `run`.

```text
kubevmctl start [uid] [flags]
```

Without a UID, kube-vm generates a 6-character one. See [Running VMs](running-vms.md).

**Compute**

| Flag | Default | Purpose |
|---|---|---|
| `--mem` | `1024` | Memory in MiB |
| `--cpu` | `1` | Number of vCPUs |
| `--memory-balancing` | `false` | Let kube-vm move memory between VMs with the balloon |
| `--memory-min` | half of `--mem` | Lowest memory in MiB when balancing |
| `--nested-virtualization` | `false` | Expose VMX/SVM to the guest (no checkpoints) |

**Boot**

| Flag | Default | Purpose |
|---|---|---|
| `--kernel` | `bzImage` | Guest kernel path or URL |
| `--initrd` | | Initrd path or URL |
| `--cmdline` | `console=hvc0 root=/dev/vda reboot=t` | Kernel command line |
| `--firmware` | | BIOS or UEFI firmware image |
| `--iso` | | ISO image path or URL, attached read-only |
| `--snapshot` | | Restore this snapshot before starting |
| `--no-encryption` | `false` | Read a plaintext `--snapshot`. Later snapshots are still encrypted. |
| `--serial-console` | `false` | Add a COM1 serial console and use `ttyS0` |

**Disks**

| Flag | Default | Purpose |
|---|---|---|
| `--block PATH[:ro]` | | Raw block device. Repeatable. |
| `--cow-block BASE=OVERLAY` | | Copy-on-write disk. Repeatable. |
| `--auto-cow` | `false` | Turn writable `--block` images into CoW disks with automatic overlays |
| `--base-disk NAME` | | Base disk from `/var/lib/kube-vm/base-disks`, with a per-VM overlay |
| `--disk-size SIZE` | | Grow the CoW root disk to at least this size, such as `10G` |
| `--io-uring-block` | `false` | Use io_uring for raw disks when available |
| `--io-uring-queue-depth` | `32` | io_uring queue depth (1 to 256) |

**Network**

| Flag | Default | Purpose |
|---|---|---|
| `--nat` | `false` | NIC with host NAT |
| `--tap [NAME]` | | NIC backed by a TAP device |
| `--mac` | | Guest MAC address (needs `--tap` or `--nat`) |
| `--switch` | `false` | Register the TAP and MAC with kube-vm-switch |
| `--vhost-net` | `false` | vhost-net acceleration for TAP (not yet implemented) |

**Guest and provisioning**

| Flag | Default | Purpose |
|---|---|---|
| `--vsock PORT` | | Guest vsock proxy port |
| `--vsock-cid` | `3` when `--vsock` is set | Guest vsock CID |
| `--guest-config FILE` | | JSON guest configuration for kube-vm-init |
| `--file HOST=GUEST` | | Copy a local file into the disk before boot. Repeatable. |
| `--directory GUEST` | | Create a guest directory before boot. Repeatable. |
| `--file-mode` | `0600` | Permissions for copied files |
| `--directory-mode` | `0700` | Permissions for directories |
| `--owner-uid`, `--owner-gid` | `0` | Guest owner of provisioned entries |
| `--ssh-access` | `false` | Authorise the VM's generated SSH key |
| `--ssh-user` | | Existing guest account for `--ssh-access` |
| `--ssh-home` | | Existing guest home directory for `--ssh-access` |

**Lifecycle**

| Flag | Default | Purpose |
|---|---|---|
| `-d`, `--detach` | `false` | Return without attaching the console |
| `--activity-timeout` | `0` | Pause after this much idle time, such as `5m` (`0` disables) |
| `--activity-disk-timeout` | `0` | Move RAM to disk after this much idle time (must exceed `--activity-timeout`) |
| `--wake-on-network` | `true` | Resume a paused VM when network traffic arrives |

### list

List VMs and their state.

```text
kubevmctl list [flags]
```

| Flag | Purpose |
|---|---|
| `-u`, `--uid` | Print only UIDs |

### status

Show a VM's state.

```text
kubevmctl status [uid]
```

### examine

Show detailed information about a VM.

```text
kubevmctl examine [uid] [flags]
```

| Flag | Purpose |
|---|---|
| `--json` | Print JSON |

### console

Attach to a VM's console. See [Running VMs](running-vms.md).

```text
kubevmctl console [uid]
```

### stats

Show a live dashboard of CPU, memory, network and disk use, for all VMs or one.

```text
kubevmctl stats [uid] [flags]
```

| Flag | Default | Purpose |
|---|---|---|
| `--metric` | `all` | Comma-separated list: `cpu`, `memory`, `network`, `packets`, `throughput`, `iops`, `latency`, `pending`, `errors`, `runtime`, `heap`, `balloon` |
| `--source` | `all` | History source: `all`, `vm:UID`, `vm:UID:disk:INDEX` or `vm:UID:nic:INDEX` |
| `--sources` | `false` | List the available sources |
| `--interval` | `5s` | Refresh interval |
| `--window` | `15m` | History time window |
| `--history` | `720` | Most samples to keep |
| `--height` | `4` | Graph height in lines |
| `--width` | `0` | Dashboard width (`0` detects the terminal) |
| `--once` | `false` | Print one snapshot without terminal control codes |
| `--samples` | `0` | Exit after this many refreshes (`0` runs until stopped) |
| `--watch` | `false` | Keep refreshing even when output is redirected |

### stop

Stop one or more running VMs.

```text
kubevmctl stop [uid]...
```

### delete

Delete stopped VMs and the CoW overlays kube-vm created for them. Base disks, external disks, snapshots and templates are kept. Aliases: `remove`, `rm`.

```text
kubevmctl delete [uid]...
```

Each VM is attempted in turn. A failure does not skip the rest.

### pause

Pause a running VM. RAM stays in memory unless `--to-disk` is set. See [Lifecycle](lifecycle.md).

```text
kubevmctl pause [uid] [flags]
```

| Flag | Default | Purpose |
|---|---|---|
| `--to-disk` | `false` | Write RAM to a private file and free it |
| `--no-encryption` | `false` | Write that file as plaintext (needs `--to-disk`) |
| `--wake-on-network` | `false` | Resume when network traffic arrives |

### resume

Resume a paused VM.

```text
kubevmctl resume [uid]
```

### activity-timeout

Set a VM's automatic idle-pause timeout.

```text
kubevmctl activity-timeout [uid] [flags]
```

| Flag | Default | Purpose |
|---|---|---|
| `--timeout` | | Idle time before pausing, such as `5m` (`0` disables) |
| `--disk-timeout` | `0` | Total idle time before moving RAM to disk (must exceed `--timeout`) |
| `--wake-on-network` | `true` | Resume when network traffic arrives |

## Snapshots

### save

Save a VM's state to a snapshot.

```text
kubevmctl save [uid] --path PATH [flags]
```

| Flag | Purpose |
|---|---|
| `--path` | Snapshot path |
| `--no-encryption` | Write a plaintext snapshot |

### restore

Restore a VM's state from a snapshot.

```text
kubevmctl restore [uid] --path PATH [flags]
```

| Flag | Purpose |
|---|---|
| `--path` | Snapshot path |
| `--no-encryption` | Read a plaintext snapshot. Later snapshots are still encrypted. |

### snapshot inspect

Print a snapshot's metadata. Works offline.

```text
kubevmctl snapshot inspect PATH [flags]
```

| Flag | Purpose |
|---|---|
| `--memory-key-dir` | Key directory, for reading encrypted checkpoints offline |

## Templates

See [Templates and the catalogue](running-vms.md#templates-and-the-catalogue).

### template

Manage saved VM configuration templates.

| Subcommand | Purpose |
|---|---|
| `template save NAME [flags]` | Save a VM configuration as a template |
| `template list` | List the catalogue (the same entries as the web UI) |
| `template start NAME [flags]` | Start VMs from a template |
| `template promote NAME-OR-ID` | Turn a saved or recent configuration into a template |
| `template delete NAME` | Delete a template |

### template save

```text
kubevmctl template save NAME [flags]
```

Takes the same compute, boot, disk, network and lifecycle flags as [start](#start), plus `-u`, `--guest-config`, `--vsock` and `--vsock-cid`. It does not take `--detach`, `--no-encryption`, the io_uring flags, or the provisioning and SSH flags.

### template start

```text
kubevmctl template start NAME [flags]
```

| Flag | Default | Purpose |
|---|---|---|
| `-c`, `--count` | `1` | Number of VMs to start |
| `-u`, `--uid` | | UID for one VM, or a prefix for several (`PREFIX-0`, `PREFIX-1`, ...) |
| `-d`, `--detach` | `false` | Return without attaching the console |
| `--guest-config` | | Replace the template's guest configuration |
| `--memory-balancing` | `false` | Turn on memory balancing |
| `--memory-min` | half of memory | Lowest memory in MiB when balancing |
| `--nested-virtualization` | `false` | Expose VMX/SVM for this launch |

## Disks and images

### base-disk list

List the base disks in `/var/lib/kube-vm/base-disks`. See [Storage](storage.md#base-disks).

```text
kubevmctl base-disk list
```

### disk

Inspect or grow copy-on-write disks. It has two subcommands: [disk inspect](#disk-inspect) and [disk resize](#disk-resize).

### disk inspect

Compare a CoW overlay with its original base and report what changed. Use it on stopped or paused VMs, or on stable copies. See [Storage](storage.md).

```text
kubevmctl disk inspect (--uid VM | --base BASE --overlay OVERLAY) [flags]
```

| Flag | Default | Purpose |
|---|---|---|
| `--base` | | Original raw base image (read-only) |
| `--overlay` | | CoW overlay (read-only) |
| `--disk` | | Zero-based disk index with `--uid`, when a VM has several CoW disks |
| `--blocks` | `false` | Include every changed cluster and its history |
| `--blocks-only` | `false` | Skip filesystem analysis (works with any filesystem) |
| `--json` | `false` | Print a structured report |
| `--max-files` | `1000000` | Most files to list per filesystem |

### disk resize

Grow a VM's copy-on-write disk. Running VMs grow live; stopped VMs see the new size at their next start. Paused VMs must be resumed first. See [Growing disks](growing-disks.md).

```text
kubevmctl disk resize [uid] --size SIZE [flags]
```

| Flag | Purpose |
|---|---|
| `--size` | New disk size, such as `10G` (required) |
| `--disk` | Zero-based disk index, when the VM has several CoW disks |
| `--json` | Print the result as JSON |

### build-disk

Ask kube-vm-builder to build an ext4 disk from a Docker image, then download it. See [Images](images.md).

```text
kubevmctl build-disk --tag IMAGE [flags]
```

| Flag | Default | Purpose |
|---|---|---|
| `-t`, `--tag` | | Docker image tag (required) |
| `-f`, `--dockerfile` | | Dockerfile path, or `-` for standard input. Only its contents are sent. |
| `--no-cache` | `false` | Build without the Docker layer cache |
| `--disk-image` | `kube-vm-disk.img` | Disk file name (no directories) |
| `--disk-size` | `2500M` | Disk size |
| `--disk-dir` | `disks` | Local download directory |
| `--sign` | `false` | Sign with the builder's key |
| `--mount-dir` | | Not supported; kept for old scripts and rejected |

### image

Sign and download disks through kube-vm-builder.

| Subcommand | Purpose |
|---|---|
| `image sign ARTIFACT` | Sign a disk built since the builder last started |
| `image keygen` | Create the builder's signing key, once, and print the public key |
| `image download ARTIFACT [--disk-dir DIR]` | Download a disk, or its `.manifest` or `.sig` file (default directory `disks`) |

### provision-disk

Create a new overlay with files written into it. Works offline, without the daemon. See [Provisioning](provisioning.md#offline-provisioning).

```text
kubevmctl provision-disk --base BASE --overlay OVERLAY [flags]
```

| Flag | Default | Purpose |
|---|---|---|
| `--base` | | Raw ext4 base image, opened read-only (required) |
| `--overlay` | | New overlay path; must not exist (required) |
| `--file HOST=GUEST` | | Copy a local file. Repeatable. |
| `--directory GUEST` | | Create a directory or set its permissions. Repeatable. |
| `--file-mode` | `0600` | File permissions |
| `--directory-mode` | `0700` | Directory permissions |
| `--owner-uid`, `--owner-gid` | `0` | Guest owner |

## Guest access

### inject-file

Mount a read-only file, held only in memory, inside a running VM. The VM needs `--vsock`. See [Provisioning](provisioning.md#memory-only-files).

```text
kubevmctl inject-file GUEST-PATH --uid VM --source FILE [flags]
```

| Flag | Default | Purpose |
|---|---|---|
| `--source` | | Local file, or `-` for standard input (required) |
| `--mode` | `0400` | Read-only permissions in octal |
| `--guest-uid`, `--guest-gid` | `0` | Guest owner |

### ssh

Open an SSH session to a VM by UID or IP address. See [Provisioning](provisioning.md#connecting-with-ssh).

```text
kubevmctl ssh UID-OR-IP [-- COMMAND ...]
```

| Flag | Default | Purpose |
|---|---|---|
| `-l`, `--user` | | SSH username |
| `-p`, `--port` | `22` | SSH port |
| `-i`, `--identity-file` | | Private key file |
| `--insecure-ignore-host-key` | `false` | Skip host key checking |

A single command argument is run by the remote shell. Several arguments are passed literally.

### ssh-key

Print a VM's generated SSH key.

```text
kubevmctl ssh-key [uid] [flags]
```

| Flag | Purpose |
|---|---|
| `--public` | Print the public key instead of the private key |

### vsock

Forward a new host Unix socket to a Unix socket inside a VM. The VM needs `--vsock` and kube-vm-init.

```text
kubevmctl vsock GUEST-SOCKET --listen HOST-SOCKET
```

| Flag | Purpose |
|---|---|
| `--listen` | Absolute path of the host socket to create |

### init-logs

Show the log records kube-vm-init sent from the guest over vsock (`ginit.log_port`, default 1025). The daemon keeps the latest 500 per VM, even after it stops. See [Guest init](guest-init.md).

```text
kubevmctl init-logs [uid] [flags]
```

| Flag | Default | Purpose |
|---|---|---|
| `-f`, `--follow` | `false` | Keep printing new records |
| `--interval` | `1s` | Poll interval for `--follow` |
| `--json` | `false` | Print JSON (one record per line with `--follow`) |

## Security

### memory-key

Manage the AES keys that encrypt paused RAM and checkpoints. Keys can't be exported, deleted or disabled with this command. Back up the key directory and keep all old keys, so older snapshots can be restored.

| Subcommand | Purpose |
|---|---|
| `memory-key list` | Show key IDs and the active key |
| `memory-key generate` | Create a key. Only the first key becomes active automatically. |
| `memory-key import PATH` | Import exactly 32 raw bytes from a private file |
| `memory-key activate ID` | Make a kept key the active one |

## Agents

### agent

Run AI coding agents (Copilot, Claude Code, Codex, Gemini and OpenClaw) in dedicated VMs, with keys from an encrypted vault, an egress allowlist and an audit log. See [Agentic VMs](agentic-vms.md).

| Subcommand | Purpose |
|---|---|
| `agent catalog [--json]` | List supported agents, their credentials and egress presets |
| `agent create NAME --agent ID --base-disk IMAGE [flags]` | Create a VM with agents installed, keys injected and egress filtered |
| `agent list [--json]` | List sessions |
| `agent show SESSION` | Show a session as JSON |
| `agent logs SESSION [-f]` | Print the provisioning log |
| `agent prompt SESSION [PROMPT...] [flags]` | Send a prompt and stream the output |
| `agent output SESSION PROMPT_ID` | Print and follow a prompt's stored output |
| `agent cancel SESSION PROMPT_ID` | Cancel a queued or running prompt |
| `agent models SESSION [flags]` | List models an agent can use |
| `agent inject SESSION` | Inject vault keys again and restart agent services |
| `agent egress get SESSION [--json]` | Show the egress policy, counters and recent decisions |
| `agent egress set SESSION [flags]` | Change the egress policy (audited) |
| `agent audit [SESSION] [flags]` | Print or verify the audit log |
| `agent delete SESSION` | Stop and delete the VM; the audit log is kept |
| `agent secret set NAME --env VAR [--from-file PATH]` | Create or rotate a vault key |
| `agent secret list [--json]` | List vault keys (no values) |
| `agent secret delete NAME` | Delete a vault key |

### agent create

| Flag | Default | Purpose |
|---|---|---|
| `-a`, `--agent` | | Agent to install: `copilot`, `claude`, `codex`, `gemini` or `openclaw`. Repeatable. |
| `--base-disk` | | Base disk to boot |
| `--template` | | Start from a saved template (ID or name) |
| `--mem` | `4096` | Memory in MiB |
| `--cpu` | `2` | vCPUs |
| `--secret` | | Vault key to inject, as `NAME` or `NAME=ENV_VAR`. Repeatable. |
| `--transport` | `auto` | Key transport: `auto`, `vsock` or `ssh` |
| `--protect-memory` | `false` | Lock and protect guest memory (always on for `vsock` and `auto`) |
| `--egress-mode` | `allowlist` | `allowlist` or `open` |
| `--allow` | | Allowed domain. Repeatable. |
| `--preset` | | Domain preset, such as `GitHub`, `npm` or `PyPI`. Repeatable. |
| `--no-agent-domains` | `false` | Don't allow the agents' model API domains automatically |
| `--allow-private` | `false` | Allow private (RFC 1918 and ULA) addresses |
| `--install` | `missing` | Install agents: `missing`, `always` or `never` |
| `--ssh-user` | `ubuntu` | Existing guest user that runs the agents |
| `--host-key` | | Expected SSH host key (`SHA256:...`); otherwise trusted on first use |
| `--repo` | | `https://` repository to clone |
| `--workdir` | | Working directory, relative to the user's home |
| `--guest-config` | | JSON guest configuration for kube-vm-init |
| `--payload-file` | | JSON start request to extend |
| `--wait` | `false` | Stream the log and wait until the session is ready |

### agent prompt

| Flag | Default | Purpose |
|---|---|---|
| `-a`, `--agent` | the only agent | Agent to prompt |
| `--model` | | Model to use, if the agent supports it |
| `-c`, `--continue` | `false` | Continue the previous conversation |
| `-f`, `--file` | | Read the prompt from a file (`-` for standard input) |
| `-d`, `--detach` | `false` | Print the prompt ID and return |
| `--timeout` | `30m` | Longest run time |

Press Ctrl+C once to cancel the prompt in the VM, twice to stop following.

### Other agent flags

| Command | Flag | Purpose |
|---|---|---|
| `agent models` | `-a`, `--agent` | Agent whose models to list |
| `agent models` | `--refresh` | Fetch the lists again instead of using the 10-minute cache |
| `agent models` | `--json` | Print JSON |
| `agent audit` | `--limit` | Most recent events to print (default `200`) |
| `agent audit` | `--verify` | Check the SHA-256 hash chain of the whole log |
| `agent audit` | `--json` | Print JSON |
| `agent egress set` | `--mode` | `allowlist` or `open` |
| `agent egress set` | `--allow`, `--remove` | Add or remove a domain. Repeatable. |
| `agent egress set` | `--preset` | Add a domain preset. Repeatable. |
| `agent egress set` | `--replace` | Replace the domain list instead of adding to it |
| `agent egress set` | `--allow-private` | Allow private destinations |
| `agent secret set` | `--env` | Environment variable the agents read |
| `agent secret set` | `--from-file` | Read the value from a file instead of standard input |
| `agent secret set` | `--description` | Optional description |

## The kube-vm daemon

`kube-vm` runs VMs. With `--server` it is the long-running daemon that kubevmctl and the web UI talk to. Without it, it runs a single VM in your terminal.

```text
kube-vm [start|run|boot] [flags]
kube-vm config init|reset [flags]
```

The installed service runs `kube-vm --config /etc/kube-vm/config.json --server`. Flags take one or two dashes.

### Daemon flags

| Flag | Default | Purpose |
|---|---|---|
| `--config` | `/etc/kube-vm/config.json` | Shared configuration file |
| `--server` | `false` | Run as a daemon and accept requests on the control socket |
| `--socket` | `/run/kube-vm/control.sock` | Control socket path |
| `--log-level` | `info` | Lowest log level to print |
| `--log-format` | `json` | `json` or `text` |
| `--web-host` | `127.0.0.1` | Web UI and API address |
| `--web-port` | `0` | Web UI and API port (`0` disables) |
| `--web-token` | | Bearer token for the web API |
| `--tls-cert`, `--tls-key` | | TLS certificate and key for the web UI |
| `--vm-dir` | | Directory for VM disks |
| `--image-dir` | | Base disk directory |
| `--snapshot-dir` | | Base for relative snapshot paths |
| `--memory-key-dir` | `/var/lib/kube-vm/keys` | Memory-encryption key directory |
| `--switch-socket` | | kube-vm-switch socket (empty disables) |

The remaining flags describe a single VM, as in [start](#start): `--mem`, `--cpu`, `--memory-balancing`, `--memory-min`, `--nested-virtualization`, `--kernel`, `--initrd`, `--cmdline`, `--firmware`, `--iso`, `--snapshot`, `--no-encryption`, `--serial-console`, `--tap`, `--mac`, `--nat`, `--vhost-net`, `--block`, `--cow-block`, `--io-uring-block`, `--io-uring-queue-depth`, `--vsock` and `--vsock-cid`.

Two more apply only to a VM run directly, without `--server`:

| Flag | Purpose |
|---|---|
| `--guest-config FILE` | JSON guest configuration for kube-vm-init (not with `--snapshot`) |
| `--vsock-connect PORT=/abs/host.sock` | Let the guest connect to a host socket on CID 2. Repeatable. |

A `--vsock-cid` of `0` disables vsock; CIDs `1` and `2` are reserved.

### config init and reset

`kube-vm config` creates or rotates the shared configuration. Stop the services first.

| Flag | Default | Purpose |
|---|---|---|
| `--config` | `/etc/kube-vm/config.json` | Configuration file |
| `--data-dir` | `/var/lib/kube-vm` | Data directory |
| `--runtime-dir` | `/run/kube-vm` | Runtime directory |
| `--memory-key-dir` | | Memory key directory (needed to recover a damaged configuration) |
| `--force` | `false` | Required by `reset` |

- `config init` creates the configuration, tokens, a localhost TLS certificate, the image signing keys and the boot artefact directories. It refuses to overwrite anything that exists.
- `config reset --force` replaces the tokens, TLS certificate and configuration. It keeps signing keys, memory keys, disks and snapshots.

See [Configuration](configuration.md).

## kube-vm-builder

`kube-vm-builder` builds disks from Docker images. See [Images](images.md).

```text
kube-vm-builder [--config PATH] [--builder-socket PATH] COMMAND
```

| Command | Purpose |
|---|---|
| `serve` | Run the builder service |
| `build-disk` | Same as `kubevmctl build-disk` |
| `local-image keygen [--private-key image.key] [--public-key image.pub]` | Create a signing key pair offline |
| `local-image sign IMAGE --key image.key` | Sign a disk offline |
| `local-image verify IMAGE --public-key image.pub` | Verify a disk's signature |

### serve flags

| Flag | Default | Purpose |
|---|---|---|
| `--socket` | `/run/kube-vm-builder/builder.sock` | Unix socket |
| `--remove-stale-socket` | `false` | Remove a leftover socket file at start |
| `--http` | `127.0.0.1:9091` | Web UI and API address (empty disables) |
| `--token` | `$KUBEVM_BUILDER_TOKEN` | Bearer token, at least 32 characters, required for TCP |
| `--tls-cert`, `--tls-key` | | TLS, required for non-loopback addresses |
| `--work-dir` | `/var/lib/kube-vm-builder` | Build workspace |
| `--image-dir` | `/var/lib/kube-vm/base-disks` | Where finished disks are published |
| `--signing-key` | | Private signing key file |
| `--max-size` | `64G` | Largest disk allowed (16M to 1T) |

## See also

- [Running VMs](running-vms.md)
- [Storage](storage.md)
- [Images](images.md)
- [Provisioning](provisioning.md)
- [Configuration](configuration.md)
