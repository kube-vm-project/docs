// Builds the kube-vm.io website from docs/*.md into _site/.
// Usage: npm run build   (output is plain static files, suitable for GitHub Pages)
import { readFileSync, writeFileSync, mkdirSync, rmSync, cpSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Marked } from "marked";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "_site");
const REPO = "https://github.com/kube-vm-project/docs";
const KUBEVM = "https://github.com/kube-vm-project/kube-vm";

// Sidebar groups and page order. Pages marked `fresh` get a "New" badge.
const NAV = [
  ["Get started", [["overview"], ["quick-start"], ["installation", "fresh"], ["configuration"], ["web-ui"], ["building-from-source"]]],
  ["Using kube-vm", [["running-vms"], ["lifecycle"], ["provisioning"]]],
  ["Storage", [["storage"], ["growing-disks", "fresh"], ["images"]]],
  ["Networking", [["networking"], ["switch"]]],
  ["Guest & security", [["guest-init"], ["tpm", "fresh"], ["shirudo"], ["agentic-vms"]]],
  ["Advanced", [["how-it-works"], ["use-cases"]]],
  ["Reference", [["cli-reference"], ["api-reference"], ["troubleshooting"], ["glossary"]]],
];

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const stripTags = (s) => s.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const slugify = (s) => stripTags(s).toLowerCase().trim().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-");

const ICONS = {
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  theme: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>',
  menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h16"/></svg>',
  github: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 .5a12 12 0 0 0-3.8 23.4c.6.1.8-.3.8-.6v-2c-3.3.7-4-1.6-4-1.6-.6-1.4-1.4-1.8-1.4-1.8-1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1 1.8 2.8 1.3 3.5 1 .1-.8.4-1.3.7-1.6-2.7-.3-5.5-1.3-5.5-6 0-1.2.5-2.3 1.2-3.1-.1-.4-.5-1.6.1-3.2 0 0 1-.3 3.3 1.2a11.5 11.5 0 0 1 6 0C17.3 4.6 18.3 5 18.3 5c.7 1.6.2 2.8.1 3.2.8.8 1.2 1.9 1.2 3.1 0 4.6-2.8 5.6-5.5 5.9.4.4.8 1.1.8 2.2v3.3c0 .3.2.7.8.6A12 12 0 0 0 12 .5z"/></svg>',
};

// ---------- Markdown ----------
function renderMarkdown(src) {
  const toc = [];
  const used = new Map();
  const marked = new Marked({ gfm: true });
  marked.use({
    renderer: {
      heading({ tokens, depth }) {
        const text = this.parser.parseInline(tokens);
        let id = slugify(text) || "section";
        const n = used.get(id) || 0;
        used.set(id, n + 1);
        if (n) id += "-" + n;
        if (depth === 2 || depth === 3) toc.push({ id, text: stripTags(text), depth });
        const anchor = depth > 1 ? ` <a class="anchor" href="#${id}" aria-label="Link to this section">#</a>` : "";
        return `<h${depth} id="${id}">${text}${anchor}</h${depth}>\n`;
      },
      blockquote({ tokens }) {
        const body = this.parser.parse(tokens);
        const m = body.match(/^<p>\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*/);
        if (!m) return `<blockquote>\n${body}</blockquote>\n`;
        const kind = m[1].toLowerCase();
        const rest = body.slice(m[0].length);
        const inner = rest.startsWith("</p>") ? rest.slice(4) : "<p>" + rest;
        return `<div class="callout callout-${kind}"><p class="callout-title">${kind[0].toUpperCase() + kind.slice(1)}</p>${inner}</div>\n`;
      },
    },
  });
  const pre = src.replace(/^<!--\s*diagram:\s*([\w-]+)\s*-->[ \t]*$/gm, (_, name) => `<div class="kv-diagram" data-diagram="${name}"></div>`);
  let html = marked.parse(pre);
  // Links between guides: foo.md#bar -> foo.html#bar
  html = html.replace(/href="([\w-]+)\.md(#[^"]*)?"/g, (_, page, hash = "") => `href="${page}.html${hash}"`);
  html = html.replace(/<table>/g, '<div class="table-wrap"><table>').replace(/<\/table>/g, "</table></div>");
  return { html, toc };
}

// Plain-text sections for the search index.
function searchSections(src, page, file) {
  const out = [];
  const used = new Map();
  let cur = null;
  for (const line of src.split("\n")) {
    const h = line.match(/^(#{1,3})\s+(.*)$/);
    if (h) {
      const text = h[2].replace(/`/g, "");
      let id = slugify(text);
      const n = used.get(id) || 0;
      used.set(id, n + 1);
      if (n) id += "-" + n;
      cur = { title: text, page, url: h[1].length === 1 ? `${file}.html` : `${file}.html#${id}`, text: "", level: h[1].length };
      out.push(cur);
    } else if (cur && !line.startsWith("<!--") && !/^\s*\|?[\s:|-]+\|?\s*$/.test(line) && !/^```/.test(line)) {
      cur.text += " " + line.replace(/^\s*(?:[-*]|\d+\.)\s+/, "").replace(/\]\([^)]*\)/g, "]").replace(/[`*_>|#\[\]]/g, " ");
    }
  }
  out.forEach((s) => (s.text = s.text.replace(/\s+/g, " ").trim().slice(0, 1500)));
  return out;
}

// ---------- Layout ----------
function header(active) {
  const nav = [["overview.html", "Docs", "docs"], ["installation.html", "Install", "install"], ["cli-reference.html", "Reference", "ref"]];
  return `<a class="skip-link" href="#main">Skip to content</a>
<header class="site-header"><div class="inner">
  <button class="icon-btn menu-btn" id="menu-toggle" aria-label="Open navigation" aria-expanded="false">${ICONS.menu}</button>
  <a class="brand" href="index.html"><img src="assets/icon/kube-vm-icon.svg" alt="" width="30" height="30">kube-vm</a>
  <nav class="top-nav" aria-label="Main">${nav.map(([h, t, k]) => `<a href="${h}"${k === active ? ' aria-current="page"' : ""}>${t}</a>`).join("")}</nav>
  <div class="header-actions">
    <button class="icon-btn search-btn" data-open-search aria-label="Search the docs">${ICONS.search}<span>Search</span><kbd>/</kbd></button>
    <button class="icon-btn" id="theme-toggle" aria-label="Switch between light and dark themes">${ICONS.theme}</button>
    <a class="icon-btn" href="${KUBEVM}" aria-label="kube-vm on GitHub">${ICONS.github}</a>
  </div>
</div></header>
<dialog id="search" class="search-dialog" aria-label="Search"><div class="search-panel">
  <input id="search-input" type="search" placeholder="Search the guides…" autocomplete="off" aria-label="Search the guides">
  <ul id="search-results" class="search-results"></ul>
</div></dialog>`;
}

function page({ title, description, body, active }) {
  return `<!doctype html>
<html lang="en-GB" data-root="./">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:image" content="https://kube-vm.io/assets/icon/social-preview.png">
<link rel="icon" href="assets/icon/kube-vm-icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="assets/icon/kube-vm-icon-256.png">
<script>(function(){try{var t=localStorage.getItem("kv-theme")}catch(e){}document.documentElement.dataset.theme=t||(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light")})()</script>
<link rel="stylesheet" href="assets/css/site.css">
<script src="assets/js/site.js" defer></script>
<script src="assets/js/diagrams.js" defer></script>
</head>
<body>
${header(active)}
${body}
<footer class="site-footer"><div class="inner">
  <span>kube-vm is open source under the Apache 2.0 licence.</span>
  <span><a href="${KUBEVM}">kube-vm</a> · <a href="https://github.com/kube-vm-project/installer">installer</a> · <a href="${REPO}">docs source</a></span>
</div></footer>
</body>
</html>
`;
}

// ---------- Build ----------
rmSync(OUT, { recursive: true, force: true });
mkdirSync(join(OUT, "assets"), { recursive: true });
cpSync(join(ROOT, "site/assets"), join(OUT, "assets"), { recursive: true });
cpSync(join(ROOT, "assets/icon"), join(OUT, "assets/icon"), { recursive: true });
for (const f of ["CNAME", ".nojekyll"]) if (existsSync(join(ROOT, f))) cpSync(join(ROOT, f), join(OUT, f));

const order = NAV.flatMap(([, items]) => items.map(([f]) => f));
const meta = {};
for (const f of order) {
  const src = readFileSync(join(ROOT, "docs", f + ".md"), "utf8");
  const title = (src.match(/^#\s+(.*)$/m) || [, f])[1].replace(/`/g, "");
  const para = src.split("\n").find((l) => l && !/^[#<>|`-]/.test(l)) || "";
  meta[f] = { src, title, description: para.replace(/[`*_]/g, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").slice(0, 200) };
}

function sidebar(current) {
  return NAV.map(([group, items]) => `<h4>${esc(group)}</h4><ul>${items.map(([f, fresh]) =>
    `<li><a href="${f}.html"${f === current ? ' aria-current="page"' : ""}>${esc(meta[f].title)}${fresh ? '<span class="badge">New</span>' : ""}</a></li>`).join("")}</ul>`).join("\n");
}

const index = [];
order.forEach((f, i) => {
  const { src, title, description } = meta[f];
  const { html, toc } = renderMarkdown(src);
  const prev = order[i - 1], next = order[i + 1];
  const tocHtml = toc.length ? `<h4>On this page</h4><ul>${toc.map((t) => `<li class="lvl${t.depth}"><a href="#${t.id}">${esc(t.text)}</a></li>`).join("")}</ul>` : "";
  const pager = `<nav class="page-nav" aria-label="Previous and next pages">${prev ? `<a href="${prev}.html"><small>Previous</small>${esc(meta[prev].title)}</a>` : ""}${next ? `<a class="next" href="${next}.html"><small>Next</small>${esc(meta[next].title)}</a>` : ""}</nav>`;
  const body = `<div class="docs-layout">
<nav class="sidebar" id="sidebar" aria-label="Guides">${sidebar(f)}</nav>
<main id="main" class="prose">
${html}
${pager}
<p class="edit-link">Spotted a mistake? <a href="${REPO}/edit/main/docs/${f}.md">Edit this page on GitHub</a>.</p>
</main>
<aside class="toc" aria-label="On this page">${tocHtml}</aside>
</div>`;
  const active = f === "installation" ? "install" : /reference/.test(f) ? "ref" : "docs";
  writeFileSync(join(OUT, f + ".html"), page({ title: `${title} · kube-vm`, description, body, active }));
  index.push(...searchSections(src, title, f));
});

// Landing page: site/index.html holds the body, wrapped in the shared layout.
const landing = readFileSync(join(ROOT, "site/index.html"), "utf8");
writeFileSync(join(OUT, "index.html"), page({
  title: "kube-vm · fast, simple virtual machines on Linux",
  description: "kube-vm is a small KVM-based virtual machine manager for Linux, with a web UI, copy-on-write disks, checkpoints and an optional LAN switch.",
  body: landing,
  active: "",
}));
writeFileSync(join(OUT, "404.html"), page({
  title: "Page not found · kube-vm",
  description: "Page not found",
  body: `<main id="main"><section class="hero"><h1>Page not found</h1><p class="lede">That page does not exist. It may have moved when the guides were rewritten.</p><div class="cta"><a class="btn primary" href="overview.html">Read the guides</a><button class="btn" data-open-search>Search</button></div></section></main>`,
  active: "",
}).replaceAll('href="assets/', 'href="/assets/').replaceAll('src="assets/', 'src="/assets/'));
writeFileSync(join(OUT, "search-index.json"), JSON.stringify(index));
console.log(`Built ${order.length} guides, ${index.length} search entries -> ${OUT}`);
