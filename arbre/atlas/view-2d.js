/* Atlas — Module Arbre 2D intégral (portage fidèle du moteur 2D original)
 * Cartes HTML détaillées (Marie & Thibaut co-souche, alliances mariage, ères historiques,
 * fratries cliquables, navigation progressive Suite / Retour / Auto-suite, surlignage lignée)
 * harmonisées en prune sombre & jaune or.
 */
window.AtlasView2D = (() => {
  "use strict";

  const BRANCH_COLOR_CLASSIC = {
    root: "#8B6339",
    pas_de_calais: "#9C3A2C",
    lot_cantal: "#2E6444",
    charente_maritime: "#245B82"
  };

  let treeDir = "up"; // up (Bas->Haut) | down (Haut->Bas) | right (Gauche->Droite)
  let rootSosa = 1;
  let windowDepth = 4; // 4 générations affichées à la fois comme dans l'original
  let autoSuite = true;
  let expandedNodes = new Set();
  let cam = { x: 0, y: 0, k: 1 };
  let bounds = { w: 1000, h: 600 };
  let boundEvents = false;
  let ctxRef = null;
  let dragMoved = false;

  function resetExpanded(root, depth) {
    expandedNodes.clear();
    const q = [{ s: root, d: 1 }];
    while (q.length) {
      const { s, d } = q.shift();
      if (d < depth) {
        expandedNodes.add(s);
        q.push({ s: s * 2, d: d + 1 });
        q.push({ s: s * 2 + 1, d: d + 1 });
      }
    }
  }

  function parseYr(val) {
    if (typeof val === "number") return val;
    const m = String(val || "").match(/(\d{4})/);
    return m ? parseInt(m[1], 10) : null;
  }

  function shortEra(birthDate) {
    const y = parseYr(birthDate);
    if (!y) return "";
    if (y <= 1610) return "Henri IV";
    if (y <= 1643) return "Louis XIII";
    if (y <= 1715) return "Louis XIV";
    if (y <= 1774) return "Louis XV";
    if (y <= 1799) return "Révol.";
    if (y <= 1815) return "Empire";
    return "";
  }

  function escapeHtml(s) {
    return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function applyTransform() {
    const stage = document.getElementById("tree2dStageInner");
    if (stage) {
      stage.style.transform = `translate(${cam.x.toFixed(1)}px, ${cam.y.toFixed(1)}px) scale(${cam.k.toFixed(3)})`;
    }
  }

  function fitToScreen() {
    const vp = document.getElementById("tree2dViewport");
    if (!vp) return;
    const vw = vp.clientWidth || 1000;
    const vh = vp.clientHeight || 600;
    const padX = 36, padY = 82;
    cam.k = Math.max(0.32, Math.min(1.12, Math.min((vw - padX * 2) / bounds.w, (vh - padY * 2) / bounds.h)));
    cam.x = Math.round((vw - bounds.w * cam.k) / 2);
    cam.y = Math.round((vh - bounds.h * cam.k) / 2 + 12);
    applyTransform();
  }

  function setRoot(sosa) {
    if (!ctxRef) return;
    const p = ctxRef.bySosa.get(sosa);
    if (!p) return;
    rootSosa = p.implexe ? p.implexe : sosa;
    resetExpanded(rootSosa, windowDepth);
    render(ctxRef, { keepRoot: true });
  }

  function bindOnce() {
    if (boundEvents) return;
    boundEvents = true;
    const vp = document.getElementById("tree2dViewport");
    let dragging = false, sx = 0, sy = 0, px = 0, py = 0;

    vp.addEventListener("wheel", e => {
      e.preventDefault();
      const r = vp.getBoundingClientRect();
      const mx = e.clientX - r.left, my = e.clientY - r.top;
      const factor = Math.max(0.90, Math.min(1.11, Math.exp(-e.deltaY * 0.0022)));
      const nextK = Math.max(0.24, Math.min(2.4, cam.k * factor));
      const ratio = nextK / cam.k;
      cam.x = mx - (mx - cam.x) * ratio;
      cam.y = my - (my - cam.y) * ratio;
      cam.k = nextK;
      applyTransform();
    }, { passive: false });

    vp.addEventListener("pointerdown", e => {
      if (e.target.closest("button")) return;
      dragging = true;
      dragMoved = false;
      sx = e.clientX; sy = e.clientY;
      px = cam.x; py = cam.y;
      vp.classList.add("dragging");
    });
    window.addEventListener("pointermove", e => {
      if (!dragging) return;
      const dx = e.clientX - sx, dy = e.clientY - sy;
      if (Math.hypot(dx, dy) > 5) dragMoved = true;
      cam.x = px + dx;
      cam.y = py + dy;
      applyTransform();
    });
    window.addEventListener("pointerup", () => {
      dragging = false;
      vp.classList.remove("dragging");
    });

    document.getElementById("btn2dDir").addEventListener("click", e => {
      treeDir = treeDir === "up" ? "down" : (treeDir === "down" ? "right" : "up");
      e.currentTarget.textContent = treeDir === "up" ? "↑ Bas → Haut" : (treeDir === "down" ? "↓ Haut → Bas" : "→ Gauche → Droite");
      if (ctxRef) render(ctxRef, { keepRoot: true });
    });
    document.getElementById("btn2dAuto").addEventListener("click", e => {
      autoSuite = !autoSuite;
      e.currentTarget.classList.toggle("active", autoSuite);
    });
    document.getElementById("btn2dHome").addEventListener("click", () => setRoot(1));
    document.getElementById("btn2dFit").addEventListener("click", fitToScreen);
  }

  function render(ctx, opts = {}) {
    ctxRef = ctx;
    bindOnce();

    if (!opts.keepRoot) {
      rootSosa = ctx.rootSosa || 1;
      windowDepth = ctx.maxGenDepth ? Math.min(ctx.maxGenDepth, 5) : 4;
      resetExpanded(rootSosa, windowDepth);
    }

    const { bySosa, relatives, showProofs, hiddenLineages, getLineageKey, getLineageColor, hasProof, communeOf, openPersonDrawer } = ctx;
    const isUp = treeDir === "up";
    const isDown = treeDir === "down";
    const isV = isUp || isDown;

    const sibsBySosa = new Map();
    const relById = new Map();
    (relatives || []).forEach(r => {
      relById.set(r.id, r);
      if (r.siblingOfSosa) {
        if (!sibsBySosa.has(r.siblingOfSosa)) sibsBySosa.set(r.siblingOfSosa, []);
        sibsBySosa.get(r.siblingOfSosa).push(r);
      }
    });

    const nodeW = isV ? 216 : 244;
    const nodeH = isV ? 116 : 112;
    const colW = 304;
    const rowH = 178;
    const gapX = 18;
    const gapY = 20;
    const leftPad = isV ? 96 : 28;
    const topPad = isUp ? 48 : 44;

    const positions = new Map();
    let leafCursor = isV ? leftPad : topPad;
    let visibleMaxRelGen = 1;

    function hasAnyParent(sosa, p) {
      return !p.implexe && (bySosa.has(sosa * 2) || bySosa.has(sosa * 2 + 1));
    }

    function layout(sosa, relGen) {
      const p = bySosa.get(sosa);
      if (!p) return null;
      if (relGen > visibleMaxRelGen) visibleMaxRelGen = relGen;
      const open = expandedNodes.has(sosa);
      const hf = open && bySosa.has(sosa * 2) && !p.implexe;
      const hm = open && bySosa.has(sosa * 2 + 1) && !p.implexe;

      let mainCoord;
      if (!hf && !hm) {
        mainCoord = leafCursor;
        leafCursor += (isV ? nodeW + gapX : nodeH + gapY);
      } else {
        const fc = hf ? layout(sosa * 2, relGen + 1) : null;
        const mc = hm ? layout(sosa * 2 + 1, relGen + 1) : null;
        mainCoord = (fc !== null && mc !== null) ? (fc + mc) / 2 : (fc !== null ? fc : mc);
      }
      const x = isV ? mainCoord : (leftPad + (relGen - 1) * colW);
      const y = isV ? (topPad + (relGen - 1) * rowH) : mainCoord;
      positions.set(sosa, { x, y, person: p, relGen });
      return mainCoord;
    }

    layout(rootSosa, 1);
    if (isUp) {
      for (const pos of positions.values()) {
        pos.y = topPad + (visibleMaxRelGen - pos.relGen) * rowH;
      }
    }

    const totalW = isV ? Math.max(leafCursor + 54, 860) : (80 + visibleMaxRelGen * colW);
    const totalH = isV ? Math.max(topPad + visibleMaxRelGen * rowH + 56, 540) : Math.max(leafCursor + 64, 520);
    bounds = { w: totalW, h: totalH };

    const svg = document.getElementById("tree2dSvg");
    const nodesEl = document.getElementById("tree2dNodes");
    svg.setAttribute("width", totalW);
    svg.setAttribute("height", totalH);

    // Generation labels on left/top
    const rootObj = bySosa.get(rootSosa);
    const baseGen = rootObj ? (rootObj.gen || 1) : 1;
    let pathsHtml = "";
    let nodesHtml = "";

    for (let rg = 1; rg <= visibleMaxRelGen; rg++) {
      const absGen = baseGen + rg - 1;
      if (isV) {
        const rowIdx = isUp ? (visibleMaxRelGen - rg) : (rg - 1);
        const gy = topPad + rowIdx * rowH + nodeH / 2 - 11;
        nodesHtml += `<div class="t2d-gen-pill" style="left:12px;top:${gy}px;">Gén. ${absGen}</div>`;
      } else {
        nodesHtml += `<div class="t2d-gen-pill" style="left:${leftPad + (rg - 1) * colW}px;top:10px;">Gén. ${absGen}</div>`;
      }
    }

    for (const [sosa, pos] of positions.entries()) {
      const p = pos.person;
      const lk = getLineageKey(sosa);
      const col = BRANCH_COLOR_CLASSIC[p.branch] || "#7A542E";
      const proven = hasProof(p);
      const dimmed = (sosa > 3 && hiddenLineages.has(lk)) || (showProofs && !proven && sosa > 3);

      // Links to visible parents
      for (const ps of [sosa * 2, sosa * 2 + 1]) {
        if (!p.implexe && positions.has(ps)) {
          const pPos = positions.get(ps);
          const stroke = BRANCH_COLOR_CLASSIC[pPos.person.branch] || "#BFA986";
          const op = dimmed ? 0.16 : 0.72;
          if (isUp) {
            const x1 = pos.x + nodeW / 2, y1 = pos.y, x2 = pPos.x + nodeW / 2, y2 = pPos.y + nodeH, my = (y1 + y2) / 2;
            pathsHtml += `<path class="t2d-link" data-from="${sosa}" data-to="${ps}" d="M ${x1} ${y1} C ${x1} ${my}, ${x2} ${my}, ${x2} ${y2}" fill="none" stroke="${stroke}" stroke-width="2.2" stroke-opacity="${op}"/>`;
          } else if (isDown) {
            const x1 = pos.x + nodeW / 2, y1 = pos.y + nodeH, x2 = pPos.x + nodeW / 2, y2 = pPos.y, my = (y1 + y2) / 2;
            pathsHtml += `<path class="t2d-link" data-from="${sosa}" data-to="${ps}" d="M ${x1} ${y1} C ${x1} ${my}, ${x2} ${my}, ${x2} ${y2}" fill="none" stroke="${stroke}" stroke-width="2.2" stroke-opacity="${op}"/>`;
          } else {
            const x1 = pos.x + nodeW, y1 = pos.y + nodeH / 2, x2 = pPos.x, y2 = pPos.y + nodeH / 2, mx = (x1 + x2) / 2;
            pathsHtml += `<path class="t2d-link" data-from="${sosa}" data-to="${ps}" d="M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}" fill="none" stroke="${stroke}" stroke-width="2.2" stroke-opacity="${op}"/>`;
          }
        }
      }

      // Golden marriage alliance pill between Father & Mother
      if (isV && !p.implexe && positions.has(sosa * 2) && positions.has(sosa * 2 + 1)) {
        const fPos = positions.get(sosa * 2), mPos = positions.get(sosa * 2 + 1);
        const fx = fPos.x + nodeW, mx = mPos.x, cy = fPos.y + nodeH / 2;
        if (mx > fx + 10) {
          const midX = (fx + mx) / 2;
          const mYr = parseYr(fPos.person.marriageDate || mPos.person.marriageDate);
          const showYr = mYr && (mx - fx >= 54);
          const pillW = showYr ? 48 : 22;
          pathsHtml += `<line class="t2d-link" data-from="${sosa * 2}" data-to="${sosa * 2 + 1}" x1="${fx}" y1="${cy}" x2="${mx}" y2="${cy}" stroke="#C49347" stroke-width="1.5" stroke-dasharray="3 3" stroke-opacity="${dimmed ? 0.14 : 0.72}"/>`;
          pathsHtml += `<g opacity="${dimmed ? 0.25 : 0.96}"><rect x="${midX - pillW / 2}" y="${cy - 9}" width="${pillW}" height="18" rx="9" fill="#FCF9F2" stroke="#C49347" stroke-width="1.1"/><text x="${midX}" y="${cy + 3.5}" text-anchor="middle" font-size="9.5" font-weight="700" font-family="-apple-system,sans-serif" fill="#7A542E">${showYr ? "× " + mYr : "×"}</text></g>`;
        }
      }

      const badges = [];
      if (p.implexe) badges.push(`<span class="t2d-badge imp">Implexe → ${p.implexe}</span>`);
      if (proven) badges.push(`<span class="t2d-badge act">✓ Acte</span>`);
      if (p.story && !p.implexe) badges.push(`<span class="t2d-badge story">✦</span>`);

      const canExpand = hasAnyParent(sosa, p);
      const isOpen = expandedNodes.has(sosa);
      const arrow = isUp ? "↑" : (isDown ? "↓" : "→");
      const toggleBtn = canExpand
        ? (isOpen
            ? `<button type="button" class="t2d-exp is-open" data-collapse="${sosa}" title="Replier cette branche">−</button>`
            : `<button type="button" class="t2d-exp" data-advance="${sosa}" title="Remonter les générations à partir de ${escapeHtml(p.name)}">${arrow} Suite</button>`)
        : "";

      let stepBackBtn = "";
      if (sosa === rootSosa && rootSosa > 1) {
        const ch = bySosa.get(Math.floor(rootSosa / 2));
        const backArrow = isUp ? "↓" : "↑";
        stepBackBtn = `<button type="button" class="t2d-back" data-stepup="${Math.floor(rootSosa / 2)}">${backArrow} ${escapeHtml(ch ? ch.name.split(" ")[0] : "Marie")}</button>`;
      }

      const sibs = (sibsBySosa.get(sosa) || []).filter(r => !(sosa === 1 && rootSosa === 1 && r.id === "rel_thibaut_guillemant"));
      const sibHtml = sibs.length
        ? `<div class="t2d-sibs">${sibs.map(r => `<span class="t2d-sib" title="${escapeHtml(r.relation + " : " + r.name)}">${escapeHtml(r.shortName || r.name)}</span>`).join("")}</div>`
        : "";

      const era = shortEra(p.birthDate);
      const age = p.birthYear && p.deathYear && p.deathYear >= p.birthYear ? p.deathYear - p.birthYear : null;
      const metaRight = age !== null && age >= 80 ? `${age} ans` : era;
      const place = communeOf(p.birthPlace || p.marriagePlace || p.deathPlace);
      const isTwin = sosa === 1 && rootSosa === 1 && relById.has("rel_thibaut_guillemant");

      if (isTwin) {
        nodesHtml += `
          <div class="t2d-card branch-root is-root" style="left:${pos.x}px;top:${pos.y}px;width:${nodeW}px;" data-sosa="1">
            <div class="t2d-top"><span class="t2d-sosa">SOSA 1 · SOUCHE</span><div class="t2d-badges"><span class="t2d-badge act">Frère &amp; Sœur</span></div></div>
            <div class="t2d-name">Marie &amp; Thibaut Guillemant</div>
            <div class="t2d-dates">Marie 2008 · Thibaut 2011</div>
            <div class="t2d-place">Orsay · Étudiants</div>
            ${toggleBtn}
          </div>`;
      } else {
        const branchCls = `branch-${p.branch || "root"}`;
        nodesHtml += `
          <div class="t2d-card ${branchCls} ${dimmed ? "dimmed" : ""} ${sosa === rootSosa ? "is-root" : ""}" style="left:${pos.x}px;top:${pos.y}px;width:${nodeW}px;border-left-color:${col};" data-sosa="${sosa}">
            ${stepBackBtn}
            <div class="t2d-top"><span class="t2d-sosa">SOSA ${sosa}</span><div class="t2d-badges">${badges.join("")}</div></div>
            <div class="t2d-name" title="${escapeHtml(p.name)}">${escapeHtml(p.name)}</div>
            <div class="t2d-dates">${escapeHtml(p.birthYear || "?")} — ${escapeHtml(p.deathYear || "?")}</div>
            ${place && place !== "—" ? `<div class="t2d-place">${escapeHtml(place)}</div>` : ""}
            ${(p.occupation || metaRight) ? `<div class="t2d-meta"><span>${escapeHtml(p.occupation || "")}</span>${metaRight ? `<span class="t2d-era">${metaRight}</span>` : ""}</div>` : ""}
            ${sibHtml}
            ${toggleBtn}
          </div>`;
      }
    }

    svg.innerHTML = pathsHtml;
    nodesEl.innerHTML = nodesHtml;

    // Interactions: click card -> drawer, Suite -> advance root, collapse -> fold, hover -> lineage highlight + Auto-suite
    let autoTimer = null;
    nodesEl.querySelectorAll(".t2d-card[data-sosa]").forEach(card => {
      card.addEventListener("click", e => {
        if (dragMoved || e.target.closest("button")) return;
        const s = +card.dataset.sosa;
        const p = bySosa.get(s);
        openPersonDrawer(p && p.implexe ? p.implexe : s);
      });
      card.addEventListener("mouseenter", () => {
        const s0 = +card.dataset.sosa;
        const lin = new Set([s0]);
        let d = Math.floor(s0 / 2);
        while (d >= 1) { lin.add(d); d = Math.floor(d / 2); }
        const q = [s0];
        while (q.length) {
          const cur = q.shift();
          if (positions.has(cur * 2)) { lin.add(cur * 2); q.push(cur * 2); }
          if (positions.has(cur * 2 + 1)) { lin.add(cur * 2 + 1); q.push(cur * 2 + 1); }
        }
        nodesEl.querySelectorAll(".t2d-card").forEach(c => {
          const on = lin.has(+c.dataset.sosa);
          c.classList.toggle("lin-focus", on);
          c.classList.toggle("lin-fade", !on);
        });
        svg.querySelectorAll(".t2d-link").forEach(lnk => {
          const on = lin.has(+lnk.dataset.from) && lin.has(+lnk.dataset.to);
          lnk.classList.toggle("lin-focus", on);
          lnk.classList.toggle("lin-fade", !on);
        });

        const adv = card.querySelector("[data-advance]");
        const bck = card.querySelector("[data-stepup]");
        const btn = adv || bck;
        const target = adv ? +adv.dataset.advance : (bck ? +bck.dataset.stepup : null);
        if (autoSuite && btn && target && (Date.now() - (window._lastAuto2d || 0) > 850)) {
          clearTimeout(autoTimer);
          btn.classList.add("charging");
          autoTimer = setTimeout(() => {
            if (card.matches(":hover")) {
              window._lastAuto2d = Date.now();
              setRoot(target);
            }
          }, 700);
        }
      });
      card.addEventListener("mouseleave", () => {
        clearTimeout(autoTimer);
        card.querySelectorAll(".charging").forEach(b => b.classList.remove("charging"));
        nodesEl.querySelectorAll(".t2d-card").forEach(c => c.classList.remove("lin-focus", "lin-fade"));
        svg.querySelectorAll(".t2d-link").forEach(lnk => lnk.classList.remove("lin-focus", "lin-fade"));
      });
    });

    nodesEl.querySelectorAll("[data-advance]").forEach(b => {
      b.addEventListener("click", e => { e.stopPropagation(); setRoot(+b.dataset.advance); });
    });
    nodesEl.querySelectorAll("[data-stepup]").forEach(b => {
      b.addEventListener("click", e => { e.stopPropagation(); setRoot(+b.dataset.stepup); });
    });
    nodesEl.querySelectorAll("[data-collapse]").forEach(b => {
      b.addEventListener("click", e => {
        e.stopPropagation();
        const s = +b.dataset.collapse;
        const stack = [s];
        while (stack.length) {
          const cur = stack.pop();
          expandedNodes.delete(cur);
          if (expandedNodes.has(cur * 2)) stack.push(cur * 2);
          if (expandedNodes.has(cur * 2 + 1)) stack.push(cur * 2 + 1);
        }
        render(ctxRef, { keepRoot: true });
      });
    });

    fitToScreen();
  }

  function exportSvg() {
    const svg = document.getElementById("fanSvg");
    if (!svg) return;
    const clone = svg.cloneNode(true);
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    const bg = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    bg.setAttribute("width", "100%");
    bg.setAttribute("height", "100%");
    bg.setAttribute("fill", "#1f151b");
    clone.insertBefore(bg, clone.firstChild);
    const data = new XMLSerializer().serializeToString(clone);
    const blob = new Blob([data], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "Eventail_Guillemant.svg";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return { render, fitToScreen, exportSvg };
})();
