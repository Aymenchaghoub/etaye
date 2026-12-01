const reviewOptions = {
  approve: 'J’approuve les maquettes présentées.',
  revise: 'Je demande des modifications avant approbation.',
  hold: 'Je reporte l’approbation.',
};

const sampleList = document.querySelector('#review-sample');
const labels = Object.assign({}, ...Object.values(storyStates));
for (const stateId of riskSample) {
  const item = document.createElement('li');
  const link = document.createElement('a');
  link.href = 'specimen.html?state=' + stateId;
  link.textContent = labels[stateId];
  item.append(link);
  sampleList.append(item);
}

const decision = document.querySelector('#design-decision');
const answerBlock = document.querySelector('#answer-block');
const answer = document.querySelector('#answer');
decision.addEventListener('input', () => { answerBlock.hidden = true; });
decision.addEventListener('submit', event => {
  event.preventDefault();
  const choice = new FormData(decision).get('decision');
  const notes = document.querySelector('#notes').value.trim();
  answer.value = 'Revue design · Story 4.4 · Version 1 · Présence S-16 et I-13. ' +
    reviewOptions[choice] + (notes ? '\n' + notes : '') + '\nMa décision sur le développement sera donnée séparément.';
  answerBlock.hidden = false;
  answer.focus();
  answer.select();
});
