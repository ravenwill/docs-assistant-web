import { validateQuestion } from './question';

describe('validateQuestion', () => {
  it('requires a question', () => {
    expect(validateQuestion('')).toBe('Please enter a question.');
    expect(validateQuestion('   \t\n')).toBe('Please enter a question.');
  });

  it('accepts a question up to the limit, measured after trimming', () => {
    expect(validateQuestion('x'.repeat(500))).toBeNull();
    expect(validateQuestion(`  ${'x'.repeat(500)}  `)).toBeNull();
  });

  it('rejects a question over the limit and says by how much it is over', () => {
    expect(validateQuestion('x'.repeat(501))).toBe(
      'Questions are limited to 500 characters (this one has 501).',
    );
  });

  it('supports a configurable maximum', () => {
    expect(validateQuestion('abcdef', 5)).toContain('limited to 5');
  });
});
