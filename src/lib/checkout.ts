/**
 * Paiement intégré Whop (embedded checkout) : réglages lisibles côté navigateur.
 *
 * Les identifiants de formule (plan_…) ne sont pas secrets ; ils viennent des variables d'environnement
 * pour pouvoir utiliser des formules de test (sandbox) sur les previews Vercel et les vraies en production :
 * - NEXT_PUBLIC_WHOP_ENV = "sandbox" ou "production" (production par défaut) ;
 * - NEXT_PUBLIC_WHOP_PLAN_MONTHLY / _YEARLY / _LIFETIME = identifiants plan_… de chaque formule.
 * Une formule sans identifiant garde l'ancien lien de paiement Whop (redirection).
 */
import type { WhopEmbeddedCheckoutEnvironment } from "@whop/checkout/react";

export type Formule = "monthly" | "yearly" | "lifetime";

/** Nom lisible de chaque formule (envoyé aussi dans les événements du parcours). */
export const FORMULE_NAMES: Record<Formule, string> = {
  monthly: "Mensuel",
  yearly: "Annuel",
  lifetime: "Accès à vie",
};

// Écrites en toutes lettres : Next.js ne remplace que les accès directs à process.env.NEXT_PUBLIC_…
const PLAN_IDS: Record<Formule, string | undefined> = {
  monthly: process.env.NEXT_PUBLIC_WHOP_PLAN_MONTHLY,
  yearly: process.env.NEXT_PUBLIC_WHOP_PLAN_YEARLY,
  lifetime: process.env.NEXT_PUBLIC_WHOP_PLAN_LIFETIME,
};

export const WHOP_ENV: WhopEmbeddedCheckoutEnvironment = process.env.NEXT_PUBLIC_WHOP_ENV === "sandbox" ? "sandbox" : "production";

/** Identifiant plan_… de la formule pour le paiement intégré, ou null pour garder la redirection. */
export function embedPlanId(f: Formule): string | null {
  const id = PLAN_IDS[f]?.trim();
  return id && /^plan_\w+$/.test(id) ? id : null;
}

/** Propriétés communes des événements plan_select / checkout_click. */
export const formuleProps = (f: Formule) => ({ formule: f, nom_formule: FORMULE_NAMES[f] });
