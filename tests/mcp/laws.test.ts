// @vitest-environment node
import { lawsFor, stateFor } from '../../mcp/laws';

describe('laws for an area', () => {
  it('finds Oklahoma and Florida by a rough box, and nothing elsewhere', () => {
    expect(stateFor([-96.0, 36.0, -95.9, 36.1])).toBe('OK');
    expect(stateFor([-81.76, 29.18, -81.71, 29.23])).toBe('FL');
    expect(stateFor([-90.2, 38.6, -90.1, 38.7])).toBeNull();
  });

  it('Oklahoma notes name the state laws, ARPA and the Survey phone', () => {
    const t = lawsFor('OK').join('\n');
    expect(t).toContain('21 O.S. 1168');
    expect(t).toContain('53 O.S. 361');
    expect(t).toContain('ARPA');
    expect(t).toContain('(405) 325-7211');
    expect(t).toMatch(/never dig/i);
  });

  it('Florida notes name 872.05 and the Division of Historical Resources', () => {
    const t = lawsFor('FL').join('\n');
    expect(t).toContain('872.05');
    expect(t).toContain('Division of Historical Resources');
    expect(t).toContain('ARPA');
  });

  it('other states fall back to ARPA and the State Historic Preservation Office', () => {
    const t = lawsFor(null).join('\n');
    expect(t).toContain('ARPA');
    expect(t).toContain('State Historic Preservation Office');
    expect(t).toMatch(/never dig/i);
  });
});
