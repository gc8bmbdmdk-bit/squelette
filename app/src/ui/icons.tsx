/** Icônes dessinées (SVG), jamais d'emojis. Trait de 1,6 px, angles vifs. */
import type { ReactElement } from 'react';

const P = (d: string) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="square" aria-hidden="true">
    <path d={d} />
  </svg>
);

export const Icon: Record<string, () => ReactElement> = {
  deplacer: () => P('M12 2v20M2 12h20M12 2l-3 3M12 2l3 3M12 22l-3-3M12 22l3-3M2 12l3-3M2 12l3 3M22 12l-3-3M22 12l-3 3'),
  mesurer: () => P('M3 17L17 3l4 4L7 21zM7 13l2 2M10 10l2 2M13 7l2 2'),
  pointer: () => P('M12 3v4M12 17v4M3 12h4M17 12h4M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6'),
  grille: () => P('M3 3h18v18H3zM9 3v18M15 3v18M3 9h18M3 15h18'),
  jeton: () => P('M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10'),
  carte: () => P('M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15'),
  options: () => P('M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M14 4v4M8 10v4M16 16v4'),
  plus: () => P('M12 4v16M4 12h16'),
  forme: () => P('M12 3l3 5 6 1-4 4 1 6-6-3-6 3 1-6-4-4 6-1z'),
  dupliquer: () => P('M8 8h12v12H8zM4 16V4h12'),
  oeilBarre: () => P('M2 12s4-7 10-7c2 0 4 .8 5.5 2M22 12s-4 7-10 7c-2 0-4-.8-5.5-2M3 21L21 3M9.5 9.5a3.5 3.5 0 0 0 5 5'),
  epees: () => P('M4 4l9 9M4 4v3l8 8M4 4h3l8 8M20 4l-9 9M20 4v3l-8 8M20 4h-3l-8 8M7 15l-3 3 2 2 3-3M17 15l3 3-2 2-3-3'),
  oeil: () => P('M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6'),
  main: () => P('M7 11V5a1.5 1.5 0 0 1 3 0v5M10 10V4a1.5 1.5 0 0 1 3 0v6M13 10V5a1.5 1.5 0 0 1 3 0v6M16 11V8a1.5 1.5 0 0 1 3 0v7c0 4-3 6-6 6s-5-1-7-4l-2-4a1.5 1.5 0 0 1 2.5-1.5L7 14'),
  cadenas: () => P('M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4'),
  corbeille: () => P('M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6'),
  fiche: () => P('M5 3h11l3 3v15H5zM8 9h8M8 13h8M8 17h5'),
  fermer: () => P('M5 5l14 14M19 5L5 19'),
  copier: () => P('M8 8h12v12H8zM4 16V4h12'),
  telecharger: () => P('M12 3v12M7 10l5 5 5-5M4 19h16'),
  zoomPlus: () => P('M10 4a6 6 0 1 0 0 12 6 6 0 0 0 0-12M20 20l-5.5-5.5M10 7v6M7 10h6'),
  zoomMoins: () => P('M10 4a6 6 0 1 0 0 12 6 6 0 0 0 0-12M20 20l-5.5-5.5M7 10h6'),
  cadrer: () => P('M3 8V3h5M16 3h5v5M21 16v5h-5M8 21H3v-5'),
  scene: () => P('M3 5h18v14H3zM3 15l5-5 4 4 3-3 6 6'),
  suivant: () => P('M5 5l7 7-7 7M12 5l7 7-7 7'),
  joueurs: () => P('M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M2 21c0-4 3-7 7-7s7 3 7 7M16 3a4 4 0 0 1 0 8M18 14c2.5 1 4 3.5 4 7'),
  mur: () => P('M3 5h18v14H3zM3 10h18M3 15h18M9 5v5M15 5v5M6 10v5M12 10v5M18 10v5M9 15v4M15 15v4'),
  brouillard: () => P('M3 9h12a3 3 0 1 0-3-3M3 14h16a3 3 0 1 1-3 3M3 19h7'),
  porte: () => P('M6 21V3h10v18M4 21h16M13 12h0.5'),
  rotation: () => P('M20 12a8 8 0 1 1-3-6.2M20 4v5h-5'),
  son: () => P('M4 9h4l5-4v14l-5-4H4zM16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11'),
  sonCoupe: () => P('M4 9h4l5-4v14l-5-4H4zM16 9l5 6M21 9l-5 6'),
  zoneSon: () => P('M12 12h0.5M8 8a5.5 5.5 0 0 0 0 8M16 8a5.5 5.5 0 0 1 0 8M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14'),
  lumiere: () => P('M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.8.8 1 1.5 1 2.5h6c0-1 .2-1.7 1-2.5A6 6 0 0 0 12 3'),
  lune: () => P('M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5'),
  module: () => P('M4 8h4V6a2 2 0 1 1 4 0v2h4v4h2a2 2 0 1 1 0 4h-2v4H4v-4h2a2 2 0 1 0 0-4H4z'),
  livre: () => P('M4 4h7a2 2 0 0 1 2 2v14a2 2 0 0 0-2-2H4zM20 4h-5a2 2 0 0 0-2 2v14a2 2 0 0 1 2-2h5z'),
  souffleur: () => P('M4 5h16v11H9l-5 4zM8 9h8M8 12h5'),
};

/** Losange rouge à liseré argent, motif récurrent de l'identité. */
export function Losange({ size = 10 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 10 10" aria-hidden="true">
      <path d="M5 0L10 5L5 10L0 5Z" fill="#c8143a" stroke="#d3d6db" strokeWidth=".8" />
    </svg>
  );
}
