// The Missal's official English goes on a Graduale proper only when the Missal's Latin is the same text as
// the chant (Introit ↔ entrance antiphon, Communio ↔ communion antiphon). They often differ: on the First
// Sunday of Lent the Communio is "Scápulis suis" and the Missal's is "Non in solo pane"; on 2026-12-25 iBreviary's
// Latin page is the Vigil Mass while its English page is the Mass during the Night. Then the chain in
// translation.js (stored, Douay-Rheims, one AI translation marked unreviewed) supplies the English instead.
const words = (value) => String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().match(/[a-z]+/g) || [];

/** True when at least 70% of the shorter text's words appear, in order, in the other. */
export function latinMatches(chant, missalLatin) {
  const source = words(missalLatin), target = words(chant);
  if (!source.length || !target.length) return false;
  let at = 0, matched = 0;
  for (const word of target) { const found = source.indexOf(word, at); if (found < 0) continue; matched++; at = found + 1; }
  return matched / Math.min(source.length, target.length) >= 0.7;
}

const body = (value) => (value && typeof value === 'object' ? value.body : value) || '';

/** Puts the Missal English on the Introit and Communio items whose Latin matches. Mutates and returns items. */
export function applyMissal(items, la, en) {
  if (!la || !en) return items;
  for (const [title, field] of [['Introit', 'entranceAntiphon'], ['Communio', 'communionAntiphon']]) {
    const item = items.find((x) => x.title === title);
    const latin = body(la[field]), english = body(en[field]).trim();
    if (item && english && latinMatches(item.latinText, latin)) {
      item.missalEnglish = english;
      item.text = english;
      item.translationStatus = 'reviewed';
    }
  }
  return items;
}
