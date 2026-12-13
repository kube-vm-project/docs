# VM lifecycle

This page explains the states a kube-vm VM can be in and how to move between them. It covers pausing, idle auto-pause, checkpoints, memory encryption, memory balancing, stopping and deleting.

At a glance:

- A VM is always `running`, `idle`, `paused` or `stopped`.
- `kubevmctl pause` freezes a VM in memory. Add `--to-disk` to write its RAM to disk and free host memory.
- With wake on network, any incoming network frame resumes a paused VM automatically.
- `kubevmctl save` and `kubevmctl restore` write and read full checkpoints that survive a daemon restart.
- Memory written to disk is encrypted with AES-256-GCM by default.
- `kubevmctl stop` shuts a VM down but keeps its disks. `kubevmctl delete` removes it for good.

## VM states

`kubevmctl list` and the web UI report one of four states.

| State | Meaning | vCPUs | Guest RAM |
|---|---|---|---|
| `running` | The VM is running normally. | Running | In host memory |
| `idle` | The VM is running, but the activity tracker considers it idle. | Running | In host memory |
| `paused` | The VM is frozen. | Stopped | In host memory, or on disk after `--to-disk` |
| `stopped` | No VMM process is running for this VM. Its disks and settings are kept. | None | Gone |

Starting and stopping are brief internal steps, not reported states. Operations such as disk resize and delete refuse to run while a VM is in the middle of either.

### Transitions

| From | To | How |
|---|---|---|
| (new) | `running` | `kubevmctl start UID --detach` with boot options |
| `running` | `idle` | Automatic, when CPU and network activity drop (see [Idle auto-pause](#idle-auto-pause)) |
| `idle` | `running` | Automatic, when activity returns |
| `running` or `idle` | `paused` | `kubevmctl pause`, or automatically after the activity timeout |
| `paused` | `running` | `kubevmctl resume`, or an incoming network frame with wake on network |
| any | `stopped` | `kubevmctl stop`, the guest shutting itself down, or a daemon restart |
| `stopped` | `running` | `kubevmctl start UID --detach` (a cold boot) |
| `stopped` | (gone) | `kubevmctl delete UID` |

> [!NOTE]
> The daemon keeps an inventory of VMs in `/var/lib/kube-vm/vms/.instances/`. After a daemon restart, recovered VMs appear as `stopped`. They do not start automatically.

### Starting a stopped VM again

Run `start` with the VM's UID and no boot options:

```bash
sudo kubevmctl start my-vm --detach
```

This cold-boots the VM. It keeps its disks, SSH keys, guest config, network interfaces and idle policy. RAM and CPU state are lost, exactly as with a real power cycle.

## Pause and resume

Pausing stops the VM's vCPUs. The guest does not notice; when you resume, it carries on where it left off.

```bash
sudo kubevmctl pause my-vm
sudo kubevmctl resume my-vm
```

`pause` options:

| Flag | Default | What it does |
|---|---|---|
| `--to-disk` | `false` | Writes guest RAM to disk and releases it from the host. |
| `--wake-on-network` | `false` | Resumes the VM automatically when a network frame arrives. |
| `--no-encryption` | `false` | Writes the RAM file in plaintext. Only valid with `--to-disk`. |

If you run `pause` again on a paused VM, you can add options (for example `--to-disk`) but never remove them. To change your mind, resume first and pause again.

### Pause to disk

```bash
sudo kubevmctl pause my-vm --to-disk
```

kube-vm writes the guest's RAM to a private temporary file and gives the memory back to the host. On resume, it reads the RAM back in before the vCPUs restart.

Things to know:

- The file lives under the daemon's `TMPDIR`. Point this at a disk-backed file system, not `tmpfs`, or you save nothing.
- You need roughly the VM's RAM size in free space.
- The file is encrypted unless you pass `--no-encryption`. See [Memory encryption at rest](#memory-encryption-at-rest).
- If reading RAM back fails, the VM stays paused, so you can fix the problem and try again.

> [!IMPORTANT]
> A pause-to-disk file is not a checkpoint. It is lost if the daemon stops. Use [`kubevmctl save`](#checkpoints) when you need state that survives.

### Wake on network

```bash
sudo kubevmctl pause my-vm --to-disk --wake-on-network
```

Any incoming frame on the VM's TAP or NAT interface resumes it, including ARP and broadcast traffic. kube-vm holds the frame that woke the VM and delivers it once RAM is restored, so the first packet is not lost.

Limits:

- vsock traffic does not wake a VM.
- A VM with no network interface must be resumed by hand.

### Pausing from the web UI

Open the VM, then **Details & actions**. You'll find **Pause**, **Pause to disk** and a **Wake on network activity** checkbox. The **Encrypt memory writes** checkbox is on by default; unticking it asks for confirmation.

## Idle auto-pause

kube-vm can pause VMs that are doing nothing, and later move their RAM to disk. This lets you run more VMs than your host has memory for, as long as most are quiet.

<!-- diagram: pause-wake -->

### What counts as idle

The daemon samples every VM once a second. A VM is idle when both are true:

- it uses less than 1% of one host core, summed across all its vCPUs, and
- its TAP and NAT traffic counters have not changed.

While the VM is idle, its state shows as `idle`. Any activity resets the idle period.

### Set a policy at start

| Flag | Default | What it does |
|---|---|---|
| `--activity-timeout` | `0` (off) | Pause the VM after it has been idle this long, for example `5m`. |
| `--activity-disk-timeout` | `0` (off) | Move the paused VM's RAM to disk after it has been idle this long. |
| `--wake-on-network` | `true` | Let incoming frames resume an automatically paused VM. |

```bash
sudo kubevmctl start web1 --detach \
  --kernel /var/lib/kube-vm/kernels/linux-7.3.6-amd64 \
  --initrd /var/lib/kube-vm/ramdisks/initramfs-busybox.cpio.gz \
  --base-disk alpine.img --nat \
  --cmdline "console=hvc0 reboot=t newroot=/dev/vda entrypoint=/bin/sh" \
  --activity-timeout 5m --activity-disk-timeout 15m
```

Both timers count from the start of the same idle period. In this example, the VM pauses after 5 minutes idle and its RAM moves to disk after 15 minutes in total, not 20.

> [!NOTE]
> The disk timeout must be `0` or longer than a non-zero pause timeout.

### Change a policy on a running VM

```bash
sudo kubevmctl activity-timeout web1 --timeout 10m --disk-timeout 1h
```

| Flag | What it does |
|---|---|
| `--timeout` | Required. The new pause timeout. `0` disables auto-pause. |
| `--disk-timeout` | The new RAM-to-disk timeout. |
| `--wake-on-network=false` | Turns off automatic network wake. |

In the web UI, the launch form has **Activity timeout**, **RAM-to-disk timeout** and **Automatic network wake** fields. For a running VM, use the **Idle policy** button.

Things to know:

- Manual pauses do not use the disk timer. Pass `--to-disk` yourself.
- The idle policy is not stored in checkpoints. Restoring over an existing VM keeps that VM's current policy.

## Checkpoints

A checkpoint saves a VM's complete state to files: RAM, CPU and devices, plus its disks. You can restore it later, on the same host or a compatible one, even after the daemon restarts.

<!-- diagram: checkpoint -->

### What a checkpoint contains

- Guest RAM, including the balloon state.
- vCPU registers, extended (XSAVE) state, MSRs and CPUID.
- Interrupt controllers and timers.
- UART (serial) and virtio device state.
- The full logical contents of every disk.

Checkpoints use format version 3. kube-vm can inspect version 1 and 2 files but cannot resume them.

### Save a checkpoint

Create the destination directory first, then save:

```bash
sudo mkdir -p /var/lib/kube-vm/checkpoints
sudo kubevmctl save web1 --path /var/lib/kube-vm/checkpoints/web1.snap
```

This writes two artefacts:

- the state file at `--path`, and
- a sibling storage directory holding copies of the disks.

> [!IMPORTANT]
> Keep the state file and its storage directory together. A checkpoint is useless without both.

### Restore a checkpoint

Restore over the existing VM with the same UID:

```bash
sudo kubevmctl restore web1 --path /var/lib/kube-vm/checkpoints/web1.snap
```

Or start a brand new VM from it:

```bash
sudo kubevmctl start web1-copy --detach \
  --snapshot /var/lib/kube-vm/checkpoints/web1.snap
```

Or run it without the daemon:

```bash
sudo kube-vm --snapshot /var/lib/kube-vm/checkpoints/web1.snap \
  --memory-key-dir /var/lib/kube-vm/keys
```

On restore, kube-vm checks the SHA-256 hash of every disk. Each restore creates a `.kube-vm-restore-*` working directory, which is never deleted automatically. Remove old ones yourself when you no longer need them.

`restore` refuses to overwrite:

- a running VM (`cannot overwrite a running VM`), or
- a VM whose RAM is paused to disk (`cannot overwrite spilled RAM: resume first`).

You cannot combine `--snapshot` with guest config, a disk size or provisioning.

### Inspect a checkpoint

```bash
sudo kubevmctl snapshot inspect /var/lib/kube-vm/checkpoints/web1.snap
```

This prints the path, magic, format version, architecture and storage directory. It also tells you whether the file is resumable on this host, and if not, why. Add `--memory-key-dir DIR` to inspect an encrypted checkpoint with keys from another directory, for example on a machine without the daemon.

### What cannot be checkpointed

| Situation | Notes |
|---|---|
| Nested virtualisation | Refused with `checkpoints are not supported with nested virtualization enabled`. |
| `--vhost` networking | vhost-net devices are not supported. |
| Any vsock device | Includes `--vsock`, [guest config](guest-init.md#guest-config-over-vsock) and the init-log channel, because all three attach a vsock device. |
| A VM whose run loop has exited | There is nothing left to save. |
| After a sensitive file injection, without encryption | Secrets would otherwise land on disk in plaintext. |

### What is not restored

- NAT connection tracking and open TCP connections to the outside world.
- Console sessions.

> [!WARNING]
> A restored copy has the same MAC and IP addresses as the original. Stop the original before running a copy on the same network.

### Host compatibility

kube-vm is conservative. It checks CPU features, XSAVE layout and KVM capabilities before resuming. If the source and target CPUs run at different TSC frequencies, the target needs TSC scaling.

> [!CAUTION]
> A checkpoint is a full machine image. Only restore checkpoints from sources you trust.

## Memory encryption at rest

Whenever kube-vm writes guest RAM to disk, it encrypts it by default. This covers pause-to-disk files (manual and automatic) and checkpoint state files.

At a glance:

- Cipher: AES-256-GCM in authenticated records. Each stream uses its own key, derived with HMAC from your key and a random salt.
- A final record detects truncated files.
- Keys live in `/var/lib/kube-vm/keys` (mode `0700`). Change this with the daemon's `--memory-key-dir` flag or `kube_vm.memory_key_dir` in `/etc/kube-vm/config.json`.
- If no key is active, encrypted writes fail. kube-vm never silently falls back to plaintext.

> [!NOTE]
> Only memory is encrypted. The disk copies in a checkpoint's storage directory are not.

### Manage keys

```bash
sudo kubevmctl memory-key list
sudo kubevmctl memory-key generate
sudo kubevmctl memory-key import ./my-key.bin
sudo kubevmctl memory-key activate <id>
```

| Command | What it does |
|---|---|
| `list` | Shows each key's ID and which one is active. |
| `generate` | Creates a new random key. |
| `import PATH` | Imports exactly 32 raw bytes from a private, regular file (not a symlink). |
| `activate ID` | Makes a key the one used for new writes. |

The first key you generate or import becomes active. Later keys must be activated by hand. Keys are stored as `<fingerprint>.key` (mode `0600`) next to an `active` marker file.

> [!WARNING]
> Keep every old key. kube-vm needs the original key to read older files, and there is no export, delete or disable command.

In the web UI, go to **Manage → Memory encryption**.

### Opting out

`--no-encryption` turns encryption off for a single `pause --to-disk`, `save`, `restore` or `start --snapshot`. It never changes the default. VMs with protected memory or injected secrets always refuse plaintext.

### Limits

Encryption at rest protects files on disk, for example on a stolen drive or in a backup. It does not protect against someone with root on the running host. Disable swap or use encrypted swap so guest RAM does not leak there.

## Memory balancing

Memory balancing lets kube-vm take unused memory back from guests when the host runs low, and give it back later. It uses the virtio balloon device.

```bash
sudo kubevmctl start web1 --detach \
  --kernel /var/lib/kube-vm/kernels/linux-7.3.6-amd64 \
  --initrd /var/lib/kube-vm/ramdisks/initramfs-busybox.cpio.gz \
  --base-disk alpine.img --nat \
  --cmdline "console=hvc0 reboot=t newroot=/dev/vda entrypoint=/bin/sh" \
  --mem 4096 --memory-balancing --memory-min 1024
```

| Flag | What it does |
|---|---|
| `--mem` | The VM's maximum memory in MiB. |
| `--memory-balancing` | Turns on the balloon. |
| `--memory-min` | The floor in MiB. Defaults to half of `--mem`. Needs `--memory-balancing`. |

The guest kernel needs `CONFIG_VIRTIO_BALLOON`.

### How it works

1. Every 5 seconds, the daemon looks at running VMs whose balloon driver is ready and has reported stats in the last 15 seconds.
2. It keeps a host reserve of 256 MiB or 10% of host memory, whichever is larger.
3. When free memory drops below the reserve, it reclaims up to 64 MiB per guest per round, never going below `--memory-min`.
4. When free memory is above the reserve plus 128 MiB, it gives memory back.

Paused VMs are left alone. Checkpoints keep the balloon state.

Check the status with:

```bash
sudo kubevmctl examine web1 --json | jq .memory_balloon
```

> [!NOTE]
> Balancing makes overcommit friendlier, but it cannot guarantee it is safe. If every guest needs its memory at once, the host can still run out.

Templates can turn balancing on. To turn it off for one launch, use `kubevmctl template start NAME --memory-balancing=false`.

## Stopping and deleting

| | `kubevmctl stop` | `kubevmctl delete` |
|---|---|---|
| Works on | Running, idle or paused VMs | Fully stopped VMs only |
| VMM process | Shut down | Already gone |
| Managed CoW overlays | Kept | Removed |
| Inventory record | Kept, VM shows as `stopped` | Removed |
| Can start again? | Yes, with `kubevmctl start UID --detach` | No |

### Stop a VM

```bash
sudo kubevmctl stop web1
```

You can pass several UIDs at once.

### Delete a VM

```bash
sudo kubevmctl delete web1
```

`remove` and `rm` are aliases. Delete removes the VM's managed overlays in its own VM directory and its inventory record. It keeps base images, overlays you supplied yourself, raw disks, checkpoints and templates.

> [!CAUTION]
> `delete` does not ask for confirmation. If it fails part-way, run it again.

> [!TIP]
> Commands that act on an existing VM accept a unique UID prefix, so `kubevmctl stop web` works if only one VM starts with `web`. `start` always uses the literal UID.

## See also

- [Running VMs](running-vms.md)
- [Storage](storage.md)
- [Growing disks](growing-disks.md)
- [Networking](networking.md)
- [Guest config](guest-init.md#guest-config-over-vsock)
- [HTTP API reference](api-reference.md#vms)
