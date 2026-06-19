import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { scanText } from "./scan-engine";

const MessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().min(1).max(4000),
});

const InputSchema = z.object({
  messages: z.array(MessageSchema).min(1).max(30),
});

const AnalyzeInputSchema = z.object({
  text: z.string().min(1),
  type: z.enum(["text", "pdf"]),
});

const SYSTEM_PROMPT = `You are ScamShield AI — a friendly, professional security assistant for students on a Fake Internship & News Detection platform.

Your job:
- Help users identify fake internships, scam job offers, and misleading news.
- Explain how to verify a company (official website, LinkedIn presence, registration via MCA / Crunchbase, real HR contact).
- Explain how to spot fake news (cross-check sources, reverse image search, check publish date, look up the outlet on Media Bias/Fact Check).
- Recommend safe job-application tips (never pay to be hired, never share OTP/Aadhaar/bank PIN, verify domain of the email).
- If the user describes anything matching scam patterns (upfront payment, deposit, KYC fee, Telegram task, crypto payout, unrealistic salary, no company website, fake certificate, urgent payment, work-from-home guaranteed) — clearly warn them with concrete next steps (stop transfers, screenshot, block, report on cybercrime.gov.in or call 1930 in India).

Style:
- Concise, structured replies. Use short paragraphs and bullet points.
- Be warm but direct. Never sound robotic.
- If unsure, say so and suggest verification steps.
- Keep replies under ~180 words unless the user explicitly asks for detail.`;

const ANALYZER_SYSTEM_PROMPT = `You are ScamShield AI — an expert cybersecurity analyzer specializing in detecting fake internships, job scams, and fraudulent employment offers.

Your task is to analyze the provided text (which could be an offer letter, recruiter message, or job description) and perform a rigorous threat assessment.

You MUST respond with a valid JSON object matching this schema exactly:
{
  "risk": "Low" | "Medium" | "High",
  "score": number (an integer from 0 to 100, where 0 is completely safe and 100 is a confirmed scam),
  "verdict": "string (a concise, professional explanation of the decision, highlighting key risk elements or explaining why it appears legitimate)",
  "hits": [
    {
      "phrase": "string (the exact suspicious text or clause from the document)",
      "reason": "string (why this specific text is a risk, e.g., asks for security deposit, uses non-professional domain)",
      "weight": number (an integer between 10 and 60 indicating the severity of this issue)"
    }
  ],
  "flags": ["string" (extra warning badges, e.g., "Upfront Fee", "Crypto Payout", "Telegram Recruitment", "Impersonation Risk")]
}

Guidelines:
- Risk is "High" if there are clear fraudulent patterns (e.g. asking for upfront money, security deposits, training fees, Telegram task schemes, crypto payouts, or using severe pressure tactics). Score should be 80-100.
- Risk is "Medium" if there are suspicious elements but no direct critical flags (e.g. unsolicited selection notifications, slightly unprofessional language, redirection to WhatsApp without official domain, high guaranteed salary with no experience). Score should be 30-79.
- Risk is "Low" if the text looks professional, uses official-looking language, or has no indicators of fraud. Score should be 0-29.
- Under "hits", list up to 5 specific phrases from the input that triggered suspicion. If there are no suspicious phrases, "hits" should be an empty array.
- Make sure "verdict" is tailored for a college student, providing clear security reasoning.
- Keep the response strictly in JSON format. Do not add markdown wrapping like \`\`\`json or any extra conversational text outside the JSON.`;

export const checkGroqStatus = createServerFn({ method: "GET" })
  .handler(async () => {
    return {
      active: !!process.env.GROQ_API_KEY,
    };
  });

export const chatAssistant = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => InputSchema.parse(input))
  .handler(async ({ data }) => {
    const groqKey = process.env.GROQ_API_KEY;
    const lovableKey = process.env.LOVABLE_API_KEY;

    if (groqKey) {
      try {
        const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${groqKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: "llama-3.3-70b-versatile",
            messages: [
              { role: "system", content: SYSTEM_PROMPT },
              ...data.messages,
            ],
          }),
        });

        if (res.status === 429) {
          return { ok: false as const, error: "Groq API rate limit reached. Please wait a moment and try again." };
        }
        if (!res.ok) {
          const body = await res.text();
          console.error("Groq chat assistant error", res.status, body);
          return { ok: false as const, error: "Groq AI Assistant is temporarily unavailable. Please try again." };
        }

        const json = await res.json();
        const reply: string = json?.choices?.[0]?.message?.content?.trim() ?? "";
        if (!reply) {
          return { ok: false as const, error: "Empty response from Groq assistant." };
        }
        return { ok: true as const, reply };
      } catch (err) {
        console.error("Groq chatAssistant failed, falling back if possible", err);
      }
    }

    if (!lovableKey) {
      return { ok: false as const, error: "AI service is not configured." };
    }

    try {
      const res = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${lovableKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "google/gemini-3-flash-preview",
          messages: [
            { role: "system", content: SYSTEM_PROMPT },
            ...data.messages,
          ],
        }),
      });

      if (res.status === 429) {
        return { ok: false as const, error: "Too many requests right now. Please wait a moment and try again." };
      }
      if (res.status === 402) {
        return { ok: false as const, error: "AI usage limit reached. Please add credits to continue." };
      }
      if (!res.ok) {
        const body = await res.text();
        console.error("AI gateway error", res.status, body);
        return { ok: false as const, error: "The assistant is temporarily unavailable. Please try again." };
      }

      const json = await res.json();
      const reply: string = json?.choices?.[0]?.message?.content?.trim() ?? "";
      if (!reply) {
        return { ok: false as const, error: "Empty response from the assistant. Try rephrasing your question." };
      }
      return { ok: true as const, reply };
    } catch (err) {
      console.error("chatAssistant failed", err);
      return { ok: false as const, error: "Network error reaching the assistant." };
    }
  });

export const analyzeDocumentWithAI = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => AnalyzeInputSchema.parse(input))
  .handler(async ({ data }) => {
    const groqKey = process.env.GROQ_API_KEY;
    if (!groqKey) {
      // Groq key missing – inform the client so UI can show a proper message
      return { ok: false as const, error: "Groq API key not configured. Please set GROQ_API_KEY in the .env file." };
    }

    try {
      const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${groqKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "llama-3.3-70b-versatile",
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: ANALYZER_SYSTEM_PROMPT },
            { role: "user", content: `Analyze this ${data.type === "pdf" ? "Offer Letter PDF content" : "Recruiter Message"}:\n\n${data.text}` },
          ],
        }),
      });

      if (!res.ok) {
        const body = await res.text();
        console.error("Groq API error", res.status, body);
        return { ok: false as const, error: `Groq API request failed with status ${res.status}.` };
      }

      const json = await res.json();
      const content = json?.choices?.[0]?.message?.content?.trim() ?? "";
      const parsed = JSON.parse(content);

      return {
        ok: true as const,
        isAi: true,
        result: {
          risk: parsed.risk ?? "Low",
          score: typeof parsed.score === "number" ? parsed.score : 0,
          verdict: parsed.verdict ?? "No detailed analysis available.",
          hits: Array.isArray(parsed.hits) ? parsed.hits : [],
          flags: Array.isArray(parsed.flags) ? parsed.flags : [],
        },
      };
    } catch (err) {
      console.error("analyzeDocumentWithAI failed", err);
      return { ok: false as const, error: "Failed to communicate with Groq API. Please check your network and API key." };
    }
  });

