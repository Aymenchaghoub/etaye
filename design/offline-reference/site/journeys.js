const journeys = [
  {
    "id": "access",
    "title": "Praticienne — entrée et journée",
    "scenario": "Nora Lefebvre, Cabinet des Tilleuls. Les actions simulent uniquement la navigation de conception.",
    "steps": [
      "S-01/accueil",
      "S-02/connexion",
      "S-05/un-seul",
      "S-06/nora"
    ]
  },
  {
    "id": "preparation",
    "title": "Préparation d’une visite",
    "scenario": "Claire Martin ; brief réservé aux professionnels ; source datée et export distinct.",
    "steps": [
      "S-06/nora",
      "S-16/claire",
      "S-17/claire",
      "S-18/brouillon",
      "S-21/revue",
      "I-09/source-src-a-005",
      "S-39/options",
      "P-01/court"
    ]
  },
  {
    "id": "review-publication",
    "title": "Correction, validation puis publication",
    "scenario": "Reconstitution avant 14:20 puis 14:25. Le passage à l’e-mail et au portail change explicitement d’audience ; il ne connecte pas le praticien comme patiente.",
    "steps": [
      "S-21/non-soutenu",
      "I-15/ouvert",
      "I-15/sale",
      "S-21/corrigee",
      "S-22/comparaison",
      "S-23/validation",
      "I-16/ouvert",
      "S-23/valide",
      "I-17/ouvert",
      "S-23/publie",
      "M-05/html",
      "S-29/v2",
      "P-03/court"
    ]
  },
  {
    "id": "replace-withdraw",
    "title": "Remplacement puis retrait",
    "scenario": "Claire Martin ; v1 obsolète, remplacement atomique par v2. Le retrait est une variante postérieure au jeu de données ; aucune date de retrait n’est inventée.",
    "steps": [
      "S-24/perime",
      "I-18/ouvert",
      "I-18/remplacer",
      "I-18/termine",
      "S-24/remplace",
      "S-29/remplacee",
      "I-18/retrait",
      "S-24/retire",
      "M-05/retrait",
      "S-29/retiree"
    ]
  },
  {
    "id": "consultation",
    "title": "Consultation et brouillon de compte rendu",
    "scenario": "Louis Bernard, Dr Sami Rahmani, consultation sans rendez-vous lié. Aucun changement vers le rapport validé de Claire. La fin de consultation est une variante après la sauvegarde ; elle ne valide ni ne publie le rapport.",
    "steps": [
      "S-19/en-cours",
      "I-05/motif",
      "I-05/enregistre",
      "S-20/nouveau",
      "S-20/louis-enregistre",
      "I-19/louis",
      "P-02/incomplet",
      "S-19/louis-terminee"
    ]
  },
  {
    "id": "scheduling",
    "title": "Agenda et conflit de réservation",
    "scenario": "Claire Martin ; relecture du rendez-vous puis déplacement. Le conflit est une branche de simulation, pas une seconde réservation. Aucun patient ne change en cours de parcours.",
    "steps": [
      "S-14/jour",
      "I-10/claire",
      "I-10/conflit-claire",
      "S-16/claire",
      "I-11/claire",
      "M-04/modifie",
      "S-26/deplacer"
    ]
  },
  {
    "id": "patient",
    "title": "Patiente — activation, préparation et publication",
    "scenario": "Claire Martin ; départ historique avant l’activation puis visite du 3 novembre. E-mail, portail et document sont des supports distincts. Aucun contenu interne n’est autorisé par cette navigation de démonstration.",
    "steps": [
      "M-02/html",
      "I-03/ouvert",
      "S-25/accueil",
      "S-27/brouillon",
      "S-27/envoyee",
      "S-26/liste",
      "S-28/liste",
      "S-29/v2",
      "S-29/extrait-src-a-005",
      "S-30/apercu",
      "I-28/ouvert",
      "P-03/court"
    ]
  },
  {
    "id": "administration",
    "title": "Administration sans accès clinique",
    "scenario": "Mila Dubois invite puis gère un membre ; après l’e-mail, passage explicitement au destinataire de l’invitation. Retour à l’administratrice pour les droits et l’audit.",
    "steps": [
      "S-31/equipe",
      "I-01/ouvert",
      "I-01/envoye",
      "M-01/html",
      "S-03/equipe",
      "S-32/membre",
      "I-02/ouvert",
      "S-32/soi-meme",
      "S-34/admin",
      "I-25/admin",
      "S-36/interdit"
    ]
  },
  {
    "id": "failed-task",
    "title": "Échec puis nouvelle demande de tâche",
    "scenario": "Louis Bernard / AI-A-002 ; la relance crée une nouvelle tâche liée, sans emprunter AI-A-001 de Claire. Le service indisponible est une branche alternative ; aucun résultat normal n’est inventé.",
    "steps": [
      "S-06/sami-a",
      "S-40/echec",
      "I-23/ouvert",
      "I-23/relance",
      "S-40/louis-en-file",
      "S-37/ia",
      "P-01/incomplet"
    ]
  },
  {
    "id": "isolation",
    "title": "Session et isolement des cabinets",
    "scenario": "État expiré puis refus non divulguant ; sélection de Sami au Canal et entrée dans son seul contexte Canal. Les états de refus sont des exemples sans accès effectif aux dossiers.",
    "steps": [
      "S-38/expiree",
      "I-22/ouvert",
      "S-36/introuvable",
      "S-05/choix",
      "S-06/jour-vide"
    ]
  }
];
