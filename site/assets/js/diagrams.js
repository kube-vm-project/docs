/* kube-vm interactive diagrams.
 * Markdown pages contain <div class="kv-diagram" data-diagram="NAME"></div>;
 * this script turns each one into a step-through SVG diagram or a widget. */
(function () {
  "use strict";

  var NS = "http://www.w3.org/2000/svg";
  var reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function svg(tag, attrs, parent) {
    var n = document.createElementNS(NS, tag);
    for (var k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }
  function html(tag, attrs, parent, text) {
    var n = document.createElement(tag);
    for (var k in attrs || {}) {
      if (k === "class") n.className = attrs[k];
      else n.setAttribute(k, attrs[k]);
    }
    if (text != null) n.textContent = text;
    if (parent) parent.appendChild(n);
    return n;
  }

  /* ---------- geometry ---------- */
  function centre(n) { return [n.x + n.w / 2, n.y + n.h / 2]; }
  function clip(n, tx, ty, pad) {
    var c = centre(n), dx = tx - c[0], dy = ty - c[1];
    if (!dx && !dy) return c;
    var s = Math.min(dx ? (n.w / 2 + pad) / Math.abs(dx) : Infinity, dy ? (n.h / 2 + pad) / Math.abs(dy) : Infinity);
    return [c[0] + dx * s, c[1] + dy * s];
  }
  function edgeGeometry(a, b, curve) {
    var ca = centre(a), cb = centre(b), p1, p2, mid, d;
    if (!curve) {
      p1 = clip(a, cb[0], cb[1], 2); p2 = clip(b, ca[0], ca[1], 6);
      mid = [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2];
      d = "M" + p1 + " L" + p2;
    } else {
      // Bend away from the straight line, leaving each box towards the bend.
      var mx = (ca[0] + cb[0]) / 2, my = (ca[1] + cb[1]) / 2;
      var dx = cb[0] - ca[0], dy = cb[1] - ca[1], len = Math.hypot(dx, dy) || 1;
      var c = [mx - (dy / len) * curve, my + (dx / len) * curve];
      p1 = clip(a, c[0], c[1], 2); p2 = clip(b, c[0], c[1], 6);
      mid = [(p1[0] + 2 * c[0] + p2[0]) / 4, (p1[1] + 2 * c[1] + p2[1]) / 4];
      d = "M" + p1 + " Q" + c + " " + p2;
    }
    var vertical = Math.abs(p2[1] - p1[1]) > Math.abs(p2[0] - p1[0]);
    return { d: d, mid: mid, vertical: vertical };
  }

  /* ---------- flow diagram ---------- */
  var uid = 0;
  function buildFlow(host, spec) {
    uid++;
    var nodes = {}, edges = {};
    spec.nodes.forEach(function (n) { nodes[n.id] = n; });

    var head = html("div", { class: "kvd-head" }, host);
    html("span", { class: "kvd-tag" }, head, "Interactive");
    html("strong", null, head, spec.title);

    var stage = html("div", { class: "kvd-stage" }, host);
    var root = svg("svg", { viewBox: "0 0 " + spec.w + " " + spec.h, role: "img", "aria-label": spec.title }, stage);
    var defs = svg("defs", {}, root);
    var grad = svg("linearGradient", { id: "kvd-grad", x1: "0", y1: "0", x2: "1", y2: "1" }, defs);
    svg("stop", { offset: "0", "stop-color": "#7c8cff" }, grad);
    svg("stop", { offset: "1", "stop-color": "#2dd4bf" }, grad);
    var mk = "kvd-arr-" + uid;
    var marker = svg("marker", { id: mk, viewBox: "0 0 10 10", refX: "8", refY: "5", markerWidth: "7", markerHeight: "7", orient: "auto-start-reverse" }, defs);
    svg("path", { d: "M0,0 L10,5 L0,10 z", class: "kvd-arrow" }, marker);
    var mkOn = mk + "-on";
    var markerOn = svg("marker", { id: mkOn, viewBox: "0 0 10 10", refX: "8", refY: "5", markerWidth: "7", markerHeight: "7", orient: "auto-start-reverse" }, defs);
    svg("path", { d: "M0,0 L10,5 L0,10 z", fill: "#2dd4bf" }, markerOn);
    var mkBad = mk + "-bad";
    var markerBad = svg("marker", { id: mkBad, viewBox: "0 0 10 10", refX: "8", refY: "5", markerWidth: "7", markerHeight: "7", orient: "auto-start-reverse" }, defs);
    svg("path", { d: "M0,0 L10,5 L0,10 z", fill: "#ef4444" }, markerBad);

    (spec.zones || []).forEach(function (z) {
      var g = svg("g", { class: "kvd-zone" }, root);
      svg("rect", { x: z.x, y: z.y, width: z.w, height: z.h, rx: 14 }, g);
      svg("text", { x: z.x + 12, y: z.y + 20 }, g).textContent = z.label;
    });

    var edgeLayer = svg("g", {}, root);
    var nodeLayer = svg("g", {}, root);
    var token = svg("circle", { r: 6, class: "kvd-token", opacity: 0 }, root);

    spec.edges.forEach(function (e) {
      var geo = edgeGeometry(nodes[e.from], nodes[e.to], e.curve || 0);
      var g = svg("g", { class: "kvd-edge" }, edgeLayer);
      var p = svg("path", { d: geo.d, "marker-end": "url(#" + mk + ")" }, g);
      if (e.both) p.setAttribute("marker-start", "url(#" + mk + ")");
      if (e.label) {
        var t = geo.vertical
          ? svg("text", { x: geo.mid[0] + 8, y: geo.mid[1] + 4, "text-anchor": "start" }, g)
          : svg("text", { x: geo.mid[0], y: geo.mid[1] - 7, "text-anchor": "middle" }, g);
        t.textContent = e.label;
      }
      edges[e.id] = { spec: e, g: g, path: p };
    });

    spec.nodes.forEach(function (n) {
      var g = svg("g", { class: "kvd-node", tabindex: "0", role: "button", "aria-label": n.label }, nodeLayer);
      svg("rect", { x: n.x, y: n.y, width: n.w, height: n.h, rx: 12 }, g);
      var cy = n.y + n.h / 2 + (n.sub ? -3 : 5);
      svg("text", { x: n.x + n.w / 2, y: cy, "text-anchor": "middle" }, g).textContent = n.label;
      if (n.sub) svg("text", { x: n.x + n.w / 2, y: cy + 17, "text-anchor": "middle", class: "sub" }, g).textContent = n.sub;
      n.g = g;
      function show() {
        stop();
        caption(n.label, n.info || n.sub || "");
        clearMarks();
        g.classList.add("on");
      }
      g.addEventListener("click", show);
      g.addEventListener("keydown", function (ev) { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); show(); } });
    });

    var cap = html("div", { class: "kvd-caption", "aria-live": "polite" }, host);
    var capH = html("h5", null, cap), capP = html("p", null, cap);
    function caption(h, p) { capH.textContent = h; capP.textContent = p; }

    var controls = html("div", { class: "kvd-controls" }, host);
    var back = html("button", { type: "button" }, controls, "\u2190 Back");
    var play = html("button", { type: "button" }, controls, "\u25B6 Play");
    var next = html("button", { type: "button" }, controls, "Next \u2192");
    var dots = html("div", { class: "kvd-dots" }, controls);
    var dotBtns = spec.steps.map(function (s, i) {
      var b = html("button", { type: "button", "aria-label": "Step " + (i + 1) + ": " + s.title }, dots, String(i + 1));
      b.addEventListener("click", function () { stop(); go(i); });
      return b;
    });

    var current = -1, timer = null, anim = null, playing = false;

    function clearMarks() {
      root.classList.remove("dim");
      spec.nodes.forEach(function (n) { n.g.classList.remove("on", "good", "bad"); });
      Object.keys(edges).forEach(function (id) {
        var e = edges[id];
        e.g.classList.remove("on", "bad");
        e.path.setAttribute("marker-end", "url(#" + mk + ")");
        if (e.spec.both) e.path.setAttribute("marker-start", "url(#" + mk + ")");
      });
      if (anim) cancelAnimationFrame(anim);
      anim = null;
      token.setAttribute("opacity", 0);
    }

    function go(i) {
      current = Math.max(0, Math.min(spec.steps.length - 1, i));
      var s = spec.steps[current];
      clearMarks();
      root.classList.add("dim");
      (s.on || []).forEach(function (id) { nodes[id] && nodes[id].g.classList.add("on"); });
      (s.good || []).forEach(function (id) { nodes[id] && nodes[id].g.classList.add("good"); });
      (s.bad || []).forEach(function (id) { nodes[id] && nodes[id].g.classList.add("bad"); });
      var flow = (s.flow || []).map(function (f) {
        var rev = f.charAt(0) === "-", id = rev ? f.slice(1) : f, e = edges[id];
        if (!e) return null;
        e.g.classList.add(s.badFlow ? "bad" : "on");
        var m = "url(#" + (s.badFlow ? mkBad : mkOn) + ")";
        if (rev) { e.path.setAttribute("marker-start", m); if (!e.spec.both) e.path.removeAttribute("marker-end"); else e.path.setAttribute("marker-end", "url(#" + mk + ")"); }
        else e.path.setAttribute("marker-end", m);
        return { path: e.path, rev: rev };
      }).filter(Boolean);
      caption((current + 1) + ". " + s.title, s.text);
      dotBtns.forEach(function (b, j) { if (j === current) b.setAttribute("aria-current", "step"); else b.removeAttribute("aria-current"); });
      back.disabled = current === 0;
      next.disabled = current === spec.steps.length - 1 && !playing;
      token.setAttribute("class", "kvd-token" + (s.badFlow ? " bad" : ""));
      if (flow.length && !reduceMotion) runToken(flow);
    }

    function runToken(flow) {
      var k = 0, t0 = null, dur = 1100;
      function frame(ts) {
        if (t0 === null) t0 = ts;
        var f = flow[k], len = f.path.getTotalLength();
        var t = Math.min(1, (ts - t0) / dur);
        var pt = f.path.getPointAtLength((f.rev ? 1 - t : t) * len);
        token.setAttribute("cx", pt.x);
        token.setAttribute("cy", pt.y);
        token.setAttribute("opacity", 1);
        if (t >= 1) { k = (k + 1) % flow.length; t0 = ts + (k === 0 ? 500 : 0); }
        anim = requestAnimationFrame(frame);
      }
      anim = requestAnimationFrame(frame);
    }

    function tick() { go(current >= spec.steps.length - 1 ? 0 : current + 1); }
    function start() {
      if (playing) return;
      playing = true;
      play.textContent = "\u275A\u275A Pause";
      timer = setInterval(tick, 4800);
    }
    function stop() {
      playing = false;
      play.textContent = "\u25B6 Play";
      if (timer) clearInterval(timer);
      timer = null;
      next.disabled = current === spec.steps.length - 1;
    }

    back.addEventListener("click", function () { stop(); go(current - 1); });
    next.addEventListener("click", function () { stop(); go(current + 1); });
    play.addEventListener("click", function () {
      if (playing) stop();
      else { if (current === spec.steps.length - 1) go(0); else go(current + 1); start(); }
    });
    host.tabIndex = 0;
    host.addEventListener("keydown", function (ev) {
      if (ev.target.closest && ev.target.closest(".kvd-node")) return;
      if (ev.key === "ArrowRight") { ev.preventDefault(); stop(); go(current + 1); }
      if (ev.key === "ArrowLeft") { ev.preventDefault(); stop(); go(current - 1); }
    });

    go(0);
    var interacted = false;
    host.addEventListener("pointerdown", function () { interacted = true; });
    if (!reduceMotion && "IntersectionObserver" in window) {
      new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (en.isIntersecting && !interacted) start();
          else if (!en.isIntersecting) stop();
        });
      }, { threshold: 0.55 }).observe(host);
    }
  }

  /* ---------- widget: copy-on-write ---------- */
  function buildCow(host) {
    host.classList.add("kvw");
    var head = html("div", { class: "kvd-head" }, host);
    html("span", { class: "kvd-tag" }, head, "Try it");
    html("strong", null, head, "Copy-on-write: base disk and overlay");
    var body = html("div", { class: "kvd-caption" }, host);
    html("p", null, body, "Pick a cluster in the guest's view, then read or write it. The base disk never changes; writes are appended to the VM's overlay log.");

    var N = 12, letters = "ABCDEFGHIJKL";
    var base = [], overlay = [], index = {}, sel = 0;
    for (var i = 0; i < N; i++) base.push(letters[i] + "1");

    var lanes = html("div", { class: "kvd-caption" }, host);
    function lane(title) {
      var l = html("div", { class: "kvw-lane" }, lanes);
      html("h6", null, l, title);
      return html("div", { class: "kvw-cells" }, l);
    }
    var guestEl = lane("What the guest sees (/dev/vda)");
    var overlayEl = lane("Overlay log (private to this VM, append-only)");
    var baseEl = lane("Base disk (read-only, shared by every VM)");
    var log = html("div", { class: "kvw-log", "aria-live": "polite" }, lanes, "Select a cluster to begin.");

    var row = html("div", { class: "kvd-controls" }, host);
    var readB = html("button", { type: "button" }, row, "Read cluster");
    var writeB = html("button", { type: "button" }, row, "Write cluster");
    var resetB = html("button", { type: "button" }, row, "New VM (empty overlay)");

    function cell(parent, txt, cls, onClick, label) {
      var c = html("button", { type: "button", class: "kvw-cell " + (cls || ""), "aria-label": label || txt }, parent, txt);
      if (onClick) c.addEventListener("click", onClick); else c.disabled = true;
      return c;
    }
    function flash(c) { if (!c) return; c.classList.add("flash"); setTimeout(function () { c.classList.remove("flash"); }, 450); }

    function render(fl) {
      guestEl.innerHTML = ""; overlayEl.innerHTML = ""; baseEl.innerHTML = "";
      var g = [], o = [], b = [];
      for (var i = 0; i < N; i++) {
        (function (i) {
          var v = i in index ? overlay[index[i]].v : base[i];
          g.push(cell(guestEl, v, (i in index ? "dirty " : "") + (i === sel ? "sel" : ""), function () { sel = i; render(); log.textContent = "Cluster " + i + " selected."; }, "Cluster " + i + ": " + v));
          b.push(cell(baseEl, base[i], "", null));
        })(i);
      }
      overlay.forEach(function (e, j) {
        var live = index[e.c] === j;
        o.push(cell(overlayEl, e.v, live ? "dirty" : "", null, "Overlay entry " + j + ": cluster " + e.c + (live ? "" : " (superseded)")));
        if (!live) o[j].style.opacity = ".45";
      });
      if (!overlay.length) cell(overlayEl, "\u2205", "empty", null, "Overlay is empty");
      if (fl) { flash(fl[0] === "g" ? g[fl[1]] : fl[0] === "o" ? o[fl[1]] : b[fl[1]]); }
    }

    readB.addEventListener("click", function () {
      if (sel in index) { log.textContent = "read cluster " + sel + " \u2192 index says overlay entry " + index[sel] + " \u2192 returns " + overlay[index[sel]].v; render(["o", index[sel]]); }
      else { log.textContent = "read cluster " + sel + " \u2192 not in overlay index \u2192 read from base \u2192 returns " + base[sel]; render(["b", sel]); }
    });
    writeB.addEventListener("click", function () {
      var cur = sel in index ? overlay[index[sel]].v : base[sel];
      var v = cur[0] + (parseInt(cur.slice(1), 10) + 1);
      overlay.push({ c: sel, v: v });
      var was = sel in index;
      index[sel] = overlay.length - 1;
      log.textContent = "write cluster " + sel + " \u2192 merge into a full 4 KiB cluster \u2192 append as overlay entry " + (overlay.length - 1) + (was ? " (the older copy stays in the log)" : "") + ". Base unchanged.";
      render(["o", overlay.length - 1]);
    });
    resetB.addEventListener("click", function () {
      overlay = []; index = {};
      log.textContent = "A fresh VM starts with an empty overlay, so every read comes from the shared base.";
      render();
    });
    render();
  }

  /* ---------- widget: growing a disk ---------- */
  function buildDiskGrow(host) {
    host.classList.add("kvw");
    var head = html("div", { class: "kvd-head" }, host);
    html("span", { class: "kvd-tag" }, head, "Try it");
    html("strong", null, head, "Growing a VM's disk");

    var box = html("div", { class: "kvd-caption" }, host);
    var r1 = html("div", { class: "kvw-row" }, box);
    html("label", { for: "kvw-state" }, r1, "VM state");
    var state = html("select", { id: "kvw-state" }, r1);
    ["running", "stopped", "paused", "starting", "stopping"].forEach(function (s) { html("option", { value: s }, state, s); });
    var ginitL = html("label", null, r1);
    var ginit = html("input", { type: "checkbox", checked: "" }, ginitL);
    ginitL.appendChild(document.createTextNode(" Guest uses kube-vm-init"));
    var sharedL = html("label", null, r1);
    var shared = html("input", { type: "checkbox" }, sharedL);
    sharedL.appendChild(document.createTextNode(" Overlay shared with another VM"));

    var r2 = html("div", { class: "kvw-row" }, box);
    html("label", { for: "kvw-size" }, r2, "New size");
    var slider = html("input", { type: "range", id: "kvw-size", min: "1", max: "64", value: "20" }, r2);
    var sizeOut = html("code", null, r2, "20G");

    html("h6", { style: "margin:14px 0 6px;font-size:.78rem;text-transform:uppercase;letter-spacing:.07em;color:var(--muted)" }, box, "Virtual disk (host)");
    var diskBar = html("div", { class: "kvw-bar" }, box);
    var diskBase = html("div", { class: "grow" }, diskBar);
    html("h6", { style: "margin:14px 0 6px;font-size:.78rem;text-transform:uppercase;letter-spacing:.07em;color:var(--muted)" }, box, "ext4 filesystem (guest)");
    var fsBar = html("div", { class: "kvw-bar" }, box);
    var fsFill = html("div", { class: "base" }, fsBar);
    var msg = html("div", { class: "kvw-msg info", "aria-live": "polite", style: "margin-top:14px" }, box,
      "The VM has a 10 GiB disk. Choose a new size and press Grow.");

    var controls = html("div", { class: "kvd-controls" }, host);
    var growB = html("button", { type: "button", class: "primary" }, controls, "Grow disk");
    var restartB = html("button", { type: "button" }, controls, "Restart VM");
    var resetB = html("button", { type: "button" }, controls, "Reset");

    var MAX = 64, disk = 10, fs = 10, pendingDisk = null;
    function draw() {
      diskBase.style.width = (disk / MAX * 100) + "%";
      diskBase.textContent = disk + " GiB" + (pendingDisk ? " (\u2192 " + pendingDisk + " GiB at next start)" : "");
      fsFill.style.width = (fs / MAX * 100) + "%";
      fsFill.textContent = fs + " GiB";
      sizeOut.textContent = slider.value + "G";
    }
    function say(kind, text) { msg.className = "kvw-msg " + kind; msg.textContent = text; }

    slider.addEventListener("input", draw);
    growB.addEventListener("click", function () {
      var want = +slider.value, s = state.value, cur = pendingDisk || disk;
      var cmd = "kubevmctl disk resize vm1 --size " + want + "G";
      if (s === "paused" || s === "starting" || s === "stopping")
        return say("err", cmd + "\n\u2717 Rejected: a " + s + " VM cannot be resized. Resume it or let it finish " + (s === "paused" ? "pausing" : s) + " first.");
      if (shared.checked)
        return say("err", cmd + "\n\u2717 Rejected: the overlay is shared with another VM.");
      if (want <= cur)
        return say("err", cmd + "\n\u2717 Rejected: disks only grow. Pick a size larger than " + cur + " GiB.");
      if (s === "running") {
        disk = want; pendingDisk = null; draw();
        say("ok", cmd + "\n\u2713 live: true. The guest kernel sees " + want + " GiB straight away (virtio-blk config change). " +
          (ginit.checked ? "The filesystem grows when kube-vm-init next boots, or run resize2fs /dev/vda now." : "Run resize2fs /dev/vda inside the guest to use the space."));
      } else {
        pendingDisk = want; draw();
        say("ok", cmd + "\n\u2713 live: false. The overlay records " + want + " GiB; the guest sees it on its next start.");
      }
    });
    restartB.addEventListener("click", function () {
      if (pendingDisk) { disk = pendingDisk; pendingDisk = null; }
      state.value = "running";
      if (ginit.checked && fs < disk) { fs = disk; draw(); say("ok", "Booted. kube-vm-init grew the ext4 root filesystem to " + disk + " GiB (EXT4_IOC_RESIZE_FS)."); }
      else if (fs < disk) { draw(); say("info", "Booted. The disk is " + disk + " GiB but the filesystem is still " + fs + " GiB. Run resize2fs /dev/vda in the guest."); }
      else { draw(); say("info", "Booted. Nothing to grow."); }
    });
    resetB.addEventListener("click", function () {
      disk = 10; fs = 10; pendingDisk = null; slider.value = 20; state.value = "running"; shared.checked = false; ginit.checked = true;
      draw(); say("info", "The VM has a 10 GiB disk. Choose a new size and press Grow.");
    });
    msg.style.whiteSpace = "pre-line";
    draw();
  }

  /* ---------- diagram specs ---------- */
  function N(id, x, y, w, h, label, sub, info) { return { id: id, x: x, y: y, w: w, h: h, label: label, sub: sub, info: info }; }
  function E(id, from, to, label, curve, both) { return { id: id, from: from, to: to, label: label, curve: curve, both: both }; }
  function S(title, text, on, flow, extra) {
    var s = { title: title, text: text, on: on, flow: flow || [] };
    for (var k in extra || {}) s[k] = extra[k];
    return s;
  }

  var specs = {
    architecture: {
      title: "How the pieces fit together", w: 820, h: 450,
      zones: [{ x: 210, y: 10, w: 600, h: 430, label: "Linux host" }],
      nodes: [
        N("cli", 10, 80, 150, 56, "kubevmctl", "command line", "The CLI talks to the daemon over /run/kube-vm/control.sock."),
        N("web", 10, 200, 150, 56, "Your browser", "web UI", "The web UI and REST API are served at https://127.0.0.1:9090."),
        N("daemon", 240, 120, 200, 66, "kube-vm daemon", "control.sock \u00B7 :9090", "kube-vm.service. Starts, stops, pauses and checkpoints VMs, and serves the web UI and API."),
        N("builder", 240, 260, 200, 60, "kube-vm-builder", ":9091 \u00B7 Docker", "kube-vm-builder.service. Turns Docker images into signed ext4 base disks."),
        N("disks", 240, 366, 200, 56, "Disks", "/var/lib/kube-vm", "Base disks are shared and read-only; each VM writes to its own overlay."),
        N("kvm", 560, 36, 220, 56, "KVM", "/dev/kvm", "The Linux kernel's hypervisor. Runs guest code on the real CPU."),
        N("vm", 560, 150, 220, 90, "Guest VM", "vCPUs \u00B7 RAM \u00B7 virtio", "Each VM runs inside the daemon, with virtio disk, network, console and vsock devices."),
        N("sw", 560, 330, 220, 56, "kube-vm-switch", "eBPF \u00B7 optional", "An optional layer-2 switch that puts VMs directly on your LAN.")
      ],
      edges: [
        E("e1", "cli", "daemon", "socket"),
        E("e2", "web", "daemon", "HTTPS"),
        E("e3", "daemon", "kvm", "ioctl"),
        E("e4", "kvm", "vm", "runs"),
        E("e5", "daemon", "vm", "virtio", -30),
        E("e6", "daemon", "builder", "build"),
        E("e7", "builder", "disks", "base disks"),
        E("e8", "disks", "vm", "/dev/vda"),
        E("e9", "vm", "sw", "TAP")
      ],
      steps: [
        S("You ask for a VM", "You use kubevmctl or the web UI. Both talk to the same kube-vm daemon.", ["cli", "web", "daemon"], ["e1", "e2"]),
        S("The daemon creates it with KVM", "The daemon opens /dev/kvm, allocates the guest's RAM and starts one thread per vCPU.", ["daemon", "kvm", "vm"], ["e3", "e4"]),
        S("Devices are emulated in the daemon", "Disk, network, console and vsock are virtio devices handled by the daemon itself.", ["daemon", "vm"], ["e5"]),
        S("Images come from the builder", "kube-vm-builder flattens a Docker image into an ext4 base disk. VMs boot from it via a private overlay.", ["daemon", "builder", "disks", "vm"], ["e6", "e7", "e8"]),
        S("Optional: join your LAN", "By default VMs use NAT. With kube-vm-switch a VM's TAP device is bridged straight onto your network.", ["vm", "sw"], ["e9"])
      ]
    },

    "install-script": {
      title: "What install.sh does", w: 820, h: 300,
      nodes: [
        N("check", 10, 40, 180, 60, "1. Check host", "x86-64 \u00B7 root", "Must be Linux on x86-64, run as root, with no kube-vm package installed. Warns if /dev/kvm, Docker or Linux 6.6+ are missing."),
        N("dl", 220, 40, 180, 60, "2. Download", "bundle + .sha256", "Fetches kube-vm-installer-linux-amd64.tar.gz over HTTPS, with three retries."),
        N("verify", 430, 40, 180, 60, "3. Verify", "SHA-256", "Checks the bundle, then every file against SHA256SUMS."),
        N("ver", 640, 40, 170, 60, "4. Versions", "--upgrade", "With --upgrade, stops if already current and refuses a downgrade without --force."),
        N("files", 640, 200, 170, 60, "5. Install files", "/usr/local/bin", "Each file is written to a temporary name, then moved into place."),
        N("conf", 430, 200, 180, 60, "6. Config", "config init", "Runs kube-vm config init only if /etc/kube-vm/config.json does not exist."),
        N("guest", 220, 200, 180, 60, "7. Guest assets", "kernel \u00B7 initramfs", "Installs the guest kernel and initramfs under /var/lib/kube-vm."),
        N("start", 10, 200, 180, 60, "8. Start", "kube-vm.target", "Enables and starts kube-vm.target (skipped with --no-start). Writes a receipt for later upgrades.")
      ],
      edges: [E("a", "check", "dl"), E("b", "dl", "verify"), E("c", "verify", "ver"), E("d", "ver", "files"), E("e", "files", "conf"), E("f", "conf", "guest"), E("g", "guest", "start")],
      steps: [
        S("Check the host", "Hard requirements stop the script; missing KVM, Docker or an old kernel only cause warnings.", ["check"], []),
        S("Download the bundle", "One tarball holds every program, unit file and guest asset.", ["check", "dl"], ["a"]),
        S("Verify checksums", "If any checksum fails, the script stops before changing anything.", ["dl", "verify"], ["b"]),
        S("Check versions", "Upgrades are no-ops if you are current. Downgrades need --force.", ["verify", "ver"], ["c"]),
        S("Install the files", "Programs go to /usr/local/bin and units to /etc/systemd/system. Each file is replaced atomically.", ["ver", "files"], ["d"]),
        S("Create a configuration", "An existing configuration is never replaced, so upgrades keep your tokens and certificate.", ["files", "conf"], ["e"]),
        S("Install guest assets", "A kernel and initramfs are added so you can boot a VM straight away. Skip with --no-guest-assets.", ["conf", "guest"], ["f"]),
        S("Start the services", "kube-vm.target starts the daemon and builder. The switch is installed but not started.", ["guest", "start"], ["g"], { good: ["start"] })
      ]
    },

    boot: {
      title: "Booting a VM without firmware", w: 820, h: 300,
      zones: [{ x: 230, y: 10, w: 580, h: 280, label: "Guest" }],
      nodes: [
        N("daemon", 10, 110, 170, 70, "kube-vm daemon", "acts as bootloader", "kube-vm loads the kernel itself. There is no BIOS, UEFI or GRUB."),
        N("mem", 260, 190, 250, 60, "Guest memory", "zero page \u00B7 cmdline \u00B7 kernel", "GDT at 0x1000, page tables, zero page at 0x10000, command line at 0x20000, kernel at 1 MiB, initrd at the top of low RAM."),
        N("cpu", 260, 40, 250, 60, "vCPU", "64-bit long mode", "Starts directly in long mode with RIP = 0x100000 + 0x200 and RSI pointing at the zero page."),
        N("kernel", 560, 40, 230, 60, "Linux kernel", "reads zero page", "Finds RAM from the E820 map and devices from virtio_mmio.device= entries."),
        N("init", 560, 120, 230, 60, "kube-vm-init", "/init in initramfs", "Fetches guest config, mounts the root disk, grows it and starts optional services."),
        N("app", 560, 200, 230, 60, "Your entrypoint", "e.g. /sbin/init", "Runs chrooted into the root disk, in its own PID and mount namespaces.")
      ],
      edges: [E("a", "daemon", "mem", "load"), E("b", "daemon", "cpu", "registers"), E("c", "cpu", "kernel", "jump"), E("d", "kernel", "init", "unpack initrd"), E("e", "init", "app", "hand over")],
      steps: [
        S("Lay out memory", "The daemon copies the kernel, initrd, command line and boot parameters into guest RAM.", ["daemon", "mem"], ["a"]),
        S("Prepare the vCPU", "Page tables map the first 1 GiB, and the vCPU is put straight into 64-bit mode.", ["daemon", "cpu"], ["b"]),
        S("Jump to the kernel", "The first guest instruction is the kernel's 64-bit entry point.", ["cpu", "kernel"], ["c"]),
        S("Start kube-vm-init", "The kernel unpacks the initramfs and runs /init, which is kube-vm-init.", ["kernel", "init"], ["d"]),
        S("Run your program", "kube-vm-init mounts newroot and starts your entrypoint.", ["init", "app"], ["e"], { good: ["app"] })
      ]
    },

    virtio: {
      title: "A virtio disk read", w: 820, h: 300,
      zones: [{ x: 10, y: 10, w: 380, h: 280, label: "Guest" }, { x: 430, y: 10, w: 380, h: 280, label: "Host (kube-vm)" }],
      nodes: [
        N("drv", 40, 210, 160, 56, "Guest driver", "virtio-blk"),
        N("ring", 220, 130, 150, 60, "Virtqueue", "packed ring", "Shared memory holding descriptors: which sector, and where to put the data."),
        N("bell", 40, 40, 160, 56, "Notify register", "MMIO write"),
        N("dev", 460, 130, 160, 60, "Block device", "in the daemon"),
        N("file", 640, 50, 150, 56, "Disk file", "base + overlay"),
        N("irq", 640, 210, 150, 56, "Interrupt", "IRQ 5+")
      ],
      edges: [E("a", "drv", "ring"), E("b", "drv", "bell"), E("c", "bell", "dev", "KVM exit"), E("d", "ring", "dev", "read desc"), E("f", "dev", "file", "pread"), E("g", "dev", "irq"), E("h", "irq", "drv", "used")],
      steps: [
        S("Describe the request", "The driver writes a descriptor into the shared virtqueue.", ["drv", "ring"], ["a"]),
        S("Ring the doorbell", "Writing the notify register causes a KVM exit into kube-vm.", ["drv", "bell", "dev"], ["b", "c"]),
        S("Read the descriptor", "kube-vm reads the descriptor straight from guest memory.", ["ring", "dev"], ["d"]),
        S("Do the I/O", "kube-vm reads the host file and copies the data into the guest buffer.", ["dev", "file"], ["f"]),
        S("Signal completion", "The descriptor is marked used and the device's interrupt is raised.", ["dev", "irq", "drv"], ["g", "h"], { good: ["drv"] })
      ]
    },

    nat: {
      title: "NAT networking", w: 820, h: 260,
      zones: [{ x: 10, y: 10, w: 200, h: 240, label: "Guest" }, { x: 240, y: 10, w: 400, h: 240, label: "Host" }],
      nodes: [
        N("guest", 30, 100, 150, 60, "eth0", ".2 of a /30", "For example 10.249.12.6 with netmask 255.255.255.252."),
        N("tap", 260, 100, 140, 60, "TAP kvn\u2026", "gateway .1", "A TAP named kvn plus 12 random hex characters. Its name changes on every start."),
        N("ipt", 480, 100, 140, 60, "iptables", "MASQUERADE", "Rules tagged kube-vm:nat:<tap> forward traffic and rewrite the source address."),
        N("net", 690, 100, 120, 60, "Internet", "via host NIC")
      ],
      edges: [E("a", "guest", "tap", "virtio-net"), E("b", "tap", "ipt", "forward"), E("c", "ipt", "net", "SNAT")],
      steps: [
        S("Guest sends", "The guest sends to its gateway, the .1 address of its /30.", ["guest", "tap"], ["a"]),
        S("Host forwards", "The packet arrives on the TAP and IP forwarding passes it on.", ["tap", "ipt"], ["b"]),
        S("Masquerade", "iptables rewrites the source to the host's address and sends it out.", ["ipt", "net"], ["c"]),
        S("Replies come back", "Replies match the connection and are forwarded back to the guest.", ["net", "ipt", "tap", "guest"], ["-c", "-b", "-a"], { good: ["guest"] })
      ]
    },

    "switch": {
      title: "kube-vm-switch forwarding", w: 820, h: 320,
      zones: [{ x: 200, y: 10, w: 610, h: 300, label: "Host (eBPF/TCX)" }],
      nodes: [
        N("lan", 10, 130, 160, 60, "LAN", "other machines"),
        N("up", 230, 130, 160, 60, "Uplink", "eth0"),
        N("host", 440, 240, 160, 56, "Host stack", "host's own MAC"),
        N("vm1", 640, 50, 150, 56, "VM 1", "TAP \u00B7 MAC A"),
        N("vm2", 640, 140, 150, 56, "VM 2", "TAP \u00B7 MAC B"),
        N("vm3", 640, 230, 150, 56, "VM 3", "spoofed MAC")
      ],
      edges: [E("a", "lan", "up"), E("b", "up", "vm1", "", -10), E("c", "up", "vm2"), E("d", "up", "host"), E("e", "vm1", "vm2", "", 0), E("f", "vm3", "up", "", 20)],
      steps: [
        S("Frame for a guest", "A frame from the LAN for a known guest MAC goes straight to that guest's TAP, in the kernel.", ["lan", "up", "vm1"], ["a", "b"]),
        S("Frame for the host", "Frames for the host's MAC carry on to the host as normal.", ["lan", "up", "host"], ["a", "d"]),
        S("Broadcast", "Broadcast and multicast frames are copied to every guest, and the original carries on to the host.", ["up", "vm1", "vm2", "host"], ["a", "b", "c", "d"]),
        S("Guest to guest", "A frame from one guest to another is delivered directly.", ["vm1", "vm2"], ["e"]),
        S("Spoofing is dropped", "A guest may only send with the MAC registered for its port. Anything else is dropped.", ["vm3"], ["f"], { bad: ["vm3"], badFlow: true })
      ]
    },

    "image-pipeline": {
      title: "From Docker image to base disk", w: 820, h: 240,
      nodes: [
        N("df", 10, 90, 120, 60, "Dockerfile", "optional"),
        N("img", 150, 90, 120, 60, "Image", "BuildKit"),
        N("tar", 290, 90, 120, 60, "Export", "tar stream", "A stopped container is created and its filesystem exported. No container ever runs."),
        N("ext4", 430, 90, 120, 60, "ext4 disk", "sparse \u00B7 loop", "A sparse file of the requested size, formatted ext4 and loop-mounted."),
        N("sign", 570, 90, 110, 60, "Check & sign", "e2fsck \u00B7 Ed25519", "Signatures are written as .manifest and .sig files beside the disk."),
        N("pub", 700, 90, 110, 60, "Publish", "base-disks/")
      ],
      edges: [E("a", "df", "img"), E("b", "img", "tar"), E("c", "tar", "ext4"), E("d", "ext4", "sign"), E("e", "sign", "pub")],
      steps: [
        S("Build", "If you give a Dockerfile, the builder builds and tags it with BuildKit.", ["df", "img"], ["a"]),
        S("Export", "The image's filesystem is exported as a tar stream.", ["img", "tar"], ["b"]),
        S("Create and fill", "The tar stream is extracted into a fresh ext4 disk.", ["tar", "ext4"], ["c"]),
        S("Check and sign", "The disk is synced, unmounted, checked with e2fsck and optionally signed.", ["ext4", "sign"], ["d"]),
        S("Publish", "The disk lands in /var/lib/kube-vm/base-disks, ready for --base-disk.", ["sign", "pub"], ["e"], { good: ["pub"] })
      ]
    },

    checkpoint: {
      title: "Saving and restoring a checkpoint", w: 820, h: 280,
      nodes: [
        N("vm", 10, 110, 170, 60, "Running VM", "vCPUs \u00B7 RAM \u00B7 devices"),
        N("pause", 220, 110, 160, 60, "Quiesce", "pause vCPUs \u00B7 stop I/O"),
        N("state", 420, 30, 180, 60, "Machine state", "CPU \u00B7 IRQ \u00B7 timers \u00B7 virtio"),
        N("ram", 420, 110, 180, 60, "Guest RAM", "incl. balloon"),
        N("disk", 420, 190, 180, 60, "Disks", "flattened to full size"),
        N("file", 640, 110, 170, 60, "Checkpoint", "format v3")
      ],
      edges: [E("a", "vm", "pause"), E("b", "pause", "state"), E("c", "pause", "ram"), E("d", "pause", "disk"), E("e", "state", "file"), E("f", "ram", "file"), E("g", "disk", "file")],
      steps: [
        S("Quiesce", "Every vCPU is paused and new disk and network I/O stops.", ["vm", "pause"], ["a"]),
        S("Capture state", "Registers, XSAVE, MSRs, interrupt controllers, timers and virtio queue positions are saved.", ["pause", "state"], ["b"]),
        S("Capture RAM and disks", "Guest memory and the full logical contents of every disk are written out.", ["pause", "ram", "disk"], ["c", "d"]),
        S("Write the checkpoint", "Everything is saved as format v3 files you can move to a compatible host.", ["state", "ram", "disk", "file"], ["e", "f", "g"]),
        S("Restore", "Later, even after a daemon restart, the VM carries on exactly where it stopped. VMs using vsock cannot be checkpointed.", ["file", "state", "ram", "disk", "pause", "vm"], ["-e", "-f", "-g", "-b", "-c", "-d", "-a"], { good: ["vm"] })
      ]
    },

    "guest-init": {
      title: "kube-vm-init boot sequence", w: 820, h: 300,
      nodes: [
        N("mnt", 10, 30, 180, 56, "Basic mounts", "/dev /proc /sys \u2026"),
        N("cfg", 215, 30, 180, 56, "Guest config", "vsock :1026"),
        N("net", 420, 30, 180, 56, "Network", "config or DHCP"),
        N("prot", 625, 30, 185, 56, "Protections", "bpffs guard \u00B7 Tetragon"),
        N("root", 625, 200, 185, 56, "Root disk", "mount \u00B7 grow ext4"),
        N("sec", 420, 200, 180, 56, "vTPM \u00B7 Shirudo", "if requested"),
        N("id", 215, 200, 180, 56, "Identity", "hostname \u00B7 DNS"),
        N("ep", 10, 200, 180, 56, "Entrypoint", "chroot \u00B7 namespaces")
      ],
      edges: [E("a", "mnt", "cfg"), E("b", "cfg", "net"), E("c", "net", "prot"), E("d", "prot", "root"), E("e", "root", "sec"), E("f", "sec", "id"), E("g", "id", "ep")],
      steps: [
        S("Basic mounts", "Mounts /dev, /proc, /tmp, /run, /sys and /var, installs signal handlers and connects logs to the host.", ["mnt"], []),
        S("Guest config", "If ginit.config_port is set, the JSON guest config is fetched from the host over vsock.", ["mnt", "cfg"], ["a"]),
        S("Network", "Interfaces are set up from the guest config, or with DHCP when dhcp=true.", ["cfg", "net"], ["b"]),
        S("Protections", "Mounts are made private, the bpffs guard starts, and Tetragon runs if present.", ["net", "prot"], ["c"]),
        S("Root disk", "The newroot device is mounted at /mnt and the ext4 filesystem is grown to fill the disk.", ["prot", "root"], ["d"]),
        S("Security services", "The vTPM and Shirudo start if you asked for them.", ["root", "sec"], ["e"]),
        S("Identity", "The hostname and DNS settings are written into the new root.", ["sec", "id"], ["f"]),
        S("Hand over", "Your entrypoint starts chrooted into /mnt. ginit then watches for exit or shutdown.", ["id", "ep"], ["g"], { good: ["ep"] })
      ]
    },

    "guest-config": {
      title: "Guest config over vsock", w: 820, h: 260,
      zones: [{ x: 10, y: 10, w: 380, h: 240, label: "Host" }, { x: 430, y: 10, w: 380, h: 240, label: "Guest" }],
      nodes: [
        N("you", 30, 50, 160, 56, "You", "--guest-config"),
        N("daemon", 210, 120, 160, 60, "kube-vm", "CID 2 \u00B7 port 1026", "Validates the JSON (64 KiB max), adds a vsock device and sets ginit.config_port=1026."),
        N("ginit", 460, 120, 160, 60, "kube-vm-init", "early boot"),
        N("apply", 640, 50, 150, 56, "Network \u00B7 DNS", "hostname"),
        N("root", 640, 180, 150, 56, "Root \u00B7 entrypoint", "params")
      ],
      edges: [E("a", "you", "daemon"), E("b", "ginit", "daemon", "connect", -30), E("c", "daemon", "ginit", "document", -30), E("d", "ginit", "apply"), E("e", "ginit", "root")],
      steps: [
        S("You supply a config", "Pass a JSON file at start, or fill in the form in the web UI.", ["you", "daemon"], ["a"]),
        S("ginit connects", "Early in boot, ginit opens a vsock connection to the host, CID 2, on port 1026.", ["ginit", "daemon"], ["b"]),
        S("kube-vm answers", "The daemon sends the guest config document.", ["daemon", "ginit"], ["c"]),
        S("ginit applies it", "Interfaces, addresses, DNS, hostname, the root device, the entrypoint and extra params are applied.", ["ginit", "apply", "root"], ["d", "e"], { good: ["apply", "root"] })
      ]
    },

    vtpm: {
      title: "The in-guest virtual TPM", w: 820, h: 300,
      zones: [{ x: 10, y: 10, w: 800, h: 280, label: "Guest VM" }],
      nodes: [
        N("cmd", 30, 50, 180, 56, "ginit.vtpm=1", "cmdline or guest config"),
        N("ginit", 30, 180, 180, 56, "kube-vm-init", "after root mount"),
        N("svc", 260, 180, 180, 56, "vTPM service", "TPM 2.0 in Go", "A separate process. Memory is locked and core dumps are disabled."),
        N("proxy", 490, 180, 140, 56, "/dev/vtpmx", "kernel proxy"),
        N("dev", 660, 180, 130, 56, "/dev/tpm0", "/dev/tpmrm0"),
        N("app", 660, 50, 130, 56, "Your software", "tpm2-tools \u2026"),
        N("state", 260, 50, 180, 56, "State file", "/var/lib/ginit/vtpm", "One JSON file in a 0700 directory, written atomically. Contains seeds: keep it secret. Not used with ginit.vtpm=ephemeral.")
      ],
      edges: [E("a", "cmd", "ginit"), E("b", "ginit", "svc", "start"), E("c", "svc", "proxy", "create"), E("d", "proxy", "dev"), E("e", "app", "dev", "commands"), E("f", "svc", "state", "save", 0, true)],
      steps: [
        S("Ask for a TPM", "Add ginit.vtpm=1 (persistent) or ginit.vtpm=ephemeral to the command line or guest config.", ["cmd", "ginit"], ["a"]),
        S("Start the service", "After mounting the root disk, kube-vm-init starts the vTPM service.", ["ginit", "svc"], ["b"]),
        S("Create the device", "The service asks the kernel's vTPM proxy for a new TPM 2.0 device. It waits up to 30 seconds.", ["svc", "proxy", "dev"], ["c", "d"]),
        S("Use it", "Software in the guest uses /dev/tpm0 or /dev/tpmrm0 as if it were a real chip.", ["app", "dev", "proxy", "svc"], ["e", "-d", "-c"]),
        S("Keep state", "In persistent mode, state is saved to the root disk and flushed at shutdown.", ["svc", "state"], ["f"], { good: ["state"] })
      ]
    },

    "pause-wake": {
      title: "Idle pause, RAM to disk, and wake", w: 820, h: 280,
      nodes: [
        N("run", 10, 110, 150, 60, "Running", "busy"),
        N("idle", 220, 110, 160, 60, "Idle", "<1% CPU \u00B7 no traffic"),
        N("paused", 440, 110, 150, 60, "Paused", "activity timeout"),
        N("disk", 650, 110, 160, 60, "Paused to disk", "disk timeout"),
        N("pkt", 650, 10, 160, 50, "Network frame", "held, not lost")
      ],
      edges: [E("a", "run", "idle"), E("b", "idle", "paused"), E("c", "paused", "disk"), E("w", "pkt", "disk"), E("r", "disk", "run", "wake", -170)],
      steps: [
        S("Running", "The daemon samples every VM's CPU use and TAP/NAT counters once a second.", ["run"], []),
        S("Idle", "Under 1% of a core with no traffic, the VM shows as idle. Any activity resets the timer.", ["run", "idle"], ["a"]),
        S("Paused", "After the activity timeout, the vCPUs are paused. RAM stays in memory.", ["idle", "paused"], ["b"]),
        S("RAM to disk", "After the disk timeout, RAM is written to disk (encrypted by default) and freed.", ["paused", "disk"], ["c"]),
        S("Wake on network", "An incoming frame wakes the VM. The frame is held and delivered once RAM is restored. vsock does not wake a VM.", ["pkt", "disk", "run"], ["w", "r"], { good: ["run"] })
      ]
    },

    "agentic-egress": {
      title: "Agentic VM egress filter", w: 820, h: 280,
      nodes: [
        N("agent", 10, 110, 160, 60, "Coding agent", "in the VM"),
        N("filter", 250, 110, 180, 60, "Egress filter", "DNS \u00B7 Host \u00B7 SNI", "Layer 7: it checks names, not IP addresses."),
        N("api", 560, 20, 240, 50, "api.github.com", "on the allowlist"),
        N("model", 560, 90, 240, 50, "Model API", "added automatically"),
        N("evil", 560, 160, 240, 50, "unknown.example", "not allowed"),
        N("lan", 560, 225, 240, 46, "192.168.1.10", "private range")
      ],
      edges: [E("a", "agent", "filter"), E("b", "filter", "api"), E("c", "filter", "model"), E("d", "filter", "evil"), E("e", "filter", "lan")],
      steps: [
        S("Allowed domain", "example.com matches the domain and all its subdomains; *.example.com matches subdomains only.", ["agent", "filter", "api"], ["a", "b"], { good: ["api"] }),
        S("Agent's own API", "Each selected agent's model API domains are allowed automatically, unless you pass --no-agent-domains.", ["agent", "filter", "model"], ["a", "c"], { good: ["model"] }),
        S("Anything else is dropped", "Unlisted domains, and all guest IPv6, are dropped and recorded in the audit log.", ["agent", "filter", "evil"], ["a", "d"], { bad: ["evil"], badFlow: true }),
        S("Private addresses", "RFC 1918, CGNAT and ULA destinations are blocked unless you set --allow-private.", ["agent", "filter", "lan"], ["a", "e"], { bad: ["lan"], badFlow: true })
      ]
    }
  };

  var widgets = { cow: buildCow, "disk-grow": buildDiskGrow };

  function init() {
    document.querySelectorAll(".kv-diagram[data-diagram]").forEach(function (host) {
      if (host.dataset.ready) return;
      var name = host.dataset.diagram;
      host.dataset.ready = "1";
      if (widgets[name]) widgets[name](host);
      else if (specs[name]) buildFlow(host, specs[name]);
      else host.remove();
    });
  }

  window.KubeVMDiagrams = { init: init, specs: specs };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
