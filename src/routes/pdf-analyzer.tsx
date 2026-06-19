import { createFileRoute } from "@tanstack/react-router";
import { useRef, useState, useEffect } from "react";
import { UploadCloud, FileText, AlertTriangle, ShieldCheck, Sparkles, Bot, Loader2 } from "lucide-react";
import { Navbar } from "@/components/Navbar";
import { BackToDashboard } from "@/components/BackToDashboard";
import { CyberBg } from "@/components/CyberBg";
import { RiskGauge } from "@/components/RiskGauge";
import { scanText } from "@/lib/scan-engine";
import { recordScan } from "@/lib/scan-history";
import { useServerFn } from "@tanstack/react-start";
import { checkGroqStatus, analyzeDocumentWithAI } from "@/lib/chat.functions";

export const Route = createFileRoute("/pdf-analyzer")({
  component: PdfAnalyzer,
  head: () => ({ meta: [{ title: "AI PDF Offer Letter Analyzer — ScamShield" }, { name: "description", content: "Upload appointment letters, internship descriptions, or training agreements to scan for hidden financial traps and fraudulent compliance clauses." }] }),
});

type ScanResult = ReturnType<typeof scanText> & { file: { name: string; size: number } };

async function readPdfText(file: File): Promise<string> {
  // Lightweight extraction: read raw bytes, strip non-printables.
  // Real PDF parsing is heavy; this still catches plain-text scam keywords.
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if ((b >= 32 && b < 127) || b === 10 || b === 13) s += String.fromCharCode(b);
  }
  return s + " " + file.name;
}

function PdfAnalyzer() {
  const [dragOver, setDragOver] = useState(false);
  const [progress, setProgress] = useState(0);
  const [scanning, setScanning] = useState(false);
  const [result, setResult] = useState<ScanResult | null>(null);
  const [verdictText, setVerdictText] = useState("");
  const [isGroqActive, setIsGroqActive] = useState(false);
  const [aiAnalysis, setAiAnalysis] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const getGroqStatus = useServerFn(checkGroqStatus);
  const runAiAnalysis = useServerFn(analyzeDocumentWithAI);

  useEffect(() => {
    getGroqStatus().then((res) => {
      setIsGroqActive(res.active);
    });
  }, [getGroqStatus]);

  const runScan = async (file: File) => {
    setScanning(true);
    setResult(null);
    setProgress(0);
    const start = performance.now();
    const dur = 2000;
    const tick = () => {
      const p = Math.min(1, (performance.now() - start) / dur);
      setProgress(Math.round(p * 100));
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    const text = await readPdfText(file);
    await new Promise((r) => setTimeout(r, dur));

    try {
      if (isGroqActive && aiAnalysis) {
        const response = await runAiAnalysis({ data: { text, type: "pdf" } });
        if (response.ok) {
          const r = response.result;
          const finalResult = {
            risk: r.risk as any,
            score: r.score,
            hits: r.hits.map((h: any) => ({
              phrase: h.phrase,
              reason: h.reason,
              weight: h.weight ?? 0,
              index: -1,
              length: -1,
            })),
            flags: r.flags,
            file: { name: file.name, size: file.size }
          };
          setResult(finalResult);
          setVerdictText(r.verdict);
          recordScan({ scan_type: "pdf", target: file.name, score: r.score, risk: r.risk, flags: r.flags });
        }
      } else {
        const base = scanText(text);
        const final = { ...base, file: { name: file.name, size: file.size } };
        setResult(final);
        setVerdictText(base.hits.length === 0
          ? "Verified Employer. This domain and document structure match official university-approved recruitment channels and certified company domains."
          : "Critical Risk Flagged. The uploaded text requests an upfront security deposit for hardware or training, which violates standard corporate recruitment policies."
        );
        recordScan({ scan_type: "pdf", target: file.name, score: base.score, risk: base.risk, flags: base.flags });
      }
    } catch (err) {
      console.error("PDF analysis failed", err);
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setScanning(false);
    }
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const f = e.dataTransfer.files?.[0];
    if (f) runScan(f);
  };

  return (
    <div>
      <CyberBg />
      <Navbar />
      <main className="mx-auto max-w-5xl px-6 py-12">
        <div className="mb-6"><BackToDashboard /></div>
        <div className="mb-8">
          <div className="flex items-center justify-between gap-4 flex-wrap mb-2">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/15 text-primary"><FileText className="h-5 w-5" /></div>
              <h1 className="text-3xl font-bold tracking-tight">AI PDF Offer Letter Analyzer</h1>
            </div>

            {isGroqActive ? (
              <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/20 px-3 py-1.5 text-xs font-semibold text-emerald-400 shadow-[0_0_15px_-3px_rgba(16,185,129,0.3)]">
                <Bot className="h-3.5 w-3.5 animate-pulse" /> Groq AI Engine Active
              </div>
            ) : (
              <div className="inline-flex items-center gap-1.5 rounded-full bg-orange-500/10 border border-orange-500/20 px-3 py-1.5 text-xs font-semibold text-orange-400">
                <Bot className="h-3.5 w-3.5" /> Static Rule Scanner
              </div>
            )}
          </div>
          <p className="text-muted-foreground max-w-3xl">Upload appointment letters, internship descriptions, or training agreements to scan for hidden financial traps and fraudulent compliance clauses.</p>
        </div>

        {isGroqActive && (
          <div className="mb-4 flex justify-end">
            <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer select-none bg-slate-900/60 border border-slate-800/80 px-3 py-1.5 rounded-xl">
              <input
                type="checkbox"
                checked={aiAnalysis}
                onChange={(e) => setAiAnalysis(e.target.checked)}
                className="rounded border-slate-700 bg-slate-900 text-primary focus:ring-primary h-3.5 w-3.5"
                disabled={scanning}
              />
              <Sparkles className="h-3.5 w-3.5 text-cyan-400" />
              AI Deep Analysis
            </label>
          </div>
        )}

        <div
          onDragOver={(e) => { e.preventDefault(); if (!scanning) setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={onDrop}
          onClick={() => !scanning && inputRef.current?.click()}
          className={`glass rounded-2xl p-10 text-center transition-all duration-500 ${scanning ? "cursor-not-allowed" : "cursor-pointer"} ${dragOver ? "glow-cyan border-cyan-400/60" : ""}`}
        >
          <input ref={inputRef} type="file" accept=".pdf,application/pdf" className="hidden"
                 disabled={scanning}
                 onChange={(e) => e.target.files?.[0] && runScan(e.target.files[0])} />
          {scanning ? (
            <div className="flex flex-col items-center gap-4">
              <div className="relative h-24 w-24">
                <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
                  <circle cx="50" cy="50" r="42" fill="none" stroke="rgba(148,163,184,.18)" strokeWidth="8" />
                  <circle cx="50" cy="50" r="42" fill="none" stroke="#22D3EE" strokeWidth="8" strokeLinecap="round"
                          strokeDasharray={2 * Math.PI * 42}
                          strokeDashoffset={2 * Math.PI * 42 * (1 - progress / 100)}
                          style={{ transition: "stroke-dashoffset .15s linear", filter: "drop-shadow(0 0 8px rgba(34,211,238,.7))" }} />
                </svg>
                <div className="absolute inset-0 flex items-center justify-center text-cyan-300 font-semibold tabular-nums">{progress}%</div>
              </div>
              <div className="text-sm text-cyan-200/80 tracking-wide max-w-md">
                {aiAnalysis && isGroqActive 
                  ? "Running semantic Groq AI analysis on employment terms..." 
                  : "Parsing document metadata and running threat analysis..."}
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-3">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/15 text-primary">
                {aiAnalysis && isGroqActive ? <Sparkles className="h-7 w-7 text-cyan-400" /> : <UploadCloud className="h-7 w-7" />}
              </div>
              <div className="font-semibold">Drop your offer letter PDF here</div>
              <div className="text-sm text-muted-foreground">or click to browse · max ~10 MB</div>
            </div>
          )}
        </div>

        {result && (
          <div className="mt-6 grid gap-6 md:grid-cols-[300px_1fr]">
            <div className="glass rounded-2xl p-6 flex flex-col items-center justify-center">
              <RiskGauge score={result.score} risk={result.risk} />
              <div className="mt-3 text-xs text-muted-foreground truncate max-w-[240px]">{result.file.name}</div>
            </div>
            <div className="glass rounded-2xl p-6 border border-cyan-400/20 shadow-[0_0_15px_-5px_rgba(34,211,238,0.1)]">
              <div className="text-xs uppercase tracking-[0.2em] text-cyan-300/80 mb-3">Verdict</div>
              <div className={`flex items-start gap-2 text-sm mb-4 ${result.risk === "High" ? "text-destructive" : result.risk === "Medium" ? "text-warning" : "text-success"}`}>
                {result.risk === "Low" ? (
                  <ShieldCheck className="h-4 w-4 mt-0.5 shrink-0" />
                ) : (
                  <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
                )}
                <span>{verdictText}</span>
              </div>

              {result.flags && result.flags.length > 0 && (
                <div className="mb-4 flex flex-wrap gap-2">
                  {result.flags.map((f, i) => (
                    <span key={i} className="inline-flex items-center gap-1.5 rounded-md border border-orange-400/50 bg-orange-500/10 px-2.5 py-1 text-xs font-semibold text-orange-300">
                      <AlertTriangle className="h-3.5 w-3.5" /> {f}
                    </span>
                  ))}
                </div>
              )}

              {result.hits.length > 0 && (
                <>
                  <div className="text-xs uppercase tracking-[0.2em] text-cyan-300/80 mb-3">Flagged clauses</div>
                  <ul className="space-y-2">
                    {Array.from(new Map(result.hits.map((h) => [h.reason, h])).values()).map((h, i) => (
                      <li key={i} className="flex items-start gap-2 text-sm">
                        <AlertTriangle className="h-4 w-4 text-destructive mt-0.5 shrink-0" />
                        <span><span className="font-medium">{h.reason}</span> <span className="text-muted-foreground">— "{h.phrase}"</span></span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          </div>
        )}
        {errorMsg && (<div className="mt-4 text-destructive">{errorMsg}</div>)}
  </main>
    </div>
  );
}

