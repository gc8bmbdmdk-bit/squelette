import { useEffect, useState } from 'react';
import { SyncClient } from '../net/sync';
import { prefs } from '../state/prefs';
import { useSnapshot } from '../state/hooks';
import { Rejoindre } from './Rejoindre';
import { Plateau } from './Plateau';

export function TableRoute({ tableId, params }: { tableId: string; params: URLSearchParams }) {
  const [key, setKey] = useState<string | null>(() => {
    const k = params.get('k');
    if (k && k.length >= 16) prefs.setKey(tableId, k);
    return prefs.getKey(tableId);
  });
  const [isNew] = useState(() => params.get('nouvelle') === '1');
  const [notice, setNotice] = useState('');

  // La clé ne reste pas dans la barre d'adresse (on ne la montre pas par erreur en partageant l'écran).
  useEffect(() => {
    if (params.has('k') || params.has('nouvelle')) history.replaceState(null, '', `#/t/${tableId}`);
  }, [params, tableId]);

  if (!key)
    return (
      <Rejoindre
        tableId={tableId}
        notice={notice}
        onJoined={(k) => {
          prefs.setKey(tableId, k);
          setKey(k);
        }}
      />
    );
  return (
    <Connected
      key={key}
      tableId={tableId}
      tableKey={key}
      isNew={isNew}
      onBadKey={(why) => {
        prefs.forgetKey(tableId);
        setNotice(why === 'exclu' ? 'Le MJ t’a retiré de cette table.' : 'Ton accès à cette table a changé. Entre à nouveau avec ton pseudo, ou demande ton lien au MJ.');
        setKey(null);
      }}
    />
  );
}

function Connected({ tableId, tableKey, isNew, onBadKey }: { tableId: string; tableKey: string; isNew: boolean; onBadKey: (why: 'cle-invalide' | 'exclu') => void }) {
  const [client] = useState(() => new SyncClient(tableId, tableKey));
  useEffect(() => () => client.destroy(), [client]);
  const snap = useSnapshot(client);
  useEffect(() => {
    if (snap.fatal) onBadKey(snap.fatal);
  }, [snap.fatal, onBadKey]);
  useEffect(() => {
    if (snap.me && snap.tableName) prefs.touchRecent({ id: tableId, name: snap.tableName, role: snap.me.role });
  }, [snap.me?.role, snap.tableName, tableId, snap.me]);
  return <Plateau client={client} isNew={isNew} />;
}
