# Agentic VMs

An agentic VM is a kube-vm VM set up to run AI coding agents safely. kube-vm installs the agents, injects their API keys, limits where they can connect to and records everything they do.

At a glance:

- Supported agents: GitHub Copilot CLI, Claude Code, OpenAI Codex, Gemini CLI and OpenClaw.
- API keys live in an encrypted vault on the host and reach the guest in memory only.
- An egress allowlist controls which domains the VM can reach.
- Every key change, prompt and policy change goes into a hash-chained audit log.
- Use `kubevmctl agent ...`, **Provision → Agentic** in the web UI, or the HTTP API.

## Why use an agentic VM?

Coding agents work best when they can run commands without asking permission each time. That is risky on your own machine: an agent can delete files, leak keys or download anything it likes.

An agentic VM gives the agent a whole machine to itself. kube-vm runs each agent headless with its permission checks turned off, and relies on the VM as the sandbox. The egress allowlist and audit log then let you see and limit what happens inside.

## Supported agents

| ID | Agent | Key environment variables |
|---|---|---|
| `copilot` | GitHub Copilot CLI | `COPILOT_GITHUB_TOKEN`, `GH_TOKEN`, `GITHUB_TOKEN` |
| `claude` | Claude Code | `ANTHROPIC_API_KEY`, `CLAUDE_CODE_OAUTH_TOKEN` |
| `codex` | OpenAI Codex | `CODEX_API_KEY`, `OPENAI_API_KEY` |
| `gemini` | Gemini CLI | `GEMINI_API_KEY`, `GOOGLE_API_KEY` |
| `openclaw` | OpenClaw | `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `OPENROUTER_API_KEY`, `GEMINI_API_KEY` |

Run `kubevmctl agent catalog` to see the current list, including each agent's domains and the egress presets.

## How it works

1. **Vault.** You store API keys on the host. kube-vm seals them with AES-256-GCM and only ever shows their names, target variables and fingerprints.
2. **Create.** The daemon starts a VM from a base disk, with a generated SSH key and one NAT network interface. The egress filter is attached before the guest runs.
3. **Provision.** Over SSH, the daemon installs any missing agents, clones an optional repository, injects the keys and starts agent services.
4. **Prompt.** You send prompts. They run as the guest user, and output is streamed back, stored and scrubbed of key values.
5. **Audit.** Every action is appended to the audit log with a UTC timestamp, the actor and a SHA-256 chain hash.

The session's VM has the UID `agent-NAME`, so you can also see it with `kubevmctl list`.

## Worked example

This example creates a Claude Code session that works on a GitHub repository.

1. Store the API key in the vault. kube-vm prompts for the value without echoing it:

   ```bash
   sudo kubevmctl agent secret set anthropic --env ANTHROPIC_API_KEY
   ```

   You can also pipe the value in on stdin or use `--from-file PATH`.

2. Optionally, store a GitHub token so the agent can push:

   ```bash
   sudo kubevmctl agent secret set gh --env GH_TOKEN --from-file ./gh-token.txt
   ```

3. Create the session and wait for it to be ready:

   ```bash
   sudo kubevmctl agent create demo \
     --agent claude \
     --base-disk agentic.img \
     --secret anthropic \
     --secret gh=GH_TOKEN \
     --preset GitHub \
     --repo https://github.com/example/project.git \
     --wait
   ```

   Replace `agentic.img` with the name of your base disk. `--wait` streams the provisioning log until the session is ready.

4. Send a prompt. Output streams to your terminal:

   ```bash
   sudo kubevmctl agent prompt demo "Add unit tests for the parser package"
   ```

   Press Ctrl-C once to cancel the prompt in the VM, or twice to stop following.

5. Review the audit trail and check that the chain is intact:

   ```bash
   sudo kubevmctl agent audit demo
   sudo kubevmctl agent audit --verify
   ```

6. Delete the session when you are done. The audit trail is kept:

   ```bash
   sudo kubevmctl agent delete demo
   ```

> [!TIP]
> Build the agentic image (see [Building the agentic image](#building-the-agentic-image)) and pass `--install never` to skip installing agents at start-up.

## Command reference

All commands are subcommands of `kubevmctl agent`.

| Command | What it does |
|---|---|
| `catalog` | Lists supported agents, their key variables and the egress presets. |
| `secret set NAME --env VAR` | Stores a key. Options: `--description`, `--from-file PATH`. |
| `secret list` | Lists keys (metadata and fingerprints only). |
| `secret delete NAME` | Deletes a key. |
| `create NAME` | Creates a session. See the options below. |
| `list` | Lists sessions. |
| `show SESSION` | Shows a session as JSON. |
| `logs SESSION [-f]` | Prints the provisioning log. `-f` follows it. |
| `prompt SESSION [PROMPT...]` | Sends a prompt and streams the output. |
| `models SESSION` | Lists the models an agent can use. Options: `--agent`, `--refresh`, `--json`. |
| `output SESSION PROMPT_ID` | Prints (and follows) a stored prompt's output. |
| `cancel SESSION PROMPT_ID` | Cancels a queued or running prompt. |
| `audit [SESSION]` | Prints audit events. Options: `--limit` (default 200), `--verify`, `--json`. |
| `egress get SESSION` | Shows the egress policy, counters and recent decisions. |
| `egress set SESSION` | Changes the egress policy of a running session. |
| `inject SESSION` | Re-injects vault keys (for example after rotating one) and restarts agent services. |
| `delete SESSION` | Stops and deletes the session's VM. The audit trail is kept. |

### `create` options

| Flag | Default | What it does |
|---|---|---|
| `--agent`, `-a` | (required) | Agent to install and start. Repeatable. |
| `--base-disk` | | Base disk image to boot. |
| `--secret NAME[=ENV]` | | Vault key to inject, optionally under a different variable. Repeatable. |
| `--transport` | `auto` | How keys reach the guest: `auto`, `vsock` or `ssh`. |
| `--protect-memory` | `false` | Lock and protect guest memory. Always on for `vsock` and `auto`. |
| `--egress-mode` | `allowlist` | `allowlist` or `open`. |
| `--allow` | | Extra allowed domain. Repeatable. |
| `--preset` | | Add a domain preset, for example `GitHub`. Repeatable. |
| `--no-agent-domains` | `false` | Don't automatically allow the agents' model API domains. |
| `--allow-private` | `false` | Allow private (RFC 1918 and ULA) addresses. |
| `--install` | `missing` | `missing`, `always` or `never`. |
| `--ssh-user` | `ubuntu` | Existing guest user that runs the agents. |
| `--repo` | | `https://` repository to clone. |
| `--workdir` | | Agent working directory, relative to the user's home. |
| `--host-key` | | Expected SSH host key fingerprint (`SHA256:...`). By default the first key seen is trusted. |
| `--template` | | Start from a saved template (ID or name). |
| `--payload-file` | | JSON VM start payload to extend. |
| `--guest-config` | | Guest config file. The NAT interface must keep DHCP. |
| `--mem` | `4096` | Memory in MiB. |
| `--cpu` | `2` | Number of vCPUs. |
| `--wait` | `false` | Stream the provisioning log and wait until ready. |

### `prompt` options

| Flag | Default | What it does |
|---|---|---|
| `--agent`, `-a` | The session's only agent | Which agent to prompt. |
| `--model` | | Model override, where the agent supports it. |
| `--continue`, `-c` | `false` | Continue the agent's previous conversation. |
| `--timeout` | `30m` | Maximum run time. |
| `--file`, `-f` | | Read the prompt from a file. Use `-` for stdin. |
| `--detach`, `-d` | `false` | Print the prompt ID and return without streaming. |

## The secret vault

The vault stores API keys on the host, sealed with AES-256-GCM. kube-vm never prints a stored value.

Keys reach the guest in memory only, before any agent starts. Choose how with `--transport`:

| Transport | How it works | Notes |
|---|---|---|
| `auto` (default) | vsock memory files, falling back to SSH | The fallback is recorded in the audit log. |
| `vsock` | kube-vm-init receives the keys over vsock and mounts them as read-only memory files in `/etc/kube-vm-agent` | Needs [kube-vm-init](guest-init.md) in the guest. |
| `ssh` | The helper writes the keys to the `/run/kube-vm-agent` tmpfs | Works with any image that has SSH. |

After rotating a key, run `kubevmctl agent inject SESSION` to replace the guest copies.

### Git credentials

Bind a GitHub token to `GH_TOKEN` to let agents push and pull private repositories. Git asks kube-vm's helper for the token on every request, so it is never written to `~/.git-credentials`. Use a fine-grained token limited to the repositories the agent needs.

## Egress allowlist

By default, an agentic VM can only reach domains you allow. The filter works at layer 7: it looks at DNS names, the HTTP `Host` header and the TLS SNI, not IP addresses.

<!-- diagram: agentic-egress -->

How domains match:

| Entry | Matches |
|---|---|
| `example.com` | `example.com` and all its subdomains |
| `*.example.com` | Subdomains only |

Other rules:

- All other forwarded traffic is dropped, and so is guest IPv6.
- Private destinations (RFC 1918, CGNAT and ULA) are blocked unless you set `--allow-private`.
- A policy can hold up to 256 domains.

### Domains added for you

Each selected agent's model API domains are allowed automatically. Turn this off with `--no-agent-domains`.

| Agent | Domains |
|---|---|
| `copilot` | `api.github.com`, `github.com`, `githubcopilot.com`, `githubusercontent.com` |
| `claude` | `anthropic.com`, `claude.ai` |
| `codex` | `chatgpt.com`, `openai.com` |
| `gemini` | `googleapis.com` |
| `openclaw` | `anthropic.com`, `googleapis.com`, `openai.com`, `openrouter.ai` |

While agents install, kube-vm also allows Node.js, npm and the Ubuntu, Debian and Alpine package mirrors. It removes them again once installation finishes, and records both changes in the audit log.

### Presets

| Preset | Domains |
|---|---|
| `GitHub` | `api.github.com`, `codeload.github.com`, `github.com`, `githubusercontent.com` |
| `Go modules` | `proxy.golang.org`, `storage.googleapis.com`, `sum.golang.org` |
| `npm` | `registry.npmjs.org` |
| `PyPI` | `files.pythonhosted.org`, `pypi.org` |
| `Ubuntu archive` | `archive.ubuntu.com`, `ports.ubuntu.com`, `security.ubuntu.com` |

### Change the policy of a running session

```bash
sudo kubevmctl agent egress set demo --allow pypi.org --preset npm
sudo kubevmctl agent egress get demo
```

| Flag | What it does |
|---|---|
| `--mode` | `allowlist` or `open`. |
| `--allow` | Add a domain. Repeatable. |
| `--remove` | Remove a domain. Repeatable. |
| `--preset` | Add a preset. Repeatable. |
| `--replace` | Replace the domain list instead of adding to it. |
| `--allow-private` | Allow private destinations. |

Every change is audited.

## Audit log

The audit log records vault changes, session changes, key injections, prompts, output summaries, cancellations, shells and egress changes. Each event has a UTC timestamp, an actor and a SHA-256 hash that chains it to the previous event, so tampering is detectable.

```bash
sudo kubevmctl agent audit demo --limit 50
sudo kubevmctl agent audit --verify
```

Actions from the web UI or API are recorded with the actor `web:<client-ip>`.

## Prompts and models

Prompts run headless. Because nobody can answer a permission question, each agent starts with its permission checks granted up front. Output is stored per prompt, and injected key values are removed from it.

To see which models an agent can use:

```bash
sudo kubevmctl agent models demo --agent claude
```

The list combines what the agent's CLI reports with what the provider's API offers your key. It is advisory: you can still pass a model that isn't listed. OpenClaw uses its own configured model.

## Web UI

Go to **Provision → Agentic**. You'll see your sessions and the **Vault**. Each session has these tabs:

| Tab | What it shows |
|---|---|
| **Prompts** | A prompt composer with live output, history, cancel and re-run. |
| **Shell** | An interactive shell as the agent user. |
| **Provisioning** | Each provisioning step with its duration, and the live log. |
| **Egress** | The policy, counters and recent decisions. |
| **Audit** | The session's events, with chain verification. |

## HTTP API

Every `kubevmctl agent` command has an HTTP equivalent under `/api/v1/agentic`. All agentic routes need the web token. See [Agentic routes](api-reference.md#agentic) in the API reference.

## Building the agentic image

`Dockerfiles/agentic` builds an Ubuntu 24.04 image with systemd, OpenSSH, git, Node.js and the agents already installed. It has an `ubuntu` user with key-only SSH and passwordless sudo.

```bash
docker build -f Dockerfiles/agentic -t kube-vm-agentic Dockerfiles
docker build -f Dockerfiles/agentic --build-arg AGENTS="copilot claude" -t kube-vm-agentic Dockerfiles
```

Convert the image to a base disk with the builder (see [Images](images.md)), then create sessions with `--install never`.

## Where state is kept

Agentic state lives in an `agentic/` directory inside the VM directory, so by default `/var/lib/kube-vm/vms/agentic/`. All files are mode `0600`.

| File | Contents |
|---|---|
| `vault.key` | The vault's encryption key. |
| `vault.json` | Sealed API keys. |
| `sessions.json` | Session records. |
| `audit.jsonl` | The audit log. |
| Per-session logs | Provisioning and prompt output. |

## The OpenShell driver

The kube-vm repository also contains `openshell-driver-kube-vm`, an experimental compute driver for NVIDIA OpenShell. It is separate from the `kubevmctl agent` feature.

| | `kubevmctl agent` | OpenShell driver |
|---|---|---|
| Runs VMs through | The shared kube-vm daemon | One local `kube-vm --server=false` process per sandbox |
| Networking | One NAT interface with an egress filter | None. The only host link is vsock to the OpenShell supervisor. |
| Written in | Go (part of kube-vm) | Rust (a standalone crate) |

To build it you need Rust 1.94 or later, a `bzImage` kernel, `/dev/kvm` and `e2fsprogs`. Point it at kube-vm and the kernel with `OPENSHELL_KUBE_VM_BINARY` and `OPENSHELL_KUBE_VM_KERNEL`. It has no GPU passthrough and no suspend or resume.

## Limitations

- The vault key is stored on the host disk, next to the vault.
- Egress filtering is by hostname only. An allowed domain can still serve anything.
- Actions over the control socket are not tied to an authenticated user.
- Agents' headless flags can change between agent releases.

> [!WARNING]
> Agents run with their permission checks turned off. Only give a session the keys and domains it really needs.

## See also

- [Use cases](use-cases.md#ai-agent-sandboxes)
- [Guest init](guest-init.md)
- [Provisioning](provisioning.md)
- [Lifecycle](lifecycle.md)
- [HTTP API reference](api-reference.md#agentic)
