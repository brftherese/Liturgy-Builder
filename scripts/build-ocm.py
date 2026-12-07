#!/usr/bin/env python3
"""Build data/ocm.json from the OCM 1988 transcription (research/ocm/*.jsonl) and vendor the scores.

Inputs:
  data/ocm-source/out-t*.jsonl   one Mass per line, transcribed from the Ordo Cantus Missae 1988 and the GR 1974 and
                                 checked against page images of both books (2026-12-06/07). t1 Advent-Christmas,
                                 t2 Lent-Triduum, t3 Easter, t4 Ordinary Time and the n.136-141 variants, t5/t6 saints,
                                 t7 Commons, t8 ritual/votive/dead, t9 the older chants that may be kept (nn.397-485).
  data/ocm-source/overrides.json hand corrections: {"<key>/<slot>/<incipit>": "<gregobase id>" | null}
  data/ocm-source/extra-scores.json  GregoBase scores the cache lacks
  research/chants.csv            GregoBase metadata dump (not shipped; bbloomf/gregobase-backup)
  ~/office-designer/gregobase-cache.json   scores by GregoBase id
Outputs: data/ocm.json, data/gabc.json (new scores added), research/unmatched.txt

Which score for an incipit: the same usage (introit, gradual…) and the same opening words; then the page the
transcription cites in the GR 1974; then, by book, GR 1974 > GR 1961 > Liber Usualis 1961 > GR 1908 > Gregorian
Missal 1990 > the rest (the owner: the traditional chant where it is the same chant).
"""
import csv, json, os, re, sys, unicodedata, glob

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
R = os.path.join(ROOT, 'research')
SRC = os.path.join(ROOT, 'data', 'ocm-source')
SLOT_USAGE = {'in': 'in', 'gr': 'gr', 'al': 'al', 'tr': 'tr', 'seq': 'se', 'of': 'of', 'co': 'co'}
BOOKS = [('Graduale Romanum, Solesmes, 1974', 60), ('Graduale Romanum, Solesmes, 1961', 50),
         ('The Liber Usualis, Solesmes, 1961', 40), ('Graduale Romanum, Vatican, 1908', 35),
         ('Gregorian Missal, Solesmes, 1990', 30)]


def norm(s):
    s = re.sub(r'\([^)]*\)', ' ', str(s))
    s = unicodedata.normalize('NFD', s).encode('ascii', 'ignore').decode().lower()
    s = re.sub(r'\bhier', 'ier', s).replace('sollemn', 'solemn').replace('genetrix', 'genitrix')
    s = s.replace('j', 'i').replace('ae', 'e').replace('oe', 'e').replace('y', 'i')
    s = re.sub(r'\bv\b|[^a-z. ]', ' ', s)
    return re.sub(r'\s+', ' ', s).strip()


def words(s):
    return [w for w in norm(s).replace('.', ' ').split() if w]


def load_chants():
    out = {}
    with open(os.path.join(R, 'chants.csv'), newline='') as f:
        for x in csv.DictReader(f):
            if x['hidden'] == '1':
                continue
            u = x['usage_codes']
            if u not in SLOT_USAGE.values():
                continue
            head = norm(x['title']).split('...')[0].replace('.', ' ').split()
            out.setdefault(u, []).append({'id': x['id'], 'title': x['title'], 'head': head,
                                          'sources': x['sources'], 'cantus': x['cantus_id']})
    return out


def book_score(sources):
    return max([s for b, s in BOOKS if b in sources] or [0])


def match(chants, cache, slot, incipit, src):
    u = SLOT_USAGE.get(slot)
    if not u:
        return None, 'slot'
    want = words(incipit)
    page = re.search(r'GR p\.?\s*(\d+)', src or '')
    best = []
    for c in chants.get(u, []):
        h = c['head']
        n = min(len(h), len(want))
        if n == 0 or h[:n] != want[:n]:
            continue
        if n < min(2, len(want), len(h)):
            continue
        score = n * 5 + book_score(c['sources'])
        if page and re.search(r'Graduale Romanum, Solesmes, 1974, p\. %s\b' % page.group(1), c['sources']):
            score += 100
        if c['id'] in cache:
            score += 20
        best.append((score, c))
    if not best:
        return None, 'none'
    best.sort(key=lambda t: -t[0])
    top = best[0]
    if top[1]['id'] not in cache:
        # The same chant under the same title with a score we have (the GR 1974 entry may lack a transcription).
        same = [t for t in best if t[1]['id'] in cache and t[1]['head'] == top[1]['head'] and (t[1]['cantus'] == top[1]['cantus'] or not t[1]['cantus'] or not top[1]['cantus'])]
        if same:
            top = same[0]
    flag = ''
    if top[1]['id'] not in cache:
        flag = 'no score cached'
    rivals = [c for s, c in best[1:] if s >= top[0] - 5 and c['cantus'] != top[1]['cantus'] and c['title'] != top[1]['title']]
    if rivals:
        flag = (flag + '; ' if flag else '') + 'ambiguous: ' + ', '.join(f"{c['id']} {c['title']}" for c in rivals[:3])
    return top[1], flag


def option(o, cid):
    """One option in the engine's shape: {incipit, id, src?, note?, when?: {year, cycle, feria, season}}."""
    opt = {'incipit': re.sub(r'\s*\([^)]*\)', '', o['incipit']).strip(), 'id': cid}
    if o.get('src'):
        opt['src'] = o['src']
    notes = [str(o[k]) for k in ('note', 'use', 'label', 'cf') if o.get(k)]
    if o.get('adlib'):
        notes.append('ad libitum')
    if o.get('vel'):
        notes.append('vel')
    psalm = o.get('ps') or o.get('psalm')
    if psalm:
        opt['psalm'] = psalm
    when = {}
    y = str(o.get('year') or '').replace(' ', '')
    if y in ('I', 'II'):
        when['year'] = y
    elif y == 'unknown':
        notes.append('year uncertain in the OCR')
    if o.get('cycle'):
        when['cycle'] = [c for c in re.findall(r'[ABC]', str(o['cycle']))]
    if o.get('feria'):
        f = str(o['feria'])
        when['feria'] = [int(d) for d in re.findall(r'[2-7]', f.split('(')[0])]
        if '(' in f:
            notes.append(f[f.index('('):])
    season = str(o.get('season') or '')
    if season:
        low = season.lower()
        when['season'] = ('nonpaschal' if 'extra' in low else 'paschal' if 't.p' in low or 'pasch' in low
                          else 'nonlent' if 'non' in low and 'lent' in low else 'lent' if 'lent' in low or 'quadrag' in low else season)
    if when:
        opt['when'] = when
    if notes:
        opt['note'] = '; '.join(notes)
    return opt


# Hand corrections after checking the page images (kept here so a re-transcription cannot undo them).
#   advent 17-24 Dec, feria 3 and 6 (OCM nn.5, 8): "IN., GR. A summo caelo, OF. et CO. e sabbato Q.T. Adventus" -
#     the Ember Saturday's Offertory and Communion, as GR 1974 p.28 prints them for feria 3.
#   "Missa Si diligis me, de Communi summorum pontificum" (OCM nn.397-485 send to the chants "in Graduali Romano
#     hucusque exstantibus", i.e. the Graduale before 1974, whose Common of Popes this is).
POPES = {'in': [{'incipit': 'Si diligis me', 'src': 'GR 1961 Commune Summorum Pontificum'}],
         'gr': [{'incipit': 'Exaltent eum', 'src': 'GR 1961 Commune Summorum Pontificum'}],
         'al': [{'incipit': 'Tu es Petrus', 'src': 'GR 1961 Commune Summorum Pontificum'}],
         'of': [{'incipit': 'Ecce dedi verba mea', 'src': 'GR 1961 Commune Summorum Pontificum'}],
         'co': [{'incipit': 'Tu es Petrus', 'src': 'GR 1961 Commune Summorum Pontificum'}]}
EMBER = {'of': [{'incipit': 'Exsulta satis', 'src': 'GR p.28; OCM p.29 n.5 (e sabbato Q.T. Adventus)'}],
         'co': [{'incipit': 'Exsultavit ut gigas', 'src': 'GR p.28; OCM p.29 n.5 (e sabbato Q.T. Adventus)'}]}


def fix(m):
    if m['key'] in ('advent-dec17-24-feria-3', 'advent-dec17-24-feria-6'):
        m['parts'].update(EMBER)
    text = ' '.join([m.get('basis') or '', *(m.get('rubrics') or []), m.get('title') or '',
                     *[o.get('incipit', '') for o in (m['parts'].get('in') or [])]]).lower()
    if m['key'] == 'gr-common-si-diligis-me' or ('si diligis me' in text and m['key'].startswith('kept-')):
        for slot, opts in POPES.items():
            have = m['parts'].get(slot) or []
            if not have or (slot == 'in' and m['key'] == 'kept-469-1123'):
                m['parts'][slot] = have or opts
    return m


def main():
    cache = json.load(open(os.path.expanduser('~/office-designer/gregobase-cache.json')))
    extra = os.path.join(SRC, 'extra-scores.json')  # scores fetched from GregoBase that the cache lacks
    if os.path.exists(extra):
        cache.update(json.load(open(extra)))
    chants = load_chants()
    over_path = os.path.join(SRC, 'overrides.json')
    overrides = json.load(open(over_path)) if os.path.exists(over_path) else {}
    gabc_path = os.path.join(ROOT, 'data/gabc.json')
    gabc = json.load(open(gabc_path))
    masses, problems = {}, []
    for path in sorted(glob.glob(os.path.join(SRC, 'out-*.jsonl'))):
        for line in open(path):
            line = line.strip()
            if not line:
                continue
            m = fix(json.loads(line))
            key = m['key']
            parts = {}
            for slot, opts in (m.get('parts') or {}).items():
                if slot == 'other':
                    parts['other'] = opts
                    continue
                out = []
                for o in opts:
                    ok = f"{key}/{slot}/{o['incipit']}"
                    if ok in overrides:
                        cid, flag = overrides[ok], 'override'
                        if cid is None:
                            continue
                    else:
                        c, flag = match(chants, cache, slot, o['incipit'], o.get('src'))
                        cid = c and c['id']
                    if not cid:
                        problems.append(f"{key}\t{slot}\t{o['incipit']}\t{o.get('src','')}\tNO MATCH ({flag})")
                        continue
                    if flag and flag != 'override':
                        problems.append(f"{key}\t{slot}\t{o['incipit']}\t{o.get('src','')}\t{cid}\t{flag}")
                    if cid not in gabc and cid in cache:
                        gabc[cid] = cache[cid]
                    out.append(option(o, cid))
                parts[slot] = out
            if key in masses:
                problems.append(f"{key}\tDUPLICATE KEY in {os.path.basename(path)}")
            masses[key] = {k: m[k] for k in ('n', 'title', 'rank', 'date', 'basis', 'commPsalm', 'rubrics') if m.get(k)}
            masses[key]['parts'] = parts
    json.dump({'source': 'Ordo Cantus Missae 1988 (editio typica altera), resolved against the Graduale Romanum 1974',
               'masses': masses}, open(os.path.join(ROOT, 'data/ocm.json'), 'w'), ensure_ascii=False, indent=1)
    json.dump(gabc, open(gabc_path, 'w'), ensure_ascii=False, separators=(',', ':'))
    open(os.path.join(R, 'unmatched.txt'), 'w').write('\n'.join(problems) + '\n')
    print(len(masses), 'masses;', len(problems), 'problems; gabc', len(gabc))


if __name__ == '__main__':
    main()
