window.CapitoleCatalog = (function () {
  const SUBJECTS = [
    // Semestre 2 (prioritaire)
    {
      id: "civil",
      semester: "S2",
      name: "Droit civil",
      subtitle: "Personnes, Couple & Filiation · Mme Mirabail",
      icon: "👨‍👩‍👧",
      color: "#7B1E3A",
      tag: "Fondamentale · CM/TD"
    },
    {
      id: "constit",
      semester: "S2",
      name: "Droit constitutionnel",
      subtitle: "La Ve République",
      icon: "🏛️",
      color: "#1F4E79",
      tag: "Fondamentale · CM/TD"
    },
    {
      id: "europe",
      semester: "S2",
      name: "Institutions européennes",
      subtitle: "UE & Conseil de l'Europe · Mme Regourd",
      icon: "🇪🇺",
      color: "#2B5B84",
      tag: "Fondamentale · CM"
    },
    {
      id: "histoire",
      semester: "S2",
      name: "Histoire des institutions",
      subtitle: "Ancien Régime & Crise (XVe–XVIIIe s.)",
      icon: "📜",
      color: "#8A5A2B",
      tag: "Fondamentale · CM/TD"
    },
    {
      id: "methodo",
      semester: "S2",
      name: "Méthodologie juridique",
      subtitle: "Cas pratique, Arrêt, Dissert",
      icon: "✍️",
      color: "#2E6F52",
      tag: "Transversal · TD"
    },

    // Semestre 1 (structure prête à enrichir / révisions rattrapages)
    {
      id: "s1-intro-prive",
      semester: "S1",
      name: "Introduction au droit privé",
      subtitle: "Règle de droit, sources, preuve",
      icon: "⚖️",
      color: "#7B1E3A",
      tag: "S1 · Prêt à enrichir"
    },
    {
      id: "s1-constit1",
      semester: "S1",
      name: "Droit constitutionnel 1",
      subtitle: "Théorie de l'État & régimes",
      icon: "🏛️",
      color: "#1F4E79",
      tag: "S1 · Prêt à enrichir"
    },
    {
      id: "s1-hist-droit",
      semester: "S1",
      name: "Introduction historique au droit",
      subtitle: "Sources anciennes & coutumes",
      icon: "📜",
      color: "#8A5A2B",
      tag: "S1 · Prêt à enrichir"
    },
    {
      id: "s1-inst-inter",
      semester: "S1",
      name: "Institutions internationales",
      subtitle: "ONU, États & traités",
      icon: "🌍",
      color: "#2B5B84",
      tag: "S1 · Prêt à enrichir"
    }
  ];

  const dataModules = Object.values(window.CapitoleData || {});
  const BASE_FICHES = dataModules.flatMap((m) => m.fiches || []);
  const BASE_QCM = dataModules.flatMap((m) => m.qcm || []);
  const BASE_FLASHCARDS = dataModules.flatMap((m) => m.flashcards || []);
  const BASE_CAS = dataModules.flatMap((m) => m.casPratiques || []);
  const BASE_REPERTOIRE = dataModules.flatMap((m) => m.repertoire || []);

  function getSubject(id) {
    return SUBJECTS.find((s) => s.id === id) || {
      id: id,
      name: id,
      subtitle: "",
      icon: "📘",
      color: "#7B1E3A",
      semester: "S2"
    };
  }

  return {
    SUBJECTS,
    BASE_FICHES,
    BASE_QCM,
    BASE_FLASHCARDS,
    BASE_CAS,
    BASE_REPERTOIRE,
    getSubject
  };
})();
