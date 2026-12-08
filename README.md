# Sanctus Liturgy Builder

Sanctus is a React/Vite worship-aid editor with a server-side Express API. Calendar facts, the observed US celebration, liturgical cycle, propers, GABC text, and PDF text extraction are deterministic and cached locally. Gemini is used only when a chant translation is not already stored, and for classifying an ambiguous edit/PDF block; it never supplies the day or silently rewrites imported text.

## Data

- The US calendar is `romcal` 3.0.0-dev.140 with `@romcal/calendar.united-states`, including observed celebrations, alternatives, Latin names, and cycles.
- Proper assignments come from the vendored Sanctus table derived from jgabc's `propriumNoviOrdinis`; score text comes from the vendored GregoBase GABC records. GABC is transformed to plain sung text and its `commentary` citation is retained.
- US readings are fetched from the USCCB page with a named User-Agent and cached per date. The parser is covered by offline HTML fixtures in tests.
- `data/translations.json` is the correction store. An editor correction via `PUT /api/translations/:id` wins before any new translation. New AI results are marked `unreviewed`.

The jgabc data is used under the terms of that project. GregoBase scores remain subject to their source/licensing terms. Douay-Rheims text, where added to the translation corpus, is public-domain text; attribution is retained with the vendored data. Verify local licensing requirements before redistribution.

## API

`GET /api/day?date=YYYY-MM-DD`, `GET /api/feasts?q=...`, `GET /api/propers?date=...`, `POST /api/import-pdf`, `POST /api/translate`, `PUT /api/translations/:id`, and `POST /api/edit` are the supported endpoints. The old open `/api/gemini` proxy no longer exists. AI endpoints use only the server's `gemini-3.5-flash` key and share a 60 requests/hour address limit.

PDF import: `/usr/bin/pdftotext` (reading order, so two-column hymn verses stay whole) extracts the text, and one AI call (`gemini-4-hydrogen-medium` through infinity, job `pdf`) sorts it into items and details; every subtitle, number, citation and text it returns must appear in the PDF text or is dropped (`checkStructured`). Without the AI, known headings split the text and stray lines show as `Unplaced from PDF`. The import replaces the page (Undo restores it) and fills the date, occasion, celebrant and time.

## Development

```sh
npm install
npm run build
node --test
node server.js
```

AI (first translation of a chant, chat edits) goes through infinity's `/ai/v1` endpoint on the same machine (`server/ai.js`): translations on Claude Opus 5.5 (the Claude API credit, then Claude on Antigravity), edits on Gemini 4 Hydrogen. The app holds no AI key. Every translation is stored (by chant id, and by a hash of its Latin), so no Latin is translated twice; usage is in `npm run ai-usage` in `~/infinity`.
