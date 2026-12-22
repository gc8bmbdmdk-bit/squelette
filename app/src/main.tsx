import { createRoot } from 'react-dom/client';
import './theme/theme.css';
import './theme/app.css';
import './theme/partie.css';
import './theme/ambiance.css';
import './theme/ia.css';
import { App } from './App';
import { applyUiScale, prefs } from './state/prefs';
import { audio } from './audio/engine';

applyUiScale(prefs.uiScale());
// Les navigateurs exigent un geste avant de jouer du son : le premier clic (« Entrer ») le débloque.
for (const ev of ['pointerdown', 'keydown'] as const) window.addEventListener(ev, () => audio.unlock(), { capture: true });
createRoot(document.getElementById('root')!).render(<App />);
