"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowLeft, Loader2 } from "lucide-react";
import { WhopCheckoutEmbed } from "@whop/checkout/react";
import { FORMULE_NAMES, WHOP_ENV, type Formule } from "@/lib/checkout";

/**
 * Paiement Whop affiché dans le paywall : le client paie sans quitter Budgemy.
 * L'e-mail du compte est prérempli et verrouillé : c'est lui qui permet de retrouver l'achat
 * et de débloquer l'accès automatiquement (voir /abonnement/activer).
 */
export default function WhopCheckout({ formule, planId, email, onBack }: { formule: Formule; planId: string; email?: string; onBack: () => void }) {
  const router = useRouter();
  const [failed, setFailed] = useState("");
  // Page de retour sur le même site (budgemy.com en production, l'URL de la preview en test) :
  // utilisée par Whop après une validation bancaire (3-D Secure, PayPal…) qui quitte la page.
  const returnUrl = `${window.location.origin}/abonnement/activer?formule=${formule}`;

  return (
    <div>
      <button type="button" onClick={onBack} className="flex items-center gap-1.5 text-sm font-semibold text-ink-soft hover:text-ink">
        <ArrowLeft size={16} /> Changer de formule
      </button>
      <h2 className="mt-4 font-display text-2xl font-extrabold leading-tight">Paiement : {FORMULE_NAMES[formule]}</h2>
      {WHOP_ENV === "sandbox" && (
        <p className="mt-2 rounded-xl bg-amber-100 px-3 py-2 text-xs font-semibold text-amber-900">Mode test (sandbox) : aucun vrai paiement n&apos;est effectué.</p>
      )}
      {email && <p className="mt-2 text-sm text-ink-soft">Paiement rattaché à ton compte <b className="break-all text-ink">{email}</b>.</p>}
      {failed && (
        <p className="mt-3 rounded-2xl bg-tomato/10 p-3 text-sm text-tomato-dark" role="alert">
          {failed}
        </p>
      )}
      <div className="mt-4 min-h-[480px] overflow-hidden rounded-2xl bg-white">
        <WhopCheckoutEmbed
          planId={planId}
          environment={WHOP_ENV}
          theme="light"
          locale="fr"
          returnUrl={returnUrl}
          prefill={email ? { email } : undefined}
          disableEmail={!!email}
          utm={{ utm_source: "budgemy", utm_medium: "paywall", utm_campaign: formule }}
          fallback={
            <div className="grid h-[480px] place-items-center text-ink-soft">
              <Loader2 size={28} className="animate-spin text-tomato" />
            </div>
          }
          onPaymentError={() => setFailed("Le paiement n'a pas abouti. Vérifie tes informations ou essaie un autre moyen de paiement.")}
          onComplete={() => router.push(`/abonnement/activer?status=succeeded&formule=${formule}`)}
        />
      </div>
    </div>
  );
}
