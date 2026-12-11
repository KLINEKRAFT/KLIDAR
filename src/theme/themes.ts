export type ThemeId = 'gunmetal' | 'nightops' | 'olive' | 'basalt';

export interface Theme {
  name: string;
  bg: string;
  panel: string;
  text: string;
  dim: string;
  line: string;
  accent: string;
  terrainLo: [number, number, number];
  terrainHi: [number, number, number];
}

export const THEMES: Record<ThemeId, Theme> = {
  gunmetal: {
    name: 'Gunmetal', bg: '#0B0F14', panel: 'rgba(14, 19, 26, 0.9)', text: '#E6ECF3',
    dim: 'rgba(214, 226, 240, 0.58)', line: 'rgba(214, 226, 240, 0.13)', accent: '#D9E8FF',
    terrainLo: [12, 16, 22], terrainHi: [140, 156, 176],
  },
  nightops: {
    name: 'Night ops', bg: '#0B0C0C', panel: 'rgba(9, 10, 10, 0.9)', text: '#ECEEE9',
    dim: 'rgba(236, 238, 233, 0.6)', line: 'rgba(236, 238, 233, 0.13)', accent: '#8FE7F2',
    terrainLo: [16, 17, 17], terrainHi: [168, 172, 170],
  },
  olive: {
    name: 'Olive drab', bg: '#12140D', panel: 'rgba(18, 20, 13, 0.9)', text: '#ECE8DC',
    dim: 'rgba(232, 228, 210, 0.6)', line: 'rgba(232, 228, 210, 0.13)', accent: '#ECE6D2',
    terrainLo: [18, 20, 13], terrainHi: [150, 152, 124],
  },
  basalt: {
    name: 'Basalt', bg: '#141210', panel: 'rgba(20, 18, 17, 0.9)', text: '#EFEBE6',
    dim: 'rgba(239, 235, 230, 0.6)', line: 'rgba(239, 235, 230, 0.13)', accent: '#B7A9FF',
    terrainLo: [20, 18, 16], terrainHi: [168, 158, 146],
  },
};

export function isThemeId(v: unknown): v is ThemeId {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(THEMES, v);
}
