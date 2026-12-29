// Postój: wysyłka rozliczenia PDF na adres e-mail z karty kierowcy.
//
// Przeglądarka podaje numer rozliczenia i gotowy plik PDF. Adresata, tydzień
// i uprawnienia ustala baza z tokenem wołającego (postoj_mail_start), więc
// funkcja nie wyśle nic pod adres spoza floty tego, kto kliknął.
//
// Poczta wychodzi ze skrzynki powiadomienia@flotbase.pl przez serwer home.pl.
// Supabase blokuje porty 25 i 587, dlatego port 465 (TLS od początku).
//
// Wdrożenie: Supabase -> Edge Functions -> Deploy a new function -> Via Editor,
// nazwa "postoj-mail", wklej ten plik, Deploy. W ustawieniach funkcji wyłącz
// "Verify JWT with legacy secret". W Edge Functions -> Secrets dodaj
// SMTP_PASSWORD: hasło skrzynki powiadomienia@flotbase.pl. Inna skrzynka:
// dodaj też SMTP_USER, a inny serwer: SMTP_HOST.

import { createClient } from "npm:@supabase/supabase-js@2";
import nodemailer from "npm:nodemailer@11.4.1";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

function fromEnvKeys(legacyName: string, jsonName: string): string | undefined {
  const legacy = Deno.env.get(legacyName);
  if (legacy) return legacy;
  /* Projekty z nowymi kluczami API: JSON {"default": "sb_..."}. */
  try {
    const keys = JSON.parse(Deno.env.get(jsonName) ?? "{}");
    return keys.default ?? Object.values(keys)[0];
  } catch {
    return undefined;
  }
}

interface Start {
  mail_id: number;
  email: string;
  name: string;
  week: string;
  monday: string;
  company: string;
}

/* Rozliczenie ma około 50 kB. Większy plik to nie jest nasz PDF. */
const MAX_BASE64 = 700_000;

const escape = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

function range(monday: string): string {
  const from = new Date(`${monday}T12:00:00Z`);
  const to = new Date(from.getTime() + 6 * 86_400_000);
  const day = (d: Date) => new Intl.DateTimeFormat("pl-PL", { day: "numeric", month: "long", timeZone: "UTC" }).format(d);
  return `${day(from)} – ${day(to)}`;
}

function message(s: Start) {
  const nr = Number(s.week.slice(-2));
  const when = range(s.monday);
  const sender = s.company || "Twoja flota";
  const subject = `Rozliczenie za tydzień ${nr} (${when})`;
  const lead = `W załączniku jest Twoje rozliczenie za tydzień ${nr}, ${when}.`;
  const more = "To samo rozliczenie znajdziesz po zalogowaniu na flotbase.pl. Jeśli coś się nie zgadza, odpisz na tę wiadomość.";
  const font = "font-family:-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;";
  const p = `margin:0 0 12px;font-size:15px;line-height:1.6;color:#414e47;`;
  return {
    subject,
    text: `Cześć, ${s.name}!\n\n${lead}\n\n${more}\n\n${sender}\n`,
    html: `<!doctype html>
<html lang="pl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"><title>${escape(subject)}</title></head>
<body style="margin:0;padding:0;background:#f4f8f5;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f4f8f5"><tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;">
<tr><td style="padding:0 4px 16px;${font}font-size:17px;font-weight:600;color:#121f19;">${escape(s.company || "FlotBase")}</td></tr>
<tr><td bgcolor="#ffffff" style="background:#ffffff;border:1px solid #dbe1dd;border-radius:10px;padding:32px 28px;${font}">
<h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;font-weight:600;color:#121f19;">Cześć, ${escape(s.name)}!</h1>
<p style="${p}">${escape(lead)}</p>
<p style="${p}margin-bottom:0;">${escape(more)}</p>
</td></tr>
<tr><td style="padding:20px 4px 0;${font}font-size:12px;line-height:1.5;color:#616c66;">Wysłane przez FlotBase, <a href="https://flotbase.pl" style="color:#616c66;">flotbase.pl</a></td></tr>
</table></td></tr></table></body></html>`,
  };
}

/* Przyczyna po polsku. Szczegóły zostają w logach funkcji. */
function reason(err: unknown, email: string): string {
  const e = err as { code?: string; responseCode?: number };
  if (e.code === "EAUTH") return "Skrzynka nadawcza odrzuciła hasło. Popraw SMTP_PASSWORD w Supabase (Edge Functions, Secrets).";
  if (e.code === "EENVELOPE") return `Serwer poczty nie przyjął adresu ${email}. Sprawdź go w karcie kierowcy.`;
  if (e.responseCode && e.responseCode >= 400 && e.responseCode < 500)
    return "Serwer poczty chwilowo nie przyjmuje wiadomości. Spróbuj za kilka minut.";
  if (e.responseCode) return "Serwer poczty odrzucił wiadomość.";
  return "Brak połączenia z serwerem poczty. Spróbuj za chwilę.";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Tylko POST." }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const anon = fromEnvKeys("SUPABASE_ANON_KEY", "SUPABASE_PUBLISHABLE_KEYS");
  const service = fromEnvKeys("SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_SECRET_KEYS");
  if (!url || !anon || !service) return json({ error: "Funkcja nie ma dostępu do kluczy projektu." }, 500);

  const authorization = req.headers.get("Authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) return json({ error: "Zaloguj się ponownie." }, 401);
  const caller = createClient(url, anon, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: who, error: whoError } = await caller.auth.getUser(authorization.slice(7));
  if (whoError || !who.user) return json({ error: "Sesja wygasła. Zaloguj się ponownie." }, 401);

  let entry = "";
  let pdf = "";
  try {
    const body = await req.json();
    entry = String(body.entry ?? "");
    pdf = String(body.pdf ?? "");
  } catch {
    return json({ error: "Nieprawidłowe zapytanie." }, 400);
  }
  /* "JVBERi" to początek każdego PDF ("%PDF-") w base64. */
  if (!entry || pdf.length > MAX_BASE64 || !/^JVBERi[A-Za-z0-9+/]+={0,2}$/.test(pdf))
    return json({ error: "Nieprawidłowy plik rozliczenia." }, 400);

  const user = Deno.env.get("SMTP_USER") || "powiadomienia@flotbase.pl";
  const pass = Deno.env.get("SMTP_PASSWORD");
  if (!pass)
    return json({ error: "Wysyłka nie jest jeszcze ustawiona: dodaj SMTP_PASSWORD w Supabase (Edge Functions, Secrets)." }, 503);

  const { data, error } = await caller.rpc("postoj_mail_start", { p_entry: entry });
  if (error) return json({ error: error.message }, error.code === "42501" ? 403 : 400);
  const start = (data as Start[])[0];

  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const finish = async (state: "sent" | "failed") => {
    const { error } = await admin.from("postoj_settlement_mails").update({ state }).eq("id", start.mail_id);
    if (error) console.error("postoj-mail: stan wysyłki", error.message);
  };

  const smtp = nodemailer.createTransport({
    host: Deno.env.get("SMTP_HOST") || "poczta2602967.home.pl",
    port: Number(Deno.env.get("SMTP_PORT") || 465),
    secure: true,
    auth: { user, pass },
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  });
  try {
    await smtp.sendMail({
      from: { name: start.company ? `${start.company} (FlotBase)` : "FlotBase", address: user },
      to: { name: start.name, address: start.email },
      /* Kierowca odpisuje swojemu szefowi, nie skrzynce nadawczej. */
      replyTo: who.user.email,
      ...message(start),
      attachments: [
        { filename: `rozliczenie_${start.week}.pdf`, content: pdf, encoding: "base64", contentType: "application/pdf" },
      ],
    });
  } catch (err) {
    console.error("postoj-mail:", (err as { code?: string }).code, (err as { responseCode?: number }).responseCode, (err as Error).message);
    await finish("failed");
    return json({ error: reason(err, start.email) }, 502);
  } finally {
    smtp.close();
  }
  await finish("sent");
  return json({ email: start.email });
});
