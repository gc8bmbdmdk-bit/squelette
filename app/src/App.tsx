import { useEffect, useState } from 'react';
import { Accueil } from './screens/Accueil';
import { Composants } from './screens/Composants';
import { TableRoute } from './screens/TableRoute';
import { Entree } from './screens/Entree';

export interface Route {
  name: 'accueil' | 'table' | 'composants';
  tableId?: string;
  params: URLSearchParams;
}

export function parseHash(hash: string): Route {
  const h = hash.replace(/^#/, '');
  const [path, query = ''] = h.split('?');
  const params = new URLSearchParams(query);
  const parts = path.split('/').filter(Boolean);
  if (parts[0] === 't' && parts[1]) return { name: 'table', tableId: parts[1], params };
  if (parts[0] === 'composants') return { name: 'composants', params };
  return { name: 'accueil', params };
}

export function go(path: string) {
  location.hash = path;
}

let introShown = false;

export function App() {
  const [route, setRoute] = useState(() => parseHash(location.hash));
  const [intro, setIntro] = useState(() => !introShown && parseHash(location.hash).name === 'accueil');
  useEffect(() => {
    const on = () => setRoute(parseHash(location.hash));
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  if (intro)
    return (
      <Entree
        onDone={() => {
          introShown = true;
          setIntro(false);
        }}
      />
    );
  if (route.name === 'composants') return <Composants />;
  if (route.name === 'table' && route.tableId) return <TableRoute key={route.tableId} tableId={route.tableId} params={route.params} />;
  return <Accueil />;
}
