// Standalone review with fixed, synthetic scenarios and simulated responses.
const query = new URLSearchParams(location.search);
const labels = Object.assign({}, ...Object.values(storyStates));
const requested = query.get('state');
const initial = Object.hasOwn(labels, requested) ? requested : 'booked';
const theme = query.get('theme') === 'sombre' ? 'sombre' : 'clair';
const root = document.querySelector('#specimen');
const archive = '../../../../design/offline-reference/site';
const booking = '../2026-11-28-story-4-2-specimens/specimen.html';
const cancellation = '../2026-11-29-story-4-3-specimens/specimen.html';
const scheduler = ['scheduler', 'restricted', 'arrival-focus'].includes(initial);
const agendaState = initial === 'restricted' ? 'agenda-refus' : scheduler ? 'agenda-planification' : 'agenda-jour';
const agenda = booking + '?state=' + agendaState + '&amp;theme=' + theme;
const patient = initial === 'long' ? 'Apolline-Marie Dupré de La Roche Saint-André' : 'Claire Martin';
const practitioner = 'Dr Nora Lefebvre';
const reason = initial === 'long'
  ? 'Rendez-vous de suivi · horaire convenu avec le cabinet et confirmation de la disponibilité pour le créneau du matin.'
  : 'Rendez-vous de suivi';
const date = '<time datetime="2026-12-03T10:30:00+01:00">Jeudi 3 décembre 2026</time>';
const slot = date + ' · 10 h 30 – 11 h 00 · Europe/Paris';
const neutralStates = ['revoked', 'expired'];
const hiddenDetails = ['loading', 'unavailable', 'missing', 'restricted'];
const bookedStates = [
  'booked', 'long', 'scheduler', 'early', 'arrival-focus', 'arrival-pending', 'complete-direct',
  'completed-direct', 'stale', 'uncertain', 'uncertain-exit', 'verification-pending',
];
const terminalStates = ['completed', 'completed-direct', 'cancelled', 'no-show', 'complete-saved', 'refused', 'verified-later', 'verified-completion'];
const beforeStart = ['early', 'arrived-early', 'too-early'].includes(initial);
const uncertainCompletion = initial === 'uncertain-complete';
let view = uncertainCompletion ? 'uncertain' : initial;
let arrived = !bookedStates.includes(initial) && !terminalStates.includes(initial);
if (['completed', 'complete-saved', 'verified-later', 'verified-completion'].includes(initial)) arrived = true;
let arrivalTime = beforeStart || !bookedStates.includes(initial) ? '10 h 27' : '10 h 42';
let checked = ['discard', 'complete-pending', 'failed', 'limited'].includes(initial);
let returnView = 'complete-open';
let returnDestination = '';

document.documentElement.dataset.theme = theme;
document.title = labels[initial] + ' · Étaye';

function logo() {
  return '<img class="etaye-logo-c" src="' + archive + '/logos/etaye-logo.svg" alt="Étaye">' +
    '<img class="etaye-logo-s" src="' + archive + '/logos/etaye-logo-sombre.svg" alt="Étaye">';
}

function button(label, action, { primary = false, inactive = false, submit = false, id = action } = {}) {
  return '<button class="etaye-bouton etaye-bouton--' + (primary ? 'principal' : 'secondaire') +
    ' wrap" type="' + (submit ? 'submit' : 'button') + '" data-act="' + action + '" id="' + id + '"' +
    (inactive ? ' aria-disabled="true"' : '') + '>' + label + '</button>';
}

const actionRow = (...items) => '<div class="spec-actions">' + items.join('') + '</div>';
const link = (label, target, id = '') => '<a class="spec-link"' + (id ? ' id="' + id + '"' : '') +
  ' href="' + target + '">' + label + '</a>';
const badge = label => '<span class="etaye-statut etaye-statut--neutre">' + label + '</span>';
const heading = (label, details = '') => '<header class="spec-title"><h1 id="page-heading" tabindex="-1">' + label + '</h1>' +
  (details ? '<p class="spec-meta">' + details + '</p>' : '') + '</header>';
const facts = rows => '<dl>' + rows.map(([label, value]) => '<div><dt>' + label + '</dt><dd>' + value + '</dd></div>').join('') + '</dl>';
const notice = (title, text, warning = false) => '<div class="spec-notice' + (warning ? ' spec-notice--warning' : '') +
  '"><strong>' + title + '</strong><p>' + text + '</p></div>';

function staffShell() {
  const role = initial === 'restricted' ? 'Membre du cabinet' : scheduler ? 'Planification · Mila Dubois' : 'Praticienne · ' + practitioner;
  const directory = scheduler ? '' : '<a class="etaye-nav__rangee" href="../2026-11-23-story-3-1-specimens/specimens/s07-liste.html?theme=' +
    theme + '"><span class="etaye-icone etaye-icone--18 etaye-icone--patients" aria-hidden="true"></span>Patients</a>';
  return '<div class="etaye-root etaye-app" id="shell"><header class="etaye-top">' +
    '<button type="button" class="etaye-fermer etaye-top__menu" data-act="menu" aria-expanded="false" aria-controls="staff-nav" aria-label="Ouvrir le menu">' +
    '<span class="etaye-icone etaye-icone--18 etaye-icone--menu" aria-hidden="true"></span></button>' +
    '<span class="etaye-top__logo spec-top-logo">' + logo() + '</span>' +
    '<div class="etaye-contexte"><span><span class="etaye-contexte__cabinet">Cabinet des Tilleuls</span>' +
    '<span class="etaye-contexte__role">' + role + '</span></span></div>' +
    '<div class="etaye-top__droite spec-top-demo"><span class="etaye-demo">Personnes et données fictives</span></div></header>' +
    '<nav id="staff-nav" class="etaye-nav spec-nav" aria-label="Navigation du cabinet">' +
    '<a class="etaye-nav__rangee" aria-current="page" href="' + agenda + '">' +
    '<span class="etaye-icone etaye-icone--18 etaye-icone--agenda" aria-hidden="true"></span>Agenda</a>' + directory +
    '</nav><main class="etaye-main"><div class="etaye-page etaye-page--large attendance-page" id="work-area"></div>' +
    '<p class="spec-sr" role="status" id="announcement"></p></main></div>';
}

function neutralShell() {
  const expired = view === 'expired';
  const title = expired ? 'Votre session a expiré' : 'Votre accès au cabinet a changé';
  const text = expired ? 'Reconnectez-vous pour retrouver votre espace.' : 'Revenez au choix d’accès pour retrouver les espaces autorisés.';
  const target = archive + (expired ? '/ecrans/S-02/connexion.html' : '/ecrans/S-05/choix.html') + '?theme=' + theme;
  return '<main class="etaye-auth privacy-page" id="shell"><div class="etaye-auth__corps"><div class="etaye-auth__carte">' +
    logo() + heading(title) + '<p>' + text + '</p>' + actionRow(link(expired ? 'Se reconnecter' : 'Revenir au choix d’accès', target)) +
    '</div></div></main>';
}

function emptyDetail() {
  if (view === 'loading') {
    return '<section class="box"><h2>Chargement du détail…</h2><div class="etaye-squelette" aria-hidden="true"><span></span><span></span><span></span></div></section>';
  }
  if (view === 'unavailable') {
    return notice('Le détail est indisponible', 'Le rendez-vous n’a pas pu être chargé.', true) +
      actionRow(button('Réessayer', 'refresh'));
  }
  if (view === 'restricted') {
    return notice('Vous ne pouvez pas consulter ce rendez-vous', 'Le droit de gestion de l’agenda est requis.', true);
  }
  return notice('Ce rendez-vous est introuvable', 'Vérifiez votre sélection dans l’agenda.', true);
}

function detail() {
  const state = {
    cancelled: 'Annulé', refused: 'Annulé', 'no-show': 'Non honoré',
    completed: 'Terminé', 'completed-direct': 'Terminé', 'complete-saved': 'Terminé', 'verified-later': 'Terminé', 'verified-completion': 'Terminé',
  }[view] ?? (arrived ? 'Arrivée enregistrée' : 'Réservé');
  const fields = [
    ['Statut du rendez-vous', badge(state)],
    ['Patient', patient],
    ['Praticienne', practitioner],
  ];
  if (arrived && !['refused', 'cancelled', 'no-show'].includes(view)) fields.push(['Arrivée', arrivalTime]);
  if (state === 'Terminé') fields.push(['Fin enregistrée', '10 h 49']);
  fields.push(['Motif du rendez-vous', reason]);
  if (view === 'cancelled') fields.push(['Motif d’annulation', 'Indisponibilité le jour du rendez-vous.']);
  return '<section class="box"><h2>Détail</h2>' + facts(fields) + '</section>';
}

function completionForm() {
  const pending = view === 'complete-pending';
  const limited = view === 'limited';
  const invalid = view === 'complete-invalid';
  const message = pending ? '<p>Enregistrement de la fin en cours…</p>' :
    limited ? notice('Trop de demandes', 'La fin n’a pas été enregistrée. Réessayez quand une nouvelle demande est possible.', true) :
    view === 'failed' ? notice('La fin n’a pas été enregistrée', 'Le service a confirmé le refus. Votre confirmation a été conservée.', true) : '';
  const error = invalid ? '<p class="attendance-error" id="confirmation-error">Confirmez que le rendez-vous a eu lieu pour enregistrer sa fin.</p>' : '';
  return message +
    '<form id="attendance-form" class="attendance-panel">' + error +
    '<label class="attendance-check"><input type="checkbox" id="attended"' + (checked ? ' checked' : '') +
    (invalid ? ' aria-invalid="true" aria-describedby="confirmation-error"' : '') + (pending ? ' disabled' : '') +
    '> <span>Je confirme que le rendez-vous a eu lieu.</span></label>' +
    actionRow(button('Confirmer la fin du rendez-vous', 'submit-complete', { primary: true, inactive: pending || limited, submit: true }),
      button('Retour au détail', 'cancel-form', { inactive: pending })) + '</form>';
}

function attendance() {
  const outcomes = {
    'arrival-saved': notice('Arrivée enregistrée', 'Heure enregistrée pour ce rendez-vous · ' + arrivalTime + ' (Europe/Paris).'),
    'complete-saved': notice('Fin du rendez-vous enregistrée', 'Heure enregistrée pour ce rendez-vous · 10 h 49 (Europe/Paris).'),
    'refused': notice('Ce rendez-vous a été annulé', 'La demande de présence a été refusée. Le détail ci-dessus affiche le statut actualisé.', true),
    'verified-completion': notice('Fin du rendez-vous confirmée', 'La demande d’origine a enregistré la fin à 10 h 49 (Europe/Paris).'),
    'verified-later': notice('Votre demande d’arrivée a été confirmée',
      'Arrivée enregistrée à 10 h 27. Le détail actualisé affiche maintenant « Terminé ».'),
  };
  if (terminalStates.includes(view)) return outcomes[view] ?? '';
  if (view === 'stale') {
    return notice('Ce rendez-vous a été modifié', 'Votre demande n’a pas été enregistrée. Actualisez le détail avant de décider à nouveau.', true) +
      actionRow(button('Actualiser le rendez-vous', 'refresh'));
  }
  if (view === 'partial') {
    return notice('Le détail n’a pas pu être actualisé', 'Le dernier détail chargé reste affiché. Actualisez-le pour reprendre la saisie.', true) +
      actionRow(button('Réessayer', 'refresh'));
  }
  const pendingVerification = view === 'verification-pending';
  const uncertainSubject = uncertainCompletion ? 'La fin du rendez-vous' : 'L’arrivée';
  if (view === 'uncertain' || pendingVerification) {
    return notice('Résultat de la demande à vérifier', uncertainSubject + ' a pu être enregistrée. Vérifiez le résultat de la demande d’origine avant toute nouvelle action.', true) +
      (pendingVerification ? '<p>Vérification de la demande d’origine en cours…</p>' : '') +
      actionRow(button('Vérifier l’enregistrement', 'verify', { primary: true, inactive: pendingVerification }),
        button('Quitter la vérification', 'quit-uncertain', { inactive: pendingVerification }));
  }
  if (view === 'uncertain-exit') {
    return notice('Quitter avec un résultat incertain ?', uncertainSubject + ' a pu être enregistrée. Vérifiez le rendez-vous en revenant dans l’agenda.', true) +
      actionRow(button('Reprendre la vérification', 'stay-uncertain', { primary: true }), link('Quitter vers l’agenda', agenda, 'leave-uncertain'));
  }
  if (view === 'discard') {
    return notice('Quitter la confirmation de présence ?', 'La confirmation en cours sera abandonnée.', true) +
      actionRow(button('Reprendre la confirmation', 'stay', { primary: true }), button('Abandonner la confirmation', 'discard'));
  }
  if (['complete-direct', 'complete-open', 'complete-invalid', 'complete-pending', 'failed', 'limited'].includes(view)) {
    return completionForm();
  }

  const pendingArrival = view === 'arrival-pending';
  const completionTooEarly = beforeStart || view === 'arrived-early';
  const arrival = arrived ? '' : button('Enregistrer l’arrivée', 'check-in', { primary: true, inactive: pendingArrival });
  const completion = completionTooEarly || pendingArrival ? '' : button('Confirmer la fin du rendez-vous', 'open', { primary: arrived });
  const cancellationLink = view === 'early' ? link('Annuler le rendez-vous', cancellation + '?state=staff-i12-open&amp;theme=' + theme) : '';
  const timing = completionTooEarly ? '<p>La fin peut être enregistrée à partir de 10 h 30, l’heure prévue du rendez-vous.</p>' : '';
  const feedback = pendingArrival ? '<p>Enregistrement de l’arrivée en cours…</p>' :
    view === 'refreshed' ? '<p>Le détail est à jour. Choisissez l’action à effectuer sur ce rendez-vous.</p>' :
    view === 'too-early' ? notice('La fin n’a pas été enregistrée', 'L’heure prévue du rendez-vous n’est pas encore atteinte.', true) :
    outcomes[view] ?? '';
  return feedback + timing + actionRow(arrival, completion, cancellationLink);
}

function changeView(next, focus = '', message = '') {
  view = next;
  render(focus);
  if (message) document.querySelector('#announcement').textContent = message;
}

function render(focus = '') {
  const hidden = hiddenDetails.includes(view);
  const title = view === 'missing' ? 'Rendez-vous introuvable' : 'Rendez-vous';
  const panel = hidden ? emptyDetail() : attendance();
  const area = document.querySelector('#work-area');
  area.innerHTML = actionRow(link('Retour à l’agenda', agenda)) + heading(title, hidden ? '' : slot) +
    (hidden ? panel : detail() + (panel ? '<section class="box" aria-labelledby="attendance-title">' +
      '<h2 id="attendance-title" tabindex="-1">Présence au rendez-vous</h2>' + panel + '</section>' : ''));
  if (focus) document.querySelector('#' + focus)?.focus();
}

function recordWithoutNetwork(kind) {
  if (kind === 'arrival') {
    changeView('arrival-pending', 'check-in', 'Enregistrement de l’arrivée en cours.');
    window.setTimeout(() => {
      arrived = true;
      changeView('arrival-saved', 'attendance-title', 'Arrivée enregistrée.');
    }, 500);
  } else {
    changeView('complete-pending', 'submit-complete', 'Enregistrement de la fin en cours.');
    window.setTimeout(() => {
      checked = false;
      changeView('complete-saved', 'attendance-title', 'Fin du rendez-vous enregistrée.');
    }, 500);
  }
}

function guardExit(destination = '') {
  returnDestination = destination;
  returnView = view;
  if (checked) changeView('discard', 'stay');
  else changeView(arrived ? 'arrived' : 'booked', 'open');
}

if (neutralStates.includes(view)) {
  root.innerHTML = neutralShell();
} else {
  root.innerHTML = staffShell();
  render();
}

const shell = document.querySelector('#shell');
shell.addEventListener('keydown', event => {
  shell.dataset.keyboard = '';
  delete shell.dataset.mouseHover;
  if (event.key === 'Escape' && ['complete-direct', 'complete-open', 'complete-invalid', 'failed'].includes(view)) guardExit();
}, true);
shell.addEventListener('pointermove', event => {
  if (event.pointerType === 'mouse') shell.dataset.mouseHover = '';
});
shell.addEventListener('pointerdown', event => {
  delete shell.dataset.keyboard;
  if (event.pointerType !== 'mouse') delete shell.dataset.mouseHover;
}, true);
shell.addEventListener('pointerleave', () => { delete shell.dataset.mouseHover; });

root.addEventListener('change', event => {
  if (event.target.id === 'attended') checked = event.target.checked;
});

root.addEventListener('submit', event => {
  if (event.target.id !== 'attendance-form') return;
  event.preventDefault();
  if (['complete-pending', 'limited'].includes(view)) return;
  if (checked) recordWithoutNetwork('completion');
  else changeView('complete-invalid', 'attended');
});

root.addEventListener('click', event => {
  const trigger = event.target.closest('[data-act]');
  const navigation = event.target.closest('a[href]');
  if (navigation) {
    const pending = ['arrival-pending', 'complete-pending', 'verification-pending'].includes(view);
    if (pending) {
      event.preventDefault();
      document.querySelector('#announcement').textContent = 'Enregistrement ou vérification en cours. Attendez le résultat avant de quitter.';
    } else if (view === 'uncertain') {
      event.preventDefault();
      changeView('uncertain-exit', 'stay-uncertain');
    } else if (view === 'discard' || (view === 'uncertain-exit' && navigation.id !== 'leave-uncertain')) {
      event.preventDefault();
    } else if (checked) {
      event.preventDefault();
      guardExit(navigation.href);
    }
  }
  if (!trigger || trigger.getAttribute('aria-disabled') === 'true') return;
  switch (trigger.dataset.act) {
    case 'menu': {
      const nav = document.querySelector('#staff-nav');
      const expanded = nav.dataset.open !== 'true';
      nav.dataset.open = String(expanded);
      trigger.setAttribute('aria-expanded', String(expanded));
      trigger.setAttribute('aria-label', expanded ? 'Fermer le menu' : 'Ouvrir le menu');
      break;
    }
    case 'check-in':
      recordWithoutNetwork('arrival');
      break;
    case 'open':
      checked = false;
      changeView(arrived ? 'complete-open' : 'complete-direct', 'attendance-title');
      break;
    case 'cancel-form':
      guardExit();
      break;
    case 'stay':
      changeView(returnView, 'attended');
      break;
    case 'discard':
      checked = false;
      if (returnDestination) location.href = returnDestination;
      else changeView(arrived ? 'arrived' : 'booked', 'open');
      break;
    case 'refresh':
      checked = false;
      if (view === 'unavailable') arrived = false;
      if (view === 'stale') arrived = true;
      changeView('refreshed', 'attendance-title', 'Le détail est à jour.');
      break;
    case 'verify':
      changeView('verification-pending', 'verify', 'Vérification de la demande d’origine en cours.');
      window.setTimeout(() => {
        arrived = true;
        if (uncertainCompletion) changeView('verified-completion', 'attendance-title', 'Fin du rendez-vous confirmée.');
        else changeView('verified-later', 'attendance-title', 'Votre demande d’arrivée a été confirmée. Le rendez-vous est maintenant terminé.');
      }, 500);
      break;
    case 'quit-uncertain':
      changeView('uncertain-exit', 'stay-uncertain');
      break;
    case 'stay-uncertain':
      changeView('uncertain', 'verify');
      break;
  }
});

if (view === 'arrival-focus') {
  shell.dataset.keyboard = '';
  document.querySelector('#check-in').focus();
}
