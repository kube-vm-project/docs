# Provisioning

This page shows how to put files, SSH keys and secrets into a VM, and how to set up whole groups of VMs with automations. All of it works without mounting the guest's disk.

At a glance:

- `kubevmctl start --file HOST=GUEST` copies files into a fresh CoW overlay before the VM boots.
- `--ssh-access --ssh-user NAME` authorises a generated SSH key, so `kubevmctl ssh vm1` just works.
- `kubevmctl provision-disk` does the same job offline, without the daemon.
- `kubevmctl inject-file` places a read-only file in a running VM's memory, never on its disk.
- Automations start VMs from templates and run shell commands on them over SSH, one step at a time.

## Files at start

`kubevmctl start` can copy files and create directories in the VM's disk before it boots:

```sh
kubevmctl start vm1 --detach --base-disk ubuntu.img \
  --directory /root/.ssh \
  --file ./authorized_keys=/root/.ssh/authorized_keys \
  --owner-uid 0 --owner-gid 0 \
  --file-mode 0600 --directory-mode 0700
```

| Flag | Default | Purpose |
|---|---|---|
| `--file HOST=GUEST` | | Copy a local file to a guest path. Repeatable. |
| `--directory GUEST` | | Create a guest directory, or set its permissions. Repeatable. |
| `--file-mode` | `0600` | Permissions for copied files |
| `--directory-mode` | `0700` | Permissions for directories |
| `--owner-uid` | `0` | Guest owner UID for every entry |
| `--owner-gid` | `0` | Guest owner GID for every entry |

How it works:

- kubevmctl reads the files on **your** machine and sends their contents to the daemon.
- The daemon writes them into a **new** overlay, then boots the VM. The base disk is not touched.
- Existing guest files are never replaced. Choose new paths.
- A start request can carry up to 128 entries and 4 MiB of file data in total.

### Rules

- You need `--base-disk`, or exactly one `--cow-block` whose overlay does not exist yet.
- The base must be a clean, raw ext4 image with no partition table.
- Provisioning cannot be combined with `--snapshot`.
- Starting the same UID again with provisioning creates a new overlay named `NAME.provision-N`. The earlier overlay is kept. Delete the VM first if you want to discard it.
- Provisioned files are not saved in templates. Supply them again for each launch.

In the web UI, the create form has the same options: add files from your browser and directories with paths, permissions and owners.

### API

Add a `provision` array to the start request. File contents are base64-encoded:

```json
{
  "uid": "vm1",
  "base_disk": "ubuntu.img",
  "provision": [
    {"path": "/root/.ssh", "directory": true, "mode": "0700"},
    {"path": "/root/.ssh/authorized_keys", "data": "c3NoLWVkMjU1MTkgQUFBQS4uLgo=", "mode": "0600", "uid": 0, "gid": 0}
  ]
}
```

> [!WARNING]
> Overlays are not encrypted. A secret written to an overlay can be recovered from it later, even after the guest deletes it. For secrets, prefer [inject-file](#memory-only-files).

## SSH access

`--ssh-access` installs the VM's own SSH public key for an **existing** guest account. kube-vm generates a 2048-bit RSA key pair for each VM.

```sh
kubevmctl start vm1 --detach --nat --base-disk ubuntu.img \
  --ssh-access --ssh-user ubuntu
kubevmctl ssh vm1
```

| Flag | Purpose |
|---|---|
| `--ssh-access` | Turn the feature on |
| `--ssh-user NAME` | The guest account, looked up in the image's `/etc/passwd` |
| `--ssh-home PATH` | Choose the account by its home directory instead |

If you give neither `--ssh-user` nor `--ssh-home`, kubevmctl asks for one. Scripts should always pass one.

kube-vm adds the public key to `HOME/.ssh/authorized_keys` in the overlay and keeps any keys already there. The private key stays with the daemon.

It does not create accounts, install an SSH server or change SSH settings. Prepare those in the image. Templates remember the SSH setting and account, but each VM gets its own new key.

### Connecting with SSH

```sh
kubevmctl ssh vm1
kubevmctl ssh vm1 -- uname -a
kubevmctl ssh 10.249.0.2 -l ubuntu
```

Given a UID, `kubevmctl ssh` finds the VM's NAT address and, if SSH access was set up, its username and private key.

| Flag | Default | Purpose |
|---|---|---|
| `-l`, `--user` | | SSH username |
| `-p`, `--port` | `22` | SSH port |
| `-i`, `--identity-file` | | Private key to use instead |
| `--insecure-ignore-host-key` | `false` | Skip host key checking |

| Environment variable | Effect |
|---|---|
| `KUBEVM_SSH_PASSWORD` | Password to try if key login fails |
| `KUBEVM_SSH_ACCEPT_NEW_HOSTS=1` | Accept and save unknown host keys without asking |
| `KUBEVM_SSH_IGNORE_HOST_KEY=1` | Skip host key checking, like `--insecure-ignore-host-key` |

Unknown host keys are confirmed on first connection and saved to `~/.ssh/known_hosts`.

### Getting the key

To use your own SSH client, print the VM's key:

```sh
kubevmctl ssh-key vm1 > vm1.key && chmod 600 vm1.key
kubevmctl ssh-key vm1 --public
```

Without `--public`, the private key is printed.

## Memory-only files

`kubevmctl inject-file` mounts a small, read-only file inside a **running** VM. The contents are held in guest memory and never written to its disk, which makes it a good fit for secrets.

```sh
kubevmctl inject-file --uid vm1 --source ./api-token /run/secrets/api-token
cat token.txt | kubevmctl inject-file --uid vm1 --source - --mode 0440 --guest-gid 1000 /run/secrets/token
```

You'll see `Memory-only file mounted at /run/secrets/api-token`.

| Flag | Default | Purpose |
|---|---|---|
| `--source` | | Local file, or `-` for standard input (required) |
| `--mode` | `0400` | Read-only permissions, such as `0400` or `0440` |
| `--guest-uid` | `0` | Owner UID in the guest |
| `--guest-gid` | `0` | Owner GID in the guest |

Requirements and limits:

- The VM must have been started with `--vsock` and be running kube-vm-init.
- Files can be up to 1 MiB.
- Guest swap must be off, and the host must allow the VM's memory to be locked.
- The guest path must be a clean absolute path.

> [!IMPORTANT]
> Injecting a file permanently disables pause-to-disk and checkpoints for that VM, so the secret can never reach the host's disk.

## Offline provisioning

`kubevmctl provision-disk` writes files into a new overlay on your machine, without the daemon:

```sh
kubevmctl provision-disk \
  --base /srv/disks/base.img --overlay /srv/disks/vm1.overlay \
  --directory /root/.ssh \
  --file ./authorized_keys=/root/.ssh/authorized_keys
```

It prints the overlay path. Then boot with the pair:

```sh
kubevmctl start vm1 --detach --cow-block /srv/disks/base.img=/srv/disks/vm1.overlay
```

| Flag | Default | Purpose |
|---|---|---|
| `--base` | | Raw ext4 base image, opened read-only (required) |
| `--overlay` | | New overlay path; must not exist yet (required) |
| `--file HOST=GUEST` | | Copy a local file. Repeatable. |
| `--directory GUEST` | | Create a directory or set its permissions. Repeatable. |
| `--owner-uid`, `--owner-gid` | `0` | Guest owner of every entry |
| `--file-mode` | `0600` | File permissions |
| `--directory-mode` | `0700` | Directory permissions |

You need at least one `--file` or `--directory`. The rules are the same as at start:

- The base must be a trusted, clean, unmounted raw ext4 image with no partition table.
- Guest paths must be absolute, without `.` or `..`, and must not pass through symlinks.
- Missing parent directories are created with mode `0700`.
- Unusual ext4 features are refused rather than risked.

> [!CAUTION]
> Never provision a disk that a running VM is using.

## Automations

An automation is a saved, repeatable recipe for building a group of VMs. Each **step** starts one or more VMs from a template, waits for SSH, then runs shell commands on each one in order. A typical use is building a cluster: start a control plane, capture its join token, then start workers that use it.

Open **Workspace → Automation** in the web UI to build one. It includes a **K3s cluster example** to start from.

### How a run works

1. Steps run in order. Within a step, VMs are started one at a time.
2. For each VM, kube-vm creates a fresh overlay and SSH key, boots the VM and waits for SSH.
3. Each command runs in its own remote shell. Directory changes and variables do not carry over between commands.
4. A failure, timeout or non-zero exit stops the run. Later VMs are not created.

Only one automation runs at a time per daemon. A run that is active when the daemon restarts is marked `interrupted` and is never resumed automatically.

### Step settings

| Field | Default | Purpose |
|---|---|---|
| `name` | | Step name, used in variables. Cannot be `vm` or `run`. |
| `template` | | ID of a configuration promoted to a template. It must use `base_disk`. |
| `count` | | Number of VMs in this step (at least 1) |
| `user` | | Existing guest account for SSH (required) |
| `host` | NAT address | Guest IP override, for VMs without NAT |
| `port` | `22` | SSH port |
| `host_key` | | Expected host key, `SHA256:...`. Set this or `accept_new_host_key`. |
| `accept_new_host_key` | `false` | Trust the first host key seen instead |
| `ready_timeout_sec` | `300` | How long to wait for SSH (up to 3600) |
| `command_timeout_sec` | `600` | Time limit per command (up to 86400) |
| `overrides` | | Start options to change, such as `mem` or `nics` |
| `commands` | | 1 to 128 commands, each with a `script` and optional `capture` name |

An automation has a name, an optional `id` (generated if missing), up to 64 steps and up to 64 VMs in total. Overrides cannot change the UID, snapshot, SSH access, provisioning, block devices or overlay.

### Variables

Use these in commands, and (except `vm.ip`) in overrides:

| Variable | Value |
|---|---|
| `{{run.id}}` | The run's ID |
| `{{vm.uid}}` | This VM's UID |
| `{{vm.index}}` | This VM's position in its step, starting at 1 |
| `{{vm.mac}}` | A unique MAC address for this VM, starting `02:` |
| `{{vm.ip}}` | This VM's IP address (commands only) |
| `{{STEP.ip}}`, `{{STEP.uid}}` | IP and UID of the last VM in an earlier step |
| `{{STEP.NAME}}` | Captured output of the command named `NAME` in an earlier step |

Captured output is the command's standard output, with surrounding whitespace trimmed. Capture names `ip` and `uid` are reserved. References to unknown or later steps are rejected when you save.

> [!WARNING]
> Variables are pasted into the script as plain text. Quote them carefully, and never use untrusted output in a command.

### Example

```json
{
  "id": "k3s",
  "name": "Small K3s cluster",
  "steps": [
    {
      "name": "control",
      "template": "ubuntu-template-id",
      "count": 1,
      "user": "root",
      "accept_new_host_key": true,
      "commands": [
        {"script": "curl -sfL https://get.k3s.io | sh -"},
        {"script": "cat /var/lib/rancher/k3s/server/node-token", "capture": "token"}
      ]
    },
    {
      "name": "worker",
      "template": "ubuntu-template-id",
      "count": 2,
      "user": "root",
      "accept_new_host_key": true,
      "commands": [
        {"script": "curl -sfL https://get.k3s.io | K3S_URL=https://{{control.ip}}:6443 K3S_TOKEN='{{control.token}}' sh -"}
      ]
    }
  ]
}
```

### API

All automation endpoints need the web API token, even on localhost.

| Request | Purpose |
|---|---|
| `GET /api/v1/automations` | List saved automations and runs |
| `POST /api/v1/automations` | Save an automation (the JSON above) |
| `DELETE /api/v1/automations?id=ID` | Delete a saved automation |
| `POST /api/v1/automations/runs` with `{"id": "ID"}` | Start a run (returns `202`) |
| `DELETE /api/v1/automations/runs?id=RUN_ID` | Cancel a run |

Run status is `running`, `succeeded`, `failed`, `cancelled` or `interrupted`. Standard output and error are each capped at 64 KiB per command.

Cancelling stops further work but does not undo changes or delete VMs. Failed and cancelled VMs are kept so you can inspect them.

> [!NOTE]
> Automations, their output and captured values are stored in `automations.json` beside `saved-configs.json`, readable only by its owner but **not encrypted**. Join tokens and other captured secrets end up there.

## See also

- [Running VMs](running-vms.md)
- [Storage](storage.md)
- [Guest init](guest-init.md)
- [Networking](networking.md)
- [CLI reference](cli-reference.md#provision-disk)
