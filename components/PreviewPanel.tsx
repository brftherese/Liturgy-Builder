
import React, { useRef, useLayoutEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { LiturgyItem, MassMetadata, PageSettings } from '../types';
import { PAGE_DIMENSIONS } from '../constants';
import { Printer, ZoomIn, ZoomOut, Maximize2, Minimize2, RefreshCw, ScanLine, FileText, Settings2, ChevronDown, Columns } from 'lucide-react';

interface PreviewPanelProps {
  items: LiturgyItem[];
  setItems: React.Dispatch<React.SetStateAction<LiturgyItem[]>>;
  metadata: MassMetadata;
  pageSettings: PageSettings;
  setPageSettings: React.Dispatch<React.SetStateAction<PageSettings>>;
}

export const PreviewPanel: React.FC<PreviewPanelProps> = ({ items, setItems, metadata, pageSettings, setPageSettings }) => {
  const [zoom, setZoom] = React.useState(0.55);
  const contentRef = useRef<HTMLDivElement>(null);
  const hiddenMeasureRef = useRef<HTMLDivElement>(null);
  const [totalPages, setTotalPages] = useState(1);
  const [showGuides, setShowGuides] = useState(true);
  const [showSettings, setShowSettings] = useState(false);
  const [showPrintMenu, setShowPrintMenu] = useState(false);
  const [showFitMenu, setShowFitMenu] = useState(false);
  const [forceBlackText, setForceBlackText] = useState(false);

  const PPI = 96; // Standard CSS Inch
  const gapPx = 48; // 0.5 inch visual gap between pages in spread view

  // One geometry for the preview, the measuring copy and the print: the page as printed (landscape swaps).
  const geometry = (s: PageSettings) => {
    const dim = PAGE_DIMENSIONS[s.size];
    let w = parseFloat(dim.width), h = parseFloat(dim.height);
    if (s.orientation === 'landscape') [w, h] = [h, w];
    const marginPx = s.margins * PPI;
    return { wIn: w, hIn: h, pageWidthPx: w * PPI, pageHeightPx: h * PPI, marginPx,
      printableWidthPx: w * PPI - marginPx * 2, printableHeightPx: h * PPI - marginPx * 2 };
  };
  const { pageWidthPx, pageHeightPx, marginPx, printableWidthPx } = geometry(pageSettings);
  const baseFontSizePt = 11 * pageSettings.fontScale;

  // Pages are the browser's own fragmentation, as in print: the content flows into page-high columns, honouring
  // the same break rules (sections kept whole, headings with what follows), and the pages are the columns it fills.
  const columnStyle = (s: PageSettings): React.CSSProperties => {
    const g = geometry(s);
    return {
      height: `${g.pageHeightPx}px`, columnCount: 'auto', columnFill: 'auto', columnWidth: `${g.printableWidthPx}px`,
      columnGap: `${gapPx + g.marginPx * 2}px`, fontSize: `${11 * s.fontScale}pt`, lineHeight: s.lineHeight,
      padding: `${g.marginPx}px`, width: `${g.pageWidthPx}px`, boxSizing: 'border-box',
    };
  };
  const countPages = (el: HTMLElement | null, s: PageSettings) => {
    if (!el) return 1;
    const g = geometry(s), box = el.getBoundingClientRect();
    let right = 0;
    el.querySelectorAll('*').forEach((n) => { const r = (n as HTMLElement).getBoundingClientRect(); if (r.height > 0 && r.width > 0) right = Math.max(right, r.left - box.left); });
    return Math.max(1, Math.floor((right - g.marginPx) / (g.printableWidthPx + gapPx + g.marginPx * 2) + 1e-6) + 1);
  };

  // The settings the hidden copy is laid out with: the page's own, or a candidate while Smart Fit searches.
  const [measureSettings, setMeasureSettings] = useState<PageSettings | null>(null);
  const [fitNote, setFitNote] = useState('');

  useLayoutEffect(() => {
    if (measureSettings) return;
    const measure = () => setTotalPages(countPages(hiddenMeasureRef.current, pageSettings));
    measure();
    let live = true;
    document.fonts?.ready.then(() => { if (live) measure(); });
    return () => { live = false; };
  }, [items, metadata, pageSettings, measureSettings]);

  const totalLayoutWidth = totalPages * pageWidthPx + Math.max(0, totalPages - 1) * gapPx;
  const scaledWidth = totalLayoutWidth * zoom;
  const scaledHeight = pageHeightPx * zoom;

  const handlePrint = (mode: 'standard' | '2up' = 'standard') => {
    if (!contentRef.current) return;
    setShowPrintMenu(false);

    const is2Up = mode === '2up';
    const marginValue = pageSettings.margins;
    
    // STRICT PRINT CSS GENERATION
    // 1. @page: Defines physical margins.
    // For 2-Up, we apply vertical margins to the page itself so they repeat on every sheet.
    // We set horizontal margins to 0 because the split columns handle the side spacing.
    const g = geometry(pageSettings);
    // An explicit size: "statement" is not a CSS page size, and browsers silently printed it on Letter.
    const pageRule = is2Up
        ? `@page { size: ${g.wIn * 2}in ${g.hIn}in; margin: 0; }`
        : `@page { margin: 0; size: ${g.wIn}in ${g.hIn}in; }`;
    // The app's own stylesheets, so the print lays out exactly like the preview it was fitted in.
    // (Not the preview panel's own print rules: their @page margins, !important, shrank every printed page by an inch.)
    const appCss = Array.from(document.querySelectorAll('link[rel="stylesheet"], style'))
        .filter((n) => n.tagName === 'LINK' || !/@page/.test(n.textContent || ''))
        .map((n) => n.tagName === 'LINK' ? `<link rel="stylesheet" href="${(n as HTMLLinkElement).href}">` : `<style>${n.textContent || ''}</style>`)
        .join('\n');

    const colorOverride = forceBlackText ? `
        *, .text-church-900, .text-church-800, .text-church-700, .text-gray-500, .text-gray-400, .text-red-700, .text-blue-600, .text-gray-600, .text-gray-900 {
            color: #000000 !important;
        }
        .border-church-100, .border-church-200, .border-gray-100, .border-gray-200 {
            border-color: #000000 !important;
            border-style: solid !important;
        }
    ` : '';

    const innerHtml = contentRef.current.innerHTML;

    // Print the preview's own pages, not a second layout: every printed page is a window onto the same page-high
    // columns the preview shows, so the print breaks exactly where the preview does (a reflowed 2-Up broke onto
    // 3 sheets what the preview showed on 2). 2-Up puts each page twice on a landscape Letter sheet.
    const cols = `height:${g.pageHeightPx}px;width:${g.pageWidthPx}px;box-sizing:border-box;padding:${g.marginPx}px;`
        + `column-width:${g.printableWidthPx}px;column-count:auto;column-fill:auto;column-gap:${gapPx + g.marginPx * 2}px;`
        + `font-size:${baseFontSizePt}pt;line-height:${pageSettings.lineHeight};`;
    const page = (i: number) => `<div class="pg" style="width:${g.pageWidthPx}px;height:${g.pageHeightPx}px">`
        + `<div style="position:absolute;top:0;left:${-i * (g.pageWidthPx + gapPx)}px"><div style="${cols}">${innerHtml}</div></div></div>`;
    const contentHtml = Array.from({ length: totalPages }, (_, i) => is2Up
        ? `<div class="sheet two-up">${page(i)}<div class="cut"></div>${page(i)}</div>`
        : `<div class="sheet">${page(i)}</div>`).join('');

    const htmlContent = `
      <!DOCTYPE html>
      <html lang="en">
      <head>
        <meta charset="UTF-8">
        <title>${metadata.churchName} - Liturgy</title>
        <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&family=Merriweather:ital,wght@0,300;0,400;0,700;1,300;1,400&family=Cinzel:wght@400;600&display=swap" rel="stylesheet">
        ${appCss}
        <style>
           ${pageRule}
           /* The app's print rules hide all but its own preview; this window holds only the booklet. */
           @media print { body * { visibility: visible !important; } }
           html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
           html, body { height: auto !important; overflow: visible !important; background: white !important; }
           body {
             margin: 0; padding: 0; display: block !important;
             font-size: ${baseFontSizePt}pt;
             line-height: ${pageSettings.lineHeight};
           }
           .sheet { display: flex; break-after: page; page-break-after: always; overflow: hidden; position: relative;
             width: ${g.pageWidthPx * (is2Up ? 2 : 1)}px; height: ${g.pageHeightPx}px; background: white; }
           /* On screen, before the dialog: sheets of paper on grey, as in the preview. */
           @media screen {
             html, body { background: #e7e5e4 !important; }
             body { padding: 28px 0 !important; }
             .sheet { margin: 0 auto 28px; box-shadow: 0 12px 32px rgba(0,0,0,0.16); outline: 1px solid rgba(0,0,0,0.05); }
           }
           .sheet:last-child { break-after: auto; page-break-after: auto; }
           .pg { position: relative; overflow: hidden; flex: none; }
           .cut { position: absolute; top: 0; bottom: 0; left: 50%; border-left: 1px dashed #000; opacity: 0.2; }

           /* Color Override */
           ${colorOverride}
        </style>
      </head>
      <body>
        ${contentHtml}
        <script>
            window.onload = () => { (document.fonts ? document.fonts.ready : Promise.resolve()).then(() => setTimeout(() => window.print(), 150)); };
        </script>
      </body>
      </html>
    `;

    const blob = new Blob([htmlContent], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    const newWindow = window.open(url, '_blank');
    if (!newWindow) {
        alert("Pop-up blocked. Please allow pop-ups to print.");
    }
  };

  const renderContent = (text: string) => {
    return text.split('\n').map((line, i) => (
      <React.Fragment key={i}>
        {line}
        <br />
      </React.Fragment>
    ));
  };

  const formatDate = (dateStr: string) => {
    if (!dateStr) return "";
    try {
        const dateObj = new Date(dateStr + 'T12:00:00');
        if (isNaN(dateObj.getTime())) return dateStr;
        return dateObj.toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
    } catch {
        return dateStr;
    }
  };

  const formatPageNumber = (val: string) => {
    // Standardize page number display to "p. [number]"
    // Remove existing 'p.', 'pg', 'no', '#' prefixes to avoid duplication
    const clean = val.replace(/^(p\.?|pg\.?|no\.?|#)\s*/i, '').trim();
    return `p. ${clean}`;
  };

  // Smart Fit: the largest size whose real layout fills no more than the target pages. Each candidate is laid out in
  // the hidden copy and its pages counted, so one press finds the fit (line wrapping isn't proportional, so a
  // single ratio needed several presses).
  const handleSmartFit = async (targetPages: number) => {
    if (!hiddenMeasureRef.current) return;
    await document.fonts?.ready;
    const base = pageSettings;
    const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
    const at = (m: number): PageSettings => ({ ...base,
      fontScale: parseFloat(clamp(base.fontScale * m, 0.6, 2.5).toFixed(3)),
      verticalGapScale: parseFloat(clamp(base.verticalGapScale * m, 0.2, 2.5).toFixed(3)),
      headerScale: parseFloat(clamp(base.headerScale * Math.sqrt(m), 0.6, 1.8).toFixed(3)) });
    const pagesAt = (m: number) => { const c = at(m); flushSync(() => setMeasureSettings(c)); return countPages(hiddenMeasureRef.current, c); };
    const lo0 = 0.6 / base.fontScale, hi0 = 2.5 / base.fontScale;
    let best: number | null = null;
    if (pagesAt(lo0) <= targetPages) {
      let lo = lo0, hi = hi0;
      if (pagesAt(hi) <= targetPages) lo = hi;
      else for (let i = 0; i < 14 && hi - lo > 0.002; i++) { const mid = (lo + hi) / 2; if (pagesAt(mid) <= targetPages) lo = mid; else hi = mid; }
      best = lo * 0.99; // a hair of room, so a printer's rounding never pushes the last line over
    }
    flushSync(() => setMeasureSettings(null));
    if (best === null) {
      setPageSettings(at(lo0));
      setFitNote(`Even at the smallest size this needs more than ${targetPages} page${targetPages > 1 ? 's' : ''}: shorten it or choose ${targetPages + 1}.`);
    } else {
      setPageSettings(at(best));
      setFitNote('');
    }
  };

  const contentFor = (s: PageSettings) => {
    const baseGap = `${0.5 * s.verticalGapScale}rem`;
    const sectionGap = `${1.25 * s.verticalGapScale}rem`;
    const headerSize = `${1.5 * s.headerScale}em`;
    const subHeaderSize = `${1.0 * s.headerScale}em`;
    const titleSize = `${2.0 * s.headerScale}em`;

    return (
      <>
        <header style={{ marginBottom: sectionGap, paddingBottom: baseGap }} className="text-center border-b-2 border-double border-church-200">
            <h1 style={{ fontSize: titleSize, marginBottom: '0.2em' }} className="font-display font-bold text-church-900 uppercase tracking-widest leading-tight">
                {metadata.churchName}
            </h1>
            <div style={{ marginBottom: baseGap }} className="text-church-700 font-serif italic text-sm">
                {metadata.occasion}
            </div>
            <div className="flex items-center justify-center gap-4 text-[0.8em] font-sans text-gray-500 uppercase tracking-wider">
                <span>{formatDate(metadata.date)}</span>
                <span>•</span>
                <span>{metadata.time}</span>
            </div>
            {metadata.celebrant && (
                <div className="mt-1 text-[0.8em] font-serif text-gray-400">Celebrant: {metadata.celebrant}</div>
            )}
        </header>

        <div className="font-serif text-gray-900">
            {items.map((item, index) => {
                const isLast = index === items.length - 1;
                const isShort = item.content.length < 500 && !item.metadata?.latinContent;
                
                // Logic to show side-by-side translation
                const showSideBySide = ((item.type === 'proper' || item.type === 'ordinary' || item.type === 'hymn') && item.metadata?.latinContent);
                
                return (
                    <div 
                        key={item.id} 
                        className="w-full group" 
                        style={{ 
                            marginBottom: isLast ? 0 : sectionGap,
                            breakInside: isShort ? 'avoid' : 'auto',
                            pageBreakInside: isShort ? 'avoid' : 'auto'
                        }}
                    >
                        {/* Heading Area */}
                        <div style={{ marginBottom: baseGap, breakAfter: 'avoid', pageBreakAfter: 'avoid' }}>
                            {item.type === 'section-title' || item.type === 'header' ? (
                                <h2 style={{ fontSize: headerSize, paddingBottom: '0.2em', marginTop: baseGap }} className="text-center font-display font-bold text-church-800 border-b border-church-100">
                                    {item.title}
                                </h2>
                            ) : (
                                <div className="flex items-baseline justify-between relative" style={{ marginBottom: '0.2em' }}>
                                    <h3 style={{ fontSize: subHeaderSize }} className="font-bold text-church-900 uppercase tracking-wide">
                                        {item.title}
                                    </h3>
                                    <div className="flex items-center gap-2">
                                        {item.metadata?.setting && <span className="text-[0.85em] italic text-gray-600 font-serif mr-2">{item.metadata.setting}</span>}
                                        {(item.metadata?.tune || item.metadata?.reference) && <span className="text-[0.85em] italic text-gray-500 font-sans">{item.metadata.tune || item.metadata.reference}</span>}
                                        {item.metadata?.pageNumber && <span className="text-[0.8em] font-bold text-church-800 font-sans border border-church-200 px-1 rounded ml-2">{formatPageNumber(item.metadata.pageNumber)}</span>}
                                    </div>
                                </div>
                            )}
                            {item.subtitle && <div style={{ marginTop: '-0.2em', marginBottom: baseGap, fontSize: '0.85em' }} className="text-center italic text-gray-600">{item.subtitle}</div>}
                        </div>

                        {/* Content */}
                        {item.type === 'reading' && (
                            <div className="px-4 text-center">
                                <div className="text-[0.95em] font-serif italic text-gray-800 leading-relaxed">{item.content}</div>
                            </div>
                        )}

                        {showSideBySide && item.metadata?.latinContent ? (
                            <div className="grid grid-cols-2 gap-4" style={{ fontSize: '0.95em' }}>
                                <div className="text-right italic text-gray-600 font-serif border-r border-church-100 pr-4">{renderContent(item.metadata.latinContent)}</div>
                                <div className="text-left text-gray-900 font-serif">{renderContent(item.content)}</div>
                            </div>
                        ) : (
                        (item.type !== 'reading' && item.type !== 'header' && item.type !== 'section-title' && item.content.trim() !== '') && (
                            <div className={`${item.type === 'rubric' ? 'text-red-700 italic text-center px-8' : ''} ${item.type === 'hymn' ? 'whitespace-pre-wrap pl-4 border-l-2 border-church-100' : ''} ${item.type === 'prayer' ? 'text-justify' : ''}`} style={{ fontSize: item.type === 'rubric' ? '0.9em' : '1em' }}>
                                {renderContent(item.content)}
                            </div>
                        )
                        )}
                    </div>
                );
            })}
        </div>
        <div style={{ marginTop: sectionGap, paddingTop: baseGap }} className="border-t border-gray-100 text-center">
            <p className="text-[0.7em] text-gray-400 font-sans">Created with Sanctus • {metadata.churchName}</p>
        </div>
      </>
    );
  };

  return (
    <div className="flex-1 bg-stone-100/50 h-full flex flex-col relative overflow-hidden font-sans">
      
      {/* Inject Dynamic Print Styles for Main Window Printing (Ctrl+P) */}
      <style>{`
        @media print {
            @page {
                margin: ${pageSettings.margins}in !important;
                size: ${pageSettings.size} ${pageSettings.orientation} !important;
            }
            /* Override the global index.html reset to allow @page margins to work */
            .printable-content {
                margin: 0 !important;
                padding: 0 !important;
                position: static !important;
                width: 100% !important;
                height: auto !important;
                overflow: visible !important;
                display: block !important;
                /* Reset Preview Columns/Height so content flows naturally across pages */
                column-count: auto !important;
                column-width: auto !important;
                transform: none !important;
            }
            /* Hide the visual 'paper' background divs */
            .print-scaling-container > div:first-child {
                display: none !important;
            }
        }
      `}</style>

      {/* Hidden copy, laid out in page columns exactly like the preview: counts pages and tries Smart Fit candidates */}
      <div className="absolute top-0 left-0 -z-50 opacity-0 pointer-events-none overflow-hidden" style={{ width: 0, height: 0 }} aria-hidden="true">
         <div ref={hiddenMeasureRef} style={columnStyle(measureSettings || pageSettings)}>{contentFor(measureSettings || pageSettings)}</div>
      </div>

      <div className="bg-white/80 backdrop-blur-md border-b border-gray-200/50 px-6 py-3 flex items-center justify-between gap-4 z-20 shadow-sm shrink-0 no-print">
            <div className="flex items-center gap-3">
                <div className="relative group">
                     <select 
                        value={pageSettings.size}
                        onChange={(e) => setPageSettings({...pageSettings, size: e.target.value as any})}
                        className="appearance-none pl-8 pr-8 py-1.5 bg-gray-50 border border-gray-200 rounded-md text-xs font-medium text-gray-700 hover:border-gray-300 focus:outline-none focus:ring-2 focus:ring-church-500 transition-all cursor-pointer"
                     >
                        <option value="statement">Statement (5.5" x 8.5")</option>
                        <option value="letter">Letter (8.5" x 11")</option>
                        <option value="legal">Legal (8.5" x 14")</option>
                    </select>
                    <FileText className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" size={14} />
                    <div className="absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none border-l border-gray-200 pl-1">
                        <ChevronDown className="w-3 h-3 text-gray-400" />
                    </div>
                </div>
                <div className="h-4 w-px bg-gray-200 mx-1"></div>
                <div className="flex items-center bg-gray-50 rounded-md border border-gray-200 p-0.5">
                    <button onClick={() => setZoom(z => Math.max(0.3, z - 0.1))} className="p-1 hover:bg-white hover:shadow-sm rounded-sm text-gray-500 transition-all"><ZoomOut size={14} /></button>
                    <span className="text-[10px] font-mono font-medium text-gray-600 w-10 text-center">{Math.round(zoom * 100)}%</span>
                    <button onClick={() => setZoom(z => Math.min(1.5, z + 0.1))} className="p-1 hover:bg-white hover:shadow-sm rounded-sm text-gray-500 transition-all"><ZoomIn size={14} /></button>
                </div>
            </div>
            <div className="flex items-center gap-2">
                 <div className="relative">
                    <button 
                        onClick={() => setShowFitMenu(!showFitMenu)} 
                        className="flex items-center gap-2 px-3 py-1.5 text-xs font-medium text-gray-700 bg-white border border-gray-200 rounded-md hover:bg-gray-50 transition-colors shadow-sm"
                    >
                        <ScanLine size={14} />
                        <span className="hidden sm:inline">Smart Fit</span>
                        <ChevronDown size={12} className={`transition-transform duration-200 ${showFitMenu ? 'rotate-180' : ''}`} />
                    </button>
                    {showFitMenu && (
                        <>
                            <div className="fixed inset-0 z-10" onClick={() => setShowFitMenu(false)}></div>
                            <div className="absolute top-full left-0 mt-1 w-40 bg-white rounded-md shadow-lg border border-gray-200 z-20 py-1 overflow-hidden animate-in fade-in slide-in-from-top-2 duration-100">
                                 <button 
                                    onClick={() => { handleSmartFit(1); setShowFitMenu(false); }}
                                    className="w-full text-left px-4 py-2 text-xs text-gray-700 hover:bg-church-50 hover:text-church-700 flex items-center gap-2"
                                >
                                    <Minimize2 size={14} className="text-gray-400" /> Fit to 1 Page
                                </button>
                                <button 
                                    onClick={() => { handleSmartFit(2); setShowFitMenu(false); }}
                                    className="w-full text-left px-4 py-2 text-xs text-gray-700 hover:bg-church-50 hover:text-church-700 flex items-center gap-2"
                                >
                                    <Maximize2 size={14} className="text-gray-400" /> Fit to 2 Pages
                                </button>
                            </div>
                        </>
                    )}
                 </div>
                 {fitNote && <span className="text-[11px] text-red-700 italic max-w-xs leading-tight">{fitNote}</span>}
            </div>
            <div className="flex items-center gap-3">
                 <button onClick={() => setShowSettings(!showSettings)} className={`flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-md transition-all border ${showSettings ? 'bg-church-50 text-church-800 border-church-200' : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'}`}><Settings2 size={14} /><span>Layout</span></button>
                 
                 <div className="relative">
                    <button 
                        onClick={() => setShowPrintMenu(!showPrintMenu)} 
                        className="flex items-center gap-2 px-4 py-1.5 text-xs font-bold text-white bg-church-800 rounded-md hover:bg-church-900 shadow-sm transition-transform active:scale-95"
                    >
                        <Printer size={14} />
                        <span>Print</span>
                        <ChevronDown size={12} className={`transition-transform duration-200 ${showPrintMenu ? 'rotate-180' : ''}`} />
                    </button>
                    {showPrintMenu && (
                        <>
                            <div className="fixed inset-0 z-10" onClick={() => setShowPrintMenu(false)}></div>
                            <div className="absolute right-0 mt-2 w-64 bg-white rounded-md shadow-lg border border-gray-200 z-20 py-1 overflow-hidden animate-in fade-in slide-in-from-top-2 duration-100">
                                <button 
                                    onClick={() => handlePrint('standard')}
                                    className="w-full text-left px-4 py-2.5 text-sm text-gray-700 hover:bg-church-50 hover:text-church-700 flex items-center gap-2"
                                >
                                    <FileText size={14} className="text-gray-400" /> Standard Print
                                </button>
                                {pageSettings.size === 'statement' && (
                                    <button 
                                        onClick={() => handlePrint('2up')}
                                        className="w-full text-left px-4 py-2.5 text-sm text-gray-700 hover:bg-church-50 hover:text-church-700 flex items-center gap-2 border-t border-gray-100"
                                    >
                                        <Columns size={14} className="text-gray-400" /> 2-Up on Letter (Landscape)
                                    </button>
                                )}
                                <div className="px-4 py-2 border-t border-gray-100 bg-gray-50/50">
                                    <label className="flex items-center gap-2 text-xs font-medium text-gray-700 cursor-pointer select-none">
                                        <input 
                                            type="checkbox" 
                                            checked={forceBlackText} 
                                            onChange={(e) => setForceBlackText(e.target.checked)} 
                                            className="rounded border-gray-300 text-church-600 focus:ring-church-500 w-3.5 h-3.5" 
                                        />
                                        Force Black Text (No Gray)
                                    </label>
                                </div>
                            </div>
                        </>
                    )}
                 </div>
            </div>
      </div>

      {showSettings && (
            <div className="bg-white/95 backdrop-blur-md border-b border-gray-200/50 px-6 py-4 shadow-sm z-10 animate-in slide-in-from-top-2 duration-200 no-print relative">
                <div className="max-w-4xl mx-auto">
                    <div className="flex items-center justify-between mb-4">
                        <h3 className="text-xs font-bold text-gray-400 uppercase tracking-wider flex items-center gap-2"><Settings2 size={12}/> Manual Adjustments</h3>
                        <button onClick={() => setPageSettings(prev => ({...prev, fontScale: 1.0, lineHeight: 1.3, margins: 0.5, verticalGapScale: 1.0, headerScale: 1.0}))} className="text-[10px] text-gray-400 hover:text-church-600 flex items-center gap-1 px-2 py-1 rounded hover:bg-gray-50 transition-colors">
                            <RefreshCw size={10} /> Reset Defaults
                        </button>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-6">
                        <div className="space-y-2">
                            <div className="flex justify-between items-center text-xs">
                                <span className="font-medium text-gray-700">Font Scale</span>
                                <input type="number" min="0.5" max="3.0" step="0.05" value={pageSettings.fontScale} onChange={(e) => setPageSettings({...pageSettings, fontScale: parseFloat(e.target.value) || 0})} className="w-12 text-right bg-gray-50 border border-gray-200 rounded px-1 py-0.5 text-[10px] font-mono focus:outline-none focus:ring-1 focus:ring-church-500" />
                            </div>
                            <input type="range" min="0.5" max="3.0" step="0.05" value={pageSettings.fontScale} onChange={(e) => setPageSettings({...pageSettings, fontScale: parseFloat(e.target.value)})} className="w-full h-1.5 bg-gray-200 rounded-lg appearance-none cursor-pointer accent-church-600" />
                        </div>
                        <div className="space-y-2">
                            <div className="flex justify-between items-center text-xs">
                                <span className="font-medium text-gray-700">Line Height</span>
                                <input type="number" min="0.8" max="2.5" step="0.05" value={pageSettings.lineHeight} onChange={(e) => setPageSettings({...pageSettings, lineHeight: parseFloat(e.target.value) || 0})} className="w-12 text-right bg-gray-50 border border-gray-200 rounded px-1 py-0.5 text-[10px] font-mono focus:outline-none focus:ring-1 focus:ring-church-500" />
                            </div>
                             <input type="range" min="0.8" max="2.5" step="0.05" value={pageSettings.lineHeight} onChange={(e) => setPageSettings({...pageSettings, lineHeight: parseFloat(e.target.value)})} className="w-full h-1.5 bg-gray-200 rounded-lg appearance-none cursor-pointer accent-church-600" />
                        </div>
                        <div className="space-y-2">
                             <div className="flex justify-between items-center text-xs">
                                <span className="font-medium text-gray-700">Spacing</span>
                                <input type="number" min="0.0" max="3.0" step="0.1" value={pageSettings.verticalGapScale} onChange={(e) => setPageSettings({...pageSettings, verticalGapScale: parseFloat(e.target.value) || 0})} className="w-12 text-right bg-gray-50 border border-gray-200 rounded px-1 py-0.5 text-[10px] font-mono focus:outline-none focus:ring-1 focus:ring-church-500" />
                            </div>
                            <input type="range" min="0.0" max="3.0" step="0.1" value={pageSettings.verticalGapScale} onChange={(e) => setPageSettings({...pageSettings, verticalGapScale: parseFloat(e.target.value)})} className="w-full h-1.5 bg-gray-200 rounded-lg appearance-none cursor-pointer accent-church-600" />
                        </div>
                        <div className="space-y-2">
                            <div className="flex justify-between items-center text-xs">
                                <span className="font-medium text-gray-700">Headers</span>
                                <input type="number" min="0.5" max="2.0" step="0.1" value={pageSettings.headerScale} onChange={(e) => setPageSettings({...pageSettings, headerScale: parseFloat(e.target.value) || 0})} className="w-12 text-right bg-gray-50 border border-gray-200 rounded px-1 py-0.5 text-[10px] font-mono focus:outline-none focus:ring-1 focus:ring-church-500" />
                            </div>
                            <input type="range" min="0.5" max="2.0" step="0.1" value={pageSettings.headerScale} onChange={(e) => setPageSettings({...pageSettings, headerScale: parseFloat(e.target.value)})} className="w-full h-1.5 bg-gray-200 rounded-lg appearance-none cursor-pointer accent-church-600" />
                        </div>
                        <div className="space-y-2">
                             <div className="flex justify-between items-center text-xs">
                                <span className="font-medium text-gray-700">Margins</span>
                                <input type="number" min="0.1" max="1.5" step="0.05" value={pageSettings.margins} onChange={(e) => setPageSettings({...pageSettings, margins: parseFloat(e.target.value) || 0})} className="w-12 text-right bg-gray-50 border border-gray-200 rounded px-1 py-0.5 text-[10px] font-mono focus:outline-none focus:ring-1 focus:ring-church-500" />
                            </div>
                            <input type="range" min="0.1" max="1.5" step="0.05" value={pageSettings.margins} onChange={(e) => setPageSettings({...pageSettings, margins: parseFloat(e.target.value)})} className="w-full h-1.5 bg-gray-200 rounded-lg appearance-none cursor-pointer accent-church-600" />
                        </div>
                    </div>
                </div>
            </div>
      )}

      <div className="flex-1 overflow-auto relative print-reset-height p-8 md:p-12 print:p-0">
        <div 
          className="relative mx-auto transition-all duration-200 ease-in-out origin-top-left"
          style={{ 
            width: `${scaledWidth}px`,
            height: `${scaledHeight}px`,
          }}
        >
          <div 
            className="print-scaling-container"
            style={{ 
                transform: `scale(${zoom})`,
                transformOrigin: 'top left',
                width: `${totalLayoutWidth}px`,
                height: `${pageHeightPx}px`,
            }}
          >
            <div className="absolute top-0 left-0 flex no-print pointer-events-none" style={{ gap: gapPx }}>
                {Array.from({ length: totalPages }).map((_, i) => (
                <div 
                    key={i} 
                    className="bg-white shadow-[0_20px_50px_-12px_rgba(0,0,0,0.15)] ring-1 ring-black/5 relative"
                    style={{ width: `${pageWidthPx}px`, height: `${pageHeightPx}px` }}
                >
                    <span className="absolute bottom-2 right-4 text-[10px] text-gray-300 font-mono">Page {i + 1}</span>
                    {showGuides && (
                        <div 
                        className="absolute border border-dashed border-cyan-100 pointer-events-none"
                        style={{ 
                            top: `${marginPx}px`, left: `${marginPx}px`, 
                            right: `${marginPx}px`, bottom: `${marginPx}px` 
                        }}
                        />
                    )}
                </div>
                ))}
            </div>

            <div className="relative z-10 print-force-block">
                <div 
                ref={contentRef}
                className="print-reset-columns printable-content"
                style={{ ...columnStyle(pageSettings), width: '100%', minWidth: '100%' }}
                >
                    {contentFor(pageSettings)}
                </div>
            </div>
          </div>

        </div>
      </div>
      
      <style>{`
        @media print {
          @page {
             margin: ${pageSettings.margins}in;
             size: ${pageSettings.size} ${pageSettings.orientation};
          }
        }
      `}</style>
    </div>
  );
};
