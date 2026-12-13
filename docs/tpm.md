# vTPM (virtual TPM)

kube-vm-init can give your guest a software **TPM 2.0**. Programs inside the guest see a normal `/dev/tpm0` and can use it to create keys, seal secrets and record measurements, just as they would on a physical machine.

At a glance:

- The vTPM runs inside the guest's initramfs, as part of kube-vm-init. kube-vm on the host is not involved.
- Turn it on with one kernel parameter: `ginit.vtpm=1` (kept across reboots) or `ginit.vtpm=ephemeral` (thrown away).
- The guest gets `/dev/tpmN` and `/dev/tpmrmN` and can use standard tools such as tpm2-tools.
- Persistent state is saved on the guest's root disk, so the disk image holds TPM secrets.
- It is useful for development, testing and software that expects a TPM. It is not a hardware root of trust.

## What is a TPM?

A **Trusted Platform Module** is a small security chip found in most modern PCs and servers. It can:

- generate and hold keys that never leave the chip
- **seal** secrets so they can only be unsealed in a known state
- keep a running log of what booted, in **Platform Configuration Registers** (PCRs)
- produce random numbers and signed reports (**quotes**) of its PCRs

A **virtual TPM** (vTPM) is software that behaves like that chip. Hypervisors such as QEMU usually provide one from the host. kube-vm takes a different approach: kube-vm-init emulates the TPM inside the guest itself.

## How it works in kube-vm

<!-- diagram: vtpm -->

1. You add `ginit.vtpm=...` to the kernel command line, or to a guest config.
2. After mounting the root disk, kube-vm-init starts a separate vTPM service process.
3. The service opens `/dev/vtpmx`, the Linux **vTPM proxy**, and asks the kernel for a new TPM 2.0 device.
4. The kernel creates `/dev/tpmN` and `/dev/tpmrmN`. Commands sent to them are passed to the service, which answers like a real TPM.
5. kube-vm-init waits up to 30 seconds for the device, then logs `vTPM available as /dev/tpm0 and /dev/tpmrm0`.
6. The guest boots and uses the TPM through the normal kernel driver.

The service stays in the initramfs's own PID and mount namespaces, so the guest cannot see or signal it. Its memory is locked so it is not swapped, and core dumps are turned off.

> [!NOTE]
> kube-vm itself has **no** TPM device, no `--tpm` flag and no TPM setting in the web UI. The vTPM is entirely a kube-vm-init feature, controlled from the guest's kernel command line or guest config.

## Modes

| Setting | Mode | Where state lives | Survives a restart |
| --- | --- | --- | --- |
| not set, `0`, `false`, `no` | Off | — | — |
| `ginit.vtpm=ephemeral` | Ephemeral | Memory only | No |
| `ginit.vtpm=1` (or `true`, `yes`) | Persistent | `/var/lib/ginit/vtpm` on the root disk | Yes |
| `ginit.vtpm=1 ginit.vtpm_state=/path` | Persistent, custom directory | `/path` on the root disk | Yes |

Any other value is logged as invalid and the guest boots without a TPM.

`ginit.vtpm_state` only matters in persistent mode. It must be an absolute path, cannot be `/` and cannot contain `..`.

> [!TIP]
> Use `ephemeral` for throwaway test VMs and CI. Use persistent mode when keys or sealed secrets must outlive a reboot.

## Turning it on

### With the kernel command line

Add the parameter to `--cmdline`. Persistent mode needs a writable root disk:

```bash
kubevmctl start --uid tpm-test --kernel bzImage --initrd initramfs.cpio.gz \
  --block disk.img --nat \
  --cmdline "console=hvc0 newroot=/dev/vda entrypoint=/sbin/init dhcp=true ip=dhcp ginit.vtpm=1" \
  --detach
```

For a throwaway TPM, use `ginit.vtpm=ephemeral` instead.

### With a guest config

Put the options in `params`:

```json
{
  "version": 1,
  "root": "/dev/vda",
  "entrypoint": ["/sbin/init"],
  "params": {
    "ginit.vtpm": "1",
    "ginit.vtpm_state": "/var/lib/myapp/tpm"
  }
}
```

```bash
kubevmctl start --uid tpm-test --kernel bzImage --initrd initramfs.cpio.gz \
  --block disk.img --nat --guest-config guest.json --detach
```

See [Guest init](guest-init.md#guest-config-over-vsock) for the full guest config format.

## Checking it works

Inside the guest, look for the device nodes:

```bash
ls -l /dev/tpm*
```

You should see `/dev/tpm0` and `/dev/tpmrm0`. Use `/dev/tpmrm0` (the resource manager) for everyday tools.

With [tpm2-tools](https://github.com/tpm2-software/tpm2-tools) installed in the guest, try:

```bash
# Ask the TPM for 16 random bytes
tpm2_getrandom --hex 16

# Read the SHA-256 PCR bank
tpm2_pcrread sha256

# List supported algorithms
tpm2_getcap algorithms
```

On the host, check the init logs for the start-up message:

```bash
kubevmctl init-logs tpm-test | grep -i vtpm
```

## Persistence and backups

In persistent mode, the vTPM keeps everything in one file, `state.json`, inside the state directory on the guest's root disk.

- The directory is set to mode `0700` and the file to `0600`.
- It is written safely: to a temporary file, flushed, renamed into place, then the directory is flushed.
- It is saved after every command that changes state, and once more when the guest shuts down.
- Symlinks are not followed, and the file may be up to 4 MiB.

> [!WARNING]
> `state.json` holds the TPM's seeds and passwords. Anyone who can read it can impersonate this TPM. Treat the root disk image, its backups and any copies as secret.

Things to keep in mind:

- **Clean shutdowns matter.** kube-vm-init stops the vTPM service and lets it flush during shutdown. A forced kill skips that final save, although state changes are already saved as they happen.
- **Copying a disk copies the TPM.** Two VMs started from copies of the same disk (or the same base disk with copy-on-write) start with the same TPM identity. Give each VM its own disk if TPM identity matters.
- **Checkpoints.** A checkpoint captures guest memory, which includes the vTPM's in-memory state. Restoring an old checkpoint over a newer disk can leave the two out of step.
- **Ephemeral mode** keeps nothing on disk. Every boot gets a brand new TPM.

## Capabilities

| Area | Supported |
| --- | --- |
| Specification | TPM 2.0 |
| PCRs | 24 |
| Asymmetric keys | RSA; ECC with P-256, P-384 and P-521 |
| Hashes | SHA-1, SHA-256, SHA-384, SHA-512 |
| Other algorithms | HMAC, AES, MGF1, XOR |
| Signing and encryption schemes | RSASSA, RSAPSS, RSAES, OAEP, ECDSA |

Supported commands include:

- **Keys:** CreatePrimary, Create, Load, LoadExternal, EvictControl, context save and load, FlushContext
- **Crypto:** Sign, VerifySignature, RSA encrypt and decrypt, HMAC, Hash, GetRandom, StirRandom
- **Measurements:** PCR Read, Extend, Event and Reset; Quote; Certify; NV_Certify
- **Secrets:** Seal and Unseal; MakeCredential and ActivateCredential
- **NV storage:** define, undefine, read, write, increment, extend, set bits and locks
- **Policy:** PCR, Signed, Secret, NvWritten, Authorize, AuthValue, CommandCode, Locality, OR, Password, GetDigest, Restart
- **Admin:** ReadClock, Clear, HierarchyChangeAuth, dictionary-attack lockout controls, SelfTest, GetCapability

## Limits

| Limit | Value |
| --- | --- |
| Command and response size | 4,096 bytes |
| Open sessions | 3 loaded, 64 active |
| Transient objects | 16 |
| Persistent objects | 32 |
| NV indices | 64 |
| Size of one NV index | 2,048 bytes |
| State file | 4 MiB |

## Security notes

The vTPM is a real TPM 2.0 implementation, but it is not the same as a hardware TPM. Be clear about what it does and does not give you.

| Property | Status |
| --- | --- |
| Hardware-backed | No. Keys live in guest memory and on the guest's disk. |
| Endorsement key (EK) certificate | None. Remote verifiers cannot prove it is a genuine TPM. |
| Measured boot | No. The firmware and kernel are not measured into PCRs before boot. |
| UKI measurements into PCR 11 | Not provided |
| Isolation | The service is hidden from guest processes, but the state file is on the guest's root disk and readable by guest root. |

> [!CAUTION]
> Do not use the vTPM as proof that a VM is trustworthy. Anyone with access to the host, the disk image or root in the guest can read or replace the TPM state.

Good uses:

- testing software that needs a TPM, such as disk encryption or attestation clients
- sealing secrets against accidental copying between VMs that have separate disks
- running [Shirudo](shirudo.md), which needs a TPM

## Using it with Shirudo

[Shirudo](shirudo.md) uses the TPM to record its measurements. kube-vm-init starts the vTPM **before** Shirudo, so Shirudo always finds `/dev/tpm0` ready. A typical command line includes both:

```text
ginit.vtpm=ephemeral ginit.shirudo=init
```

Use `ginit.vtpm=1` instead if measurements and keys must survive a reboot.

## Troubleshooting

When the vTPM cannot start, the guest still boots, just without a TPM. Check the init logs first:

```bash
kubevmctl init-logs <uid>
```

| Symptom or log message | Cause | Fix |
| --- | --- | --- |
| `invalid ginit.vtpm` | A value other than the ones listed above | Use `1`, `ephemeral` or `0` |
| No `/dev/vtpmx` | The guest kernel was built without `CONFIG_TCG_VTPM_PROXY` | Use the kube-vm kernel or turn that option on. Both shipped kernel configs have it. |
| Persistent mode refused | The root disk was not mounted, so there is nowhere to save state | Check `newroot=` and the disk. Or use `ephemeral`. |
| Timed out after 30 seconds | The kernel did not create the device in time | Check the logs for errors from the vTPM service |
| State file errors | Bad permissions, a symlink, or a file larger than 4 MiB | Fix or remove the state directory (this resets the TPM) |
| No `/dev/tpm0` but no errors | `ginit.vtpm` is missing or set to off | Check the command line with `cat /proc/cmdline` in the guest |

## See also

- [Shirudo](shirudo.md)
- [Guest init](guest-init.md)
- [How it works](how-it-works.md)
