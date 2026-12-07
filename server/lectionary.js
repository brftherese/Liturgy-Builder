// Ported from mass-booklet/lib/lectionary.ts and lib/lectionary-dead.json.
// The Mass-for-the-Dead option set is data, not an AI suggestion.
import dead from '../data/lectionary-dead.json' with { type: 'json' };
export function massForTheDeadOptions(){return dead.groups[0];}
export function readingFields(r){return r?{commentary:r.summary||'',body:(r.intro||'')+'\n\n'+(r.text||'')}:{commentary:'',body:''};}
export function defaultDeadChoice(g=massForTheDeadOptions()){return {firstReading:g.slots.firstReading[0]?.id||'',psalm:g.slots.psalm[0]?.id||'',secondReading:g.slots.secondReading[0]?.id||'',acclamation:g.slots.acclamation[0]?.id||'',gospel:g.slots.gospel[0]?.id||''};}
