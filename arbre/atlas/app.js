/* Des mines aux plateaux — Atlas généalogique Guillemant (V2)
 * Application autonome exploitant ../data/tree_data.js (lecture seule)
 * Chantiers V2 :
 *  1. Éventail chronologique zoom-curseur, typographie adaptative & surlignage de lignée
 *  2. Visionneuse d'archives annotée (bande jaune mobile, zoom 250%, personnes citées, contexte historique) + frise Actes
 *  3. Carte communale avec vrais polygones GeoJSON (geo.api.gouv.fr), lecture temporelle animée & rayon d'ancrage 15 km
 */
(() => {
  "use strict";

  const readParentArr = k => {
    try { return window.parent && window.parent !== window && Array.isArray(window.parent[k]) ? window.parent[k] : null; }
    catch { return null; }
  };
  const DATA = Array.isArray(window.ARBRE_DATA) ? window.ARBRE_DATA : (readParentArr("ARBRE_DATA") || []);
  const RELATIVES = Array.isArray(window.ARBRE_RELATIVES) ? window.ARBRE_RELATIVES : (readParentArr("ARBRE_RELATIVES") || []);
  const GALLERY = Array.isArray(window.ARBRE_GALLERY) ? window.ARBRE_GALLERY : (readParentArr("ARBRE_GALLERY") || []);

  const SVG_NS = "http://www.w3.org/2000/svg";
  const CURRENT_YEAR = 2026;
  const TIMELINE_MIN = 1550;
  const TIMELINE_MAX = 2026;

  // 4 Grandparent lineages (unified color system across all views)
  const LINEAGES = {
    guillemant: { key: "guillemant", label: "Guillemant", sub: "Bernard · Pas-de-Calais", color: "#cf7ea8", gpSosa: 4 },
    delmaire:   { key: "delmaire",   label: "Delmaire",   sub: "Marguerite · Pas-de-Calais", color: "#6e9ed1", gpSosa: 5 },
    lherm:      { key: "lherm",      label: "Lherm",      sub: "Jean-Jacques · Lot & Cantal", color: "#8ab55c", gpSosa: 6 },
    morin:      { key: "morin",      label: "Morin",      sub: "Annie · Charente-Maritime", color: "#c97f4a", gpSosa: 7 }
  };
  const LINEAGE_KEYS = ["guillemant", "delmaire", "lherm", "morin"];

  const TERROIR_HUBS = [
    { key: "lot",      name: "Lot & Cantal",      lat: 44.80, lng: 2.18, color: "#8ab55c" },
    { key: "nord",     name: "Pas-de-Calais",     lat: 50.53, lng: 2.48, color: "#cf7ea8" },
    { key: "charente", name: "Charente-Maritime", lat: 45.65, lng: -0.86, color: "#c97f4a" }
  ];

  const state = {
    tab: "arbre",
    arbreMode: "eventail", // eventail | cercle | famille | vies | quilt
    quiltLineage: "all",
    viesSort: "birth",     // birth | age | lineage
    viesExactOnly: false,
    viesQuery: "",
    showProofs: true,
    hiddenLineages: new Set(),
    rootSosa: 1,
    maxGenDepth: null,
    activeYear: null,
    fanZoom: 1,
    fanPanX: 0,
    fanPanY: 0,
    scanZoom: 1,
    scanPanX: 0,
    scanPanY: 0,
    scanHighlightOn: true,
    scanHighlightTopPct: 46,
    actesTab: "preuves",
    galFilter: "all",
    galChrono: true,
    indexQuery: "",
    indexFilter: "missing",
    storyBranch: "all",
    mapZoom: "france",
    mapBase: "vectoriel", // vectoriel | moderne | cassini
    mapYear: 1789,
    mapAllYears: false,
    mapShowRadius: false,
    mapShowMigrations: true,
    mapPlaying: false
  };

  // ==================== DATA INDEXES ====================
  const bySosa = new Map();
  const childrenBySosa = new Map();
  const peopleByMediaSrc = new Map();

  DATA.forEach(p => {
    if (typeof p.sosa === "number" && !bySosa.has(p.sosa)) {
      bySosa.set(p.sosa, p);
    }
    [p.fatherSosa, p.motherSosa].forEach(par => {
      if (typeof par === "number" && par > 0) {
        if (!childrenBySosa.has(par)) childrenBySosa.set(par, []);
        childrenBySosa.get(par).push(p);
      }
    });
    if (Array.isArray(p.localMedia)) {
      p.localMedia.forEach(m => {
        if (!m || !m.src) return;
        const norm = m.src.replace(/^\.?\//, "");
        if (!peopleByMediaSrc.has(norm)) peopleByMediaSrc.set(norm, []);
        peopleByMediaSrc.get(norm).push(p);
      });
    }
  });

  // ==================== HELPERS ====================
  function mediaUrl(src) {
    if (!src) return "";
    if (/^https?:\/\//.test(src) || src.startsWith("../")) return src;
    return "../" + src.replace(/^\.?\//, "");
  }

  function hasProof(p) {
    return Array.isArray(p.localMedia) && p.localMedia.length > 0;
  }

  function getLineageKey(sosa) {
    if (sosa === 1) return "root";
    if (sosa === 2) return "papa";
    if (sosa === 3) return "maman";
    const gen = Math.floor(Math.log2(sosa));
    const gp = sosa >> (gen - 2);
    if (gp === 4) return "guillemant";
    if (gp === 5) return "delmaire";
    if (gp === 6) return "lherm";
    if (gp === 7) return "morin";
    return "root";
  }

  function getLineageColor(key) {
    if (key === "root") return "#f6cc36";
    if (key === "papa") return "#9b84a8";
    if (key === "maman") return "#6e9e6d";
    return (LINEAGES[key] && LINEAGES[key].color) || "#888";
  }

  function shortFirstName(name) {
    if (!name) return "";
    return name.split(/\s+/)[0];
  }

  function communeOf(place) {
    if (!place) return "—";
    return String(place).split(",")[0].trim();
  }

  function normText(s) {
    return String(s || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  }

  function parseYear(val) {
    if (typeof val === "number" && val > 1000 && val < 2100) return val;
    if (!val) return null;
    const m = String(val).match(/(\d{4})/);
    return m ? parseInt(m[1], 10) : null;
  }

  function parseFullDate(str) {
    if (!str) return null;
    const s = String(str).trim();
    const m = s.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (m) {
      return { y: +m[3], m: +m[2], d: +m[1], exact: true, val: +m[3] + (+m[2] - 1) / 12 + (+m[1] - 1) / 365 };
    }
    const y = parseYear(s);
    if (!y) return null;
    const vague = /vers|avant|apr[eè]s|env|ca|\?/i.test(s);
    return { y, m: 6, d: 15, exact: !vague, val: y + 0.5 };
  }

  function hasDoubt(p) {
    const txt = `${p.birthDate || ""} ${p.deathDate || ""} ${p.marriageDate || ""} ${p.story || ""}`;
    return !p.birthYear || !hasProof(p) || /vers|avant|apr[eè]s|\?|\[/i.test(txt);
  }

  function estBirthYear(p) {
    const by = parseYear(p.birthYear) || parseYear(p.birthDate);
    if (by) return { year: by, estimated: false };
    const gen = p.gen || Math.floor(Math.log2(p.sosa)) + 1;
    const kids = childrenBySosa.get(p.sosa) || [];
    for (const k of kids) {
      const kb = parseYear(k.birthYear) || parseYear(k.birthDate);
      if (kb) return { year: kb - 28, estimated: true };
    }
    return { year: Math.max(1555, 2008 - (gen - 1) * 30), estimated: true };
  }

  function estDeathYear(p, birthY) {
    const dy = parseYear(p.deathYear) || parseYear(p.deathDate);
    if (dy && dy >= birthY) return { year: dy, estimated: false };
    if (p.sosa <= 5 && birthY >= 1930) return { year: CURRENT_YEAR, estimated: true };
    return { year: Math.min(CURRENT_YEAR, birthY + 62), estimated: true };
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function svgEl(tag, attrs = {}, parent = null) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, v);
    }
    if (parent) parent.appendChild(el);
    return el;
  }

  function haversineKm(lat1, lng1, lat2, lng2) {
    const R = 6371;
    const toRad = d => (d * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
  }

  function polarToXY(cx, cy, r, deg) {
    const rad = (deg * Math.PI) / 180;
    return [cx + r * Math.cos(rad), cy - r * Math.sin(rad)];
  }

  function wedgePath(cx, cy, rIn, rOut, aStartDeg, aEndDeg) {
    const [x1, y1] = polarToXY(cx, cy, rOut, aStartDeg);
    const [x2, y2] = polarToXY(cx, cy, rOut, aEndDeg);
    const [x3, y3] = polarToXY(cx, cy, rIn, aEndDeg);
    const [x4, y4] = polarToXY(cx, cy, rIn, aStartDeg);
    const largeArc = Math.abs(aStartDeg - aEndDeg) > 180 ? 1 : 0;
    const sweepOut = aStartDeg > aEndDeg ? 1 : 0;
    const sweepIn = sweepOut ? 0 : 1;
    return [
      `M ${x1.toFixed(2)} ${y1.toFixed(2)}`,
      `A ${rOut.toFixed(2)} ${rOut.toFixed(2)} 0 ${largeArc} ${sweepOut} ${x2.toFixed(2)} ${y2.toFixed(2)}`,
      `L ${x3.toFixed(2)} ${y3.toFixed(2)}`,
      `A ${rIn.toFixed(2)} ${rIn.toFixed(2)} 0 ${largeArc} ${sweepIn} ${x4.toFixed(2)} ${y4.toFixed(2)}`,
      "Z"
    ].join(" ");
  }

  function yearToRadius(year, maxR) {
    // Tightly fitted to actual tree span (oldest ancestor 1595) so inner rings get maximum breathing room!
    const FAN_MIN_YEAR = 1590;
    const innerR = 44;
    const yClamped = Math.max(FAN_MIN_YEAR, Math.min(2015, year));
    const t = (2015 - yClamped) / (2015 - FAN_MIN_YEAR);
    return innerR + t * (maxR - innerR);
  }

  // ==================== CHANTIER 1: ARBRE V2 ====================
  function renderLineageLegend() {
    const container = document.getElementById("lineageLegend");
    const counts = { guillemant: 0, delmaire: 0, lherm: 0, morin: 0 };
    const proofs = { guillemant: 0, delmaire: 0, lherm: 0, morin: 0 };
    DATA.forEach(p => {
      const k = getLineageKey(p.sosa);
      if (counts[k] !== undefined) {
        counts[k]++;
        if (hasProof(p)) proofs[k]++;
      }
    });

    container.innerHTML = LINEAGE_KEYS.map(k => {
      const l = LINEAGES[k];
      const dim = state.hiddenLineages.has(k) ? "dimmed" : "";
      return `
        <button type="button" class="legend-item ${dim}" data-toggle-lineage="${k}" title="Afficher/masquer ${l.label}">
          <span class="legend-dot" style="background:${l.color}"></span>
          <span>${l.label}</span>
          <span class="legend-count">${proofs[k]}/${counts[k]}</span>
        </button>`;
    }).join("") + `
      <div class="legend-confidence" aria-label="Code de confiance">
        <span class="conf-item" title="Acte original vérifié et reproduit"><span class="conf-swatch conf-solid"></span>Acte</span>
        <span class="conf-item" title="Non encore vérifié sur acte original"><span class="conf-swatch conf-hatch"></span>À vérifier</span>
        <span class="conf-item" title="Date estimée ou approximative"><span class="conf-swatch conf-dash"></span>Estimé</span>
      </div>`;

    container.querySelectorAll("[data-toggle-lineage]").forEach(btn => {
      btn.addEventListener("click", () => {
        const k = btn.dataset.toggleLineage;
        if (state.hiddenLineages.has(k)) state.hiddenLineages.delete(k);
        else state.hiddenLineages.add(k);
        renderArbre();
      });
    });
  }

  function getSosaAngleSpan(sosa) {
    const TOTAL_LEFT = 192;
    const TOTAL_RIGHT = -12;
    if (sosa <= 1) return [TOTAL_LEFT, TOTAL_RIGHT];
    const gen = Math.floor(Math.log2(sosa));
    const idx = sosa - (1 << gen);
    const count = 1 << gen;
    const step = (TOTAL_LEFT - TOTAL_RIGHT) / count;
    const aStart = TOTAL_LEFT - idx * step;
    const aEnd = aStart - step;
    return [aStart, aEnd];
  }

  function getRelSosaMap(rootSosa) {
    const rel = new Map();
    const root = bySosa.get(rootSosa);
    if (!root) return rel;
    const queue = [{ person: root, rSosa: 1, rGen: 1 }];
    const seen = new Set();
    while (queue.length) {
      const { person, rSosa, rGen } = queue.shift();
      if (seen.has(person.sosa)) continue;
      seen.add(person.sosa);
      rel.set(person.sosa, { rSosa, rGen, person });
      if (rGen >= 14) continue;
      const f = person.fatherSosa ? bySosa.get(person.fatherSosa) : null;
      const m = person.motherSosa ? bySosa.get(person.motherSosa) : null;
      if (f) queue.push({ person: f, rSosa: rSosa * 2, rGen: rGen + 1 });
      if (m) queue.push({ person: m, rSosa: rSosa * 2 + 1, rGen: rGen + 1 });
    }
    return rel;
  }

  function applyFanTransform() {
    const vp = document.getElementById("fanViewport");
    if (vp) {
      vp.setAttribute(
        "transform",
        `translate(${state.fanPanX.toFixed(1)} ${state.fanPanY.toFixed(1)}) scale(${state.fanZoom.toFixed(3)})`
      );
    }
    const lbl = document.getElementById("btnFanZoomReset");
    if (lbl) lbl.textContent = `${Math.round(state.fanZoom * 100)} %`;
  }

  let fanAnimId = null;
  let fanTarget = { zoom: 1, panX: 0, panY: 0 };

  function startFanSmoothAnim() {
    if (fanAnimId) return;
    const step = () => {
      const k = 0.2;
      const dz = fanTarget.zoom - state.fanZoom;
      const dx = fanTarget.panX - state.fanPanX;
      const dy = fanTarget.panY - state.fanPanY;
      if (Math.abs(dz) < 0.002 && Math.abs(dx) < 0.15 && Math.abs(dy) < 0.15) {
        state.fanZoom = fanTarget.zoom;
        state.fanPanX = fanTarget.panX;
        state.fanPanY = fanTarget.panY;
        applyFanTransform();
        fanAnimId = null;
        return;
      }
      state.fanZoom += dz * k;
      state.fanPanX += dx * k;
      state.fanPanY += dy * k;
      applyFanTransform();
      fanAnimId = requestAnimationFrame(step);
    };
    fanAnimId = requestAnimationFrame(step);
  }

  function zoomFanAroundPoint(newZoom, svgX, svgY) {
    const clamped = Math.max(0.75, Math.min(8.0, newZoom));
    const curZ = fanAnimId ? fanTarget.zoom : state.fanZoom;
    const curX = fanAnimId ? fanTarget.panX : state.fanPanX;
    const curY = fanAnimId ? fanTarget.panY : state.fanPanY;
    const ratio = clamped / curZ;
    fanTarget.zoom = clamped;
    fanTarget.panX = svgX - (svgX - curX) * ratio;
    fanTarget.panY = svgY - (svgY - curY) * ratio;
    startFanSmoothAnim();
  }

  function resetFanCamera() {
    if (fanAnimId) {
      cancelAnimationFrame(fanAnimId);
      fanAnimId = null;
    }
    state.fanZoom = 1;
    state.fanPanX = 0;
    state.fanPanY = 0;
    fanTarget = { zoom: 1, panX: 0, panY: 0 };
  }

  function renderArbre() {
    const proofCount = DATA.filter(hasProof).length;
    const kpiNum = document.getElementById("kpiProofCount");
    const kpiLabel = document.getElementById("kpiLabel");
    document.getElementById("btnResetRoot").classList.toggle("hidden", state.rootSosa === 1);
    document.getElementById("btnClearYear").classList.toggle("hidden", !state.activeYear);

    if (state.activeYear) {
      const aliveCount = DATA.filter(p => {
        const eb = estBirthYear(p).year;
        const ed = estDeathYear(p, eb).year;
        return state.activeYear >= eb && state.activeYear <= ed;
      }).length;
      kpiNum.textContent = aliveCount;
      kpiNum.style.color = "var(--yellow)";
      kpiLabel.innerHTML = `ancêtres en vie en <strong>${state.activeYear}</strong>`;
    } else {
      kpiNum.textContent = proofCount;
      kpiNum.style.color = "";
      const rootP = bySosa.get(state.rootSosa);
      kpiLabel.innerHTML = state.rootSosa === 1
        ? `ancêtres sur <span id="kpiTotalCount">${DATA.length}</span> lus<br>sur un acte<br>reproduit ici`
        : `centré sur <strong>${escapeHtml(shortFirstName(rootP?.name || ""))}</strong><br><span style="color:var(--muted);font-size:0.84rem;">Sosa ${state.rootSosa}</span>`;
    }

    document.getElementById("genLabel").textContent = state.maxGenDepth ? `${state.maxGenDepth} gén.` : "Toutes";
    renderLineageLegend();

    const chartHost = document.getElementById("chartHost");
    const view2dHost = document.getElementById("view2dHost");
    const view3dHost = document.getElementById("view3dHost");
    const viesHost = document.getElementById("viesHost");
    const quiltHost = document.getElementById("quiltHost");
    const kpiOverlay = document.querySelector(".kpi-overlay");
    const legendOverlay = document.getElementById("lineageLegend");
    const exportBtn = document.getElementById("btnExportSvg");

    const isFan = state.arbreMode === "eventail";
    kpiOverlay.classList.toggle("hidden", !isFan);
    legendOverlay.classList.toggle("hidden", !(isFan || state.arbreMode === "3d"));
    if (exportBtn) exportBtn.classList.toggle("hidden", !(isFan || state.arbreMode === "2d"));

    chartHost.classList.toggle("hidden", !isFan);
    view2dHost.classList.toggle("hidden", state.arbreMode !== "2d");
    document.body.classList.toggle("mode-2d-parchment", state.tab === "arbre" && state.arbreMode === "2d");
    view3dHost.classList.toggle("hidden", state.arbreMode !== "3d");
    viesHost.classList.toggle("hidden", state.arbreMode !== "vies");
    quiltHost.classList.toggle("hidden", state.arbreMode !== "quilt");

    if (state.arbreMode !== "3d" && window.AtlasView3D) {
      window.AtlasView3D.stop();
    }

    const sharedCtx = {
      data: DATA,
      bySosa,
      relatives: RELATIVES,
      rootSosa: state.rootSosa,
      maxGenDepth: state.maxGenDepth,
      showProofs: state.showProofs,
      hiddenLineages: state.hiddenLineages,
      getLineageKey,
      getLineageColor,
      hasProof,
      communeOf,
      openPersonDrawer
    };

    if (state.arbreMode === "2d" && window.AtlasView2D) {
      window.AtlasView2D.render(sharedCtx);
      return;
    }
    if (state.arbreMode === "3d" && window.AtlasView3D) {
      window.AtlasView3D.start(sharedCtx);
      return;
    }
    if (state.arbreMode === "vies") {
      renderViesView();
      return;
    }
    if (state.arbreMode === "quilt") {
      renderQuiltView();
      return;
    }

    renderFanChart(false);
  }

  function renderFanChart(isClassicCircle) {
    const svg = document.getElementById("fanSvg");
    svg.innerHTML = "";
    const cx = 480;
    const cy = 500;
    const maxR = 420;

    const defs = svgEl("defs", {}, svg);
    // Diagonal hatch patterns per lineage for unverified ancestors (code de confiance)
    ["root", "papa", "maman", ...LINEAGE_KEYS].forEach(k => {
      const col = getLineageColor(k);
      const pat = svgEl("pattern", {
        id: `hatch-${k}`,
        width: "6",
        height: "6",
        patternUnits: "userSpaceOnUse",
        patternTransform: "rotate(45)"
      }, defs);
      svgEl("rect", { width: "6", height: "6", fill: col, "fill-opacity": "0.34" }, pat);
      svgEl("line", { x1: "0", y1: "0", x2: "0", y2: "6", stroke: "#170f14", "stroke-width": "2.4", "stroke-opacity": "0.55" }, pat);
    });
    const vp = svgEl("g", { id: "fanViewport" }, svg);
    const relMap = getRelSosaMap(state.rootSosa);

    // Concentric rings
    const ringGroup = svgEl("g", { class: "rings" }, vp);
    if (!isClassicCircle) {
      [2000, 1900, 1800, 1700, 1600].forEach(yr => {
        const r = yearToRadius(yr, maxR);
        svgEl("circle", {
          cx, cy, r,
          fill: "none",
          stroke: "rgba(255,244,248,0.09)",
          "stroke-width": yr % 100 === 0 ? "1.1" : "0.7"
        }, ringGroup);

        if (yr <= 1900 && yr >= 1600) {
          const [lx, ly] = polarToXY(cx, cy, r, 206);
          const [rx, ry] = polarToXY(cx, cy, r, -26);
          const lt = svgEl("text", {
            x: lx, y: ly + 4,
            fill: "rgba(245,238,242,0.72)",
            "font-size": "13",
            "text-anchor": "middle",
            transform: `rotate(-22 ${lx} ${ly})`
          }, ringGroup);
          lt.textContent = yr;

          const rt = svgEl("text", {
            x: rx, y: ry + 4,
            fill: "rgba(245,238,242,0.72)",
            "font-size": "13",
            "text-anchor": "middle",
            transform: `rotate(22 ${rx} ${ry})`
          }, ringGroup);
          rt.textContent = yr;
        }
      });
    } else {
      const maxGen = state.maxGenDepth || 10;
      for (let g = 1; g <= Math.min(maxGen, 10); g++) {
        const r = 42 + ((g - 1) / Math.max(1, maxGen - 1)) * (maxR - 42);
        svgEl("circle", {
          cx, cy, r,
          fill: "none",
          stroke: "rgba(255,244,248,0.09)",
          "stroke-width": "0.9"
        }, ringGroup);
      }
    }

    // Curved lineage labels + region/period/proofs subtitle arcs around outside
    if (state.rootSosa === 1) {
      const labelGroup = svgEl("g", { class: "lineage-labels" }, vp);
      LINEAGE_KEYS.forEach(k => {
        if (state.hiddenLineages.has(k)) return;
        const lin = LINEAGES[k];
        const members = DATA.filter(p => getLineageKey(p.sosa) === k);
        const proofN = members.filter(hasProof).length;
        const yrs = members.map(p => parseYear(p.birthYear)).filter(Boolean);
        const spanTxt = yrs.length ? `${Math.min(...yrs)}–${Math.max(...yrs)}` : "";
        const region = (lin.sub || "").split("·")[1]?.trim() || "";
        const metaTxt = [region, spanTxt, `${proofN}/${members.length} actes`].filter(Boolean).join(" · ");

        const [aStart, aEnd] = getSosaAngleSpan(lin.gpSosa);

        // Main lineage name arc (slightly higher)
        const rLab = maxR + 26;
        const [sx, sy] = polarToXY(cx, cy, rLab, aStart - 2);
        const [ex, ey] = polarToXY(cx, cy, rLab, aEnd + 2);
        const pathId = `arc-lab-${k}`;
        svgEl("path", {
          id: pathId,
          d: `M ${sx} ${sy} A ${rLab} ${rLab} 0 0 1 ${ex} ${ey}`,
          fill: "none"
        }, defs);
        const t = svgEl("text", {
          fill: lin.color,
          "font-family": "Fraunces, Georgia, serif",
          "font-size": "23",
          "font-weight": "600",
          opacity: "0.95"
        }, labelGroup);
        const tp = svgEl("textPath", {
          href: `#${pathId}`,
          startOffset: "50%",
          "text-anchor": "middle"
        }, t);
        tp.textContent = lin.label;

        // Subtitle arc right below the lineage name: Region · Period · Proof count
        const rSub = maxR + 8;
        const [ssx, ssy] = polarToXY(cx, cy, rSub, aStart - 2);
        const [sex, sey] = polarToXY(cx, cy, rSub, aEnd + 2);
        const subId = `arc-sub-${k}`;
        svgEl("path", {
          id: subId,
          d: `M ${ssx} ${ssy} A ${rSub} ${rSub} 0 0 1 ${sex} ${sey}`,
          fill: "none"
        }, defs);
        const ts = svgEl("text", {
          fill: "rgba(245, 238, 242, 0.72)",
          "font-family": "Inter, sans-serif",
          "font-size": "10.5",
          "font-weight": "500",
          "letter-spacing": "0.02em"
        }, labelGroup);
        const tsp = svgEl("textPath", {
          href: `#${subId}`,
          startOffset: "50%",
          "text-anchor": "middle"
        }, ts);
        tsp.textContent = metaTxt;
      });
    }

    // Wedges
    const wedgeGroup = svgEl("g", { class: "wedges" }, vp);
    const labelLayer = svgEl("g", { class: "wedge-labels", "pointer-events": "none" }, vp);
    const wedgeElsByRelSosa = new Map();
    const tooltip = document.getElementById("fanTooltip");
    const maxGenPlot = state.maxGenDepth || 13;

    const entries = [...relMap.values()].filter(e => e.rSosa > 1 && e.rGen <= maxGenPlot + 1).sort((a, b) => a.rSosa - b.rSosa);

    function highlightDirectPath(rSosa, on) {
      let cur = rSosa;
      while (cur > 1) {
        const el = wedgeElsByRelSosa.get(cur);
        if (el) el.classList.toggle("lineage-highlight", on);
        cur = Math.floor(cur / 2);
      }
    }

    entries.forEach(({ person: p, rSosa, rGen }) => {
      const lKey = getLineageKey(p.sosa);
      if (state.rootSosa === 1 && state.hiddenLineages.has(lKey)) return;

      const [aStart, aEnd] = getSosaAngleSpan(rSosa);
      const color = getLineageColor(lKey);
      const proven = hasProof(p);
      const eb = estBirthYear(p);
      const ed = estDeathYear(p, eb.year);

      let rIn, rOut;
      if (isClassicCircle) {
        const step = (maxR - 42) / maxGenPlot;
        rIn = 42 + (rGen - 2) * step;
        rOut = rIn + step - 1;
      } else {
        const kids = childrenBySosa.get(p.sosa) || [];
        let innerYr = ed.year;
        if (kids.length > 0) {
          const kidBirth = estBirthYear(kids[0]).year;
          if (kidBirth > eb.year && kidBirth < 2016) innerYr = kidBirth;
        }
        if (innerYr - eb.year < 18) innerYr = Math.min(2012, eb.year + 22);
        rIn = yearToRadius(innerYr, maxR);
        rOut = yearToRadius(eb.year, maxR);
        if (rOut - rIn < 6) rOut = rIn + 6;
      }

      const aliveNow = state.activeYear ? (state.activeYear >= eb.year && state.activeYear <= ed.year) : false;
      const proofsMode = state.showProofs && !state.activeYear;
      let fillColor = color;
      let opacity;
      let strokeColor = "#170f14";
      let strokeW = rSosa <= 7 ? "1.6" : "0.7";

      if (state.activeYear) {
        opacity = aliveNow ? 0.98 : 0.14;
        if (aliveNow) {
          strokeColor = "#f6cc36";
          strokeW = rSosa >= 512 ? "3.2" : "1.8";
        }
      } else if (proofsMode) {
        if (proven) {
          opacity = 0.98;
          strokeColor = "#f6cc36";
          strokeW = rSosa <= 7 ? "1.9" : (rSosa >= 512 ? "1.5" : "1.15");
        } else {
          // Keep branch color identity via diagonal hatch pattern (code de confiance)
          fillColor = `url(#hatch-${lKey})`;
          opacity = eb.estimated ? 0.78 : 0.92;
          strokeColor = eb.estimated ? "rgba(255,244,248,0.28)" : "rgba(255,244,248,0.14)";
          strokeW = "0.7";
        }
      } else {
        opacity = eb.estimated ? 0.60 : 0.92;
      }

      const d = wedgePath(cx, cy, rIn, rOut, aStart, aEnd);
      const path = svgEl("path", {
        d,
        fill: fillColor,
        "fill-opacity": opacity.toFixed(2),
        stroke: strokeColor,
        "stroke-width": strokeW,
        "stroke-dasharray": (!isClassicCircle && eb.estimated) ? "3 2" : "none",
        class: "fan-wedge"
      }, wedgeGroup);
      wedgeElsByRelSosa.set(rSosa, path);

      // Auto-adaptive FULL-NAME + DATES vector typography (zero truncation, zero jump on trackpad zoom!)
      const arcDeg = Math.abs(aStart - aEnd);
      const rMid = (rIn + rOut) / 2;
      const aMid = (aStart + aEnd) / 2;
      const arcLenSvg = (arcDeg * Math.PI / 180) * rMid;
      const radThickSvg = rOut - rIn;

      const labelFirst = (state.rootSosa === 1 && rSosa === 2) ? "Papa"
        : (state.rootSosa === 1 && rSosa === 3) ? "Maman"
        : shortFirstName(p.name);
      const labelFull = (state.rootSosa === 1 && rSosa === 2) ? "Papa"
        : (state.rootSosa === 1 && rSosa === 3) ? "Maman"
        : p.name;

      // Uniform, harmonious size ceiling per generation (eliminates jarring neighbor jumps!)
      const genTargetSize = {
        2: 13.0,
        3: 10.2,
        4: 8.2,
        5: 6.8,
        6: 5.4,
        7: 4.0,
        8: 2.8
      };
      const targetSize = genTargetSize[rGen] || Math.max(1.15, 2.8 * Math.pow(0.76, Math.max(0, rGen - 8)));

      // Compare tangential vs radial font-size for the FULL name ("Prénom Nom")
      const fullLen = Math.max(1, labelFull.length);
      const tanFull = Math.min(targetSize, (radThickSvg * 0.7) * 0.78, (arcLenSvg * 0.86) / (fullLen * 0.54));
      const radFull = Math.min(targetSize, (arcLenSvg * 0.7) * 0.78, (radThickSvg * 0.86) / (fullLen * 0.54));
      const bestFull = Math.max(tanFull, radFull);

      // Avoid shrinking a long full name to microscopic size next to a big first name
      const useFull = rSosa <= 7 || bestFull >= targetSize * 0.58;
      const displayText = useFull ? labelFull : labelFirst;
      const charCount = Math.max(1, displayText.length);

      const tanSize = Math.min(targetSize, (radThickSvg * 0.72) * 0.82, (arcLenSvg * 0.86) / (charCount * 0.54));
      const radSize = Math.min(targetSize, (arcLenSvg * 0.72) * 0.82, (radThickSvg * 0.86) / (charCount * 0.54));
      const useTangential = rSosa <= 3 || tanSize >= radSize;
      const fontSize = useTangential ? tanSize : radSize;

      if (rSosa <= 7 || fontSize >= 0.85) {
        const [tx, ty] = polarToXY(cx, cy, rMid, aMid);
        let rot;
        if (useTangential) {
          rot = 90 - aMid;
          if (rot > 90) rot -= 180;
          if (rot < -90) rot += 180;
        } else {
          rot = -aMid;
          if (aMid >= 90) rot = 180 - aMid;
        }

        const alongLen = (useTangential ? arcLenSvg : radThickSvg) * 0.86;
        const crossLen = (useTangential ? radThickSvg : arcLenSvg) * 0.72;
        const clampedSize = Math.max(0.85, fontSize);
        const textFill = (aliveNow || proven || !proofsMode) ? "#1b1116" : "rgba(214,200,210,0.44)";

        const gTxt = svgEl("g", {
          transform: `translate(${tx.toFixed(1)} ${ty.toFixed(1)}) rotate(${rot.toFixed(1)})`,
          opacity: state.activeYear && !aliveNow ? "0.15" : "1"
        }, labelLayer);

        // Show dates line underneath whenever the box has room (stays ultra crisp when zoomed in!)
        const showDatesLine = rSosa > 3 && p.birthYear && crossLen >= clampedSize * 1.95 && alongLen >= clampedSize * 4.8;
        const t1 = svgEl("text", {
          x: 0,
          y: showDatesLine ? (-clampedSize * 0.16).toFixed(2) : (clampedSize * 0.34).toFixed(2),
          fill: textFill,
          "font-size": clampedSize.toFixed(2),
          "font-weight": rSosa <= 7 ? "700" : (rGen <= 6 ? "600" : "500"),
          "text-anchor": "middle"
        }, gTxt);
        t1.textContent = displayText;

        if (showDatesLine) {
          const dateStr = `${p.birthYear}–${p.deathYear || "?"}`;
          const dateSize = Math.min(clampedSize * 0.74, alongLen / (dateStr.length * 0.56));
          const t2 = svgEl("text", {
            x: 0,
            y: (clampedSize * 0.86).toFixed(2),
            fill: textFill,
            opacity: "0.78",
            "font-size": dateSize.toFixed(2),
            "text-anchor": "middle"
          }, gTxt);
          t2.textContent = dateStr;
        }
      }

      path.addEventListener("mouseenter", () => highlightDirectPath(rSosa, true));
      path.addEventListener("mousemove", e => {
        const birthTxt = p.birthDate || (eb.estimated ? `~${eb.year} (estimé)` : "?");
        const deathTxt = p.deathDate || "?";
        tooltip.innerHTML = `
          <div class="tt-name">${escapeHtml(p.name)}</div>
          <div class="tt-meta">Sosa ${p.sosa} · Gén. ${p.gen || "?"}</div>
          <div class="tt-meta">${escapeHtml(birthTxt)} — ${escapeHtml(deathTxt)}</div>
          <div class="tt-meta">${escapeHtml(communeOf(p.birthPlace))}</div>
          ${proven ? `<div class="tt-proof">✓ ${p.localMedia.length} acte(s) / média(s) reproduit(s)</div>` : `<div class="tt-meta" style="margin-top:3px;">Sans acte local reproduit</div>`}
        `;
        tooltip.classList.remove("hidden");
        const rect = document.getElementById("arbreStage").getBoundingClientRect();
        tooltip.style.left = Math.min(rect.width - 260, Math.max(12, e.clientX - rect.left + 14)) + "px";
        tooltip.style.top = Math.max(12, e.clientY - rect.top - 10) + "px";
      });
      path.addEventListener("mouseleave", () => {
        highlightDirectPath(rSosa, false);
        tooltip.classList.add("hidden");
      });
      path.addEventListener("click", () => {
        if (!window._fanJustDragged) openPersonDrawer(p.sosa);
      });
    });

    // Glowing concentric year ARC (constrained strictly to the fan span 192° -> -12°, never spilling outside!)
    if (state.activeYear && !isClassicCircle) {
      const yrR = yearToRadius(state.activeYear, maxR);
      const [asx, asy] = polarToXY(cx, cy, yrR, 192);
      const [aex, aey] = polarToXY(cx, cy, yrR, -12);
      svgEl("path", {
        d: `M ${asx.toFixed(2)} ${asy.toFixed(2)} A ${yrR.toFixed(2)} ${yrR.toFixed(2)} 0 1 1 ${aex.toFixed(2)} ${aey.toFixed(2)}`,
        fill: "none",
        stroke: "#f6cc36",
        "stroke-width": "2.6",
        "stroke-linecap": "round",
        class: "year-ring-glow",
        "pointer-events": "none"
      }, vp);
      [
        { deg: 197, anchor: "end" },
        { deg: -17, anchor: "start" }
      ].forEach(({ deg, anchor }) => {
        const [tx, ty] = polarToXY(cx, cy, yrR, deg);
        const lbl = svgEl("text", {
          x: tx.toFixed(1),
          y: (ty + 4).toFixed(1),
          fill: "#f6cc36",
          "font-family": "Fraunces, Georgia, serif",
          "font-size": "13",
          "font-weight": "700",
          "text-anchor": anchor,
          "pointer-events": "none"
        }, vp);
        lbl.textContent = state.activeYear;
      });
    }

    // Center node
    const rootP = bySosa.get(state.rootSosa);
    const meGroup = svgEl("g", { style: "cursor:pointer" }, vp);
    svgEl("circle", {
      cx, cy, r: 34,
      fill: "#f6cc36",
      stroke: "#170f14",
      "stroke-width": "3"
    }, meGroup);
    if (state.rootSosa === 1) {
      const t1 = svgEl("text", {
        x: cx, y: cy - 8,
        fill: "#1e1419",
        "font-family": "Fraunces, Georgia, serif",
        "font-size": "13.5",
        "font-weight": "700",
        "text-anchor": "middle"
      }, meGroup);
      t1.textContent = "Marie";
      const tAmp = svgEl("text", {
        x: cx, y: cy + 4,
        fill: "#1e1419",
        "font-family": "Fraunces, Georgia, serif",
        "font-size": "10.5",
        "font-weight": "600",
        "text-anchor": "middle",
        opacity: "0.85"
      }, meGroup);
      tAmp.textContent = "&";
      const t2 = svgEl("text", {
        x: cx, y: cy + 16,
        fill: "#1e1419",
        "font-family": "Fraunces, Georgia, serif",
        "font-size": "12.5",
        "font-weight": "700",
        "text-anchor": "middle"
      }, meGroup);
      t2.textContent = "Thibaut";
    } else {
      const meTxt = svgEl("text", {
        x: cx, y: cy + 5,
        fill: "#1e1419",
        "font-family": "Fraunces, Georgia, serif",
        "font-size": "12",
        "font-weight": "700",
        "text-anchor": "middle"
      }, meGroup);
      meTxt.textContent = shortFirstName(rootP?.name || "?").slice(0, 9);
    }
    if (rootP) {
      meGroup.addEventListener("click", () => {
        if (!window._fanJustDragged) openPersonDrawer(rootP.sosa);
      });
    }

    applyFanTransform();
  }

  function renderFamilleView() {
    const host = document.getElementById("familleHost");
    const byGen = new Map();
    DATA.forEach(p => {
      const k = getLineageKey(p.sosa);
      if (state.hiddenLineages.has(k)) return;
      const g = p.gen || 1;
      if (state.maxGenDepth && g > state.maxGenDepth) return;
      if (!byGen.has(g)) byGen.set(g, []);
      byGen.get(g).push(p);
    });

    const gens = [...byGen.keys()].sort((a, b) => a - b);
    host.innerHTML = `<div class="famille-grid">` + gens.map(g => {
      const list = byGen.get(g).sort((a, b) => a.sosa - b.sosa);
      return `
        <div>
          <h3 class="fam-gen-title">Génération ${g} — ${list.length} ancêtre${list.length > 1 ? "s" : ""}</h3>
          <div class="fam-row">
            ${list.map(p => {
              const c = getLineageColor(getLineageKey(p.sosa));
              const pr = hasProof(p);
              return `
                <button type="button" class="fam-card ${pr ? "has-proof" : ""}" style="border-left-color:${c}" data-open-sosa="${p.sosa}">
                  <div class="fam-card-top">
                    <span>Sosa ${p.sosa}</span>
                    ${pr ? `<span class="proof-dot">✓ ${p.localMedia.length}</span>` : ""}
                  </div>
                  <div class="fam-card-name">${escapeHtml(p.name)}</div>
                  <div class="fam-card-dates">${escapeHtml(p.birthYear || "?")} — ${escapeHtml(p.deathYear || "?")} · ${escapeHtml(communeOf(p.birthPlace))}</div>
                </button>`;
            }).join("")}
          </div>
        </div>`;
    }).join("") + `</div>`;

    host.querySelectorAll("[data-open-sosa]").forEach(btn => {
      btn.addEventListener("click", () => openPersonDrawer(+btn.dataset.openSosa));
    });
  }

  // ==================== IDÉE 2 : VUE VIES & CHIFFRES INSOLITES ====================
  function computeInsoliteStats() {
    const exactLifespans = [];
    const byCentury = { 17: [], 18: [], 19: [], 20: [] };
    const marriageAges = [];
    const firstNames = new Map();
    const jobs = new Map();

    DATA.forEach(p => {
      const fn = shortFirstName(p.name);
      if (fn) firstNames.set(fn, (firstNames.get(fn) || 0) + 1);

      if (p.occupation) {
        const cleanJob = p.occupation.split(/[,(/]/)[0].trim();
        if (cleanJob.length >= 3) {
          const key = cleanJob.charAt(0).toUpperCase() + cleanJob.slice(1).toLowerCase();
          jobs.set(key, (jobs.get(key) || 0) + 1);
        }
      }

      const by = parseYear(p.birthYear);
      const dy = parseYear(p.deathYear);
      const my = parseYear(p.marriageDate);

      if (by && dy && dy >= by && dy - by <= 108) {
        const age = dy - by;
        exactLifespans.push({ person: p, age, by, dy });
        const cent = Math.floor(by / 100) + 1;
        if (byCentury[cent]) byCentury[cent].push(age);
      }
      if (by && my && my - by >= 14 && my - by <= 65) {
        marriageAges.push(my - by);
      }
    });

    exactLifespans.sort((a, b) => b.age - a.age);
    const avgAge = exactLifespans.length
      ? Math.round(exactLifespans.reduce((s, x) => s + x.age, 0) / exactLifespans.length)
      : 0;
    const avgMarriage = marriageAges.length
      ? (marriageAges.reduce((s, x) => s + x, 0) / marriageAges.length).toFixed(1).replace(".", ",")
      : "—";

    const centuryAvg = [17, 18, 19, 20]
      .filter(c => byCentury[c].length >= 3)
      .map(c => ({
        label: `${c === 17 ? "XVIIe" : c === 18 ? "XVIIIe" : c === 19 ? "XIXe" : "XXe"}`,
        avg: Math.round(byCentury[c].reduce((s, x) => s + x, 0) / byCentury[c].length)
      }));

    const topNames = [...firstNames.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
    const topJobs = [...jobs.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);

    return {
      doyens: exactLifespans.slice(0, 3),
      avgAge,
      exactCount: exactLifespans.length,
      centuryAvg,
      avgMarriage,
      marriageCount: marriageAges.length,
      topNames,
      topJobs
    };
  }

  function renderViesView() {
    const host = document.getElementById("viesHost");
    const stats = computeInsoliteStats();
    const V_MIN = 1590;
    const V_MAX = 2026;
    const pctOf = yr => Math.max(0, Math.min(100, ((yr - V_MIN) / (V_MAX - V_MIN)) * 100));

    const q = state.viesQuery.trim().toLowerCase();
    let rows = DATA.map(p => {
      const eb = estBirthYear(p);
      const ed = estDeathYear(p, eb.year);
      const exact = !eb.estimated && !ed.estimated;
      const age = Math.max(0, ed.year - eb.year);
      return { p, birthY: eb.year, deathY: ed.year, estBirth: eb.estimated, estDeath: ed.estimated, exact, age, lKey: getLineageKey(p.sosa) };
    }).filter(r => {
      if (state.hiddenLineages.has(r.lKey)) return false;
      if (state.viesExactOnly && !r.exact) return false;
      if (state.maxGenDepth && (r.p.gen || 1) > state.maxGenDepth) return false;
      if (!q) return true;
      return `${r.p.name} ${r.p.sosa} ${r.p.birthPlace || ""} ${r.p.occupation || ""}`.toLowerCase().includes(q);
    });

    if (state.viesSort === "age") {
      rows.sort((a, b) => (b.exact - a.exact) || (b.age - a.age));
    } else if (state.viesSort === "lineage") {
      rows.sort((a, b) => a.lKey.localeCompare(b.lKey) || a.birthY - b.birthY);
    } else {
      rows.sort((a, b) => a.birthY - b.birthY);
    }

    const ticks = [1600, 1650, 1700, 1750, 1800, 1850, 1900, 1950, 2000];
    const milestones = [1693, 1789, 1914];

    host.innerHTML = `
      <div class="vies-inner">
        <div class="insolite-grid">
          <div class="insolite-card">
            <div class="insolite-kicker">Podium des doyens</div>
            <div class="insolite-big">${stats.doyens[0] ? `${stats.doyens[0].age} ans` : "—"}</div>
            <div class="insolite-list">
              ${stats.doyens.map(d => `
                <button type="button" class="insolite-pill-btn" data-open-sosa="${d.person.sosa}">
                  <span>${escapeHtml(d.person.name)}</span>
                  <strong>${d.age} ans</strong>
                </button>`).join("")}
            </div>
          </div>

          <div class="insolite-card">
            <div class="insolite-kicker">Longévité &amp; mariage</div>
            <div class="insolite-big">${stats.avgAge} ans <span style="font-size:0.9rem;color:var(--muted);font-family:var(--sans);font-weight:400;">en moyenne</span></div>
            <div class="insolite-list">
              <div>Âge moyen au mariage : <strong class="hl">${stats.avgMarriage} ans</strong> <span style="color:var(--muted)">(${stats.marriageCount} unions)</span></div>
              <div class="insolite-tags" style="margin-top:4px;">
                ${stats.centuryAvg.map(c => `<span class="insolite-tag">${c.label} <strong>${c.avg} ans</strong></span>`).join("")}
              </div>
            </div>
          </div>

          <div class="insolite-card">
            <div class="insolite-kicker">Prénoms les plus transmis</div>
            <div class="insolite-tags" style="margin-top:4px;">
              ${stats.topNames.map(([n, c]) => `<span class="insolite-tag">${escapeHtml(n)} <strong>×${c}</strong></span>`).join("")}
            </div>
          </div>

          <div class="insolite-card">
            <div class="insolite-kicker">Métiers dominants</div>
            <div class="insolite-tags" style="margin-top:4px;">
              ${stats.topJobs.map(([j, c]) => `<span class="insolite-tag">${escapeHtml(j)} <strong>×${c}</strong></span>`).join("")}
            </div>
          </div>
        </div>

        <div class="vies-toolbar">
          <div class="vies-toolbar-left">
            <div class="segmented">
              <button type="button" class="seg-btn ${state.viesSort === "birth" ? "active" : ""}" data-vies-sort="birth">Naissance</button>
              <button type="button" class="seg-btn ${state.viesSort === "age" ? "active" : ""}" data-vies-sort="age">Longévité</button>
              <button type="button" class="seg-btn ${state.viesSort === "lineage" ? "active" : ""}" data-vies-sort="lineage">Lignée</button>
            </div>
            <button type="button" class="chip ${state.viesExactOnly ? "active" : ""}" id="btnViesExact">Dates exactes</button>
            <input type="search" id="viesSearch" class="dark-input" style="padding:7px 12px;min-width:190px;flex:0;" value="${escapeHtml(state.viesQuery)}" placeholder="Filtrer un nom, métier…">
          </div>
          <div class="vies-count-note">${rows.length} vies affichées · survoler pour comparer les époques</div>
        </div>

        <div class="vies-chart-wrap" id="viesChartWrap">
          <div class="vies-ruler">
            <div class="vies-ruler-label">Ancêtre · Âge</div>
            <div class="vies-ruler-axis">
              ${ticks.map(t => `<span class="vies-tick" style="left:${pctOf(t).toFixed(2)}%">${t}</span>`).join("")}
            </div>
          </div>
          <div class="vies-rows" id="viesRows">
            <div class="vies-hover-line hidden" id="viesHoverLine"><span class="vies-hover-badge" id="viesHoverBadge">1789</span></div>
            ${rows.map(r => {
              const left = pctOf(r.birthY);
              const width = Math.max(0.8, pctOf(r.deathY) - left);
              const col = getLineageColor(r.lKey);
              const pr = hasProof(r.p);
              const showBarTxt = width >= 9;
              return `
                <button type="button" class="vies-row" data-open-sosa="${r.p.sosa}">
                  <span class="vies-row-name">
                    <span style="overflow:hidden;text-overflow:ellipsis;">${escapeHtml(r.p.name)}</span>
                    <span class="vies-age ${r.exact ? "" : "estimated"}" title="${r.exact ? "Âge exact calculé sur dates connues" : "Durée estimée (naissance ou décès non daté exactement)"}">${r.exact ? `${r.age} a.` : `~${r.age}`}</span>
                  </span>
                  <span class="vies-track">
                    ${milestones.map(m => `<span class="vies-milestone" style="left:${pctOf(m).toFixed(2)}%"></span>`).join("")}
                    <span class="vies-bar ${r.exact ? "" : "estimated"} ${pr ? "proven" : ""}" style="left:${left.toFixed(2)}%;width:${width.toFixed(2)}%;background:${col};" title="${r.exact ? "" : "Période estimée — date(s) exacte(s) manquante(s)"}">
                      ${showBarTxt ? `${r.estBirth ? "~" : ""}${r.birthY}–${r.estDeath ? "~" : ""}${r.deathY}` : ""}
                    </span>
                  </span>
                </button>`;
            }).join("")}
          </div>
        </div>
      </div>
    `;

    // Wire interactions
    host.querySelectorAll("[data-open-sosa]").forEach(btn => {
      btn.addEventListener("click", () => openPersonDrawer(+btn.dataset.openSosa));
    });
    host.querySelectorAll("[data-vies-sort]").forEach(btn => {
      btn.addEventListener("click", () => {
        state.viesSort = btn.dataset.viesSort;
        renderViesView();
      });
    });
    const exactBtn = host.querySelector("#btnViesExact");
    if (exactBtn) {
      exactBtn.addEventListener("click", () => {
        state.viesExactOnly = !state.viesExactOnly;
        renderViesView();
      });
    }
    const searchInp = host.querySelector("#viesSearch");
    if (searchInp) {
      searchInp.addEventListener("input", e => {
        state.viesQuery = e.target.value;
        const pos = e.target.selectionStart;
        renderViesView();
        const nextInp = document.getElementById("viesSearch");
        if (nextInp) { nextInp.focus(); nextInp.setSelectionRange(pos, pos); }
      });
    }

    // Live vertical hover cursor line across all lifespan bars
    const rowsEl = host.querySelector("#viesRows");
    const hoverLine = host.querySelector("#viesHoverLine");
    const hoverBadge = host.querySelector("#viesHoverBadge");
    if (rowsEl && hoverLine && hoverBadge) {
      rowsEl.addEventListener("mousemove", e => {
        const firstTrack = rowsEl.querySelector(".vies-track");
        if (!firstTrack) return;
        const tr = firstTrack.getBoundingClientRect();
        if (e.clientX < tr.left || e.clientX > tr.right) {
          hoverLine.classList.add("hidden");
          return;
        }
        const frac = (e.clientX - tr.left) / tr.width;
        const yr = Math.round(V_MIN + frac * (V_MAX - V_MIN));
        const alive = rows.filter(r => yr >= r.birthY && yr <= r.deathY).length;
        const rowsRect = rowsEl.getBoundingClientRect();
        hoverLine.style.left = `${e.clientX - rowsRect.left}px`;
        hoverBadge.textContent = `${yr} · ${alive} en vie`;
        hoverLine.classList.remove("hidden");
      });
      rowsEl.addEventListener("mouseleave", () => hoverLine.classList.add("hidden"));
    }
  }

  // ==================== IDÉE 3 : MATRICE GENEAQUILTS (INRIA) ====================
  function renderQuiltView() {
    const host = document.getElementById("quiltHost");
    const maxG = state.maxGenDepth || 10;

    // Filter persons
    const persons = DATA.filter(p => {
      const lk = getLineageKey(p.sosa);
      if (state.hiddenLineages.has(lk)) return false;
      if (state.quiltLineage !== "all" && p.sosa > 3 && lk !== state.quiltLineage) return false;
      if ((p.gen || 1) > maxG) return false;
      return true;
    }).sort((a, b) => {
      const ga = a.gen || 1;
      const gb = b.gen || 1;
      if (ga !== gb) return ga - gb;
      return a.sosa - b.sosa;
    });

    const personIds = new Set(persons.map(p => p.sosa));

    // Build nuclear family columns from (fatherSosa, motherSosa) -> child(ren)
    const famMap = new Map();
    persons.forEach(child => {
      const f = child.fatherSosa && personIds.has(child.fatherSosa) ? child.fatherSosa : 0;
      const m = child.motherSosa && personIds.has(child.motherSosa) ? child.motherSosa : 0;
      if (!f && !m) return;
      const key = `${f}x${m}`;
      if (!famMap.has(key)) {
        const father = f ? bySosa.get(f) : null;
        const mother = m ? bySosa.get(m) : null;
        const gen = child.gen || 1;
        const lk = getLineageKey(child.sosa);
        famMap.set(key, { key, father, mother, fSosa: f, mSosa: m, children: [], gen, lk });
      }
      famMap.get(key).children.push(child);
    });

    const families = [...famMap.values()].sort((a, b) => {
      if (a.gen !== b.gen) return a.gen - b.gen;
      return (a.fSosa || a.mSosa) - (b.fSosa || b.mSosa);
    });

    const implexesCount = persons.filter(p => p.implexe).length;
    const rowIdxBySosa = new Map();
    persons.forEach((p, i) => rowIdxBySosa.set(p.sosa, i));

    const CELL = 13;
    const LEFT_PAD = 185;
    const TOP_PAD = 74;
    const W = Math.max(520, LEFT_PAD + families.length * CELL + 30);
    const H = Math.max(360, TOP_PAD + persons.length * CELL + 30);

    host.innerHTML = `
      <div class="quilt-inner">
        <div class="quilt-header">
          <div>
            <h2 class="quilt-title">Matrice GeneaQuilts <span style="font-size:0.9rem;color:var(--muted);font-family:var(--sans);font-weight:400;">· méthode Inria</span></h2>
            <p class="quilt-sub">${persons.length} individus en lignes × ${families.length} couples/familles en colonnes — aucun fil ne se croise.${implexesCount ? ` <strong class="hl">${implexesCount} implexe(s) repéré(s) en jaune.</strong>` : ""}</p>
          </div>
          <div class="filter-row" style="margin-bottom:0;">
            <button type="button" class="chip ${state.quiltLineage === "all" ? "active" : ""}" data-quilt-lin="all">Toutes lignées</button>
            <button type="button" class="chip ${state.quiltLineage === "guillemant" ? "active" : ""}" data-quilt-lin="guillemant">Guillemant</button>
            <button type="button" class="chip ${state.quiltLineage === "delmaire" ? "active" : ""}" data-quilt-lin="delmaire">Delmaire</button>
            <button type="button" class="chip ${state.quiltLineage === "lherm" ? "active" : ""}" data-quilt-lin="lherm">Lherm</button>
            <button type="button" class="chip ${state.quiltLineage === "morin" ? "active" : ""}" data-quilt-lin="morin">Morin</button>
          </div>
        </div>

        <div class="quilt-legend">
          <span class="q-leg-item"><span class="q-swatch parent"></span> Parent dans ce couple (couleur = lignée)</span>
          <span class="q-leg-item"><span class="q-swatch child"></span> Enfant issu de ce couple</span>
          <span class="q-leg-item"><span class="q-swatch implexe"></span> Implexe (ancêtre multiple)</span>
          <span style="margin-left:auto;">Survole une case pour croiser ligne &amp; colonne · clique pour ouvrir la fiche</span>
        </div>

        <div class="quilt-scroll-box" id="quiltScrollBox">
          <svg id="quiltSvg" class="quilt-svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"></svg>
        </div>
      </div>
    `;

    const svg = host.querySelector("#quiltSvg");
    const tooltip = document.getElementById("fanTooltip");

    // Crosshair layers
    const rowBand = svgEl("rect", { x: 0, y: 0, width: W, height: CELL, class: "q-crosshair hidden" }, svg);
    const colBand = svgEl("rect", { x: 0, y: 0, width: CELL, height: H, class: "q-crosshair hidden" }, svg);

    // Generation alternating stripes
    let curGen = -1;
    let bandOn = false;
    persons.forEach((p, r) => {
      const g = p.gen || 1;
      if (g !== curGen) {
        curGen = g;
        bandOn = !bandOn;
        if (bandOn) {
          svgEl("line", { x1: 0, y1: TOP_PAD + r * CELL, x2: W, y2: TOP_PAD + r * CELL, stroke: "rgba(255,244,248,0.12)", "stroke-width": 1 }, svg);
        }
      }
      if (bandOn) {
        svgEl("rect", { x: 0, y: TOP_PAD + r * CELL, width: W, height: CELL, class: "q-gen-band" }, svg);
      }
    });

    function placeQuiltTooltip(e, _aboveColumn) {
      const stageRect = document.getElementById("arbreStage").getBoundingClientRect();
      const ttW = tooltip.offsetWidth || 270;
      const ttH = tooltip.offsetHeight || 72;
      const mx = e.clientX - stageRect.left;
      const my = e.clientY - stageRect.top;
      // In a top-left -> bottom-right diagonal GeneaQuilts matrix, dock the tooltip
      // in the opposite empty corner so it never covers parents, children or diamonds.
      const inBottomHalf = my > stageRect.height * 0.5;
      if (inBottomHalf || mx > stageRect.width * 0.55) {
        // Middle-right empty zone
        tooltip.style.left = Math.max(196, Math.min(stageRect.width - ttW - 36, stageRect.width * 0.60)) + "px";
        tooltip.style.top = Math.max(16, (stageRect.height - ttH) * 0.5) + "px";
      } else {
        // Empty bottom-left corner (right next to the vertical left rail)
        tooltip.style.left = Math.min(stageRect.width - ttW - 16, 200) + "px";
        tooltip.style.top = Math.max(16, stageRect.height - ttH - 24) + "px";
      }
    }

    // Create sticky header group (appended last so it always renders above scrolled rows)
    const stickyHeader = document.createElementNS("http://www.w3.org/2000/svg", "g");
    stickyHeader.setAttribute("class", "q-sticky-header");
    svgEl("rect", {
      x: 0, y: 0, width: W, height: TOP_PAD,
      fill: "#170f14"
    }, stickyHeader);
    svgEl("line", {
      x1: 0, y1: TOP_PAD - 0.5, x2: W, y2: TOP_PAD - 0.5,
      stroke: "rgba(255,244,248,0.16)", "stroke-width": 1
    }, stickyHeader);

    // Subtle vertical guides for columns
    families.forEach((fam, c) => {
      if (c % 2 === 0) {
        svgEl("line", { x1: LEFT_PAD + c * CELL, y1: TOP_PAD, x2: LEFT_PAD + c * CELL, y2: H - 20, stroke: "rgba(255,244,248,0.035)" }, svg);
      }
      // Rotated column header (every column if few, or label sample)
      const cx = LEFT_PAD + c * CELL + CELL / 2;
      const fShort = fam.father ? shortFirstName(fam.father.name) : "?";
      const mShort = fam.mother ? shortFirstName(fam.mother.name) : "?";
      const colTxt = svgEl("text", {
        x: cx, y: TOP_PAD - 6,
        class: "q-col-label",
        transform: `rotate(-52 ${cx} ${TOP_PAD - 6})`
      }, stickyHeader);
      colTxt.textContent = `${fShort} × ${mShort}`.slice(0, 14);
      colTxt.addEventListener("mouseenter", e => {
        colBand.setAttribute("x", LEFT_PAD + c * CELL);
        colBand.classList.remove("hidden");
        const chNames = fam.children.map(ch => ch.name).join(", ");
        tooltip.innerHTML = `<div class="tt-name">${escapeHtml(fam.father?.name || "?")} × ${escapeHtml(fam.mother?.name || "?")}</div><div class="tt-meta">Gén. ${fam.gen} · Enfant(s) : ${escapeHtml(chNames)}</div>`;
        tooltip.classList.remove("hidden");
        placeQuiltTooltip(e, true);
      });
      colTxt.addEventListener("mouseleave", () => {
        colBand.classList.add("hidden");
        tooltip.classList.add("hidden");
      });
      colTxt.addEventListener("click", () => {
        if (fam.father) openPersonDrawer(fam.father.sosa);
        else if (fam.mother) openPersonDrawer(fam.mother.sosa);
      });
    });

    // Row labels
    persons.forEach((p, r) => {
      const y = TOP_PAD + r * CELL + CELL * 0.76;
      const lbl = svgEl("text", {
        x: LEFT_PAD - 8, y,
        "text-anchor": "end",
        class: `q-row-label ${p.implexe ? "implexe" : ""}`
      }, svg);
      lbl.textContent = `${p.name} (${p.sosa})`.slice(0, 28);
      lbl.addEventListener("mouseenter", e => {
        rowBand.setAttribute("y", TOP_PAD + r * CELL);
        rowBand.classList.remove("hidden");
        tooltip.innerHTML = `<div class="tt-name">${escapeHtml(p.name)}</div><div class="tt-meta">Sosa ${p.sosa} · Gén. ${p.gen || "?"}${p.implexe ? " · IMPLEXE" : ""}</div><div class="tt-meta">${escapeHtml(p.birthYear || "?")} — ${escapeHtml(p.deathYear || "?")} · ${escapeHtml(communeOf(p.birthPlace))}</div>`;
        tooltip.classList.remove("hidden");
        placeQuiltTooltip(e, false);
      });
      lbl.addEventListener("mouseleave", () => {
        rowBand.classList.add("hidden");
        tooltip.classList.add("hidden");
      });
      lbl.addEventListener("click", () => openPersonDrawer(p.sosa));
    });

    // Draw cells (parents = solid square, children = rotated diamond)
    function bindCellHover(el, p, fam, r, c, role) {
      el.addEventListener("mouseenter", e => {
        rowBand.setAttribute("y", TOP_PAD + r * CELL);
        colBand.setAttribute("x", LEFT_PAD + c * CELL);
        rowBand.classList.remove("hidden");
        colBand.classList.remove("hidden");
        tooltip.innerHTML = `
          <div class="tt-name">${escapeHtml(p.name)} <span style="color:var(--yellow);font-size:0.78rem;">(${role})</span></div>
          <div class="tt-meta">Couple : ${escapeHtml(fam.father?.name || "?")} × ${escapeHtml(fam.mother?.name || "?")}</div>
          <div class="tt-meta">Sosa ${p.sosa} · ${escapeHtml(p.birthYear || "?")} — ${escapeHtml(p.deathYear || "?")}</div>
        `;
        tooltip.classList.remove("hidden");
        placeQuiltTooltip(e, false);
      });
      el.addEventListener("mouseleave", () => {
        rowBand.classList.add("hidden");
        colBand.classList.add("hidden");
        tooltip.classList.add("hidden");
      });
      el.addEventListener("click", () => openPersonDrawer(p.sosa));
    }

    families.forEach((fam, c) => {
      const col = getLineageColor(fam.lk);
      const x = LEFT_PAD + c * CELL;

      // Father cell
      if (fam.fSosa && rowIdxBySosa.has(fam.fSosa)) {
        const r = rowIdxBySosa.get(fam.fSosa);
        const y = TOP_PAD + r * CELL;
        const p = fam.father;
        const rect = svgEl("rect", {
          x: x + 1.5, y: y + 1.5, width: CELL - 3, height: CELL - 3, rx: 2,
          fill: p.implexe ? "#f6cc36" : col,
          "fill-opacity": hasProof(p) ? "1" : "0.68",
          stroke: hasProof(p) ? "#f6cc36" : "none",
          "stroke-width": hasProof(p) ? "1" : "0",
          class: "q-cell"
        }, svg);
        bindCellHover(rect, p, fam, r, c, "Père");
      }

      // Mother cell
      if (fam.mSosa && rowIdxBySosa.has(fam.mSosa)) {
        const r = rowIdxBySosa.get(fam.mSosa);
        const y = TOP_PAD + r * CELL;
        const p = fam.mother;
        const rect = svgEl("rect", {
          x: x + 1.5, y: y + 1.5, width: CELL - 3, height: CELL - 3, rx: 2,
          fill: p.implexe ? "#f6cc36" : col,
          "fill-opacity": hasProof(p) ? "1" : "0.68",
          stroke: hasProof(p) ? "#f6cc36" : "none",
          "stroke-width": hasProof(p) ? "1" : "0",
          class: "q-cell"
        }, svg);
        bindCellHover(rect, p, fam, r, c, "Mère");
      }

      // Child diamond(s)
      fam.children.forEach(ch => {
        if (!rowIdxBySosa.has(ch.sosa)) return;
        const r = rowIdxBySosa.get(ch.sosa);
        const cx = x + CELL / 2;
        const cy = TOP_PAD + r * CELL + CELL / 2;
        const dia = svgEl("polygon", {
          points: `${cx},${cy - 4.2} ${cx + 4.2},${cy} ${cx},${cy + 4.2} ${cx - 4.2},${cy}`,
          fill: ch.implexe ? "#f6cc36" : "transparent",
          stroke: ch.implexe ? "#f6cc36" : "#f5eef2",
          "stroke-width": "1.6",
          class: "q-cell"
        }, svg);
        bindCellHover(dia, ch, fam, r, c, "Enfant");
      });
    });

    // Append sticky column header on top & sync vertical scroll
    svg.appendChild(stickyHeader);
    const scrollBox = host.querySelector("#quiltScrollBox");
    if (scrollBox) {
      scrollBox.addEventListener("scroll", () => {
        stickyHeader.setAttribute("transform", `translate(0, ${scrollBox.scrollTop})`);
      }, { passive: true });
    }

    // Wire lineage filter chips
    host.querySelectorAll("[data-quilt-lin]").forEach(btn => {
      btn.addEventListener("click", () => {
        state.quiltLineage = btn.dataset.quiltLin;
        renderQuiltView();
      });
    });
  }

  // ==================== STACKED DENSITY TIMELINE ====================
  function computeYearlyCounts() {
    const years = [];
    for (let y = TIMELINE_MIN; y <= TIMELINE_MAX; y += 2) {
      years.push({ year: y, guillemant: 0, delmaire: 0, lherm: 0, morin: 0, total: 0 });
    }
    DATA.forEach(p => {
      const k = getLineageKey(p.sosa);
      if (!LINEAGES[k]) return;
      const eb = estBirthYear(p).year;
      const ed = estDeathYear(p, eb).year;
      years.forEach(r => {
        if (r.year >= eb && r.year <= ed) {
          r[k]++;
          r.total++;
        }
      });
    });
    return years;
  }

  const YEARLY_COUNTS = computeYearlyCounts();

  function renderDensityTimeline() {
    const svg = document.getElementById("densitySvg");
    svg.innerHTML = "";
    const W = 1000, base = 68;
    const maxTotal = Math.max(...YEARLY_COUNTS.map(r => r.total), 1);

    const xOf = y => ((y - TIMELINE_MIN) / (TIMELINE_MAX - TIMELINE_MIN)) * W;
    const stackOrder = ["guillemant", "delmaire", "lherm", "morin"];
    const cum = YEARLY_COUNTS.map(() => 0);

    stackOrder.forEach(k => {
      const prev = [...cum];
      const next = cum.map((v, i) => v + YEARLY_COUNTS[i][k]);
      for (let i = 0; i < cum.length; i++) cum[i] = next[i];

      const topPts = YEARLY_COUNTS.map((r, i) => `${xOf(r.year).toFixed(1)},${(base - (next[i] / maxTotal) * 56).toFixed(1)}`);
      const botPts = YEARLY_COUNTS.map((r, i) => `${xOf(r.year).toFixed(1)},${(base - (prev[i] / maxTotal) * 56).toFixed(1)}`).reverse();
      svgEl("path", {
        d: `M ${topPts.join(" L ")} L ${botPts.join(" L ")} Z`,
        fill: LINEAGES[k].color,
        opacity: "0.78"
      }, svg);
    });

    svgEl("line", { x1: 0, y1: base, x2: W, y2: base, stroke: "rgba(255,244,248,0.3)", "stroke-width": 1 }, svg);
    for (let y = 1550; y <= 2000; y += 50) {
      const x = xOf(y);
      svgEl("line", { x1: x, y1: base, x2: x, y2: base + 5, stroke: "rgba(255,244,248,0.35)" }, svg);
      const t = svgEl("text", {
        x, y: base + 19,
        fill: "rgba(245,238,242,0.72)",
        "font-size": "13",
        "text-anchor": y === 1550 ? "start" : "middle"
      }, svg);
      t.textContent = y;
    }

    const tx = xOf(TIMELINE_MAX) - 2;
    svgEl("line", { x1: tx, y1: 6, x2: tx, y2: base + 4, stroke: "#f6cc36", "stroke-width": 3.5 }, svg);

    const flag = document.getElementById("arbreYearFlag");
    if (state.activeYear) {
      const ax = xOf(state.activeYear);
      svgEl("line", { x1: ax, y1: 4, x2: ax, y2: base + 3, stroke: "#f6cc36", "stroke-width": 2.5 }, svg);
      if (flag) {
        flag.textContent = state.activeYear;
        flag.style.left = `${(ax / W) * 100}%`;
        flag.classList.remove("hidden");
      }
    } else if (flag) {
      flag.classList.add("hidden");
    }

    const tt = document.getElementById("densityTooltip");
    svg.onmousemove = e => {
      const r = svg.getBoundingClientRect();
      const frac = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
      const yr = Math.round(TIMELINE_MIN + frac * (TIMELINE_MAX - TIMELINE_MIN));
      const row = YEARLY_COUNTS.reduce((a, b) => Math.abs(b.year - yr) < Math.abs(a.year - yr) ? b : a);
      tt.innerHTML = `<div class="tt-name">${row.year}</div><div class="tt-meta">${row.total} ancêtres vivants · G:${row.guillemant} · D:${row.delmaire} · L:${row.lherm} · M:${row.morin}</div>`;
      tt.classList.remove("hidden");
      tt.style.left = Math.min(r.width - 230, Math.max(10, e.clientX - r.left - 80)) + "px";
      tt.style.top = "-56px";
    };
    svg.onmouseleave = () => tt.classList.add("hidden");
  }

  // ==================== CHANTIER 2: ACTES & ANNOTATED VIEWER ====================
  const HISTORICAL_ANCHORS = [
    { year: 1598, label: "Édit de Nantes" },
    { year: 1643, label: "Règne de Louis XIV" },
    { year: 1693, label: "La Grande Famine" },
    { year: 1709, label: "Le Grand Hiver" },
    { year: 1789, label: "Révolution française" },
    { year: 1804, label: "Premier Empire" },
    { year: 1848, label: "IIe République" },
    { year: 1870, label: "Guerre franco-prussienne" },
    { year: 1914, label: "Première Guerre mondiale" },
    { year: 1939, label: "Seconde Guerre mondiale" }
  ];

  function findHistoricalContext(year) {
    if (!year) return null;
    let best = null;
    let bestDiff = Infinity;
    HISTORICAL_ANCHORS.forEach(a => {
      const diff = Math.abs(year - a.year);
      if (diff < bestDiff) {
        bestDiff = diff;
        best = a;
      }
    });
    if (!best || bestDiff > 35) return null;
    if (bestDiff === 0) return { year, text: `En pleine année de : ${best.label} (${best.year})` };
    const rel = year < best.year
      ? `${best.year - year} an${best.year - year > 1 ? "s" : ""} avant ${best.label} (${best.year})`
      : `${year - best.year} an${year - best.year > 1 ? "s" : ""} après ${best.label} (${best.year})`;
    return { year, text: rel };
  }

  function findCitedPeople(src, title, sub) {
    const found = new Map();
    const normSrc = String(src || "").replace(/^(\.\.\/|\.\/)/, "");
    const direct = peopleByMediaSrc.get(normSrc) || [];
    direct.forEach(p => found.set(p.sosa, p));

    // Also match by full name tokens in title/sub
    const hay = normText(`${title || ""} ${sub || ""}`);
    if (hay.length >= 6) {
      DATA.forEach(p => {
        if (found.has(p.sosa)) return;
        const parts = normText(p.name).split(" ").filter(w => w.length >= 3);
        if (parts.length >= 2) {
          const first = parts[0];
          const last = parts[parts.length - 1];
          if (hay.includes(first) && hay.includes(last)) {
            found.set(p.sosa, p);
          }
        }
      });
    }
    return [...found.values()].sort((a, b) => a.sosa - b.sosa).slice(0, 8);
  }

  function renderFeaturedProof() {
    const host = document.getElementById("featuredProof");
    const sample = GALLERY.find(g => /issertes|barres|guillemant/i.test(g.src)) || GALLERY[0];
    if (!sample) return;
    host.innerHTML = `
      <div class="featured-proof-banner">
        <img src="${escapeHtml(mediaUrl(sample.src))}" alt="${escapeHtml(sample.title)}">
        <div class="featured-highlight-band"></div>
      </div>
      <div class="featured-proof-body">
        <p class="featured-quote">« ${escapeHtml(sample.title)} »</p>
        <div class="featured-cite">${escapeHtml(sample.sub || "Archive locale reproduite et vérifiée")}</div>
      </div>`;
    host.onclick = () => openLightbox(mediaUrl(sample.src), sample.title, sample.sub || "", "", sample.src);
  }

  function matchGalleryFilter(g, f) {
    const hay = `${g.src} ${g.title} ${g.sub || ""}`.toLowerCase();
    if (f === "all") return true;
    if (f === "naissance") return /naissance|bapt[eê]me/.test(hay);
    if (f === "mariage") return /mariage/.test(hay);
    if (f === "deces") return /d[eé]c[eè]s|s[eé]pulture|inhumation/.test(hay);
    if (f === "transcription") return /transcription/.test(hay);
    return g.cat === f;
  }

  function updateGalleryChipCounts() {
    document.querySelectorAll("[data-gal-filter]").forEach(btn => {
      const f = btn.dataset.galFilter;
      const baseLabel = btn.dataset.baseLabel || btn.textContent.replace(/\s+\d+$/, "");
      btn.dataset.baseLabel = baseLabel;
      const n = GALLERY.filter(g => matchGalleryFilter(g, f)).length;
      btn.textContent = `${baseLabel} ${n}`;
    });
  }

  function cardHtmlForGallery(g) {
    return `
      <article class="gal-card" data-raw-src="${escapeHtml(g.src)}" data-lb-src="${escapeHtml(mediaUrl(g.src))}" data-lb-title="${escapeHtml(g.title)}" data-lb-sub="${escapeHtml(g.sub || "")}">
        <img src="${escapeHtml(mediaUrl(g.src))}" alt="${escapeHtml(g.title)}" loading="lazy">
        <div class="gal-card-body">
          <div class="gal-card-title">${escapeHtml(g.title)}</div>
          <div class="gal-card-sub">${escapeHtml(g.sub || "")}</div>
        </div>
      </article>`;
  }

  function renderGallery() {
    updateGalleryChipCounts();
    const host = document.getElementById("galleryHost");
    const items = GALLERY.filter(g => matchGalleryFilter(g, state.galFilter));

    if (!state.galChrono) {
      host.innerHTML = `<div class="gallery-grid">${items.map(cardHtmlForGallery).join("")}</div>`;
    } else {
      const buckets = new Map();
      items.forEach(g => {
        const yr = parseYear(g.title) || parseYear(g.sub) || parseYear(g.src);
        let key, order;
        if (!yr) { key = "Autres documents"; order = 9999; }
        else if (yr < 1750) { key = "Avant 1750"; order = 1700; }
        else if (yr < 1800) { key = "1750 — 1799"; order = 1750; }
        else if (yr < 1850) { key = "1800 — 1849"; order = 1800; }
        else if (yr < 1900) { key = "1850 — 1899"; order = 1850; }
        else { key = "XXe siècle"; order = 1900; }
        if (!buckets.has(key)) buckets.set(key, { key, order, list: [] });
        buckets.get(key).list.push({ g, yr: yr || 0 });
      });

      const groups = [...buckets.values()].sort((a, b) => a.order - b.order);
      host.innerHTML = groups.map(gr => {
        gr.list.sort((a, b) => a.yr - b.yr);
        return `
          <section class="chrono-group" data-chrono-order="${gr.order}">
            <div class="chrono-heading">
              <span class="chrono-year">${gr.key}</span>
              <span class="chrono-count">${gr.list.length} document${gr.list.length > 1 ? "s" : ""}</span>
            </div>
            <div class="gallery-grid">${gr.list.map(x => cardHtmlForGallery(x.g)).join("")}</div>
          </section>`;
      }).join("");
    }

    host.querySelectorAll(".gal-card").forEach(card => {
      card.addEventListener("click", () => {
        openLightbox(card.dataset.lbSrc, card.dataset.lbTitle, card.dataset.lbSub, "", card.dataset.rawSrc);
      });
    });

    renderActesTimeline(items);
  }

  function renderActesTimeline(items) {
    const svg = document.getElementById("actesTimelineSvg");
    if (!svg) return;
    svg.innerHTML = "";
    const W = 1000, base = 50;
    const xOf = y => ((y - TIMELINE_MIN) / (TIMELINE_MAX - TIMELINE_MIN)) * W;

    const bins = new Array(50).fill(0);
    items.forEach(g => {
      const yr = parseYear(g.title) || parseYear(g.sub) || parseYear(g.src);
      if (!yr) return;
      const i = Math.min(49, Math.max(0, Math.floor(((yr - TIMELINE_MIN) / (TIMELINE_MAX - TIMELINE_MIN)) * 50)));
      bins[i]++;
    });
    const maxB = Math.max(...bins, 1);
    const pts = bins.map((v, i) => `${((i / 49) * W).toFixed(1)},${(base - (v / maxB) * 34).toFixed(1)}`);
    svgEl("path", { d: `M 0,${base} L ${pts.join(" L ")} L ${W},${base} Z`, fill: "rgba(246,204,54,0.34)" }, svg);
    svgEl("line", { x1: 0, y1: base, x2: W, y2: base, stroke: "rgba(255,244,248,0.28)" }, svg);
    for (let y = 1550; y <= 2000; y += 50) {
      const t = svgEl("text", { x: xOf(y), y: base + 17, fill: "rgba(245,238,242,0.68)", "font-size": "12", "text-anchor": y === 1550 ? "start" : "middle" }, svg);
      t.textContent = y;
    }
  }

  function renderIndexTable() {
    const missingTotal = DATA.filter(p => !hasProof(p)).length;
    const doubtTotal = DATA.filter(hasDoubt).length;
    document.getElementById("indexMissingCount").textContent = missingTotal;
    document.getElementById("indexDoubtSummary").textContent =
      `${Math.round((doubtTotal / Math.max(DATA.length, 1)) * 100)} % des fiches (${doubtTotal}/${DATA.length}) portent un « ? » ou attendent un acte.`;

    const q = state.indexQuery.trim().toLowerCase();
    const rows = DATA.filter(p => {
      if (state.indexFilter === "missing" && hasProof(p)) return false;
      if (state.indexFilter === "verified" && !hasProof(p)) return false;
      if (state.indexFilter === "doubt" && !hasDoubt(p)) return false;
      if (!q) return true;
      return `${p.sosa} ${p.name} ${p.birthPlace || ""} ${p.birthYear || ""}`.toLowerCase().includes(q);
    }).slice(0, 180);

    const tbody = document.getElementById("indexTableBody");
    tbody.innerHTML = rows.map(p => {
      const lKey = getLineageKey(p.sosa);
      const lName = LINEAGES[lKey] ? LINEAGES[lKey].label : "Souche";
      const d = hasDoubt(p);
      return `
        <tr data-open-sosa="${p.sosa}">
          <td>${p.sosa}</td>
          <td>${escapeHtml(p.birthYear || "—")}</td>
          <td><strong>${escapeHtml(p.name)}</strong></td>
          <td>${escapeHtml(communeOf(p.birthPlace))}</td>
          <td style="color:${getLineageColor(lKey)}">${lName}</td>
          <td class="col-doubt">${d ? `<div class="doubt-badge">?</div>` : `<span class="ok-badge">✓</span>`}</td>
        </tr>`;
    }).join("");

    tbody.querySelectorAll("tr").forEach(tr => {
      tr.addEventListener("click", () => openPersonDrawer(+tr.dataset.openSosa));
    });
  }

  function runAudit() {
    const checks = [
      { id: "after_mother_death", label: "enfant né après la mort de sa mère", hint: "à vérifier impérativement sur l'acte de décès/naissance", items: [] },
      { id: "after_father_death", label: "enfant né plus d’un an après la mort de son père", hint: "date de décès ou filiation probablement à corriger", items: [] },
      { id: "before_marriage", label: "naissance avant le mariage des parents", hint: "possible (légitimation) ou date de mariage à vérifier", items: [] },
      { id: "death_before_birth", label: "décès antérieur à la naissance", hint: "incohérence de saisie manifeste", items: [] },
      { id: "young_parent", label: "parents « trop jeunes » (< 16 ans)", hint: "vérifier s'il s'agit d'une date vague du type « vers » ou « avant »", items: [] },
      { id: "old_father", label: "père âgé de 60 ans ou plus à la naissance", hint: "possible, mais à revoir sur l’acte", items: [] },
      { id: "missing_birth", label: "ancêtres sans année de naissance connue", hint: "placés par estimation générationnelle sur l'éventail", items: [] },
      { id: "missing_proof", label: "ancêtres sans acte local reproduit", hint: "pistes issues de Geneanet / relevés à confirmer aux AD", items: [] }
    ];
    const map = Object.fromEntries(checks.map(c => [c.id, c]));

    DATA.forEach(p => {
      const bd = parseFullDate(p.birthDate);
      const dd = parseFullDate(p.deathDate);
      if (!bd) map.missing_birth.items.push({ sosa: p.sosa, text: `${p.name} (Sosa ${p.sosa})`, sub: communeOf(p.birthPlace) });
      if (!hasProof(p)) map.missing_proof.items.push({ sosa: p.sosa, text: `${p.name} (Sosa ${p.sosa})`, sub: communeOf(p.birthPlace) });
      if (bd && dd && bd.exact && dd.exact && dd.val < bd.val) {
        map.death_before_birth.items.push({ sosa: p.sosa, text: p.name, sub: `N:${p.birthDate} · D:${p.deathDate}` });
      }

      const father = p.fatherSosa ? bySosa.get(p.fatherSosa) : null;
      const mother = p.motherSosa ? bySosa.get(p.motherSosa) : null;
      if (bd && mother) {
        const md = parseFullDate(mother.deathDate);
        if (md && md.exact && bd.exact && bd.val > md.val + 0.05) {
          map.after_mother_death.items.push({ sosa: p.sosa, text: `${p.name} (mère : ${mother.name})`, sub: `N:${p.birthDate} · D mère:${mother.deathDate}` });
        }
        const mb = parseFullDate(mother.birthDate);
        if (mb && bd.val - mb.val < 16) {
          map.young_parent.items.push({ sosa: mother.sosa, text: `Mère ${mother.name} (${Math.floor(bd.val - mb.val)} ans)`, sub: `à la naissance de ${p.name}` });
        }
      }
      if (bd && father) {
        const fd = parseFullDate(father.deathDate);
        if (fd && fd.exact && bd.exact && bd.val > fd.val + 1.05) {
          map.after_father_death.items.push({ sosa: p.sosa, text: `${p.name} (père : ${father.name})`, sub: `N:${p.birthDate} · D père:${father.deathDate}` });
        }
        const fb = parseFullDate(father.birthDate);
        if (fb && bd.val - fb.val < 16) {
          map.young_parent.items.push({ sosa: father.sosa, text: `Père ${father.name} (${Math.floor(bd.val - fb.val)} ans)`, sub: `à la naissance de ${p.name}` });
        }
        if (fb && bd.val - fb.val >= 60) {
          map.old_father.items.push({ sosa: father.sosa, text: `Père ${father.name} (${Math.floor(bd.val - fb.val)} ans)`, sub: `à la naissance de ${p.name}` });
        }
        const mar = parseFullDate(father.marriageDate) || (mother && parseFullDate(mother.marriageDate));
        if (mar && mar.exact && bd.exact && bd.val < mar.val - 0.05) {
          map.before_marriage.items.push({ sosa: p.sosa, text: `${p.name}`, sub: `N:${p.birthDate} · M parents:${father.marriageDate || mother.marriageDate}` });
        }
      }
    });

    const todayStr = new Date().toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
    document.getElementById("auditSubtitle").textContent = `${DATA.length} personnes analysées automatiquement, contrôle du ${todayStr}`;

    const list = document.getElementById("auditList");
    list.innerHTML = checks.map(c => {
      const n = c.items.length;
      const preview = c.items.slice(0, 20);
      return `
        <div class="audit-row">
          <button type="button" class="audit-head" data-audit-toggle="${c.id}">
            <span class="audit-count ${n > 0 && c.id !== "missing_proof" ? "warn" : ""}">${n}</span>
            <span>
              <div class="audit-label">${escapeHtml(c.label)}</div>
              <div class="audit-hint">${escapeHtml(c.hint)}</div>
            </span>
            <span class="audit-chevron">${n > 0 ? "Voir ▾" : ""}</span>
          </button>
          ${n > 0 ? `
            <div class="audit-items hidden" id="audit-items-${c.id}">
              ${preview.map(it => `
                <button type="button" class="audit-item-btn" data-open-sosa="${it.sosa}">
                  <span>${escapeHtml(it.text)}</span>
                  <span style="color:var(--muted)">${escapeHtml(it.sub)}</span>
                </button>`).join("")}
              ${n > 20 ? `<div style="font-size:0.8rem;color:var(--muted);padding:4px 8px;">… et ${n - 20} autre(s) entrée(s).</div>` : ""}
            </div>` : ""}
        </div>`;
    }).join("");

    list.querySelectorAll("[data-audit-toggle]").forEach(btn => {
      btn.addEventListener("click", () => {
        const el = document.getElementById("audit-items-" + btn.dataset.auditToggle);
        if (el) el.classList.toggle("hidden");
      });
    });
    list.querySelectorAll("[data-open-sosa]").forEach(btn => {
      btn.addEventListener("click", () => openPersonDrawer(+btn.dataset.openSosa));
    });
  }

  // ==================== RÉCITS VIEW ====================
  const HISTORICAL_EVENTS = [
    {
      year: 1598, span: "1595–1610 · Royaume de France",
      title: "L’Édit de Nantes & la fin des guerres de Religion",
      text: "Alors que la paix revient progressivement dans le royaume sous Henri IV, les plus anciens actes paroissiaux connus de la lignée Guillemant s'inscrivent en Artois (Lillers).",
      range: [1590, 1615]
    },
    {
      year: 1693, span: "1693–1694 · France entière",
      title: "La grande famine",
      text: "Après l’hiver très dur de 1692, la récolte de 1693 est presque nulle : le blé pourrit sur pied, le prix des grains s’envole et le typhus frappe lourdement les paroisses rurales du Nord comme du Midi.",
      range: [1688, 1698]
    },
    {
      year: 1789, span: "1789–1799 · Révolution française",
      title: "De la paroisse à l’état civil",
      text: "La Révolution marque une bascule majeure pour les généalogistes : les registres paroissiaux laissent place à l'état civil municipal (1792) et aux tables décennales.",
      range: [1786, 1796]
    },
    {
      year: 1850, span: "1850–1910 · Bassin minier du Pas-de-Calais",
      title: "L’essor des houillères",
      text: "Autour de Lillers et d’Auchel, l’industrialisation minière transforme durablement la vie des familles Guillemant et Delmaire, générant des lignées de mineurs et de maîtres-porions.",
      range: [1845, 1890]
    },
    {
      year: 1914, span: "1914–1918 · Première Guerre mondiale",
      title: "La Grande Guerre entre front et arrière",
      text: "Une génération entière est mobilisée. Le Pas-de-Calais est en première ligne tandis que le Lot, le Cantal et la Charente-Maritime voient partir leurs fils vers les tranchées.",
      range: [1910, 1922]
    }
  ];

  function renderRecits() {
    const container = document.getElementById("recitsContainer");
    container.innerHTML = HISTORICAL_EVENTS.map(ev => {
      const matched = DATA.filter(p => {
        const y = parseYear(p.birthYear);
        return y && y >= ev.range[0] && y <= ev.range[1];
      }).slice(0, 6);

      const links = matched.length
        ? matched.map(p => `<button type="button" class="person-link" data-open-sosa="${p.sosa}">${escapeHtml(p.name)}</button> (${p.birthYear}${p.birthPlace ? ", " + escapeHtml(communeOf(p.birthPlace)) : ""})`).join(" · ")
        : "Aucun ancêtre daté exactement sur cet intervalle.";

      return `
        <article class="recit-card" data-recit-year="${ev.year}">
          <div class="recit-year">${ev.year}</div>
          <div class="recit-meta">${escapeHtml(ev.span)}</div>
          <h2 class="recit-title">${escapeHtml(ev.title)}</h2>
          <p class="recit-text">${escapeHtml(ev.text)}</p>
          <div class="recit-ancestors">
            À cette même époque dans l’arbre : ${links}
          </div>
        </article>`;
    }).join("");

    container.querySelectorAll("[data-open-sosa]").forEach(btn => {
      btn.addEventListener("click", () => openPersonDrawer(+btn.dataset.openSosa));
    });

    renderStoriesGrid();
    renderRecitsTimeline();
    renderRecordsAndCompleteness();
  }

  function renderRecordsAndCompleteness() {
    const host = document.getElementById("recordsHost");
    if (!host) return;

    const dated = DATA.filter(p => parseYear(p.birthYear));
    const oldest = [...dated].sort((a, b) => parseYear(a.birthYear) - parseYear(b.birthYear))[0];

    const exactAges = DATA.map(p => {
      const by = parseYear(p.birthYear), dy = parseYear(p.deathYear);
      return by && dy && dy >= by && dy - by <= 108 ? { p, age: dy - by } : null;
    }).filter(Boolean).sort((a, b) => b.age - a.age);
    const doyen = exactAges[0];

    let oldestFather = null;
    DATA.forEach(child => {
      const cb = parseYear(child.birthYear);
      const f = child.fatherSosa ? bySosa.get(child.fatherSosa) : null;
      const fb = f ? parseYear(f.birthYear) : null;
      if (cb && fb && cb - fb >= 18 && cb - fb <= 85) {
        const age = cb - fb;
        if (!oldestFather || age > oldestFather.age) oldestFather = { f, child, age };
      }
    });

    const commCounts = new Map();
    DATA.forEach(p => {
      if (p.coords && p.coords.commune) {
        commCounts.set(p.coords.commune, (commCounts.get(p.coords.commune) || 0) + 1);
      }
    });
    const topComm = [...commCounts.entries()].sort((a, b) => b[1] - a[1])[0];

    // Completeness G1 -> G13
    const maxGen = Math.max(...DATA.map(p => p.gen || 1), 13);
    const genRows = [];
    for (let g = 1; g <= maxGen; g++) {
      const found = DATA.filter(p => (p.gen || 1) === g && !p.implexe).length;
      const theoretical = Math.pow(2, g - 1);
      const pct = Math.min(100, (found / theoretical) * 100);
      genRows.push({ g, found, theoretical, pct });
    }

    host.innerHTML = `
      <div class="editorial-header">
        <h1 class="ed-title">Records &amp; Complétude</h1>
        <p class="ed-sub">Les figures marquantes de l’arbre (1595–2026) et l’avancement par génération.</p>
      </div>
      <div class="hall-grid">
        ${oldest ? `
          <button type="button" class="hall-card" data-open-sosa="${oldest.sosa}">
            <div class="hall-kicker">Plus ancien ancêtre daté</div>
            <div class="hall-val">${oldest.birthYear}</div>
            <div class="hall-who">${escapeHtml(oldest.name)}</div>
            <div class="hall-meta">Sosa ${oldest.sosa} · Gén. ${oldest.gen} · ${escapeHtml(communeOf(oldest.birthPlace))}</div>
          </button>` : ""}
        ${doyen ? `
          <button type="button" class="hall-card" data-open-sosa="${doyen.p.sosa}">
            <div class="hall-kicker">Doyen de l’arbre</div>
            <div class="hall-val">${doyen.age} ans</div>
            <div class="hall-who">${escapeHtml(doyen.p.name)}</div>
            <div class="hall-meta">${doyen.p.birthYear} — ${doyen.p.deathYear} · Sosa ${doyen.p.sosa}</div>
          </button>` : ""}
        ${oldestFather ? `
          <button type="button" class="hall-card" data-open-sosa="${oldestFather.f.sosa}">
            <div class="hall-kicker">Père le plus âgé</div>
            <div class="hall-val">${oldestFather.age} ans</div>
            <div class="hall-who">${escapeHtml(oldestFather.f.name)}</div>
            <div class="hall-meta">à la naissance de ${escapeHtml(shortFirstName(oldestFather.child.name))}</div>
          </button>` : ""}
        ${topComm ? `
          <div class="hall-card" style="cursor:default;">
            <div class="hall-kicker">Berceau principal</div>
            <div class="hall-val">${topComm[1]} ancêtres</div>
            <div class="hall-who">${escapeHtml(topComm[0])}</div>
            <div class="hall-meta">sur ${commCounts.size} communes recensées</div>
          </div>` : ""}
      </div>

      <h2 class="ed-h2">Complétude par génération (G1 à G${maxGen})</h2>
      <div class="completeness-list">
        ${genRows.map(r => `
          <div class="comp-row">
            <div class="comp-gen">Génération ${r.g}</div>
            <div class="comp-bar-bg"><div class="comp-bar-fill" style="width:${Math.max(r.found ? 1.5 : 0, r.pct).toFixed(1)}%"></div></div>
            <div class="comp-nums"><strong>${r.found}</strong> / ${r.theoretical} (${r.pct >= 1 ? Math.round(r.pct) : r.pct.toFixed(1)} %)</div>
          </div>`).join("")}
      </div>
    `;

    host.querySelectorAll("[data-open-sosa]").forEach(btn => {
      btn.addEventListener("click", () => openPersonDrawer(+btn.dataset.openSosa));
    });
  }

  function renderStoriesGrid() {
    const stories = DATA.filter(p => p.story && (state.storyBranch === "all" || getLineageKey(p.sosa) === state.storyBranch));
    document.getElementById("storiesCount").textContent = stories.length;
    const grid = document.getElementById("storiesGrid");
    grid.innerHTML = stories.map(p => {
      const c = getLineageColor(getLineageKey(p.sosa));
      return `
        <article class="story-card" style="border-left-color:${c}" data-open-sosa="${p.sosa}">
          <div class="story-card-head">
            <span>Sosa ${p.sosa}</span>
            <span>${escapeHtml(p.birthYear || "?")} — ${escapeHtml(p.deathYear || "?")}</span>
          </div>
          <div class="story-card-name">${escapeHtml(p.name)}</div>
          <div class="story-card-text">${escapeHtml(p.story)}</div>
        </article>`;
    }).join("");

    grid.querySelectorAll("[data-open-sosa]").forEach(card => {
      card.addEventListener("click", () => openPersonDrawer(+card.dataset.openSosa));
    });
  }

  function renderRecitsTimeline() {
    const svg = document.getElementById("recitsTimelineSvg");
    svg.innerHTML = "";
    const W = 1000, base = 50;
    const xOf = y => ((y - TIMELINE_MIN) / (TIMELINE_MAX - TIMELINE_MIN)) * W;

    const bins = new Array(50).fill(0);
    DATA.filter(p => p.story && p.birthYear).forEach(p => {
      const i = Math.min(49, Math.max(0, Math.floor(((p.birthYear - TIMELINE_MIN) / (TIMELINE_MAX - TIMELINE_MIN)) * 50)));
      bins[i]++;
    });
    const maxB = Math.max(...bins, 1);
    const pts = bins.map((v, i) => `${((i / 49) * W).toFixed(1)},${(base - (v / maxB) * 34).toFixed(1)}`);
    svgEl("path", { d: `M 0,${base} L ${pts.join(" L ")} L ${W},${base} Z`, fill: "rgba(207,126,168,0.45)" }, svg);
    svgEl("line", { x1: 0, y1: base, x2: W, y2: base, stroke: "rgba(255,244,248,0.28)" }, svg);
    for (let y = 1550; y <= 2000; y += 50) {
      const t = svgEl("text", { x: xOf(y), y: base + 17, fill: "rgba(245,238,242,0.68)", "font-size": "12", "text-anchor": y === 1550 ? "start" : "middle" }, svg);
      t.textContent = y;
    }

    const flagX = xOf(1693);
    svgEl("line", { x1: flagX, y1: 6, x2: flagX, y2: base + 2, stroke: "#f6cc36", "stroke-width": 2.5 }, svg);
    document.getElementById("recitsFlag").style.left = `${(flagX / W) * 100}%`;
  }

  // ==================== CHANTIER 3: LIEUX V2 (GEOJSON COMMUNES + 15KM + PLAYBACK) ====================
  const FRANCE_POLY = [
    [-4.7, 48.4], [-3.2, 48.8], [-1.6, 48.6], [-1.6, 49.6], [0.1, 49.5],
    [1.6, 50.1], [2.4, 51.1], [3.7, 50.4], [5.8, 49.5], [7.6, 49.0],
    [7.6, 47.6], [6.8, 47.2], [6.1, 46.2], [7.0, 45.8], [6.7, 44.4],
    [7.5, 43.8], [6.5, 43.2], [5.3, 43.3], [4.1, 43.5], [3.2, 42.4],
    [1.8, 42.4], [-0.4, 42.9], [-1.7, 43.4], [-1.3, 44.7], [-1.2, 45.9],
    [-2.2, 47.2], [-3.8, 47.8], [-4.7, 48.4]
  ];
  const CORSICA_POLY = [
    [9.4, 42.9], [9.5, 42.1], [9.2, 41.4], [8.6, 41.9], [8.7, 42.6], [9.4, 42.9]
  ];

  const MAP_ZOOMS = {
    france:   { viewBox: [0, 0, 900, 760], center: [46.6, 2.3],   zoom: 6,  label: "La France" },
    lot:      { viewBox: [390, 430, 175, 165], center: [44.80, 2.18], zoom: 11, label: "Lot & Cantal" },
    nord:     { viewBox: [375, 40, 210, 180], center: [50.53, 2.48], zoom: 11, label: "Pas-de-Calais" },
    charente: { viewBox: [215, 360, 195, 175], center: [45.65, -0.86], zoom: 11, label: "Charente-Maritime" }
  };

  let leafletMap = null;
  let leafletCanvasRenderer = null;
  let leafletSvgRenderer = null;
  let tileLayerModerne = null;
  let tileLayerCassini = null;
  let vectorOutlineLayer = null;
  let communeGeoLayer = null;
  let leafletRadiusLayer = null;
  let leafletMigrationsLayer = null;
  let leafletMarkersLayer = null;
  let lastLeafletZoomPreset = null;
  let mapPlayTimer = null;

  // Cache for official IGN commune GeoJSON polygons (loaded instantly from local communes_locales.js!)
  const CORE_DEPTS = ["46", "15", "62", "59", "17"];
  let communeFeaturesCache = null;
  let communeFeaturesLoading = false;
  let currentByNormCommune = new Map();

  function featureFirstCoord(feature) {
    const g = feature && feature.geometry;
    if (!g || !g.coordinates) return null;
    if (g.type === "Polygon") return g.coordinates[0]?.[0] || null;
    if (g.type === "MultiPolygon") return g.coordinates[0]?.[0]?.[0] || null;
    return null;
  }

  function isFeatureNearTerroir(feature, allNormCommunes) {
    if (allNormCommunes.has(feature._normName)) return true;
    const pt = featureFirstCoord(feature);
    if (!pt || pt.length < 2) return false;
    const [lng, lat] = pt;
    return TERROIR_HUBS.some(h => haversineKm(lat, lng, h.lat, h.lng) <= 42);
  }

  async function ensureCommunePolygons() {
    if (communeFeaturesCache || communeFeaturesLoading) return;
    const attrib = document.getElementById("mapAttrib");

    // 1. Instant local cache (communes_locales.js) — zero network, 60 fps!
    if (Array.isArray(window.ATLAS_COMMUNES_GEOJSON) && window.ATLAS_COMMUNES_GEOJSON.length > 0) {
      communeFeaturesCache = window.ATLAS_COMMUNES_GEOJSON.map(f => {
        f._normName = normText(f.properties?.nom || "");
        return f;
      });
      updateMapAttrib();
      if (state.tab === "lieux") renderCommunePolygons();
      return;
    }

    // 2. Fallback live fetch if local file missing
    communeFeaturesLoading = true;
    if (attrib) attrib.textContent = "Chargement des contours communaux IGN…";
    try {
      const allNormCommunes = new Set(
        DATA.filter(p => p.coords && p.coords.commune).map(p => normText(p.coords.commune))
      );
      const results = await Promise.all(
        CORE_DEPTS.map(dept =>
          fetch(`https://geo.api.gouv.fr/departements/${dept}/communes?format=geojson&geometry=contour`)
            .then(r => (r.ok ? r.json() : null))
            .catch(() => null)
        )
      );
      const features = [];
      results.forEach(fc => {
        if (fc && Array.isArray(fc.features)) {
          fc.features.forEach(f => {
            f._normName = normText(f.properties?.nom || "");
            if (isFeatureNearTerroir(f, allNormCommunes)) {
              features.push(f);
            }
          });
        }
      });
      if (features.length > 0) {
        communeFeaturesCache = features;
        updateMapAttrib();
        if (state.tab === "lieux") renderCommunePolygons();
      }
    } catch {
      updateMapAttrib();
    } finally {
      communeFeaturesLoading = false;
    }
  }

  function updateMapAttrib() {
    const attrib = document.getElementById("mapAttrib");
    if (!attrib) return;
    const n = communeFeaturesCache ? communeFeaturesCache.length : 0;
    if (state.mapBase === "vectoriel") {
      attrib.textContent = n ? `Mode vectoriel hors-ligne · ${n} communes IGN` : "Mode vectoriel hors-ligne";
    } else if (state.mapBase === "cassini") {
      attrib.textContent = "Carte historique de Cassini (XVIIIe s.) · IGN Géoportail";
    } else {
      attrib.textContent = n ? `Contours IGN (${n} communes) · Esri World Topo` : "Esri World Topo";
    }
  }

  function applyMapBaseLayer() {
    if (!leafletMap) return;
    const container = document.getElementById("leafletMap");
    container.classList.remove("map-mode-vectoriel", "map-mode-moderne", "map-mode-cassini");
    container.classList.add(`map-mode-${state.mapBase}`);

    if (tileLayerModerne && leafletMap.hasLayer(tileLayerModerne)) leafletMap.removeLayer(tileLayerModerne);
    if (tileLayerCassini && leafletMap.hasLayer(tileLayerCassini)) leafletMap.removeLayer(tileLayerCassini);
    if (vectorOutlineLayer && leafletMap.hasLayer(vectorOutlineLayer)) leafletMap.removeLayer(vectorOutlineLayer);

    if (state.mapBase === "vectoriel") {
      if (vectorOutlineLayer) {
        vectorOutlineLayer.addTo(leafletMap);
        vectorOutlineLayer.eachLayer(l => l.bringToBack?.());
      }
    } else if (state.mapBase === "moderne") {
      if (tileLayerModerne) tileLayerModerne.addTo(leafletMap);
    } else if (state.mapBase === "cassini") {
      if (tileLayerCassini) tileLayerCassini.addTo(leafletMap);
    }

    // Re-style commune polygons so Cassini remains clearly readable beneath them
    if (communeGeoLayer) communeGeoLayer.setStyle(styleForCommuneFeature);
    updateMapAttrib();
  }

  function computeAnchorStats() {
    const withCoords = DATA.filter(p => p.coords && typeof p.coords.lat === "number");
    if (!withCoords.length) return "";
    let in15 = 0;
    withCoords.forEach(p => {
      const minD = Math.min(...TERROIR_HUBS.map(h => haversineKm(p.coords.lat, p.coords.lng, h.lat, h.lng)));
      if (minD <= 15) in15++;
    });
    const pct = Math.round((in15 / withCoords.length) * 100);
    return `Ancrage : <strong>${pct} %</strong> des ancêtres dans un rayon de 15 km autour des 3 terroirs`;
  }

  function initLeafletMap() {
    if (leafletMap || typeof window.L === "undefined") return false;
    const container = document.getElementById("leafletMap");
    if (!container) return false;

    leafletCanvasRenderer = L.canvas({ padding: 0.4, tolerance: 4 });
    leafletSvgRenderer = L.svg({ padding: 0.4 });
    leafletMap = L.map(container, {
      center: [46.6, 2.3],
      zoom: 6,
      minZoom: 4,
      maxZoom: 18,
      zoomSnap: 0.25,
      zoomDelta: 0.5,
      wheelDebounceTime: 70,
      wheelPxPerZoomLevel: 180,
      zoomControl: true,
      preferCanvas: true,
      renderer: leafletCanvasRenderer
    });

    tileLayerModerne = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}", {
      maxZoom: 18,
      updateWhenZooming: false,
      updateWhenIdle: true,
      keepBuffer: 2,
      attribution: "Tiles &copy; Esri"
    });

    tileLayerCassini = L.tileLayer(
      "https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=BNF-IGNF_GEOGRAPHICALGRIDSYSTEMS.CASSINI&STYLE=normal&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&FORMAT=image/png",
      {
        maxNativeZoom: 14,
        maxZoom: 18,
        updateWhenZooming: false,
        updateWhenIdle: true,
        keepBuffer: 2,
        attribution: "&copy; IGN / BnF — Carte de Cassini"
      }
    );

    // Subtle France & Corsica silhouette for Vectoriel mode
    vectorOutlineLayer = L.layerGroup([
      L.polygon(FRANCE_POLY.map(([lng, lat]) => [lat, lng]), {
        renderer: leafletCanvasRenderer,
        color: "rgba(255, 244, 248, 0.2)",
        weight: 1.4,
        fillColor: "#261922",
        fillOpacity: 0.55,
        interactive: false
      }),
      L.polygon(CORSICA_POLY.map(([lng, lat]) => [lat, lng]), {
        renderer: leafletCanvasRenderer,
        color: "rgba(255, 244, 248, 0.2)",
        weight: 1.2,
        fillColor: "#261922",
        fillOpacity: 0.55,
        interactive: false
      })
    ]);

    leafletRadiusLayer = L.layerGroup().addTo(leafletMap);
    leafletMigrationsLayer = L.layerGroup().addTo(leafletMap);
    leafletMarkersLayer = L.layerGroup().addTo(leafletMap);

    applyMapBaseLayer();

    const syncZoomClass = () => {
      container.classList.toggle("map-show-all-labels", leafletMap.getZoom() >= 9);
    };
    leafletMap.on("zoomend", syncZoomClass);
    syncZoomClass();

    // Ensure village dots, IGN polygons & migration arcs always draw once tab/iframe becomes visible
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(() => {
        if (!leafletMap || state.tab !== "lieux") return;
        const r = container.getBoundingClientRect();
        if (r.width > 40 && r.height > 40) {
          leafletMap.invalidateSize();
          renderCommunePolygons();
          renderRadiusOverlay();
          renderMigrationArcs();
          renderLeafletMarkers();
        }
      });
      ro.observe(container);
    }
    return true;
  }

  function getFilteredMapGroups() {
    const filtered = DATA.filter(p => {
      if (!p.coords || typeof p.coords.lat !== "number") return false;
      if (state.mapAllYears) return true;
      const eb = estBirthYear(p).year;
      const ed = estDeathYear(p, eb).year;
      return eb <= state.mapYear + 25 && ed >= state.mapYear - 25;
    });

    const groups = new Map();
    const byNormCommune = new Map();
    filtered.forEach(p => {
      const cName = p.coords.commune || communeOf(p.birthPlace);
      if (!groups.has(cName)) {
        const g = { commune: cName, norm: normText(cName), lat: p.coords.lat, lng: p.coords.lng, people: [], counts: {} };
        groups.set(cName, g);
        byNormCommune.set(g.norm, g);
      }
      const g = groups.get(cName);
      g.people.push(p);
      const lk = getLineageKey(p.sosa);
      g.counts[lk] = (g.counts[lk] || 0) + 1;
    });
    return { filtered, groups, byNormCommune };
  }

  function styleForCommuneFeature(feature) {
    const g = currentByNormCommune.get(feature._normName);
    const isCassini = state.mapBase === "cassini";
    if (!g) {
      return {
        color: isCassini ? "rgba(255, 244, 248, 0.12)" : "rgba(255, 244, 248, 0.15)",
        weight: 0.7,
        fillColor: "#1d1319",
        fillOpacity: isCassini ? 0.04 : (state.mapBase === "vectoriel" ? 0.35 : 0.18)
      };
    }
    const domKey = Object.entries(g.counts).sort((a, b) => b[1] - a[1])[0][0];
    const col = getLineageColor(domKey);
    const baseOp = isCassini ? 0.18 : 0.32;
    const fillOp = Math.min(isCassini ? 0.45 : 0.78, baseOp + Math.sqrt(g.people.length) * 0.1);
    return {
      color: "rgba(255, 244, 248, 0.5)",
      weight: 1.25,
      fillColor: col,
      fillOpacity: fillOp
    };
  }

  function renderCommunePolygons() {
    if (!leafletMap || !communeFeaturesCache) return;
    const { byNormCommune } = getFilteredMapGroups();
    currentByNormCommune = byNormCommune;

    // Build GeoJSON Canvas layer ONCE, then only re-style!
    if (!communeGeoLayer) {
      communeGeoLayer = L.geoJSON(communeFeaturesCache, {
        renderer: leafletCanvasRenderer,
        smoothFactor: 2.0,
        style: styleForCommuneFeature,
        onEachFeature: (feature, layer) => {
          layer.on("click", () => {
            const g = currentByNormCommune.get(feature._normName);
            if (g) {
              const domKey = Object.entries(g.counts).sort((a, b) => b[1] - a[1])[0][0];
              openCommunePopover(g, domKey);
            }
          });
        }
      }).addTo(leafletMap);
    } else {
      communeGeoLayer.setStyle(styleForCommuneFeature);
    }
  }

  function renderRadiusOverlay() {
    if (!leafletMap || !leafletRadiusLayer) return;
    leafletRadiusLayer.clearLayers();
    if (!state.mapShowRadius) return;
    TERROIR_HUBS.forEach(h => {
      L.circle([h.lat, h.lng], {
        radius: 15000,
        renderer: leafletCanvasRenderer,
        color: "#f6cc36",
        weight: 1.8,
        dashArray: "6 5",
        fillColor: "#f6cc36",
        fillOpacity: 0.06,
        interactive: false
      }).addTo(leafletRadiusLayer);
    });
  }

  function renderLeafletMarkers() {
    if (!leafletMap || !leafletMarkersLayer) return;
    leafletMarkersLayer.clearLayers();

    const { filtered, groups } = getFilteredMapGroups();
    document.getElementById("mapEventCount").textContent = filtered.length;
    document.getElementById("mapEventLabel").textContent = state.mapAllYears
      ? "ancêtres localisés (toutes époques)"
      : `événements autour de ${state.mapYear}`;
    document.getElementById("mapAnchorBadge").innerHTML = computeAnchorStats();

    [...groups.values()].sort((a, b) => b.people.length - a.people.length).forEach(g => {
      const domKey = Object.entries(g.counts).sort((a, b) => b[1] - a[1])[0][0];
      const col = getLineageColor(domKey);
      const size = Math.round(24 + Math.min(26, Math.sqrt(g.people.length) * 4.5));
      const fontSize = size >= 36 ? 13 : 11;
      const majorCls = g.people.length >= 6 ? "major" : "";

      const icon = L.divIcon({
        className: "village-marker-wrap",
        html: `<div class="village-bubble" style="--vcolor:${col};width:${size}px;height:${size}px;font-size:${fontSize}px;">
                 ${g.people.length}
                 <span class="village-label ${majorCls}">${escapeHtml(g.commune)}</span>
               </div>`,
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2]
      });

      const marker = L.marker([g.lat, g.lng], { icon });
      marker.bindTooltip(
        `<div class="tt-name">${escapeHtml(g.commune)}</div><div class="tt-meta">${g.people.length} ancêtre(s) · lignée dominante ${escapeHtml(LINEAGES[domKey]?.label || "Souche")}</div><div class="tt-meta" style="color:var(--yellow)">Cliquer pour voir la liste</div>`,
        { direction: "top", offset: [0, -size / 2 - 4], className: "atlas-map-tt" }
      );
      marker.on("click", () => {
        if (leafletMap.getZoom() < 11) {
          leafletMap.flyTo([g.lat, g.lng], Math.max(11, leafletMap.getZoom() + 2), { duration: 0.55 });
        }
        openCommunePopover(g, domKey);
      });
      marker.addTo(leafletMarkersLayer);
    });
  }

  function projectGeo(lat, lng) {
    const x = 60 + ((lng - (-5.2)) / (8.4 - (-5.2))) * 780;
    const y = 55 + ((51.3 - lat) / (51.3 - 41.2)) * 650;
    return [x, y];
  }

  function curvedArcPoints(lat1, lng1, lat2, lng2, steps = 20) {
    const dLat = lat2 - lat1;
    const dLng = lng2 - lng1;
    const dist = Math.hypot(dLat, dLng);
    const bend = Math.min(0.55, Math.max(0.06, dist * 0.22));
    // Perpendicular offset for smooth curved arc
    const midLat = (lat1 + lat2) / 2 - (dLng / (dist || 1)) * bend * 0.55;
    const midLng = (lng1 + lng2) / 2 + (dLat / (dist || 1)) * bend * 0.85;
    const pts = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const mt = 1 - t;
      const lat = mt * mt * lat1 + 2 * mt * t * midLat + t * t * lat2;
      const lng = mt * mt * lng1 + 2 * mt * t * midLng + t * t * lng2;
      pts.push([lat, lng]);
    }
    return pts;
  }

  function renderMigrationArcs() {
    if (!leafletMap || !leafletMigrationsLayer) return;
    leafletMigrationsLayer.clearLayers();
    if (!state.mapShowMigrations) return;

    // Aggregate parent -> child migrations across distinct communes
    const flows = new Map();
    DATA.forEach(child => {
      if (!child.coords || typeof child.coords.lat !== "number") return;
      const childBirth = estBirthYear(child).year;
      if (!state.mapAllYears && (childBirth > state.mapYear + 35 || childBirth < state.mapYear - 65)) {
        return;
      }
      const cCommune = child.coords.commune || communeOf(child.birthPlace);
      [child.fatherSosa, child.motherSosa].forEach(parSosa => {
        const par = parSosa ? bySosa.get(parSosa) : null;
        if (!par || !par.coords || typeof par.coords.lat !== "number") return;
        const pCommune = par.coords.commune || communeOf(par.birthPlace);
        if (normText(pCommune) === normText(cCommune)) return;
        const km = haversineKm(par.coords.lat, par.coords.lng, child.coords.lat, child.coords.lng);
        if (km < 2.5) return;

        const lk = getLineageKey(par.sosa);
        const key = `${normText(pCommune)}->${normText(cCommune)}|${lk}`;
        if (!flows.has(key)) {
          flows.set(key, {
            from: pCommune, to: cCommune,
            lat1: par.coords.lat, lng1: par.coords.lng,
            lat2: child.coords.lat, lng2: child.coords.lng,
            lineage: lk, km: Math.round(km), count: 0, sample: `${shortFirstName(par.name)} → ${shortFirstName(child.name)}`
          });
        }
        flows.get(key).count++;
      });
    });

    const { groups: visibleGroups } = getFilteredMapGroups();
    const visibleNormSet = new Set([...visibleGroups.values()].map(g => g.norm));
    const drawnOriginDots = new Set();

    flows.forEach(fl => {
      const col = getLineageColor(fl.lineage);
      const pts = curvedArcPoints(fl.lat1, fl.lng1, fl.lat2, fl.lng2, 22);
      const weight = Math.min(4.2, 1.7 + Math.sqrt(fl.count) * 0.9);

      // Ensure origin & destination villages always have a visible anchor dot if no bubble is drawn for that year
      [
        { name: fl.from, lat: fl.lat1, lng: fl.lng1, role: "Origine" },
        { name: fl.to,   lat: fl.lat2, lng: fl.lng2, role: "Destination" }
      ].forEach(end => {
        const nk = normText(end.name);
        if (!visibleNormSet.has(nk) && !drawnOriginDots.has(nk)) {
          drawnOriginDots.add(nk);
          L.circleMarker([end.lat, end.lng], {
            renderer: leafletCanvasRenderer,
            radius: 5,
            color: "#f5eef2",
            weight: 1.5,
            fillColor: col,
            fillOpacity: 0.95
          })
            .bindTooltip(
              `<div class="tt-name">${escapeHtml(end.name)}</div><div class="tt-meta">${end.role} de migration · hors fenêtre ${state.mapYear}</div>`,
              { direction: "top", className: "atlas-map-tt" }
            )
            .addTo(leafletMigrationsLayer);
        }
      });

      // Subtle solid glow underlay
      L.polyline(pts, {
        renderer: leafletSvgRenderer,
        color: col,
        weight: weight + 2.5,
        opacity: 0.2,
        className: "migration-arc-glow",
        interactive: false
      }).addTo(leafletMigrationsLayer);

      // Animated flowing dashed arc (visual only, no dash-gap flicker)
      const arc = L.polyline(pts, {
        renderer: leafletSvgRenderer,
        color: col,
        weight,
        opacity: 0.88,
        className: "migration-arc",
        interactive: false
      }).addTo(leafletMigrationsLayer);

      // Wide invisible hit-area (18px, solid) for effortless hover detection!
      const hitArc = L.polyline(pts, {
        renderer: leafletSvgRenderer,
        color: col,
        weight: 18,
        opacity: 0,
        interactive: true
      }).addTo(leafletMigrationsLayer);

      hitArc.on("mouseover", () => {
        arc.setStyle({ weight: weight + 2, opacity: 1 });
      });
      hitArc.on("mouseout", () => {
        arc.setStyle({ weight, opacity: 0.88 });
      });

      hitArc.bindTooltip(
        `<div class="tt-name">${escapeHtml(fl.from)} → ${escapeHtml(fl.to)}</div>
         <div class="tt-meta">${fl.count} passage${fl.count > 1 ? "s" : ""} · ${fl.km} km · Lignée ${escapeHtml(LINEAGES[fl.lineage]?.label || "Famille")}</div>
         <div class="tt-meta" style="color:var(--yellow)">ex. ${escapeHtml(fl.sample)}</div>`,
        { sticky: true, className: "atlas-map-tt" }
      );
    });
  }

  function renderMap() {
    const hasLeaflet = initLeafletMap();
    const mapDiv = document.getElementById("leafletMap");
    const svg = document.getElementById("franceMapSvg");

    if (hasLeaflet) {
      mapDiv.classList.remove("hidden");
      svg.classList.add("hidden");
      setTimeout(() => leafletMap.invalidateSize(), 60);
      if (lastLeafletZoomPreset !== state.mapZoom) {
        const z = MAP_ZOOMS[state.mapZoom] || MAP_ZOOMS.france;
        leafletMap.flyTo(z.center, z.zoom, { duration: 0.75 });
        lastLeafletZoomPreset = state.mapZoom;
      }
      ensureCommunePolygons();
      renderCommunePolygons();
      renderRadiusOverlay();
      renderMigrationArcs();
      renderLeafletMarkers();
      renderMapTimeline();
      return;
    }

    // Offline SVG fallback
    mapDiv.classList.add("hidden");
    svg.classList.remove("hidden");
    svg.innerHTML = "";
    const z = MAP_ZOOMS[state.mapZoom] || MAP_ZOOMS.france;
    svg.setAttribute("viewBox", z.viewBox.join(" "));

    const polyPts = FRANCE_POLY.map(([lng, lat]) => projectGeo(lat, lng).map(v => v.toFixed(1)).join(",")).join(" ");
    svgEl("polygon", { points: polyPts, fill: "#2a1d26", stroke: "rgba(245,238,242,0.22)", "stroke-width": 2 }, svg);
    const corsPts = CORSICA_POLY.map(([lng, lat]) => projectGeo(lat, lng).map(v => v.toFixed(1)).join(",")).join(" ");
    svgEl("polygon", { points: corsPts, fill: "#2a1d26", stroke: "rgba(245,238,242,0.22)", "stroke-width": 1.6 }, svg);

    const { filtered, groups } = getFilteredMapGroups();
    document.getElementById("mapEventCount").textContent = filtered.length;
    document.getElementById("mapAnchorBadge").innerHTML = computeAnchorStats();

    [...groups.values()].forEach(g => {
      const [x, y] = projectGeo(g.lat, g.lng);
      const domKey = Object.entries(g.counts).sort((a, b) => b[1] - a[1])[0][0];
      const col = getLineageColor(domKey);
      const r = 9 + Math.min(20, Math.sqrt(g.people.length) * 3.8);
      const grp = svgEl("g", { style: "cursor:pointer" }, svg);
      svgEl("circle", { cx: x, cy: y, r, fill: "#f5eef2", stroke: col, "stroke-width": 2.8 }, grp);
      const txt = svgEl("text", { x, y: y + 4, fill: "#1f151b", "font-size": 11, "font-weight": "700", "text-anchor": "middle" }, grp);
      txt.textContent = g.people.length;
      grp.addEventListener("click", () => openCommunePopover(g, domKey));
    });
    renderMapTimeline();
  }

  function stopMapPlayback() {
    state.mapPlaying = false;
    if (mapPlayTimer) {
      clearInterval(mapPlayTimer);
      mapPlayTimer = null;
    }
    const btn = document.getElementById("btnMapPlay");
    if (btn) {
      btn.textContent = "▶ Lecture";
      btn.classList.remove("active");
    }
  }

  function toggleMapPlayback() {
    if (state.mapPlaying) {
      stopMapPlayback();
      return;
    }
    state.mapPlaying = true;
    state.mapAllYears = false;
    if (state.mapYear >= 1980 || state.mapYear < 1600) state.mapYear = 1600;
    const btn = document.getElementById("btnMapPlay");
    btn.textContent = "❚❚ Pause";
    btn.classList.add("active");
    mapPlayTimer = setInterval(() => {
      state.mapYear += 6;
      if (state.mapYear > 2000) {
        stopMapPlayback();
        return;
      }
      renderCommunePolygons();
      renderMigrationArcs();
      renderLeafletMarkers();
      renderMapTimeline();
    }, 240);
  }

  function openCommunePopover(g, domKey) {
    const pop = document.getElementById("communePopover");
    document.getElementById("communeTitle").textContent = g.commune;
    document.getElementById("communeSub").textContent = `${g.people.length} ancêtre(s) · ${LINEAGES[domKey]?.label || "Souche"}`;
    const list = document.getElementById("communeList");
    list.innerHTML = g.people.sort((a, b) => a.sosa - b.sosa).map(p => `
      <button type="button" class="popover-person" data-open-sosa="${p.sosa}">
        <strong>${escapeHtml(p.name)}</strong><br>
        <span style="color:var(--muted);font-size:0.76rem">Sosa ${p.sosa} · ${escapeHtml(p.birthYear || "?")} — ${escapeHtml(p.deathYear || "?")}</span>
      </button>`).join("");
    list.querySelectorAll("[data-open-sosa]").forEach(b => b.addEventListener("click", () => openPersonDrawer(+b.dataset.openSosa)));
    pop.classList.remove("hidden");
  }

  function renderMapTimeline() {
    const svg = document.getElementById("mapTimelineSvg");
    svg.innerHTML = "";
    const W = 1000, base = 58;
    const xOf = y => ((y - TIMELINE_MIN) / (TIMELINE_MAX - TIMELINE_MIN)) * W;
    const maxTotal = Math.max(...YEARLY_COUNTS.map(r => r.total), 1);

    const pts = YEARLY_COUNTS.map(r => `${xOf(r.year).toFixed(1)},${(base - (r.total / maxTotal) * 42).toFixed(1)}`);
    svgEl("path", { d: `M 0,${base} L ${pts.join(" L ")} L ${W},${base} Z`, fill: "rgba(207,126,168,0.42)" }, svg);
    svgEl("line", { x1: 0, y1: base, x2: W, y2: base, stroke: "rgba(255,244,248,0.28)" }, svg);
    for (let y = 1550; y <= 2000; y += 50) {
      const t = svgEl("text", { x: xOf(y), y: base + 18, fill: "rgba(245,238,242,0.7)", "font-size": "12", "text-anchor": y === 1550 ? "start" : "middle" }, svg);
      t.textContent = y;
    }

    const cx = xOf(state.mapYear);
    svgEl("line", { x1: cx, y1: 6, x2: cx, y2: base + 2, stroke: "#f6cc36", "stroke-width": 3 }, svg);
    const flag = document.getElementById("mapYearFlag");
    flag.textContent = state.mapAllYears ? "Tout" : state.mapYear;
    flag.style.left = `${(cx / W) * 100}%`;
  }

  // ==================== LIVRE VIEW ====================
  function renderLivre() {
    const proofs = DATA.filter(hasProof).length;
    const stories = DATA.filter(p => p.story).length;
    const coords = DATA.filter(p => p.coords).length;
    document.getElementById("livreStats").innerHTML = `
      <div class="stat-box"><div class="stat-num">${DATA.length}</div><div class="stat-lbl">ancêtres</div></div>
      <div class="stat-box"><div class="stat-num">${proofs}</div><div class="stat-lbl">avec acte local</div></div>
      <div class="stat-box"><div class="stat-num">${stories}</div><div class="stat-lbl">récits de vie</div></div>
      <div class="stat-box"><div class="stat-num">${coords}</div><div class="stat-lbl">lieux GPS</div></div>
    `;

    const cards = document.getElementById("livreBranchCards");
    cards.innerHTML = LINEAGE_KEYS.map(k => {
      const l = LINEAGES[k];
      const members = DATA.filter(p => getLineageKey(p.sosa) === k);
      const pr = members.filter(hasProof).length;
      const pct = Math.round((pr / Math.max(members.length, 1)) * 100);
      const years = members.map(p => parseYear(p.birthYear)).filter(Boolean);
      const span = years.length ? `${Math.min(...years)} – ${Math.max(...years)}` : "—";
      return `
        <article class="branch-card" style="border-top-color:${l.color}">
          <div class="branch-card-title">${l.label}</div>
          <div class="branch-card-sub">${l.sub} · ${span}</div>
          <div class="branch-bar"><div class="branch-bar-fill" style="width:${pct}%;background:${l.color}"></div></div>
          <div style="font-size:0.8rem;color:var(--muted);">${pr} actes / ${members.length} ancêtres (${pct} %)</div>
        </article>`;
    }).join("");
  }

  // ==================== DRAWER, SEARCH & ANNOTATED VIEWER ====================
  function buildBreadcrumbToMe(sosa) {
    const chain = [];
    let cur = sosa;
    let guard = 0;
    while (cur >= 1 && guard < 16) {
      const person = bySosa.get(cur);
      if (person) chain.push(person);
      if (cur === 1) break;
      cur = Math.floor(cur / 2);
      guard++;
    }
    return chain;
  }

  function openPersonDrawer(sosa) {
    const p = bySosa.get(sosa);
    if (!p) return;
    const lKey = getLineageKey(sosa);
    const lColor = getLineageColor(lKey);
    const lLabel = LINEAGES[lKey] ? LINEAGES[lKey].label : (sosa === 1 ? "Souche" : (sosa === 2 ? "Paternel" : "Maternel"));

    document.getElementById("drawerBadges").innerHTML = `
      <span class="badge" style="background:${lColor};color:#1b1116;">${escapeHtml(lLabel)}</span>
      <span class="badge">Sosa ${p.sosa}</span>
      <span class="badge">Gén. ${p.gen || "?"}</span>
      ${hasProof(p) ? `<span class="badge badge-yellow">✓ Preuve locale (${p.localMedia.length})</span>` : ""}
    `;

    const mediaHtml = hasProof(p) ? `
      <div class="drawer-section-title">Actes &amp; médias reproduits</div>
      <div class="drawer-media-grid">
        ${p.localMedia.map(m => `
          <button type="button" class="drawer-media-thumb" data-raw-src="${escapeHtml(m.src)}" data-lb-src="${escapeHtml(mediaUrl(m.src))}" data-lb-title="${escapeHtml(m.title || p.name)}" data-lb-sub="Sosa ${p.sosa} · ${escapeHtml(p.name)}" data-lb-extra="${escapeHtml(p.story || "")}">
            <img src="${escapeHtml(mediaUrl(m.src))}" alt="${escapeHtml(m.title || "")}" loading="lazy">
            <span>${escapeHtml(m.title || "Archive")}</span>
          </button>`).join("")}
      </div>` : "";

    const crumbChain = buildBreadcrumbToMe(p.sosa);
    const crumbHtml = crumbChain.length > 1 ? `
      <div class="drawer-section-title" style="margin-top:12px;">Chemin jusqu’à Moi (${crumbChain.length - 1} gén.)</div>
      <div class="breadcrumb-trail">
        ${crumbChain.map((c, idx) => `
          ${idx > 0 ? `<span class="crumb-sep">→</span>` : ""}
          <button type="button" class="crumb-btn ${c.sosa === 1 ? "me" : ""}" data-open-sosa="${c.sosa}">${c.sosa === 1 ? "Moi" : escapeHtml(shortFirstName(c.name))}</button>
        `).join("")}
      </div>` : "";

    const relLinks = [];
    if (p.fatherSosa && bySosa.has(p.fatherSosa)) relLinks.push({ role: "Père", obj: bySosa.get(p.fatherSosa) });
    if (p.motherSosa && bySosa.has(p.motherSosa)) relLinks.push({ role: "Mère", obj: bySosa.get(p.motherSosa) });
    (childrenBySosa.get(p.sosa) || []).forEach(ch => relLinks.push({ role: "Enfant", obj: ch }));

    const relHtml = relLinks.length ? `
      <div class="drawer-section-title">Liens familiaux directs</div>
      <div class="drawer-rel-links">
        ${relLinks.map(r => `
          <button type="button" class="rel-btn" data-open-sosa="${r.obj.sosa}">
            <span><strong>${r.role}</strong> · ${escapeHtml(r.obj.name)}</span>
            <span style="color:var(--muted)">Sosa ${r.obj.sosa}</span>
          </button>`).join("")}
      </div>` : "";

    const body = document.getElementById("drawerBody");
    body.innerHTML = `
      <h2 class="drawer-name">${escapeHtml(p.name)}</h2>
      ${p.occupation ? `<div class="drawer-job">${escapeHtml(p.occupation)}</div>` : ""}
      <div class="drawer-actions-row">
        <button type="button" class="drawer-act-btn primary" id="btnRecenterPerson">Partir de ${p.sosa === 1 ? "Moi" : escapeHtml(shortFirstName(p.name))}</button>
        ${p.sosa !== 1 ? `<button type="button" class="drawer-act-btn" id="btnDrawerGoMe">Retour à Moi</button>` : ""}
      </div>
      ${crumbHtml}
      <div class="drawer-kv">
        <div class="drawer-k">Naissance</div><div>${escapeHtml(p.birthDate || "?")}<br><span style="color:var(--muted)">${escapeHtml(p.birthPlace || "")}</span></div>
        <div class="drawer-k">Mariage</div><div>${escapeHtml(p.marriageDate || "—")}${p.spouse ? ` · avec ${escapeHtml(p.spouse)}` : ""}<br><span style="color:var(--muted)">${escapeHtml(p.marriagePlace || "")}</span></div>
        <div class="drawer-k">Décès</div><div>${escapeHtml(p.deathDate || "?")}<br><span style="color:var(--muted)">${escapeHtml(p.deathPlace || "")}</span></div>
      </div>
      ${p.story ? `<div class="drawer-story">${escapeHtml(p.story)}</div>` : ""}
      ${mediaHtml}
      ${relHtml}
      ${p.profileUrl ? `<div style="margin-top:20px;"><a class="btn-ghost" href="${escapeHtml(p.profileUrl)}" target="_blank" rel="noopener">Voir la fiche sur Geneanet ↗</a></div>` : ""}
    `;

    const btnRecenter = body.querySelector("#btnRecenterPerson");
    if (btnRecenter) {
      btnRecenter.addEventListener("click", () => {
        state.rootSosa = p.sosa;
        state.activeYear = null;
        resetFanCamera();
        closeDrawer();
        switchTab("arbre");
        renderDensityTimeline();
      });
    }
    const btnGoMe = body.querySelector("#btnDrawerGoMe");
    if (btnGoMe) {
      btnGoMe.addEventListener("click", () => {
        state.rootSosa = 1;
        resetFanCamera();
        closeDrawer();
        switchTab("arbre");
      });
    }

    body.querySelectorAll("[data-open-sosa]").forEach(btn => {
      btn.addEventListener("click", () => openPersonDrawer(+btn.dataset.openSosa));
    });
    body.querySelectorAll("[data-lb-src]").forEach(btn => {
      btn.addEventListener("click", () => openLightbox(btn.dataset.lbSrc, btn.dataset.lbTitle, btn.dataset.lbSub, btn.dataset.lbExtra, btn.dataset.rawSrc));
    });

    document.getElementById("drawerBackdrop").classList.remove("hidden");
    document.getElementById("personDrawer").classList.remove("hidden");
  }

  function closeDrawer() {
    document.getElementById("drawerBackdrop").classList.add("hidden");
    document.getElementById("personDrawer").classList.add("hidden");
  }

  function applyScanTransform() {
    const wrap = document.getElementById("scanTransformWrap");
    if (wrap) {
      wrap.style.transform = `translate(${state.scanPanX.toFixed(1)}px, ${state.scanPanY.toFixed(1)}px) scale(${state.scanZoom.toFixed(2)})`;
    }
    const lbl = document.getElementById("scanZoomLabel");
    if (lbl) lbl.textContent = `${Math.round(state.scanZoom * 100)} %`;
    const band = document.getElementById("scanHighlightBand");
    if (band) {
      band.classList.toggle("hidden", !state.scanHighlightOn);
      band.style.top = `${state.scanHighlightTopPct}%`;
    }
    const hlBtn = document.getElementById("btnScanHighlight");
    if (hlBtn) hlBtn.classList.toggle("active", state.scanHighlightOn);
  }

  function openLightbox(src, title, sub, extra = "", rawSrc = "") {
    state.scanZoom = 1;
    state.scanPanX = 0;
    state.scanPanY = 0;
    state.scanHighlightOn = true;
    state.scanHighlightTopPct = 44;

    document.getElementById("lightboxImg").src = src;
    document.getElementById("lightboxTitle").textContent = title || "";
    document.getElementById("lightboxSub").textContent = sub || "";

    // Historical context bar under scan
    const yr = parseYear(title) || parseYear(sub) || parseYear(src);
    const ctx = findHistoricalContext(yr);
    const ctxBar = document.getElementById("scanContextBar");
    if (ctx) {
      ctxBar.innerHTML = `<strong>${ctx.year}</strong><span>${escapeHtml(ctx.text)}</span>`;
      ctxBar.classList.remove("hidden");
    } else {
      ctxBar.classList.add("hidden");
    }

    // Cited people chips
    const cited = findCitedPeople(rawSrc || src, title, sub);
    const peopleBlock = document.getElementById("lightboxPeopleBlock");
    const peopleChips = document.getElementById("lightboxPeopleChips");
    if (cited.length) {
      peopleBlock.classList.remove("hidden");
      peopleChips.innerHTML = cited.map(p =>
        `<button type="button" class="person-chip" data-open-cited="${p.sosa}">${escapeHtml(p.name)} · Sosa ${p.sosa}</button>`
      ).join("");
      peopleChips.querySelectorAll("[data-open-cited]").forEach(btn => {
        btn.addEventListener("click", () => {
          closeLightbox();
          openPersonDrawer(+btn.dataset.openCited);
        });
      });
    } else {
      peopleBlock.classList.add("hidden");
    }

    // Extra narrative (fallback to first cited person's story)
    const extraTxt = extra || (cited[0] && cited[0].story) || "";
    const extraEl = document.getElementById("lightboxExtra");
    if (extraEl) extraEl.textContent = extraTxt;

    const kicker = document.getElementById("lightboxKicker");
    if (kicker) kicker.textContent = /transcription/i.test(`${src} ${title}`) ? "Transcription vérifiée" : "Archive reproduite";

    applyScanTransform();
    document.getElementById("lightbox").classList.remove("hidden");
  }

  function closeLightbox() {
    document.getElementById("lightbox").classList.add("hidden");
    document.getElementById("lightboxImg").src = "";
  }

  function openSearch() {
    document.getElementById("searchModal").classList.remove("hidden");
    const inp = document.getElementById("globalSearchInput");
    inp.focus();
    renderGlobalSearch(inp.value);
  }

  function closeSearch() {
    document.getElementById("searchModal").classList.add("hidden");
  }

  function renderGlobalSearch(query) {
    const q = String(query || "").trim().toLowerCase();
    const res = document.getElementById("globalSearchResults");
    const matches = DATA.filter(p => {
      if (!q) return p.sosa <= 15;
      return `${p.sosa} ${p.name} ${p.birthPlace || ""} ${p.occupation || ""} ${p.birthYear || ""}`.toLowerCase().includes(q);
    }).slice(0, 30);

    if (!matches.length) {
      res.innerHTML = `<div style="padding:16px;color:var(--muted);text-align:center;">Aucun ancêtre trouvé.</div>`;
      return;
    }

    res.innerHTML = matches.map(p => {
      const c = getLineageColor(getLineageKey(p.sosa));
      return `
        <button type="button" class="search-res-item" data-open-sosa="${p.sosa}">
          <span>
            <span style="display:inline-block;width:9px;height:9px;border-radius:99px;background:${c};margin-right:8px;"></span>
            <strong>${escapeHtml(p.name)}</strong>
            <span style="color:var(--muted);font-size:0.82rem;"> · ${escapeHtml(communeOf(p.birthPlace))}</span>
          </span>
          <span style="color:var(--muted);font-size:0.78rem;">Sosa ${p.sosa}</span>
        </button>`;
    }).join("");

    res.querySelectorAll("[data-open-sosa]").forEach(btn => {
      btn.addEventListener("click", () => {
        closeSearch();
        openPersonDrawer(+btn.dataset.openSosa);
      });
    });
  }

  // ==================== NAVIGATION & EVENTS ====================
  function switchTab(tab) {
    if (tab !== "lieux") stopMapPlayback();
    if (tab !== "arbre" && window.AtlasView3D) window.AtlasView3D.stop();
    state.tab = tab;
    document.body.classList.toggle("mode-2d-parchment", tab === "arbre" && state.arbreMode === "2d");
    document.querySelectorAll(".nav-btn").forEach(b => b.classList.toggle("active", b.dataset.tab === tab));
    document.querySelectorAll(".view").forEach(v => v.classList.toggle("active", v.id === `view-${tab}`));
    if (tab === "arbre") renderArbre();
    if (tab === "actes") {
      renderFeaturedProof();
      renderGallery();
      renderIndexTable();
      runAudit();
    }
    if (tab === "recits") renderRecits();
    if (tab === "lieux") renderMap();
    if (tab === "livre") renderLivre();
  }

  function bindEvents() {
    document.querySelectorAll(".nav-btn").forEach(btn => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    document.getElementById("btnHome").addEventListener("click", () => switchTab("arbre"));

    function activateActesTab(sub) {
      state.actesTab = sub;
      document.querySelectorAll("[data-actes-tab]").forEach(b => b.classList.toggle("active", b.dataset.actesTab === sub));
      document.querySelectorAll(".actes-panel").forEach(p => p.classList.toggle("active", p.id === `actes-${sub}`));
    }

    document.getElementById("btnAuditShortcut").addEventListener("click", () => {
      switchTab("actes");
      activateActesTab("controle");
    });

    // Arbre controls
    document.querySelectorAll("[data-arbre-mode]").forEach(btn => {
      btn.addEventListener("click", () => {
        state.arbreMode = btn.dataset.arbreMode;
        document.querySelectorAll("[data-arbre-mode]").forEach(b => b.classList.toggle("active", b === btn));
        renderArbre();
      });
    });

    document.getElementById("btnTogglePreuves").addEventListener("click", e => {
      state.showProofs = !state.showProofs;
      e.currentTarget.classList.toggle("active", state.showProofs);
      e.currentTarget.setAttribute("aria-pressed", String(state.showProofs));
      renderArbre();
    });

    document.getElementById("btnResetRoot").addEventListener("click", () => {
      state.rootSosa = 1;
      resetFanCamera();
      renderArbre();
    });

    document.getElementById("btnClearYear").addEventListener("click", () => {
      state.activeYear = null;
      renderArbre();
      renderDensityTimeline();
    });

    document.getElementById("btnGenMinus").addEventListener("click", () => {
      const cur = state.maxGenDepth || 11;
      state.maxGenDepth = Math.max(2, cur - 1);
      document.getElementById("btnCloseFamily").classList.toggle("active", state.maxGenDepth === 4);
      renderArbre();
    });
    document.getElementById("btnGenPlus").addEventListener("click", () => {
      if (!state.maxGenDepth) return;
      if (state.maxGenDepth >= 10) state.maxGenDepth = null;
      else state.maxGenDepth += 1;
      document.getElementById("btnCloseFamily").classList.toggle("active", state.maxGenDepth === 4);
      renderArbre();
    });
    document.getElementById("btnCloseFamily").addEventListener("click", e => {
      state.maxGenDepth = state.maxGenDepth === 4 ? null : 4;
      e.currentTarget.classList.toggle("active", state.maxGenDepth === 4);
      renderArbre();
    });

    // Cursor-centered SVG zoom & pan on Fan Chart
    const chartHost = document.getElementById("chartHost");
    const fanSvg = document.getElementById("fanSvg");
    let fanDragging = false, fanSX = 0, fanSY = 0, fanPX = 0, fanPY = 0;

    function clientToSvgPoint(clientX, clientY) {
      const pt = fanSvg.createSVGPoint();
      pt.x = clientX;
      pt.y = clientY;
      const ctm = fanSvg.getScreenCTM();
      return ctm ? pt.matrixTransform(ctm.inverse()) : { x: 480, y: 500 };
    }

    chartHost.addEventListener("wheel", e => {
      if (state.arbreMode === "famille") return;
      e.preventDefault();
      const pt = clientToSvgPoint(e.clientX, e.clientY);
      const rawFactor = Math.exp(-e.deltaY * 0.0022);
      const factor = Math.max(0.90, Math.min(1.11, rawFactor));
      const baseZoom = fanAnimId ? fanTarget.zoom : state.fanZoom;
      zoomFanAroundPoint(baseZoom * factor, pt.x, pt.y);
    }, { passive: false });

    chartHost.addEventListener("pointerdown", e => {
      if (state.arbreMode === "famille") return;
      if (fanAnimId) {
        cancelAnimationFrame(fanAnimId);
        fanAnimId = null;
      }
      fanDragging = true;
      window._fanJustDragged = false;
      fanSX = e.clientX; fanSY = e.clientY;
      fanPX = state.fanPanX; fanPY = state.fanPanY;
      chartHost.classList.add("dragging");
    });
    window.addEventListener("pointermove", e => {
      if (!fanDragging) return;
      const dx = e.clientX - fanSX, dy = e.clientY - fanSY;
      if (Math.hypot(dx, dy) > 5) window._fanJustDragged = true;
      const ctm = fanSvg.getScreenCTM();
      const scaleX = ctm ? ctm.a : 1;
      const scaleY = ctm ? ctm.d : 1;
      state.fanPanX = fanPX + dx / scaleX;
      state.fanPanY = fanPY + dy / scaleY;
      fanTarget.panX = state.fanPanX;
      fanTarget.panY = state.fanPanY;
      fanTarget.zoom = state.fanZoom;
      applyFanTransform();
    });
    window.addEventListener("pointerup", () => {
      if (fanDragging) {
        fanDragging = false;
        chartHost.classList.remove("dragging");
        setTimeout(() => { window._fanJustDragged = false; }, 60);
      }
    });

    document.getElementById("btnFanZoomIn").addEventListener("click", () => zoomFanAroundPoint((fanAnimId ? fanTarget.zoom : state.fanZoom) * 1.18, 480, 420));
    document.getElementById("btnFanZoomOut").addEventListener("click", () => zoomFanAroundPoint((fanAnimId ? fanTarget.zoom : state.fanZoom) * 0.85, 480, 420));
    document.getElementById("btnFanZoomReset").addEventListener("click", () => {
      resetFanCamera();
      renderFanChart(state.arbreMode === "cercle");
    });

    // Arbre bottom timeline scrubber
    const arbreTl = document.getElementById("arbreTimelineWrap");
    let arbreScrub = false;
    const scrubArbreYear = clientX => {
      const r = arbreTl.getBoundingClientRect();
      const frac = Math.max(0, Math.min(1, (clientX - r.left) / r.width));
      state.activeYear = Math.round(TIMELINE_MIN + frac * (TIMELINE_MAX - TIMELINE_MIN));
      renderArbre();
      renderDensityTimeline();
    };
    arbreTl.addEventListener("pointerdown", e => { arbreScrub = true; scrubArbreYear(e.clientX); });
    window.addEventListener("pointermove", e => { if (arbreScrub) scrubArbreYear(e.clientX); });
    window.addEventListener("pointerup", () => { arbreScrub = false; });
    arbreTl.addEventListener("dblclick", () => {
      state.activeYear = null;
      renderArbre();
      renderDensityTimeline();
    });

    document.getElementById("btnExportSvg").addEventListener("click", () => {
      if (window.AtlasView2D) window.AtlasView2D.exportSvg(state.arbreMode);
    });

    document.querySelectorAll("[data-recits-tab]").forEach(btn => {
      btn.addEventListener("click", () => {
        const sub = btn.dataset.recitsTab;
        document.querySelectorAll("[data-recits-tab]").forEach(b => b.classList.toggle("active", b === btn));
        document.querySelectorAll(".recits-panel").forEach(p => p.classList.toggle("active", p.id === `recits-${sub}`));
      });
    });

    document.getElementById("btnFullscreen").addEventListener("click", () => {
      if (!document.fullscreenElement) document.documentElement.requestFullscreen?.();
      else document.exitFullscreen?.();
    });

    // Actes subtabs & filters
    document.querySelectorAll("[data-actes-tab]").forEach(btn => {
      btn.addEventListener("click", () => activateActesTab(btn.dataset.actesTab));
    });
    document.querySelectorAll("[data-gal-filter]").forEach(btn => {
      btn.addEventListener("click", () => {
        state.galFilter = btn.dataset.galFilter;
        document.querySelectorAll("[data-gal-filter]").forEach(b => b.classList.toggle("active", b === btn));
        renderGallery();
      });
    });
    document.getElementById("btnToggleChrono").addEventListener("click", e => {
      state.galChrono = !state.galChrono;
      e.currentTarget.classList.toggle("active", state.galChrono);
      renderGallery();
    });
    document.getElementById("actesTimelineWrap").addEventListener("click", e => {
      const r = e.currentTarget.getBoundingClientRect();
      const yr = Math.round(TIMELINE_MIN + ((e.clientX - r.left) / r.width) * (TIMELINE_MAX - TIMELINE_MIN));
      const targetOrder = yr < 1750 ? 1700 : (yr < 1800 ? 1750 : (yr < 1850 ? 1800 : (yr < 1900 ? 1850 : 1900)));
      const sec = document.querySelector(`[data-chrono-order="${targetOrder}"]`);
      if (sec) sec.scrollIntoView({ behavior: "smooth", block: "start" });
    });

    document.getElementById("indexSearch").addEventListener("input", e => {
      state.indexQuery = e.target.value;
      renderIndexTable();
    });
    document.getElementById("indexFilter").addEventListener("change", e => {
      state.indexFilter = e.target.value;
      renderIndexTable();
    });

    // Stories filter
    document.querySelectorAll("[data-story-branch]").forEach(btn => {
      btn.addEventListener("click", () => {
        state.storyBranch = btn.dataset.storyBranch;
        document.querySelectorAll("[data-story-branch]").forEach(b => b.classList.toggle("active", b === btn));
        renderStoriesGrid();
      });
    });

    // Map zoom, basemap, migrations, playback, 15km radius & scrubber
    document.querySelectorAll("[data-map-zoom]").forEach(btn => {
      btn.addEventListener("click", () => {
        state.mapZoom = btn.dataset.mapZoom;
        document.querySelectorAll("[data-map-zoom]").forEach(b => b.classList.toggle("active", b === btn));
        renderMap();
      });
    });
    document.querySelectorAll("[data-map-base]").forEach(btn => {
      btn.addEventListener("click", () => {
        state.mapBase = btn.dataset.mapBase;
        document.querySelectorAll("[data-map-base]").forEach(b => b.classList.toggle("active", b === btn));
        applyMapBaseLayer();
      });
    });
    document.getElementById("btnMapMigrations").addEventListener("click", e => {
      state.mapShowMigrations = !state.mapShowMigrations;
      e.currentTarget.classList.toggle("active", state.mapShowMigrations);
      e.currentTarget.setAttribute("aria-pressed", String(state.mapShowMigrations));
      renderMigrationArcs();
    });
    document.getElementById("btnMapPlay").addEventListener("click", toggleMapPlayback);
    document.getElementById("btnMapRadius").addEventListener("click", e => {
      state.mapShowRadius = !state.mapShowRadius;
      e.currentTarget.classList.toggle("active", state.mapShowRadius);
      e.currentTarget.setAttribute("aria-pressed", String(state.mapShowRadius));
      renderRadiusOverlay();
    });
    document.getElementById("btnCloseCommune").addEventListener("click", () => {
      document.getElementById("communePopover").classList.add("hidden");
    });

    const scrubWrap = document.getElementById("mapTimelineWrap");
    let mapDragging = false;
    const updateScrub = clientX => {
      stopMapPlayback();
      const r = scrubWrap.getBoundingClientRect();
      const frac = Math.max(0, Math.min(1, (clientX - r.left) / r.width));
      state.mapYear = Math.round(TIMELINE_MIN + frac * (TIMELINE_MAX - TIMELINE_MIN));
      state.mapAllYears = false;
      renderCommunePolygons();
      renderMigrationArcs();
      renderLeafletMarkers();
      renderMapTimeline();
    };
    scrubWrap.addEventListener("pointerdown", e => { mapDragging = true; updateScrub(e.clientX); });
    window.addEventListener("pointermove", e => { if (mapDragging) updateScrub(e.clientX); });
    window.addEventListener("pointerup", () => { mapDragging = false; });

    // Split-pane archive scan zoom, pan & draggable highlight band
    const scanStage = document.getElementById("scanStage");
    const hlBand = document.getElementById("scanHighlightBand");
    let scanDrag = false, scSX = 0, scSY = 0, scPX = 0, scPY = 0;
    let hlDrag = false, hlSY = 0, hlStartPct = 44;

    hlBand.addEventListener("pointerdown", e => {
      e.stopPropagation();
      hlDrag = true;
      hlSY = e.clientY;
      hlStartPct = state.scanHighlightTopPct;
    });
    scanStage.addEventListener("wheel", e => {
      e.preventDefault();
      const factor = Math.max(0.90, Math.min(1.11, Math.exp(-e.deltaY * 0.0022)));
      state.scanZoom = Math.max(1, Math.min(4, state.scanZoom * factor));
      if (state.scanZoom === 1) { state.scanPanX = 0; state.scanPanY = 0; }
      applyScanTransform();
    }, { passive: false });
    scanStage.addEventListener("pointerdown", e => {
      scanDrag = true; scSX = e.clientX; scSY = e.clientY;
      scPX = state.scanPanX; scPY = state.scanPanY;
      scanStage.classList.add("dragging");
    });
    window.addEventListener("pointermove", e => {
      if (hlDrag) {
        const wrapRect = document.getElementById("scanTransformWrap").getBoundingClientRect();
        const deltaPct = ((e.clientY - hlSY) / Math.max(1, wrapRect.height)) * 100;
        state.scanHighlightTopPct = Math.max(2, Math.min(88, hlStartPct + deltaPct));
        applyScanTransform();
        return;
      }
      if (!scanDrag) return;
      state.scanPanX = scPX + (e.clientX - scSX);
      state.scanPanY = scPY + (e.clientY - scSY);
      applyScanTransform();
    });
    window.addEventListener("pointerup", () => {
      hlDrag = false;
      scanDrag = false;
      scanStage.classList.remove("dragging");
    });

    document.getElementById("btnScanZoomIn").addEventListener("click", () => {
      state.scanZoom = Math.min(4, state.scanZoom * 1.3);
      applyScanTransform();
    });
    document.getElementById("btnScanZoomOut").addEventListener("click", () => {
      state.scanZoom = Math.max(1, state.scanZoom * 0.77);
      if (state.scanZoom === 1) { state.scanPanX = 0; state.scanPanY = 0; }
      applyScanTransform();
    });
    document.getElementById("btnScanZoom250").addEventListener("click", () => {
      state.scanZoom = state.scanZoom >= 2.4 ? 1 : 2.5;
      if (state.scanZoom === 1) { state.scanPanX = 0; state.scanPanY = 0; }
      applyScanTransform();
    });
    document.getElementById("btnScanHighlight").addEventListener("click", () => {
      state.scanHighlightOn = !state.scanHighlightOn;
      applyScanTransform();
    });
    document.getElementById("btnScanZoomReset").addEventListener("click", () => {
      state.scanZoom = 1; state.scanPanX = 0; state.scanPanY = 0;
      applyScanTransform();
    });

    // Drawer / Search / Lightbox
    document.getElementById("btnCloseDrawer").addEventListener("click", closeDrawer);
    document.getElementById("drawerBackdrop").addEventListener("click", closeDrawer);
    document.getElementById("btnSearch").addEventListener("click", openSearch);
    document.getElementById("btnCloseSearch").addEventListener("click", closeSearch);
    document.getElementById("globalSearchInput").addEventListener("input", e => renderGlobalSearch(e.target.value));
    document.getElementById("searchModal").addEventListener("click", e => { if (e.target.id === "searchModal") closeSearch(); });
    document.getElementById("btnCloseLightbox").addEventListener("click", closeLightbox);
    document.getElementById("lightbox").addEventListener("click", e => { if (e.target.id === "lightbox") closeLightbox(); });

    window.addEventListener("keydown", e => {
      if (e.key === "Escape") {
        closeLightbox();
        closeSearch();
        closeKinship();
        closeDrawer();
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        openSearch();
      }
    });

    // Idée 4 : Kinship Calculator
    document.getElementById("btnKinship").addEventListener("click", openKinship);
    document.getElementById("btnCloseKinship").addEventListener("click", closeKinship);
    document.getElementById("kinshipModal").addEventListener("click", e => {
      if (e.target.id === "kinshipModal") closeKinship();
    });
    document.querySelectorAll("[data-kin-lin]").forEach(btn => {
      btn.addEventListener("click", () => {
        kinLineageFilter = btn.dataset.kinLin;
        document.querySelectorAll("[data-kin-lin]").forEach(b => b.classList.toggle("active", b === btn));
        populateKinshipSelects(true);
        renderKinshipResult();
        renderKinshipLineageStats();
      });
    });
    document.getElementById("kinSelectA").addEventListener("change", renderKinshipResult);
    document.querySelectorAll("[data-kin-jump]").forEach(btn => {
      btn.addEventListener("click", () => {
        closeKinship();
        openPersonDrawer(+btn.dataset.kinJump);
      });
    });
    document.getElementById("kinSelectB").addEventListener("change", renderKinshipResult);
    document.getElementById("btnKinSwap").addEventListener("click", () => {
      const a = document.getElementById("kinSelectA");
      const b = document.getElementById("kinSelectB");
      const tmp = a.value;
      a.value = b.value;
      b.value = tmp;
      renderKinshipResult();
    });
  }

  // ==================== IDÉE 4 : CALCULATEUR DE LIENS & STATS PAR LIGNÉE ====================
  function getAncestorDistanceMap(startSosa) {
    // Returns Map(ancestorSosa -> { dist, path: [startPerson, ..., ancestorPerson] })
    const res = new Map();
    const startP = bySosa.get(startSosa);
    if (!startP) return res;
    const queue = [{ sosa: startSosa, dist: 0, path: [startP] }];
    res.set(startSosa, { dist: 0, path: [startP] });
    while (queue.length) {
      const { sosa, dist, path } = queue.shift();
      const p = bySosa.get(sosa);
      if (!p || dist >= 14) continue;
      [p.fatherSosa, p.motherSosa].forEach(parSosa => {
        if (parSosa && bySosa.has(parSosa) && !res.has(parSosa)) {
          const parP = bySosa.get(parSosa);
          const nextPath = [...path, parP];
          res.set(parSosa, { dist: dist + 1, path: nextPath });
          queue.push({ sosa: parSosa, dist: dist + 1, path: nextPath });
        }
      });
    }
    return res;
  }

  function directAncestorLabel(dist) {
    if (dist === 0) return "même personne";
    if (dist === 1) return "parent direct";
    if (dist === 2) return "grand-parent";
    if (dist === 3) return "arrière-grand-parent";
    return `ancêtre à la ${dist}ᵉ génération (${dist - 2}× arrière-grand-parent)`;
  }

  let kinLineageFilter = "all";

  function populateKinshipSelects(forceRebuild = false) {
    const selA = document.getElementById("kinSelectA");
    const selB = document.getElementById("kinSelectB");
    if (!forceRebuild && selA.options.length > 0) return;

    const prevA = selA.value;
    const prevB = selB.value;
    const sorted = [...DATA]
      .filter(p => {
        if (kinLineageFilter === "all") return true;
        if (p.sosa === 1) return true;
        if (p.sosa === 2 && (kinLineageFilter === "guillemant" || kinLineageFilter === "delmaire")) return true;
        if (p.sosa === 3 && (kinLineageFilter === "lherm" || kinLineageFilter === "morin")) return true;
        return getLineageKey(p.sosa) === kinLineageFilter;
      })
      .sort((a, b) => a.sosa - b.sosa);

    const opts = sorted.map(p => {
      const lk = getLineageKey(p.sosa);
      const lTag = LINEAGES[lk] ? ` · ${LINEAGES[lk].label}` : "";
      return `<option value="${p.sosa}">Sosa ${p.sosa} — ${escapeHtml(p.name)} (${escapeHtml(p.birthYear || "?")})${kinLineageFilter === "all" ? lTag : ""}</option>`;
    }).join("");
    selA.innerHTML = opts;
    selB.innerHTML = opts;

    const validIds = new Set(sorted.map(p => String(p.sosa)));
    selA.value = validIds.has(prevA) ? prevA : String(sorted[0]?.sosa || 1);
    if (validIds.has(prevB) && prevB !== selA.value) {
      selB.value = prevB;
    } else {
      const sample = sorted.find(p => p.sosa !== +selA.value && p.sosa >= 4) || sorted[Math.min(1, sorted.length - 1)];
      if (sample) selB.value = String(sample.sosa);
    }
  }

  function renderTrailHtml(path) {
    return `<div class="breadcrumb-trail" style="margin:4px 0 0;">` +
      path.map((p, i) => `
        ${i > 0 ? `<span class="crumb-sep">→</span>` : ""}
        <button type="button" class="crumb-btn ${p.sosa === 1 ? "me" : ""}" data-kin-open="${p.sosa}">${escapeHtml(shortFirstName(p.name))} <span style="opacity:0.65;">(${p.sosa})</span></button>
      `).join("") +
      `</div>`;
  }

  function renderKinshipResult() {
    const sosaA = +document.getElementById("kinSelectA").value;
    const sosaB = +document.getElementById("kinSelectB").value;
    const pA = bySosa.get(sosaA);
    const pB = bySosa.get(sosaB);
    const box = document.getElementById("kinshipResult");
    if (!pA || !pB) { box.innerHTML = ""; return; }

    if (sosaA === sosaB) {
      box.innerHTML = `<div class="kin-headline">C’est la même personne !</div><p class="kin-desc">Sélectionne deux ancêtres différents pour comparer leur lien.</p>`;
      return;
    }

    const mapA = getAncestorDistanceMap(sosaA);
    const mapB = getAncestorDistanceMap(sosaB);

    if (mapA.has(sosaB)) {
      const { dist, path } = mapA.get(sosaB);
      box.innerHTML = `
        <div class="kin-headline">${escapeHtml(pB.name)} est ${directAncestorLabel(dist)} de ${escapeHtml(pA.name)}</div>
        <p class="kin-desc">${dist} génération${dist > 1 ? "s" : ""} séparent ${escapeHtml(shortFirstName(pA.name))} de ${escapeHtml(shortFirstName(pB.name))}.</p>
        <div class="kin-branch-label">Chaîne directe</div>
        ${renderTrailHtml(path)}
      `;
    } else if (mapB.has(sosaA)) {
      const { dist, path } = mapB.get(sosaA);
      box.innerHTML = `
        <div class="kin-headline">${escapeHtml(pA.name)} est ${directAncestorLabel(dist)} de ${escapeHtml(pB.name)}</div>
        <p class="kin-desc">${dist} génération${dist > 1 ? "s" : ""} séparent ${escapeHtml(shortFirstName(pB.name))} de ${escapeHtml(shortFirstName(pA.name))}.</p>
        <div class="kin-branch-label">Chaîne directe</div>
        ${renderTrailHtml(path)}
      `;
    } else {
      // Closest common ancestor
      let best = null;
      mapA.forEach((infoA, ancSosa) => {
        if (mapB.has(ancSosa)) {
          const infoB = mapB.get(ancSosa);
          const score = infoA.dist + infoB.dist;
          if (!best || score < best.score) {
            best = { ancSosa, anc: bySosa.get(ancSosa), dA: infoA.dist, dB: infoB.dist, pA: infoA.path, pB: infoB.path, score };
          }
        }
      });

      if (best) {
        box.innerHTML = `
          <div class="kin-headline">Ancêtre commun : ${escapeHtml(best.anc.name)} (Sosa ${best.ancSosa})</div>
          <p class="kin-desc">Ils se rejoignent à ${best.dA} gén. du côté de ${escapeHtml(shortFirstName(pA.name))} et ${best.dB} gén. du côté de ${escapeHtml(shortFirstName(pB.name))} (degré canonique : ${best.score}).</p>
          <div class="kin-branch-label">Depuis ${escapeHtml(pA.name)}</div>
          ${renderTrailHtml(best.pA)}
          <div class="kin-branch-label">Depuis ${escapeHtml(pB.name)}</div>
          ${renderTrailHtml(best.pB)}
        `;
      } else {
        // Distinct ancestral branches converging in Marie (Sosa 1)
        const toA = getAncestorDistanceMap(1).get(sosaA);
        const toB = getAncestorDistanceMap(1).get(sosaB);
        box.innerHTML = `
          <div class="kin-headline">Deux lignées distinctes sans ancêtre commun connu</div>
          <p class="kin-desc">${escapeHtml(pA.name)} et ${escapeHtml(pB.name)} se rejoignent par descendance chez <strong>Marie Guillemant (Sosa 1)</strong>.</p>
          ${toA ? `<div class="kin-branch-label">De Moi vers ${escapeHtml(shortFirstName(pA.name))} (${toA.dist} gén.)</div>${renderTrailHtml(toA.path)}` : ""}
          ${toB ? `<div class="kin-branch-label">De Moi vers ${escapeHtml(shortFirstName(pB.name))} (${toB.dist} gén.)</div>${renderTrailHtml(toB.path)}` : ""}
        `;
      }
    }

    box.querySelectorAll("[data-kin-open]").forEach(btn => {
      btn.addEventListener("click", () => {
        closeKinship();
        openPersonDrawer(+btn.dataset.kinOpen);
      });
    });
  }

  function renderKinshipLineageStats() {
    const container = document.getElementById("kinshipLineageStats");
    const keys = kinLineageFilter === "all" ? LINEAGE_KEYS : [kinLineageFilter];
    container.innerHTML = keys.map(k => {
      const l = LINEAGES[k];
      const members = DATA.filter(p => getLineageKey(p.sosa) === k);
      const jobs = new Map();
      const names = new Map();
      members.forEach(p => {
        const fn = shortFirstName(p.name);
        if (fn) names.set(fn, (names.get(fn) || 0) + 1);
        if (p.occupation) {
          const j = p.occupation.split(/[,(/]/)[0].trim();
          if (j.length >= 3) {
            const key = j.charAt(0).toUpperCase() + j.slice(1).toLowerCase();
            jobs.set(key, (jobs.get(key) || 0) + 1);
          }
        }
      });
      const topJob = [...jobs.entries()].sort((a, b) => b[1] - a[1])[0];
      const topName = [...names.entries()].sort((a, b) => b[1] - a[1])[0];
      return `
        <div class="kin-stat-card" style="border-top-color:${l.color}">
          <strong>${l.label}</strong>
          <div>Prénom phare : <span class="hl">${topName ? `${escapeHtml(topName[0])} (×${topName[1]})` : "—"}</span></div>
          <div>Métier courant : ${topJob ? escapeHtml(topJob[0]) : "—"}</div>
          <div>Effectif : ${members.length} ancêtres</div>
        </div>`;
    }).join("");
  }

  function openKinship() {
    populateKinshipSelects();
    renderKinshipResult();
    renderKinshipLineageStats();
    document.getElementById("kinshipModal").classList.remove("hidden");
  }

  function closeKinship() {
    document.getElementById("kinshipModal").classList.add("hidden");
  }

  // Initial render (supports ?embed=eventail or ?embed=lieux for exact integration inside classic index.html)
  bindEvents();
  const embedMode = new URLSearchParams(window.location.search).get("embed");
  if (embedMode === "lieux") {
    document.body.classList.add("embed-mode");
    switchTab("lieux");
  } else if (embedMode === "eventail") {
    document.body.classList.add("embed-mode");
    state.arbreMode = "eventail";
    switchTab("arbre");
    renderDensityTimeline();
  } else {
    renderArbre();
    renderDensityTimeline();
  }
})();
