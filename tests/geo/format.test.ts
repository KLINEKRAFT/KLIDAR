import { formatCoord } from '../../src/geo/format';

it('decimal', () => expect(formatCoord(36.15, -95.99, 'dec')).toBe('36.15000 N  95.99000 W'));
it('degrees, minutes, seconds', () => expect(formatCoord(36.15, -95.99, 'dms')).toBe(`36°09'00.0" N  95°59'24.0" W`));
it('UTM with zone', () => expect(formatCoord(36.15, -95.99, 'utm')).toMatch(/^15S \d{6} E \d{7} N$/));
it('decimal with fewer places for the map readout', () => expect(formatCoord(36.15, -95.99, 'dec', 4)).toBe('36.1500 N  95.9900 W'));
