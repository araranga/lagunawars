import { skills } from '@lagunawars/shared';

type SkillDef = (typeof skills)[number];

/** Visual element per skill id (1-50). Client-only: drives colors and shapes, never gameplay. */
export type Element = 'steel' | 'fire' | 'ice' | 'lightning' | 'poison' | 'void' | 'earth' | 'holy' | 'blood' | 'wind' | 'light';

const ELEMENT_BY_ID: Element[] = [
  // 1-10 melee
  'steel', 'steel', 'steel', 'steel', 'blood', 'steel', 'steel', 'blood', 'steel', 'earth',
  // 11-20 ranged
  'fire', 'ice', 'lightning', 'poison', 'steel', 'steel', 'steel', 'steel', 'void', 'light',
  // 21-30 area
  'fire', 'ice', 'fire', 'poison', 'lightning', 'void', 'steel', 'steel', 'earth', 'steel',
  // 31-40 mobility
  'wind', 'void', 'earth', 'earth', 'wind', 'void', 'wind', 'steel', 'void', 'void',
  // 41-50 support
  'holy', 'holy', 'holy', 'blood', 'holy', 'void', 'wind', 'light', 'blood', 'blood',
];

export interface Palette {
  core: number;
  glow: number;
  particle: number;
}

const PALETTES: Record<Element, Palette> = {
  steel: { core: 0xffffff, glow: 0xbfd8ff, particle: 0xe6eef7 },
  fire: { core: 0xffe9a8, glow: 0xff6a1a, particle: 0xff8a3a },
  ice: { core: 0xf2fbff, glow: 0x7fd4ff, particle: 0xbfeaff },
  lightning: { core: 0xffffff, glow: 0xffe44d, particle: 0xfff27a },
  poison: { core: 0xd8ff8a, glow: 0x4fbf3a, particle: 0x8ee05a },
  void: { core: 0xe6ccff, glow: 0x7a3cff, particle: 0xa66bff },
  earth: { core: 0xe8d7a8, glow: 0x9a7a4a, particle: 0xb89a6a },
  holy: { core: 0xffffff, glow: 0xffe27a, particle: 0xfff0b0 },
  blood: { core: 0xffc2c2, glow: 0xd7262c, particle: 0xff4d4d },
  wind: { core: 0xeafff7, glow: 0x7fe9c0, particle: 0xbaf7dc },
  light: { core: 0xffffff, glow: 0xfff3b0, particle: 0xffffff },
};

const byName = new Map<string, SkillDef>(skills.map(s => [s.name.toLowerCase(), s]));

export function skillElement(skillId: number): Element {
  return ELEMENT_BY_ID[skillId - 1] ?? 'steel';
}

export function elementPalette(element: Element): Palette {
  return PALETTES[element];
}

export function skillByName(name: string | undefined): SkillDef | undefined {
  return name ? byName.get(name.toLowerCase()) : undefined;
}
