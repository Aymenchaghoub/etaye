// Synthetic document previews. State links open prepared examples from this review.
const query = new URLSearchParams(location.search);
const titles = Object.assign({}, ...Object.values(storyStates));
const requestedState = query.get('state');
const state = Object.hasOwn(titles, requestedState) ? requestedState : 'agenda-jour';
const theme = query.get('theme') === 'sombre' ? 'sombre' : 'clair';
const assets = '../../../../design/offline-reference/site';
const root = document.querySelector('#specimen');
const practice = 'Cabinet des Tilleuls';
const zone = 'Europe/Paris';
const practitioner = 'Dr Nora Lefebvre';
const date = 'Mardi 1er décembre 2026';
const reason = 'Rendez-vous de suivi';
const patientName = 'Claire Martin';
const newPatient = 'Élise Renard';
const longName = 'Apolline-Marie Dupré de La Roche Saint-André';
const initialTime = '10 h 30 – 11 h 00';
const nextTime = '11 h 30 – 12 h 00';
const people = { claire: patientName, long: longName, simon: 'Simon Dupré', elise: newPatient };
const slots = { early: '09 h 30 – 10 h 00', usual: initialTime, late: nextTime };
const askedSlot = query.get('slot');
const askedPatient = query.get('selected');
const selectedSlot = Object.hasOwn(slots, askedSlot) ? askedSlot : 'usual';
const selectedPerson = Object.hasOwn(people, askedPatient) ? askedPatient : '';

document.documentElement.dataset.theme = theme;
document.title = titles[state] + ' · Étaye';

function path(key, fixture = {}) {
  const preservePractitioner = query.get('staff') === 'practitioner' ||
    (state.startsWith('agenda-') && state !== 'agenda-planification' && key.startsWith('resa-'));
  const preserveScheduler = query.get('staff') === 'scheduler' || state === 'agenda-planification';
  const audience = preserveScheduler ? '&amp;staff=scheduler' : preservePractitioner ? '&amp;staff=practitioner' : '';
  return 'specimen.html?state=' + key + '&amp;theme=' + theme + audience +
    (fixture.selected ? '&amp;selected=' + fixture.selected : '') +
    (fixture.slot ? '&amp;slot=' + fixture.slot : '');
}

function logo(patient = false) {
  const variant = patient ? '-espace-patient' : '';
  const alt = patient ? 'Étaye — Espace patient' : 'Étaye';
  return '<img class="etaye-logo-c" src="' + assets + '/logos/etaye-logo' + variant + '.svg" alt="' + alt + '">' +
    '<img class="etaye-logo-s" src="' + assets + '/logos/etaye-logo' + variant + '-sombre.svg" alt="' + alt + '">';
}

function action(label, target, style = 'secondaire', extra = '') {
  const className = 'etaye-bouton etaye-bouton--' + style + ' wrap';
  return target
    ? '<a class="' + className + '" href="' + path(target) + '" ' + extra + '>' + label + '</a>'
    : '<button type="button" class="' + className + '" ' + extra + '>' + label + '</button>';
}

function inkLink(label, target) {
  return '<a class="spec-link" href="' + path(target) + '">' + label + '</a>';
}

function actions(...controls) {
  return '<div class="spec-actions">' + controls.join('') + '</div>';
}

function title(text, subtitle = '') {
  return '<div class="spec-title"><h1 tabindex="-1">' + text + '</h1>' +
    (subtitle ? '<p class="spec-meta">' + subtitle + '</p>' : '') + '</div>';
}

function notice(label, detail, controls = '', warning = false) {
  return '<div class="spec-notice' + (warning ? ' spec-notice--warning' : '') + '" role="status">' +
    '<strong>' + label + '</strong><p>' + detail + '</p></div>' + controls;
}

function empty(label, detail, controls = '') {
  return '<div class="etaye-vide"><strong>' + label + '</strong><p>' + detail + '</p>' + controls + '</div>';
}

function status(label) {
  return '<span class="etaye-statut etaye-statut--neutre">' + label + '</span>';
}

function loading(label) {
  return '<div role="status" class="box"><p>' + label + '</p>' +
    '<div class="etaye-squelette" aria-hidden="true"><span></span><span></span><span></span></div></div>';
}

function field(label, control, explanation = '') {
  return '<label class="etaye-champ"><span class="etaye-champ__libelle">' + label + '</span>' + control +
    (explanation ? '<span class="etaye-champ__aide">' + explanation + '</span>' : '') + '</label>';
}

function facts(rows) {
  return '<dl>' + rows.map(([name, value]) => '<div><dt>' + name + '</dt><dd>' + value + '</dd></div>').join('') + '</dl>';
}

function staff(content, scheduler = false) {
  const actor = scheduler ? 'Planification · Mila Dubois' : 'Praticienne · ' + practitioner;
  const nav = scheduler ? '' : '<a class="etaye-nav__rangee" href="../2026-11-23-story-3-1-specimens/specimens/s07-liste.html?theme=' + theme + '"><span class="etaye-icone etaye-icone--18 etaye-icone--patients" aria-hidden="true"></span>Patients</a>';
  return '<div class="etaye-root etaye-app" id="shell">' +
    '<header class="etaye-top"><button class="etaye-fermer etaye-top__menu" id="nav-toggle" type="button" aria-expanded="false" aria-controls="staff-nav" aria-label="Ouvrir le menu"><span aria-hidden="true" class="etaye-icone etaye-icone--18 etaye-icone--menu"></span></button>' +
    '<span class="etaye-top__logo spec-top-logo">' + logo() + '</span><div class="etaye-contexte"><span><span class="etaye-contexte__cabinet">' + practice +
    '</span><span class="etaye-contexte__role">' + actor + '</span></span></div>' +
    '<div class="etaye-top__droite spec-top-demo"><span class="etaye-demo">Personnes et données fictives</span></div></header>' +
    '<nav id="staff-nav" class="etaye-nav spec-nav" aria-label="Navigation du cabinet"><a id="agenda-nav" class="etaye-nav__rangee" aria-current="page" href="' +
    path(scheduler ? 'agenda-planification' : 'agenda-jour') + '"><span class="etaye-icone etaye-icone--18 etaye-icone--agenda" aria-hidden="true"></span>Agenda</a>' + nav + '</nav>' +
    '<main class="etaye-main" id="work-area"><div class="etaye-page etaye-page--large">' + content + '</div></main></div>';
}

function portal(content) {
  return '<div class="etaye-papp etaye-patient" id="shell"><header class="etaye-ptop">' + logo(true) +
    '<span class="etaye-ptop__cabinet">' + practice + '<br>' + patientName + '</span></header>' +
    '<nav class="etaye-ptabs" aria-label="Espace patient"><a aria-current="page" href="' + path('patient-liste') + '">Rendez-vous</a></nav>' +
    '<main id="work-area" class="etaye-pmain">' + content + '</main>' +
    '<footer class="etaye-ppied"><span>Personnes et données fictives</span></footer></div>';
}

function neutral(heading, detail, label = 'Revenir au choix d’accès') {
  const destination = state === 'session-expiree'
    ? assets + '/ecrans/S-02/connexion.html'
    : assets + '/ecrans/S-05/choix.html';
  return '<main class="etaye-auth privacy-page" id="shell"><div class="etaye-auth__corps">' +
    '<div class="etaye-auth__carte">' + logo() + title(heading) + '<p>' + detail + '</p>' +
    '<div class="spec-actions"><a class="etaye-bouton etaye-bouton--principal" href="' + destination + '?theme=' + theme + '">' +
    label + '</a></div></div></div></main>';
}

const days = [
  ['lun.', '30', 'Lundi 30 novembre 2026'],
  ['mar.', '1', date],
  ['mer.', '2', 'Mercredi 2 décembre 2026'],
  ['jeu.', '3', 'Jeudi 3 décembre 2026'],
  ['ven.', '4', 'Vendredi 4 décembre 2026'],
];

function dayPicker(patient = false, closed = false) {
  const available = patient ? 'patient-creneaux' : 'agenda-jour';
  const none = patient ? 'patient-complet' : 'agenda-complet';
  const links = days.map(([short, day, full], i) => {
    const isClosed = i >= 2;
    const isSelected = closed ? i === 2 : i === 1;
    const status = patient && isClosed ? ' <span>Complet</span>' : '';
    return '<a class="etaye-jour" href="' + path(isClosed ? none : available) + '"' + (isSelected ? ' aria-current="date"' : '') +
      '><span>' + short + '</span> <b>' + day + '</b>' + status + ' <span class="spec-sr">' + full +
      (isClosed ? ', aucun créneau' : '') + '</span></a>';
  });
  return '<nav class="days" aria-label="Jours proposés">' + links.join('') + '</nav>';
}

function agendaFilters(week, openCalendar, scheduler) {
  const info = scheduler ? 'agenda-planification' : week ? 'agenda-semaine' : 'agenda-jour';
  return '<div class="spec-filters">' + field('Vue', '<select id="agenda-view" class="etaye-champ__saisie spec-select">' +
    '<option value="' + info + '"' + (week ? '' : ' selected') + '>Jour</option><option value="agenda-semaine"' + (week ? ' selected' : '') +
    '>Semaine</option></select>') + field('Praticien', '<select class="etaye-champ__saisie spec-select"><option>Tous les praticiens</option><option>' +
    practitioner + '</option><option>Dr Sami Rahmani</option></select>') +
    action('Calendrier', '', 'secondaire', 'id="calendar-toggle" aria-controls="calendar" aria-expanded="' + openCalendar + '"') + '</div>';
}

function agendaGrid(week, scheduler) {
  const columns = week ? days.map(day => day[2]) : [practitioner, 'Dr Sami Rahmani'];
  const booked = '<div class="slot-info slot-info--booked">' +
    inkLink(scheduler ? longName : patientName, scheduler ? 'detail-planification' : 'detail-confirme') +
    '<span>' + (week ? practitioner + ' · ' : '') + 'Réservé</span></div>';
  const offer = '<div class="slot-info">' + inkLink('Choisir ce créneau', 'resa-initiale') + '</div>';
  const slots = [ ['09 h 30 – 10 h 00', offer], [initialTime, booked], [nextTime, offer] ];
  return '<table class="schedule"><caption>' + (week ? 'Agenda de la semaine' : 'Rendez-vous et créneaux proposés') +
    '</caption><thead><tr><th scope="col">Heure</th>' + columns.map(name => '<th scope="col">' + name + '</th>').join('') +
    '</tr></thead><tbody>' + slots.map(([time, content]) => '<tr><th class="spec-time" scope="row">' + time +
      '</th>' + columns.map((_, i) => '<td>' + (i === (week ? 1 : 0) ? content : '—') + '</td>').join('') + '</tr>').join('') +
    '</tbody></table><section class="schedule-list" aria-label="' + (week ? 'Agenda de la semaine' : 'Rendez-vous et créneaux proposés') + '">' +
    (week ? '<h2>' + date + '</h2>' : '') + '<p class="spec-meta">' + practitioner + '</p><ul>' +
    slots.map(([time, content]) => '<li><strong class="spec-time">' + time + '</strong>' + content + '</li>').join('') + '</ul></section>';
}

function agenda() {
  if (state === 'agenda-refus') return neutral('Accès à l’agenda refusé', 'Votre accès actuel ne permet pas d’ouvrir l’agenda.');
  const scheduler = state === 'agenda-planification' || query.get('staff') === 'scheduler';
  const week = state === 'agenda-semaine';
  const openCalendar = state === 'agenda-calendrier';
  const closed = state === 'agenda-complet';
  const heading = week ? 'Semaine du 30 novembre au 4 décembre 2026' : closed ? 'Mercredi 2 décembre 2026' : date;
  let content = agendaGrid(week, scheduler);
  if (state === 'agenda-vide') {
    content = empty('Aucun rendez-vous ce jour', 'Des créneaux sont disponibles.', actions(action('Choisir un créneau', 'resa-initiale', 'principal')));
  } else if (closed) {
    content = empty('Aucun créneau proposé', 'Choisissez un autre jour dans le calendrier.');
  } else if (state === 'agenda-chargement') {
    content = loading('Chargement de l’agenda…');
  } else if (state === 'agenda-echec') {
    content = notice('L’agenda est indisponible', 'Les rendez-vous existants n’ont pas été modifiés.', actions(action('Réessayer', 'agenda-jour')), true);
  } else if (state === 'agenda-partiel') {
    content = notice('Impossible de mettre à jour les créneaux', 'Les rendez-vous déjà chargés restent affichés.', actions(action('Réessayer', 'agenda-jour')), true) +
      '<section class="box"><h2>Rendez-vous chargé</h2><p class="spec-time">' + initialTime + '</p><p>' +
      inkLink(patientName, 'detail-confirme') + ' · ' + practitioner + '</p>' + status('Réservé') + '</section>';
  }
  const restricted = scheduler ? notice('Accès planification', 'Consultez les rendez-vous et les informations nécessaires à leur organisation.') : '';
  const openBooking = ['agenda-jour', 'agenda-semaine', 'agenda-planification', 'agenda-vide', 'agenda-calendrier'].includes(state);
  return staff('<header class="etaye-entete">' + title(heading, 'Agenda du cabinet · ' + zone) +
    (openBooking ? actions(action('Prendre rendez-vous', 'resa-initiale', 'principal', 'id="booking-launch"')) : '') +
    '</header>' + restricted + dayPicker(false, closed) + agendaFilters(week, openCalendar, scheduler) +
    '<section class="box month" id="calendar" aria-label="Calendrier de l’agenda"' + (openCalendar ? '' : ' hidden') + '></section>' + content, scheduler);
}

function appointmentDetail() {
  if (state === 'session-expiree') {
    return neutral('Votre session a expiré', 'Reconnectez-vous pour reprendre dans votre espace.', 'Se reconnecter');
  }
  const scheduler = state === 'detail-planification';
  const back = actions(action('Retour à l’agenda', scheduler ? 'agenda-planification' : 'agenda-jour', 'discret'));
  const errors = {
    'detail-chargement': loading('Chargement du rendez-vous…'),
    'detail-echec': notice('Impossible de charger le rendez-vous', 'Réessayez pour afficher son état actuel.', actions(action('Réessayer', 'detail-confirme')), true),
    'detail-introuvable': empty('Rendez-vous introuvable', 'Ce rendez-vous est indisponible dans votre accès actuel.'),
  };
  if (Object.hasOwn(errors, state)) return staff(back + title('Rendez-vous') + errors[state]);
  const statusByState = {
    'detail-arrivee': 'Arrivée enregistrée',
    'detail-termine': 'Terminé',
    'detail-annule': 'Annulé',
    'detail-absence': 'Non honoré',
  };
  const label = statusByState[state] ?? 'Réservé';
  const displayedPerson = people[selectedPerson] ?? (scheduler ? longName : patientName);
  const heading = state === 'detail-confirme' || query.get('confirmed') === 'yes' ? 'Rendez-vous confirmé' : 'Rendez-vous';
  const updated = state === 'detail-actualise' ? notice('Le détail a été actualisé', 'La dernière version du rendez-vous est affichée.') : '';
  return staff(back + title(heading, date + ' · ' + slots[selectedSlot] + ' · ' + zone) + updated +
    '<section class="box"><h2>Détail</h2>' + facts([
      ['Patient', displayedPerson],
      ['Praticienne', practitioner],
      ['Statut', status(label)],
      ['Motif', reason],
    ]) + '</section>', scheduler);
}

function reasonField(value = '') {
  return field('Motif du rendez-vous (facultatif)',
    '<textarea class="etaye-champ__saisie" rows="2" maxlength="500" aria-label="Motif du rendez-vous (facultatif)">' + value + '</textarea>',
    'Indiquez seulement ce qui est utile à l’organisation du rendez-vous.');
}

function slotChoices(current = initialTime, unavailable = '') {
  return '<div class="slot-buttons" role="group" aria-label="Horaires proposés">' +
    Object.entries(slots).map(([key, time]) => '<button type="button" class="etaye-creneau" data-slot="' + key + '" ' +
      (time === unavailable ? 'disabled' : 'aria-pressed="' + (time === current) + '"') + '>' +
      time + (time === unavailable ? ' · indisponible' : '') + '</button>').join('') + '</div>';
}

function appointmentList() {
  const listRow = (when, label, link = false) => '<li><div class="etaye-pliste__txt"><strong>' +
    (link ? inkLink(when, 'patient-detail') : when) + '</strong><small>' + practitioner + ' · ' + zone +
    '</small></div>' + status(label) + '</li>';
  return '<section class="etaye-pile"><h2>À venir</h2><ul class="etaye-pliste spec-appointment-list">' +
    listRow(date + ' · ' + initialTime, 'Réservé', true) +
    '</ul></section><section class="etaye-pile"><h2>Passés</h2><ul class="etaye-pliste spec-appointment-list">' +
    listRow('Jeudi 26 novembre 2026 · 09 h 30 – 10 h 00', 'Terminé') +
    listRow('Lundi 23 novembre 2026 · 10 h 00 – 10 h 30', 'Annulé') +
    listRow('Jeudi 19 novembre 2026 · 11 h 00 – 11 h 30', 'Non honoré') + '</ul></section>';
}

function ownAppointment() {
  if (state === 'patient-refus') {
    return neutral('Accès à l’espace patient indisponible', 'Votre accès à cet espace a changé. Revenez au choix d’accès.');
  }
  if (state === 'patient-chargement') return portal(title('Mes rendez-vous') + loading('Chargement de vos rendez-vous…'));
  if (state === 'patient-echec') return portal(title('Mes rendez-vous') +
    notice('Impossible de charger vos rendez-vous', 'Réessayez dans un instant.', actions(action('Réessayer', 'patient-liste', 'secondaire etaye-bouton--patient')), true));
  const begin = actions(action('Prendre rendez-vous', 'patient-creneaux', 'principal etaye-bouton--patient'));
  if (state === 'patient-liste') return portal(title('Mes rendez-vous') + begin + appointmentList());
  if (state === 'patient-vide') return portal(title('Mes rendez-vous') +
    empty('Vous n’avez pas de rendez-vous à venir', 'Vous pouvez choisir un horaire proposé par le cabinet.', begin));
  if (state === 'patient-partiel') return portal(title('Mes rendez-vous') + notice('Impossible de charger les créneaux',
    'Vos rendez-vous restent affichés.', actions(action('Réessayer', 'patient-creneaux', 'secondaire etaye-bouton--patient')), true) + appointmentList());

  const back = actions(action('Retour à mes rendez-vous', 'patient-liste', 'discret'));
  const confirmed = state === 'patient-confirme';
  const reviewing = state === 'patient-verifier';
  const sending = state === 'patient-envoi';
  const checking = state === 'patient-incertain';
  if (confirmed || state === 'patient-detail' || reviewing || sending || checking) {
    const heading = confirmed ? 'Rendez-vous confirmé' : reviewing || sending || checking ? 'Vérifier votre rendez-vous' : 'Votre rendez-vous';
    const summary = '<section class="box"><h2>' + date + '</h2><p class="spec-time">' + slots[selectedSlot] + '</p><p>' +
      practitioner + ' · ' + zone + '</p>' + facts([['Motif', reason]]) + '</section>';
    let controls = back;
    if (reviewing) controls = actions(action('Confirmer le rendez-vous', 'patient-confirme', 'principal etaye-bouton--patient', 'data-preserve-slot'),
      action('Modifier mon choix', 'patient-creneaux', 'secondaire etaye-bouton--patient'));
    if (sending) controls = actions(action('Confirmation en cours…', '', 'principal etaye-bouton--patient', 'disabled'));
    if (checking) controls = notice('Nous n’avons pas reçu la confirmation',
      'Vérifiez le résultat de votre demande avant de choisir un autre horaire.',
      actions(action('Vérifier la réservation', 'patient-confirme', 'principal etaye-bouton--patient')), true);
    return portal(title(heading) + (confirmed || state === 'patient-detail' ? status('Réservé') : '') + summary + controls);
  }

  const occupied = state === 'patient-pris';
  const overlap = state === 'patient-chevauchement';
  const closed = state === 'patient-complet';
  let message = '';
  if (occupied) message = notice('Cet horaire vient d’être pris', '10 h 30 – 11 h 00 est indisponible. Votre motif est conservé. Choisissez un autre horaire.', '', true);
  if (overlap) message = notice('Cet horaire chevauche déjà l’un de vos rendez-vous',
    'Votre motif est conservé. Choisissez un horaire qui ne chevauche pas vos rendez-vous.',
    actions(action('Voir mes rendez-vous', 'patient-liste', 'discret')), true);
  return portal(back + title('Prendre rendez-vous', practitioner + ' · ' + zone) + dayPicker(true, closed) + message +
    (closed ? empty('Aucun créneau proposé ce jour', 'Choisissez un autre jour.') :
      '<section class="box booking-view"><h2>' + date + '</h2>' + slotChoices(occupied || overlap ? '' : initialTime, occupied || overlap ? initialTime : '') +
      reasonField(occupied || overlap ? reason : '') + actions(
        action('Vérifier le rendez-vous', 'patient-verifier', 'principal etaye-bouton--patient',
          occupied || overlap ? 'aria-disabled="true" data-slot-next' : 'data-slot-next data-preserve-slot')
      ) + '</section>'));
}

const scheduledTime = '<span class="spec-time">' + initialTime + '</span> · ' + date + ' · ' + practitioner + ' · ' + zone;

function bookingContext() {
  return '<section class="box"><h2>Créneau conservé</h2><p>' + scheduledTime + '</p></section>';
}

function suggestion(name, birth, index) {
  return '<li id="patient-option-' + index + '" role="option" aria-selected="false" data-patient="' + index +
    '"><strong>' + name + '</strong><br><span class="spec-meta">' + birth + '</span></li>';
}

function combobox() {
  const selected = ['resa-selection', 'resa-retour', 'resa-validation', 'resa-envoi', 'resa-pris', 'resa-chevauchement', 'resa-expire', 'resa-incertaine'].includes(state);
  const open = state === 'resa-recherche';
  const states = {
    'resa-recherche-chargement': 'Recherche de patients…',
    'resa-recherche-vide': 'Aucun patient trouvé pour « Zoé ». Vérifiez la saisie ou cherchez dans le répertoire.',
    'resa-recherche-echec': 'Recherche indisponible. Réessayez pour obtenir les résultats actuels.',
    'resa-recherche-actualiser': 'Ces résultats ont changé. Actualisez la recherche avant la sélection.',
  };
  const message = states[state] ?? (open ? 'Deux patients trouvés. Utilisez les flèches pour choisir.' : '');
  const selection = state === 'resa-selection' ? selectedPerson || 'long' :
    ['resa-retour', 'resa-expire'].includes(state) ? 'elise' : 'claire';
  const samples = {
    'resa-court': 'C', 'resa-recherche': 'Mar', 'resa-recherche-chargement': 'Cl', 'resa-recherche-vide': 'Zoé',
    'resa-recherche-echec': 'Cl', 'resa-recherche-actualiser': 'Cl',
  };
  const retry = ['resa-recherche-echec', 'resa-recherche-actualiser'].includes(state)
    ? actions(action('Actualiser la recherche', 'resa-recherche')) : '';
  return '<div class="etaye-pile"><div><label class="etaye-champ__libelle" for="lookup">Patient</label>' +
    '<input id="lookup" class="etaye-champ__saisie" type="text" role="combobox" aria-expanded="' + open +
    '" aria-controls="patient-options" aria-autocomplete="list" aria-describedby="lookup-help" autocomplete="off" maxlength="100"' +
    (state === 'resa-patient-manquant' ? ' aria-invalid="true"' : '') + ' value="' +
    (selected ? people[selection] : samples[state] ?? '') + '" data-selected="' + (selected ? selection : '') + '"' +
    (state === 'resa-incertaine' || state === 'resa-envoi' ? ' readonly' : '') + '>' +
    '<p id="lookup-help" class="spec-meta">Saisissez au moins deux caractères du nom, du prénom ou une date de naissance.</p>' +
    '<p id="lookup-status" class="spec-meta" role="status">' + message + '</p>' +
    '<ul class="combobox-list" id="patient-options" role="listbox" aria-label="Patients trouvés"' + (open ? '' : ' hidden') + '>' +
    suggestion(patientName, 'Née le 14 septembre 1978', 'claire') +
    suggestion(longName, 'Née le 17 octobre 1986', 'long') + '</ul></div>' + retry +
    (state === 'resa-incertaine' || state === 'resa-envoi' ? '' :
      (query.get('staff') === 'practitioner' ? '' :
        actions(action('Ouvrir le répertoire', 'recherche-initiale', 'discret'), action('Inscrire un patient', 'fiche-nouvelle', 'discret')))) + '</div>';
}

function bookingDialog() {
  const scheduler = query.get('staff') !== 'practitioner';
  const waiting = state === 'resa-envoi' || state === 'resa-incertaine';
  const heading = state === 'resa-quitter' ? 'Quitter la réservation ?' : 'Prendre rendez-vous';
  const closeControl = action('Fermer', '', 'secondaire', 'id="close-dialog"' + (waiting ? ' disabled' : ''));
  const back = scheduler ? 'agenda-planification' : 'agenda-jour';
  let body;
  let footer;
  if (state === 'resa-quitter') {
    body = '<p>Votre choix de patient, votre horaire et votre motif seront effacés si vous quittez.</p>';
    footer = actions(action('Rester sur la réservation', 'resa-retour', 'principal'), action('Quitter sans enregistrer', back));
  } else {
    const copy = {
      'resa-selection': ['Patient sélectionné', 'Vérifiez le créneau puis confirmez le rendez-vous.'],
      'resa-retour': ['Patient inscrit', 'Élise Renard a été sélectionnée. Vérifiez le créneau puis confirmez le rendez-vous.'],
      'resa-retour-refus': ['Inscription indisponible avec votre accès', 'Le créneau est conservé. Sélectionnez un patient du cabinet ou adressez-vous à un membre habilité.'],
      'resa-pris': ['Ce créneau vient d’être réservé', 'Votre réservation n’a pas été créée. Le patient et le motif sont conservés. Choisissez un autre horaire.'],
      'resa-chevauchement': ['Le patient a déjà un rendez-vous qui chevauche cet horaire', 'Le patient et le motif sont conservés. Choisissez un autre horaire.'],
      'resa-expire': ['Le créneau a expiré pendant l’inscription', 'Le patient et le motif sont conservés. Choisissez un nouveau créneau proposé.'],
      'resa-incertaine': ['La confirmation n’a pas été reçue', 'Le rendez-vous a peut-être été créé. Vérifiez le résultat de la même demande avant de réserver un autre créneau.'],
      'resa-validation': ['Vérifiez l’horaire', 'Choisissez un créneau dans les horaires proposés.'],
      'resa-patient-manquant': ['Sélectionnez un patient', 'Choisissez un patient dans les résultats de la recherche.'],
    };
    const conflict = ['resa-pris', 'resa-chevauchement', 'resa-expire'].includes(state);
    const showReason = ['resa-selection', 'resa-retour', 'resa-pris', 'resa-chevauchement', 'resa-expire', 'resa-incertaine', 'resa-envoi'].includes(state);
    const displayed = copy[state];
    const confirmTarget = scheduler ? 'detail-planification' : 'detail-confirme';
    body = (displayed ? notice(displayed[0], displayed[1], '', state !== 'resa-retour') : '') +
      combobox() + '<section class="etaye-pile"><h2>Praticienne et horaire</h2><p>' + practitioner + ' · ' + zone + '</p><p>' + date + '</p>' +
      (waiting ? '<p class="spec-time">' + initialTime + '</p>' :
        slotChoices(conflict || state === 'resa-validation' ? '' : initialTime, conflict ? initialTime : '')) + '</section>' +
      (waiting ? '<p class="spec-meta">Motif · ' + reason + '</p>' : reasonField(showReason ? reason : ''));
    if (state === 'resa-envoi') footer = actions(action('Confirmation en cours…', '', 'principal', 'disabled'));
    else if (state === 'resa-incertaine') footer = actions(action('Vérifier la réservation', confirmTarget, 'principal'));
    else footer = actions(action('Confirmer le rendez-vous',
      confirmTarget,
      'principal', conflict || state === 'resa-validation' ? 'aria-disabled="true" data-slot-next' : 'data-slot-next data-preserve-slot'),
      action('Annuler', state === 'resa-retour' || conflict ? 'resa-quitter' : back, 'discret'));
  }
  return staff('<header class="etaye-entete">' + title(date, 'Agenda du cabinet · ' + zone) +
    actions(action('Prendre rendez-vous', '', 'principal', 'id="booking-launch"')) + '</header>' + dayPicker() +
    agendaGrid(false, scheduler), scheduler) + '<dialog class="booking-dialog" aria-labelledby="booking-title">' +
    '<div class="etaye-dialogue__tete"><h1 id="booking-title" tabindex="-1">' + heading + '</h1>' + closeControl +
    '</div><div class="etaye-dialogue__corps">' + body + '</div><div class="etaye-dialogue__pied">' + footer + '</div></dialog>';
}

function lookupRow(name, birth, selected = 'long') {
  return '<li><div><strong>' + name + '</strong><p class="spec-meta">' + birth + '</p></div>' +
    '<a class="etaye-bouton etaye-bouton--secondaire wrap" href="' + path('resa-selection') + '&amp;selected=' + selected + '">Sélectionner ' + name + '</a>' + '</li>';
}

function directory() {
  const initial = state === 'recherche-initiale';
  const pending = state === 'recherche-chargement';
  const failed = state === 'recherche-echec';
  const partial = state === 'recherche-partielle';
  const stale = state === 'recherche-actualiser';
  const noResults = state === 'recherche-vide';
  const search = field('Nom, prénom ou date de naissance',
    '<input class="etaye-champ__saisie" type="search" maxlength="100" value="' +
    (initial ? '' : noResults ? 'Zoé' : 'Dupré') + '">', 'Saisissez au moins deux caractères.');
  let results = '';
  if (pending) results = loading('Recherche des patients…');
  else if (failed) results = notice('Impossible de charger les résultats', 'La recherche est conservée.', actions(action('Réessayer', 'recherche-longue')), true);
  else if (noResults) results = empty('Aucun patient trouvé', 'Vérifiez le terme saisi ou inscrivez une nouvelle personne si vous y êtes autorisé.');
  else if (stale) results = notice('Actualisez les résultats', 'La liste a changé pendant la recherche.', actions(action('Actualiser', 'recherche-longue')), true);
  else if (!initial) {
    results = '<section class="box"><h2>Résultats</h2><ul class="search-results">' +
      lookupRow(longName, 'Née le 17 octobre 1986') +
      lookupRow('Simon Dupré', 'Né le 4 mai 1981', 'simon') + '</ul>' +
      (partial ? notice('Impossible de charger la page suivante', 'Les résultats précédents restent affichés.',
        actions(action('Réessayer', 'recherche-longue')), true) : actions(action('Afficher plus', 'recherche-partielle'))) + '</section>';
  }
  return staff(title('Rechercher un patient', 'Répertoire de planification · ' + practice) + bookingContext() +
    '<section class="box booking-view" aria-label="Recherche dans le cabinet">' + search +
    actions(action(pending ? 'Recherche en cours…' : 'Rechercher', pending ? '' : 'recherche-longue', 'principal', pending ? 'disabled' : ''),
      action('Inscrire un patient', 'fiche-nouvelle'), action('Retour au créneau', 'resa-initiale', 'discret')) + '</section>' +
    results, true);
}

function registrationFields(invalid) {
  const input = (name, value, attributes = '') => '<input class="etaye-champ__saisie" name="' + name + '" value="' + value + '" ' + attributes + '>';
  return '<div class="field-pair">' + field('Prénom (obligatoire)', input('firstName', 'Élise', 'autocomplete="off" required')) +
    field('Nom (obligatoire)', input('lastName', 'Renard', 'autocomplete="off" required')) + '</div>' +
    '<fieldset class="birth-date"' + (invalid ? ' aria-describedby="birth-error"' : '') +
    '><legend>Date de naissance (obligatoire)</legend><div class="birth-fields">' +
    field('Jour', input('birthDay', invalid ? '32' : '14',
      'inputmode="numeric" maxlength="2" required' + (invalid ? ' id="birth-day" aria-invalid="true" aria-describedby="birth-error"' : ''))) +
    field('Mois', input('birthMonth', '09', 'inputmode="numeric" maxlength="2" required')) +
    field('Année', input('birthYear', '1987', 'inputmode="numeric" maxlength="4" required')) + '</div>' +
    (invalid ? '<p class="field-error" id="birth-error">Saisissez un jour valide.</p>' : '') + '</fieldset>' +
    field('E-mail (facultatif)', input('email', 'elise.renard@example.test', 'type="email" autocomplete="off"')) +
    field('Téléphone (facultatif)', input('phone', '', 'type="tel" autocomplete="off"'));
}

function registration() {
  const back = actions(action('Retour au créneau', 'resa-initiale', 'discret'));
  const base = title('Inscrire un patient', 'Inscription de planification · ' + practice) + bookingContext();
  if (state === 'fiche-refus') return staff(base +
    notice('Inscription indisponible avec votre accès', 'Vous pouvez sélectionner un patient déjà inscrit ou demander l’aide d’un membre habilité.',
      actions(action('Retour au créneau', 'resa-retour-refus', 'principal')), true), true);
  if (state === 'fiche-quitter') return staff(base + notice('Quitter l’inscription ?',
    'Les modifications de cette fiche seront perdues. Le créneau restera disponible dans votre saisie si le cabinet le propose encore.',
    actions(action('Rester sur la fiche', 'fiche-nouvelle', 'principal'), action('Quitter la fiche', 'resa-initiale')), true), true);
  const invalid = state === 'fiche-validation';
  const pending = state === 'fiche-envoi';
  const uncertain = state === 'fiche-incertaine';
  const duplicate = state === 'fiche-doublon' || state === 'fiche-doublon-change';
  let noticeContent = '';
  let duplicateContent = '';
  if (invalid) {
    noticeContent = notice('Un champ est à corriger', '<a class="spec-link" href="#birth-day">Date de naissance</a>', '', true);
  }
  if (state === 'fiche-echec') noticeContent = notice('L’inscription est indisponible', 'Votre saisie est conservée.', '', true);
  if (uncertain) noticeContent = notice('L’inscription a peut-être abouti', 'Vérifiez le résultat avant de recommencer.', '', true);
  if (duplicate) {
    duplicateContent = '<section class="box"><h2>' +
      (state === 'fiche-doublon-change' ? 'Un nouveau doublon possible a été trouvé' : 'Doublon possible') +
      '</h2><p>Vérifiez les identités de ce cabinet avant de confirmer l’inscription.</p><ul class="search-results">' +
      lookupRow('Élise Renard', 'Née le 14 septembre 1987', 'elise') +
      (state === 'fiche-doublon-change' ? lookupRow('Élise Renard', 'Née le 14 septembre 1987 · e.renard@example.test', 'elise') : '') +
      '</ul>' + actions(action('Créer quand même', state === 'fiche-doublon' ? 'fiche-doublon-change' : 'resa-retour')) + '</section>';
  }
  const submit = pending
    ? actions(action('Inscription en cours…', '', 'principal', 'disabled'))
    : uncertain ? actions(action('Vérifier l’inscription', 'resa-retour', 'principal'))
      : duplicate ? '' : actions(action('Inscrire le patient', 'resa-retour', 'principal'), action('Annuler', 'fiche-quitter', 'discret'));
  const fields = '<fieldset class="birth-date etaye-pile"' + (pending || uncertain ? ' disabled' : '') +
    '><legend class="spec-meta">Identité du patient</legend>' + registrationFields(invalid) + '</fieldset>';
  return staff((pending || uncertain ? '' : back) + base + noticeContent + '<section class="box booking-view" aria-label="Identité du patient">' +
    fields + submit + '</section>' + duplicateContent, true);
}

const renderers = {
  agenda,
  detail: appointmentDetail,
  session: appointmentDetail,
  patient: ownAppointment,
  resa: bookingDialog,
  recherche: directory,
  fiche: registration,
};
root.innerHTML = renderers[state.split('-')[0]]();

function follow(target) {
  location.href = path(target).replaceAll('&amp;', '&');
}

function wireNavigation() {
  const toggle = document.querySelector('#nav-toggle');
  const nav = document.querySelector('#staff-nav');
  if (!toggle || !nav) return;
  const work = document.querySelector('#work-area');
  function setOpen(open) {
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', open ? 'Fermer le menu' : 'Ouvrir le menu');
    nav.dataset.open = String(open);
    work.inert = open;
    (open ? nav.querySelector('a') : toggle).focus();
  }
  toggle.addEventListener('click', () => setOpen(toggle.getAttribute('aria-expanded') !== 'true'));
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && toggle.getAttribute('aria-expanded') === 'true') setOpen(false);
  });
}

function wireCalendar() {
  const calendar = document.querySelector('#calendar');
  if (!calendar) return;
  const toggle = document.querySelector('#calendar-toggle');
  const view = document.querySelector('#agenda-view');
  view.addEventListener('change', () => follow(view.value));
  let month = 11;
  const weekdays = ['Lun.', 'Mar.', 'Mer.', 'Jeu.', 'Ven.', 'Sam.', 'Dim.'];
  const longDate = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'full', timeZone: 'UTC' });
  const monthLabel = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  function draw(focusDay = false) {
    const first = new Date(Date.UTC(2026, month, 1));
    const last = new Date(Date.UTC(2026, month + 1, 0)).getUTCDate();
    const offset = (first.getUTCDay() + 6) % 7;
    const cells = Array.from({ length: Math.ceil((last + offset) / 7) * 7 }, (_, index) => {
      const day = index - offset + 1;
      if (day < 1 || day > last) return '<td></td>';
      const current = month === 10 && day === 28;
      const open = month === 11 && day === 1;
      const unavailable = month !== 11 || day > 4 ? ' · Hors des dates proposées' : ' · Aucun créneau proposé';
      return '<td><button type="button" data-day="' + day + '" tabindex="' + (day === 1 ? '0' : '-1') +
        '" aria-label="' + longDate.format(new Date(Date.UTC(2026, month, day))) +
        (open ? ' · Créneaux proposés' : unavailable) + '"' + (current ? ' aria-current="date"' : '') +
        (open ? ' aria-pressed="true"' : ' aria-disabled="true"') + '>' + day + '</button></td>';
    });
    const rows = [];
    for (let index = 0; index < cells.length; index += 7) rows.push('<tr>' + cells.slice(index, index + 7).join('') + '</tr>');
    calendar.innerHTML = '<h2>Choisir une date</h2>' + actions(
      action('Mois précédent', '', 'secondaire', 'data-month="-1"'),
      action('Mois suivant', '', 'secondaire', 'data-month="1"')
    ) + '<p role="status" class="spec-status">' + monthLabel.format(first) + '</p>' +
      '<table aria-label="Jours du mois"><thead><tr>' +
      weekdays.map(day => '<th scope="col">' + day + '</th>').join('') + '</tr></thead><tbody>' +
      rows.join('') + '</tbody></table><p class="spec-meta">Flèches pour parcourir les jours. Les dates barrées n’ont pas de créneau proposé.</p>';
    if (focusDay) calendar.querySelector('[data-day="1"]').focus();
  }
  function setOpen(open, restore) {
    calendar.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    if (open) draw(true);
    else if (restore) toggle.focus();
  }
  toggle.addEventListener('click', () => setOpen(calendar.hidden, true));
  calendar.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.month) {
      month += Number(button.dataset.month);
      draw();
      calendar.querySelector('[data-month="' + button.dataset.month + '"]').focus();
    } else if (button.getAttribute('aria-disabled') !== 'true') {
      setOpen(false, true);
    }
  });
  calendar.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      setOpen(false, true);
      return;
    }
    const current = Number(event.target.dataset.day);
    if (!current) return;
    const movement = {
      ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7,
      Home: -((new Date(Date.UTC(2026, month, current)).getUTCDay() + 6) % 7),
      End: 6 - ((new Date(Date.UTC(2026, month, current)).getUTCDay() + 6) % 7),
    };
    if (!Object.hasOwn(movement, event.key)) return;
    event.preventDefault();
    const next = calendar.querySelector('[data-day="' + (current + movement[event.key]) + '"]');
    if (next) {
      event.target.tabIndex = -1;
      next.tabIndex = 0;
      next.focus();
    }
  });
  if (!calendar.hidden) draw();
}

function wireSlotChoices() {
  const group = document.querySelector('.slot-buttons');
  const next = document.querySelector('[data-slot-next]');
  if (!group || !next) return;
  next.addEventListener('click', event => {
    if (next.getAttribute('aria-disabled') === 'true') event.preventDefault();
  });
  group.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button || button.disabled) return;
    for (const option of group.querySelectorAll('button:not(:disabled)')) {
      option.setAttribute('aria-pressed', String(option === button));
    }
    next.removeAttribute('aria-disabled');
  });
}

function wireCombobox() {
  const input = document.querySelector('#lookup');
  if (!input || input.readOnly) return;
  const list = document.querySelector('#patient-options');
  const live = document.querySelector('#lookup-status');
  const options = Array.from(list.querySelectorAll('[role="option"]'));
  const pendingRefresh = ['resa-recherche-chargement', 'resa-recherche-echec', 'resa-recherche-actualiser'].includes(state);
  let active = -1;
  function markOption(index) {
    options.forEach((option, position) => option.setAttribute('aria-selected', String(position === index)));
    active = index;
    if (index < 0) input.removeAttribute('aria-activedescendant');
    else input.setAttribute('aria-activedescendant', options[index].id);
  }
  function expanded(show) {
    list.hidden = !show;
    input.setAttribute('aria-expanded', String(show));
    if (!show) markOption(-1);
  }
  function select(option) {
    input.dataset.selected = option.dataset.patient;
    input.value = people[option.dataset.patient];
    live.textContent = input.value + ' sélectionné dans ce cabinet.';
    expanded(false);
    input.focus();
  }
  input.addEventListener('input', () => {
    input.dataset.selected = '';
    const show = input.value.trim().length >= 2 && !pendingRefresh;
    markOption(-1);
    expanded(show);
    live.textContent = pendingRefresh ? 'Actualisez la recherche pour obtenir les résultats.' :
      show ? 'Deux patients trouvés.' : 'Saisissez au moins deux caractères.';
  });
  input.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !list.hidden) {
      event.preventDefault();
      event.stopPropagation();
      expanded(false);
    } else if (event.key === 'Enter' && !list.hidden && active >= 0) {
      event.preventDefault();
      select(options[active]);
    } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && input.value.trim().length >= 2 && !pendingRefresh) {
      event.preventDefault();
      expanded(true);
      const next = event.key === 'ArrowDown' ? active + 1 : active < 0 ? options.length - 1 : active - 1;
      markOption(Math.max(0, Math.min(options.length - 1, next)));
    } else if (event.key === 'Tab') {
      expanded(false);
    }
  });
  list.addEventListener('mousedown', event => event.preventDefault());
  list.addEventListener('click', event => {
    const option = event.target.closest('[role="option"]');
    if (option) select(option);
  });
}

function wireDialog() {
  const dialog = document.querySelector('.booking-dialog');
  if (!dialog) return;
  const launch = document.querySelector('#booking-launch');
  const heading = dialog.querySelector('h1');
  const closeButton = dialog.querySelector('#close-dialog');
  const dirty = ['resa-retour', 'resa-selection', 'resa-expire', 'resa-pris', 'resa-chevauchement'].includes(state);
  let edited = false;
  function open(initialFocus = heading) {
    dialog.showModal();
    initialFocus.focus({ preventScroll: true });
    dialog.scrollTop = 0;
  }
  function close() {
    if (closeButton.disabled) return;
    if (dirty || edited) {
      follow('resa-quitter');
    } else {
      dialog.close();
      launch.focus();
    }
  }
  closeButton.addEventListener('click', close);
  launch.addEventListener('click', () => open());
  dialog.addEventListener('input', () => { edited = true; });
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    close();
  });
  open(state === 'resa-recherche' ? dialog.querySelector('#lookup') : heading);
}

root.addEventListener('click', event => {
  const link = event.target.closest('[data-slot-next], [data-preserve-slot]');
  if (!link || link.getAttribute('aria-disabled') === 'true') return;
  const selectedOffer = document.querySelector('.slot-buttons [aria-pressed="true"]');
  const selectedIdentity = document.querySelector('#lookup')?.dataset.selected;
  const destination = new URL(link.href);
  if (link.hasAttribute('data-slot-next') && document.querySelector('dialog') && (!selectedIdentity || !selectedOffer)) {
    destination.searchParams.set('state', selectedIdentity ? 'resa-validation' : 'resa-patient-manquant');
  }
  if (selectedOffer) destination.searchParams.set('slot', selectedOffer.dataset.slot);
  else if (link.hasAttribute('data-preserve-slot')) destination.searchParams.set('slot', selectedSlot);
  if (selectedIdentity) destination.searchParams.set('selected', selectedIdentity);
  if (destination.searchParams.get('state') === 'detail-planification') {
    destination.searchParams.set('confirmed', 'yes');
  }
  link.href = destination.href;
});

wireNavigation();
wireCalendar();
wireSlotChoices();
wireCombobox();
wireDialog();
if (state === 'fiche-validation') document.querySelector('h1').focus();
