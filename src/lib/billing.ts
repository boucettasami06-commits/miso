import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

export type PlanId = "monthly" | "yearly" | "lifetime";

/**
 * Tarifs affichés (le prix réellement facturé est celui configuré dans Whop) :
 * 9,99 €/mois, ou 12 mois avec 10 % de réduction = 107,89 €/an (≈ 8,99 €/mois).
 * Les liens de paiement Whop de chaque formule sont fournis par variables d'environnement.
 */
export const PLANS: Record<PlanId, { checkoutEnv: string }> = {
  monthly: { checkoutEnv: "WHOP_CHECKOUT_URL_MONTHLY" },
  yearly: { checkoutEnv: "WHOP_CHECKOUT_URL_YEARLY" },
  /** paiement unique de 59,99 € : accès illimité, sans abonnement */
  lifetime: { checkoutEnv: "WHOP_CHECKOUT_URL_LIFETIME" },
};

/**
 * Adresse de l'API Whop. Sur une preview en mode test (NEXT_PUBLIC_WHOP_ENV=sandbox), les achats sont enregistrés
 * dans l'environnement sandbox de Whop : WHOP_API_BASE doit alors pointer vers l'API sandbox, avec une clé
 * WHOP_API_KEY de l'environnement sandbox.
 */
const WHOP_API = (process.env.WHOP_API_BASE || "https://api.whop.com").replace(/\/+$/, "");

export const COOKIE = "mijo_sub";
/** On revérifie l'abonnement chez Whop au plus tard toutes les 24 h. */
const RECHECK_SECONDS = 24 * 3600;

const secret = () => process.env.SUBSCRIPTION_SECRET ?? "";

export interface SubToken {
  /** identifiant d'abonnement (membership) ou clé de licence Whop */
  membership: string;
  /** prochaine revérification (secondes epoch) */
  exp: number;
}

/** Jeton signé (HMAC) stocké en cookie httpOnly : pas besoin de base de données pour contrôler l'accès. */
export function sign(t: SubToken): string {
  const body = Buffer.from(JSON.stringify(t)).toString("base64url");
  const mac = createHmac("sha256", secret()).update(body).digest("base64url");
  return `${body}.${mac}`;
}

export function verify(raw: string | undefined): SubToken | null {
  if (!raw || !secret()) return null;
  const [body, mac] = raw.split(".");
  if (!body || !mac) return null;
  const expected = createHmac("sha256", secret()).update(body).digest();
  const given = Buffer.from(mac, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    return JSON.parse(Buffer.from(body, "base64url").toString()) as SubToken;
  } catch {
    return null;
  }
}

/**
 * Adresse e-mail sous sa forme canonique, pour comparer le compte Budgemy et l'acheteur Whop :
 * minuscules, et pour Gmail les points et le « +suffixe » sont ignorés (comme le fait Gmail),
 * donc boucettasami.06@gmail.com = boucetta.sami06@gmail.com.
 */
export function canonicalEmail(email: string | null | undefined): string {
  const e = (email ?? "").trim().toLowerCase();
  const at = e.lastIndexOf("@");
  if (at < 0) return e;
  let local = e.slice(0, at);
  let domain = e.slice(at + 1);
  if (domain === "gmail.com" || domain === "googlemail.com") {
    local = local.split("+")[0].replace(/\./g, "");
    domain = "gmail.com";
  }
  return `${local}@${domain}`;
}

/**
 * Accès gratuit et permanent (compte du fondateur, testeurs…), sans abonnement Whop :
 * adresses listées dans FREE_ACCESS_EMAILS et ADMIN_EMAILS (séparées par des virgules).
 */
export function freeAccess(email: string | null | undefined): boolean {
  if (!email) return false;
  const list = `${process.env.FREE_ACCESS_EMAILS ?? ""},${process.env.ADMIN_EMAILS ?? ""}`
    .split(",")
    .map(canonicalEmail)
    .filter((s) => s.length > 1);
  return list.includes(canonicalEmail(email));
}

export const billingReady = () => !!(process.env.WHOP_API_KEY && secret());

/**
 * Vérifie auprès de l'API Whop qu'un abonnement (ou une clé de licence) est valide
 * (tout produit de la boutique Whop Budgemy : abonnements ou paiement unique).
 */
export async function checkMembership(id: string): Promise<boolean> {
  const key = process.env.WHOP_API_KEY;
  if (!key || !/^[\w-]{6,80}$/.test(id)) return false;
  const res = await fetch(`${WHOP_API}/api/v2/memberships/${encodeURIComponent(id)}`, {
    headers: { Authorization: `Bearer ${key}` },
    cache: "no-store",
  });
  if (!res.ok) return false;
  const m = (await res.json()) as { valid?: boolean; status?: string; product?: string | { id?: string } };
  return m.valid === true || ["active", "trialing", "completed"].includes(m.status ?? "");
}

/**
 * Tous les produits de la boutique Whop Budgemy donnent accès (abonnements mensuel/annuel, paiement unique…) :
 * la clé API ne voit que les ventes de cette boutique.
 */

/**
 * Retrouve l'abonnement actif d'un client à partir de l'e-mail utilisé chez Whop,
 * pour débloquer l'accès sans qu'il ait à recopier d'identifiant après le paiement.
 */
export async function findMembershipByEmail(email: string): Promise<string | null> {
  const key = process.env.WHOP_API_KEY;
  if (!key) return null;
  const wanted = canonicalEmail(email);
  // L'API v2 renvoie l'e-mail de l'acheteur sur chaque abonnement ; on parcourt les abonnements valides page par page.
  for (let page = 1; page <= 20; page++) {
    const res = await fetch(`${WHOP_API}/api/v2/memberships?valid=true&per=50&page=${page}`, {
      headers: { Authorization: `Bearer ${key}` },
      cache: "no-store",
    });
    if (!res.ok) return null;
    const { data, pagination } = (await res.json()) as {
      data?: { id: string; email?: string | null }[];
      pagination?: { total_page?: number };
    };
    const hit = data?.find((m) => canonicalEmail(m.email) === wanted);
    if (hit) return hit.id;
    if (!pagination?.total_page || page >= pagination.total_page) break;
  }
  return null;
}

/** E-mails de tous les abonnements Budgemy valides chez Whop (une seule lecture pour toute une relance). */
export async function paidEmails(): Promise<Set<string> | null> {
  const key = process.env.WHOP_API_KEY;
  if (!key) return null;
  const out = new Set<string>();
  for (let page = 1; page <= 40; page++) {
    const res = await fetch(`${WHOP_API}/api/v2/memberships?valid=true&per=50&page=${page}`, {
      headers: { Authorization: `Bearer ${key}` },
      cache: "no-store",
    });
    if (!res.ok) return null;
    const { data, pagination } = (await res.json()) as {
      data?: { email?: string | null }[];
      pagination?: { total_page?: number };
    };
    for (const m of data ?? []) if (m.email) out.add(canonicalEmail(m.email));
    if (!pagination?.total_page || page >= pagination.total_page) break;
  }
  return out;
}

/** Lien de désinscription des relances, signé pour qu'on ne puisse pas désinscrire quelqu'un d'autre. */
export function unsubscribeSig(userId: string): string {
  return createHmac("sha256", secret() || "budgemy").update(`unsub:${userId}`).digest("base64url").slice(0, 24);
}

export function token(membership: string): SubToken {
  return { membership, exp: Math.floor(Date.now() / 1000) + RECHECK_SECONDS };
}

export const cookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: 400 * 86400,
};
