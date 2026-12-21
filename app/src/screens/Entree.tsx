import { useEffect } from 'react';

/**
 * Écran d'entrée sobre (en attendant l'écran animé à définir avec Adam) : le nom en Cinzel, en fondu.
 */
export function Entree({ onDone }: { onDone: () => void }) {
  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const t = setTimeout(onDone, reduce ? 200 : 1700);
    const skip = () => onDone();
    window.addEventListener('keydown', skip);
    window.addEventListener('pointerdown', skip);
    return () => {
      clearTimeout(t);
      window.removeEventListener('keydown', skip);
      window.removeEventListener('pointerdown', skip);
    };
  }, [onDone]);
  return (
    <div className="entree" aria-label="Squelette">
      <div className="entree-nom">Squelette</div>
      <div className="entree-trait" />
    </div>
  );
}
