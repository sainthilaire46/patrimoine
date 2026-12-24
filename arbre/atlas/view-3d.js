/* Atlas — Module Vue 3D intégral (Amphithéâtre du Temps & Chêne familial)
 * Portage fidèle du moteur 3D original (cartes 3D flottantes, gradins datés G1→G13,
 * tronc/racines/feuillage du Chêne, illumination de lignée au survol) harmonisé en prune & jaune.
 */
window.AtlasView3D = (() => {
  "use strict";

  const GEN_RADII = [0, 0, 124, 232, 344, 456, 566, 672, 774, 872, 964, 1052, 1136, 1216];
  const GEN_Y = [0, 0, 62, 128, 198, 272, 348, 426, 506, 588, 672, 758, 846, 936];
  const GEN_ERA = [
    "", "Gén. 1 · 2008", "Gén. 2 · ~1965", "Gén. 3 · ~1935", "Gén. 4 · ~1900",
    "Gén. 5 · ~1865", "Gén. 6 · ~1830", "Gén. 7 · ~1795", "Gén. 8 · ~1750",
    "Gén. 9 · ~1710", "Gén. 10 · ~1685", "Gén. 11 · ~1670", "Gén. 12 · ~1630", "Gén. 13 · 1595"
  ];

  const BRANCH_3D = {
    root: { main: "#E0B262", glow: "rgba(224,178,98,0.65)", card: "#FDF7EA", leaf: "rgba(218, 178, 92, 0.22)" },
    pas_de_calais: { main: "#D96B57", glow: "rgba(217,107,87,0.58)", card: "#FDF5F2", leaf: "rgba(186, 92, 66, 0.24)" },
    lot_cantal: { main: "#63B583", glow: "rgba(99,181,131,0.58)", card: "#F3FAF5", leaf: "rgba(74, 148, 96, 0.26)" },
    charente_maritime: { main: "#5CA0D1", glow: "rgba(92,160,209,0.58)", card: "#F2F8FC", leaf: "rgba(72, 136, 170, 0.24)" }
  };

  let mode3d = "amphitheater"; // amphitheater | oak
  let autoRotate = true;
  let running = false;
  let rafId = null;
  let boundEvents = false;
  let ctxRef = null;

  let nodes3d = [];
  let node3dBySosa = new Map();
  let edges3d = [];
  let oakRoots = [];
  let oakFoliage = [];
  let lastScreenNodes = [];
  let hoveredSosa = null;

  const dust = Array.from({ length: 70 }, (_, i) => {
    const a = (i * 2.39996) % (Math.PI * 2);
    const rad = 80 + ((i * 73) % 760);
    return { x: Math.cos(a) * rad, y: -40 + ((i * 59) % 580), z: Math.sin(a) * rad, size: 1 + (i % 3) * 0.65, phase: i * 0.7 };
  });

  const cam = {
    yaw: 0.0, targetYaw: 0.0,
    pitch: 0.42, targetPitch: 0.42,
    dist: 1220, targetDist: 1220,
    lookX: 0, targetLookX: 0,
    lookY: 200, targetLookY: 200,
    lookZ: -120, targetLookZ: -120
  };

  function hash01(seed) {
    const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  }

  function drawRoundedRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function getLineageSet(sosa) {
    const set = new Set([sosa]);
    let d = Math.floor(sosa / 2);
    while (d >= 1) { set.add(d); d = Math.floor(d / 2); }
    const q = [sosa];
    while (q.length) {
      const cur = q.shift();
      for (const ps of [cur * 2, cur * 2 + 1]) {
        if (node3dBySosa.has(ps) && !set.has(ps)) {
          set.add(ps);
          q.push(ps);
        }
      }
    }
    return set;
  }

  function buildGraph() {
    if (!ctxRef) return;
    const { data, bySosa, hiddenLineages, maxGenDepth, getLineageKey, getLineageColor, hasProof } = ctxRef;
    nodes3d = [];
    node3dBySosa.clear();
    edges3d = [];
    oakRoots = [];
    oakFoliage = [];
    const maxG = maxGenDepth || 13;

    if (mode3d === "oak") {
      const oakR = [0, 0, 92, 190, 290, 385, 465, 520, 560, 600, 635, 665, 695, 725];
      const oakY = [0, 86, 168, 248, 326, 396, 452, 488, 512, 532, 548, 562, 574, 586];
      for (const p of data) {
        if (p.implexe) continue;
        const g = p.gen || 1;
        if (g > maxG) continue;
        const lk = getLineageKey(p.sosa);
        if (p.sosa > 3 && hiddenLineages.has(lk)) continue;
        let x = 0, y = oakY[g] || 520, z = 0;
        if (g > 1) {
          const cnt = Math.pow(2, g - 1);
          const idx = p.sosa - cnt;
          const jA = (hash01(p.sosa * 3.1) - 0.5) * (0.28 / Math.sqrt(g));
          const jR = 1 + (hash01(p.sosa * 7.3) - 0.5) * 0.16;
          const jY = (hash01(p.sosa * 11.7) - 0.5) * 34;
          const angle = -Math.PI + ((idx + 0.5) / cnt) * Math.PI * 2 + jA;
          const r = (oakR[g] || 560) * jR;
          x = Math.sin(angle) * r;
          z = -Math.cos(angle) * r;
          y = (oakY[g] || 520) + jY - (g >= 7 ? 18 : 0);
        }
        const pal = BRANCH_3D[p.branch] || BRANCH_3D.root;
        const n = { sosa: p.sosa, gen: g, person: p, pal, color: pal.main, proven: hasProof(p), x, y, z };
        nodes3d.push(n);
        node3dBySosa.set(p.sosa, n);

        if (g >= 4) {
          const puffs = g >= 6 ? 2 : 1;
          for (let k = 0; k < puffs; k++) {
            oakFoliage.push({
              x: x + (hash01(p.sosa * 13 + k * 5) - 0.5) * 58,
              y: y + 14 + (hash01(p.sosa * 17 + k * 7) - 0.5) * 38,
              z: z + (hash01(p.sosa * 19 + k * 3) - 0.5) * 58,
              rad: 34 + hash01(p.sosa * 23 + k) * 34,
              color: pal.leaf,
              sosa: p.sosa
            });
          }
        }
      }
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + 0.25;
        const len = 115 + (i % 3) * 32;
        oakRoots.push({
          x1: Math.sin(a) * 14, y1: 24, z1: -Math.cos(a) * 14,
          cx: Math.sin(a + 0.14) * (len * 0.55), cy: 4, cz: -Math.cos(a + 0.14) * (len * 0.55),
          x2: Math.sin(a - 0.08) * len, y2: -14, z2: -Math.cos(a - 0.08) * len,
          w: 9 - (i % 2) * 2
        });
      }
    } else {
      const spanRad = (305 * Math.PI) / 180;
      for (const p of data) {
        if (p.implexe) continue;
        const g = p.gen || 1;
        if (g > maxG) continue;
        const lk = getLineageKey(p.sosa);
        if (p.sosa > 3 && hiddenLineages.has(lk)) continue;
        const r = GEN_RADII[g] || 820;
        const y = GEN_Y[g] || 500;
        let x = 0, z = 0;
        if (g > 1) {
          const cnt = Math.pow(2, g - 1);
          const idx = p.sosa - cnt;
          const angle = -spanRad / 2 + ((idx + 0.5) / cnt) * spanRad;
          x = Math.sin(angle) * r;
          z = -Math.cos(angle) * r;
        }
        const pal = BRANCH_3D[p.branch] || BRANCH_3D.root;
        const n = { sosa: p.sosa, gen: g, person: p, pal, color: pal.main, proven: hasProof(p), x, y, z };
        nodes3d.push(n);
        node3dBySosa.set(p.sosa, n);
      }
    }

    for (const n of nodes3d) {
      for (const ps of [n.sosa * 2, n.sosa * 2 + 1]) {
        const target = bySosa.get(ps);
        const resolved = target && target.implexe ? target.implexe : ps;
        const pn = node3dBySosa.get(resolved);
        if (pn) {
          edges3d.push({ from: n, to: pn, color: pn.color, isImplexe: !!(target && target.implexe) });
        }
      }
    }
  }

  function project(x, y, z, w, h, cosY, sinY, cosP, sinP, fov) {
    const dx = x - cam.lookX;
    const dy = y - cam.lookY;
    const dz = z - cam.lookZ;
    const rx = dx * cosY - dz * sinY;
    const rz1 = dx * sinY + dz * cosY;
    const ry = dy * cosP - rz1 * sinP;
    const rz = dy * sinP + rz1 * cosP + cam.dist;
    if (rz < 60) return null;
    const scale = fov / rz;
    return { sx: w / 2 + rx * scale, sy: h / 2 - ry * scale, scale, depth: rz };
  }

  function renderFrame(time) {
    if (!running) return;
    const canvas = document.getElementById("canvas3d");
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth || 900;
    const h = canvas.clientHeight || 580;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const g = canvas.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (autoRotate && !window._drag3dActive) cam.targetYaw += 0.002;
    const ease = 0.12;
    cam.yaw += (cam.targetYaw - cam.yaw) * ease;
    cam.pitch += (cam.targetPitch - cam.pitch) * ease;
    cam.dist += (cam.targetDist - cam.dist) * ease;
    cam.lookX += (cam.targetLookX - cam.lookX) * ease;
    cam.lookY += (cam.targetLookY - cam.lookY) * ease;
    cam.lookZ += (cam.targetLookZ - cam.lookZ) * ease;

    // Original warm dark archival backdrop
    const bg = g.createRadialGradient(w / 2, h * 0.56, 40, w / 2, h * 0.5, Math.max(w, h) * 0.72);
    bg.addColorStop(0, "#241B13");
    bg.addColorStop(0.65, "#16100B");
    bg.addColorStop(1, "#0E0A07");
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);

    const cosY = Math.cos(cam.yaw), sinY = Math.sin(cam.yaw);
    const cosP = Math.cos(cam.pitch), sinP = Math.sin(cam.pitch);
    const fov = Math.min(w, h) * 1.12;

    // 1. Floating golden dust motes
    for (const d of dust) {
      const pr = project(d.x, d.y + Math.sin(time * 0.0006 + d.phase) * 8, d.z, w, h, cosY, sinY, cosP, sinP, fov);
      if (!pr) continue;
      const alpha = Math.max(0.05, Math.min(0.42, 380 / pr.depth));
      g.fillStyle = `rgba(246, 204, 54, ${alpha.toFixed(2)})`;
      g.beginPath();
      g.arc(pr.sx, pr.sy, Math.max(0.8, d.size * pr.scale * 1.1), 0, Math.PI * 2);
      g.fill();
    }

    const lineageSet = hoveredSosa ? getLineageSet(hoveredSosa) : null;

    // 2. Backdrop Structure: Oak OR Amphitheater
    if (mode3d === "oak") {
      // Soft plum-gold earth disc
      const gnd = project(0, -14, 0, w, h, cosY, sinY, cosP, sinP, fov);
      if (gnd) {
        const rx = 210 * gnd.scale;
        const ry = Math.max(18, rx * (0.28 + Math.abs(sinP) * 0.55));
        const gr = g.createRadialGradient(gnd.sx, gnd.sy, 4, gnd.sx, gnd.sy, rx);
        gr.addColorStop(0, "rgba(246, 204, 54, 0.22)");
        gr.addColorStop(0.55, "rgba(138, 181, 92, 0.12)");
        gr.addColorStop(1, "rgba(25, 16, 22, 0)");
        g.save();
        g.translate(gnd.sx, gnd.sy);
        g.scale(1, ry / Math.max(1, rx));
        g.fillStyle = gr;
        g.beginPath();
        g.arc(0, 0, rx, 0, Math.PI * 2);
        g.fill();
        g.restore();
      }
      // Sculpted curved roots
      for (const rt of oakRoots) {
        const p0 = project(rt.x1, rt.y1, rt.z1, w, h, cosY, sinY, cosP, sinP, fov);
        const pc = project(rt.cx, rt.cy, rt.cz, w, h, cosY, sinY, cosP, sinP, fov);
        const p2 = project(rt.x2, rt.y2, rt.z2, w, h, cosY, sinY, cosP, sinP, fov);
        if (!p0 || !pc || !p2) continue;
        g.beginPath();
        g.moveTo(p0.sx, p0.sy);
        g.quadraticCurveTo(pc.sx, pc.sy, p2.sx, p2.sy);
        g.strokeStyle = "#7a5338";
        g.lineWidth = Math.max(2, rt.w * p0.scale * 1.15);
        g.lineCap = "round";
        g.stroke();
      }
      // Sculpted tapering oak trunk
      const tBase = project(0, -10, 0, w, h, cosY, sinY, cosP, sinP, fov);
      const tMid = project(0, 38, 0, w, h, cosY, sinY, cosP, sinP, fov);
      const tTop = project(0, 92, 0, w, h, cosY, sinY, cosP, sinP, fov);
      if (tBase && tMid && tTop) {
        const wBase = Math.max(10, 30 * tBase.scale);
        const wMid = Math.max(8, 22 * tMid.scale);
        const wTop = Math.max(7, 17 * tTop.scale);
        const tGrad = g.createLinearGradient(tBase.sx - wBase, tBase.sy, tBase.sx + wBase, tBase.sy);
        tGrad.addColorStop(0, "#3d2520");
        tGrad.addColorStop(0.42, "#875c42");
        tGrad.addColorStop(0.75, "#5e3c2f");
        tGrad.addColorStop(1, "#2b1919");
        g.beginPath();
        g.moveTo(tBase.sx - wBase, tBase.sy);
        g.quadraticCurveTo(tMid.sx - wMid, tMid.sy, tTop.sx - wTop, tTop.sy);
        g.lineTo(tTop.sx + wTop, tTop.sy);
        g.quadraticCurveTo(tMid.sx + wMid, tMid.sy, tBase.sx + wBase, tBase.sy);
        g.closePath();
        g.fillStyle = tGrad;
        g.fill();
        if (lineageSet) {
          g.beginPath();
          g.moveTo(tBase.sx, tBase.sy);
          g.lineTo(tTop.sx, tTop.sy);
          g.strokeStyle = "rgba(246, 204, 54, 0.85)";
          g.lineWidth = Math.max(2.5, 5 * tMid.scale);
          g.stroke();
        }
      }
      // Painterly canopy foliage clouds (z-sorted)
      const folProj = [];
      for (const f of oakFoliage) {
        const pr = project(f.x, f.y, f.z, w, h, cosY, sinY, cosP, sinP, fov);
        if (pr) folProj.push({ f, pr });
      }
      folProj.sort((a, b) => b.pr.depth - a.pr.depth);
      for (const { f, pr } of folProj) {
        const rad = Math.max(10, f.rad * pr.scale);
        g.save();
        g.globalAlpha = lineageSet ? (lineageSet.has(f.sosa) ? 0.34 : 0.06) : 0.18;
        const fg = g.createRadialGradient(pr.sx, pr.sy, 2, pr.sx, pr.sy, rad);
        fg.addColorStop(0, f.color);
        fg.addColorStop(1, "rgba(25, 16, 22, 0)");
        g.fillStyle = fg;
        g.beginPath();
        g.arc(pr.sx, pr.sy, rad, 0, Math.PI * 2);
        g.fill();
        g.restore();
      }
    } else {
      // Concentric Amphitheater Generation Rings + Era Labels (G2 -> G13)
      const spanRad = (305 * Math.PI) / 180;
      for (let gen = 2; gen <= 13; gen++) {
        const r = GEN_RADII[gen];
        const y = GEN_Y[gen];
        g.beginPath();
        let started = false;
        for (let i = 0; i <= 64; i++) {
          const a = -spanRad / 2 + (i / 64) * spanRad;
          const pr = project(Math.sin(a) * r, y, -Math.cos(a) * r, w, h, cosY, sinY, cosP, sinP, fov);
          if (!pr) { started = false; continue; }
          if (!started) { g.moveTo(pr.sx, pr.sy); started = true; }
          else g.lineTo(pr.sx, pr.sy);
        }
        g.strokeStyle = gen <= 4 ? "rgba(246, 204, 54, 0.28)" : "rgba(246, 204, 54, 0.13)";
        g.lineWidth = gen <= 4 ? 1.25 : 0.9;
        g.stroke();

        const lblA = -spanRad / 2 - 0.05;
        const lp = project(Math.sin(lblA) * r, y, -Math.cos(lblA) * r, w, h, cosY, sinY, cosP, sinP, fov);
        if (lp && lp.scale > 0.26) {
          g.font = `600 ${Math.max(9, Math.min(12, Math.round(11 * lp.scale * 1.35)))}px Inter, sans-serif`;
          g.fillStyle = "rgba(246, 204, 54, 0.72)";
          g.textAlign = "right";
          g.fillText(GEN_ERA[gen], lp.sx - 6, lp.sy + 3);
        }
      }
      // Central golden glow pedestal under Marie (Sosa 1)
      const cp = project(0, -10, 0, w, h, cosY, sinY, cosP, sinP, fov);
      if (cp) {
        const gr = g.createRadialGradient(cp.sx, cp.sy, 2, cp.sx, cp.sy, 76 * cp.scale);
        gr.addColorStop(0, "rgba(246, 204, 54, 0.48)");
        gr.addColorStop(1, "rgba(246, 204, 54, 0)");
        g.fillStyle = gr;
        g.beginPath();
        g.arc(cp.sx, cp.sy, 76 * cp.scale, 0, Math.PI * 2);
        g.fill();
      }
    }

    // 3. 3D Connecting Arcs / Oak Branches
    for (const e of edges3d) {
      const inLin = lineageSet ? (lineageSet.has(e.from.sosa) && lineageSet.has(e.to.sosa)) : false;
      const p0 = project(e.from.x, e.from.y, e.from.z, w, h, cosY, sinY, cosP, sinP, fov);
      const p2 = project(e.to.x, e.to.y, e.to.z, w, h, cosY, sinY, cosP, sinP, fov);
      if (!p0 || !p2) continue;
      const midX = mode3d === "oak" ? (e.from.x * 0.62 + e.to.x * 0.38) : (e.from.x + e.to.x) / 2;
      const midY = mode3d === "oak" ? (e.from.y * 0.35 + e.to.y * 0.65 + 16) : ((e.from.y + e.to.y) / 2 + 18);
      const midZ = mode3d === "oak" ? (e.from.z * 0.62 + e.to.z * 0.38) : (e.from.z + e.to.z) / 2;
      const p1 = project(midX, midY, midZ, w, h, cosY, sinY, cosP, sinP, fov);
      if (!p1) continue;

      g.beginPath();
      g.moveTo(p0.sx, p0.sy);
      g.quadraticCurveTo(p1.sx, p1.sy, p2.sx, p2.sy);
      g.lineCap = "round";

      if (mode3d === "oak") {
        const woodW = [0, 14, 9.5, 6.2, 4.0, 2.5, 1.6, 1.1];
        const bw = (woodW[e.from.gen] || 1.1) * p0.scale;
        if (inLin) {
          g.strokeStyle = "#f6cc36";
          g.lineWidth = Math.max(2.6, bw * 1.15);
          g.globalAlpha = 1;
        } else {
          g.strokeStyle = e.from.gen <= 3 ? "#9b6d52" : "#7a5443";
          g.globalAlpha = lineageSet ? 0.16 : 0.78;
          g.lineWidth = Math.max(0.9, bw);
        }
      } else {
        if (inLin) {
          g.strokeStyle = "#f6cc36";
          g.lineWidth = 2.6;
          g.globalAlpha = 1;
        } else {
          g.strokeStyle = e.color;
          g.globalAlpha = lineageSet ? 0.12 : 0.42;
          g.lineWidth = e.from.gen <= 3 ? 1.6 : 1.0;
        }
      }
      if (e.isImplexe) g.setLineDash([4, 4]);
      g.stroke();
      g.setLineDash([]);
      g.globalAlpha = 1;
    }

    // 4. Project & Z-sort 3D Ancestor Cards & Medallions (far -> near)
    const projected = [];
    for (const n of nodes3d) {
      const pr = project(n.x, n.y, n.z, w, h, cosY, sinY, cosP, sinP, fov);
      if (pr) projected.push({ n, pr });
    }
    projected.sort((a, b) => b.pr.depth - a.pr.depth);

    lastScreenNodes = [];
    const showProofs = ctxRef && ctxRef.showProofs;

    for (const { n, pr } of projected) {
      const p = n.person;
      const isHov = hoveredSosa === n.sosa;
      const inLin = lineageSet ? lineageSet.has(n.sosa) : false;
      const alpha = lineageSet ? (inLin ? 1 : 0.22) : (showProofs && !n.proven && n.sosa > 3 ? 0.56 : 1);
      const showCard = isHov || inLin || n.gen <= 3 || pr.scale > 0.72;

      g.save();
      g.globalAlpha = alpha;

      if (showCard) {
        const cw = Math.max(96, Math.min(188, 164 * pr.scale * (n.sosa === 1 ? 1.18 : 1)));
        const ch = Math.max(36, Math.min(62, 52 * pr.scale * (n.sosa === 1 ? 1.15 : 1)));
        const rx = pr.sx - cw / 2;
        const ry = pr.sy - ch / 2;

        if (isHov || n.sosa === 1 || inLin) {
          g.shadowColor = "rgba(246, 204, 54, 0.65)";
          g.shadowBlur = isHov ? 20 : 12;
        }

        // Original crisp parchment card (exact colors & font sizes from classic app)
        const pal = n.pal || BRANCH_3D.root;
        drawRoundedRect(g, rx, ry, cw, ch, 7);
        g.fillStyle = n.sosa === 1 ? "#FFF9EB" : pal.card;
        g.fill();
        g.shadowBlur = 0;

        g.lineWidth = isHov || n.sosa === 1 ? 2.2 : 1.2;
        g.strokeStyle = isHov || inLin || n.sosa === 1 ? "#E5B968" : pal.main;
        g.stroke();

        // Left lineage color bar
        g.fillStyle = pal.main;
        drawRoundedRect(g, rx, ry, 4.5, ch, 3);
        g.fill();

        // Exact classic typography inside 3D card
        g.textAlign = "left";
        const padL = rx + 10;
        const nameFs = Math.max(9.5, Math.min(13.5, Math.round(cw * 0.082)));
        const subFs = Math.max(8, Math.min(10.5, Math.round(cw * 0.063)));

        g.font = `700 ${nameFs}px Georgia, serif`;
        g.fillStyle = "#292018";
        const maxChars = Math.max(12, Math.floor((cw - 18) / (nameFs * 0.56)));
        const label = p.name.length > maxChars ? p.name.slice(0, maxChars - 1) + "…" : p.name;
        g.fillText(label, padL, ry + ch * 0.44);

        g.font = `500 ${subFs}px -apple-system, sans-serif`;
        g.fillStyle = "#6E5D4B";
        const years = p.birthYear ? `${p.birthYear}${p.deathYear ? "–" + p.deathYear : ""}` : `Sosa ${p.sosa}`;
        g.fillText(`Sosa ${p.sosa} · ${years}${n.proven ? " · ✓" : ""}`, padL, ry + ch * 0.78);

        lastScreenNodes.push({ n, x1: rx, y1: ry, x2: rx + cw, y2: ry + ch });
      } else {
        const rad = Math.max(4.5, Math.min(11, 9.5 * pr.scale));
        g.shadowColor = n.color;
        g.shadowBlur = 10;
        g.fillStyle = n.color;
        g.beginPath();
        g.arc(pr.sx, pr.sy, rad, 0, Math.PI * 2);
        g.fill();
        g.shadowBlur = 0;
        g.lineWidth = n.proven ? 1.7 : 1.1;
        g.strokeStyle = n.proven ? "#f6cc36" : "#f5eef2";
        g.stroke();

        lastScreenNodes.push({ n, x1: pr.sx - rad - 5, y1: pr.sy - rad - 5, x2: pr.sx + rad + 5, y2: pr.sy + rad + 5 });
      }
      g.restore();
    }

    rafId = requestAnimationFrame(renderFrame);
  }

  function bindOnce() {
    if (boundEvents) return;
    boundEvents = true;
    const canvas = document.getElementById("canvas3d");
    let sx = 0, sy = 0, moved = false;

    canvas.addEventListener("pointerdown", e => {
      window._drag3dActive = true;
      moved = false;
      sx = e.clientX; sy = e.clientY;
      autoRotate = false;
      document.getElementById("btn3dRotate").classList.remove("active");
      canvas.classList.add("dragging");
    });
    window.addEventListener("pointermove", e => {
      if (window._drag3dActive) {
        const dx = e.clientX - sx, dy = e.clientY - sy;
        if (Math.hypot(dx, dy) > 4) moved = true;
        sx = e.clientX; sy = e.clientY;
        cam.targetYaw += dx * 0.0065;
        cam.targetPitch = Math.max(-0.22, Math.min(1.42, cam.targetPitch + dy * 0.0055));
        return;
      }
      if (!running) return;
      const r = canvas.getBoundingClientRect();
      const mx = e.clientX - r.left, my = e.clientY - r.top;
      let hit = null;
      for (let i = lastScreenNodes.length - 1; i >= 0; i--) {
        const b = lastScreenNodes[i];
        if (mx >= b.x1 && mx <= b.x2 && my >= b.y1 && my <= b.y2) {
          hit = b.n.sosa;
          break;
        }
      }
      hoveredSosa = hit;
      canvas.style.cursor = hit ? "pointer" : "grab";
    });
    window.addEventListener("pointerup", () => {
      window._drag3dActive = false;
      canvas.classList.remove("dragging");
    });
    canvas.addEventListener("click", () => {
      if (!moved && hoveredSosa && ctxRef) {
        ctxRef.openPersonDrawer(hoveredSosa);
      }
    });
    canvas.addEventListener("wheel", e => {
      e.preventDefault();
      const factor = Math.max(0.90, Math.min(1.11, Math.exp(e.deltaY * 0.0022)));
      cam.targetDist = Math.max(320, Math.min(2500, cam.targetDist * factor));
    }, { passive: false });

    document.querySelectorAll("[data-3d-mode]").forEach(btn => {
      btn.addEventListener("click", () => {
        mode3d = btn.dataset["3dMode"];
        document.querySelectorAll("[data-3d-mode]").forEach(b => b.classList.toggle("active", b === btn));
        buildGraph();
      });
    });
    document.getElementById("btn3dRotate").addEventListener("click", e => {
      autoRotate = !autoRotate;
      e.currentTarget.classList.toggle("active", autoRotate);
    });
    document.querySelectorAll("[data-3d-cam]").forEach(btn => {
      btn.addEventListener("click", () => {
        const p = btn.dataset["3dCam"];
        if (p === "overview") { cam.targetYaw = 0; cam.targetPitch = 0.42; cam.targetDist = 1220; cam.targetLookX = 0; cam.targetLookY = 200; cam.targetLookZ = -120; }
        if (p === "top")      { cam.targetPitch = 1.38; cam.targetDist = 1520; cam.targetLookX = 0; cam.targetLookY = 180; cam.targetLookZ = -120; }
        if (p === "marie")    { cam.targetYaw = 0; cam.targetPitch = 0.14; cam.targetDist = 480; cam.targetLookX = 0; cam.targetLookY = 70; cam.targetLookZ = 0; }
      });
    });
  }

  function start(ctx) {
    ctxRef = ctx;
    bindOnce();
    buildGraph();
    if (!running) {
      running = true;
      rafId = requestAnimationFrame(renderFrame);
    }
  }

  function stop() {
    running = false;
    hoveredSosa = null;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  return { start, stop };
})();
