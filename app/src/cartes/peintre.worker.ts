import type { MapLayout } from '@squelette/shared';
import { paintMap } from './peintre';

/** Dessine la carte hors de la page, pour que le plateau reste fluide, et rend une image WebP. */
self.onmessage = async (e: MessageEvent<MapLayout>) => {
  const p = paintMap(e.data);
  const canvas = new OffscreenCanvas(p.width, p.height);
  canvas.getContext('2d')!.putImageData(new ImageData(p.data, p.width, p.height), 0, 0);
  self.postMessage(await canvas.convertToBlob({ type: 'image/webp', quality: 0.9 }));
};
