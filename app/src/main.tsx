import { createRoot } from 'react-dom/client';
import './theme/theme.css';
import './theme/app.css';
import './theme/partie.css';
import { App } from './App';
import { applyUiScale, prefs } from './state/prefs';

applyUiScale(prefs.uiScale());
createRoot(document.getElementById('root')!).render(<App />);
