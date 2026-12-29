// Postój: powiadomienia na telefon (Web Push).
//
// action "key":  zalogowany prosi o klucz publiczny, żeby włączyć powiadomienia.
//                Przy pierwszym wywołaniu funkcja tworzy parę kluczy i zapisuje
//                ją w zamkniętej tabeli postoj_push_config razem ze swoim adresem.
// action "test": próbne powiadomienie na urządzenia zalogowanego.
// bez action:    pobudka z bazy (pg_net). Funkcja bierze z kolejki to, co czeka,
//                i wysyła. Pobudka nie niesie danych, więc nie wymaga hasła:
//                obcy wywoła najwyżej wysyłkę tego, co i tak miało wyjść.
//
// Treść jest szyfrowana dla konkretnego urządzenia (RFC 8291), a nadawca
// podpisany kluczem VAPID (RFC 8292). Usługa pośrednicząca (Google, Apple,
// Mozilla) treści nie widzi.
//
// Wdrożenie: Supabase -> Edge Functions -> Deploy a new function -> Via Editor,
// nazwa "postoj-push", wklej ten plik, Deploy. W ustawieniach funkcji wyłącz
// "Verify JWT with legacy secret". Kluczy nie trzeba nigdzie wpisywać.

import { createClient } from "npm:@supabase/supabase-js@2";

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

/* ------------------------------------------------------------------
   Szyfrowanie i podpis
   ------------------------------------------------------------------ */

const enc = new TextEncoder();

function b64(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

const unb64 = (s: string) => Uint8Array.from(atob(s.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));

function join(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let pos = 0;
  for (const p of parts) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

async function hkdf(salt: Uint8Array, secret: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey("raw", secret as BufferSource, "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt: salt as BufferSource, info: info as BufferSource },
    key,
    length * 8,
  );
  return new Uint8Array(bits);
}

/** Treść zaszyfrowana dla jednego urządzenia, w formacie aes128gcm. */
async function encrypt(text: string, p256dh: string, auth: string): Promise<Uint8Array<ArrayBuffer>> {
  const theirs = unb64(p256dh);
  const ecdh = { name: "ECDH", namedCurve: "P-256" };
  const pair = (await crypto.subtle.generateKey(ecdh, true, ["deriveBits"])) as CryptoKeyPair;
  const ours = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const device = await crypto.subtle.importKey("raw", theirs, ecdh, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: device }, pair.privateKey, 256));
  const secret = await hkdf(unb64(auth), shared, join(enc.encode("WebPush: info\0"), theirs, ours), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, secret, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, secret, enc.encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  /* Bajt 2 na końcu: ostatnia (jedyna) porcja danych. */
  const sealed = await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, join(enc.encode(text), new Uint8Array([2])));
  const size = new Uint8Array([0, 0, 16, 0]);
  return join(salt, size, new Uint8Array([ours.length]), ours, new Uint8Array(sealed));
}

interface Keys {
  public_key: string;
  private_key: string;
}

async function createKeys(): Promise<Keys> {
  const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign"])) as CryptoKeyPair;
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  return { public_key: b64(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey))), private_key: jwk.d! };
}

/** Podpis nadawcy, ważny 12 godzin, osobny dla każdej usługi. */
async function vapid(keys: Keys, audience: string): Promise<string> {
  const point = unb64(keys.public_key);
  const jwk = { kty: "EC", crv: "P-256", d: keys.private_key, x: b64(point.slice(1, 33)), y: b64(point.slice(33, 65)) };
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const part = (o: unknown) => b64(enc.encode(JSON.stringify(o)));
  const head = `${part({ typ: "JWT", alg: "ES256" })}.${part({
    aud: audience,
    exp: Math.floor(Date.now() / 1000) + 12 * 3600,
    sub: "https://flotbase.pl",
  })}`;
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(head));
  return `vapid t=${head}.${b64(new Uint8Array(signature))}, k=${keys.public_key}`;
}

/* ------------------------------------------------------------------
   Wysyłka
   ------------------------------------------------------------------ */

interface Item {
  endpoint: string;
  p256dh: string;
  auth: string;
  title: string;
  body: string;
  url: string;
  tag: string;
}

/** ok: doszło; gone: urządzenie już nie istnieje; refused: nie ma po co ponawiać; retry: spróbuj później. */
type Outcome = "ok" | "gone" | "refused" | "retry";

function sender(keys: Keys) {
  const signed = new Map<string, Promise<string>>();
  return async (item: Item): Promise<Outcome> => {
    try {
      const origin = new URL(item.endpoint).origin;
      if (!signed.has(origin)) signed.set(origin, vapid(keys, origin));
      const { title, body, url, tag } = item;
      const res = await fetch(item.endpoint, {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
        headers: {
          Authorization: await signed.get(origin)!,
          "Content-Encoding": "aes128gcm",
          "Content-Type": "application/octet-stream",
          TTL: "86400",
          Urgency: "high",
        },
        body: await encrypt(JSON.stringify({ title, body, url, tag }), item.p256dh, item.auth),
      });
      await res.body?.cancel();
      if (res.ok) return "ok";
      if (res.status === 404 || res.status === 410) return "gone";
      console.error(`postoj-push: ${origin} odpowiedział ${res.status}`);
      return res.status === 429 || res.status >= 500 ? "retry" : "refused";
    } catch (err) {
      console.error("postoj-push:", err instanceof Error ? err.message : err);
      return "retry";
    }
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Tylko POST." }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const service = fromEnvKeys("SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_SECRET_KEYS");
  if (!url || !service) return json({ error: "Funkcja nie ma dostępu do kluczy projektu." }, 500);
  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });

  const action = await req.json().then((b) => b?.action, () => undefined);
  const config = async () => {
    const { data, error } = await admin.from("postoj_push_config").select("url, public_key, private_key").maybeSingle();
    if (error) throw new Error("Najpierw uruchom w Supabase aktualny plik schema.sql.");
    return data as (Keys & { url: string }) | null;
  };

  try {
    if (action === "key" || action === "test") {
      const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer /, "");
      const { data: who, error } = await admin.auth.getUser(token);
      if (error || !who.user) return json({ error: "Sesja wygasła. Zaloguj się ponownie." }, 401);

      let keys = await config();
      const self = `${url}/functions/v1/postoj-push`;
      if (!keys) {
        /* Dwa telefony naraz: wygrywa pierwszy zapis, drugi czyta to, co jest. */
        await admin
          .from("postoj_push_config")
          .upsert({ id: true, url: self, ...(await createKeys()) }, { onConflict: "id", ignoreDuplicates: true });
        keys = await config();
        if (!keys) return json({ error: "Nie udało się zapisać kluczy powiadomień." }, 500);
      } else if (keys.url !== self) await admin.from("postoj_push_config").update({ url: self }).eq("id", true);
      if (action === "key") return json({ key: keys.public_key });

      const { data: subs, error: subsError } = await admin
        .from("postoj_push_subs")
        .select("endpoint, p256dh, auth")
        .eq("user_id", who.user.id);
      if (subsError) throw new Error(subsError.message);
      const send = sender(keys);
      const results = await Promise.all(
        (subs ?? []).map((s) =>
          send({ ...s, title: "Powiadomienia działają", body: "Tak będą wyglądać wiadomości z FlotBase.", url: "#/ustawienia", tag: "test" }),
        ),
      );
      const gone = (subs ?? []).filter((_, i) => results[i] === "gone").map((s) => s.endpoint);
      if (gone.length > 0) await admin.from("postoj_push_subs").delete().in("endpoint", gone);
      return json({ devices: results.length, sent: results.filter((r) => r === "ok").length });
    }

    const keys = await config();
    if (!keys) return json({ sent: 0 });
    const send = sender(keys);
    let sent = 0;
    /* Kilka porcji w jednym wywołaniu, z ograniczeniem na wszelki wypadek. */
    for (let round = 0; round < 5; round++) {
      const { data, error } = await admin.rpc("postoj_push_claim");
      if (error) throw new Error(error.message);
      const items = (data ?? []) as Array<Item & { id: number }>;
      if (items.length === 0) break;
      const results = await Promise.all(items.map(send));
      sent += results.filter((r) => r === "ok").length;
      const gone = items.filter((_, i) => results[i] === "gone").map((x) => x.endpoint);
      if (gone.length > 0) await admin.from("postoj_push_subs").delete().in("endpoint", [...new Set(gone)]);
      /* Powiadomienie zostaje w kolejce tylko wtedy, gdy nigdzie nie doszło, a warto ponowić. */
      const ids = [...new Set(items.map((x) => x.id))].filter((id) => {
        const own = results.filter((_, i) => items[i].id === id);
        return own.includes("ok") || !own.includes("retry");
      });
      if (ids.length > 0) await admin.from("postoj_push_queue").delete().in("id", ids);
    }
    return json({ sent });
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : "Nie udało się wysłać powiadomienia." }, 500);
  }
});
