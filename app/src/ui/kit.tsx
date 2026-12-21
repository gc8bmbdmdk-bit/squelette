import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from './icons';

export function Sep() {
  return (
    <div className="losange-sep" aria-hidden="true">
      <i />
    </div>
  );
}

export function Modal({ title, children, onClose, wide, labelledBy }: { title: string; children: ReactNode; onClose?: () => void; wide?: boolean; labelledBy?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const el = ref.current;
    el?.querySelector<HTMLElement>('input, button.btn, select, textarea')?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeRef.current?.();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <div className="voile ui" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div ref={ref} className="cadre fenetre" role="dialog" aria-modal="true" aria-label={labelledBy ? undefined : title} aria-labelledby={labelledBy} style={wide ? { width: 'min(860px, calc(100vw / var(--ui) - 40px))' } : undefined}>
        {onClose && (
          <button className="fermer" aria-label="Fermer" onClick={onClose} style={{ position: 'absolute', right: 18, top: 16, width: 36, height: 36, display: 'grid', placeItems: 'center', color: 'var(--texte-2)' }}>
            <span style={{ width: 20, height: 20, display: 'block' }}>{Icon.fermer()}</span>
          </button>
        )}
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  );
}

/** Champ en lecture seule avec bouton « Copier ». */
export function CopyField({ value, label, testId }: { value: string; label: string; testId?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="champ">
      <span>{label}</span>
      <div style={{ display: 'flex', gap: 8 }}>
        <input type="text" readOnly value={value} data-testid={testId} onFocus={(e) => e.currentTarget.select()} style={{ flex: 1, fontSize: 15, minWidth: 0 }} />
        <button
          className="btn"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(value);
            } catch {
              /* le champ reste sélectionnable */
            }
            setCopied(true);
            setTimeout(() => setCopied(false), 1600);
          }}
        >
          {copied ? 'Copié' : 'Copier'}
        </button>
      </div>
    </div>
  );
}

export function Medallion({ letter, kind = 'pj', image, size = 46 }: { letter: string; kind?: string; image?: string | null; size?: number }) {
  return (
    <span className={`medaillon ${kind}`} style={{ width: size, height: size, fontSize: size * 0.4, backgroundImage: image ? `url(${image})` : undefined }} aria-hidden="true">
      {image ? '' : letter.slice(0, 1).toUpperCase()}
    </span>
  );
}

export function download(name: string, data: Blob) {
  const url = URL.createObjectURL(data);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function slug(s: string) {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'table';
}
