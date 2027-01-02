import { clearRepayment, foldKrio, wordsToDigits, parseLocal, type Parsed } from './parser';
import { parseMoney } from '@/lib/money';

type Known = { contacts: string[]; products: string[] };
export type Word = { phrase: string; productId: string };
export const wordKey = (org: string, member: string | null) => 'voiceWords:' + org + ':' + (member ?? 'local');
export const cleanWord = (s: string) => foldKrio(s).trim().replace(/\s+/g, ' ');
export const validWord = (s: string) => /^[\p{L}]{2,24}( [\p{L}]{2,24})?$/u.test(cleanWord(s));
export const groupEntry = (s: string) => /\b(?:osusu|asusu|ususu|group dues|group contribution)\b/.test(foldKrio(s));
const units = 'bags?|tins?|bottles?|packets?|packs?|bars?|boxes|box|cartons?|kilos?|kg|pieces?|pcs';
const unit = new RegExp('^(' + units + ') (?:of )?');
const nouns: Record<string, string> = {
  res: 'rice', rays: 'rice', rais: 'rice', 'pam oyl': 'palm oil', 'pam oil': 'palm oil',
  'palm oyl': 'palm oil', shuga: 'sugar', suga: 'sugar', bred: 'bread', sop: 'soap',
  mylk: 'milk', onyon: 'onions', onyons: 'onions', maggie: 'maggi',
};
const numbers: Record<string, number> = {
  wan: 1, one: 1, tu: 2, two: 2, tri: 3, three: 3, fo: 4, four: 4, fayv: 5, five: 5,
  siks: 6, six: 6, sevin: 7, seven: 7, et: 8, eight: 8, nayn: 9, nine: 9, ten: 10,
};
const methods: [Parsed['method'], RegExp][] = [
  ['orange', /\b(?:(?:orange|orenj|oranj|orinj|orench)\s*(?:money|moni)|a rayn moni)\b/],
  ['afrimoney', /\bafri\s*(?:money|moni)\b/],
  ['qmoney', /\b(?:(?:q|kyu|cue)\s*(?:money|moni)|qcell)\b/],
  ['cash', /\b(?:cash|kash)\b/],
  ['bank', /\b(?:bank(?: transfer)?|transfer)\b/],
  ['credit', /\b(?:pan tros|on credit|credit|kredit|trust)\b/],
];

// Only normalize the A17 currency slip immediately after a numeric amount.
export function normalizeShopSpeech(text: string) {
  return text.replace(/^a s[ɔo]l(?=\s+\S+\s+bags?\s+\S+\s+f[ɔo]\s+\d)/i, 'A sɛl')
    .replace(/(\d)\s+(?:yunz|lyonz)\b/gi, '$1 leones')
    .replace(/\b(?:orange|orani|orinj|orenj|oranj|orench),?\s+(?:moni|mone|money)\b/gi, 'Orange Money');
}

const plain = (text: string) => cleanWord(text).replace(/(\d),(?=\d{3}\b)/g, '$1').replace(/[,!?;:]|[.](?!\d)|-/g, ' ').replace(/\s+/g, ' ').trim();
function quantity(word: string) {
  if (/^[1-9]\d{0,3}$/.test(word)) return Number(word);
  return Object.hasOwn(numbers, word) ? numbers[word] : 0;
}

export function shopVocabulary(known: Known, words: Word[], products: { name: string; id: string }[]) {
  const catalog = known.products.map(name => ({ name, key: plain(name) }));
  const aliases = new Map<string, string>();
  for (const { phrase, productId } of words) {
    const p = products.find(x => x.id === productId);
    if (p && validWord(phrase)) aliases.set(cleanWord(phrase), p.name);
  }
  const product = (phrase: string) => {
    const short = phrase.replace(unit, '');
    const custom = aliases.get(phrase) ?? aliases.get(short);
    if (custom) return custom;
    const key = Object.hasOwn(nouns, short) ? nouns[short] : short;
    if (!key) return '';
    const exact = catalog.filter(p => p.key === key || p.key === phrase);
    const found = exact.length ? exact : catalog.filter(p => (' ' + p.key + ' ').includes(' ' + key + ' '));
    return found.length === 1 ? found[0].name : '';
  };
  return { known, product, hints: known.products.slice(0, 80).join(', ') };
}
type Vocabulary = ReturnType<typeof shopVocabulary>;

function simpleEntry(input: string, vocab: Vocabulary, allowUnpriced = false): Parsed | null {
  let text = plain(input);
  const method = methods.find(([, re]) => re.test(text));
  if (method) {
    const match = text.match(method[1])!;
    if (!text.endsWith(match[0])) return null;
    text = text.slice(0, match.index).trim().replace(/ (?:via|by|pan|with|na)$/, '');
  }
  if (/\b(?:not|never|nor|no|owe|and|plus|per|each|every|refund|change)\b/.test(text)) return null;
  // Convert just the price phrase, never a product name or a pack size.
  text = text.replace(/\b(fo|for) (.+?)(?= (?:leones?|lewon|leon|le)$|$)/, (match, cue, tail) => {
    const digits = wordsToDigits(tail);
    return /^\d+$/.test(digits) ? cue + ' ' + digits : match;
  });
  const parts = text.match(/^(?:a |i )?(sel|sell|sold|bay|buy|bought|restock|spen|spent|spend|paid for) (.+?) (?:fo |for )?(?:le ?|sle ?)?(\d{1,8}(?:\.\d{1,2})?k?)(?: (?:leones?|lewon|leon|le))?$/);
  if (!parts && allowUnpriced && method?.[0] !== 'credit') {
    const sale = text.match(/^(?:a |i )?(?:sel|sell|sold) (\S+) (.+?)(?: fo| for)?$/);
    if (sale) {
      const qty = quantity(sale[1]);
      const item = vocab.product(sale[2]);
      if (qty && item) return { action: 'sale', qty, item, amount: 0, name: '',
        method: method?.[0] ?? 'cash', category: 'other', note: '' };
    }
  }
  if (!parts) return null;
  const [, verb, subject, total] = parts;
  const amount = parseMoney(total);
  if (!amount || method?.[0] === 'credit') return null;
  if (/^(spen|spent|spend|paid for)$/.test(verb)) {
    if (!/^(?:transport|transpot|okada|keke|fuel|rent|taxi|data|airtime|lunch|petrol|light|wata|salary|repairs)$/.test(subject)) return null;
    return { ...parseLocal(text, vocab.known), action: 'expense', item: '', name: '', note: subject, amount, method: method?.[0] ?? 'cash' };
  }
  const purchase = /^(?:bay|buy|bought|restock)$/.test(verb);
  if (purchase && method) return null;
  const [count, ...rest] = subject.split(' ');
  const qty = quantity(count);
  const item = vocab.product(rest.join(' '));
  if (!item || (!qty && count !== 'su')) return null;
  // Zero means "ask". Never learn an amount or quantity from a previous transaction.
  return { action: purchase ? 'purchase' : 'sale', amount, qty, item, method: method?.[0] ?? 'cash',
    name: '', category: purchase ? 'stock' : 'other', note: '' };
}

// A contact can sound like the opening of a sale. Only reconcile when another
// listener heard an explicit sale and the entire remaining phrase agrees.
export function spokenSale(lines: string[], vocab: Vocabulary) {
  const versions = lines.filter(x => x.trim()).map(plain);
  const sale = versions.find(x => /^(?:a |i )?(?:sel|sell|sold) /.test(x));
  if (!sale) return null;
  const tail = sale.replace(/^(?:a |i )?(?:sel|sell|sold) /, '');
  const matching = versions.map(line => line === 'isatu ' + tail ? sale : line);
  const entry = localEntry(matching, vocab);
  return entry?.action === 'sale' ? entry : null;
}

// A missing or disputed sale price must not be filled in from a stock label.
export function saleReview(lines: string[], vocab: Vocabulary) {
  const versions = lines.filter(line => line.trim()).map(plain);
  if (!versions.some(line => /^(?:a |i )?(?:sel|sell|sold) /.test(line))) return null;
  const entries = versions.map(line => simpleEntry(line.replace(/^isatu /, 'a sel '), vocab, true));
  const first = entries.find(entry => entry?.action === 'sale');
  if (!first || entries.some(entry => !entry || entry.action !== 'sale' || entry.item !== first.item)) return null;
  const totals = new Set(entries.map(entry => entry!.amount));
  // Quantity and payment differences are handled by reviewSpeech before saving.
  return { ...first, amount: totals.size === 1 ? first.amount : 0 };
}

export function localEntry(texts: string[], vocab: Vocabulary): Parsed | null {
  const versions = texts.filter(s => s.trim());
  const repayment = clearRepayment(versions, vocab.known.contacts);
  if (repayment) return repayment;
  let first: Parsed | null = null;
  for (const text of versions) {
    const next = simpleEntry(text, vocab);
    if (!next) return null;
    if (first && (first.action !== next.action || first.amount !== next.amount || first.item !== next.item ||
      first.method !== next.method || first.category !== next.category || first.qty !== next.qty)) return null;
    first = next;
  }
  return first;
}

/** Keep payment evidence separate from the parser's default to cash. */
export function reviewSpeech(entry: Parsed, versions: string[], vocab: Vocabulary, spoken = false) {
  const result = { ...entry };
  const lines = versions.filter(x => x.trim()).map(plain);
  if (spoken && (result.action === 'sale' || result.action === 'unknown') && result.method !== 'credit') result.name = '';
  const heard = new Set(methods.filter(([, re]) => lines.some(line => re.test(line))).map(([m]) => m));
  const unclearMethod = heard.size > 1 || (!heard.size && (spoken || lines.some(line => /\b(?:moni|money|mobile)\b/.test(line))));
  if (heard.size === 1) result.method = [...heard][0];
  if (spoken && result.action === 'sale') {
    const totals = new Set<number>();
    for (const line of lines) {
      const entry = simpleEntry(line.replace(/^isatu /, 'a sel '), vocab, true);
      const cue = line.match(/\b(?:for|fo|le|sle) (\d+(?:\.\d{1,2})?k?)\b|\b(\d+(?:\.\d{1,2})?k?) (?:leones?|lewon|leon|le)\b/);
      if (entry?.action === 'sale') totals.add(entry.amount);
      else if (cue) totals.add(parseMoney(cue[1] || cue[2]));
    }
    if (totals.has(0) || totals.size > 1) result.amount = 0;
  }
  const candidates = lines.map(line => simpleEntry(line, vocab));
  const first = candidates.find(x => x?.item);
  if (!result.item && first) result.item = first.item;
  if (!result.item && result.action === 'sale' && lines.some(line => new RegExp('\\b(' + units + ')\\b').test(line))) result.qty = 0;
  if (result.item && ['sale', 'credit_given', 'purchase'].includes(result.action)) {
    const counts = new Set<number>();
    for (const [i, line] of lines.entries()) {
      const parsed = candidates[i];
      if (parsed?.item) { counts.add(parsed.qty); continue; }
      // "2 milk tin 50" starts with the count. "Tin" is part of the product name.
      const [head, ...tail] = line.split(' ');
      const direct = quantity(head);
      if (direct && tail.join(' ').startsWith(plain(result.item) + ' ')) { counts.add(direct); continue; }
      const m = line.match(new RegExp('(?:^| )(\\S+) (?:' + units + ')(?: |$)'));
      if (m) counts.add(quantity(m[1]));
      else {
        // A pack size in the catalogue (Rice 50kg) is never a sale count.
        const words = line.split(' ');
        const index = words.indexOf(plain(result.item).split(' ')[0]);
        counts.add(index > 0 ? quantity(words[index - 1]) : 0);
      }
    }
    result.qty = counts.size === 1 ? [...counts][0] : 0;
  }
  return { result, unclearMethod };
}
