import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { PageHeader } from "@/components/dashboard/page-header";
import { WhatsappConnect } from "@/components/whatsapp/whatsapp-connect";
import { brand } from "@/config/brand";
import { getCurrentUser } from "@/lib/auth/profile";
import { canUseVega } from "@/lib/vega/access";
import { whatsappEncryptionReady } from "@/lib/whatsapp/crypto";
import { lyraWebhookUrl, manualConnectionStatus } from "@/lib/whatsapp/manual-connection";
import { getReplySettings } from "@/lib/whatsapp/reply-settings";

export const metadata: Metadata = {
  title: "WhatsApp Business",
};

export default async function WhatsappPage() {
  const user = await getCurrentUser();
  if (!user) redirect(brand.links.login);

  const allowed = canUseVega(user);
  const store = await headers();
  const host = store.get("x-forwarded-host") ?? store.get("host");
  const proto = store.get("x-forwarded-proto") ?? "https";
  const webhookUrl = lyraWebhookUrl(host ? `${proto}://${host}` : null);
  const status = allowed ? await manualConnectionStatus(user.id) : null;
  const replySettings = status?.connected ? await getReplySettings(user.id) : null;

  return (
    <div className="mx-auto w-full max-w-4xl">
      <PageHeader
        eyebrow="Super agente"
        title="Tu WhatsApp Business"
        description="Conecta tu propio número de WhatsApp Business (API de la nube de Meta) para que Vega envíe y reciba mensajes desde él."
      />
      {!allowed || !status ? (
        <p className="rounded-2xl border border-[#E7E2DA] bg-white p-6 text-sm text-[#5C5854] dark:border-white/12 dark:bg-[#14121C] dark:text-[#9B96AC]">
          Conectar tu WhatsApp Business está incluido en cualquier membresía activa.
        </p>
      ) : (
        <WhatsappConnect initialStatus={status} initialReplySettings={replySettings} webhookUrl={webhookUrl} encryptionReady={whatsappEncryptionReady()} />
      )}
    </div>
  );
}
