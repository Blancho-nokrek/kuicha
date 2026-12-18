import type { HeroId } from '../../shared/mobaTypes';

export const TITLE_KEYART_URL = '/src/assets/images/title_keyart_1797608675437.jpg';

export const HERO_PORTRAITS: Record<HeroId, string> = {
  kaelen: '/src/assets/images/hero_kaelen_1797608680249.jpg',
  lyra: '/src/assets/images/hero_lyra_1797608678182.jpg',
  ignis: '/src/assets/images/hero_ignis_1797608677179.jpg',
  bram: '/src/assets/images/hero_bram_1797608678079.jpg',
  vex: '/src/assets/images/hero_vex_1797608680861.jpg',
};

const imageCache: Partial<Record<HeroId, HTMLImageElement>> = {};

export function preloadHeroPortraits(): void {
  (Object.keys(HERO_PORTRAITS) as HeroId[]).forEach((heroId) => {
    if (imageCache[heroId]) return;
    const img = new Image();
    img.src = HERO_PORTRAITS[heroId];
    imageCache[heroId] = img;
  });
}

export function getHeroPortraitImage(heroId: HeroId): HTMLImageElement | null {
  const img = imageCache[heroId];
  if (img && img.complete && img.naturalWidth > 0) {
    return img;
  }
  return null;
}
