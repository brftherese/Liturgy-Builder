import React, { useState, useEffect, useRef } from 'react';
import { LiturgyItem, MassMetadata } from '../types';
import { Wand2, BrainCircuit, FileUp, ChevronLeft, ChevronRight, Loader2, Search, Github, X } from 'lucide-react';
import { COMMON_ORDINARIES } from '../constants';
import { translateText, fetchPropers, fetchOtherMasses, toProper, resolveLiturgicalDay, importLiturgyFromPdf, enrichLiturgyItems } from '../services/geminiService';

interface DetailsPanelProps {
  items: LiturgyItem[];
  setItems: React.Dispatch<React.SetStateAction<LiturgyItem[]>>;
  metadata: MassMetadata;
  setMetadata: React.Dispatch<React.SetStateAction<MassMetadata>>;
  saveHistory: () => void;
}

export const DetailsPanel: React.FC<DetailsPanelProps> = ({ 
    items,
    setItems,
    metadata, 
    setMetadata,
    saveHistory
}) => {
  const [isGenerating, setIsGenerating] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [importStatus, setImportStatus] = useState<string>(""); 
  const [isLookingUp, setIsLookingUp] = useState<'date' | 'feast' | null>(null);
  const [activeTab, setActiveTab] = useState<'details' | 'settings'>('details');
  const [feastOptions, setFeastOptions] = useState<{title: string, date?: string, use?: string}[]>([]);
  const [showFeastModal, setShowFeastModal] = useState(false);
  const [dayInfo, setDayInfo] = useState<any>(null);
  const [massOptions, setMassOptions] = useState<any[]>([]);
  // The chant chooser: the server's last answer (each proper's options, the day's celebrations), the Mass chosen
  // (use: a celebration of the day or a Mass by name; mass: one of a feast's several Masses) and the chants chosen.
  const [propersInfo, setPropersInfo] = useState<any>(null);
  const [otherMasses, setOtherMasses] = useState<any[]>([]);
  const [massChoice, setMassChoice] = useState<{ mass: string; use: string; choose: Record<string, string>; date?: string }>({ mass: '', use: '', choose: {} });
  // A choice belongs to its date: Dec 24's evening Mass (use 'eve') carried to Dec 25 asked for an eve of Dec 25 (2026-12-17).
  const sameDay = (key: 'mass' | 'use') => massChoice.date === metadata.date ? massChoice[key] : '';
  const [busySlot, setBusySlot] = useState<string | null>(null);
  const [isCollapsed, setIsCollapsed] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { fetchOtherMasses().then(setOtherMasses).catch(() => setOtherMasses([])); }, []);
  useEffect(() => { setPropersInfo(null); }, [metadata.date]);
  // The date the occasion was written for (by him or by Auto-populate). Auto-populate on another date writes that day's
  // title (2026-12-14, the owner: "the auto populate doesn't get the correct occasion/feast title when the date is changed").
  const occasionDate = useRef<string | null>(null);
  useEffect(() => { if (!metadata.date) return; fetch(`/api/day?date=${encodeURIComponent(metadata.date)}`).then(r => r.ok ? r.json() : null).then(setDayInfo).catch(() => setDayInfo(null)); }, [metadata.date]);


  const handleOrdinarySettingChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newSetting = e.target.value;
    setMetadata(prev => ({ ...prev, ordinarySetting: newSetting }));
    
    setItems(prevItems => prevItems.map(item => {
        const isOrdinary = item.type === 'ordinary';
        const isCredo = item.title.toLowerCase().includes('credo') || item.title.toLowerCase().includes('creed');
        if (isOrdinary && !isCredo) {
            return { ...item, metadata: { ...item.metadata, setting: newSetting } };
        }
        return item;
    }));
  };

  // Propers with no English yet: the server's chain (stored, Douay-Rheims, one AI translation marked unreviewed)
  // fills them one at a time, each shown as soon as it arrives.
  const fillTranslations = async (list: LiturgyItem[]) => {
    for (const item of list) {
      const latin = item.metadata?.latinContent, chantId = item.metadata?.chantId;
      if (item.type !== 'proper' || item.content || !latin || !chantId) continue;
      try {
        const english = await translateText(latin, chantId, item.metadata?.reference);
        setItems(prev => prev.map(x => x.id === item.id && !x.content ? { ...x, content: english, metadata: { ...x.metadata, translationStatus: 'unreviewed' } } : x));
      } catch (err) {
        console.error(`Translation of ${item.title} failed`, err);
      }
    }
  };

  const generatePropers = async (date: string, occasion: string, settingOverride?: string, mass = '', use = '') => {
    saveHistory();
    setIsGenerating(true);
    try {
      const result = await fetchPropers(date, { setting: settingOverride || metadata.ordinarySetting, mass, use });
      if (result.massChoiceRequired) { setMassOptions(result.massOptions || []); return; }
      const propers = (result.items || []).map(toProper);
      const currentSetting = settingOverride || metadata.ordinarySetting;

      const newItems: LiturgyItem[] = propers.map((p: any) => {
        const isCredo = p.title.toLowerCase().includes('creed') || p.title.toLowerCase().includes('credo');
        let setting = undefined;
        if (p.type === 'ordinary') {
            setting = isCredo ? 'Credo III' : currentSetting;
        }

        return {
          id: crypto.randomUUID(),
          type: p.type,
          title: p.title,
          content: p.text,
          metadata: { 
            reference: p.reference,
            latinContent: p.latinText,
            setting: setting,
            translationStatus: p.translationStatus,
            chantId: p.type === 'proper' ? String(p.id || '') || undefined : undefined,
            slot: p.type === 'proper' ? p.slot : undefined
          }
        };
      });
      setItems(newItems);
      setPropersInfo(result);
      setMassChoice({ mass, use, choose: {}, date });
      const title = (result.celebrations || []).find((c: any) => c.use === result.use)?.label || result.celebration;
      if (title && (!occasion.trim() || occasionDate.current !== date || use || mass)) {
        setMetadata(prev => ({ ...prev, occasion: title }));
        occasionDate.current = date;
      }
      await fillTranslations(newItems);
    } catch (e: any) {
      console.error(e);
      alert(e?.message || "Failed to generate propers.");
    } finally {
      setIsGenerating(false);
    }
  };

  // Another chant for one proper: only that item changes, in place; the rest of the booklet is left as edited.
  const chooseChant = async (slot: string, id: string) => {
    if (!metadata.date) return;
    const choose = { ...massChoice.choose, [slot]: id };
    setBusySlot(slot);
    try {
      const result = await fetchPropers(metadata.date, { setting: metadata.ordinarySetting, mass: sameDay('mass'), use: sameDay('use'), choose });
      const p = (result.items || []).find((x: any) => x.type === 'proper' && x.slot === slot);
      if (!p) return;
      saveHistory();
      let changed: LiturgyItem | null = null;
      setItems(prev => prev.map(x => {
        if (x.type !== 'proper' || x.metadata?.slot !== slot) return x;
        changed = { ...x, title: p.title, content: p.text || '', metadata: { ...x.metadata, latinContent: p.latinText || '', reference: p.reference || '', chantId: String(p.id), translationStatus: p.translationStatus } };
        return changed;
      }));
      setPropersInfo(result);
      setMassChoice(prev => ({ ...prev, choose }));
      setTimeout(() => { if (changed) fillTranslations([changed]); }, 0);
    } catch (e: any) {
      alert(e?.message || 'Could not load that chant.');
    } finally {
      setBusySlot(null);
    }
  };

  // Another Mass (an optional memorial, a Common, a votive or ritual Mass): the propers are built afresh.
  const chooseUse = (use: string) => { if (metadata.date) generatePropers(metadata.date, metadata.occasion, metadata.ordinarySetting, sameDay('mass'), use); };

  const handleAutoPopulate = () => {
    if (!metadata.date) return;
    generatePropers(metadata.date, metadata.occasion);
  };

  const chooseMass = (mass: string) => { setMassOptions([]); if (metadata.date) generatePropers(metadata.date, metadata.occasion, metadata.ordinarySetting, mass, sameDay('use')); };

  const handleDateLookup = async () => {
    if (!metadata.date) return;
    setIsLookingUp('feast');
    try {
      const result = await resolveLiturgicalDay('date_to_feast', metadata.date);
      if (result.suggestedMassSetting) {
        setMetadata(prev => ({ ...prev, ordinarySetting: result.suggestedMassSetting! }));
      }
      const suggestedSetting = result.suggestedMassSetting;
      if (result.feasts && result.feasts.length > 0) {
        if (result.feasts.length === 1) {
            const feast = result.feasts[0];
            setMetadata(prev => ({ ...prev, occasion: feast }));
            occasionDate.current = metadata.date;
            await generatePropers(metadata.date, feast, suggestedSetting);
        } else {
            // Each choice carries its Mass (a memorial's own, or the next day's in the evening), not only its title.
            setFeastOptions(result.feasts.map((f: string, i: number) => ({ title: f, use: result.uses?.[i] || '' })));
            setShowFeastModal(true);
        }
      } else {
        alert("No liturgical feasts found for this date.");
      }
    } catch (e) {
      alert("Failed to lookup date.");
    } finally {
      setIsLookingUp(null);
    }
  };

  const handleFeastLookup = async () => {
    if (!metadata.occasion) return;
    setIsLookingUp('date');
    try {
      const result = await resolveLiturgicalDay('feast_to_date', metadata.occasion);
      if (result.matches && result.matches.length > 0) {
        if (result.matches.length === 1) {
            const match = result.matches[0];
            setMetadata(prev => ({ ...prev, occasion: match.feast, date: match.date }));
            occasionDate.current = match.date;
        } else {
            setFeastOptions(result.matches.map(m => ({ title: m.feast, date: m.date })));
            setShowFeastModal(true);
        }
      } else if (result.date) {
        setMetadata(prev => ({ ...prev, date: result.date! }));
      } else {
        alert("Could not find any matching feasts in the current year.");
      }
    } catch (e) {
      alert("Failed to lookup feast.");
    } finally {
      setIsLookingUp(null);
    }
  };

  const handleSelectFeast = async (feastOption: {title: string, date?: string, use?: string}) => {
    const targetDate = feastOption.date || metadata.date;
    setMetadata(prev => ({ ...prev, occasion: feastOption.title, date: targetDate }));
    occasionDate.current = targetDate;
    setShowFeastModal(false);
    if (targetDate) {
        await generatePropers(targetDate, feastOption.title, undefined, '', feastOption.use || '');
    }
  };

  const handlePdfUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.type !== 'application/pdf') {
      alert("Please upload a valid PDF file.");
      return;
    }
    setIsImporting(true);
    setImportStatus("Uploading & Analyzing structure...");
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const base64String = (e.target?.result as string).split(',')[1];
        const timeoutPromise = new Promise<never>((_, reject) => 
            setTimeout(() => reject(new Error("Request timed out.")), 120000)
        );
        const result = await Promise.race([
            importLiturgyFromPdf(base64String),
            timeoutPromise
        ]);
        saveHistory();
        const enriched = await enrichLiturgyItems(result.items, result.metadata.date || metadata.date);
        // The PDF is the whole program: it takes the place of what is on the page (Undo brings that back), and its
        // date, occasion, celebrant and time fill the details (2026-12-08: imported items were added after the
        // empty template, and the details kept today's date).
        setItems(enriched);
        setMetadata(prev => ({ ...prev, ...Object.fromEntries(Object.entries(result.metadata || {}).filter(([, v]) => v)) }));
        if (result.metadata?.occasion) occasionDate.current = result.metadata.date || metadata.date;
        setImportStatus("Import complete!");
        await new Promise(r => setTimeout(r, 1500));
      } catch (err: any) {
        console.error(err);
        alert(err.message || "Failed to process PDF.");
      } finally {
        setIsImporting(false);
        setImportStatus("");
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    };
    reader.readAsDataURL(file);
  };

  const triggerFileUpload = () => {
    fileInputRef.current?.click();
  };

  return (
    <div className={`relative h-full z-20 flex-shrink-0 no-print flex flex-col bg-white/95 backdrop-blur-xl border-r border-stone-200/50 shadow-2xl transition-all duration-300 ${isCollapsed ? 'w-12' : 'w-[320px]'}`}>
      <div className="h-14 border-b border-stone-200/50 flex items-center bg-stone-50/80 px-2 shrink-0">
         {!isCollapsed && (
             <div className="flex items-center gap-3 flex-1 overflow-hidden ml-1">
                 <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-church-500 to-church-700 flex items-center justify-center shadow-md shrink-0">
                    <Wand2 size={16} className="text-white" />
                 </div>
                 <div className="truncate">
                    <h1 className="text-base font-bold text-stone-800 leading-tight">Details</h1>
                 </div>
             </div>
         )}
         <button onClick={() => setIsCollapsed(!isCollapsed)} className={`flex items-center justify-center w-8 h-8 rounded-md text-stone-500 hover:text-stone-800 hover:bg-stone-200 transition-colors ${isCollapsed ? 'mx-auto' : ''}`} title={isCollapsed ? "Expand Details" : "Collapse Details"}>
             {isCollapsed ? <ChevronRight size={18} /> : <ChevronLeft size={18} />}
         </button>
      </div>

      <div className={`flex-1 overflow-hidden relative transition-opacity duration-200 ${isCollapsed ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}>
        <div className="w-[320px] h-full flex flex-col absolute inset-0">
          <input type="file" ref={fileInputRef} onChange={handlePdfUpload} accept="application/pdf" className="hidden" />
          {massOptions.length > 0 && <div className="absolute inset-0 z-50 bg-black/10 backdrop-blur-[1px] flex items-center justify-center p-4"><div className="bg-white rounded-lg shadow-xl border border-stone-200 w-full max-w-sm overflow-hidden"><div className="bg-church-50 p-3 border-b border-stone-100 flex items-center justify-between"><h3 className="text-sm font-bold text-church-800">Which Mass?</h3><button onClick={() => setMassOptions([])} className="text-stone-400 hover:text-stone-600"><X size={16} /></button></div><div className="p-2 space-y-1">{massOptions.map((option:any) => <button key={option.mass} onClick={() => chooseMass(option.mass)} className="w-full text-left px-3 py-2 text-sm rounded hover:bg-church-50 text-stone-700 hover:text-church-800 transition-colors">{option.label}</button>)}</div></div></div>}
          {showFeastModal && (
        <div className="absolute inset-0 z-50 bg-black/10 backdrop-blur-[1px] flex items-center justify-center p-4 animate-in fade-in duration-200">
            <div className="bg-white rounded-lg shadow-xl border border-stone-200 w-full max-w-sm overflow-hidden">
                <div className="bg-church-50 p-3 border-b border-stone-100 flex items-center justify-between">
                    <h3 className="text-sm font-bold text-church-800">Select Liturgy</h3>
                    <button onClick={() => setShowFeastModal(false)} className="text-stone-400 hover:text-stone-600"><X size={16} /></button>
                </div>
                <div className="p-2 max-h-64 overflow-y-auto">
                    <div className="space-y-1">
                        {feastOptions.map((feast, i) => (
                            <button key={i} onClick={() => handleSelectFeast(feast)} className="w-full text-left px-3 py-2 text-sm rounded hover:bg-church-50 text-stone-700 hover:text-church-800 transition-colors flex items-center justify-between group">
                                <div>
                                    <span className="block font-medium">{feast.title}</span>
                                    {feast.date && <span className="block text-[10px] text-stone-400 mt-0.5">{feast.date}</span>}
                                </div>
                                <Wand2 size={12} className="opacity-0 group-hover:opacity-100 text-church-500" />
                            </button>
                        ))}
                    </div>
                </div>
            </div>
        </div>
      )}

          <div className="flex border-b border-stone-200 bg-stone-50/50 shrink-0">
             <button onClick={() => setActiveTab('details')} className={`flex-1 py-2.5 text-[10px] font-bold uppercase tracking-wider transition-colors ${activeTab === 'details' ? 'text-church-700 border-b-2 border-church-500 bg-church-50/30' : 'text-stone-400 border-b-2 border-transparent hover:text-stone-600 hover:bg-stone-100/50'}`}>Liturgy Details</button>
             <button onClick={() => setActiveTab('settings')} className={`flex-1 py-2.5 text-[10px] font-bold uppercase tracking-wider transition-colors ${activeTab === 'settings' ? 'text-church-700 border-b-2 border-church-500 bg-church-50/30' : 'text-stone-400 border-b-2 border-transparent hover:text-stone-600 hover:bg-stone-100/50'}`}>Settings</button>
          </div>

          <div className="flex-1 overflow-y-auto p-3 flex flex-col relative">
            {activeTab === 'details' ? (
              <div className="space-y-4">
                <div className="space-y-3">
                  <div>
                    <label className="block text-[10px] uppercase tracking-wide font-bold text-stone-500 mb-0.5">Church Name</label>
                    <input type="text" value={metadata.churchName} onChange={(e) => setMetadata({...metadata, churchName: e.target.value})} className="w-full bg-stone-50 border border-stone-200/80 rounded px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-church-500/20 focus:border-church-500 transition-all shadow-inner" />
                  </div>
                  {dayInfo?.massChoiceRequired && <div className="rounded border border-amber-200 bg-amber-50 p-2 text-[10px] text-amber-800"><div className="font-bold uppercase tracking-wide">Choose which Mass</div><div className="mt-1">This celebration has several Missal Masses. Select it in Occasion / Feast before auto-populating; iBreviary otherwise supplies only one.</div></div>}
                  {dayInfo?.rubrics && <div className="text-[10px] text-stone-500">Missal rubrics: Gloria <span className="font-semibold">{dayInfo.rubrics.gloria ? 'yes' : 'no'}</span>; Creed <span className="font-semibold">{dayInfo.rubrics.creed ? 'yes' : 'no'}</span>.</div>}
                  <div className="space-y-3">
                    <div>
                      <label className="block text-[10px] uppercase tracking-wide font-bold text-stone-500 mb-0.5">Date</label>
                      <div className="relative flex items-center">
                        <input type="date" value={metadata.date} onChange={(e) => setMetadata({...metadata, date: e.target.value})} className="w-full border border-stone-300 rounded-l px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-church-500" />
                        <button onClick={handleDateLookup} disabled={isLookingUp === 'feast'} className="bg-church-100 border border-l-0 border-church-200 text-church-700 px-2 py-1.5 rounded-r hover:bg-church-200 transition-colors flex items-center justify-center">
                            {isLookingUp === 'feast' ? <Loader2 size={14} className="animate-spin"/> : <Wand2 size={14} />}
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className="block text-[10px] uppercase tracking-wide font-bold text-stone-500 mb-0.5">Time</label>
                      <input type="text" value={metadata.time} onChange={(e) => setMetadata({...metadata, time: e.target.value})} className="w-full bg-stone-50 border border-stone-200/80 rounded px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-church-500/20 focus:border-church-500 transition-all shadow-inner" />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[10px] uppercase tracking-wide font-bold text-stone-500 mb-0.5">Occasion / Feast</label>
                    <div className="relative flex items-center">
                        <input type="text" placeholder="e.g. 3rd Sunday of Advent" value={metadata.occasion} onChange={(e) => { occasionDate.current = metadata.date; setMetadata({...metadata, occasion: e.target.value}); }} className="w-full border border-stone-300 rounded-l px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-church-500" />
                         <button onClick={handleFeastLookup} disabled={isLookingUp === 'date'} className="bg-stone-100 border border-l-0 border-stone-300 text-stone-600 px-2 py-1.5 rounded-r hover:bg-stone-200 transition-colors flex items-center justify-center">
                            {isLookingUp === 'date' ? <Loader2 size={14} className="animate-spin"/> : <Search size={14} />}
                        </button>
                    </div>
                  </div>
                  <div>
                    <label className="block text-[10px] uppercase tracking-wide font-bold text-stone-500 mb-0.5">Mass Ordinary Setting</label>
                    <div className="relative">
                        <input list="ordinary-settings" type="text" value={metadata.ordinarySetting} onChange={handleOrdinarySettingChange} className="w-full bg-stone-50 border border-stone-200/80 rounded px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-church-500/20 focus:border-church-500 transition-all shadow-inner" placeholder="Select or type a setting..." />
                        <datalist id="ordinary-settings">{COMMON_ORDINARIES.map(o => <option key={o} value={o} />)}</datalist>
                    </div>
                  </div>
                  <div>
                    <label className="block text-[10px] uppercase tracking-wide font-bold text-stone-500 mb-0.5">Celebrant</label>
                    <input type="text" value={metadata.celebrant} onChange={(e) => setMetadata({...metadata, celebrant: e.target.value})} className="w-full bg-stone-50 border border-stone-200/80 rounded px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-church-500/20 focus:border-church-500 transition-all shadow-inner" />
                  </div>
                </div>
                
                <div className="pt-3 mt-4 border-t border-stone-100 space-y-2 pb-2">
                  <button onClick={handleAutoPopulate} disabled={isGenerating || isImporting} className="w-full flex items-center justify-center gap-1.5 bg-gradient-to-r from-church-600 to-church-800 text-white rounded py-2 shadow-sm hover:shadow hover:-translate-y-px text-xs font-medium transition-all active:scale-95 disabled:opacity-50 disabled:transform-none">
                    {isGenerating ? <Loader2 size={14} className="animate-spin" /> : <><Wand2 size={14} /> Auto-Populate Propers</>}
                  </button>
                  
                  <button onClick={triggerFileUpload} disabled={isImporting || isGenerating} className="w-full flex items-center justify-center gap-1.5 bg-stone-800 text-white rounded py-2 shadow-sm hover:shadow hover:-translate-y-px text-xs font-medium transition-all active:scale-95 disabled:opacity-70 disabled:transform-none">
                    {isImporting ? <Loader2 size={12} className="animate-spin"/> : <FileUp size={12} />} {isImporting ? "Processing PDF..." : "Import from PDF"}
                  </button>
                  
                  {propersInfo?.items?.some((x: any) => x.type === 'proper') && (() => {
                    const propers = propersInfo.items.filter((x: any) => x.type === 'proper');
                    const celebrations = propersInfo.celebrations || [];
                    const groups = Array.from(new Set(otherMasses.map((m: any) => m.group)));
                    return (
                      <div className="mt-3 rounded-md border border-stone-200 bg-stone-50/70 p-2.5 space-y-2.5">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-[10px] uppercase tracking-wide font-bold text-stone-500">Chants</span>
                          <span className="text-[10px] text-stone-400 truncate" title="Ordo Cantus Missae (1988) and Graduale Romanum (1974)">{propersInfo.ocm ? `Ordo Cantus Missae ${propersInfo.ocm}` : 'Graduale Romanum'}</span>
                        </div>
                        <div>
                          <label className="block text-[10px] text-stone-500 mb-0.5">Mass</label>
                          <select value={massChoice.use} onChange={(e) => chooseUse(e.target.value)} disabled={isGenerating} className="w-full bg-white border border-stone-200 rounded px-2 py-1 text-xs text-stone-700 focus:outline-none focus:ring-2 focus:ring-church-500/20 focus:border-church-500">
                            <optgroup label="This day">
                              {celebrations.map((c: any, i: number) => <option key={c.use} value={i === 0 ? '' : c.use}>{c.label}{c.rank === 'optional memorial' ? ' (optional)' : ''}</option>)}
                            </optgroup>
                            {groups.map((g: any) => <optgroup key={g} label={g}>{otherMasses.filter((m: any) => m.group === g).map((m: any) => <option key={m.use} value={m.use}>{m.label}</option>)}</optgroup>)}
                          </select>
                        </div>
                        <div className="grid grid-cols-[62px_1fr] items-center gap-x-2 gap-y-1.5">
                          {propers.map((p: any) => (
                            <React.Fragment key={p.slot}>
                              <span className="text-[10px] text-stone-500 truncate">{p.title}</span>
                              <div className="relative min-w-0">
                                {p.options?.length > 1 ? (
                                  <select value={p.id} onChange={(e) => chooseChant(p.slot, e.target.value)} disabled={!!busySlot} title={p.note || ''} className="w-full bg-white border border-stone-200 rounded pl-2 pr-6 py-1 text-xs font-serif text-stone-800 focus:outline-none focus:ring-2 focus:ring-church-500/20 focus:border-church-500 disabled:opacity-60">
                                    {Array.from(new Set(p.options.map((o: any) => o.group || ''))).map((g: any) => (
                                      <optgroup key={g} label={g || 'Chants'}>
                                        {p.options.filter((o: any) => (o.group || '') === g).map((o: any) => <option key={o.id} value={o.id}>{o.incipit}</option>)}
                                      </optgroup>
                                    ))}
                                  </select>
                                ) : (
                                  <div className="px-2 py-1 text-xs font-serif text-stone-700 truncate" title={p.note || ''}>{p.incipit}</div>
                                )}
                                {busySlot === p.slot && <Loader2 size={12} className="absolute right-6 top-1/2 -translate-y-1/2 animate-spin text-church-600" />}
                              </div>
                            </React.Fragment>
                          ))}
                        </div>
                      </div>
                    );
                  })()}

                  {isImporting && importStatus && (
                     <div className="bg-church-50 rounded-md p-3 border border-church-100 shadow-sm animate-in fade-in slide-in-from-top-1">
                         <div className="flex items-center gap-2 text-xs font-medium text-church-800"><BrainCircuit size={14} className="text-church-600 animate-pulse" /><span>{importStatus}</span></div>
                     </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex-1 flex flex-col h-full space-y-4">
                 <div className="text-xs text-stone-500 leading-relaxed">Calendar, propers, chant text, and PDF extraction are deterministic and server-backed. AI is used only for translations not already stored and for classifying/editing ambiguous user requests.</div>
                 
                 <div className="mt-auto pt-6 mb-2 text-center">
                    <a href="https://github.com/brftherese/Liturgy-Builder" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-stone-400 hover:text-stone-600 transition-colors text-[10px] font-medium uppercase tracking-wider">
                        <Github size={12} />
                        View Source Code
                    </a>
                 </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
