// Fixed fictional cases used by the gallery, the mockups and the visual receipts.
const staffStates = {
  'staff-eligible': 'Rendez-vous réservé · nom long',
  'staff-scheduler': 'Détail planificateur · accès limité',
  'staff-cancelled': 'Annulation confirmée · motif visible au cabinet',
  'staff-history-detail': 'Consultation du détail annulé depuis l’agenda',
  'staff-stale': 'Rendez-vous modifié par une autre personne',
  'staff-partial': 'Actualisation en échec · dernier détail conservé',
  'staff-arrived': 'Arrivée enregistrée · lecture seule',
  'staff-completed': 'Rendez-vous terminé · lecture seule',
  'staff-no-show': 'Rendez-vous non honoré · lecture seule',
  'staff-cutoff': 'Limite atteinte · lecture seule',
  'staff-loading': 'Chargement du détail',
  'staff-error': 'Chargement du détail en échec',
  'staff-missing': 'Rendez-vous introuvable',
  'staff-restricted': 'Accès cabinet retiré',
  'staff-expired': 'Session cabinet expirée',
  'staff-agenda': 'Agenda après annulation · rendez-vous et créneau distincts',
};

const portalStates = {
  'portal-list': 'Liste des rendez-vous',
  'portal-detail': 'Détail de mon rendez-vous réservé',
  'portal-cancelled': 'Confirmation de l’annulation',
  'portal-history': 'Historique · rendez-vous annulé dont la date est à venir',
  'portal-history-detail': 'Détail du rendez-vous annulé',
  'portal-stale': 'Mon rendez-vous a changé · actualisation nécessaire',
  'portal-completed': 'Rendez-vous terminé · lecture seule',
  'portal-no-show': 'Rendez-vous non honoré · lecture seule',
  'portal-cutoff': 'Limite atteinte · lecture seule',
  'portal-loading': 'Chargement de mes rendez-vous',
  'portal-error': 'Liste indisponible',
  'portal-partial': 'Créneaux indisponibles · liste conservée',
  'portal-empty': 'Aucun rendez-vous',
  'portal-missing': 'Rendez-vous introuvable',
  'portal-restricted': 'Lien patient retiré',
  'portal-expired': 'Session patient expirée',
};

const dialogStates = {
  open: 'Dialogue ouvert · focus sur le titre',
  long: 'Nom long et motif long',
  required: 'Motif obligatoire',
  'too-long': 'Motif trop long',
  discard: 'Quitter une saisie commencée',
  pending: 'Annulation en cours',
  stale: 'Version modifiée · actualisation nécessaire',
  refreshed: 'Version actualisée · motif conservé',
  cutoff: 'L’heure de début est atteinte',
  terminal: 'Le rendez-vous ne peut plus être annulé',
  limited: 'Trop de demandes · reprise différée',
  unavailable: 'Service indisponible · motif conservé',
  uncertain: 'Réponse perdue · vérifier l’annulation',
  'uncertain-exit': 'Quitter après une réponse perdue',
};

const dialogVariants = audience => Object.fromEntries(
  Object.entries(dialogStates).map(([variant, label]) => [audience + '-i12-' + variant, label])
);

const storyStates = {
  'Détail du rendez-vous · S-16': staffStates,
  'Mes rendez-vous · S-26': portalStates,
  'Annuler un rendez-vous · I-12 · Cabinet': dialogVariants('staff'),
  'Annuler un rendez-vous · I-12 · Patient': dialogVariants('portal'),
};

const riskSample = [
  'staff-eligible', 'staff-i12-open', 'staff-cancelled', 'staff-stale',
  'portal-i12-open', 'portal-i12-required', 'portal-i12-pending',
  'portal-i12-uncertain', 'portal-history',
];
