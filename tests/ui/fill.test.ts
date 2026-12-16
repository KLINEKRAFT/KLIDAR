import { appHeight, mountFill } from '../../src/ui/fill';

describe('appHeight', () => {
  it('in a home-screen app shorter than the screen, gives the full screen height', () => {
    expect(appHeight({ standalone: true, innerW: 393, innerH: 797, screenW: 393, screenH: 852 })).toBe(852);
  });
  it('uses the long side in landscape', () => {
    expect(appHeight({ standalone: true, innerW: 852, innerH: 340, screenW: 393, screenH: 852 })).toBe(393);
  });
  it('leaves the browser alone: its toolbars really do take that space', () => {
    expect(appHeight({ standalone: false, innerW: 393, innerH: 659, screenW: 393, screenH: 852 })).toBeNull();
  });
  it('leaves a home-screen app that already fills the screen alone', () => {
    expect(appHeight({ standalone: true, innerW: 393, innerH: 852, screenW: 393, screenH: 852 })).toBeNull();
  });
  it('leaves a large gap alone: that is the keyboard, not the bug', () => {
    expect(appHeight({ standalone: true, innerW: 393, innerH: 500, screenW: 393, screenH: 852 })).toBeNull();
  });
});

test('mountFill sets the class and height on the root, and clears them when not needed', () => {
  const root = document.documentElement;
  let env = { standalone: true, innerW: 393, innerH: 797, screenW: 393, screenH: 852 };
  const update = mountFill(window, () => env);
  expect(root.classList.contains('fill-screen')).toBe(true);
  expect(root.style.getPropertyValue('--app-h')).toBe('852px');
  env = { ...env, innerH: 852 };
  update();
  expect(root.classList.contains('fill-screen')).toBe(false);
  expect(root.style.getPropertyValue('--app-h')).toBe('');
});
