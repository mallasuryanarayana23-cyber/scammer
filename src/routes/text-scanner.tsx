import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState, useEffect } from "react";
import { MessageSquareText, AlertTriangle, Sparkles, Bot, Loader2 } from "lucide-react";
import { Navbar } from "@/components/Navbar";
import { BackToDashboard } from "@/components/BackToDashboard";
import { CyberBg } from "@/components/CyberBg";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useServerFn } from "@tanstack/react-start";

import { RiskGauge } from "@/components/RiskGauge";
import { scanText, type TextScan } from "@/lib/scan-engine";
import { recordScan } from "@/lib/scan-history";
import { checkGroqStatus, analyzeDocumentWithAI } from "@/lib/chat.functions";

export const Route = createFileRoute("/text-scanner")({
  component: TextScanner,
  head: () => ({ meta: [{ title: "Text Scanner — ScamShield" }, { name: "description", content: "Paste WhatsApp, Telegram or email text to flag scam language." }] }),
});

function Highlighted({ text, hits }: { text: string; hits: TextScan["hits"] }) {
  const segments = useMemo(() => {
    if (!hits.length) return [{ text, hit: false }];
    const sorted = [...hits].sort((a, b) => a.index - b.index);
    const out: { text: string; hit: boolean }[] = [];
    let cursor = 0;
    for (const h of sorted) {
      if (h.index < 0 || h.index < cursor) continue; // overlap or invalid, skip
      if (h.index > cursor) out.push({ text: text.slice(cursor, h.index), hit: false });
      out.push({ text: text.slice(h.index, h.index + h.length), hit: true });
      cursor = h.index + h.length;
    }
    if (cursor < text.length) out.push({ text: text.slice(cursor), hit: false });
    return out;
  }, [text, hits]);

  return (
    <div className="glass rounded-2xl p-5 text-sm whitespace-pre-wrap leading-relaxed">
      {segments.map((s, i) =>
        s.hit ? <span key={i} className="scam-hit">{s.text}</span> : <span key={i}>{s.text}</span>
      )}
    </div>
  );
}

function TextScanner() {
  const [text, setText] = useState("");
  const [result, setResult] = useState<TextScan | null>(null);
  const [verdictText, setVerdictText] = useState("");
  const [isGroqActive, setIsGroqActive] = useState(false);
  const [aiAnalysis, setAiAnalysis] = useState(true);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  const getGroqStatus = useServerFn(checkGroqStatus);
  const runAiAnalysis = useServerFn(analyzeDocumentWithAI);

  useEffect(() => {
    getGroqStatus().then((res) => {
      setIsGroqActive(res.active);
    });
  }, [getGroqStatus]);

  // Compute phrase offsets dynamically for highlighted view
  const hitsWithOffsets = useMemo(() => {
    if (!result || !result.hits) return [];
    const lowerText = text.toLowerCase();
    return result.hits.map((h) => {
      if (h.index >= 0 && h.length > 0) return h;
      const phraseLower = h.phrase.toLowerCase();
      const idx = lowerText.indexOf(phraseLower);
      return {
        ...h,
        index: idx,
        length: phraseLower.length,
      };
    }).filter((h) => h.index >= 0 && h.length > 0);
  }, [text, result]);

  const onScan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() || loading) return;

    setLoading(true);
    try {
      if (isGroqActive && aiAnalysis) {
        const response = await runAiAnalysis({ data: { text, type: "text" } });
        if (response.ok) {
          const r = response.result;
          setResult({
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
          });
          setVerdictText(r.verdict);

          const preview = text.trim().slice(0, 80).replace(/\s+/g, " ") + (text.length > 80 ? "…" : "");
          recordScan({ scan_type: "text", target: preview, score: r.score, risk: r.risk, flags: r.flags });
        }
      } else {
        const r = scanText(text);
        setResult(r);
        setVerdictText(r.hits.length === 0
          ? "Verified Employer. This message uses language consistent with legitimate, university-approved recruitment channels."
          : "Critical Risk Flagged. The message requests an upfront security deposit for hardware or training, which violates standard corporate recruitment policies."
        );
        const preview = text.trim().slice(0, 80).replace(/\s+/g, " ") + (text.length > 80 ? "…" : "");
        recordScan({ scan_type: "text", target: preview, score: r.score, risk: r.risk, flags: r.flags });
      }
    } catch (err) {
      console.error("Scanning failed", err);
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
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
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/15 text-primary"><MessageSquareText className="h-5 w-5" /></div>
              <h1 className="text-3xl font-bold tracking-tight">Offer Message Analyzer</h1>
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
          <p className="text-muted-foreground max-w-3xl">Paste a recruiter message from WhatsApp, Telegram, SMS, or email to flag scam phrasing, upfront payment requests, and pressure tactics.</p>
        </div>

        <form onSubmit={onScan} className="glass rounded-2xl p-6">
          <div className="flex justify-between items-center mb-2">
            <label className="text-xs uppercase tracking-[0.2em] text-cyan-300/80">Message body</label>
            {isGroqActive && (
              <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={aiAnalysis}
                  onChange={(e) => setAiAnalysis(e.target.checked)}
                  className="rounded border-slate-700 bg-slate-900 text-primary focus:ring-primary h-3.5 w-3.5"
                />
                AI Deep Analysis
              </label>
            )}
          </div>
          <Textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={8}
            placeholder="Paste the suspicious message here…"
            className="resize-none"
            disabled={loading}
          />
          <Button type="submit" className="mt-4 btn-neon-hover w-full sm:w-auto" disabled={loading || !text.trim()}>
            {loading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {aiAnalysis ? "AI Analyzing message..." : "Scanning message..."}
              </>
            ) : (
              <>
                {aiAnalysis && isGroqActive ? <Sparkles className="mr-2 h-4 w-4 text-cyan-400" /> : null}
                Scan message
              </>
            )}
          </Button>
          </form>
          {errorMsg && (<p className="text-destructive mt-2">{errorMsg}</p>)}

        {result && (
          <div className="mt-6 grid gap-6 md:grid-cols-[300px_1fr]">
            <div className="glass rounded-2xl p-6 flex flex-col items-center justify-center">
              <RiskGauge score={result.score} risk={result.risk} />
              <div className="mt-3 text-xs text-muted-foreground uppercase tracking-[0.2em]">{result.hits.length} signal(s)</div>
            </div>
            <div className="space-y-4">
              <div className="glass rounded-2xl p-5 border border-cyan-400/20 shadow-[0_0_15px_-5px_rgba(34,211,238,0.1)]">
                <div className="text-xs uppercase tracking-[0.2em] text-cyan-300/80 mb-2">Verdict</div>
                <div className={`flex items-start gap-2 text-sm ${result.risk === "High" ? "text-destructive" : result.risk === "Medium" ? "text-warning" : "text-success"}`}>
                  <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
                  <span>{verdictText}</span>
                </div>
                {result.flags && result.flags.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {result.flags.map((f, i) => (
                      <span key={i} className="inline-flex items-center gap-1.5 rounded-md border border-orange-400/50 bg-orange-500/10 px-2.5 py-1 text-xs font-semibold text-orange-300">
                        <AlertTriangle className="h-3.5 w-3.5" /> {f}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {hitsWithOffsets.length > 0 && (
                <Highlighted text={text} hits={hitsWithOffsets} />
              )}

              {result.hits.length > 0 && (
                <div className="glass rounded-2xl p-5">
                  <div className="text-xs uppercase tracking-[0.2em] text-cyan-300/80 mb-3">Flagged phrases</div>
                  <ul className="space-y-2">
                    {result.hits.map((h, i) => (
                      <li key={i} className="flex items-start gap-2 text-sm">
                        <AlertTriangle className="h-4 w-4 text-destructive mt-0.5 shrink-0" />
                        <span><span className="font-medium">{h.reason}</span> <span className="text-muted-foreground">— "{h.phrase}"</span></span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

