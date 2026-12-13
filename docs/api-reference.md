# HTTP API reference

This page lists every route of the kube-vm HTTP API, which the web UI also uses. It covers authentication, TLS, common conventions and the request and response fields for each route.

At a glance:

- Base URL: `https://127.0.0.1:9090/api/v1`.
- Authenticate with the web token: `Authorization: Bearer <token>`, `X-Auth-Token: <token>` or `?token=<token>`.
- The certificate is self-signed. Use `curl --cacert` with kube-vm's certificate, or `-k` for quick tests.
- Every response is JSON with an `ok` field. Failures add an `error` string.

## Before you start

### Base URL

The daemon serves the web UI and API on `127.0.0.1`, port `9090`, by default. All API routes start with `/api/v1`. Starting the daemon with `--web-port 0` turns off both the web UI and the API.

### Find your token

The installer writes a random token to the daemon's configuration file:

```bash
export TOKEN=$(sudo jq -r .kube_vm.web_token /etc/kube-vm/config.json)
```

### Authentication

When a token is configured, every API request must include it. Use any one of these:

| Method | Example |
|---|---|
| `Authorization` header | `Authorization: Bearer $TOKEN` |
| `X-Auth-Token` header | `X-Auth-Token: $TOKEN` |
| Query parameter | `?token=$TOKEN` |

The `Authorization` header also accepts the raw token without `Bearer`. Prefer a header: query strings can end up in logs and browser history.

A request without a valid token gets `401`:

```json
{"ok": false, "error": "unauthorized"}
```

> [!NOTE]
> There is one exception. `GET /api/v1/console/poll` with `console_mode=ro` works without a token, so read-only console share links can work.

Some route groups always need a token, even if the rest of the API runs without one: memory keys, automations, agentic and switch routes return `503` when no token is configured, and the builder proxy returns `404`.

### TLS

kube-vm generates a self-signed ECDSA P-256 certificate, valid for one year, for `localhost`, `127.0.0.1` and `::1`. Its path is in the configuration file:

```bash
export CERT=$(sudo jq -r .kube_vm.tls_cert /etc/kube-vm/config.json)
```

Use it to verify the server:

```bash
sudo curl --cacert "$CERT" -H "Authorization: Bearer $TOKEN" https://127.0.0.1:9090/api/v1/vms
```

For a quick test you can skip verification with `-k` instead. The examples on this page use `-k` to stay short.

### Conventions

- **JSON everywhere.** Responses are JSON objects with `ok: true` or `ok: false` and an `error` message.
- **Strict bodies.** Most routes that take JSON reject unknown fields and trailing data (`expected exactly one JSON object`).
- **UIDs.** Always pass the full VM UID. Routes such as delete, disk resize and init logs need an exact match.
- **Wrong method.** Returns `405` with `method not allowed`. Some routes also send an `Allow` header.
- **Server errors.** An internal panic returns `500` with `internal server error`.

Common status codes:

| Code | Meaning |
|---|---|
| `200` | Success. |
| `202` | Accepted. Used when an automation run starts. |
| `400` | Bad input, or the operation failed for a reason you can fix. |
| `401` | Missing or wrong token. |
| `403` | Forbidden, for example a key import over plain HTTP. |
| `404` | The VM, session or resource does not exist. |
| `405` | Wrong HTTP method. |
| `409` | Conflict with the VM's current state. |
| `429` | Too many open shells. |
| `500` | The operation failed inside the daemon. |
| `501` | The feature is not available in this daemon. |
| `502` | A backend (VM socket, switch, builder) could not be reached. |
| `503` | The feature needs configuration that is missing, usually the web token. |

## Route summary

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/v1/vms` | List VMs and daemon details. |
| `POST` | `/api/v1/vms/start` | Start a new VM or restart a stopped one. |
| `POST` | `/api/v1/vms/stop` | Stop a VM. |
| `DELETE` | `/api/v1/vms/delete` | Delete a stopped VM. |
| `POST` | `/api/v1/vms/pause` | Pause a VM. |
| `POST` | `/api/v1/vms/resume` | Resume a paused VM. |
| `POST` | `/api/v1/vms/save` | Save a checkpoint. |
| `POST` | `/api/v1/vms/restore` | Restore a checkpoint over a VM. |
| `POST` | `/api/v1/vms/activity-timeout` | Change a VM's idle policy. |
| `POST` | `/api/v1/vms/disk-resize` | Grow a CoW disk. |
| `GET` | `/api/v1/vms/init-logs` | Read guest init logs. |
| `POST`, `DELETE` | `/api/v1/vms/port` | Open or revoke a guest port proxy URL. |
| `GET` | `/api/v1/boot/artifacts` | List kernels and ramdisks. |
| `GET` | `/api/v1/disks/base` | List base disks. |
| `GET`, `POST`, `DELETE` | `/api/v1/configs/global` | Manage saved configurations and templates. |
| `POST` | `/api/v1/configs/promote` | Turn a saved configuration into a template. |
| `GET` | `/api/v1/stats` | Daemon statistics. |
| `POST` | `/api/v1/console/open` | Open a console session. |
| `GET` | `/api/v1/console/poll` | Read console output. |
| `POST` | `/api/v1/console/input` | Send console input. |
| `POST` | `/api/v1/console/close` | Close a console session. |
| `GET`, `POST`, `DELETE` | `/api/v1/switch/ports` | Manage switch registrations. |
| `GET`, `POST` | `/api/v1/memory-keys` | Manage memory encryption keys. |
| `GET`, `POST`, `DELETE` | `/api/v1/automations` | Manage automation definitions. |
| `POST`, `DELETE` | `/api/v1/automations/runs` | Start or cancel automation runs. |
| various | `/api/v1/agentic/...` | Agentic sessions, vault, prompts and audit. |
| `POST`, `GET` | `/api/v1/builder/api/...` | Proxy to the image builder. |

## VMs

### List VMs

`GET /api/v1/vms`

Returns every VM the daemon knows about, plus daemon details.

```bash
curl -k -H "Authorization: Bearer $TOKEN" https://127.0.0.1:9090/api/v1/vms
```

```json
{"ok": true, "daemon": {...}, "vms": [{"uid": "web1", "state": "running", ...}]}
```

Each VM's `state` is `running`, `idle`, `paused` or `stopped`. VMs also report their idle policy as `activity_timeout`, `activity_disk_timeout` and `wake_on_network`. See [Lifecycle](lifecycle.md#vm-states).

### Start a VM

`POST /api/v1/vms/start`

Starts a VM. The body is JSON (`Content-Type: application/json`) or a form, up to 24 MiB.

- Send only `uid` to cold-boot an existing stopped VM with its saved settings.
- Send an empty body to start a VM with the daemon's default payload.

```bash
curl -k -X POST https://127.0.0.1:9090/api/v1/vms/start \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{
    "uid": "web1",
    "kernel": "/var/lib/kube-vm/kernels/linux-7.3.6-amd64",
    "initrd": "/var/lib/kube-vm/ramdisks/initramfs-busybox.cpio.gz",
    "base_disk": "alpine.img",
    "nat": true,
    "mem": 1024,
    "cpu": 1,
    "cmdline": "console=hvc0 reboot=t newroot=/dev/vda entrypoint=/bin/sh"
  }'
```

```json
{"ok": true, "uid": "web1"}
```

Errors return `400`.

#### Boot fields

| Field | Type | Description |
|---|---|---|
| `uid` | string | VM UID. |
| `kernel` | string | Path to the guest kernel. |
| `initrd` | string | Path to the initial ramdisk. |
| `uki` | string | Path to a unified kernel image. Can't be combined with `kernel`, `initrd`, `firmware` or `snapshot`. |
| `firmware` | string | Path to firmware (experimental). |
| `iso` | string | Path or URL of an ISO image, attached read-only. |
| `cmdline` | string | Kernel command line. |
| `serial_console` | bool | Use the serial console. |

#### Sizing fields

| Field | Type | Description |
|---|---|---|
| `mem` | int | Memory in MiB. Default `1024`. The maximum when balancing is on. |
| `cpu` | int | Number of vCPUs. Default `1`. |
| `memory_balancing` | bool | Turn on the balloon. See [Memory balancing](lifecycle.md#memory-balancing). |
| `memory_min` | int | Balloon floor in MiB. Needs `memory_balancing`. |
| `nested_virtualization` | bool | Expose virtualisation to the guest. Prevents checkpoints. |

#### Idle policy fields

| Field | Type | Description |
|---|---|---|
| `activity_timeout` | string | Pause after this idle duration, for example `"5m"`. `"0"` turns it off. |
| `activity_disk_timeout` | string | Move RAM to disk after this idle duration. |
| `wake_on_network` | bool | Let incoming frames resume an automatically paused VM. Default `true`. |

#### Snapshot fields

| Field | Type | Description |
|---|---|---|
| `snapshot` | string | Start from a checkpoint file. Can't be combined with `guest_config`, `disk_size` or `provision`. |
| `no_encryption` | bool | Read a plaintext checkpoint. Only valid with `snapshot`. |

#### Network fields

| Field | Type | Description |
|---|---|---|
| `nat` | bool | Add a user-space NAT interface. |
| `tap` | string | Add a TAP interface with this name. |
| `vhost` | bool | Use vhost-net for the TAP interface. |
| `mac` | string | Guest MAC address. |
| `switch` | bool | Register the TAP interface with kube-vm-switch. Needs a switch socket and the web token. |
| `nics` | array | Several interfaces. Each item has `tap`, `nat`, `vhost`, `mac` and `switch`. |
| `network_uid` | string | Network identity to use. |
| `egress` | object | Egress filter: `{"mode", "domains", "allow_private"}`. Needs exactly one NAT interface. |

In each `nics` item, set either `nat` or `tap`, not both. `vhost` needs `tap`.

#### vsock fields

| Field | Type | Description |
|---|---|---|
| `vsock` | int | Enable vsock with this port. |
| `vsock-cid` | int | Guest context ID. Note the hyphen. |

#### Disk fields

| Field | Type | Description |
|---|---|---|
| `base_disk` | string | Base disk name. kube-vm creates a CoW overlay. |
| `block` | array or string | Block specifications, as for `--block`. |
| `cow_base` | string | CoW base image. Needs `cow_overlay`, unless `auto_cow` is set. |
| `cow_overlay` | string | CoW overlay path. |
| `auto_cow` | bool | Create managed overlays for writable local block images. |
| `disk_size` | string or int | Grow the root CoW disk to at least this size, for example `"10G"` or a number of bytes. |
| `io_uring_block` | bool | Use io_uring for block I/O. |
| `io_uring_queue_depth` | int | io_uring queue depth, `1` to `256`. `0` means `32`. |

See [Storage](storage.md) and [Growing disks](growing-disks.md).

#### Provisioning fields

| Field | Type | Description |
|---|---|---|
| `provision` | array | Files to write into the disk before boot. Each item has `path`, `data` (base64), `mode`, `uid`, `gid` and `directory`. |
| `ssh_access` | object | Set up SSH access: `{"user", "home"}`. |
| `guest_config` | object | Guest configuration delivered over vsock. See [Guest config](guest-init.md#guest-config-over-vsock). |

See [Provisioning](provisioning.md).

### Stop a VM

`POST /api/v1/vms/stop?uid=<uid>`

`uid` can also be a form field.

```bash
curl -k -X POST -H "Authorization: Bearer $TOKEN" \
  "https://127.0.0.1:9090/api/v1/vms/stop?uid=web1"
```

```json
{"ok": true, "uid": "web1"}
```

Returns `400` if `uid` is missing and `500` if stopping fails.

### Delete a VM

`DELETE /api/v1/vms/delete?uid=<uid>`

Deletes a fully stopped VM and its managed CoW overlays. Base images, your own overlays, raw disks, checkpoints and configurations are kept.

```bash
curl -k -X DELETE -H "Authorization: Bearer $TOKEN" \
  "https://127.0.0.1:9090/api/v1/vms/delete?uid=web1"
```

| Status | Meaning |
|---|---|
| `200` | Deleted. Returns `{"ok": true, "uid": "web1"}`. |
| `400` | `uid` missing. |
| `409` | The VM is not stopped, or a storage conflict. |
| `501` | Deletion not available. |

### Pause a VM

`POST /api/v1/vms/pause`

Fields can come from a JSON body, a form or the query string. The body is limited to 4096 bytes.

| Field | Type | Default | Description |
|---|---|---|---|
| `uid` | string | | Required. |
| `to_disk` | bool | `false` | Write RAM to disk. |
| `wake_on_network` | bool | `false` | Resume on incoming network frames. |
| `no_encryption` | bool | `false` | Write RAM in plaintext. Needs `to_disk`. |

Booleans are strict: in forms and query strings they must be exactly `true` or `false`, and each field may appear only once.

```bash
curl -k -X POST https://127.0.0.1:9090/api/v1/vms/pause \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"uid": "web1", "to_disk": true, "wake_on_network": true}'
```

Returns `500` if pausing fails and `501` if it is not supported.

### Resume a VM

`POST /api/v1/vms/resume?uid=<uid>`

```bash
curl -k -X POST -H "Authorization: Bearer $TOKEN" \
  "https://127.0.0.1:9090/api/v1/vms/resume?uid=web1"
```

Returns `{"ok": true, "uid": "web1"}`, or `500` if resuming fails.

### Save and restore checkpoints

`POST /api/v1/vms/save`
`POST /api/v1/vms/restore`

Fields can come from the query string, a form or a JSON body.

| Field | Type | Description |
|---|---|---|
| `uid` | string | Required. |
| `path` | string | Required. Path of the checkpoint state file. |
| `no_encryption` | bool | Write or read a plaintext checkpoint. |

```bash
curl -k -X POST https://127.0.0.1:9090/api/v1/vms/save \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"uid": "web1", "path": "/var/lib/kube-vm/checkpoints/web1.snap"}'
```

```json
{"ok": true, "uid": "web1", "path": "/var/lib/kube-vm/checkpoints/web1.snap"}
```

Returns `400` for missing fields and `500` if the operation fails. See [Checkpoints](lifecycle.md#checkpoints).

### Change the idle policy

`POST /api/v1/vms/activity-timeout`

| Field | Type | Description |
|---|---|---|
| `uid` | string | Required. |
| `activity_timeout` | string | Required. Pause timeout, for example `"5m"`. `"0"` turns it off. |
| `activity_disk_timeout` | string | RAM-to-disk timeout. Default `"0"`. |
| `wake_on_network` | bool | Default `true`. |

```bash
curl -k -X POST https://127.0.0.1:9090/api/v1/vms/activity-timeout \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"uid": "web1", "activity_timeout": "5m", "activity_disk_timeout": "15m"}'
```

```json
{"ok": true, "activity_timeout": "5m0s", "activity_disk_timeout": "15m0s", "wake_on_network": true}
```

### Grow a disk

`POST /api/v1/vms/disk-resize`

Grows a writable CoW disk. It works on running and stopped VMs.

| Field | Type | Description |
|---|---|---|
| `uid` | string | Required. |
| `size` | string or int | Required. New size, for example `"10G"`, or a number of bytes. |
| `disk` | int | Zero-based block index. Needed when the VM has several CoW disks. |

```bash
curl -k -X POST https://127.0.0.1:9090/api/v1/vms/disk-resize \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"uid": "web1", "size": "10G"}'
```

```json
{
  "ok": true,
  "uid": "web1",
  "disk_resize": {
    "uid": "web1",
    "disk": 0,
    "block": "cow:...&size=10737418240",
    "previous_bytes": 3221225472,
    "size_bytes": 10737418240,
    "live": true
  }
}
```

`live` is `true` when a running guest was told about the new size, and `false` when a stopped VM's overlay grew for its next start. You still need to grow the file system inside the guest.

| Status | Meaning |
|---|---|
| `400` | Bad or unknown fields, or an invalid size. |
| `409` | Unknown VM, shrinking, a paused, starting or stopping VM, or a shared overlay. |
| `501` | Resizing not available. |

See [Growing disks](growing-disks.md).

### Read guest init logs

`GET /api/v1/vms/init-logs?uid=<uid>&after=<seq>`

Returns log records that kube-vm-init sent over vsock.

```bash
curl -k -H "Authorization: Bearer $TOKEN" \
  "https://127.0.0.1:9090/api/v1/vms/init-logs?uid=web1&after=0"
```

```json
{
  "ok": true,
  "uid": "web1",
  "init_logs": {
    "enabled": true,
    "port": 1025,
    "started": "...",
    "entries": [{"seq": 1, "received": "...", "time": "...", "level": "INFO", "msg": "...", "attrs": "...", "truncated": false}],
    "dropped": 0,
    "next": 12
  }
}
```

- Pass the previous `next` as `after` to get only newer records.
- If `started` changes, the VM was started again. Reset `after` to `0`.
- `enabled: false` means the VM has no guest log channel.

Returns `400` for a missing `uid` or a bad `after`, `404` for an unknown VM and `501` if not available. See [Guest init](guest-init.md).

### Open a guest port

`POST /api/v1/vms/port?uid=<uid>&port=<port>`

Creates a private URL that proxies HTTP to a TCP port inside the guest. The URL stays valid for 15 minutes.

```bash
curl -k -X POST -H "Authorization: Bearer $TOKEN" \
  "https://127.0.0.1:9090/api/v1/vms/port?uid=web1&port=8080"
```

```json
{"ok": true, "url": "/vm-port/<id>/"}
```

Revoke it early with `DELETE /api/v1/vms/port?id=<id>`.

> [!WARNING]
> Anyone with the URL can reach the guest port until it expires. Treat it like a password.

## Boot artefacts and disks

### List kernels and ramdisks

`GET /api/v1/boot/artifacts`

```bash
curl -k -H "Authorization: Bearer $TOKEN" https://127.0.0.1:9090/api/v1/boot/artifacts
```

```json
{
  "ok": true,
  "kernels": ["/var/lib/kube-vm/kernels/linux-7.3.6-amd64"],
  "ramdisks": ["/var/lib/kube-vm/ramdisks/initramfs-busybox.cpio.gz"],
  "unified_kernels": []
}
```

Paths are absolute and sorted. Symlinks and `.sig` and `.manifest` files are left out. Returns `500` if a directory can't be read and `501` if not available.

### List base disks

`GET /api/v1/disks/base`

Returns `{"ok": true, "disks": [...]}`, the images in the base-disk library. See [Storage](storage.md).

## Configurations and templates

Saved configurations store a VM start payload under a name. A configuration whose `source` is `template` is a template.

### List configurations

`GET /api/v1/configs/global`

Returns `{"ok": true, "configs": [...]}`. The built-in `global-default` entry is read-only.

### Save a configuration

`POST /api/v1/configs/global`

| Field | Type | Description |
|---|---|---|
| `id` | string | Optional. Omit to create; give an existing ID to update. |
| `name` | string | Required. |
| `payload` | object | Required. A start payload, as for `/vms/start`. |
| `source` | string | `saved` (default), `template` or `recent`. |

The payload is validated. It can't contain `no_encryption` or `provision`.

```bash
curl -k -X POST https://127.0.0.1:9090/api/v1/configs/global \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"name": "small-alpine", "payload": {"base_disk": "alpine.img", "nat": true, "mem": 512}}'
```

Returns `{"ok": true, "config": {...}}` with the generated `id`, timestamps and `source`.

### Delete a configuration

`DELETE /api/v1/configs/global?id=<id>`

Returns `{"ok": true, "id": "<id>"}`.

### Promote to a template

`POST /api/v1/configs/promote`

```bash
curl -k -X POST https://127.0.0.1:9090/api/v1/configs/promote \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"id": "saved-1700000000000000000"}'
```

Returns `{"ok": true, "config": {...}}` with `source` set to `template`.

## Statistics

`GET /api/v1/stats`

Returns `{"ok": true, "daemon": {...}}` with daemon statistics.

## Console

The console API lets you read and write a VM's console over HTTP. Open a session, poll for output, send input, then close it.

| Method | Path | Parameters | Returns |
|---|---|---|---|
| `POST` | `/api/v1/console/open` | `uid` | `{"ok", "session_id", "uid"}` |
| `GET` | `/api/v1/console/poll` | `id`, `offset` | `{"ok", "closed", "data_b64", "offset"}` |
| `POST` | `/api/v1/console/input` | `id`; raw body, up to 8192 bytes | `{"ok"}` |
| `POST` | `/api/v1/console/close` | `id` | `{"ok"}` |

Example:

```bash
SID=$(curl -sk -X POST -H "Authorization: Bearer $TOKEN" \
  "https://127.0.0.1:9090/api/v1/console/open?uid=web1" | jq -r .session_id)

curl -k -X POST -H "Authorization: Bearer $TOKEN" --data-binary $'uname -a\n' \
  "https://127.0.0.1:9090/api/v1/console/input?id=$SID"

curl -sk -H "Authorization: Bearer $TOKEN" \
  "https://127.0.0.1:9090/api/v1/console/poll?id=$SID&offset=0" | jq -r .data_b64 | base64 -d
```

- Output is base64 in `data_b64`. Pass the returned `offset` to the next poll.
- `open` returns `502` if the VM's console socket can't be reached.
- Unknown sessions return `404`.

## Switch

These routes manage [kube-vm-switch](switch.md) registrations. They need a configured switch socket and the web token, and return `503` otherwise.

| Method | Path | Body | Purpose |
|---|---|---|---|
| `GET` | `/api/v1/switch/ports` | | List registrations. |
| `POST` | `/api/v1/switch/ports` | `{"uid", "nic_index", "guest_mac"}` | Connect a VM NIC. |
| `DELETE` | `/api/v1/switch/ports` | `{"uid", "nic_index"}` | Disconnect a VM NIC. |

- `GET` returns `{"ok": true, "ports": [...]}`. Each port has `id`, `interface`, `mac`, `ifindex` and, optionally, `cleanup_pending`.
- `nic_index` is a zero-based index into the VM's network interfaces. kube-vm works out the TAP name.
- `guest_mac` is optional. If given, it must match the guest's MAC.
- A listing error returns `502`. Other errors return `400`.

```bash
curl -k -X POST https://127.0.0.1:9090/api/v1/switch/ports \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"uid": "web1", "nic_index": 0}'
```

## Memory keys

`GET /api/v1/memory-keys`
`POST /api/v1/memory-keys`

Manage the keys used for [memory encryption at rest](lifecycle.md#memory-encryption-at-rest). These routes need the web token (`503` without one) and send `Cache-Control: no-store`.

`POST` bodies (up to 4096 bytes):

| Body | What it does |
|---|---|
| `{"operation": "generate"}` | Creates a new key. |
| `{"operation": "import", "key": "<base64>"}` | Imports a 32-byte key, base64-encoded. Only allowed over HTTPS; returns `403` otherwise. |
| `{"operation": "activate", "id": "<id>"}` | Makes a key active. |

Both methods return the key status:

```json
{"ok": true, "memory_keys": {"configured": true, "enabled": true, "active": "<id>", "keys": [{"id": "<id>"}]}}
```

```bash
curl -k -X POST https://127.0.0.1:9090/api/v1/memory-keys \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"operation": "generate"}'
```

Failures return a generic `400`, so no key details leak.

## Automations

Automations create groups of VMs from templates and run commands on them over SSH, in order. Later steps can use output captured by earlier ones. These routes need the web token and return `503` without it. Bodies are up to 1 MiB, and unknown fields are rejected.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/v1/automations` | List definitions and runs. Returns `{"ok", "automations", "runs"}`. |
| `POST` | `/api/v1/automations` | Create or update a definition. Returns `{"ok", "automation"}`. |
| `DELETE` | `/api/v1/automations?id=<id>` | Delete a definition. Runs and VMs are kept. |
| `POST` | `/api/v1/automations/runs` | Start a run with `{"id": "<automation-id>"}`. Returns `202` and `{"ok", "run"}`. |
| `DELETE` | `/api/v1/automations/runs?id=<run-id>` | Cancel a running run. |

Only one run can be active at a time. Poll `GET /api/v1/automations` for progress.

### Definition fields

| Field | Type | Description |
|---|---|---|
| `id` | string | Omit to create; give the saved ID to update. |
| `name` | string | Definition name. |
| `steps` | array | Ordered steps. |

Each step:

| Field | Type | Description |
|---|---|---|
| `name` | string | Step name. Used to reference captured values. |
| `template` | string | Template ID (a configuration with `source: template`). |
| `count` | int | Number of VMs to create. |
| `overrides` | object | Start payload fields to override. Can use `{{vm.*}}` variables. |
| `user` | string | SSH user. |
| `host` | string | Override the guest IP. |
| `port` | int | SSH port. |
| `host_key` | string | Expected host key fingerprint (`SHA256:...`). |
| `accept_new_host_key` | bool | Trust the first host key seen. You need this or `host_key`. |
| `ready_timeout_sec` | int | How long to wait for SSH. |
| `command_timeout_sec` | int | Time limit per command. |
| `commands` | array | Commands to run. Each has `script` (up to 64 KiB) and an optional `capture` name. |

### Example: a small Kubernetes cluster

This definition creates one control-plane node, captures its join command and then creates two workers that run it. It assumes your template already has Kubernetes installed.

```json
{
  "name": "Bootstrap then join workers",
  "steps": [
    {
      "name": "control",
      "template": "saved-kubernetes-template",
      "count": 1,
      "user": "root",
      "accept_new_host_key": true,
      "overrides": {"mem": 2048, "cpu": 2},
      "commands": [
        {"script": "kubeadm init"},
        {"script": "kubeadm token create --print-join-command", "capture": "join"}
      ]
    },
    {
      "name": "workers",
      "template": "saved-kubernetes-template",
      "count": 2,
      "user": "root",
      "accept_new_host_key": true,
      "commands": [{"script": "{{control.join}}"}]
    }
  ]
}
```

## Agentic

These routes back [agentic VMs](agentic-vms.md). They all need the web token and return `503` if no token or agentic store is configured. They are never reachable through read-only console links.

- Bodies are strict JSON.
- "Not found" errors return `404`. Other errors return `400`.
- Actions are audited with the actor `web:<client-ip>`.

### Overview

`GET /api/v1/agentic`

Returns `{"ok", "catalog", "sessions", "secrets", "presets"}`.

### Vault secrets

| Method | Path | Body or parameters | Returns |
|---|---|---|---|
| `GET` | `/api/v1/agentic/secrets` | | `{"ok", "secrets"}` (metadata only) |
| `POST` | `/api/v1/agentic/secrets` | `{"name", "env", "description", "value"}`, up to 128 KiB | `{"ok", "secret"}` |
| `DELETE` | `/api/v1/agentic/secrets` | `?name=` | `{"ok"}` |

```bash
curl -k -X POST https://127.0.0.1:9090/api/v1/agentic/secrets \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"name": "anthropic", "env": "ANTHROPIC_API_KEY", "value": "<your-key>"}'
```

### Sessions

| Method | Path | Body or parameters | Returns |
|---|---|---|---|
| `GET` | `/api/v1/agentic/sessions` | Optional `?id=` | `{"ok", "sessions"}`, or `{"ok", "session"}` with `id` |
| `POST` | `/api/v1/agentic/sessions` | Create request, up to 1 MiB | `{"ok", "session"}` |
| `DELETE` | `/api/v1/agentic/sessions` | `?id=` | `{"ok"}` |
| `POST` | `/api/v1/agentic/sessions/inject` | `?id=` | `{"ok", "session"}` |
| `GET` | `/api/v1/agentic/sessions/log` | `?id=&offset=` | `{"ok", "data", "offset", "done"}` |
| `GET` | `/api/v1/agentic/sessions/models` | `?id=&agent=&refresh=1` | `{"ok", "agent", "models", "sources", "fetched_at", "cached"}` |

Create request fields:

| Field | Type | Description |
|---|---|---|
| `name` | string | Session name. The VM UID becomes `agent-<name>`. |
| `agents` | array | Agent IDs: `copilot`, `claude`, `codex`, `gemini`, `openclaw`. |
| `payload` | object | VM start payload, for example `base_disk`, `mem` and `cpu`. |
| `ssh_user` | string | Guest user that runs the agents. |
| `secrets` | array | Vault keys to inject: `[{"name", "env"}]`. |
| `secret_transport` | string | `auto`, `vsock` or `ssh`. |
| `protect_memory` | bool | Lock and protect guest memory. |
| `egress` | object | `{"mode", "domains", "allow_private"}`. |
| `install` | string | `missing`, `always` or `never`. |
| `host_key` | string | Expected SSH host key fingerprint. |
| `repository` | string | `https://` repository to clone. |
| `workdir` | string | Working directory, relative to the user's home. |

> [!NOTE]
> The API does not add the agents' model API domains for you, unlike `kubevmctl agent create`. List them in `egress.domains`. You can find them in each agent's `runtime_domains` in `GET /api/v1/agentic`.

```bash
curl -k -X POST https://127.0.0.1:9090/api/v1/agentic/sessions \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{
    "name": "demo",
    "agents": ["claude"],
    "payload": {"base_disk": "agentic.img", "mem": 4096, "cpu": 2},
    "secrets": [{"name": "anthropic", "env": "ANTHROPIC_API_KEY"}],
    "egress": {"mode": "allowlist", "domains": ["anthropic.com", "claude.ai"]},
    "install": "never"
  }'
```

### Egress policy

| Method | Path | Body | Returns |
|---|---|---|---|
| `GET` | `/api/v1/agentic/sessions/egress?id=` | | `{"ok", "active", "policy", "decisions", "stats"}` |
| `PUT` | `/api/v1/agentic/sessions/egress?id=` | `{"mode", "domains", "allow_private"}`, up to 64 KiB | `{"ok", "policy"}` |

`PUT` replaces the whole policy.

### Shells

| Method | Path | Parameters | Returns |
|---|---|---|---|
| `POST` | `/api/v1/agentic/sessions/shell` | `id`, `cols` (default 120, 20–500), `rows` (default 32, 5–200) | `{"ok", "session_id"}` |
| `GET` | `/api/v1/agentic/shell/poll` | `id`, `offset` | `{"ok", "closed", "data_b64", "offset"}` |
| `POST` | `/api/v1/agentic/shell/input` | `id`; raw body, up to 8 KiB | `{"ok"}` |
| `POST` | `/api/v1/agentic/shell/close` | `id` | `{"ok"}` |

At most 16 shells can be open at once; more return `429`. Idle shells close after 15 minutes.

### Prompts

| Method | Path | Body or parameters | Returns |
|---|---|---|---|
| `POST` | `/api/v1/agentic/prompts` | Prompt request, up to 256 KiB | `{"ok", "interaction"}` |
| `DELETE` | `/api/v1/agentic/prompts` | `?session=&id=` | `{"ok"}` |
| `GET` | `/api/v1/agentic/prompts/stream` | `?session=&id=&offset=` | `{"ok", "data", "offset", "done", "interaction"}` |

Prompt request fields:

| Field | Type | Description |
|---|---|---|
| `session` | string | Session ID or name. |
| `agent` | string | Agent ID. |
| `prompt` | string | The prompt text. |
| `continue` | bool | Continue the previous conversation. |
| `model` | string | Model override. |
| `timeout_sec` | int | Maximum run time in seconds. |

```bash
curl -k -X POST https://127.0.0.1:9090/api/v1/agentic/prompts \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"session": "demo", "agent": "claude", "prompt": "Summarise the README", "timeout_sec": 600}'
```

Then poll `prompts/stream` with the returned interaction's ID, passing each response's `offset` to the next call, until `done` is `true`.

### Audit

| Method | Path | Parameters | Returns |
|---|---|---|---|
| `GET` | `/api/v1/agentic/audit` | `session` (optional), `limit` (default 500, 1–5000) | `{"ok", "events"}` |
| `GET` | `/api/v1/agentic/audit/verify` | | `{"ok", "valid", "events", "head", "first_bad_seq", "error"}` |

## Builder proxy

The daemon proxies a small part of the image builder's API, so the web UI can build images. The builder UI itself is at `/builder/`.

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/api/v1/builder/api/operate` | Send an operation to the builder. |
| `GET` | `/api/v1/builder/api/artifacts/<name>` | Download a built artefact. |

Rules:

- The web token is required, and the daemon must be configured with an absolute builder socket path.
- Requests must be same-origin and have no query string.
- kube-vm strips authentication headers and cookies before forwarding to the builder socket.
- Without a token or builder socket, the routes return `404`. Cross-origin requests get `403`.
- If the builder is down, you get `502 builder unavailable`.
- Unlike the rest of the API, these routes reply in plain text on errors, not JSON.

The operation body is defined by kube-vm-builder. For most tasks, `kubevmctl build-disk` is easier. See [Images](images.md).

## See also

- [Lifecycle](lifecycle.md)
- [Agentic VMs](agentic-vms.md)
- [Configuration](configuration.md)
- [Web UI](web-ui.md)
- [CLI reference](cli-reference.md)
