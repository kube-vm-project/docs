// kube-vm website behaviour: theme, navigation, search, copy buttons, tabs.
(() => {
  const root = document.documentElement.dataset.root || "./";

  // Theme (light/dark), remembered per browser.
  const themeBtn = document.getElementById("theme-toggle");
  if (themeBtn) {
    themeBtn.addEventListener("click", () => {
      const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
      document.documentElement.dataset.theme = next;
      try { localStorage.setItem("kv-theme", next); } catch (_) {}
    });
  }

  // Mobile menu.
  const menuBtn = document.getElementById("menu-toggle");
  if (menuBtn) {
    menuBtn.addEventListener("click", () => {
      const open = document.body.classList.toggle("nav-open");
      menuBtn.setAttribute("aria-expanded", String(open));
    });
  }

  // Light-touch shell highlighting and copy buttons for code blocks.
  const esc = (s) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
  document.querySelectorAll("pre > code").forEach((code) => {
    const lang = (code.className.match(/language-(\w+)/) || [])[1];
    if (["bash", "sh", "shell", "console"].includes(lang)) {
      const cmds = /^(sudo|kubevmctl|kube-vm|kube-vm-switchctl|curl|systemctl|apt|dnf|journalctl|docker|make|git)$/;
      code.innerHTML = code.textContent.split("\n").map((line) => {
        const parts = line.match(/("[^"]*"?|'[^']*'?|\s+|[^\s"']+)/g) || [];
        let out = "", comment = false;
        parts.forEach((tok, i) => {
          if (comment) { out += esc(tok); return; }
          if (tok.startsWith("#") && (i === 0 || /^\s+$/.test(parts[i - 1]))) { comment = true; out += '<span class="tok-c">' + esc(tok); return; }
          if (/^["']/.test(tok)) out += `<span class="tok-s">${esc(tok)}</span>`;
          else if (cmds.test(tok)) out += `<span class="tok-k">${esc(tok)}</span>`;
          else if (/^--?[A-Za-z]/.test(tok)) out += `<span class="tok-f">${esc(tok)}</span>`;
          else out += esc(tok);
        });
        return comment ? out + "</span>" : out;
      }).join("\n");
    }
    const pre = code.parentElement;
    const btn = document.createElement("button");
    btn.className = "copy-btn"; btn.type = "button"; btn.textContent = "Copy";
    btn.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(code.textContent); btn.textContent = "Copied"; }
      catch (_) { btn.textContent = "Press Ctrl+C"; }
      setTimeout(() => (btn.textContent = "Copy"), 1600);
    });
    pre.appendChild(btn);
  });

  // Tabs (landing page install box).
  document.querySelectorAll("[data-tabs]").forEach((box) => {
    const tabs = box.querySelectorAll('[role="tab"]');
    tabs.forEach((tab) => tab.addEventListener("click", () => {
      tabs.forEach((t) => {
        const on = t === tab;
        t.setAttribute("aria-selected", String(on));
        document.getElementById(t.getAttribute("aria-controls")).hidden = !on;
      });
    }));
  });

  // "On this page" scroll-spy.
  const tocLinks = [...document.querySelectorAll(".toc a")];
  if (tocLinks.length && "IntersectionObserver" in window) {
    const byId = new Map(tocLinks.map((a) => [decodeURIComponent(a.hash.slice(1)), a]));
    const obs = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) {
          tocLinks.forEach((a) => a.classList.remove("active"));
          byId.get(e.target.id)?.classList.add("active");
        }
      });
    }, { rootMargin: "-70px 0px -70% 0px" });
    byId.forEach((_, id) => { const h = document.getElementById(id); if (h) obs.observe(h); });
  }

  // Search across every guide (index built at publish time).
  const dialog = document.getElementById("search");
  const input = document.getElementById("search-input");
  const list = document.getElementById("search-results");
  let index = null, sel = 0;
  const openSearch = async () => {
    if (!dialog) return;
    dialog.showModal(); input.value = ""; render([]); input.focus();
    if (!index) {
      try { index = await (await fetch(root + "search-index.json")).json(); }
      catch (_) { index = []; }
    }
  };
  const render = (hits, q) => {
    sel = 0;
    if (!q) { list.innerHTML = '<li class="search-empty">Type to search the guides, for example “grow disk” or “TPM”.</li>'; return; }
    if (!hits.length) { list.innerHTML = `<li class="search-empty">No results for “${esc(q)}”.</li>`; return; }
    const re = new RegExp("(" + q.trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")", "gi");
    list.innerHTML = hits.slice(0, 12).map((h, i) =>
      `<li><a href="${root}${h.url}" class="${i === 0 ? "sel" : ""}">${esc(h.title).replace(re, "<mark>$1</mark>")}<small>${esc(h.page)} · ${esc(h.snippet).replace(re, "<mark>$1</mark>")}</small></a></li>`).join("");
  };
  const search = (q) => {
    const words = q.toLowerCase().trim().split(/\s+/).filter(Boolean);
    if (!words.length || !index) return [];
    return index.map((e) => {
      const t = e.title.toLowerCase(), b = e.text.toLowerCase();
      let score = 0;
      for (const w of words) {
        if (t.includes(w)) score += 10; else if (b.includes(w)) score += 2; else return null;
      }
      const pos = b.indexOf(words[0]);
      const snippet = pos >= 0 ? e.text.slice(Math.max(0, pos - 40), pos + 90) : e.text.slice(0, 120);
      return { ...e, score: score + (e.level === 1 ? 3 : 0), snippet: snippet.trim() };
    }).filter(Boolean).sort((a, b) => b.score - a.score);
  };
  if (dialog) {
    document.querySelectorAll("[data-open-search]").forEach((b) => b.addEventListener("click", openSearch));
    input.addEventListener("input", () => render(search(input.value), input.value));
    input.addEventListener("keydown", (e) => {
      const links = [...list.querySelectorAll("a")];
      if (!links.length) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        links[sel]?.classList.remove("sel");
        sel = (sel + (e.key === "ArrowDown" ? 1 : links.length - 1)) % links.length;
        links[sel].classList.add("sel"); links[sel].scrollIntoView({ block: "nearest" });
      } else if (e.key === "Enter") { e.preventDefault(); links[sel].click(); }
    });
    dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.close(); });
    document.addEventListener("keydown", (e) => {
      if ((e.key === "/" || (e.key === "k" && (e.metaKey || e.ctrlKey))) && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) {
        e.preventDefault(); openSearch();
      }
    });
  }
})();
