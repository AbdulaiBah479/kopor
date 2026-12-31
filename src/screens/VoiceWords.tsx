import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { setMeta } from '@/db/repo';
import { cleanWord, validWord, type Word } from '@/ai/shopSpeech';
import { useOverlay } from '@/ui/overlay';

export function VoiceWords({ storageKey, products, words, selected }: {
  storageKey: string; products: { id: string; name: string }[]; words: Word[]; selected: string;
}) {
  const { t } = useTranslation();
  const { fail } = useOverlay();
  const [phrase, setPhrase] = useState('');
  const [target, setTarget] = useState('');
  const [saving, setSaving] = useState(false);
  const key = cleanWord(phrase);
  const productId = target || products.find(p => p.name === selected)?.id || '';
  const update = async (next: Word[]) => {
    setSaving(true);
    try { await setMeta(storageKey, next); setPhrase(''); setTarget(''); }
    catch (e) { fail(e); } finally { setSaving(false); }
  };
  return <details className="card flat" data-testid="voice-words">
    <summary>{t('aix.words')} ({words.length})</summary>
    <div className="stack">
      <p className="small muted">{t('aix.localOnly')}</p>
      <label>{t('aix.heard')}<input value={phrase} maxLength={49} onChange={e => setPhrase(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }} /></label>
      <label>{t('common.item')}<select value={productId} onChange={e => setTarget(e.target.value)}>
        <option value="">—</option>
        {products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select></label>
      <button className="btn" type="button" disabled={saving || !validWord(key) || !productId || words.length >= 50 || words.some(w => w.phrase === key)}
        onClick={() => update([...words, { phrase: key, productId }])}>{t('aix.remember')}</button>
      {words.map(w => <div className="row between" key={w.phrase}>
        <span style={{ overflowWrap: 'anywhere' }}>{w.phrase} → {products.find(p => p.id === w.productId)?.name ?? '—'}</span>
        <button className="btn" type="button" disabled={saving} onClick={() => update(words.filter(x => x !== w))}>{t('common.delete')}</button>
      </div>)}
    </div>
  </details>;
}
