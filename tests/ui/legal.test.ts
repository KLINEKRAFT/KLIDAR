import { legalRules, OAS_PHONE } from '../../src/ui/legal';

// KL-040. The privacy line must be true: finds are stored in Colin's private account and a scan
// reads public elevation data, so "nothing leaves this phone" was not accurate.
test('the privacy rule says what is stored and sent, and does not claim everything stays on the phone', () => {
  const t = legalRules().textContent!;
  expect(t).not.toMatch(/nothing leaves this phone/i);
  expect(t).toMatch(/never shares/i);
  expect(t).toMatch(/private account/i);
  expect(t).toMatch(/public elevation/i);
  expect(t).toMatch(/unless you export it yourself/i);
});

test('the legal rules still name the three laws, the no-digging rule and the reporting number', () => {
  const t = legalRules().textContent!;
  expect(t).toContain('21 O.S. 1168');
  expect(t).toContain('53 O.S. 361');
  expect(t).toContain('ARPA');
  expect(t).toMatch(/never dig/i);
  expect(t).toContain(OAS_PHONE);
});
