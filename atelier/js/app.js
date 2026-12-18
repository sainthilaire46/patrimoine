(function () {
  "use strict";

  const Catalog = window.CapitoleCatalog;
  const Storage = window.CapitoleStorage;

  let state = Storage.load();
  let ui = {
    semester: "S2",
    view: "dashboard", // dashboard | fiches | qcm | flashcards | cas | repertoire
    subjectFilter: "all",
    statusFilter: "all",
    searchQuery: "",
    activeFicheId: null,
    // QCM session state
    qcmSession: null,
    // Flashcard session state
    fcQueue: [],
    fcIndex: 0,
    fcFlipped: false,
    fcOnlyDue: true,
    // Pomodoro state
    pomoSeconds: 25 * 60,
    pomoRunning: false,
    pomoIsBreak: false,
    pomoInterval: null
  };

  // --- Helpers ---
  function esc(str) {
    if (str == null) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function showToast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.add("hidden"), 2800);
  }

  function getAllFiches() {
    const map = new Map();
    Catalog.BASE_FICHES.forEach((f) => {
      if (!state.hiddenFiches.includes(f.id)) map.set(f.id, f);
    });
    state.customFiches.forEach((f) => {
      map.set(f.id, Object.assign({ isCustom: true }, f));
    });
    return Array.from(map.values());
  }

  function getSemesterFiches(sem) {
    return getAllFiches().filter((f) => f.semester === sem);
  }

  function getSemesterSubjects(sem) {
    return Catalog.SUBJECTS.filter((s) => s.semester === sem);
  }

  function getSemesterQCM(sem) {
    return Catalog.BASE_QCM.filter((q) => q.semester === sem);
  }

  function getSemesterFlashcards(sem) {
    return Catalog.BASE_FLASHCARDS.filter((c) => c.semester === sem);
  }

  function getSemesterCas(sem) {
    return Catalog.BASE_CAS.filter((c) => c.semester === sem);
  }

  function getSemesterRepertoire(sem) {
    return Catalog.BASE_REPERTOIRE.filter((r) => r.semester === sem);
  }

  function getFicheStatus(id) {
    return state.ficheStatus[id] || "todo";
  }

  function statusLabel(status) {
    if (status === "mastered") return { text: "✓ Maîtrisée", cls: "status-mastered" };
    if (status === "review") return { text: "↻ À revoir", cls: "status-review" };
    return { text: "○ À étudier", cls: "status-todo" };
  }

  function daysUntilExam() {
    if (!state.profile.examDate) return null;
    const target = new Date(state.profile.examDate + "T09:00:00");
    const now = new Date();
    const diff = Math.ceil((target - now) / (1000 * 60 * 60 * 24));
    return diff;
  }

  // --- Theme ---
  function applyTheme() {
    document.documentElement.setAttribute("data-theme", state.theme || "light");
    const btn = document.getElementById("btn-theme-toggle");
    if (btn) btn.textContent = state.theme === "dark" ? "☀️" : "🌙";
  }

  // --- Sidebar & Badges ---
  function renderSidebar() {
    const semFiches = getSemesterFiches(ui.semester);
    const semQcm = getSemesterQCM(ui.semester);
    const semCards = getSemesterFlashcards(ui.semester);
    const dueCards = semCards.filter((c) => Storage.isCardDue(state, c.id));
    const semCas = getSemesterCas(ui.semester);

    document.getElementById("badge-fiches").textContent = semFiches.length;
    document.getElementById("badge-qcm").textContent = semQcm.length;
    document.getElementById("badge-due").textContent = dueCards.length;
    document.getElementById("badge-cas").textContent = semCas.length;
    document.getElementById("sidebar-sem-label").textContent = ui.semester;

    document.querySelectorAll(".sem-btn").forEach((b) => {
      const active = b.dataset.semester === ui.semester;
      b.classList.toggle("active", active);
      b.setAttribute("aria-selected", active ? "true" : "false");
    });

    document.querySelectorAll(".nav-item").forEach((b) => {
      b.classList.toggle("active", b.dataset.view === ui.view);
    });

    const subjects = getSemesterSubjects(ui.semester);
    const container = document.getElementById("sidebar-subjects");
    container.innerHTML = subjects
      .map((s) => {
        const count = semFiches.filter((f) => f.subject === s.id).length;
        return `
          <button class="subject-nav-btn" data-subject-jump="${esc(s.id)}">
            <span class="subject-dot" style="background:${esc(s.color)}"></span>
            <span>${esc(s.name)}</span>
            <span class="subject-nav-count">${count}</span>
          </button>
        `;
      })
      .join("");

    container.querySelectorAll("[data-subject-jump]").forEach((btn) => {
      btn.addEventListener("click", () => {
        ui.view = "fiches";
        ui.subjectFilter = btn.dataset.subjectJump;
        ui.activeFicheId = null;
        closeMobileSidebar();
        render();
      });
    });
  }

  function closeMobileSidebar() {
    document.getElementById("sidebar").classList.remove("open");
  }

  // --- Main Render Dispatcher ---
  function render() {
    renderSidebar();
    const main = document.getElementById("main-content");

    if (ui.searchQuery.trim().length >= 2) {
      renderSearchResults(main);
      return;
    }

    switch (ui.view) {
      case "dashboard":
        renderDashboard(main);
        break;
      case "fiches":
        if (ui.activeFicheId) renderFicheReader(main, ui.activeFicheId);
        else renderFichesList(main);
        break;
      case "qcm":
        renderQCM(main);
        break;
      case "flashcards":
        renderFlashcards(main);
        break;
      case "cas":
        renderCasPratiques(main);
        break;
      case "repertoire":
        renderRepertoire(main);
        break;
      default:
        renderDashboard(main);
    }
  }

  // --- VIEW 1: DASHBOARD ---
  function renderDashboard(main) {
    const semFiches = getSemesterFiches(ui.semester);
    const masteredCount = semFiches.filter((f) => getFicheStatus(f.id) === "mastered").length;
    const pctFiches = semFiches.length ? Math.round((masteredCount / semFiches.length) * 100) : 0;

    const semCards = getSemesterFlashcards(ui.semester);
    const dueCards = semCards.filter((c) => Storage.isCardDue(state, c.id)).length;

    const qcmAcc = state.qcmStats.totalAnswered
      ? Math.round((state.qcmStats.totalCorrect / state.qcmStats.totalAnswered) * 100)
      : 0;
    const streak = Storage.computeStreak(state);
    const daysLeft = daysUntilExam();

    const studentName = (state.profile.name && state.profile.name.trim()) ? state.profile.name.trim() : "Marie Guillemant";
    const greeting = `Atelier de révision de ${esc(studentName)}`;
    const subjects = getSemesterSubjects(ui.semester);

    main.innerHTML = `
      <section class="hero-banner">
        <div>
          <div class="hero-kicker">${esc(state.profile.track || "Licence 1 Droit · UT Capitole")} · ${esc(ui.semester)}</div>
          <h1 class="hero-title">${greeting}</h1>
          <p class="hero-desc">
            ${ui.semester === "S2"
              ? "Cap sur le Semestre 2 ! Fiches synthétiques, QCM, flashcards à répétition espacée et cas pratiques guidés pour préparer vos TD et partiels."
              : "Espace Semestre 1 prêt à recevoir vos fiches, plans de cours ou révisions ciblées. Cliquez sur « + Nouvelle fiche » pour l'enrichir."}
          </p>
        </div>
        <div class="hero-actions">
          <div class="countdown-box" id="btn-open-settings" title="Cliquez pour personnaliser votre prénom, parcours et date des partiels">
            <div class="countdown-num">${daysLeft !== null && daysLeft >= 0 ? "J-" + daysLeft : "⚙️"}</div>
            <div class="countdown-label">${daysLeft !== null && daysLeft >= 0 ? "avant les partiels" : "Régler la date"}</div>
          </div>
        </div>
      </section>

      <section class="stats-grid">
        <div class="stat-card">
          <div class="stat-label">Fiches maîtrisées (${ui.semester})</div>
          <div class="stat-value">${masteredCount} / ${semFiches.length}</div>
          <div class="stat-meta">${pctFiches}% du programme coché</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Flashcards à réviser</div>
          <div class="stat-value">${dueCards}</div>
          <div class="stat-meta">Répétition espacée (Leitner)</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Réussite aux QCM</div>
          <div class="stat-value">${state.qcmStats.totalAnswered ? qcmAcc + "%" : "—"}</div>
          <div class="stat-meta">${state.qcmStats.totalAnswered} question(s) répondue(s)</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Série de révision</div>
          <div class="stat-value">${streak} j</div>
          <div class="stat-meta">${streak > 0 ? "Continuez sur cette lancée !" : "Lancez une révision aujourd'hui"}</div>
        </div>
      </section>

      <h2 class="section-heading">
        <span>Matières du ${ui.semester === "S2" ? "Semestre 2" : "Semestre 1"}</span>
        <button class="btn-secondary" id="dash-settings-btn">⚙️ Personnaliser parcours</button>
      </h2>
      <section class="subjects-grid">
        ${subjects
          .map((s) => {
            const list = semFiches.filter((f) => f.subject === s.id);
            const done = list.filter((f) => getFicheStatus(f.id) === "mastered").length;
            const pct = list.length ? Math.round((done / list.length) * 100) : 0;
            return `
              <article class="subject-card" data-open-subject="${esc(s.id)}">
                <div class="subject-card-top">
                  <div class="subject-icon-badge" style="background:${esc(s.color)}">${s.icon}</div>
                  <span class="subject-tag">${esc(s.tag)}</span>
                </div>
                <div>
                  <h3>${esc(s.name)}</h3>
                  <p>${esc(s.subtitle)}</p>
                </div>
                <div class="progress-bar-wrap">
                  <div class="progress-bar-fill" style="width:${pct}%; background:${esc(s.color)}"></div>
                </div>
                <div class="subject-card-footer">
                  <span>${list.length} fiche(s)</span>
                  <span>${done}/${list.length} maîtrisée(s)</span>
                </div>
              </article>
            `;
          })
          .join("")}
      </section>

      <h2 class="section-heading"><span>Modes d'entraînement rapide</span></h2>
      <section class="tools-grid">
        <div class="tool-card" data-go-view="qcm">
          <div class="tool-card-icon">✅</div>
          <h4>Lancer un QCM express</h4>
          <p>Entraînement corrigé ou mode Examen chronométré avec explications juridiques.</p>
        </div>
        <div class="tool-card" data-go-view="flashcards">
          <div class="tool-card-icon">🃏</div>
          <h4>Réviser mes flashcards (${dueCards} dues)</h4>
          <p>Mémorisation active des définitions, articles et grands arrêts par méthode Leitner.</p>
        </div>
        <div class="tool-card" data-go-view="cas">
          <div class="tool-card-icon">⚖️</div>
          <h4>S'entraîner au cas pratique</h4>
          <p>Rédigez votre syllogisme étape par étape puis comparez au corrigé type.</p>
        </div>
      </section>
    `;

    main.querySelectorAll("[data-open-subject]").forEach((card) => {
      card.addEventListener("click", () => {
        ui.view = "fiches";
        ui.subjectFilter = card.dataset.openSubject;
        ui.activeFicheId = null;
        render();
      });
    });

    main.querySelectorAll("[data-go-view]").forEach((card) => {
      card.addEventListener("click", () => {
        ui.view = card.dataset.goView;
        render();
      });
    });

    const openSettings = () => openSettingsModal();
    document.getElementById("btn-open-settings").addEventListener("click", openSettings);
    document.getElementById("dash-settings-btn").addEventListener("click", openSettings);
  }

  // --- VIEW 2: FICHES LIST ---
  function renderFichesList(main) {
    const subjects = getSemesterSubjects(ui.semester);
    let list = getSemesterFiches(ui.semester);
    if (ui.subjectFilter !== "all") {
      list = list.filter((f) => f.subject === ui.subjectFilter);
    }
    if (ui.statusFilter !== "all") {
      list = list.filter((f) => getFicheStatus(f.id) === ui.statusFilter);
    }

    main.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Fiches synthétiques (${ui.semester})</h1>
          <p class="page-subtitle">Cliquez sur une fiche pour l'étudier, ajouter vos notes de cours ou l'imprimer en PDF.</p>
        </div>
        <button class="btn-primary" id="btn-add-fiche-inline">+ Ajouter une fiche</button>
      </div>

      <div class="filter-bar">
        <button class="chip ${ui.subjectFilter === "all" ? "active" : ""}" data-sub="all">Toutes les matières</button>
        ${subjects
          .map(
            (s) =>
              `<button class="chip ${ui.subjectFilter === s.id ? "active" : ""}" data-sub="${esc(s.id)}">${s.icon} ${esc(s.name)}</button>`
          )
          .join("")}
      </div>

      <div class="filter-bar">
        <button class="chip ${ui.statusFilter === "all" ? "active" : ""}" data-st="all">Tous statuts</button>
        <button class="chip ${ui.statusFilter === "todo" ? "active" : ""}" data-st="todo">○ À étudier</button>
        <button class="chip ${ui.statusFilter === "review" ? "active" : ""}" data-st="review">↻ À revoir</button>
        <button class="chip ${ui.statusFilter === "mastered" ? "active" : ""}" data-st="mastered">✓ Maîtrisées</button>
      </div>

      ${
        list.length === 0
          ? `<div class="empty-state">
              <div style="font-size:36px">📚</div>
              <h3>Aucune fiche dans cette sélection</h3>
              <p>Créez votre propre fiche de cours ou changez de filtre.</p>
              <button class="btn-primary" id="btn-empty-new">+ Créer une fiche</button>
            </div>`
          : `<div class="fiches-grid">
              ${list
                .map((f) => {
                  const sub = Catalog.getSubject(f.subject);
                  const st = statusLabel(getFicheStatus(f.id));
                  const hasNotes = !!(state.ficheNotes[f.id] && state.ficheNotes[f.id].trim());
                  return `
                    <article class="fiche-card" data-open-fiche="${esc(f.id)}">
                      <div class="fiche-card-meta">
                        <span class="pill" style="background:${esc(sub.color)}18; color:${esc(sub.color)}">${sub.icon} ${esc(sub.name)}</span>
                        <span class="pill ${st.cls}">${st.text}</span>
                      </div>
                      <h3>${esc(f.title)}</h3>
                      <p>${esc(f.summary)}</p>
                      <div class="fiche-card-foot">
                        <span>${(f.points || []).length} points clés · ${(f.articles || []).length} réf.</span>
                        <span>${hasNotes ? "📝 Notes" : ""}${f.isCustom ? " ✨ Perso" : ""}</span>
                      </div>
                    </article>
                  `;
                })
                .join("")}
            </div>`
      }
    `;

    main.querySelectorAll("[data-sub]").forEach((b) => {
      b.addEventListener("click", () => {
        ui.subjectFilter = b.dataset.sub;
        render();
      });
    });
    main.querySelectorAll("[data-st]").forEach((b) => {
      b.addEventListener("click", () => {
        ui.statusFilter = b.dataset.st;
        render();
      });
    });
    main.querySelectorAll("[data-open-fiche]").forEach((card) => {
      card.addEventListener("click", () => {
        ui.activeFicheId = card.dataset.openFiche;
        Storage.recordStudyDay(state);
        render();
      });
    });

    document.getElementById("btn-add-fiche-inline").addEventListener("click", () => openFicheModal(null));
    const emptyBtn = document.getElementById("btn-empty-new");
    if (emptyBtn) emptyBtn.addEventListener("click", () => openFicheModal(null));
  }

  // --- VIEW 2B: FICHE READER ---
  function renderFicheReader(main, ficheId) {
    const fiche = getAllFiches().find((f) => f.id === ficheId);
    if (!fiche) {
      ui.activeFicheId = null;
      renderFichesList(main);
      return;
    }

    const sub = Catalog.getSubject(fiche.subject);
    const currentStatus = getFicheStatus(fiche.id);
    const savedNote = state.ficheNotes[fiche.id] || "";

    main.innerHTML = `
      <div class="fiche-reader">
        <div class="reader-toolbar">
          <button class="btn-secondary" id="btn-back-fiches">← Retour aux fiches</button>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <select id="reader-status-select" class="btn-secondary" aria-label="Statut de révision">
              <option value="todo" ${currentStatus === "todo" ? "selected" : ""}>○ À étudier</option>
              <option value="review" ${currentStatus === "review" ? "selected" : ""}>↻ À revoir</option>
              <option value="mastered" ${currentStatus === "mastered" ? "selected" : ""}>✓ Maîtrisée</option>
            </select>
            <button class="btn-secondary" id="btn-edit-fiche">✏️ Modifier</button>
            <button class="btn-secondary" id="btn-print-fiche">🖨️ Imprimer / PDF</button>
            ${fiche.isCustom ? `<button class="btn-danger-outline" id="btn-delete-fiche">Supprimer</button>` : ""}
          </div>
        </div>

        <span class="pill" style="background:${esc(sub.color)}18; color:${esc(sub.color)}">${sub.icon} ${esc(sub.name)} · ${esc(fiche.semester)}</span>
        <h1 class="reader-title">${esc(fiche.title)}</h1>

        <div class="reader-summary">
          <strong>L'essentiel :</strong> ${esc(fiche.summary)}
        </div>

        ${
          fiche.points && fiche.points.length
            ? `<div class="reader-section">
                <h3>📌 Points clés du cours</h3>
                <ul class="points-list">
                  ${fiche.points.map((p) => `<li>${esc(p)}</li>`).join("")}
                </ul>
              </div>`
            : ""
        }

        <div class="ref-grid">
          <div class="ref-box">
            <h4>📖 Articles &amp; Textes clés</h4>
            ${
              fiche.articles && fiche.articles.length
                ? `<ul class="ref-list">${fiche.articles.map((a) => `<li>${esc(a)}</li>`).join("")}</ul>`
                : `<p style="font-size:13px; color:var(--text-muted); margin:0;">Aucun article renseigné.</p>`
            }
          </div>
          <div class="ref-box">
            <h4>⚖️ Jurisprudence &amp; Références</h4>
            ${
              fiche.arrets && fiche.arrets.length
                ? `<ul class="ref-list">${fiche.arrets.map((a) => `<li>${esc(a)}</li>`).join("")}</ul>`
                : `<p style="font-size:13px; color:var(--text-muted); margin:0;">Aucun arrêt renseigné.</p>`
            }
          </div>
        </div>

        ${
          fiche.trap
            ? `<div class="trap-box">
                <strong>💡 Piège classique en partiel / Conseil méthode :</strong> ${esc(fiche.trap)}
              </div>`
            : ""
        }

        <div class="notes-box">
          <h3 style="font-family:var(--font-serif); margin:0 0 8px; font-size:17px;">📝 Mes notes personnelles (exemples du prof, TD...)</h3>
          <textarea id="fiche-personal-notes" placeholder="Ajoutez ici les précisions de votre professeur d'amphi, vos questions de TD ou vos moyens mnémotechniques...">${esc(savedNote)}</textarea>
          <div style="display:flex; justify-content:flex-end; margin-top:8px;">
            <button class="btn-primary-sm" id="btn-save-notes">Enregistrer mes notes</button>
          </div>
        </div>
      </div>
    `;

    document.getElementById("btn-back-fiches").addEventListener("click", () => {
      ui.activeFicheId = null;
      render();
    });

    document.getElementById("reader-status-select").addEventListener("change", (e) => {
      state.ficheStatus[fiche.id] = e.target.value;
      Storage.recordStudyDay(state);
      Storage.save(state);
      renderSidebar();
      showToast("Statut de la fiche mis à jour !");
    });

    document.getElementById("btn-print-fiche").addEventListener("click", () => window.print());
    document.getElementById("btn-edit-fiche").addEventListener("click", () => openFicheModal(fiche));

    const delBtn = document.getElementById("btn-delete-fiche");
    if (delBtn) {
      delBtn.addEventListener("click", () => {
        if (confirm("Supprimer cette fiche personnalisée ?")) {
          state.customFiches = state.customFiches.filter((f) => f.id !== fiche.id);
          Storage.save(state);
          ui.activeFicheId = null;
          showToast("Fiche supprimée.");
          render();
        }
      });
    }

    document.getElementById("btn-save-notes").addEventListener("click", () => {
      state.ficheNotes[fiche.id] = document.getElementById("fiche-personal-notes").value;
      Storage.save(state);
      showToast("Notes personnelles sauvegardées ✓");
    });
  }

  // --- VIEW 3: QCM & EXAMEN ---
  function renderQCM(main) {
    if (ui.qcmSession) {
      renderQCMSession(main);
      return;
    }

    const subjects = getSemesterSubjects(ui.semester);
    const allQ = getSemesterQCM(ui.semester);
    const wrongCount = allQ.filter((q) => state.qcmStats.wrongIds.includes(q.id)).length;

    main.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">QCM &amp; Mode Examen (${ui.semester})</h1>
          <p class="page-subtitle">Testez vos connaissances juridiques avec correction argumentée immédiate.</p>
        </div>
      </div>

      <div class="qcm-setup-card">
        <h3 style="font-family:var(--font-serif); margin-top:0;">Configurer votre série</h3>
        <div class="form-row">
          <div class="form-group">
            <label for="qcm-subject-select">Matière</label>
            <select id="qcm-subject-select">
              <option value="all">Toutes les matières (${allQ.length} questions)</option>
              ${subjects
                .map((s) => {
                  const n = allQ.filter((q) => q.subject === s.id).length;
                  return `<option value="${esc(s.id)}">${esc(s.name)} (${n})</option>`;
                })
                .join("")}
              ${wrongCount > 0 ? `<option value="mistakes">🎯 Uniquement mes erreurs précédentes (${wrongCount})</option>` : ""}
            </select>
          </div>
          <div class="form-group">
            <label for="qcm-mode-select">Mode</label>
            <select id="qcm-mode-select">
              <option value="practice">Entraînement (correction immédiate)</option>
              <option value="exam">Examen chronométré (note finale /20)</option>
            </select>
          </div>
        </div>
        <button class="btn-primary" id="btn-start-qcm" ${allQ.length === 0 ? "disabled" : ""}>Démarrer le QCM</button>
        ${allQ.length === 0 ? `<p style="color:var(--text-muted); font-size:13px; margin-top:10px;">Pas encore de QCM pour le ${ui.semester}. Basculez sur le Semestre 2 pour vous entraîner !</p>` : ""}
      </div>
    `;

    const startBtn = document.getElementById("btn-start-qcm");
    if (startBtn) {
      startBtn.addEventListener("click", () => {
        const sub = document.getElementById("qcm-subject-select").value;
        const mode = document.getElementById("qcm-mode-select").value;
        let pool = allQ.slice();
        if (sub === "mistakes") {
          pool = pool.filter((q) => state.qcmStats.wrongIds.includes(q.id));
        } else if (sub !== "all") {
          pool = pool.filter((q) => q.subject === sub);
        }
        if (pool.length === 0) {
          showToast("Aucune question disponible pour ce filtre.");
          return;
        }
        // Shuffle
        pool.sort(() => Math.random() - 0.5);
        ui.qcmSession = {
          mode,
          questions: pool,
          index: 0,
          score: 0,
          answered: false,
          selected: null,
          finished: false,
          startTime: Date.now()
        };
        Storage.recordStudyDay(state);
        render();
      });
    }
  }

  function renderQCMSession(main) {
    const sess = ui.qcmSession;
    if (sess.finished) {
      const total = sess.questions.length;
      const note20 = ((sess.score / total) * 20).toFixed(1);
      const elapsedSec = Math.round((Date.now() - sess.startTime) / 1000);
      main.innerHTML = `
        <div class="qcm-play-card">
          <div class="hero-kicker" style="color:var(--accent)">Résultat de la série</div>
          <h2 class="page-title">${sess.score} / ${total} bonnes réponses (${note20} / 20)</h2>
          <p class="page-subtitle">Temps écoulé : ${Math.floor(elapsedSec / 60)} min ${elapsedSec % 60} s</p>
          <p style="margin:18px 0;">
            ${sess.score / total >= 0.8
              ? "🎉 Excellent travail ! Les notions sont bien assimilées."
              : sess.score / total >= 0.5
              ? "👍 Bonne base ! Revenez sur vos erreurs avec le filtre dédié."
              : "💪 Relisez les fiches correspondantes puis relancez le QCM : c'est en répétant qu'on mémorise !"}
          </p>
          <div style="display:flex; gap:10px;">
            <button class="btn-primary" id="btn-qcm-finish">Nouvelle série</button>
            <button class="btn-secondary" id="btn-qcm-dash">Tableau de bord</button>
          </div>
        </div>
      `;
      document.getElementById("btn-qcm-finish").addEventListener("click", () => {
        ui.qcmSession = null;
        render();
      });
      document.getElementById("btn-qcm-dash").addEventListener("click", () => {
        ui.qcmSession = null;
        ui.view = "dashboard";
        render();
      });
      return;
    }

    const q = sess.questions[sess.index];
    const sub = Catalog.getSubject(q.subject);
    const letters = ["A", "B", "C", "D"];

    main.innerHTML = `
      <div class="qcm-play-card">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:14px;">
          <span class="pill" style="background:${esc(sub.color)}18; color:${esc(sub.color)}">${sub.icon} ${esc(sub.name)}</span>
          <span style="font-size:13px; color:var(--text-muted); font-weight:600;">Question ${sess.index + 1} / ${sess.questions.length}</span>
        </div>

        <h2 style="font-family:var(--font-serif); font-size:21px; margin:0 0 8px;">${esc(q.question)}</h2>

        <div class="qcm-options-list">
          ${q.options
            .map((opt, idx) => {
              let cls = "";
              if (sess.answered) {
                if (idx === q.answer) cls = "correct";
                else if (idx === sess.selected) cls = "wrong";
              }
              return `
                <button class="qcm-option ${cls}" data-opt="${idx}" ${sess.answered ? "disabled" : ""}>
                  <span class="qcm-letter">${letters[idx]}</span>
                  <span>${esc(opt)}</span>
                </button>
              `;
            })
            .join("")}
        </div>

        ${
          sess.answered
            ? `<div class="qcm-explanation">
                <strong>${sess.selected === q.answer ? "✅ Bonne réponse !" : "❌ Mauvaise réponse."}</strong><br>
                ${esc(q.explanation)}
              </div>
              <div style="display:flex; justify-content:space-between; margin-top:18px;">
                <button class="btn-secondary" id="btn-qcm-quit">Quitter</button>
                <button class="btn-primary" id="btn-qcm-next">${sess.index + 1 < sess.questions.length ? "Question suivante →" : "Voir ma note"}</button>
              </div>`
            : `<div style="display:flex; justify-content:flex-start; margin-top:10px;">
                <button class="btn-secondary" id="btn-qcm-quit">Abandonner</button>
              </div>`
        }
      </div>
    `;

    main.querySelectorAll("[data-opt]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (sess.answered) return;
        const chosen = parseInt(btn.dataset.opt, 10);
        sess.selected = chosen;
        sess.answered = true;
        state.qcmStats.totalAnswered++;
        if (chosen === q.answer) {
          sess.score++;
          state.qcmStats.totalCorrect++;
          state.qcmStats.wrongIds = state.qcmStats.wrongIds.filter((id) => id !== q.id);
        } else {
          if (!state.qcmStats.wrongIds.includes(q.id)) {
            state.qcmStats.wrongIds.push(q.id);
          }
        }
        Storage.save(state);
        render();
      });
    });

    const nextBtn = document.getElementById("btn-qcm-next");
    if (nextBtn) {
      nextBtn.addEventListener("click", () => {
        if (sess.index + 1 < sess.questions.length) {
          sess.index++;
          sess.answered = false;
          sess.selected = null;
        } else {
          sess.finished = true;
        }
        render();
      });
    }

    document.getElementById("btn-qcm-quit").addEventListener("click", () => {
      ui.qcmSession = null;
      render();
    });
  }

  // --- VIEW 4: FLASHCARDS (LEITNER) ---
  function renderFlashcards(main) {
    const subjects = getSemesterSubjects(ui.semester);
    let pool = getSemesterFlashcards(ui.semester);
    if (ui.subjectFilter !== "all") {
      pool = pool.filter((c) => c.subject === ui.subjectFilter);
    }
    const duePool = pool.filter((c) => Storage.isCardDue(state, c.id));
    const activePool = ui.fcOnlyDue ? duePool : pool;

    if (ui.fcIndex >= activePool.length) ui.fcIndex = 0;
    const card = activePool[ui.fcIndex];

    main.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Flashcards — Répétition espacée (${ui.semester})</h1>
          <p class="page-subtitle">Cliquez sur la carte pour voir la réponse, puis évaluez votre maîtrise (méthode Leitner).</p>
        </div>
        <button class="btn-secondary" id="btn-fc-mode">
          ${ui.fcOnlyDue ? `Afficher toutes (${pool.length})` : `Afficher seulement les dues (${duePool.length})`}
        </button>
      </div>

      <div class="filter-bar">
        <button class="chip ${ui.subjectFilter === "all" ? "active" : ""}" data-fc-sub="all">Toutes (${getSemesterFlashcards(ui.semester).length})</button>
        ${subjects
          .map((s) => `<button class="chip ${ui.subjectFilter === s.id ? "active" : ""}" data-fc-sub="${esc(s.id)}">${s.icon} ${esc(s.name)}</button>`)
          .join("")}
      </div>

      ${
        !card
          ? `<div class="empty-state">
              <div style="font-size:38px">🎉</div>
              <h3>${pool.length === 0 ? "Aucune flashcard dans cette sélection" : "Toutes vos cartes dues sont révisées !"}</h3>
              <p>${pool.length === 0 ? "Changez de matière ou de semestre." : "Bravo ! Vous pouvez réviser toutes les cartes librement si vous le souhaitez."}</p>
              ${pool.length > 0 ? `<button class="btn-primary" id="btn-fc-show-all">Réviser toutes les cartes (${pool.length})</button>` : ""}
            </div>`
          : (() => {
              const sub = Catalog.getSubject(card.subject);
              const prog = state.flashcardProgress[card.id] || { box: 1 };
              return `
                <div class="flashcard-stage">
                  <div style="display:flex; justify-content:space-between; margin-bottom:10px; font-size:13px; color:var(--text-muted);">
                    <span>${sub.icon} ${esc(sub.name)} · Boîte Leitner ${prog.box}/5</span>
                    <span>Carte ${ui.fcIndex + 1} / ${activePool.length}</span>
                  </div>

                  <div class="flashcard-wrapper" id="fc-card-click">
                    <div class="flashcard-inner ${ui.fcFlipped ? "flipped" : ""}">
                      <div class="flashcard-face">
                        <div class="pill" style="align-self:flex-start; background:${esc(sub.color)}18; color:${esc(sub.color)}">QUESTION</div>
                        <div class="flashcard-q">${esc(card.front)}</div>
                        <div class="flashcard-hint">Cliquez sur la carte pour retourner ↻</div>
                      </div>
                      <div class="flashcard-face flashcard-back">
                        <div class="pill status-mastered" style="align-self:flex-start;">RÉPONSE</div>
                        <div class="flashcard-a">${esc(card.back).replace(/\n/g, "<br>")}</div>
                        <div class="flashcard-hint">Évaluez votre mémorisation ci-dessous</div>
                      </div>
                    </div>
                  </div>

                  <div class="leitner-actions">
                    <button class="leitner-btn hard" data-rate="hard">😕 À revoir (aujourd'hui)</button>
                    <button class="leitner-btn medium" data-rate="medium">🤔 Moyen (1–3 jours)</button>
                    <button class="leitner-btn easy" data-rate="easy">😎 Maîtrisé (3–14 jours)</button>
                  </div>
                </div>
              `;
            })()
      }
    `;

    main.querySelectorAll("[data-fc-sub]").forEach((b) => {
      b.addEventListener("click", () => {
        ui.subjectFilter = b.dataset.fcSub;
        ui.fcIndex = 0;
        ui.fcFlipped = false;
        render();
      });
    });

    document.getElementById("btn-fc-mode").addEventListener("click", () => {
      ui.fcOnlyDue = !ui.fcOnlyDue;
      ui.fcIndex = 0;
      ui.fcFlipped = false;
      render();
    });

    const showAll = document.getElementById("btn-fc-show-all");
    if (showAll) {
      showAll.addEventListener("click", () => {
        ui.fcOnlyDue = false;
        ui.fcIndex = 0;
        ui.fcFlipped = false;
        render();
      });
    }

    const cardEl = document.getElementById("fc-card-click");
    if (cardEl) {
      cardEl.addEventListener("click", () => {
        ui.fcFlipped = !ui.fcFlipped;
        cardEl.querySelector(".flashcard-inner").classList.toggle("flipped", ui.fcFlipped);
      });
    }

    main.querySelectorAll("[data-rate]").forEach((b) => {
      b.addEventListener("click", () => {
        Storage.updateFlashcard(state, card.id, b.dataset.rate);
        ui.fcFlipped = false;
        if (!ui.fcOnlyDue) ui.fcIndex = (ui.fcIndex + 1) % activePool.length;
        else ui.fcIndex = 0;
        render();
      });
    });
  }

  // --- VIEW 5: CAS PRATIQUES GUIDÉS ---
  function renderCasPratiques(main) {
    const list = getSemesterCas(ui.semester);

    main.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Cas pratiques guidés (${ui.semester})</h1>
          <p class="page-subtitle">Entraînez-vous au syllogisme juridique (Problème → Majeure → Mineure → Solution) puis comparez au corrigé type.</p>
        </div>
      </div>

      ${
        list.length === 0
          ? `<div class="empty-state">
              <div style="font-size:36px">⚖️</div>
              <h3>Aucun cas pratique pour le ${ui.semester} pour l'instant</h3>
              <p>Basculez sur le Semestre 2 pour vous entraîner sur les cas pratiques de Droit civil, Droit constitutionnel et Institutions européennes.</p>
            </div>`
          : list
              .map((c) => {
                const sub = Catalog.getSubject(c.subject);
                const draft = state.casDrafts[c.id] || {};
                return `
                  <article class="cas-card" data-cas-id="${esc(c.id)}">
                    <span class="pill" style="background:${esc(sub.color)}18; color:${esc(sub.color)}">${sub.icon} ${esc(sub.name)}</span>
                    <h2 style="font-family:var(--font-serif); margin:10px 0 4px;">${esc(c.title)}</h2>
                    <div class="cas-facts"><strong>Énoncé :</strong> ${esc(c.facts)}</div>

                    <div class="syllogism-step">
                      <label>1. Problème de droit (question juridique abstraite)</label>
                      <textarea data-field="probleme" placeholder="Ex : Un époux peut-il... ?">${esc(draft.probleme || "")}</textarea>
                    </div>
                    <div class="syllogism-step">
                      <label>2. Majeure (règle de droit : articles + jurisprudence)</label>
                      <textarea data-field="majeure" placeholder="Aux termes de l'article...">${esc(draft.majeure || "")}</textarea>
                    </div>
                    <div class="syllogism-step">
                      <label>3. Mineure (application aux faits : « En l'espèce... »)</label>
                      <textarea data-field="mineure" placeholder="En l'espèce, ...">${esc(draft.mineure || "")}</textarea>
                    </div>
                    <div class="syllogism-step">
                      <label>4. Solution (conclusion directe)</label>
                      <textarea data-field="solution" placeholder="Par conséquent, ...">${esc(draft.solution || "")}</textarea>
                    </div>

                    <div style="display:flex; gap:10px; flex-wrap:wrap;">
                      <button class="btn-primary-sm" data-toggle-corrige="${esc(c.id)}">👁️ Afficher / Masquer le corrigé type</button>
                      <button class="btn-secondary" data-save-cas="${esc(c.id)}">💾 Enregistrer mon brouillon</button>
                    </div>

                    <div class="cas-corrige hidden" id="corrige-${esc(c.id)}">
                      <h4 style="margin-top:0; color:var(--success);">✅ Corrigé type (Syllogisme)</h4>
                      <p><strong>Problème de droit :</strong> ${esc(c.corrige.probleme)}</p>
                      <p><strong>Majeure :</strong> ${esc(c.corrige.majeure)}</p>
                      <p><strong>Mineure :</strong> ${esc(c.corrige.mineure)}</p>
                      <p style="margin-bottom:0;"><strong>Solution :</strong> ${esc(c.corrige.solution)}</p>
                    </div>
                  </article>
                `;
              })
              .join("")
      }
    `;

    main.querySelectorAll("[data-toggle-corrige]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const el = document.getElementById("corrige-" + btn.dataset.toggleCorrige);
        el.classList.toggle("hidden");
        Storage.recordStudyDay(state);
      });
    });

    main.querySelectorAll("[data-save-cas]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.saveCas;
        const card = main.querySelector(`[data-cas-id="${id}"]`);
        state.casDrafts[id] = {
          probleme: card.querySelector('[data-field="probleme"]').value,
          majeure: card.querySelector('[data-field="majeure"]').value,
          mineure: card.querySelector('[data-field="mineure"]').value,
          solution: card.querySelector('[data-field="solution"]').value
        };
        Storage.recordStudyDay(state);
        Storage.save(state);
        showToast("Brouillon du cas pratique enregistré ✓");
      });
    });
  }

  // --- VIEW 6: RÉPERTOIRE ARRÊTS & ARTICLES ---
  function renderRepertoire(main) {
    const subjects = getSemesterSubjects(ui.semester);
    let items = getSemesterRepertoire(ui.semester);
    if (ui.subjectFilter !== "all") {
      items = items.filter((r) => r.subject === ui.subjectFilter);
    }

    main.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Répertoire : Grands Arrêts &amp; Articles clés (${ui.semester})</h1>
          <p class="page-subtitle">Les références incontournables à citer dans vos copies de TD et de partiels.</p>
        </div>
      </div>

      <div class="filter-bar">
        <button class="chip ${ui.subjectFilter === "all" ? "active" : ""}" data-rep-sub="all">Toutes les matières</button>
        ${subjects
          .map((s) => `<button class="chip ${ui.subjectFilter === s.id ? "active" : ""}" data-rep-sub="${esc(s.id)}">${s.icon} ${esc(s.name)}</button>`)
          .join("")}
      </div>

      <div class="repertoire-list">
        ${
          items.length === 0
            ? `<div class="empty-state"><h3>Aucune référence pour cette sélection</h3></div>`
            : items
                .map((r) => {
                  const sub = Catalog.getSubject(r.subject);
                  return `
                    <div class="rep-item">
                      <div>
                        <div class="rep-title">${esc(r.ref)}</div>
                        <div class="rep-desc">${esc(r.desc)}</div>
                      </div>
                      <div style="display:flex; gap:6px; flex-shrink:0;">
                        <span class="pill" style="background:var(--gold-soft); color:var(--warning);">${esc(r.type)}</span>
                        <span class="pill" style="background:${esc(sub.color)}18; color:${esc(sub.color)};">${esc(sub.name)}</span>
                      </div>
                    </div>
                  `;
                })
                .join("")
        }
      </div>
    `;

    main.querySelectorAll("[data-rep-sub]").forEach((b) => {
      b.addEventListener("click", () => {
        ui.subjectFilter = b.dataset.repSub;
        render();
      });
    });
  }

  // --- GLOBAL SEARCH ---
  function renderSearchResults(main) {
    const q = ui.searchQuery.trim().toLowerCase();
    const fiches = getAllFiches().filter((f) => {
      const hay = [f.title, f.summary, ...(f.points || []), ...(f.articles || []), ...(f.arrets || []), f.trap || ""]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
    const reps = Catalog.BASE_REPERTOIRE.filter(
      (r) => r.ref.toLowerCase().includes(q) || r.desc.toLowerCase().includes(q)
    );

    main.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Recherche : « ${esc(ui.searchQuery)} »</h1>
          <p class="page-subtitle">${fiches.length} fiche(s) et ${reps.length} référence(s) trouvée(s).</p>
        </div>
        <button class="btn-secondary" id="btn-clear-search">Effacer la recherche</button>
      </div>

      ${
        fiches.length > 0
          ? `<h3 class="section-heading">Fiches correspondantes</h3>
             <div class="fiches-grid" style="margin-bottom:24px;">
               ${fiches
                 .map((f) => {
                   const sub = Catalog.getSubject(f.subject);
                   return `
                     <article class="fiche-card" data-search-fiche="${esc(f.id)}" data-search-sem="${esc(f.semester)}">
                       <div class="fiche-card-meta">
                         <span class="pill" style="background:${esc(sub.color)}18; color:${esc(sub.color)}">${sub.icon} ${esc(sub.name)} (${esc(f.semester)})</span>
                       </div>
                       <h3>${esc(f.title)}</h3>
                       <p>${esc(f.summary)}</p>
                     </article>
                   `;
                 })
                 .join("")}
             </div>`
          : ""
      }

      ${
        reps.length > 0
          ? `<h3 class="section-heading">Arrêts &amp; Articles correspondants</h3>
             <div class="repertoire-list">
               ${reps
                 .map(
                   (r) => `
                     <div class="rep-item">
                       <div>
                         <div class="rep-title">${esc(r.ref)}</div>
                         <div class="rep-desc">${esc(r.desc)}</div>
                       </div>
                       <span class="pill" style="background:var(--gold-soft); color:var(--warning);">${esc(r.type)}</span>
                     </div>`
                 )
                 .join("")}
             </div>`
          : ""
      }

      ${fiches.length === 0 && reps.length === 0 ? `<div class="empty-state"><h3>Aucun résultat pour « ${esc(ui.searchQuery)} »</h3><p>Essayez un autre mot-clé : PACS, 49.3, Costa, QPC, divorce, Portalis...</p></div>` : ""}
    `;

    document.getElementById("btn-clear-search").addEventListener("click", () => {
      ui.searchQuery = "";
      document.getElementById("global-search").value = "";
      render();
    });

    main.querySelectorAll("[data-search-fiche]").forEach((card) => {
      card.addEventListener("click", () => {
        ui.semester = card.dataset.searchSem;
        ui.view = "fiches";
        ui.activeFicheId = card.dataset.searchFiche;
        ui.searchQuery = "";
        document.getElementById("global-search").value = "";
        render();
      });
    });
  }

  // --- MODALS (CREATE/EDIT FICHE & SETTINGS) ---
  function populateSubjectSelect(semester, selectedId) {
    const sel = document.getElementById("fiche-subject");
    const list = getSemesterSubjects(semester);
    sel.innerHTML = list.map((s) => `<option value="${esc(s.id)}">${esc(s.name)} — ${esc(s.subtitle)}</option>`).join("");
    if (selectedId && list.some((s) => s.id === selectedId)) sel.value = selectedId;
  }

  function openFicheModal(fiche) {
    const modal = document.getElementById("modal-fiche");
    const semSelect = document.getElementById("fiche-semester");
    const sem = fiche ? fiche.semester : ui.semester;
    semSelect.value = sem;
    populateSubjectSelect(sem, fiche ? fiche.subject : null);

    document.getElementById("modal-fiche-title").textContent = fiche ? "Modifier la fiche" : "Nouvelle fiche de révision";
    document.getElementById("fiche-edit-id").value = fiche ? fiche.id : "";
    document.getElementById("fiche-title-input").value = fiche ? fiche.title : "";
    document.getElementById("fiche-summary-input").value = fiche ? fiche.summary : "";
    document.getElementById("fiche-points-input").value = fiche ? (fiche.points || []).join("\n") : "";
    document.getElementById("fiche-articles-input").value = fiche ? (fiche.articles || []).join("\n") : "";
    document.getElementById("fiche-arrets-input").value = fiche ? (fiche.arrets || []).join("\n") : "";
    document.getElementById("fiche-trap-input").value = fiche ? fiche.trap || "" : "";

    modal.classList.remove("hidden");
  }

  function closeFicheModal() {
    document.getElementById("modal-fiche").classList.add("hidden");
  }

  function openSettingsModal() {
    document.getElementById("setting-name").value = state.profile.name || "";
    document.getElementById("setting-track").value = state.profile.track || "";
    document.getElementById("setting-exam-date").value = state.profile.examDate || "";
    document.getElementById("modal-settings").classList.remove("hidden");
  }

  function closeSettingsModal() {
    document.getElementById("modal-settings").classList.add("hidden");
  }

  // --- POMODORO ---
  function updatePomodoroDisplay() {
    const m = String(Math.floor(ui.pomoSeconds / 60)).padStart(2, "0");
    const s = String(ui.pomoSeconds % 60).padStart(2, "0");
    document.getElementById("pomo-display").textContent = `${m}:${s}`;
    const dot = document.getElementById("pomo-dot");
    dot.classList.toggle("running", ui.pomoRunning && !ui.pomoIsBreak);
    dot.classList.toggle("break", ui.pomoRunning && ui.pomoIsBreak);
    document.getElementById("pomo-toggle").textContent = ui.pomoRunning ? "⏸" : "▶";
  }

  function togglePomodoro() {
    if (ui.pomoRunning) {
      clearInterval(ui.pomoInterval);
      ui.pomoRunning = false;
    } else {
      ui.pomoRunning = true;
      ui.pomoInterval = setInterval(() => {
        ui.pomoSeconds--;
        if (ui.pomoSeconds <= 0) {
          clearInterval(ui.pomoInterval);
          ui.pomoRunning = false;
          ui.pomoIsBreak = !ui.pomoIsBreak;
          ui.pomoSeconds = ui.pomoIsBreak ? 5 * 60 : 25 * 60;
          showToast(ui.pomoIsBreak ? "☕ Séance terminée ! Pause de 5 minutes." : "⚖️ Pause terminée ! Prête pour 25 minutes ?");
        }
        updatePomodoroDisplay();
      }, 1000);
    }
    updatePomodoroDisplay();
  }

  function resetPomodoro() {
    clearInterval(ui.pomoInterval);
    ui.pomoRunning = false;
    ui.pomoIsBreak = false;
    ui.pomoSeconds = 25 * 60;
    updatePomodoroDisplay();
  }

  // --- EVENT WIRING ---
  function bindEvents() {
    // Semester switcher
    document.querySelectorAll(".sem-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        ui.semester = btn.dataset.semester;
        ui.subjectFilter = "all";
        ui.activeFicheId = null;
        ui.qcmSession = null;
        ui.fcIndex = 0;
        ui.fcFlipped = false;
        render();
      });
    });

    // Main nav
    document.querySelectorAll(".nav-item").forEach((btn) => {
      btn.addEventListener("click", () => {
        ui.view = btn.dataset.view;
        ui.activeFicheId = null;
        ui.subjectFilter = "all";
        ui.searchQuery = "";
        document.getElementById("global-search").value = "";
        closeMobileSidebar();
        render();
      });
    });

    // Search
    document.getElementById("global-search").addEventListener("input", (e) => {
      ui.searchQuery = e.target.value;
      render();
    });

    // Theme toggle
    document.getElementById("btn-theme-toggle").addEventListener("click", () => {
      state.theme = state.theme === "dark" ? "light" : "dark";
      Storage.save(state);
      applyTheme();
    });

    // Mobile sidebar
    document.getElementById("btn-toggle-sidebar").addEventListener("click", () => {
      document.getElementById("sidebar").classList.toggle("open");
    });

    // Pomodoro
    document.getElementById("pomo-toggle").addEventListener("click", togglePomodoro);
    document.getElementById("pomo-reset").addEventListener("click", resetPomodoro);

    // New fiche button & modal
    document.getElementById("btn-new-fiche").addEventListener("click", () => openFicheModal(null));
    document.getElementById("modal-fiche-close").addEventListener("click", closeFicheModal);
    document.getElementById("modal-fiche-cancel").addEventListener("click", closeFicheModal);
    document.getElementById("fiche-semester").addEventListener("change", (e) => {
      populateSubjectSelect(e.target.value, null);
    });

    document.getElementById("form-fiche").addEventListener("submit", (e) => {
      e.preventDefault();
      const editId = document.getElementById("fiche-edit-id").value;
      const lines = (id) =>
        document
          .getElementById(id)
          .value.split("\n")
          .map((s) => s.trim())
          .filter(Boolean);

      const ficheObj = {
        id: editId || "custom-" + Date.now(),
        semester: document.getElementById("fiche-semester").value,
        subject: document.getElementById("fiche-subject").value,
        title: document.getElementById("fiche-title-input").value.trim(),
        summary: document.getElementById("fiche-summary-input").value.trim(),
        points: lines("fiche-points-input"),
        articles: lines("fiche-articles-input"),
        arrets: lines("fiche-arrets-input"),
        trap: document.getElementById("fiche-trap-input").value.trim(),
        isCustom: true
      };

      const existingIdx = state.customFiches.findIndex((f) => f.id === ficheObj.id);
      if (existingIdx >= 0) state.customFiches[existingIdx] = ficheObj;
      else state.customFiches.push(ficheObj);

      Storage.save(state);
      closeFicheModal();
      ui.semester = ficheObj.semester;
      ui.view = "fiches";
      ui.activeFicheId = ficheObj.id;
      showToast("Fiche enregistrée ✓");
      render();
    });

    // Settings modal
    document.getElementById("modal-settings-close").addEventListener("click", closeSettingsModal);
    document.getElementById("modal-settings-cancel").addEventListener("click", closeSettingsModal);
    document.getElementById("form-settings").addEventListener("submit", (e) => {
      e.preventDefault();
      state.profile.name = document.getElementById("setting-name").value.trim();
      state.profile.track = document.getElementById("setting-track").value.trim() || "Licence 1 Droit · UT Capitole";
      state.profile.examDate = document.getElementById("setting-exam-date").value;
      Storage.save(state);
      closeSettingsModal();
      showToast("Profil mis à jour ✓");
      render();
    });

    // Export / Import JSON
    document.getElementById("btn-export-data").addEventListener("click", () => {
      Storage.exportJSON(state);
      showToast("Sauvegarde JSON téléchargée ✓");
    });

    const importInput = document.getElementById("import-file-input");
    document.getElementById("btn-import-data").addEventListener("click", () => importInput.click());
    importInput.addEventListener("change", (e) => {
      const file = e.target.files[0];
      if (!file) return;
      Storage.importJSON(
        file,
        (newState) => {
          state = newState;
          applyTheme();
          render();
          showToast("Sauvegarde importée avec succès ✓");
        },
        () => showToast("Erreur : fichier de sauvegarde invalide.")
      );
      importInput.value = "";
    });
  }

  // --- INIT ---
  applyTheme();
  updatePomodoroDisplay();
  bindEvents();
  render();
})();
