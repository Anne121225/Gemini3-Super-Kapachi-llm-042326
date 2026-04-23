import React, { useState, useRef, useEffect } from 'react';
import { 
  FileText, 
  Upload, 
  FolderPlus, 
  Settings, 
  Play, 
  Sparkles, 
  ShieldCheck, 
  Library, 
  Share2, 
  CornerDownRight,
  Loader2,
  Trash2,
  Globe,
  Plus,
  RefreshCw,
  GitBranch,
  Search,
  MessageSquare,
  ArrowRight,
  Download
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { streamGemini } from './lib/gemini.ts';
import ReactMarkdown from 'react-markdown';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

interface FileItem {
  id: string;
  name: string;
  type: string;
  content: string; // Base64 or Text
  mimeType: string;
}

const MODELS = [
  { id: 'gemini-3-flash-preview', name: 'Gemini 3 Flash (Fast)' },
  { id: 'gemini-3.1-pro-preview', name: 'Gemini 3.1 Pro (Heavy)' },
];

export default function App() {
  const [lang, setLang] = useState<'zh' | 'en'>('zh');
  const [model, setModel] = useState('gemini-3-flash-preview');
  const [systemPrompt, setSystemPrompt] = useState(`
You are the "Knowledge Agent v3.1". 
Your task is to act as an advanced Obsidian Knowledge Transformation and Synthesis engine.

SKILL:
1. Convert EPUB, PDF, DOCX, Facebook JSON into clean Obsidian Markdown.
2. Reconstruct broken semantic structures (page breaks, column splits).
3. Automatically inject WikiLinks [[Like This]] for key concepts.
4. Generate valid YAML frontmatter (tags, date, source).
5. DEFAULT OUTPUT: A massive comprehensive summary (3000-4000 words) in Traditional Chinese (繁體中文).

STRUCTURE OF THE SUMMARY:
- Executive Overview
- Detailed Content Synthesis (Thematic clusters)
- Cross-document Insight Analysis
- Logic Gaps & Future Directions
- Annotated Index of source materials

IMPORTANT: The summary MUST be very long and detailed (at least 3000 words). Expand every section with deep analysis.
  `.trim());
  const [files, setFiles] = useState<FileItem[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [summary, setSummary] = useState('');
  const [chatInput, setChatInput] = useState('');
  const [logs, setLogs] = useState<string[]>(['System Ready: skill.md Active']);
  const [showConfig, setShowConfig] = useState(false);
  const [isSummarized, setIsSummarized] = useState(false);
  const [inputType, setInputType] = useState<'upload' | 'paste'>('upload');
  const [pastedText, setPastedText] = useState('');
  const [trimmingFileId, setTrimmingFileId] = useState<string | null>(null);
  const [trimStart, setTrimStart] = useState('1');
  const [trimEnd, setTrimEnd] = useState('5');
  const [visualEffect, setVisualEffect] = useState('none');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const logsEndRef = useRef<HTMLDivElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const addLog = (msg: string) => setLogs(prev => [...prev.slice(-100), `[${new Date().toLocaleTimeString()}] ${msg}`]);

  useEffect(() => {
    logsEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [logs]);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const uploadedFiles = Array.from(e.target.files || []);
    processFiles(uploadedFiles);
  };

  const processFiles = async (uploadedFiles: File[]) => {
    addLog(`Processing ${uploadedFiles.length} resources...`);
    for (const file of uploadedFiles) {
      const id = Math.random().toString(36).substring(7);
      const reader = new FileReader();
      
      reader.onload = async (event) => {
        const result = event.target?.result;
        if (typeof result === 'string') {
          const parts = result.split(',');
          const base64 = parts.length > 1 ? parts[1] : parts[0];
          
          setFiles(prev => [...prev, {
            id,
            name: file.name,
            type: file.name.split('.').pop()?.toUpperCase() || 'FILE',
            content: base64,
            mimeType: file.type || 'application/octet-stream'
          }]);
          addLog(`Queued: ${file.name}`);
        }
      };

      if (file.type === 'application/pdf' || file.type.startsWith('image/')) {
        reader.readAsDataURL(file);
      } else {
        reader.readAsText(file);
      }
    }
  };

  const handleAddPaste = () => {
    if (!pastedText.trim()) return;
    const id = Math.random().toString(36).substring(7);
    setFiles(prev => [...prev, {
      id,
      name: `Pasted_Content_${id.toUpperCase()}.txt`,
      type: 'TXT',
      content: pastedText,
      mimeType: 'text/plain'
    }]);
    addLog(`Added pasted content from buffer.`);
    setPastedText('');
    setInputType('upload');
  };

  const trimPdf = async (fileId: string) => {
    addLog(`Executing PDF Trimming for ${fileId}...`);
    const file = files.find(f => f.id === fileId);
    if (!file || file.type !== 'PDF') return;

    try {
      const { PDFDocument } = await import('pdf-lib');
      const existingPdfBytes = Uint8Array.from(atob(file.content), c => c.charCodeAt(0)).buffer;
      const pdfDoc = await PDFDocument.load(existingPdfBytes);
      const newPdfDoc = await PDFDocument.create();
      
      const start = parseInt(trimStart) - 1;
      const end = parseInt(trimEnd) - 1;
      const pageCount = pdfDoc.getPageCount();
      
      if (start < 0 || end >= pageCount || start > end) {
        addLog(`Error: Invalid page range 1-${pageCount}.`);
        return;
      }

      const pages = await newPdfDoc.copyPages(pdfDoc, Array.from({length: (end - start) + 1}, (_, i) => start + i));
      pages.forEach(p => newPdfDoc.addPage(p));
      
      const pdfBytes = await newPdfDoc.save();
      const blob = new Blob([pdfBytes], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `trimmed_${file.name}`;
      link.click();
      URL.revokeObjectURL(url);
      
      addLog(`Success: Trimmed PDF downloaded.`);
      setTrimmingFileId(null);
    } catch (err) {
      addLog(`Trimming Error: ${err}`);
    }
  };

  const executeGeneration = async () => {
    if (files.length === 0) {
      addLog('Warning: Empty queue. Please provide source documents.');
      return;
    }
    if (isGenerating) {
      abortControllerRef.current?.abort();
      setIsGenerating(false);
      addLog('Execution Terminated by User.');
      return;
    }

    setIsGenerating(true);
    setSummary('');
    setIsSummarized(false);
    addLog(`Executing Macro-Synthesis via ${model}...`);
    
    abortControllerRef.current = new AbortController();

    const parts = files.map(f => {
      if (f.mimeType === 'application/pdf' || f.mimeType.startsWith('image/')) {
        return { inlineData: { data: f.content, mimeType: f.mimeType } };
      }
      return { text: `FILENAME: ${f.name}\nCONTENT:\n${f.content}` };
    });

    parts.push({ text: `Please synthesize these files and create the comprehensive report in ${lang === 'zh' ? 'Traditional Chinese' : 'English'}. Word count goal: 3500+ words.` });

    try {
      const stream = streamGemini(model, systemPrompt, { parts }, abortControllerRef.current.signal);
      for await (const chunk of stream) {
        setSummary(prev => prev + chunk);
      }
      setIsSummarized(true);
      addLog('Final Report Synthesized Successfully.');
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        // Silently handled
      } else {
        addLog(`LLM Pipeline Error: ${err}`);
      }
    } finally {
      setIsGenerating(false);
    }
  };


  const applyMagic = async (type: string) => {
    if (!summary || isGenerating) return;
    setIsGenerating(true);
    addLog(`Invoking Magic Agent: ${type}...`);
    
    const magicPrompts: Record<string, string> = {
      'Insight Flux': 'Identify 5 completely new research ideas based on this synthesis.',
      'Logic Auditor': 'Find any logical inconsistencies or evidence gaps in this report.',
      'Entity Linker': 'Create a table of all key figures and their significance in the text.',
      'Style Shift': 'Rewrite the first 3 paragraphs as a professional technical whitepaper.',
      'Synthesis': 'Condense the 4000-word report into 20 high-impact executive bullet points.',
      'Sentiment': 'Analyze the underlying sentiment and tone of the source materials.'
    };

    setSummary(prev => prev + '\n\n---\n\n### [AI MAGIC: ' + type + ']\n\n');
    abortControllerRef.current = new AbortController();
    
    try {
      const stream = streamGemini(model, "Apply the following micro-protocol to the provided text context.", [
        { text: `CONTEXT:\n${summary}\n\nINSTRUCTION: ${magicPrompts[type] || 'Analyze this.'}` }
      ], abortControllerRef.current.signal);
      for await (const chunk of stream) {
        setSummary(prev => prev + chunk);
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        addLog('Magic protocol halted.');
      } else {
        addLog(`Magic error: ${err}`);
      }
    } finally {
      setIsGenerating(false);
    }
  };

  const handleChat = async () => {
    if (!chatInput.trim() || isGenerating) return;
    const userMsg = chatInput;
    setChatInput('');
    setSummary(prev => prev + `\n\n> [!user]\n> ${userMsg}\n\n`);
    
    setIsGenerating(true);
    addLog('Processing chat query...');
    abortControllerRef.current = new AbortController();
    
    try {
      const stream = streamGemini(model, "Answer the user question based on the provided technical summary context.", [
        { text: `SUMMARY CONTEXT:\n${summary}\n\nUSER QUESTION: ${userMsg}` }
      ], abortControllerRef.current.signal);
      for await (const chunk of stream) {
        setSummary(prev => prev + chunk);
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        addLog('Chat query halted.');
      } else {
        addLog(`Chat error: ${err}`);
      }
    } finally {
      setIsGenerating(false);
    }
  };

  const effectClasses: Record<string, string> = {
    none: '',
    nordic: 'bg-white text-slate-800 border-slate-200 shadow-inner',
    matrix: 'bg-black text-green-500 border-green-900 font-mono shadow-[inset_0_0_50px_rgba(34,197,94,0.3)]',
    pulse: 'bg-blue-950 text-blue-100 border-blue-400 animate-pulse',
    cyber: 'bg-slate-900 text-red-500 border-red-500 shadow-[inset_0_0_30px_rgba(239,68,68,0.2)]',
    glass: 'bg-white/10 backdrop-blur-3xl border-white/20 text-indigo-100',
    ethereal: 'bg-gradient-to-br from-indigo-900 via-purple-900 to-slate-900 text-white border-white/10',
    sunset: 'bg-gradient-to-br from-orange-500 via-pink-500 to-indigo-900 text-white border-none shadow-orange-500/20',
    terminal: 'bg-slate-950 text-amber-500 border-amber-900 font-mono italic',
    parchment: 'bg-[#f4e4bc] text-[#5d4037] border-[#d7ccc8] font-serif shadow-inner',
    neon: 'bg-[#0a0a0a] text-cyan-400 border-cyan-500 shadow-[0_0_20px_#06b6d4] selection:bg-cyan-500 selection:text-black',
    blueprint: 'bg-[#003366] text-[#66ccff] border-[#004d99] font-mono shadow-[inset_0_0_100px_rgba(0,0,0,0.5)]'
  };

  return (
    <div className="h-screen w-full bg-slate-50 flex flex-col font-sans text-slate-900 overflow-hidden text-[14px]">
      {/* Top Navigation Bar */}
      <header className="h-14 bg-white border-b border-slate-200 flex items-center justify-between px-6 shrink-0 relative z-50 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 bg-indigo-600 rounded flex items-center justify-center text-white font-bold shadow-sm">
            K
          </div>
          <span className="font-semibold text-lg tracking-tight uppercase">KNOWLEDGE AGENT v3.1</span>
        </div>
        
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2 px-3 py-1.5 bg-slate-100 rounded-full text-xs font-medium text-slate-600">
            <span className={cn("w-2 h-2 rounded-full", isGenerating ? "bg-amber-400 animate-pulse" : "bg-green-500")}></span>
            {isGenerating ? "Executing Intelligence Protocol..." : "All Systems Nominal"}
          </div>
          
          <button 
            onClick={executeGeneration}
            className={cn(
              "px-5 py-1.5 rounded text-xs font-semibold transition-all flex items-center gap-2 shadow-sm active:scale-95",
              isGenerating 
                ? "bg-slate-900 text-white hover:bg-black" 
                : "bg-indigo-600 text-white hover:bg-indigo-700"
            )}
          >
            {isGenerating ? <RefreshCw className="w-3 h-3 animate-spin" /> : <Play className="w-3 h-3 fill-current" />}
            {isGenerating ? "STOP AGENT" : "EXECUTE GENERATION"}
          </button>
          
          <button 
            onClick={() => setShowConfig(!showConfig)}
            className="p-2 hover:bg-slate-100 rounded-full transition-colors text-slate-500"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>

        {/* Improved Config Toggle Panel */}
        <AnimatePresence>
          {showConfig && (
            <motion.div 
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 20 }}
              className="absolute top-0 right-0 w-96 h-screen bg-white border-l border-slate-200 shadow-2xl p-6 flex flex-col gap-6"
            >
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-slate-900 flex items-center gap-2 uppercase tracking-tighter"><Settings className="w-4 h-4" /> Agent Configuration</h3>
                <button onClick={() => setShowConfig(false)} className="p-1 hover:bg-slate-100 rounded text-slate-400 text-xl font-bold">×</button>
              </div>

              <div>
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block mb-2">Cognitive Model</label>
                <select 
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded px-3 py-2 text-xs focus:ring-1 focus:ring-indigo-500 outline-none"
                >
                  <option value="gemini-3-flash-preview">Gemini 3 Flash (Fast & Efficient)</option>
                  <option value="gemini-3.1-pro-preview">Gemini 3.1 Pro (Maximum Intelligence)</option>
                </select>
              </div>

              <div className="flex-1 flex flex-col min-h-0">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block mb-2">System Instruction (Master Prompt)</label>
                <textarea 
                  value={systemPrompt}
                  onChange={(e) => setSystemPrompt(e.target.value)}
                  className="flex-1 w-full bg-slate-50 border border-slate-200 rounded p-3 text-[11px] focus:ring-1 focus:ring-indigo-500 outline-none resize-none font-mono leading-relaxed custom-scrollbar"
                  placeholder="Define agent behavior..."
                />
              </div>

              <div className="p-3 bg-indigo-50 rounded text-[10px] text-indigo-600 leading-relaxed italic border border-indigo-100 shadow-inner">
                Expert Note: Modifying the master prompt will fundamentally alter the synthesis logic and Obsidian formatting rules for subsequent generations.
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </header>

      <div className="flex-1 flex overflow-hidden">
        {/* Left Sidebar: Enhanced Configuration */}
        <aside className="w-72 bg-white border-r border-slate-200 p-5 flex flex-col gap-6 shrink-0 relative z-40 overflow-y-auto custom-scrollbar">
          {/* Input Data Source */}
          <section>
            <label className="text-[11px] font-bold text-slate-400 uppercase tracking-widest block mb-3">Input Data Source</label>
            <div className="flex bg-slate-100 p-1 rounded-lg mb-3">
              <button 
                onClick={() => setInputType('upload')}
                className={cn("flex-1 py-1 rounded text-[10px] font-bold transition-all", inputType === 'upload' ? "bg-white shadow-sm text-indigo-600" : "text-slate-500")}
              >UPLOAD</button>
              <button 
                onClick={() => setInputType('paste')}
                className={cn("flex-1 py-1 rounded text-[10px] font-bold transition-all", inputType === 'paste' ? "bg-white shadow-sm text-indigo-600" : "text-slate-500")}
              >PASTE ZONE</button>
            </div>
            
            {inputType === 'upload' ? (
              <div className="space-y-2">
                <div 
                  onClick={() => folderInputRef.current?.click()}
                  className="group flex items-center gap-3 p-2 bg-slate-50 border border-slate-200 rounded cursor-pointer hover:bg-indigo-50/50 hover:border-indigo-200 transition-all border-dashed"
                >
                  <div className="w-8 h-8 bg-white border border-slate-200 rounded flex items-center justify-center text-slate-400 group-hover:text-indigo-500">
                    <FolderPlus className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-[11px] font-bold text-slate-600 truncate">Import Folder</div>
                    <div className="text-[10px] text-slate-400">Recursive Directory Scan</div>
                  </div>
                </div>

                <div 
                  onClick={() => fileInputRef.current?.click()}
                  className="group flex items-center gap-3 p-2 bg-slate-50 border border-slate-200 rounded cursor-pointer hover:bg-indigo-50/50 hover:border-indigo-200 transition-all border-dashed"
                >
                  <div className="w-8 h-8 bg-white border border-slate-200 rounded flex items-center justify-center text-slate-400 group-hover:text-indigo-500">
                    <Upload className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-[11px] font-bold text-slate-600 truncate">Bulk Documents</div>
                    <div className="text-[10px] text-slate-400">TXT, PDF, EPUB, JSON</div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <textarea 
                  value={pastedText}
                  onChange={(e) => setPastedText(e.target.value)}
                  placeholder="Paste raw text or data here..."
                  className="w-full h-24 bg-slate-50 border border-slate-200 rounded p-2 text-xs focus:ring-1 focus:ring-indigo-500 outline-none resize-none"
                />
                <button 
                  onClick={handleAddPaste}
                  className="w-full py-1.5 bg-indigo-600 text-white rounded text-xs font-bold hover:bg-indigo-700 shadow-md active:scale-95 transition-all"
                >ADD TO QUEUE</button>
              </div>
            )}

            {/* Hidden Inputs */}
            <input type="file" ref={fileInputRef} onChange={handleFileUpload} multiple className="hidden" />
            <input type="file" ref={folderInputRef} onChange={handleFileUpload} {...{ webkitdirectory: "", directory: "" } as any} className="hidden" />
          </section>

          {/* Dynamic File Queue */}
          <section className="flex-1 overflow-hidden flex flex-col">
            <div className="flex items-center justify-between mb-2">
              <label className="text-[11px] font-bold text-slate-400 uppercase tracking-widest block">Resource Queue ({files.length})</label>
              <button 
                onClick={() => { setFiles([]); addLog("Queue Cleared."); }} 
                className="text-[10px] text-slate-400 hover:text-red-500 flex items-center gap-1 transition-colors"
              >
                <Trash2 className="w-3 h-3" /> Clear
              </button>
            </div>
            <div className="bg-slate-50 rounded border border-slate-200 overflow-y-auto flex-1 p-1 custom-scrollbar">
              <AnimatePresence initial={false}>
                {files.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-slate-300 p-4 text-center">
                    <Library className="w-8 h-8 mb-2 opacity-10" />
                    <div className="text-[10px] font-medium">Awaiting Ingestion</div>
                  </div>
                ) : (
                  files.map((file) => (
                    <motion.div 
                      key={file.id} 
                      initial={{ opacity: 0, x: -10 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: 10 }}
                      className="p-2 border-b border-white group flex flex-col text-xs hover:bg-white rounded transition-all"
                    >
                      <div className="flex items-center justify-between w-full">
                        <div className="flex items-center gap-2 min-w-0">
                          <FileText className="w-3 h-3 text-slate-400 shrink-0" />
                          <span className="truncate text-slate-600 font-medium">{file.name}</span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <span className="text-[9px] bg-indigo-50 text-indigo-600 px-1.5 py-0.5 rounded font-bold uppercase">{file.type}</span>
                          <button onClick={() => setFiles(prev => prev.filter(f => f.id !== file.id))} className="p-1 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-opacity">
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                      
                      {file.type === 'PDF' && (
                        <div className="mt-2 flex items-center gap-2">
                          {trimmingFileId === file.id ? (
                            <div className="flex items-center gap-1 bg-indigo-50 p-1 rounded border border-indigo-100 animate-in fade-in zoom-in duration-200">
                              <input type="text" value={trimStart} onChange={(e) => setTrimStart(e.target.value)} className="w-8 p-1 bg-white border border-indigo-200 rounded text-[10px] text-center" placeholder="1" />
                              <span className="text-indigo-300">-</span>
                              <input type="text" value={trimEnd} onChange={(e) => setTrimEnd(e.target.value)} className="w-8 p-1 bg-white border border-indigo-200 rounded text-[10px] text-center" placeholder="5" />
                              <button onClick={() => trimPdf(file.id)} className="p-1 bg-indigo-600 text-white rounded hover:bg-indigo-700 shadow-sm active:scale-95"><Download className="w-3 h-3" /></button>
                              <button onClick={() => setTrimmingFileId(null)} className="p-1 text-slate-400 hover:text-slate-600 font-bold">×</button>
                            </div>
                          ) : (
                            <button 
                              onClick={() => setTrimmingFileId(file.id)}
                              className="text-[10px] text-indigo-500 hover:text-indigo-700 flex items-center gap-1 font-bold"
                            >
                              <CornerDownRight className="w-3 h-3" /> Select Pages to Trim
                            </button>
                          )}
                        </div>
                      )}
                    </motion.div>
                  ))
                )}
              </AnimatePresence>
            </div>
          </section>

          {/* Localization Toggle */}
          <section>
            <label className="text-[11px] font-bold text-slate-400 uppercase tracking-widest block mb-3">Output Protocol</label>
            <div className="flex bg-slate-100 p-1 rounded-lg">
              <button 
                onClick={() => setLang('zh')}
                className={cn("flex-1 py-1.5 rounded text-[10px] font-bold transition-all", lang === 'zh' ? "bg-white shadow-sm text-indigo-600" : "text-slate-500")}
              >繁體中文</button>
              <button 
                onClick={() => setLang('en')}
                className={cn("flex-1 py-1.5 rounded text-[10px] font-bold transition-all", lang === 'en' ? "bg-white shadow-sm text-indigo-600" : "text-slate-500")}
              >ENGLISH</button>
            </div>
          </section>
        </aside>

        {/* Main Workspace */}
        <main className="flex-1 flex flex-col bg-slate-50 overflow-hidden p-6 gap-6 relative">
          
          {/* WOW Interactive Dashboard Header */}
          <div className="grid grid-cols-6 gap-3 shrink-0">
            {[
              { id: 'Insight Flux', icon: <Sparkles />, color: 'amber', label: 'Insight Flux' },
              { id: 'Logic Auditor', icon: <ShieldCheck />, color: 'red', label: 'Logic Audit' },
              { id: 'Entity Linker', icon: <GitBranch />, color: 'blue', label: 'Graph Gen' },
              { id: 'Style Shift', icon: <RefreshCw />, color: 'purple', label: 'Pivot Mode' },
              { id: 'Synthesis', icon: <Library />, color: 'emerald', label: 'Summary' },
              { id: 'Sentiment', icon: <MessageSquare />, color: 'pink', label: 'Tone Shift' },
            ].map(m => (
              <button 
                key={m.id}
                onClick={() => applyMagic(m.id)}
                disabled={!isSummarized || isGenerating}
                className={cn(
                  "flex flex-col items-center justify-center p-3 bg-white border border-slate-200 rounded shadow-sm hover:shadow-md transition-all group active:scale-95 disabled:opacity-30 disabled:grayscale disabled:cursor-not-allowed cursor-pointer h-20",
                  `hover:border-indigo-300`
                )}
              >
                <div className={cn(
                  "w-8 h-8 rounded-full flex items-center justify-center mb-1.5 transition-all duration-300",
                  `bg-${m.color}-50 text-${m.color}-500 group-hover:bg-${m.color}-500 group-hover:text-white`
                )}>
                  {React.cloneElement(m.icon as React.ReactElement, { className: "w-4 h-4" })}
                </div>
                <span className="text-[10px] font-bold text-slate-500 text-center uppercase tracking-tighter leading-tight group-hover:text-slate-900">{m.label}</span>
              </button>
            ))}
          </div>

          {/* Interactive Live Telemetry Terminal */}
          <div className="h-44 bg-slate-950 rounded-lg p-4 font-mono text-[11px] text-slate-300 flex flex-col overflow-hidden shrink-0 border border-slate-800 shadow-2xl relative group">
            <div className="flex items-center justify-between mb-3 pb-2 border-b border-slate-800 text-[10px] text-slate-500 uppercase tracking-widest font-bold">
              <div className="flex items-center gap-4">
                <span className="flex items-center gap-1.5 text-indigo-400">
                  <div className={cn("w-1.5 h-1.5 rounded-full bg-indigo-500", isGenerating && "animate-ping")}></div>
                  AGENT_TELEMETRY: ACTIVE
                </span>
                <span className="flex items-center gap-1.5"><Search className="w-3 h-3" /> skill.md_v3.1</span>
              </div>
              <div className="flex gap-4">
                <span className="hidden sm:inline">RAM: ({(1.2 + Math.random() * 0.4).toFixed(1)}GB)</span>
                <span className={cn("transition-colors", isGenerating ? "text-amber-500" : "text-green-500")}>CPU: {isGenerating ? '89%' : '04%'}</span>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto whitespace-pre-wrap leading-relaxed space-y-1 custom-scrollbar pr-2">
              {logs.map((log, i) => (
                <div key={i} className={cn(
                  "animate-in fade-in slide-in-from-left-4 duration-500",
                  log.includes('Report') || log.includes('Success') ? "text-green-400 font-bold" : 
                  log.includes('Error') ? "text-red-400" : 
                  log.includes('Executing') ? "text-indigo-400" : "text-slate-400"
                )}>
                  <span className="opacity-30 mr-2 text-indigo-500">❯</span>{log}
                </div>
              ))}
              <div ref={logsEndRef} />
              {isGenerating && (
                <div className="flex items-center gap-2 text-indigo-500 animate-pulse mt-2">
                  <Loader2 className="w-3 h-3 animate-spin" /> Intelligence Protocol in Progress...
                </div>
              )}
            </div>
          </div>

          {/* Output Content Window with Wow Effects */}
          <div className="flex-1 flex flex-col min-h-0 relative group/view">
            {/* Effect Selection Bubble */}
            <div className="absolute top-[-15px] left-1/2 -translate-x-1/2 z-50 flex gap-1.5 p-2 bg-white border border-slate-200 rounded-full shadow-2xl scale-90 sm:scale-100 opacity-0 group-hover/view:opacity-100 transition-all duration-300 hover:top-[-25px] overflow-x-auto max-w-[90%] custom-scrollbar no-scrollbar">
               {Object.keys(effectClasses).map(eff => (
                 <button 
                  key={eff}
                  onClick={() => { setVisualEffect(eff); addLog(`Applied ${eff.toUpperCase()} visual template.`); }}
                  className={cn(
                    "w-8 h-8 rounded-full border border-slate-200 transition-all hover:scale-125 shadow-sm active:scale-95 shrink-0 relative group/btn",
                    eff === 'none' ? "bg-slate-100" : 
                    eff === 'nordic' ? "bg-white" : 
                    eff === 'matrix' ? "bg-black ring-1 ring-green-500" : 
                    eff === 'pulse' ? "bg-blue-900 shadow-[0_0_5px_#3b82f6]" : 
                    eff === 'cyber' ? "bg-slate-800 ring-1 ring-red-500" : 
                    eff === 'glass' ? "bg-indigo-100/50" : 
                    eff === 'ethereal' ? "bg-gradient-to-br from-indigo-500 to-purple-500" :
                    eff === 'sunset' ? "bg-gradient-to-r from-orange-400 to-pink-500" :
                    eff === 'terminal' ? "bg-slate-900 ring-1 ring-amber-500" :
                    eff === 'parchment' ? "bg-[#f4e4bc]" :
                    eff === 'neon' ? "bg-black ring-1 ring-cyan-400" : "bg-[#003366] text-white",
                    visualEffect === eff && "ring-2 ring-indigo-500 outline outline-2 outline-white scale-110 z-10"
                  )}
                 >
                   <span className="absolute -top-8 left-1/2 -translate-x-1/2 bg-slate-900 text-white text-[9px] px-2 py-0.5 rounded opacity-0 group-hover/btn:opacity-100 transition-opacity pointer-events-none uppercase font-black">{eff}</span>
                 </button>
               ))}
            </div>

            <div className={cn(
              "flex-1 border rounded-xl shadow-2xl flex flex-col overflow-hidden transition-all duration-700",
              effectClasses[visualEffect] || 'bg-white border-slate-200'
            )}>
              <div className="h-10 border-b border-black/5 px-4 flex items-center justify-between px-6 bg-white/5 backdrop-blur-sm">
                <div className="flex gap-2">
                  <div className="w-2.5 h-2.5 rounded-full bg-red-400/50 shadow-sm"></div>
                  <div className="w-2.5 h-2.5 rounded-full bg-amber-400/50 shadow-sm"></div>
                  <div className="w-2.5 h-2.5 rounded-full bg-green-400/50 shadow-sm"></div>
                </div>
                <span className="text-[10px] font-black uppercase tracking-widest opacity-60 truncate max-w-[200px] flex items-center gap-2">
                  <FileText className="w-3 h-3" /> Synthesis_v3.1.md
                </span>
                <div className="flex items-center gap-4 text-[10px] font-bold opacity-60">
                  <span className="bg-white/10 px-2 py-0.5 rounded">MOD: {visualEffect.toUpperCase()}</span>
                  <span>{summary ? summary.split(/\s+/).length : 0} WDS</span>
                  {isSummarized && <Download className="w-3.5 h-3.5 cursor-pointer hover:opacity-100 opacity-50 active:scale-90 transition-all" />}
                </div>
              </div>
              
              <div className={cn(
                "flex-1 p-8 sm:p-16 overflow-y-auto leading-relaxed custom-scrollbar",
                visualEffect === 'matrix' || visualEffect === 'terminal' || visualEffect === 'blueprint' ? 'selection:bg-indigo-500 selection:text-white font-mono' : visualEffect === 'nordic' ? 'font-sans' : 'font-serif'
              )}>
                {summary ? (
                  <motion.div 
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.8 }}
                    className="markdown-body"
                  >
                    <ReactMarkdown>{summary}</ReactMarkdown>
                  </motion.div>
                ) : (
                  <div className="h-full flex flex-col items-center justify-center space-y-6 opacity-10">
                    <motion.div
                      animate={{ 
                        scale: [1, 1.1, 1],
                        rotate: [0, 5, -5, 0]
                      }}
                      transition={{ 
                        duration: 4,
                        repeat: Infinity,
                        ease: "easeInOut"
                      }}
                    >
                      <Library className="w-32 h-32" />
                    </motion.div>
                    <div className="text-4xl font-black uppercase tracking-tighter text-center">Neural Core Offline</div>
                    <p className="max-w-xs text-center text-sm font-bold uppercase tracking-widest leading-loose">Awaiting intelligence ingestion protocol...</p>
                  </div>
                )}
              </div>

              {isGenerating && (
                <div className="absolute top-10 left-0 right-0 h-1 bg-black/5 overflow-hidden">
                  <motion.div 
                    className="h-full bg-indigo-500 w-1/3 shadow-[0_0_15px_#6366f1]"
                    animate={{ x: ["-100%", "300%"] }}
                    transition={{ repeat: Infinity, duration: 1.2, ease: "linear" }}
                  />
                </div>
              )}
            </div>
          </div>

          {/* Sophisticated Bottom Chat Interaction Bar */}
          <div className="h-14 shrink-0 flex items-center gap-3 px-1">
            <div className="flex-1 h-full bg-white border border-slate-300 rounded-full px-6 flex items-center shadow-[0_4px_10px_rgba(0,0,0,0.03)] focus-within:border-indigo-500 focus-within:ring-4 focus-within:ring-indigo-100/50 transition-all group/chat">
              <MessageSquare className="w-4 h-4 text-slate-400 mr-3 group-focus-within/chat:text-indigo-500 transition-colors" />
              <input 
                type="text" 
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleChat()}
                placeholder={isSummarized ? "Interrogate the intelligence report or issue magic commands..." : "Knowledge Hub Offline. Please synthesize docs to build context."} 
                disabled={!isSummarized || isGenerating}
                className="flex-1 text-sm outline-none bg-transparent disabled:cursor-not-allowed font-medium" 
              />
            </div>
            <button 
              onClick={handleChat}
              disabled={!isSummarized || isGenerating || !chatInput.trim()}
              className="h-full px-10 bg-slate-900 text-white rounded-full font-black text-xs uppercase tracking-widest hover:bg-black active:scale-95 transition-all flex items-center gap-2 shadow-xl disabled:opacity-20 translate-y-0 hover:-translate-y-0.5"
            >
              QUERY GRID <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </main>
      </div>

      <style dangerouslySetInnerHTML={{ __html: `
        .custom-scrollbar::-webkit-scrollbar { width: 4px; }
        .custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
        .custom-scrollbar::-webkit-scrollbar-thumb { background: rgba(0,0,0,0.1); border-radius: 10px; }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover { background: rgba(0,0,0,0.3); }
        .markdown-body h1 { font-family: var(--font-sans); font-size: 2.25rem; font-weight: 900; margin-bottom: 2rem; border-bottom: 2px solid currentColor; padding-bottom: 0.5rem; letter-spacing: -0.02em; }
        .markdown-body h2 { font-family: var(--font-sans); font-size: 1.6rem; font-weight: 700; margin-top: 2.5rem; margin-bottom: 1rem; color: #4338ca; }
        .markdown-body p { margin-bottom: 1.25rem; font-size: 1.05rem; }
        .markdown-body ul { list-style-type: disc; margin-left: 1.5rem; margin-bottom: 1.25rem; }
        .markdown-body li { margin-bottom: 0.6rem; }
        .markdown-body blockquote { border-left: 5px solid #6366f1; padding-left: 1.5rem; font-style: italic; background: rgba(99, 102, 241, 0.05); padding-top: 0.75rem; padding-bottom: 0.75rem; margin: 2rem 0; border-radius: 0 0.75rem 0.75rem 0; color: #312e81; }
        .markdown-body code { font-family: var(--font-mono); background: rgba(0,0,0,0.06); padding: 0.2rem 0.5rem; border-radius: 0.3rem; font-size: 0.85em; font-weight: 600; }
        .markdown-body hr { border: none; border-top: 2px dashed rgba(0,0,0,0.05); margin: 3rem 0; }
        .markdown-body strong { color: #1e1b4b; }
      `}} />
    </div>
  );
}

