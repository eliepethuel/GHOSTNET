/**
 * Outil STYLO : analyse l'écriture d'un alias à partir des messages que TU peux lire.
 * Tout se calcule sur l'appareil : le serveur ne voit que du chiffré et n'apprend rien.
 */

export interface StyloInput {
  text: string;
  at: Date;
}

export interface StyloReport {
  messages: number;
  avgWords: number;
  emojiPerMessage: number;
  exclamation: number; // part des messages avec « ! »
  question: number;
  ellipsis: number;
  capitalStart: number; // part des messages qui commencent par une majuscule
  accents: number; // part des messages (≥ 4 mots) qui contiennent un accent
  abbreviations: string[];
  topWords: { word: string; count: number }[];
  peakHours: number[]; // heures (0-23) les plus actives, de la plus forte à la moins forte
  tics: string[];
}

export const STYLO_MIN_MESSAGES = 3;

const EMOJI = /\p{Extended_Pictographic}/gu;
const ACCENT = /[àâäçéèêëîïôöûùüÿœæ]/i;
const SMS = ['slt', 'stp', 'svp', 'pk', 'pq', 'mdr', 'ptdr', 'jsp', 'tkt', 'bjr', 'cc', 'oklm', 'jpp', 'dsl', 'bcp', 'tjr', 'tt', 'ct', 'g', 'c', 'koi', 'kan', 'wsh', 'frr', 'mrc', 'pcq'];
const STOP = new Set(
  (
    'les des une est pas que qui quoi pour dans sur avec mais tout tous toute plus moins aussi comme fait faire ' +
    'elle ils elles nous vous leur leurs mes tes ses mon ton son mais donc car alors ici cette ces cet celui ' +
    'être avoir était sont ont suis été bien très trop peu par sans sous chez entre vers après avant encore ' +
    'déjà jamais rien quand comment pourquoi oui non ouais bon bah ben hein quoi cela ça the and you'
  ).split(' '),
);

const pct = (n: number, total: number) => (total ? Math.round((n / total) * 100) : 0);

export function analyzeStyle(input: StyloInput[]): StyloReport | null {
  const msgs = input.map((m) => ({ ...m, text: m.text.trim() })).filter((m) => m.text.length > 0);
  if (msgs.length < STYLO_MIN_MESSAGES) return null;
  const n = msgs.length;

  let words = 0;
  let emojis = 0;
  let excl = 0;
  let quest = 0;
  let ell = 0;
  let caps = 0;
  let longMsgs = 0;
  let accented = 0;
  const abbr = new Map<string, number>();
  const freq = new Map<string, number>();
  const hours = new Array<number>(24).fill(0);

  for (const m of msgs) {
    const tokens = m.text.toLowerCase().split(/[^\p{L}\p{N}']+/u).filter(Boolean);
    words += tokens.length;
    emojis += (m.text.match(EMOJI) ?? []).length;
    if (m.text.includes('!')) excl++;
    if (m.text.includes('?')) quest++;
    if (m.text.includes('...') || m.text.includes('…')) ell++;
    const first = m.text.match(/\p{L}/u)?.[0];
    if (first && first === first.toUpperCase() && first !== first.toLowerCase()) caps++;
    if (tokens.length >= 4) {
      longMsgs++;
      if (ACCENT.test(m.text)) accented++;
    }
    for (const t of tokens) {
      if (SMS.includes(t) && t.length > 1) abbr.set(t, (abbr.get(t) ?? 0) + 1);
      const w = t.replace(/^[a-z]'/, '');
      if (w.length >= 4 && !STOP.has(w)) freq.set(w, (freq.get(w) ?? 0) + 1);
    }
    hours[m.at.getHours()]++;
  }

  const topWords = [...freq.entries()]
    .filter(([, c]) => c >= 2)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 5)
    .map(([word, count]) => ({ word, count }));
  const peakHours = hours
    .map((count, hour) => ({ hour, count }))
    .filter((h) => h.count > 0)
    .sort((a, b) => b.count - a.count || a.hour - b.hour)
    .slice(0, 3)
    .map((h) => h.hour);
  const abbreviations = [...abbr.entries()].sort((a, b) => b[1] - a[1]).map(([w]) => w);

  const report: StyloReport = {
    messages: n,
    avgWords: Math.round((words / n) * 10) / 10,
    emojiPerMessage: Math.round((emojis / n) * 10) / 10,
    exclamation: pct(excl, n),
    question: pct(quest, n),
    ellipsis: pct(ell, n),
    capitalStart: pct(caps, n),
    accents: longMsgs ? pct(accented, longMsgs) : -1,
    abbreviations,
    topWords,
    peakHours,
    tics: [],
  };

  const tics: string[] = [];
  if (report.avgWords >= 14) tics.push('Écrit de longs messages');
  else if (report.avgWords <= 4) tics.push('Répond en quelques mots');
  if (report.emojiPerMessage >= 1) tics.push('Met des émojis partout');
  else if (emojis === 0) tics.push("N'utilise jamais d'émoji");
  if (report.exclamation >= 50) tics.push('Abuse des « ! »');
  if (report.ellipsis >= 30) tics.push('Laisse traîner des « … »');
  if (report.question >= 50) tics.push('Pose beaucoup de questions');
  if (report.capitalStart <= 20) tics.push('Oublie les majuscules');
  else if (report.capitalStart >= 90) tics.push('Commence toujours par une majuscule');
  if (report.accents >= 0 && longMsgs >= 2 && report.accents <= 20) tics.push('Écrit sans accents');
  if (abbreviations.length) tics.push(`Langage SMS : ${abbreviations.slice(0, 3).join(', ')}`);
  report.tics = tics;
  return report;
}
