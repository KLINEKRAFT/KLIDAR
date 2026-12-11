import { THEMES } from '../../src/theme/themes';
import { applyTheme, savedTheme } from '../../src/theme/apply';

test('gunmetal tokens match spec', () => {
  expect(THEMES.gunmetal).toMatchObject({ bg: '#0B0F14', text: '#E6ECF3', accent: '#D9E8FF' });
  expect(Object.keys(THEMES)).toEqual(['gunmetal', 'nightops', 'olive', 'basalt']);
});

test('other scheme accents match spec', () => {
  expect(THEMES.nightops.accent).toBe('#8FE7F2');
  expect(THEMES.olive.accent).toBe('#ECE6D2');
  expect(THEMES.basalt.accent).toBe('#B7A9FF');
});

test('applyTheme sets css variables and remembers the choice', () => {
  applyTheme('olive');
  expect(document.documentElement.style.getPropertyValue('--accent')).toBe('#ECE6D2');
  expect(savedTheme()).toBe('olive');
});

test('applyTheme survives storage that throws', () => {
  const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
  expect(() => applyTheme('basalt')).not.toThrow();
  expect(document.documentElement.style.getPropertyValue('--accent')).toBe('#B7A9FF');
  spy.mockRestore();
});

test('savedTheme ignores unknown stored values', () => {
  localStorage.setItem('klidar.theme', 'neon');
  expect(savedTheme()).toBe('gunmetal');
});
