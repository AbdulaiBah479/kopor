// Voice/text entry and receipt scanning.
import { useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { VoiceWords } from './VoiceWords';
import { groupEntry, localEntry, normalizeShopSpeech, spokenSale, saleReview, reviewSpeech, shopVocabulary, wordKey, type Word } from '@/ai/shopSpeech';
import { useMemo, useEffect, useRef, useState } from 'react';
import { toDataUrl } from '@/lib/image';
import { canSpeak, sayMoney, speak } from '@/lib/speak';
import { useTranslation } from 'react-i18next';
import { useApp, useBook } from '@/state/app';
import { haptic, useOverlay } from '@/ui/overlay';
import { Icon } from '@/ui/Icon';
import { formatMoney } from '@/lib/money';
import { parseLocal, type Parsed } from '@/ai/parser';
import { aiAvailable, aiParse, fixTranscript, scanReceipt, identifyItem, type ScanResult, type ItemGuess } from '@/ai/assistant';
import { bestMatch, matchProduct } from '@/lib/fuzzy';
import { BrowserSpeech, canRecord, startRecording, transcribe, voiceErrorKey, type Recording } from '@/ai/voice';
import { recordSale, recordExpense, EXPENSE_CATEGORIES, METHODS } from '@/domain/cash';
import { recordPurchase, adjustStock, saveProduct } from '@/domain/stock';
import { Field, MoneyInput, Seg } from '@/ui/widgets';
import type { Method } from '@/db/schema';
import { ensureContact, addEntry } from '@/domain/credit';
import { findByName } from '@/domain/book';
import { atomic, update, getMeta } from '@/db/repo';
import { SaleSheet, ExpenseSheet } from './Cash';
import { addDays, today } from '@/lib/dates';
import { NewCreditSheet } from './Credit';

// After every voice or typed entry the user picks where it goes: one button per part of the app.
type SaveAs = Exclude<Parsed['action'], 'unknown'>;
const SAVE_AS: SaveAs[] = ['sale', 'credit_given', 'payment_received', 'purchase', 'expense'];
const SAVE_ICON: Record<SaveAs, string> = { sale: 'bag', credit_given: 'book', payment_received: 'down', purchase: 'box', expense: 'minus' };

const NO_WORDS: Word[] = [];
const EXAMPLES = ['Sold 3 bags rice 2550 cash', 'A sɛl tu bag rɛs 1700', 'Aminata tek 2 tin ɔyl 360 pan trɔs', 'Mohamed dɔn pe 250', 'Spent 120 on transport'];

export function VoiceSheet() {
  const { t, i18n } = useTranslation();
  const book = useBook();
  const { ctx, can, device } = useApp();
  const { closeSheet, openSheet, toast, fail } = useOverlay();
  const [text, setText] = useState('');
  const [voice, setVoice] = useState<'idle' | 'rec' | 'stt' | 'browser'>('idle');
  const [level, setLevel] = useState(0);
  const [secs, setSecs] = useState(0);
  const [fromPrice, setFromPrice] = useState(false);
  const [voiceErr, setVoiceErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [editedAmount, setEditedAmount] = useState<number | null>(null);
  const [checkedTotal, setCheckedTotal] = useState(false);
  const [voicePreview, setVoicePreview] = useState(false);
  const [customer, setCustomer] = useState('');
  const [result, setResult] = useState<Parsed | null>(null);
  const [smart, setSmart] = useState(false);
  const storageKey = wordKey(ctx.orgId, ctx.memberId);
  const words = useLiveQuery(() => getMeta<Word[]>(storageKey, []), [storageKey]) ?? NO_WORDS;
  const vocab = useMemo(() => shopVocabulary({
    contacts: book.contacts.map(c => c.name), products: book.products.map(p => p.name),
  }, words, book.products), [book.contacts, book.products, words]);
  const [choice, setChoice] = useState<SaveAs | null>(null);
  const [unclearMethod, setUnclearMethod] = useState(false);
  const [group, setGroup] = useState(false);
  const navigate = useNavigate();
  const savingRef = useRef(false);
  const [saving, setSaving] = useState(false);
  const rec = useRef<Recording | null>(null);
  const browserRec = useRef<{ stop: () => void; abort: () => void } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  // When the answer appears, bring it (and its "Save as" buttons) into view: on a phone it is below the fold.
  const previewRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (result) previewRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, [result]);
  const finishRef = useRef<() => void>(() => {});

  useEffect(() => { aiAvailable().then(setSmart); return () => { rec.current?.cancel(); browserRec.current?.abort(); }; }, []);
  useEffect(() => {
    if (voice !== 'rec') return;
    const id = setInterval(() => setSecs((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [voice]);

  const understand = async (input = text, local: Parsed | null = null, versions = [input], spoken = false) => {
    if (!input.trim() || busy || saving) return;
    setEditedAmount(null); setCheckedTotal(false);
    setVoicePreview(spoken); setCustomer('');
    setChoice(null); setGroup(false); setResult(null);
    if (versions.some(groupEntry)) { setGroup(true); return; }
    setBusy(true);
    const { known } = vocab;
    let r = local ?? localEntry(versions, vocab);
    if (!r && smart && navigator.onLine) { try { r = await aiParse(input, book); } catch { /* the offline parser below always works */ } }
    r ??= parseLocal(input, known);
    // Map what was heard to the real customer and product, forgiving spelling and hearing slips.
    const c = r.name && (findByName(book.contacts, r.name) ?? book.contacts.find((x) => x.name === bestMatch(r!.name, book.contacts.map((y) => y.name))));
    if (c) r.name = c.name;
    if (r.item && !findByName(book.products, r.item)) r.item = bestMatch(r.item, book.products.map((p) => p.name)) ?? r.item;
    const reviewed = reviewSpeech(r, versions, vocab, spoken);
    r = reviewed.result;
    setUnclearMethod(reviewed.unclearMethod || (r.method === 'credit' && !r.name));
    // Speech-to-text sometimes misses the amount. For a known product, work it out from the price list (shown for checking).
    const p = !(spoken && r.action === 'sale') && !r.amount && (r.action === 'sale' || r.action === 'credit_given') && r.item ? findByName(book.products, r.item) : undefined;
    if (p && p.price > 0 && r.qty) r.amount = p.price * r.qty;
    setFromPrice(!!(p && p.price > 0 && r.qty));
    setResult(r);
    setBusy(false);
    // Picture and voice mode: say what was understood, so it can be checked without reading.
    if (device.simple && device.voice && r.action !== 'unknown' && (!r.item || r.qty > 0)) readBack(r);
  };
  const readBack = (r: Parsed) => speak([t(`ai.actions.${r.action}`), r.amount ? sayMoney(formatMoney(r.amount)) : '', r.qty && r.item ? `${r.qty} ${r.item}` : r.item, r.name].filter(Boolean).join(', '), i18n.language);

  // Fallback: the browser's own speech recognition (Chrome, Edge, Safari) when recording or transcription is unavailable.
  const browserListen = () => {
    if (!BrowserSpeech) return false;
    const r = new BrowserSpeech();
    r.lang = i18n.language === 'fr' ? 'fr-FR' : 'en-GB';
    r.interimResults = true; r.continuous = false;
    let heard = '';
    r.onresult = (e) => { heard = Array.from(e.results).map((x) => x[0].transcript).join(' '); setText(heard); };
    r.onerror = (e) => setVoiceErr(t(voiceErrorKey(new Error(e.error))));
    r.onend = () => { browserRec.current = null; setVoice('idle'); if (heard.trim()) { const input = normalizeShopSpeech(heard); setText(input); understand(input, null, [input], true); } };
    browserRec.current = r;
    setVoiceErr(''); setVoice('browser');
    r.start();
    return true;
  };

  const finish = async () => {
    const current = rec.current;
    if (!current) return;
    rec.current = null;
    setVoice('stt'); setLevel(0);
    try {
      // Keep customer names out of transcription hints.
      const hints = vocab.hints;
      const speech = await transcribe(await current.stop(), i18n.language, hints);
      const versions = [speech.text, speech.alt, speech.krio].map(normalizeShopSpeech);
      const [first, alt, krio] = versions;
      const heard = first || alt || krio;
      if (!heard) throw new Error('voice.tooShort');
      setText(heard);
      const local = spokenSale(versions, vocab) ?? saleReview(versions, vocab) ?? localEntry(versions, vocab);
      // For sales, parse the original transcript once instead of rewriting it first.
      const saleCue = versions.some(line => /^(?:a |i )?(?:s[eɛ]l|sell|sold) /i.test(line.trim()));
      const said = !local && !saleCue && !versions.some(groupEntry) && smart && navigator.onLine ? await fixTranscript(heard, book, 3000, first ? alt : '', heard === krio ? '' : krio) : heard;
      if (!said) throw new Error('voice.tooShort');
      setText(said); setResult(null); setVoice('idle');
      haptic(15);
      understand(said, local, versions, true);
    } catch (e) {
      setVoice('idle');
      setVoiceErr(t(voiceErrorKey(e)));
    }
  };

  // The 45-second auto-stop timer calls the latest finish().
  useEffect(() => { finishRef.current = finish; });

  const toggleMic = async () => {
    if (voice === 'rec') { finish(); return; }
    if (voice === 'browser') { browserRec.current?.stop(); return; }
    if (voice === 'stt') return;
    setVoiceErr(''); setResult(null); setGroup(false);
    // Browsers only allow the microphone on secure pages (https, localhost or the app); explain that plainly.
    if (!window.isSecureContext) { setVoiceErr(t('voice.needHttps')); return; }
    if (!canRecord()) { if (!browserListen()) setVoiceErr(t('voice.unsupported')); return; }
    try {
      rec.current = await startRecording(setLevel, 45, () => finishRef.current());
      setSecs(0); setVoice('rec'); haptic(10);
    } catch (e) {
      const key = voiceErrorKey(e);
      // A blocked or missing microphone will not work through the browser's recogniser either.
      if (key === 'voice.denied' || key === 'voice.noMic' || !browserListen()) setVoiceErr(t(key));
    }
  };
  const entryFor = (as: SaveAs): Parsed => {
    const r = { ...result!, action: as, amount: editedAmount ?? result!.amount };
    if (voicePreview && as === 'sale' && r.method !== 'credit') r.name = customer;
    return r;
  };
  const saleItems = (r: Parsed) => {
    const p = r.item && findByName(book.products, r.item);
    return p ? [{ product_id: p.id, name: p.name, qty: r.qty || 1, price: r.amount ? Math.round(r.amount / (r.qty || 1)) : p.price }] : [];
  };
  /** Save into the part the user chose ("Save as"), whatever the AI first guessed. */
  const save = async (as: SaveAs = suggested) => {
    if (!result || blocked || savingRef.current) return;
    savingRef.current = true; setSaving(true);
    const r = entryFor(as);
    // Never silently turn a credit sale into a cash sale.
    if (as === 'sale' && r.method === 'credit' && !r.name) { setUnclearMethod(true); savingRef.current = false; setSaving(false); return; }
    try {
      let view = '/cash';
      if (as === 'credit_given' && r.name && saleItems(r).length) {
        // Goods taken on credit: a sale on credit, so the stock goes down AND the customer owes.
        await recordSale(ctx, { items: saleItems(r), amount: r.amount, method: 'credit', customer: r.name });
        view = '/credit';
      } else if (as === 'purchase' && !r.item) { edit(as); return; }       // which goods? the review screen asks
      else if (r.action === 'sale') await recordSale(ctx, { items: saleItems(r), amount: r.amount, method: r.method, customer: r.name, note: saleItems(r).length ? '' : r.item || r.note });
      else if (r.action === 'purchase' && can('stock') && r.item) {
        // Goods bought to sell again: stock goes up and the cost is recorded as one stock expense.
        await recordPurchase(ctx, { total: r.amount, lines: [{ productId: findByName(book.products, r.item)?.id ?? null, name: r.item, qty: r.qty || 1, unitCost: Math.round(r.amount / (r.qty || 1)) }] });
        view = '/stock';
      } else if (r.action === 'expense' || r.action === 'purchase') await recordExpense(ctx, { amount: r.amount, method: r.action === 'expense' ? r.method : 'cash', category: r.action === 'purchase' ? 'stock' : EXPENSE_CATEGORIES.includes(r.category as never) ? r.category : 'other', note: r.note || r.item });
      else {
        if (!r.name) { openSheet(t('credit.addEntry'), <NewCreditSheet type={r.action === 'payment_received' ? 'got' : 'gave'} amount={r.amount} />); return; }
        await atomic(async () => {
          const c = await ensureContact(ctx, r.name);
          await addEntry(ctx, { contactId: c.id, type: r.action === 'credit_given' ? 'gave' : 'got', amount: r.amount, note: r.note || (r.item ? `${r.qty} ${r.item}` : '') });
        });
        view = '/credit';
      }
      closeSheet(); toast(t('common.saved'), { view });
    } catch (e) { fail(e); } finally { savingRef.current = false; setSaving(false); }
  };
  const edit = (as: SaveAs = suggested) => {
    const r = entryFor(as);
    if (r.action === 'sale') openSheet(t('cash.newSale'), <SaleSheet prefill={{ items: saleItems(r), amount: r.amount, method: r.method, customer: r.name, note: r.item }} />);
    else if (r.action === 'purchase') openSheet(t('ai.scanTitle'), <ScanSheet prefill={{ kind: 'purchase', vendor: '', date: '', category: 'stock', total: r.amount,
      items: [{ name: r.item || r.note, qty: r.qty || 1, price: Math.round(r.amount / (r.qty || 1)) }] }} />);
    else if (r.action === 'expense') openSheet(t('cash.newExpense'), <ExpenseSheet prefill={{ amount: r.amount, category: r.category, note: r.note, method: r.method }} />);
    else openSheet(t('credit.addEntry'), <NewCreditSheet name={r.name} type={r.action === 'payment_received' ? 'got' : 'gave'} amount={r.amount} note={r.note} />);
  };

  // The user always chooses where it goes; the AI's guess is only the highlighted suggestion.
  const valid = result && (result.amount > 0 || (voicePreview && result.action === 'sale'));
  const suggested: SaveAs = result && result.action !== 'unknown' ? result.action : 'sale';
  const selected = choice ?? suggested;
  const product = result?.item ? findByName(book.products, result.item) : undefined;
  const stockEntry = !!result && (selected === 'purchase' || ((!!result.item || result.qty === 0) && (selected === 'sale' || selected === 'credit_given')));
  const missingQty = stockEntry && !(result && Number.isFinite(result.qty) && result.qty > 0);
  const missingProduct = stockEntry && !product;
  const showMethod = selected === 'sale' || selected === 'expense';
  const missingMethod = showMethod && (unclearMethod || (result?.method === 'credit' && (!result.name || selected === 'expense')));
  // If per-unit rounding or exclusive tax changes the quoted total, use the full editor.
  const amount = editedAmount ?? result?.amount ?? 0;
  const verifyAmount = voicePreview && (!checkedTotal || !Number.isSafeInteger(amount) || amount <= 0);
  const checkTotal = !!result && stockEntry && !missingQty && selected !== 'purchase' &&
    (Math.round(Math.round(amount / result.qty) * result.qty) !== amount ||
      ((book.org.tax_rate ?? 0) > 0 && !book.org.tax_inclusive));
  const blocked = verifyAmount || busy || saving || missingQty || missingProduct || missingMethod || checkTotal;
  return (
    <form className="form" ref={formRef} data-testid="voice-form" onSubmit={(e) => { e.preventDefault(); if (voice === 'idle' && !result) understand(); }}>
      <div className="small muted">{t('ai.speakHelp')}</div>
      <div className="voice-mic" data-autofocus-off>
        <button type="button" disabled={busy || voice === 'stt'} className={`mic-btn ${voice}`} onClick={toggleMic} data-testid="mic"
          style={{ '--lvl': level } as React.CSSProperties} aria-pressed={voice === 'rec' || voice === 'browser'}
          aria-label={voice === 'rec' || voice === 'browser' ? t('voice.stop') : t('voice.tap')}>
          <Icon name={voice === 'rec' || voice === 'browser' ? 'stop' : 'mic'} size={34} strokeWidth={2.2} />
        </button>
        <div className="mic-status" role="status" aria-live="polite">
          {voice === 'rec' ? <>{t('voice.recording')} <span className="num">{Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}</span></>
            : voice === 'browser' ? t('voice.recording')
            : voice === 'stt' ? t('voice.transcribing') : t('voice.tap')}
        </div>
        {voiceErr && <div className="alert small" role="alert"><Icon name="alert" /><div>{voiceErr}</div></div>}
      </div>
      <label className="small muted" htmlFor="voice-text">{t('voice.orType')}</label>
      <textarea id="voice-text" name="text" required readOnly={voice === 'stt' || busy} value={text} placeholder={t('ai.placeholder')} onChange={(e) => { setText(e.target.value); setResult(null); setGroup(false); }} />
      <div className="chips">{EXAMPLES.map((ex) => <button type="button" key={ex} disabled={voice === 'stt' || busy} className="chip" onClick={() => { setText(ex); setResult(null); setGroup(false); }}>{ex}</button>)}</div>
      <button className="btn primary block" disabled={!!result || busy || voice === 'stt'}><Icon name="spark" size={18} /> {busy ? t('ai.thinking') : t('ai.understand')}</button>
      <div className="small muted">{smart ? t('ai.smartMode') : t('ai.offlineMode')}</div>
      {group && <div className="card stack">
        <p>{t('aix.groupCheck')}</p>
        <button type="button" className="btn primary" onClick={() => { closeSheet(); navigate('/groups'); }}>{t('groups.title')}</button>
      </div>}
      {result && (valid ? (
        <div className="card flat stack" data-testid="ai-preview" ref={previewRef}>
          {voicePreview ? <>
            {amount <= 0 && <div className="alert info" role="status" data-testid="voice-need-total">{t('aix.enterTotal')}</div>}
            <Field label={t('common.total')}>
              <MoneyInput key={result.amount} name="voice-total" value={amount} onChange={value => {
                setEditedAmount(value); setCheckedTotal(false); setFromPrice(false);
              }} />
            </Field>
            <label className="row small" style={{ gap: 8, justifyContent: 'flex-start' }}>
              <input type="checkbox" data-testid="check-voice-total" checked={checkedTotal} disabled={amount <= 0}
                onChange={e => setCheckedTotal(e.target.checked)} />
              {t('aix.checkedTotal')} · {formatMoney(amount)}
            </label>
          </> : <div className="row between"><span>{t('common.total')}</span><b>{formatMoney(amount)}</b></div>}
          {voicePreview && selected === 'sale' && result.method !== 'credit' ? <label>{t('ai.person')}
            <select data-testid="voice-customer" value={customer} onChange={e => setCustomer(e.target.value)}>
              <option value="">—</option>
              {book.contacts.map(c => <option key={c.id} value={c.name}>{c.name}</option>)}
            </select>
          </label> : result.name && <div className="row between"><span>{t('ai.person')}</span><b>{result.name}</b></div>}
          {stockEntry && <label>{t('common.item')}
            <select data-testid="voice-product" value={result.item} onChange={e => {
              setCheckedTotal(false);
              setResult({ ...result, item: e.target.value, qty: 0 });
              setFromPrice(false);
            }}>
              {!product && <option value={result.item}>{result.item || '—'}</option>}
              {book.products.map(p => <option key={p.id} value={p.name}>{p.name}</option>)}
            </select>
          </label>}
          {stockEntry && <label>{t('common.qty')}
            <input type="number" inputMode="decimal" min="0.001" step="any" data-testid="voice-qty"
              value={result.qty || ''} onChange={e => {
                setCheckedTotal(false);
                const qty = e.target.valueAsNumber;
                setResult({ ...result, qty: qty > 0 ? qty : 0, amount: fromPrice && product && qty > 0 ? product.price * qty : result.amount });
              }} />
          </label>}
          {missingQty && <div role="alert" className="alert small">{t('aix.needQty')}</div>}
          {missingProduct && <div role="alert" className="alert small">{t('aix.needProduct')}</div>}
          {showMethod && <label>{t('cash.method')}
            <select value={missingMethod ? '' : result.method} data-testid="voice-method" onChange={e => {
              setResult({ ...result, method: e.target.value as Parsed['method'] }); setUnclearMethod(false);
            }}>
              {missingMethod && <option value="" disabled>—</option>}
              {METHODS.filter(m => m !== 'card' && (m !== 'credit' || (selected === 'sale' && result.name))).map(m =>
                <option key={m} value={m}>{t(`methods.${m}`)}</option>)}
            </select>
          </label>}
          {missingMethod && <div role="alert" className="alert small">{t('aix.needMethod')}</div>}
          {selected === 'expense' && <div className="row between"><span>{t('cash.category')}</span><b>{t(`categories.${result.category}`)}</b></div>}
          {fromPrice && <div className="small muted" data-testid="from-price">{t('ai.fromPrice')}</div>}
          {canSpeak() && !missingQty && <button type="button" className="btn sm ghost" style={{ alignSelf: 'flex-start' }} onClick={() => readBack({ ...result, amount, action: selected })}><Icon name="mic" size={16} /> {t('simple.hear')}</button>}
          {result.action !== 'unknown' && <div className="row between" data-testid="ai-suggestion"><span>{t('aix.suggested')}</span><b>{t(`ai.actions.${result.action}`)}</b></div>}
          <div className="small"><b>{t('aix.saveAs')}</b> <span className="muted">{t('aix.saveAsHelp')}</span></div>
          <div className="save-as" role="group" aria-label={t('aix.saveAs')}>
            {SAVE_AS.map((a) => (
              <button type="button" key={a} className={`btn ${a === selected ? 'primary' : ''}`} data-testid={a === suggested ? 'ai-save' : `save-as-${a}`}
                data-action={a} aria-pressed={a === selected} onClick={() => setChoice(a)}>
                <Icon name={SAVE_ICON[a]} size={18} /> {t(`aix.as.${a}`)}
              </button>
            ))}
          </div>
          {selected === 'purchase' && <div className="small muted">{t(can('stock') ? 'aix.purchaseHelp' : 'aix.purchaseCashier')}</div>}
          {checkTotal && <div role="alert" className="alert small">{t('aix.checkTotal')}</div>}
          <button type="button" className="btn primary block" data-testid="voice-confirm" disabled={blocked}
            onClick={() => save(selected)}>{t('aix.confirmEntry')} · {t(`aix.as.${selected}`)}</button>
          <button type="button" className="btn ghost block" disabled={saving || missingQty || missingMethod || (voicePreview && amount <= 0)} onClick={() => edit(selected)}><Icon name="edit" size={18} /> {t('aix.editFirst')}</button>
          <button type="button" className="btn block" disabled={saving} onClick={() => closeSheet()}>{t('common.cancel')}</button>
        </div>
      ) : <div className="alert"><Icon name="alert" /><div>{t('ai.notSure')}</div></div>)}
      <VoiceWords storageKey={storageKey} products={book.products} words={words} selected={result?.item ?? ''} />
    </form>
  );
}

interface ScanRow { name: string; productId: string; qty: number; price: number; sellPrice: number }
type ScanMode = 'purchase' | 'sale' | 'expense';

/**
 * Photo of a receipt, supplier bill or handwritten page (no barcode needed) → checked lines → saved in one step as
 * goods bought (stock in + one expense), a sale (stock out) or an expense.
 */
export function ScanSheet({ prefill, prefer }: { prefill?: ScanResult; prefer?: 'purchase' | 'sale' } = {}) {
  const { t } = useTranslation();
  const book = useBook();
  const { ctx, can } = useApp();
  const { closeSheet, toast, fail } = useOverlay();
  const [preview, setPreview] = useState('');
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<ScanResult | null>(prefill ?? null);
  const [rows, setRows] = useState<ScanRow[]>(() => (prefill?.items ?? []).map((i) => ({ name: i.name, productId: findByName(book.products, i.name)?.id ?? '', qty: i.qty, price: i.price, sellPrice: i.price })));
  const [mode, setMode] = useState<ScanMode>(prefill?.kind ?? 'purchase');
  const [total, setTotal] = useState(prefill?.total ?? 0);
  const [supplier, setSupplier] = useState('');
  const [method, setMethod] = useState<Method>('cash');
  const [category, setCategory] = useState('other');
  const [ok, setOk] = useState<boolean | null>(null);
  const [here, setHere] = useState(false); // read on this phone (no AI): less accurate
  useEffect(() => { aiAvailable().then(setOk); }, []);
  const names = book.products.map((p) => p.name);
  // Strict matching: a wrong match would add stock to the wrong product, so unsure lines become new products to check.
  const matchId = (name: string) => (findByName(book.products, name) ?? book.products.find((x) => x.name === matchProduct(name, names)))?.id ?? '';

  const pick = async (file?: File) => {
    if (!file) return;
    try {
      setBusy(true); setRes(null); setRows([]); setHere(false);
      const url = await toDataUrl(file, 1600);
      setPreview(url);
      const r = await readReceipt(url);
      setRes(r);
      setRows(r.items.map((i) => { const id = matchId(i.name); return { name: book.products.find((p) => p.id === id)?.name ?? i.name, productId: id, qty: i.qty || 1, price: i.price, sellPrice: i.price }; }));
      setTotal(r.total);
      setSupplier(r.vendor);
      setCategory(EXPENSE_CATEGORIES.includes(r.category as never) ? r.category : 'other');
      const kind = prefer && r.items.length && (prefer !== 'purchase' || can('stock')) ? prefer : r.kind;
      setMode(!r.items.length || (kind === 'purchase' && !can('stock')) ? 'expense' : kind);
    } catch (e) { fail(e); } finally { setBusy(false); }
  };
  /** The AI reads best; with no internet (or if it fails) the phone reads printed receipts itself. */
  const readReceipt = async (url: string): Promise<ScanResult> => {
    let aiError: unknown;
    if (ok !== false && navigator.onLine) { try { return await scanReceipt(url, names); } catch (e) { aiError = e; } }
    setHere(true);
    try {
      const { ocrImage, parseReceiptText } = await import('@/ai/ocrReceipt');
      const r = parseReceiptText(await ocrImage(url));
      if (r.items.length || !aiError) return r;
    } catch (e) { if (!aiError) throw e; }
    throw aiError;
  };
  const set = (k: number, patch: Partial<ScanRow>) => setRows(rows.map((r, i) => (i === k ? { ...r, ...patch } : r)));
  const lineSum = rows.reduce((s, r) => s + r.qty * r.price, 0);
  const newCount = rows.filter((r) => r.name.trim() && !r.productId).length;
  const date = res?.date && /^\d{4}-\d{2}-\d{2}$/.test(res.date) ? res.date : undefined;
  const [payBy, setPayBy] = useState(() => addDays(today(), 14));

  const save = async () => {
    try {
      if (mode === 'purchase') {
        await recordPurchase(ctx, { supplier, total: total || lineSum, method, date, dueDate: method === 'credit' ? payBy : undefined,
          lines: rows.map((r) => ({ productId: r.productId || null, name: r.name, qty: r.qty, unitCost: r.price, sellPrice: r.sellPrice })) });
        toast(t('rscan.savedPurchase'), { view: '/stock' });
      } else if (mode === 'sale') {
        await recordSale(ctx, { items: rows.filter((r) => r.name.trim()).map((r) => ({ product_id: r.productId || null, name: r.name, qty: r.qty, price: r.price })), method, date, note: supplier });
        toast(t('rscan.savedSale'), { view: '/cash' });
      } else {
        await recordExpense(ctx, { amount: total || lineSum, category, method, date, note: supplier || rows.map((r) => r.name).join(', ') });
        toast(t('rscan.savedExpense'), { view: '/cash' });
      }
      haptic(15);
      closeSheet();
    } catch (e) { fail(e); }
  };

  return (
    <div className="stack" data-testid="scan-sheet">
      <div className="small muted">{t('ai.scanHelp')}</div>
      <label className="btn primary block"><Icon name="camera" size={18} /> {t('ai.takePhoto')}
        <input type="file" accept="image/*" capture="environment" hidden data-testid="scan-file" onChange={(e) => pick(e.target.files?.[0])} /></label>
      {preview && <img className="scan-preview" src={preview} alt="" />}
      {busy && <div className="muted small" role="status">{t(here ? 'rscan.readingHere' : 'ai.reading')}</div>}
      {res && here && <div className="alert small" data-testid="scan-here"><Icon name="alert" /><div>{t('rscan.readHere')}</div></div>}
      {res && !rows.length && <div className="alert small"><Icon name="alert" /><div>{t('rscan.nothing')}</div></div>}
      {res && (
        <div className="stack form" data-testid="scan-review">
          <Seg<ScanMode> value={mode} onChange={setMode} options={[
            ...(can('stock') ? [['purchase', t('rscan.bought')] as [ScanMode, string]] : []), ['sale', t('rscan.sold')], ['expense', t('rscan.expenseOnly')]]} />
          {!can('stock') && <div className="small muted">{t('rscan.managerOnly')}</div>}
          <div className="small muted">{t('rscan.check')}</div>
          {mode !== 'expense' && rows.map((r, k) => (
            <div key={k} className="card flat stack" data-testid="scan-row">
              <div className="row between" style={{ gap: 8 }}>
                <input className="input" aria-label={t('rscan.item')} value={r.name} onChange={(e) => set(k, { name: e.target.value, productId: matchId(e.target.value) })} />
                <button type="button" className="icon-btn" aria-label={t('common.delete')} onClick={() => setRows(rows.filter((_, i) => i !== k))}><Icon name="trash" size={18} /></button>
              </div>
              <select aria-label={t('rscan.product')} value={r.productId} onChange={(e) => { const p = book.products.find((x) => x.id === e.target.value); set(k, { productId: e.target.value, ...(p ? { name: p.name } : {}) }); }}>
                <option value="">{t('rscan.newProduct')}</option>
                {book.products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <div className="grid2">
                <Field label={t('rscan.qty')}><input type="number" inputMode="decimal" min="0" step="any" value={r.qty || ''} onChange={(e) => set(k, { qty: Number(e.target.value) || 0 })} /></Field>
                <Field label={t(mode === 'purchase' ? 'rscan.unitCost' : 'rscan.unitPrice')}><MoneyInput value={r.price} onChange={(price) => set(k, { price })} /></Field>
              </div>
              {mode === 'purchase' && !r.productId && <Field label={t('rscan.sellPrice')}><MoneyInput value={r.sellPrice} onChange={(sellPrice) => set(k, { sellPrice })} /></Field>}
            </div>
          ))}
          {mode !== 'expense' && <button type="button" className="btn ghost block" onClick={() => setRows([...rows, { name: '', productId: '', qty: 1, price: 0, sellPrice: 0 }])}><Icon name="plus" size={18} /> {t('rscan.addLine')}</button>}
          {mode === 'purchase' && newCount > 0 && <div className="small muted">{t('rscan.newCount', { n: newCount })}</div>}
          {mode !== 'sale' && <Field label={t(mode === 'purchase' ? 'rscan.supplier' : 'rscan.note')}><input value={supplier} onChange={(e) => setSupplier(e.target.value)} /></Field>}
          {mode === 'expense' && <Field label={t('cash.category')}><select value={category} onChange={(e) => setCategory(e.target.value)}>{EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{t(`categories.${c}`)}</option>)}</select></Field>}
          <Field label={t('cash.paidWith')}><select value={method} onChange={(e) => setMethod(e.target.value as Method)}>{METHODS.filter((m) => m !== 'credit' || mode === 'purchase').map((m) => <option key={m} value={m}>{m === 'credit' ? t('pack.onCredit') : t(`methods.${m}`)}</option>)}</select></Field>
          {mode === 'purchase' && method === 'credit' && <Field label={t('supply.payBy')}><input type="date" name="pay_by" value={payBy} onChange={(e) => e.target.value && setPayBy(e.target.value)} /></Field>}
          {mode !== 'sale'
            ? <Field label={t('rscan.total')}><MoneyInput value={total || lineSum} onChange={setTotal} /></Field>
            : <div className="row between"><b>{t('common.total')}</b><b className="num">{formatMoney(lineSum)}</b></div>}
          <button type="button" className="btn primary block" data-testid="scan-save" disabled={busy} onClick={save}><Icon name="check" size={18} /> {t('rscan.save')}</button>
        </div>
      )}
    </div>
  );
}

type Detector = { detect: (s: ImageBitmapSource) => Promise<{ rawValue: string }[]> };
const NativeBarcode = (window as unknown as { BarcodeDetector?: new () => Detector }).BarcodeDetector;

/**
 * Point the camera at an item (no receipt needed): a known barcode is matched instantly (no AI, works offline);
 * otherwise the AI recognises the product from its packaging. Then one tap: add to stock, sell, or create the product.
 */
export function ItemScanSheet({ prefer }: { prefer?: 'stock' | 'sale' } = {}) {
  const { t } = useTranslation();
  const book = useBook();
  const { ctx, can } = useApp();
  const { openSheet, closeSheet, toast, fail } = useOverlay();
  const [preview, setPreview] = useState('');
  const [busy, setBusy] = useState(false);
  const [guess, setGuess] = useState<ItemGuess | null>(null);
  const [code, setCode] = useState('');
  const [f, setF] = useState({ productId: '', name: '', qty: 1, price: 0, cost: 0, paid: true });
  const names = book.products.map((p) => p.name);
  const product = book.products.find((p) => p.id === f.productId);

  const pick = async (file?: File) => {
    if (!file) return;
    setBusy(true); setGuess(null); setCode('');
    try {
      const url = await toDataUrl(file, 1280);
      setPreview(url);
      // 1) A barcode the shop already knows: instant, offline.
      const found = NativeBarcode ? (await new NativeBarcode().detect(await createImageBitmap(file)).catch(() => []))[0]?.rawValue ?? '' : '';
      setCode(found);
      const bySku = found ? book.products.find((p) => p.sku && p.sku === found) : undefined;
      if (bySku) {
        setGuess({ name: bySku.name, brand: '', size: '', barcode: found, match: bySku.name, confidence: 1 });
        setF({ productId: bySku.id, name: bySku.name, qty: 1, price: bySku.price, cost: bySku.cost, paid: true });
        return;
      }
      // 2) Otherwise the AI looks at the packaging.
      const g = await identifyItem(url, names);
      setGuess(g);
      if (!found && /^\d{6,14}$/.test(g.barcode)) setCode(g.barcode);
      const p = (g.match && findByName(book.products, g.match)) || book.products.find((x) => x.name === matchProduct(g.name, names));
      setF({ productId: p?.id ?? '', name: p?.name ?? g.name, qty: 1, price: p?.price ?? 0, cost: p?.cost ?? 0, paid: true });
    } catch (e) { fail(e); } finally { setBusy(false); }
  };

  /** Remember the barcode on the product, so the next scan is instant and offline. */
  const rememberBarcode = async (id: string) => {
    const p = book.products.find((x) => x.id === id);
    if (code && p && !p.sku && can('stock')) await update(ctx, 'products', id, { sku: code }, `Barcode for ${p.name}`);
  };
  const addToStock = async () => {
    try {
      if (product) {
        await adjustStock(ctx, product.id, f.qty, { recordExpense: f.paid, unitCost: f.cost || product.cost });
        await rememberBarcode(product.id);
      } else {
        await saveProduct(ctx, { name: f.name.trim(), sku: code, unit: 'pcs', price: f.price, cost: f.cost, low_at: 0, opening: f.qty });
        if (f.paid && f.cost > 0) await recordExpense(ctx, { amount: f.cost * f.qty, category: 'stock', note: `${f.qty} ${f.name.trim()}` });
      }
      closeSheet(); haptic(15);
      toast(t('item.stockAdded', { qty: f.qty, name: product?.name ?? f.name.trim() }), { view: '/stock' });
    } catch (e) { fail(e); }
  };
  const sell = async () => {
    if (product) await rememberBarcode(product.id).catch(() => {});
    openSheet(t('cash.newSale'), <SaleSheet prefill={{ items: [{ product_id: product?.id ?? null, name: product?.name ?? f.name, qty: f.qty, price: product?.price ?? f.price }] }} />);
  };

  return (
    <div className="stack" data-testid="item-scan">
      <div className="small muted">{t('item.help')}</div>
      <label className="btn primary block"><Icon name="camera" size={18} /> {t('item.take')}
        <input type="file" accept="image/*" capture="environment" hidden data-testid="item-file" onChange={(e) => pick(e.target.files?.[0])} /></label>
      {preview && <img className="scan-preview" src={preview} alt="" />}
      {busy && <div className="muted small" role="status">{t('item.looking')}</div>}
      {guess && (
        <div className="card flat stack form" data-testid="item-result">
          <div><span className="small muted">{t('item.looksLike')}</span> <b>{guess.name || '—'}</b>{code && <span className="small muted"> · {code}</span>}</div>
          {guess.confidence < 0.5 && <div className="alert small"><Icon name="alert" /><div>{t('item.unsure')}</div></div>}
          <select aria-label={t('rscan.product')} value={f.productId} onChange={(e) => {
            const p = book.products.find((x) => x.id === e.target.value);
            setF({ ...f, productId: e.target.value, name: p?.name ?? guess.name, price: p?.price ?? f.price, cost: p?.cost ?? f.cost });
          }}>
            <option value="">{t('rscan.newProduct')}</option>
            {book.products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          {!product && <Field label={t('item.name')}><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>}
          <div className="grid2">
            <Field label={t('rscan.qty')}><input type="number" inputMode="decimal" min="1" step="any" value={f.qty || ''} onChange={(e) => setF({ ...f, qty: Number(e.target.value) || 0 })} /></Field>
            {!product && <Field label={t('rscan.sellPrice')}><MoneyInput value={f.price} onChange={(price) => setF({ ...f, price })} /></Field>}
          </div>
          {can('stock') && (
            <>
              <Field label={t('item.cost')}><MoneyInput value={f.cost} onChange={(cost) => setF({ ...f, cost })} /></Field>
              <label className="row small" style={{ gap: 8, alignItems: 'center', justifyContent: 'flex-start' }}><input type="checkbox" checked={f.paid} onChange={(e) => setF({ ...f, paid: e.target.checked })} /> {t('item.paid')}</label>
            </>
          )}
          <div className="btn-row">
            {can('stock') && <button type="button" className={`btn ${prefer === 'sale' ? '' : 'primary'}`} data-testid="item-stock" disabled={!(f.qty > 0) || (!product && !f.name.trim())} onClick={addToStock}><Icon name="box" size={18} /> {t('item.addStock')}</button>}
            {can('record') && <button type="button" className={`btn ${prefer === 'sale' || !can('stock') ? 'primary' : 'get'}`} data-testid="item-sell" disabled={!(f.qty > 0)} onClick={sell}><Icon name="bag" size={18} /> {t('item.sell')}</button>}
          </div>
        </div>
      )}
    </div>
  );
}
