import { getPath, isUnit, normalizeUnit, type Finding } from '@brujula/canonical-model';
import type { Quarantine } from '@brujula/shared';

/**
 * Propuesta de corrección para un registro en cuarentena. Es determinista y local: la regla 10 impide enviar el
 * valor real a la IA, y sin el valor un modelo no puede proponer nada útil (ADR 0016). Nunca se aplica sola.
 */
export function suggestCorrection(finding: Finding, record: Record<string, unknown>): Quarantine['ai_suggestion'] {
  if (finding.rule === 'Q04' && finding.field === 'udm') {
    const raw = String(getPath(record, 'udm') ?? '');
    const guess = normalizeUnit(raw.replace(/\(.*?\)/g, '').replace(/[^\p{L}\d]/gu, ''));
    if (isUnit(guess)) {
      return { text: `Usar ${guess} en lugar de "${raw}".`, confidence: 96, patch: { field: 'udm', value: guess } };
    }
  }
  if (finding.rule === 'Q05') {
    const value = Math.abs(Number(getPath(record, 'peso_kg')));
    if (Number.isFinite(value)) {
      return {
        text: `Signo probablemente invertido: usar ${value.toLocaleString('es-ES')} kg.`,
        confidence: 78,
        patch: { field: 'peso_kg', value },
      };
    }
  }
  return {
    text: 'Sin corrección segura: hay que corregirlo en el ERP del cliente.',
    confidence: 0,
    patch: null,
  };
}
