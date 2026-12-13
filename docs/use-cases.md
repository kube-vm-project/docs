# Use cases

This page shows three common ways to use kube-vm: general-purpose Linux VMs, Kubernetes nodes and clusters, and sandboxes for AI coding agents. Each section explains the problem, how kube-vm helps and gives a short worked example.

At a glance:

| Use case | You get | Key features |
|---|---|---|
| [General-purpose VMs](#general-purpose-vms) | Fast, disposable Debian or Ubuntu VMs built from Dockerfiles | Docker-to-disk builder, CoW overlays, direct kernel boot |
| [Kubernetes nodes and clusters](#kubernetes-nodes-and-clusters) | Real Kubernetes nodes in VMs, ready to reset or resume | Prepared images, automations, checkpoints |
| [AI agent sandboxes](#ai-agent-sandboxes) | A whole VM per coding agent, with controlled keys and network | Secret vault, egress allowlist, audit log |

## General-purpose VMs

### The problem

You want a clean Linux machine for testing, building or debugging. Full VM images are slow to build and boot, and a mistake inside one can spoil the image for the next run.

### How kube-vm helps

- **Build from a Dockerfile.** The builder turns a Docker image into an ext4 disk, so you describe a VM the same way you describe a container.
- **Boot the kernel directly.** kube-vm loads the kernel itself, skipping firmware and bootloader steps.
- **Keep the base clean.** Each VM writes to its own copy-on-write overlay, so the base disk never changes and many VMs can share it.

### Worked example

1. Build an Ubuntu disk with systemd from the Dockerfile in the kube-vm repository:

   ```bash
   docker build -t ubuntu:systemd -f Dockerfiles/Dockerfile_ubuntu .
   sudo kubevmctl build-disk --tag ubuntu:systemd --disk-image ubuntu.img --disk-size 4G
   ```

2. Start a VM from it, with NAT networking:

   ```bash
   sudo kubevmctl start dev1 --detach \
     --kernel /var/lib/kube-vm/kernels/linux-7.3.6-amd64 \
     --base-disk ubuntu.img \
     --nat \
     --mem 2048 --cpu 2 \
     --cmdline "console=hvc0 root=/dev/vda rw init=/sbin/init reboot=t"
   ```

3. Attach to the console and log in:

   ```bash
   sudo kubevmctl console dev1
   ```

   Press Ctrl+] to detach.

4. When you are done, throw the VM away. The base disk is untouched:

   ```bash
   sudo kubevmctl stop dev1
   sudo kubevmctl delete dev1
   ```

> [!WARNING]
> `Dockerfile_ubuntu` creates an `ubuntu` user with a well-known password and passwordless sudo. It is for experiments only. Harden it before you connect the VM to anything you care about.

### Learn more

- [Images](images.md)
- [Storage](storage.md)
- [Networking](networking.md)

## Kubernetes nodes and clusters

### The problem

Testing Kubernetes itself (control planes, CNI plugins, upgrades) needs real nodes with a real kernel. Installing those nodes from scratch every time makes each experiment slow.

### How kube-vm helps

- **Prepare once.** Bake containerd, kubelet, kubeadm and kubectl into the disk image, so boot does not install anything.
- **Boot fast.** Direct kernel boot and a prepared disk move the expensive work out of the boot path. The project aims for about one second from VM boot to a running control plane on a fully prepared image. This is a target, not a measured guarantee.
- **Reset or resume.** CoW overlays let you throw a node away and start fresh. [Checkpoints](lifecycle.md#checkpoints) let you resume an already initialised node instead of rebooting it.
- **Automate clusters.** Automations run a sequence of steps over SSH, for example building a control plane and then joining workers.

### Worked example

1. Build the parent image, then the Kubernetes disk (8 GB, with room for container images):

   ```bash
   docker build -t ubuntu:systemd -f Dockerfiles/Dockerfile_ubuntu .
   sudo kubevmctl build-disk --tag kube-vm-kubernetes:local \
     --dockerfile Dockerfiles/Dockerfile_ubuntu_kubernetes \
     --disk-image kubernetes-base.img --disk-size 8G
   ```

2. Start a control-plane VM:

   ```bash
   sudo kubevmctl start cp1 --detach \
     --kernel /var/lib/kube-vm/kernels/linux-7.3.6-amd64 \
     --base-disk kubernetes-base.img \
     --nat \
     --mem 4096 --cpu 2 \
     --cmdline "console=hvc0 root=/dev/vda rw init=/sbin/init reboot=t"
   ```

3. Log in as `ubuntu`, review the bootstrap script, then run it:

   ```bash
   bash /home/ubuntu/kubernetes.sh
   ```

   The script pulls the control-plane images, runs `kubeadm init` with the Pod CIDR `10.244.0.0/16`, sets up your kubeconfig and installs Flannel.

4. Check that the API is really ready, not just that the VM has booted:

   ```bash
   kubectl get --raw='/readyz?verbose'
   kubectl get nodes -o wide
   ```

5. Save the initialised node so you can come back to it later:

   ```bash
   sudo mkdir -p /var/lib/kube-vm/checkpoints
   sudo kubevmctl save cp1 --path /var/lib/kube-vm/checkpoints/cp1.snap
   ```

   Checkpoints can't include vsock devices, so start the VM without guest config if you plan to save it.

> [!NOTE]
> The bootstrap script skips kubeadm's `SystemVerification` preflight check. That is fine for experiments, but check your kernel, cgroups and swap settings rather than relying on it in production.

> [!TIP]
> To build several nodes, do not clone a live etcd or a node's certificates. Give each node its own identity and network settings.

### Learn more

- [Lifecycle: checkpoints](lifecycle.md#checkpoints)
- [Networking](networking.md)
- [Automations API](api-reference.md#automations)

## AI agent sandboxes

### The problem

AI coding agents are most useful when they can run commands without asking permission first. On your own machine, that means an agent could change any file, read your keys or send data anywhere.

### How kube-vm helps

kube-vm gives each agent its own VM, so the guest kernel and hypervisor sit between the agent and your host. On top of that, [agentic VMs](agentic-vms.md) add:

- a **secret vault**, so API keys reach the guest in memory only and are scrubbed from output;
- an **egress allowlist**, so the VM can only reach the domains you choose;
- an **audit log**, so every prompt, key injection and policy change is recorded in a tamper-evident chain.

For lighter-weight sandboxes, kube-vm's own init, `ginit`, can boot straight into a root disk and run one program, with Tetragon available in the full ramdisk for runtime observability.

### Worked example

1. Store an API key in the vault:

   ```bash
   sudo kubevmctl agent secret set openai --env OPENAI_API_KEY
   ```

2. Create a Codex session that can also reach PyPI:

   ```bash
   sudo kubevmctl agent create sandbox \
     --agent codex \
     --base-disk agentic.img \
     --secret openai \
     --preset PyPI \
     --wait
   ```

3. Give it a task:

   ```bash
   sudo kubevmctl agent prompt sandbox "Write a Python script that parses access.log and prints the top 10 IPs"
   ```

4. Check what it did, then clean up:

   ```bash
   sudo kubevmctl agent egress get sandbox
   sudo kubevmctl agent audit sandbox
   sudo kubevmctl agent delete sandbox
   ```

### Learn more

- [Agentic VMs](agentic-vms.md)
- [Guest init](guest-init.md)
- [Provisioning](provisioning.md)

## See also

- [Overview](overview.md)
- [Quick start](quick-start.md)
- [Lifecycle](lifecycle.md)
- [HTTP API reference](api-reference.md)
