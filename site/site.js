const screens = [...document.querySelectorAll('[data-image]')];
const preview = document.querySelector('#preview');
const zoom = document.querySelector('#zoom');
const viewer = document.querySelector('dialog');
const enlarged = viewer.querySelector('img');
let current = 0;

function showScreen(index) {
  current = (index + screens.length) % screens.length;
  const {image, alt} = screens[current].dataset;
  preview.src = 'screenshots/' + image + '.png';
  preview.alt = alt;
  zoom.href = preview.src;
  zoom.setAttribute('aria-label', 'Ampliar imagem de ' + screens[current].textContent);
  screens.forEach((button, i) => button.setAttribute('aria-pressed', String(i === current)));
  if (viewer.open) {
    enlarged.src = preview.src;
    enlarged.alt = alt;
  }
}

screens.forEach((button, index) => button.addEventListener('click', () => showScreen(index)));
zoom.addEventListener('click', event => {
  if (!viewer.showModal || event.ctrlKey || event.metaKey || event.shiftKey) return;
  event.preventDefault();
  viewer.showModal();
  showScreen(current);
});
viewer.querySelector('.close').addEventListener('click', () => viewer.close());
viewer.querySelector('.prev').addEventListener('click', () => showScreen(current - 1));
viewer.querySelector('.next').addEventListener('click', () => showScreen(current + 1));
viewer.addEventListener('keydown', event => {
  if (event.key === 'ArrowLeft') showScreen(current - 1);
  if (event.key === 'ArrowRight') showScreen(current + 1);
});
viewer.addEventListener('click', event => {
  if (event.target === viewer) viewer.close();
});

function revealAnchor() {
  if (location.hash === '#seguranca') document.getElementById('seguranca').open = true;
}
window.addEventListener('hashchange', revealAnchor);
revealAnchor();

// Download links also work when the GitHub API is unavailable.
async function showRelease() {
  try {
    const response = await fetch('https://api.github.com/repos/Kntt9/KNT-Manager/releases/latest');
    if (!response.ok) return;
    const release = await response.json();
    if (release.tag_name) document.querySelector('[data-version]').textContent = release.tag_name;
  } catch {
    // Keep the version bundled with this page.
  }
}
showRelease();
