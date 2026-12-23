import { describe, expect, it } from 'vitest';
import { expandWord, parseQuery, scoreText } from './soundsearch';

describe('recherche de sons en français', () => {
  it('traduit les mots français, avec accents et pluriels', () => {
    expect(expandWord('épées')).toContain('sword');
    expect(expandWord('forêt')).toContain('forest');
    expect(expandWord('Tonnerre')).toContain('thunder');
  });
  it('ne confond pas les mots courts', () => {
    expect(expandWord('merci')).not.toContain('sea');
    expect(expandWord('mer')).toContain('sea');
  });
  it('demande tous les mots et ignore les petits mots', () => {
    const q = parseQuery('porte de bois');
    expect(q).toHaveLength(2);
    expect(scoreText(q, 'Wooden door squeak')).toBeGreaterThan(0);
    expect(scoreText(q, 'Metal door')).toBe(0);
  });
  it('« dés » trouve les dés', () => {
    expect(scoreText(parseQuery('dés'), 'Dice roll')).toBeGreaterThan(0);
  });
  it('classe la traduction exacte avant les mots voisins', () => {
    const q = parseQuery('bateau');
    expect(scoreText(q, 'Boat ride')).toBeGreaterThan(scoreText(q, 'Space ship'));
  });
  it('garde le mot tapé devant quand il est le même en anglais', () => {
    const q = parseQuery('dragon');
    expect(scoreText(q, 'Dragon breath')).toBeGreaterThan(scoreText(q, 'Roar 01'));
  });
  it('classe le titre avant les mots-clés', () => {
    const q = parseQuery('loup');
    expect(scoreText(q, 'Wolf howl')).toBeGreaterThan(scoreText(q, 'Night', 'wolf'));
  });
});
