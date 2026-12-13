import './styles.css';
import { icon } from './app/icons.js';
import { initializeAppState } from './app/state.js';
import { createDictionaryStore } from './localization/index.js';
import { runEvaluationSuite, exportEvaluationJson, exportEvaluationCsv } from './evaluation/index.js';
import { mountTranslatorView } from './views/translatorView.js';
import { mountProposalView } from './views/proposalView.js';
import { mountGlossaryView } from './views/glossaryView.js';
import { mountPacksView } from './views/packsView.js';
import { mountEvaluationView } from './views/evaluationView.js';

const tabs = document.querySelectorAll('.nav-tab');
const panels = {
  translator: document.getElementById('view-translator'),
  proposals: document.getElementById('view-proposals'),
  glossary: document.getElementById('view-glossary'),
  packs: document.getElementById('view-packs'),
  evaluation: document.getElementById('view-evaluation'),
};

const descriptions = {
  translator: 'Translate text locally with domain terminology and protected values.',
  proposals: 'Localize a reusable template, then render it for a customer.',
  glossary: 'Manage preferred translations, exact terms and regional service labels.',
  packs: 'Manage local language files, shared models and integrity checks.',
  evaluation: 'Compare recorded offline runs across six translation directions.',
};
const menu = document.querySelector('#menu');
const shade = document.querySelector('#shade');
const side = document.querySelector('#sidebar');
const mobile = matchMedia('(max-width: 900px)');
for (const target of document.querySelectorAll('[data-icon], [data-tab]')) {
  target.insertAdjacentHTML('afterbegin', icon(target.dataset.icon || target.dataset.tab));
}
function drawer(open) {
  menu.setAttribute('aria-expanded', String(open));
  side.classList.toggle('open', open);
  side.inert = mobile.matches && !open;
  shade.hidden = !open;
  document.querySelector('.app-shell').inert = open;
  if (open) side.querySelector('.active').focus();
}
menu.onclick = () => drawer(true);
shade.onclick = () => { drawer(false); menu.focus(); };
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !shade.hidden) shade.click();
});
mobile.addEventListener('change', () => drawer(false));
drawer(false);

function switchTab(name) {
  const title = document.querySelector('[data-tab="' + name + '"]').textContent.trim();
  document.title = 'LocalLingo | ' + title;
  document.querySelector('#workspace').textContent = title;
  document.querySelector('#crumb').textContent = title;
  document.querySelector('#subtitle').textContent = descriptions[name];
  drawer(false);
  if (mobile.matches) menu.focus({ preventScroll: true });
  window.scrollTo(0, 0);
  for (const btn of tabs) {
    if (btn.dataset.tab === name) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
    btn.classList.toggle('active', btn.getAttribute('data-tab') === name);
  }
  for (const [key, panel] of Object.entries(panels)) {
    panel.hidden = key !== name;
  }
}

for (const btn of tabs) {
  btn.addEventListener('click', () => {
    switchTab(btn.getAttribute('data-tab'));
  });
}

switchTab('translator');
async function bootstrap() {
  const state = await initializeAppState();

  mountTranslatorView(panels.translator, state);
  mountProposalView(panels.proposals, state);
  mountGlossaryView(panels.glossary, state);
  mountPacksView(panels.packs, state);
  mountEvaluationView(panels.evaluation, state);

  document.querySelector('#startup').remove();
  function updateOffline() {
    const ready = ['ml', 'hi'].filter(locale =>
      ['en-' + locale, locale + '-en'].every(dir => state.packManager.isDirectionReady(dir, 'indictrans2').ready));
    const badge = document.querySelector('#offline');
    badge.className = 'badge ' + (ready.length === 2 ? 'good' : 'attention');
    badge.textContent = ready.length === 2 ? 'Offline ready' : ready.length ? ready[0].toUpperCase() + ' ready' : 'Check packs';
    badge.title = 'English language pairs available locally: ' + (ready.join(', ') || 'none');
  }
  state.subscribe(updateOffline);
  updateOffline();
  state.engine.subscribe(({ loadingModel, loadedModels, activeEngineFamily, modelStatus }) => {
    const label = document.querySelector('#global-model');
    label.textContent = loadingModel ? 'Loading model...' : !loadedModels.length ? 'Model unloaded'
      : activeEngineFamily === 'indictrans2' ? 'IndicTrans2 loaded'
      : activeEngineFamily === 'marianmt' ? 'MarianMT loaded' : 'Model loaded';
    label.title = modelStatus;
  });

  // Expose APIs for automated offline browser verification
  window.__localLingoEngine = state.engine;
  window.__localLingo = {
    engine: state.engine,
    state,
    createDictionaryStore,
    runEvaluationSuite,
    exportEvaluationJson,
    exportEvaluationCsv,
  };
}

bootstrap().catch((err) => {
  console.error('Failed to initialize LocalLingo:', err);
  const message = document.querySelector('#startup');
  message.className = 'banner-error';
  message.textContent = 'Could not initialize local assets. ' + err.message;
});
