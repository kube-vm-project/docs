# kube-vm documentation

This repository holds the kube-vm guides and the source of the [kube-vm.io](https://kube-vm.io) website.

- The guides are plain Markdown in [`docs/`](docs/) and read well on GitHub.
- The website is built from the same files by a small Node script and published with GitHub Pages.

## The guides

| Section | Guides |
|---|---|
| Get started | [Overview](docs/overview.md) · [Quick start](docs/quick-start.md) · [Installation](docs/installation.md) · [Configuration](docs/configuration.md) · [Web UI](docs/web-ui.md) · [Building from source](docs/building-from-source.md) |
| Using kube-vm | [Running VMs](docs/running-vms.md) · [VM lifecycle](docs/lifecycle.md) · [Provisioning](docs/provisioning.md) |
| Storage | [Storage](docs/storage.md) · [Growing disks](docs/growing-disks.md) · [Images](docs/images.md) |
| Networking | [Networking](docs/networking.md) · [kube-vm-switch](docs/switch.md) |
| Guest and security | [Guest init](docs/guest-init.md) · [vTPM](docs/tpm.md) · [Shirudo](docs/shirudo.md) · [Agentic VMs](docs/agentic-vms.md) |
| Advanced | [How it works](docs/how-it-works.md) · [Use cases](docs/use-cases.md) |
| Reference | [CLI reference](docs/cli-reference.md) · [API reference](docs/api-reference.md) · [Troubleshooting](docs/troubleshooting.md) · [Glossary](docs/glossary.md) |

## Writing style

The guides are written for British readers with a basic understanding of virtualisation:

- British spelling (virtualisation, licence, behaviour).
- Short sections, each opening with what the page covers and an "at a glance" summary.
- Tables and numbered steps rather than long paragraphs.
- Every command and flag is checked against the source code.

## Building the website

You need Node.js 20 or newer.

```sh
npm ci
npm run build     # writes the site to _site/
npm run serve     # builds, then serves it on http://localhost:8000
```

How it fits together:

| Path | What it is |
|---|---|
| `docs/*.md` | The guides. The sidebar order lives in `NAV` in `site/build.mjs`. |
| `site/index.html` | The landing page body. |
| `site/build.mjs` | Turns the Markdown into pages, with a sidebar, contents list, search index and previous/next links. |
| `site/assets/css/site.css` | The theme, with light and dark modes. |
| `site/assets/js/site.js` | Theme switch, menu, search, tabs and copy buttons. |
| `site/assets/js/diagrams.js` | The interactive diagrams. |
| `assets/icon/` | The kube-vm icon and social preview image. |

### Interactive diagrams

Put a comment on its own line in any guide:

```md
<!-- diagram: cow -->
```

GitHub hides the comment. The website replaces it with the matching diagram from `site/assets/js/diagrams.js`. Most diagrams are step-through flows: add a new one by adding an entry to `specs`. `cow` and `disk-grow` are hands-on widgets.

GitHub-style callouts (`> [!NOTE]`, `> [!TIP]`, `> [!IMPORTANT]`, `> [!WARNING]`, `> [!CAUTION]`) are styled on the website too.

## Publishing

`.github/workflows/pages.yml` builds the site on every pull request and publishes it on every push to `main`. To set it up once:

1. In **Settings → Pages**, set **Source** to **GitHub Actions**.
2. Set the custom domain to `kube-vm.io` and tick **Enforce HTTPS**. Point the domain's DNS at GitHub Pages first.

Every link is relative, so the site also works at `https://kube-vm-project.github.io/docs/`.

## Project icon

`assets/icon/` holds a large copy of the kube-vm web UI icon:

| File | Use |
|---|---|
| `kube-vm-icon.svg` | Scalable master copy |
| `kube-vm-icon-1024.png`, `-512.png`, `-256.png` | GitHub organisation or repository avatar |
| `social-preview.png` (1280 × 640) | Repository social preview |

To use them, upload `kube-vm-icon-512.png` as the organisation picture (**Organisation settings → Profile**), and `social-preview.png` under **Settings → General → Social preview** in each repository.
