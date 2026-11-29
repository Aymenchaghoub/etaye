// The review uses prepared responses and keeps draft input in this document only.
const query = new URLSearchParams(location.search);
const titles = Object.assign({}, ...Object.values(storyStates));
const requested = query.get('state');
const state = Object.hasOwn(titles, requested) ? requested : 'staff-eligible';
const theme = query.get('theme') === 'sombre' ? 'sombre' : 'clair';
const portal = state.startsWith('portal-');
const scheduler = !portal && (query.get('staff') === 'scheduler' || state === 'staff-scheduler' || state === 'staff-i12-open');
const audience = portal ? 'portal' : 'staff';
const assets = '../../../../design/offline-reference/site';
const previous = '../2026-11-28-story-4-2-specimens/specimen.html';
const root = document.querySelector('#specimen');

const practice = 'Cabinet des Tilleuls';
const practitioner = 'Dr Nora Lefebvre';
const patient = 'Claire Martin';
const longPatient = 'Apolline-Marie Dupré de La Roche Saint-André';
const staffRole = scheduler ? 'Planification · Mila Dubois' : 'Praticienne · ' + practitioner;
const date = 'Mardi 1er décembre 2026';
const interval = '10 h 30 – 11 h 00';
const zone = 'Europe/Paris';
const bookingReason = 'Rendez-vous de suivi';
const reviewReason = 'Indisponibilité le jour du rendez-vous.';
const longReason = ('Un changement d’horaire rend le déplacement au cabinet impossible. ').repeat(11).trim();
const eligible = portal ? 'portal-detail' : scheduler ? 'staff-scheduler' : 'staff-eligible';
const initialVariant = state.includes('-i12-') ? state.split('-i12-')[1] : '';
let pageState = initialVariant ? eligible : state;
let draft = initialVariant === 'too-long' ? 'A'.repeat(1001) :
  initialVariant === 'long' ? longReason : initialVariant && !['open', 'required'].includes(initialVariant) ? reviewReason : '';
let cancellationReason = reviewReason;
let dialog;
let phase = '';
let submitting = false;
let phaseBeforeExit = '';
let returnFocus;
let outcome;

document.documentElement.dataset.theme = theme;
document.title = titles[state] + ' · Étaye';

// Opening a prepared state moves focus for reading without simulating keyboard input.
root.addEventListener('keydown', event => {
  if (['Tab', 'Enter', ' ', 'Escape'].includes(event.key)) root.dataset.keyboardNavigation = '';
}, true);
root.addEventListener('pointerdown', () => { delete root.dataset.keyboardNavigation; }, true);

const staffQuery = scheduler ? '&amp;staff=scheduler' : '';
const pagePath = key => 'specimen.html?state=' + key + '&amp;theme=' + theme + staffQuery;
const oldPath = key => previous + '?state=' + key + '&amp;theme=' + theme + staffQuery;
const themedAssets = path => assets + '/' + path + '?theme=' + theme;

function logo(isPortal = portal) {
  const variant = isPortal ? '-espace-patient' : '';
  const alt = isPortal ? 'Étaye — Espace patient' : 'Étaye';
  const base = assets + '/logos/etaye-logo' + variant;
  return '<img class="etaye-logo-c" src="' + base + '.svg" alt="' + alt + '">' +
    '<img class="etaye-logo-s" src="' + base + '-sombre.svg" alt="' + alt + '">';
}

function control(label, options = {}) {
  const { to, action, variant = 'secondaire', extra = '' } = options;
  const classes = 'etaye-bouton etaye-bouton--' + variant + ' wrap cancel-target' +
    (portal ? ' etaye-bouton--patient' : '');
  return to ? '<a class="' + classes + '" href="' + to + '" ' + extra + '>' + label + '</a>' :
    '<button type="button" class="' + classes + '"' + (action ? ' data-act="' + action + '"' : '') + ' ' + extra + '>' + label + '</button>';
}

const actions = (...controls) => '<div class="spec-actions">' + controls.join('') + '</div>';
const status = name => '<span class="etaye-statut etaye-statut--neutre">' + name + '</span>';
const dateLine = '<time datetime="2026-12-01T10:30:00+01:00">' + date + '</time> · ' + interval + ' · ' + zone;
const heading = (title, details = '') => '<header class="spec-title"><h1 tabindex="-1" id="page-heading">' + title + '</h1>' +
  (details ? '<p class="spec-meta cancel-time">' + details + '</p>' : '') + '</header>';
const facts = rows => '<dl>' + rows.map(([name, value]) => '<div><dt>' + name + '</dt><dd>' + value + '</dd></div>').join('') + '</dl>';
const notice = (title, text, warning = false, controls = '') =>
  '<div class="spec-notice' + (warning ? ' spec-notice--warning' : '') + '" role="status"><strong>' +
  title + '</strong><p>' + text + '</p></div>' + controls;
const loading = label => '<div role="status" class="box"><p>' + label +
  '</p><div class="etaye-squelette" aria-hidden="true"><span></span><span></span><span></span></div></div>';

function shell(content) {
  if (portal) {
    return '<div class="etaye-papp etaye-patient" id="shell"><header class="etaye-ptop">' + logo() +
      '<span class="etaye-ptop__cabinet">' + practice + '<br>' + patient + '</span></header>' +
      '<nav class="etaye-ptabs" aria-label="Espace patient"><a aria-current="page" href="' +
      pagePath('portal-list') + '">Rendez-vous</a></nav><main class="etaye-pmain cancel-detail" id="work-area">' +
      content + '</main><footer class="etaye-ppied"><span>Personnes et données fictives</span></footer></div>';
  }
  const directory = scheduler ? '' : '<a class="etaye-nav__rangee" href="../2026-11-23-story-3-1-specimens/specimens/s07-liste.html?theme=' + theme +
    '"><span class="etaye-icone etaye-icone--18 etaye-icone--patients" aria-hidden="true"></span>Patients</a>';
  return '<div class="etaye-root etaye-app" id="shell"><header class="etaye-top">' +
    '<button type="button" class="etaye-fermer etaye-top__menu" data-act="menu" aria-expanded="false" aria-controls="staff-nav" aria-label="Ouvrir le menu">' +
    '<span class="etaye-icone etaye-icone--18 etaye-icone--menu" aria-hidden="true"></span></button>' +
    '<span class="etaye-top__logo spec-top-logo">' + logo() + '</span>' +
    '<div class="etaye-contexte"><span><span class="etaye-contexte__cabinet">' + practice +
    '</span><span class="etaye-contexte__role">' + staffRole + '</span></span></div>' +
    '<div class="etaye-top__droite spec-top-demo"><span class="etaye-demo">Personnes et données fictives</span></div></header>' +
    '<nav id="staff-nav" class="etaye-nav spec-nav" aria-label="Navigation du cabinet">' +
    '<a class="etaye-nav__rangee" aria-current="page" href="' + oldPath(scheduler ? 'agenda-planification' : 'agenda-jour') +
    '"><span class="etaye-icone etaye-icone--18 etaye-icone--agenda" aria-hidden="true"></span>Agenda</a>' + directory + '</nav>' +
    '<main class="etaye-main" id="work-area"><div class="etaye-page etaye-page--large cancel-detail">' + content + '</div></main></div>';
}

function neutral(expired) {
  const title = expired ? 'Votre session a expiré' : 'Accès aux rendez-vous indisponible';
  const text = expired ? 'Reconnectez-vous pour retrouver votre espace.' :
    'Votre accès a changé. Revenez au choix d’accès.';
  const to = themedAssets(expired ? 'ecrans/S-02/connexion.html' : 'ecrans/S-05/choix.html');
  return '<main class="etaye-auth privacy-page" id="shell"><div class="etaye-auth__corps"><div class="etaye-auth__carte">' +
    logo(false) + heading(title) + '<p>' + text + '</p>' +
    actions(control(expired ? 'Se reconnecter' : 'Revenir au choix d’accès', { to, variant: 'principal' })) + '</div></div></main>';
}

function listItem(when, label, to) {
  const target = to ? '<a class="spec-link cancel-target" href="' + to + '">' + when + '</a>' : when;
  return '<li><div class="etaye-pliste__txt"><strong>' + target + '</strong><small>' +
    practitioner + ' · ' + zone + '</small></div>' + status(label) + '</li>';
}

function portalList(history) {
  const upcoming = history ? '<p>Vous n’avez pas de rendez-vous à venir.</p>' :
    '<ul class="etaye-pliste spec-appointment-list cancel-list">' +
    listItem(date + ' · ' + interval, 'Réservé', pagePath('portal-detail')) + '</ul>';
  const cancelled = history ? listItem(date + ' · ' + interval, 'Annulé', pagePath('portal-history-detail')) : '';
  return '<section class="etaye-pile"><h2>À venir</h2>' + upcoming +
    '</section><section class="etaye-pile"><h2 id="history" tabindex="-1">Historique</h2>' +
    '<ul class="etaye-pliste spec-appointment-list cancel-list">' + cancelled +
    listItem('Jeudi 26 novembre 2026 · 09 h 30 – 10 h 00', 'Terminé', pagePath('portal-completed')) +
    listItem('Lundi 23 novembre 2026 · 10 h 00 – 10 h 30', 'Annulé', '') +
    listItem('Jeudi 19 novembre 2026 · 11 h 00 – 11 h 30', 'Non honoré', pagePath('portal-no-show')) + '</ul></section>';
}

function headingBack(to, label) {
  return actions(control(label, { to, variant: 'discret' }));
}

function details() {
  const confirm = pageState.endsWith('-cancelled');
  const isHistory = pageState.endsWith('-history-detail');
  const cancelled = confirm || isHistory;
  const shortStatus = cancelled ? 'Annulé' : pageState.endsWith('-verify') ? 'État à vérifier' : {
    'staff-arrived': 'Arrivée enregistrée', 'staff-completed': 'Terminé', 'portal-completed': 'Terminé',
    'staff-no-show': 'Non honoré', 'portal-no-show': 'Non honoré',
  }[pageState] ?? 'Réservé';
  const past = pageState.endsWith('-completed') ? 'Jeudi 26 novembre 2026 · 09 h 30 – 10 h 00 · ' + zone :
    pageState.endsWith('-no-show') ? 'Jeudi 19 novembre 2026 · 11 h 00 – 11 h 30 · ' + zone : dateLine;
  const backKey = portal ? (cancelled ? 'portal-history' : 'portal-list') : (cancelled ? 'staff-agenda' : '');
  const back = headingBack(backKey ? pagePath(backKey) : oldPath(scheduler ? 'agenda-planification' : 'agenda-jour'),
    portal ? (cancelled ? 'Voir l’historique' : 'Retour à mes rendez-vous') : 'Retour à l’agenda');
  const title = confirm ? 'Rendez-vous annulé' : portal ? 'Votre rendez-vous' : 'Rendez-vous';
  const rows = portal ? [
    ['Praticienne', practitioner], ['Statut', status(shortStatus)],
  ] : [
    ['Patient', scheduler ? patient : longPatient], ['Praticienne', practitioner], ['Statut', status(shortStatus)],
  ];
  if (!cancelled || !portal) rows.push(['Motif du rendez-vous', bookingReason]);
  if (cancelled && !portal) rows.push(['Motif d’annulation', '<span id="retained-reason"></span>']);
  let feedback = '';
  let controls = '';
  if (confirm) feedback = '<p class="spec-notice" role="status">Votre annulation est confirmée.</p>';
  if (pageState.endsWith('-cutoff')) feedback = notice('Le rendez-vous ne peut plus être annulé en ligne',
    'L’heure de début est atteinte.', true);
  if (pageState === 'staff-arrived') feedback = notice('Arrivée enregistrée', 'Ce rendez-vous est consultable en lecture seule.');
  if (pageState.endsWith('-stale')) feedback = notice('Ce rendez-vous a été modifié', 'Actualisez le détail avant de poursuivre.',
    true, actions(control('Actualiser le rendez-vous', { action: 'refresh-page' })));
  if (pageState === 'staff-partial') feedback = notice('Le détail n’a pas pu être actualisé', 'Le dernier détail chargé est affiché.',
    true, actions(control('Réessayer', { action: 'refresh-page' })));
  if (pageState.endsWith('-verify')) feedback = notice('État du rendez-vous à vérifier', 'L’annulation a pu être enregistrée.',
    true, actions(control('Vérifier l’état du rendez-vous', { action: 'verify-read' })));
  if (pageState === eligible || pageState === 'staff-scheduler' || pageState === 'staff-eligible' || pageState === 'portal-detail') {
    controls = actions(control('Annuler le rendez-vous', { action: 'open', extra: 'id="cancel-trigger"' }));
  }
  return back + heading(title, past) + feedback + '<section class="box"><h2>Détail</h2>' + facts(rows) + '</section>' + controls;
}

function documentContent() {
  if (pageState.endsWith('-expired')) return neutral(true);
  if (pageState.endsWith('-restricted')) return neutral(false);
  if (pageState === 'staff-agenda') {
    return shell(heading('Agenda du cabinet', date + ' · ' + zone) +
      '<section class="box"><h2>Rendez-vous</h2><p>' + interval + ' · ' + practitioner + '</p>' +
      actions(control('Voir le rendez-vous annulé', { to: pagePath('staff-history-detail'), variant: 'discret' })) +
      status('Annulé') + '</section><section class="box"><h2>Créneaux proposés</h2>' +
      '<p>' + interval + ' · ' + practitioner + '</p>' +
      actions(control('Choisir ce créneau', { to: oldPath('resa-initiale'), variant: 'discret' })) + '</section>');
  }
  const subject = portal ? 'Mes rendez-vous' : 'Rendez-vous';
  const retry = portal ? 'portal-list' : eligible;
  const booking = portal ? actions(control('Prendre rendez-vous', { to: oldPath('patient-creneaux'), variant: 'principal' })) : '';
  if (pageState.endsWith('-loading')) return shell(heading(subject) + loading(portal ? 'Chargement de vos rendez-vous…' : 'Chargement du rendez-vous…'));
  if (pageState.endsWith('-error')) return shell(heading(subject) +
    notice(portal ? 'Impossible de charger vos rendez-vous' : 'Impossible de charger le rendez-vous',
      'Réessayez pour afficher les dernières informations.', true, actions(control('Réessayer', { to: pagePath(retry) }))));
  if (pageState.endsWith('-missing')) return shell(heading('Rendez-vous introuvable') +
    '<p class="etaye-vide">Ce rendez-vous est indisponible dans votre accès actuel.</p>' +
    headingBack(portal ? pagePath('portal-list') : oldPath('agenda-jour'), portal ? 'Retour à mes rendez-vous' : 'Retour à l’agenda'));
  if (pageState === 'portal-empty') return shell(heading(subject) + '<p class="etaye-vide">Aucun rendez-vous à afficher.</p>' + booking);
  if (pageState === 'portal-partial') return shell(heading(subject) +
    notice('Impossible de charger les créneaux', 'Vos rendez-vous restent affichés.', true,
      actions(control('Réessayer', { to: oldPath('patient-creneaux') }))) + portalList(false));
  if (pageState === 'portal-list' || pageState === 'portal-history') return shell(heading(subject) + booking + portalList(pageState === 'portal-history'));
  return shell(details());
}

function renderPage(focus = false) {
  root.innerHTML = documentContent();
  const reason = root.querySelector('#retained-reason');
  if (reason) reason.textContent = cancellationReason;
  if (focus) root.querySelector('#page-heading').focus();
}

const feedbackByPhase = {
  pending: ['Annulation en cours…', 'Veuillez patienter pendant l’enregistrement.'],
  stale: ['Le rendez-vous a changé pendant votre saisie', 'Votre motif est conservé. Actualisez le rendez-vous pour vérifier son état actuel.'],
  refreshed: ['Rendez-vous actualisé', 'Il peut encore être annulé. Relisez le récapitulatif et confirmez de nouveau.'],
  cutoff: ['L’heure de début est atteinte', 'Cette demande n’a pas annulé le rendez-vous.'],
  terminal: ['Ce rendez-vous a déjà changé d’état', 'Cette demande n’a pas annulé le rendez-vous. Consultez son état actuel.'],
  limited: ['Trop de demandes', 'Votre motif est conservé. Réessayez dans un instant.'],
  unavailable: ['L’annulation est momentanément indisponible', 'Votre motif est conservé. Réessayez dans un instant.'],
  uncertain: ['Impossible de confirmer le résultat', 'L’annulation a pu être enregistrée. Vérifiez la demande en cours.'],
};

function dialogHeading(title) {
  return '<header class="etaye-dialogue__tete"><h2 id="cancel-title" tabindex="-1">' + title + '</h2></header>';
}

function dialogActions(primary, secondary) {
  return '<div class="etaye-dialogue__pied">' + secondary + primary + '</div>';
}

function formContents() {
  const locked = ['pending', 'stale', 'cutoff', 'terminal', 'uncertain'].includes(phase);
  const invalid = ['required', 'too-long'].includes(phase);
  const invalidText = phase === 'required' ? 'Indiquez un motif d’annulation.' : 'Le motif doit compter 1 000 caractères ou moins.';
  const summary = invalid ? '<div class="cancel-error" id="reason-summary" tabindex="-1" role="alert">' +
    '<strong>Un champ à corriger</strong><a class="spec-link" href="#cancel-reason" data-act="field">Motif d’annulation</a></div>' : '';
  const field = '<div class="etaye-champ"><label class="etaye-champ__libelle" for="cancel-reason">Motif d’annulation (obligatoire)</label>' +
    '<textarea class="etaye-champ__saisie' + (invalid ? ' field-invalid' : '') + '" id="cancel-reason" rows="3" required' +
    (locked ? ' readonly' : '') + (invalid ? ' aria-invalid="true"' : '') +
    ' aria-describedby="reason-hint' + (invalid ? ' reason-error' : '') + '"></textarea>' +
    '<p class="etaye-champ__aide" id="reason-hint">' +
    (portal ? 'Ce motif est destiné au cabinet. ' : 'Ce motif sera visible dans le détail autorisé au cabinet. ') +
    '1 000 caractères maximum.</p>' +
    (invalid ? '<p class="field-error" id="reason-error">' + invalidText + '</p>' : '') + '</div>';
  const appointment = '<div class="cancel-summary">' + (portal ? '' : '<p><strong>' + (scheduler ? patient : longPatient) + '</strong></p>') +
    '<p class="cancel-time">' + dateLine + '</p><p>' + practitioner + '</p></div>';
  return dialogHeading('Annuler ce rendez-vous') +
    '<div class="etaye-dialogue__corps">' + (feedbackByPhase[phase] ? notice(...feedbackByPhase[phase], phase !== 'pending' && phase !== 'refreshed') : '') +
    summary + appointment + field +
    '<p>Une fois confirmée, l’annulation est définitive. Le rendez-vous reste dans l’historique. Le créneau pourra être proposé de nouveau s’il est encore disponible.</p></div>' +
    dialogButtons();
}

function dialogButtons() {
  if (phase === 'pending') return dialogActions(control('Annulation en cours…', { extra: 'aria-disabled="true"' }), '');
  if (phase === 'cutoff' || phase === 'terminal') {
    return dialogActions(control('Voir le rendez-vous', { action: 'refused', variant: 'principal' }), '');
  }
  if (phase === 'uncertain') {
    return dialogActions(control('Vérifier l’annulation', { action: 'verify', variant: 'principal' }),
      control('Quitter', { action: 'leave' }));
  }
  const keep = control('Conserver le rendez-vous', { action: 'leave' });
  if (phase === 'stale') return dialogActions(control('Actualiser le rendez-vous', { action: 'refresh', variant: 'principal' }), keep);
  if (phase === 'limited') return dialogActions(control('Réessayer l’annulation', { extra: 'aria-disabled="true"' }), keep);
  const label = phase === 'unavailable' ? 'Réessayer l’annulation' : 'Annuler le rendez-vous';
  return dialogActions(control(label, { action: 'submit', variant: 'secondaire cancel-destructive' }), keep);
}

function exitContents(uncertain) {
  return dialogHeading(uncertain ? 'Quitter sans résultat confirmé ?' : 'Quitter cette annulation ?') +
    '<div class="etaye-dialogue__corps"><p>' +
    (uncertain ? 'L’annulation a pu être enregistrée. Vérifiez le rendez-vous avant toute nouvelle demande.' :
      'Le motif saisi sera effacé.') + '</p></div>' +
    dialogActions(control(uncertain ? 'Quitter quand même' : 'Effacer la saisie', { action: 'discard', variant: 'secondaire cancel-destructive' }),
      control(uncertain ? 'Rester et vérifier' : 'Continuer la saisie', { action: 'stay', variant: 'principal' }));
}

function showPhase(next) {
  phase = next;
  const mobileHeader = '<div class="mobile-context">' + logo() + '<span>' + practice + '<br>' +
    (portal ? patient : staffRole) + '</span></div>';
  dialog.innerHTML = mobileHeader + (['discard', 'uncertain-exit'].includes(phase) ? exitContents(phase === 'uncertain-exit') : formContents());
  const field = dialog.querySelector('#cancel-reason');
  if (field) field.value = draft;
  (dialog.querySelector('#reason-summary') || dialog.querySelector('#cancel-title')).focus();
  dialog.scrollTop = 0;
}

function openDialog(variant, trigger) {
  returnFocus = trigger;
  outcome = variant === 'uncertain' || variant === 'uncertain-exit' ? 'uncertain' : 'confirmed';
  phaseBeforeExit = variant === 'uncertain-exit' ? 'uncertain' : 'open';
  dialog = document.createElement('dialog');
  dialog.className = 'etaye-root booking-dialog cancel-dialog';
  dialog.dataset.audience = audience;
  dialog.setAttribute('aria-labelledby', 'cancel-title');
  dialog.addEventListener('cancel', event => { event.preventDefault(); leave(); });
  dialog.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      leave();
      return;
    }
    if (event.key !== 'Tab') return;
    const tabbable = Array.from(dialog.querySelectorAll('button, a[href], textarea')).filter(
      element => !element.disabled && element.getAttribute('aria-disabled') !== 'true'
    );
    const first = tabbable[0];
    const last = tabbable.at(-1);
    if (!first) {
      event.preventDefault();
    } else if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog.querySelector('#cancel-title'))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });
  root.append(dialog);
  showPhase(variant);
  dialog.showModal();
  (dialog.querySelector('#reason-summary') || dialog.querySelector('#cancel-title')).focus();
}

function closeDialog(nextPage) {
  draft = '';
  dialog.close();
  dialog.remove();
  dialog = undefined;
  if (nextPage) {
    pageState = nextPage;
    renderPage(true);
  } else {
    (returnFocus || root.querySelector('#cancel-trigger') || root.querySelector('#page-heading')).focus();
  }
}

function leave() {
  if (phase === 'pending') return;
  if (phase === 'cutoff' || phase === 'terminal') {
    closeDialog(phase === 'cutoff' ? audience + '-cutoff' : audience + '-history-detail');
  } else if (phase === 'discard' || phase === 'uncertain-exit') {
    showPhase(phaseBeforeExit);
  } else if (draft.trim() || phase === 'uncertain') {
    phaseBeforeExit = phase;
    showPhase(phase === 'uncertain' ? 'uncertain-exit' : 'discard');
  } else {
    closeDialog();
  }
}

function confirm() {
  if (submitting) return;
  submitting = true;
  showPhase('pending');
  window.setTimeout(() => {
    submitting = false;
    cancellationReason = draft.trim();
    closeDialog(audience + '-cancelled');
  }, 550);
}

root.addEventListener('input', event => {
  if (event.target.id === 'cancel-reason') draft = event.target.value;
});
root.addEventListener('click', event => {
  const target = event.target.closest('[data-act]');
  if (!target) return;
  const action = target.dataset.act;
  if (action === 'menu') {
    const nav = root.querySelector('#staff-nav');
    const open = target.getAttribute('aria-expanded') === 'false';
    nav.dataset.open = String(open);
    target.setAttribute('aria-expanded', String(open));
    target.setAttribute('aria-label', open ? 'Fermer le menu' : 'Ouvrir le menu');
  } else if (action === 'open') {
    openDialog('open', target);
  } else if (action === 'leave') {
    leave();
  } else if (action === 'stay') {
    showPhase(phaseBeforeExit);
  } else if (action === 'discard') {
    const next = phase === 'uncertain-exit' ? audience + '-verify' : phaseBeforeExit === 'stale' ? audience + '-stale' : '';
    closeDialog(next);
  } else if (action === 'field') {
    event.preventDefault();
    dialog.querySelector('#cancel-reason').focus();
  } else if (action === 'refresh') {
    showPhase('refreshed');
  } else if (action === 'refresh-page') {
    pageState = eligible;
    renderPage(true);
  } else if (action === 'refused') {
    closeDialog(phase === 'cutoff' ? audience + '-cutoff' : audience + '-history-detail');
  } else if (action === 'verify-read') {
    pageState = audience + '-history-detail';
    renderPage(true);
  } else if (action === 'verify' && outcome === 'uncertain') {
    confirm();
  } else if (action === 'submit') {
    const count = Array.from(draft.trim()).length;
    if (count === 0 || count > 1000) showPhase(count === 0 ? 'required' : 'too-long');
    else confirm();
  }
});

renderPage();
if (initialVariant) openDialog(initialVariant);
