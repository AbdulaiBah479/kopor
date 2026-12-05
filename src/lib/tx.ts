// The translator, as the plain "key and values in, text out" function that PDF, printer and report helpers take
// (they stay free of the translation library's detailed types).
import type { TFunction } from 'i18next';

export type Tx = (k: string, o?: Record<string, unknown>) => string;
export const tx = (t: TFunction): Tx => t as unknown as Tx;
