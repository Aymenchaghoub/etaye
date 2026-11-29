const state = document.querySelector('#state');
const size = document.querySelector('#size');
const theme = document.querySelector('#theme');
const preview = document.querySelector('#preview');
const frame = document.querySelector('#frame');
const open = document.querySelector('#open');

for (const [family, states] of Object.entries(storyStates)) {
  const group = document.createElement('optgroup');
  group.label = family;
  for (const [key, label] of Object.entries(states)) group.append(new Option(label, key));
  state.append(group);
}

function fitPreview() {
  const [width, height] = size.value.split(',').map(Number);
  const scale = Math.min(1, preview.clientWidth / width);
  frame.style.width = width + 'px';
  frame.style.height = height + 'px';
  frame.style.transform = 'scale(' + scale + ')';
  preview.style.height = height * scale + 'px';
}

function updatePreview() {
  document.documentElement.dataset.theme = theme.value;
  const query = new URLSearchParams({ state: state.value, theme: theme.value });
  frame.src = 'specimen.html?' + query;
  frame.title = 'Maquette · ' + state.selectedOptions[0].text;
  open.href = frame.src;
  fitPreview();
}

document.querySelector('#gallery-controls').addEventListener('change', updatePreview);
window.addEventListener('resize', fitPreview);
if (window.innerWidth <= 760) size.value = '390,844';
updatePreview();
