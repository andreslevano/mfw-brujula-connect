import { describe, expect, it } from 'vitest';
import { domainNameSchema, emailDomain, txtValue } from '../src/index.js';

describe('nombres de dominio', () => {
  it('acepta un dominio de empresa, en minúsculas y sin espacios', () => {
    expect(domainNameSchema.parse(' Empresa.COM ')).toBe('empresa.com');
    expect(domainNameSchema.parse('mail.empresa.co.uk')).toBe('mail.empresa.co.uk');
  });
  it('rechaza correo gratuito, direcciones, URLs y nombres sin punto', () => {
    for (const bad of ['gmail.com', 'outlook.es', 'persona@empresa.com', 'https://empresa.com', 'empresa', '-empresa.com', 'empresa..com']) {
      expect(domainNameSchema.safeParse(bad).success, bad).toBe(false);
    }
  });
  it('el dominio de un email y el valor del TXT', () => {
    expect(emailDomain('Ana@Empresa.com')).toBe('empresa.com');
    expect(txtValue('0'.repeat(32))).toBe(`brujula-verificacion=${'0'.repeat(32)}`);
  });
});
