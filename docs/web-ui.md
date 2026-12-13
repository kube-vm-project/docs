# Web UI

The kube-vm web UI lets you launch, watch and manage machines from a browser. This guide is a tour of every page and the main buttons on each.

**At a glance**

| | |
| --- | --- |
| Address | `https://127.0.0.1:9090` (set by `web_host` and `web_port`) |
| Sign-in | The web token from `/etc/kube-vm/config.json` |
| Served by | The kube-vm daemon; there is nothing else to install |
| Turn it off | Set `web_port` to `0` |

## Sign in

1. Read the web token on the host:

   ```sh
   sudo jq -r .kube_vm.web_token /etc/kube-vm/config.json
   ```

2. Open <https://127.0.0.1:9090>. Your browser warns about the self-signed certificate; accept it, or [trust the certificate](configuration.md#tls-certificates).
3. Paste the token into **Access token** and choose **Sign in**.

The UI checks the token against the daemon and stores it in your browser's local storage, so you stay signed in. To sign out, choose **Sign out** at the bottom of the sidebar.

> [!TIP]
> To reach the UI from your laptop, forward the port over SSH: `ssh -L 9090:127.0.0.1:9090 user@host`, then open `https://127.0.0.1:9090` locally.

If you see "That token was rejected by the daemon.", the token is wrong or has been reset. See [Troubleshooting](troubleshooting.md#web-ui-and-api).

## Layout

The sidebar groups the pages:

| Group | Page | What it is for |
| --- | --- | --- |
| Overview | **Dashboard** | Host and VM statistics at a glance. |
| Overview | **Machines** | List of all machines. |
| Provision | **New machine** | The launch form. |
| Provision | **Library** | Saved configurations and templates. |
| Provision | **Automation** | Launch and provision groups of machines. |
| Provision | **Agentic** | VMs that run AI coding agents. |
| Infrastructure | **Network switch** | Connect machines to kube-vm-switch. |
| Infrastructure | **Guest web ports** | Open a web page served inside a NAT machine. |
| Infrastructure | **Memory keys** | Manage memory-encryption keys. |
| Tools | **Image builder** | The kube-vm-builder interface, in a new tab. |

The sidebar footer shows the daemon status and has a theme switch, **Settings** and **Sign out**.

## Dashboard

The **Dashboard** shows cards and live charts for the host and your machines: running and stopped counts, CPU, host memory, daemon memory, network throughput and storage throughput. Choose **New machine** to launch one, or open a machine from the table.

## Machines

**Machines** lists every machine with its state, CPU, memory, network mode and uptime. Use **Search machines** to filter. Choose a machine's name to open its detail page, or the console icon to go straight to its console.

## Machine details

The header shows the machine's state and these actions. Only the actions that make sense for the current state appear.

| Button | What it does |
| --- | --- |
| **Console** | Opens the console. |
| **Start** | Starts a stopped machine with its existing disks. |
| **Pause** | Pauses the machine. The dialog offers **Pause to disk**, **Wake on network** and **Write memory unencrypted**. |
| **Resume** | Resumes a paused machine. |
| **Checkpoint** | Saves a full checkpoint to a path on the host. |
| **Restore** | Replaces the machine with a saved checkpoint. |
| **Stop** | Stops the machine. |
| **Delete** | Permanently deletes a stopped machine and its overlay. |

The detail page has these tabs:

| Tab | Contents |
| --- | --- |
| **Overview** | Identity, boot settings (kernel, initrd, command line), memory and disks. |
| **Metrics** | Live CPU, memory, storage and network charts. |
| **Console** | The machine's console in the browser. |
| **Init logs** | Messages sent by `ginit` while the guest boots. |
| **Network** | Interfaces, MAC and guest IP addresses, and a **Switch** button. |
| **Storage** | Disks, I/O statistics and **Grow disk**. |
| **Web port** | Opens a web page served by the guest (NAT machines only). |
| **Settings** | Idle policy and identity. |

### Console

Choose **Connect** to attach. The toolbar also lets you:

- Disconnect.
- **Share** a read-write or read-only link.
- Pop the console out into its own window.
- Sync the terminal size with the guest.
- Clear the screen or download a transcript.
- Change the font size (**A−** / **A+**) and the number of columns.

### Init logs

The **Init logs** tab shows a table of **Time**, **Level**, **Message** and **Attributes**. Choose **Refresh** to update it. The records stay after the machine stops, which helps when a guest fails early in boot. If you see "Guest init logs are not enabled", the machine has no vsock port. See [Troubleshooting](troubleshooting.md#vms-that-do-not-boot).

### Storage: grow a disk

1. Open the **Storage** tab.
2. In the **Grow disk** card, choose the **Disk to grow**.
3. Enter the **New disk size**, for example `20G`.
4. Choose **Grow disk**.

Running machines grow straight away; stopped machines see the new size at their next start. Disks can only grow. See [Growing disks](growing-disks.md).

### Network: connect to the switch

On the **Network** tab, choose **Switch** to go to the **Network switch** page, where you can connect the machine's TAP interface.

### Settings: idle policy

| Setting | Meaning |
| --- | --- |
| **Pause after idle** | Pause the machine after it has been idle for this long. |
| **Spill memory to disk after** | Move a paused machine's memory to disk after this long. |
| **Wake on network traffic** | Resume the machine automatically when network traffic arrives. |

Choose **Save idle policy** to apply. See [Lifecycle](lifecycle.md).

## New machine

The **New machine** form has these sections. Use **Start from** at the top to fill the form from a library configuration.

| Section | Main fields |
| --- | --- |
| Basics | Name (the UID), **Memory (MiB)**, **CPUs**, nested virtualisation. |
| Boot | **Boot source**: "Kernel and optional ramdisk / firmware" or "Unified kernel image (UKI)". Pickers for **Kernel**, **Ramdisk (initrd)** and **Unified kernel image**, each with **Custom path…**. **Kernel command line**. Firmware, ISO and serial console. |
| Storage | **Base disk**, **Disk size**, automatic copy-on-write, CoW base and overlay, additional block devices, io_uring, and resume from checkpoint. |
| Network | One or more interfaces, each "NAT (user-space, DHCP)", "TAP device", "TAP + vhost-net" or disabled. Generate a MAC, and register the interface on the layer-2 switch at launch. **Add interface** adds more. |
| Guest config | Deliver configuration over vsock: hostname, root device, entrypoint, fallback entrypoints, nameservers, search domains, extra parameters, and per-interface DHCP, static address or link-up only. |
| Memory & idle | Memory balancing (virtio-balloon), minimum memory, pause after idle, spill to disk after, wake on network. |
| Guest access | Inject SSH access and provision files into the disk. |
| Advanced | vsock settings. |

The pickers list files in `/var/lib/kube-vm/kernels`, `/var/lib/kube-vm/ramdisks` and `/var/lib/kube-vm/unified-kernels`. **Disk size** makes the machine's overlay larger than the base disk.

Buttons at the bottom:

- **Launch machine** starts the machine.
- **Save to library** stores the form as a configuration.
- **Reset form** clears it.

See [Guest config](guest-init.md#guest-config-over-vsock) and [Networking](networking.md) for what the fields mean.

## Library

The **Library** keeps launch configurations. It has four tabs:

| Tab | Contents |
| --- | --- |
| **Saved** | Configurations you saved from the form. |
| **Global** | Configurations promoted for everyone on this daemon. |
| **Templates** | Templates, also available as `kubevmctl template`. |
| **Recent runs** | Machines launched recently, so you can launch them again. **Clear recent** empties the list. |

Actions on each entry include **Launch**, **Customize** (open it in the form), **Promote** (make it global), **Export JSON** and **Delete**. Use **Import** and **New configuration** to add entries.

## Automation

The **Automation** page launches groups of machines ("node groups") and provisions them, for example a small K3s cluster. You can define **Variables**, see a **Provisioning map**, and check **Run history**. Choose **Save** or **Save & run**, and use **Import** and **Export** to share automations. See [Provisioning](provisioning.md).

## Agentic

The **Agentic** page runs AI coding agents inside VMs.

- **New agent VM** launches a VM with an agent CLI installed.
- The **API key vault** stores keys and injects them into agent VMs.
- Each agent session has tabs for **Prompts**, **Provisioning**, **Shell**, **Egress** and **Audit**.
- The egress policy is either **Allowlist** (named domains only) or **Open (NAT only)**.

See [Agentic VMs](agentic-vms.md).

## Network switch

The **Network switch** page shows kube-vm-switch ports and **Members**. Use **Connect VM** and **Disconnect VM** to attach machine TAP interfaces, and the **Port inspector** to see a port's details. If you see **Switch unavailable**, the switch is not running or `switch_socket` is not set. See [Installation](installation.md#turn-on-kube-vm-switch).

## Guest web ports

**Guest web ports** lists running NAT machines that have a guest IP address. Choose a machine, enter the port, and choose **Open port** to view a web page served inside the guest through the daemon.

## Memory keys

**Memory keys** manages the keys that encrypt memory written to disk by pause-to-disk and checkpoints.

| Button | What it does |
| --- | --- |
| **Generate key** | Creates a new key. |
| **Import key** | Imports an existing key. Only available over HTTPS. |
| **Activate** | Makes a key the one used for new writes. Older keys are kept for restores. |

See [Lifecycle](lifecycle.md).

## Image builder

**Image builder** opens the kube-vm-builder interface at `/builder/` in a new tab. It builds base disks from Docker images. The link is disabled unless the builder is configured (`builder.enabled`) and you are signed in. See [Building images](images.md).

## Settings

The **Settings** page has:

- **Connection**: change the **Web access token** and choose **Save & verify**.
- **Appearance**: the colour theme.
- **Console**: console preferences, with **Reset console preferences**.
- **Daemon**: information about the running daemon.

## See also

- [Quick start](quick-start.md)
- [Configuration](configuration.md)
- [API reference](api-reference.md)
- [Troubleshooting](troubleshooting.md)
