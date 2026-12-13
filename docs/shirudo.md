# Shirudo

[Shirudo](https://github.com/shirudo-dev/shirudo) is an eBPF security platform for Linux. kube-vm-init can start it early in boot, before your guest's own init runs, so its protections are in place from the very first guest process.

At a glance:

- Turn it on with `ginit.shirudo=init` (strict) or `ginit.shirudo=try` (diagnostic).
- It needs the Shirudo kernel, the Shirudo initramfs and a prepared root disk, all from the same build.
- It uses the kube-vm-init [vTPM](tpm.md) to record its measurements.
- `bash shirudo/build.sh all` in the kube-vm-init repository builds and tests everything in one go.
- This set-up is for development and testing. It is not a production measured-boot chain.

## What it is

Shirudo uses the kernel's **BPF LSM** (Linux Security Module) to enforce security policy with eBPF programs. In a kube-vm guest, it:

- checks and mounts its signed runtime and config as read-only file systems
- attaches its eBPF security programs and protects its own pinned objects and mounts
- records what it loaded in the TPM, so the state can be attested later
- supports signed live patches (**upatches**) and attestation evidence

Without Shirudo, kube-vm-init runs its own generic **bpffs guard**, which stops the guest from tampering with pinned eBPF objects. When Shirudo starts successfully, kube-vm-init hands this job over to Shirudo.

## Modes

| Setting | Behaviour |
| --- | --- |
| not set | Shirudo does not run. If Shirudo images are found on the root disk, a warning is logged. |
| `ginit.shirudo=init` | Runs `shirudo init`. If it fails, the VM **powers off** (fails closed). |
| `ginit.shirudo=try` | Runs `shirudo init`. If it fails, booting carries on without enforcement. Use this for diagnosis only. |
| any other value | Treated as an error: the VM powers off |

## What you need

| Item | Where it comes from |
| --- | --- |
| Kernel | `output/linux-shirudo-amd64` (Shirudo-patched, with BPF LSM) |
| Initramfs | `output/initramfs-shirudo.cpio.gz` (ginit, BusyBox and a static `shirudo` at `/usr/bin/shirudo`) |
| Root disk | `/var/lib/kube-vm/base-disks/shirudo-verity.img`, made by `build.sh disk` |
| TPM | The kube-vm-init vTPM, with `ginit.vtpm=ephemeral` or `ginit.vtpm=1` |

The kernel, initramfs and runtime must come from the **same build**. Each build creates new development signing keys, so mixing builds fails.

## Build and test

The kube-vm-init repository has one script for everything. You need Docker Engine with Buildx; disk creation also needs `sudo`, `mkfs.ext4` and loop mounts. VM steps need `kubevmctl` and Python 3.

```bash
bash shirudo/build.sh check
JOBS=8 bash shirudo/build.sh build
bash shirudo/build.sh checksums
bash shirudo/build.sh disk
bash shirudo/build.sh start
bash shirudo/build.sh example
bash shirudo/build.sh test
```

| Command | What it does |
| --- | --- |
| `check` | Checks the host has what it needs |
| `build` | Builds the kernels, initramfs images and signed runtime in Docker |
| `checksums` | Verifies the build output |
| `disk` | Builds and publishes the Shirudo base disk |
| `start` | Starts a test VM, by default called `shirudo-vtpm` |
| `example` | Creates signed example upatches and attestation evidence |
| `test` | Loads and unloads an upatch, then verifies attestation |
| `stop` | Deletes the test VM and its overlay |
| `all` | Runs build, disk, start, example and test |

Set `VM_NAME` to use a different VM name. Use the same name for every command.

> [!NOTE]
> The default Ubuntu disk is for development only. It has a user `ubuntu` with password `ubuntu` and passwordless sudo. Set `DOCKERFILE`, `SSH_USER` and `SSH_PASSWORD` to use your own image.

## Start a VM by hand

Installing the base disk does not choose a kernel, initramfs or command line for you. Pick all three:

```bash
sudo kubevmctl start --uid shirudo-manual \
  --kernel "$PWD/output/linux-shirudo-amd64" \
  --initrd "$PWD/output/initramfs-shirudo.cpio.gz" \
  --base-disk shirudo-verity.img \
  --mem 2048 --cpu 2 --nat --vsock 1024 -d \
  --cmdline 'reboot=t hostname=shirudo dhcp=true ip=dhcp dns=8.8.8.8 lsm=bpf bpf.keyring_unsealed=1 dm_verity.keyring_unsealed=1 newroot=/dev/vda entrypoint=/lib/systemd/systemd ginit.vsock_port=1024 ginit.log_port=1025 ginit.vtpm=ephemeral ginit.shirudo=init'
```

The important parts of the command line:

| Option | Why |
| --- | --- |
| `lsm=bpf` | Turns on the BPF LSM that Shirudo uses |
| `bpf.keyring_unsealed=1`, `dm_verity.keyring_unsealed=1` | Lets Shirudo enrol its keys, after which it seals the keyrings |
| `ginit.vtpm=ephemeral` | Gives Shirudo a TPM. Use `ginit.vtpm=1` to keep TPM state across boots. |
| `ginit.shirudo=init` | Runs Shirudo and fails closed |

> [!IMPORTANT]
> Do not add `console=` or `--serial-console` with this kernel. Use the init logs and SSH instead.

## What happens at boot

1. kube-vm-init mounts the root disk and starts the vTPM.
2. It binds the root at `/sysroot`, writes `/etc/initrd-release` and lifts the locked-memory limit, as Shirudo expects in an initrd.
3. It runs `shirudo init` from the initramfs.
4. It checks that Shirudo's mounts are in place: `/run` as tmpfs, `/sys`, securityfs, the runtime and config as read-only ext4, and Shirudo's own bpffs.
5. It hands eBPF protection over from its generic guard to Shirudo.
6. It carries `/run` and `/sys` into the new root and starts systemd. The Shirudo service in the guest takes over the state left by the initrd.

## Interaction with the vTPM

Shirudo records its measurements in the TPM, and kube-vm-init always starts the vTPM before Shirudo. That gives you:

- `TpmMeasured: OK` in `shirudo status`
- signed attestation evidence that can be checked with `build.sh test`

The vTPM has no manufacturer endorsement certificate, so verification pins the attestation key's name instead. PCR 11 has no measured-UKI phase. This is **not** a hardware-backed measured-boot chain. See [vTPM](tpm.md#security-notes) for details.

## Check that it worked

On the host:

```bash
sudo kubevmctl init-logs shirudo-manual
sudo kubevmctl ssh shirudo-manual -l ubuntu --insecure-ignore-host-key
```

Inside the guest:

```bash
cat /proc/cmdline
sudo shirudo status
systemctl status shirudo.service
```

You should see:

- `shirudo init completed` in the init logs
- an active `shirudo.service`
- `Status: ok`, `LsmAttached: OK` and `TpmMeasured: OK` in `shirudo status`

After enforcement starts, use `sudo shirudo` (which points at the authenticated runtime binary), not the packaged `/usr/bin/shirudo`.

## Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| The VM powers off during boot | `ginit.shirudo=init` failed, or the value was invalid. Read the init logs. |
| Empty `/run/shirudo`, `lsm-off`, or `203/EXEC` for Shirudo services | Bootstrap or hand-over did not finish, even if SSH works |
| `/dev/tpm0` exists but `TpmMeasured` is not OK | The TPM is there but Shirudo did not use it. Check Shirudo's own logs. |
| Signature or BTF errors | The kernel, initramfs and runtime are from different builds |
| No console output | Expected. Use `kubevmctl init-logs` and SSH. |

> [!NOTE]
> The kube-vm repository also has an older script, `scripts/shirudo-kernel.sh`, that boots Shirudo's CI kernel with a tiny BusyBox initramfs. That kernel has no `hvc0`, so it needs `console=ttyS0` with `--serial-console`, and interactive serial shells do not work. Prefer the kube-vm-init build described above.

## See also

- [vTPM](tpm.md)
- [Guest init](guest-init.md)
- [Shirudo boot integration guide](https://docs.shirudo.dev/operate/deploy/boot-integration.html)
