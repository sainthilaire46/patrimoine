window.CapitoleStorage = (function () {
  const STORAGE_KEY = "capitole_droit_l1_state_v1";

  function defaultState() {
    return {
      theme: "light",
      profile: {
        name: "Marie Guillemant",
        track: "Licence 1 Droit · UT Capitole",
        examDate: "2027-05-10"
      },
      // status per ficheId: "todo" | "review" | "mastered"
      ficheStatus: {},
      // personal notes per ficheId
      ficheNotes: {},
      // user-created or edited fiches
      customFiches: [],
      // deleted base fiche IDs (if any)
      hiddenFiches: [],
      // Leitner spaced repetition per flashcardId: { box: 1..5, nextDue: timestamp }
      flashcardProgress: {},
      // QCM stats: { totalAnswered, totalCorrect, wrongIds: [], history: [] }
      qcmStats: {
        totalAnswered: 0,
        totalCorrect: 0,
        wrongIds: [],
        history: []
      },
      // Cas pratiques user drafts: { [casId]: { probleme, majeure, mineure, solution } }
      casDrafts: {},
      // Activity streak days (YYYY-MM-DD)
      studyDays: []
    };
  }

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      return Object.assign(defaultState(), parsed, {
        profile: Object.assign(defaultState().profile, parsed.profile || {}),
        qcmStats: Object.assign(defaultState().qcmStats, parsed.qcmStats || {})
      });
    } catch (e) {
      console.warn("Erreur de chargement localStorage:", e);
      return defaultState();
    }
  }

  function save(state) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      console.warn("Erreur de sauvegarde localStorage:", e);
    }
  }

  function recordStudyDay(state) {
    const today = new Date().toISOString().slice(0, 10);
    if (!state.studyDays.includes(today)) {
      state.studyDays.push(today);
      save(state);
    }
  }

  function computeStreak(state) {
    if (!state.studyDays || state.studyDays.length === 0) return 0;
    const set = new Set(state.studyDays);
    let streak = 0;
    const d = new Date();
    // If not studied today yet, check starting from yesterday
    if (!set.has(d.toISOString().slice(0, 10))) {
      d.setDate(d.getDate() - 1);
    }
    while (set.has(d.toISOString().slice(0, 10))) {
      streak++;
      d.setDate(d.getDate() - 1);
    }
    return streak;
  }

  // Leitner intervals in days: Box 1 = 0 (today), Box 2 = 1d, Box 3 = 3d, Box 4 = 7d, Box 5 = 14d
  const LEITNER_DAYS = { 1: 0, 2: 1, 3: 3, 4: 7, 5: 14 };

  function updateFlashcard(state, cardId, rating) {
    // rating: "hard" | "medium" | "easy"
    const current = state.flashcardProgress[cardId] || { box: 1, nextDue: 0 };
    let nextBox = current.box;
    if (rating === "hard") nextBox = 1;
    else if (rating === "medium") nextBox = Math.min(3, current.box + 1);
    else if (rating === "easy") nextBox = Math.min(5, current.box + 1);

    const days = LEITNER_DAYS[nextBox] || 0;
    const nextDue = days === 0 ? Date.now() : Date.now() + days * 24 * 60 * 60 * 1000;
    state.flashcardProgress[cardId] = { box: nextBox, nextDue: nextDue };
    recordStudyDay(state);
    save(state);
  }

  function isCardDue(state, cardId) {
    const prog = state.flashcardProgress[cardId];
    if (!prog) return true;
    return Date.now() >= prog.nextDue;
  }

  function exportJSON(state) {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const dateStr = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `capitole-droit-l1-sauvegarde-${dateStr}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function importJSON(file, onSuccess, onError) {
    const reader = new FileReader();
    reader.onload = function () {
      try {
        const parsed = JSON.parse(reader.result);
        if (!parsed || typeof parsed !== "object") throw new Error("Format invalide");
        const merged = Object.assign(defaultState(), parsed);
        save(merged);
        onSuccess(merged);
      } catch (err) {
        onError(err);
      }
    };
    reader.onerror = function () {
      onError(new Error("Impossible de lire le fichier"));
    };
    reader.readAsText(file);
  }

  return {
    load,
    save,
    recordStudyDay,
    computeStreak,
    updateFlashcard,
    isCardDue,
    exportJSON,
    importJSON
  };
})();
