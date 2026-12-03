"use client";

import { CheckCircle2, Link2, PlugZap, RefreshCw, Unplug } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { connectWhatsappManually, disconnectWhatsappConnection, testWhatsappConnection } from "@/app/dashboard/whatsapp/actions";
import { ReplyRules } from "@/components/whatsapp/reply-rules";
import type { ConnectionStatusView } from "@/lib/whatsapp/manual-connection";
import type { ReplySettingsView } from "@/lib/whatsapp/reply-settings";

const card =
  "rounded-2xl border border-[#E7E2DA] bg-white p-6 dark:border-white/12 dark:bg-[#14121C]";
const input =
  "w-full min-w-0 rounded-lg border border-[#E7E2DA] bg-white px-3 py-2 font-mono text-sm text-[#1E1E24] outline-none focus:border-[#7C3AED] dark:border-white/12 dark:bg-[#181625] dark:text-[#F2F0F7]";
const muted = "text-sm leading-6 text-[#5C5854] dark:text-[#9B96AC]";

function when(value: string | null) {
  if (!value) return "—";
  return new Date(value).toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" });
}

export function WhatsappConnect({
  initialStatus,
  initialReplySettings,
  webhookUrl,
  encryptionReady,
}: {
  initialStatus: ConnectionStatusView;
  initialReplySettings: ReplySettingsView | null;
  webhookUrl: string | null;
  encryptionReady: boolean;
}) {
  const [status, setStatus] = useState(initialStatus);
  const [phoneNumberId, setPhoneNumberId] = useState("");
  const [wabaId, setWabaId] = useState("");
  const [accessToken, setAccessToken] = useState("");
  const [appSecret, setAppSecret] = useState("");
  const [warning, setWarning] = useState<string | null>(null);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [pending, startTransition] = useTransition();

  function connect() {
    startTransition(async () => {
      const result = await connectWhatsappManually({ phoneNumberId, wabaId, accessToken, appSecret });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setAccessToken("");
      setAppSecret("");
      setStatus(result.status);
      setWarning(result.warning);
      toast.success("Número conectado");
    });
  }

  function test() {
    startTransition(async () => {
      const result = await testWhatsappConnection();
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setStatus(result.status);
      toast.success("Meta respondió bien: la conexión funciona");
    });
  }

  function disconnect() {
    startTransition(async () => {
      const result = await disconnectWhatsappConnection();
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setStatus(result.status);
      setWarning(null);
      setConfirmDisconnect(false);
      toast.success("Número desconectado");
    });
  }

  const ready = phoneNumberId.trim() && wabaId.trim() && accessToken.trim();
  const webhookPending = status.connected && (!status.webhookSubscribedAt || !status.webhookOverride);

  return (
    <div className="space-y-6">
      {!encryptionReady ? (
        <p className="rounded-xl bg-[#FFF4E0] px-4 py-3 text-sm text-[#B54708]">
          LYRA todavía no tiene configurada la clave para cifrar tokens de WhatsApp. Hasta que el administrador la configure,
          no se pueden guardar conexiones.
        </p>
      ) : null}

      {status.connected ? (
        <section className={card}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-medium tracking-[0.22em] text-[#7C3AED] uppercase">Conectado</p>
              <h2 className="mt-2 text-lg font-bold tracking-tight text-[#1E1E24] dark:text-[#F2F0F7]">
                {status.phone ?? "Número de WhatsApp Business"}
              </h2>
              {status.verifiedName ? <p className={muted}>Nombre visible: {status.verifiedName}</p> : null}
            </div>
            {status.lastError || status.needsReconnect ? (
              <span className="rounded-full bg-[#FFF4E0] px-3 py-1 text-xs font-medium text-[#B54708]">Revisar</span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#E8F7EE] px-3 py-1 text-xs font-medium text-[#067647]">
                <CheckCircle2 className="size-3.5" /> Activo
              </span>
            )}
          </div>
          <dl className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-[#8A8680]">phone_number_id</dt>
              <dd className="font-mono text-[#1E1E24] dark:text-[#F2F0F7]">{status.phoneNumberId}</dd>
            </div>
            <div>
              <dt className="text-[#8A8680]">waba_id</dt>
              <dd className="font-mono text-[#1E1E24] dark:text-[#F2F0F7]">{status.wabaId}</dd>
            </div>
            <div>
              <dt className="text-[#8A8680]">Forma de conexión</dt>
              <dd className="text-[#1E1E24] dark:text-[#F2F0F7]">
                {status.method === "manual" ? `Manual (${status.usesOwnApp ? "tu propia app de Meta" : "app de LYRA"})` : "Inicio de sesión con Meta"}
              </dd>
            </div>
            <div>
              <dt className="text-[#8A8680]">Token</dt>
              <dd className="text-[#1E1E24] dark:text-[#F2F0F7]">Guardado cifrado · no se muestra</dd>
            </div>
            <div>
              <dt className="text-[#8A8680]">Última prueba con Meta</dt>
              <dd className="text-[#1E1E24] dark:text-[#F2F0F7]">{when(status.lastVerifiedAt)}</dd>
            </div>
            <div>
              <dt className="text-[#8A8680]">Último mensaje recibido</dt>
              <dd className="text-[#1E1E24] dark:text-[#F2F0F7]">{when(status.lastWebhookAt)}</dd>
            </div>
          </dl>
          {status.lastError ? <p className="mt-4 rounded-xl bg-[#FEF3F2] px-4 py-3 text-sm text-[#B42318]">{status.lastError}</p> : null}
          {warning ? <p className="mt-4 rounded-xl bg-[#FFF4E0] px-4 py-3 text-sm text-[#B54708]">{warning}</p> : null}
          <div className="mt-5 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={pending}
              onClick={test}
              className="inline-flex items-center gap-2 rounded-lg bg-[#7C3AED] px-4 py-2 text-sm font-medium text-white hover:bg-[#6D28D9] disabled:opacity-50"
            >
              <RefreshCw className="size-4" /> {pending ? "Probando…" : "Probar conexión"}
            </button>
            {confirmDisconnect ? (
              <>
                <button
                  type="button"
                  disabled={pending}
                  onClick={disconnect}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#B42318] px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
                >
                  <Unplug className="size-4" /> Sí, desconectar y borrar conversaciones
                </button>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => setConfirmDisconnect(false)}
                  className="rounded-lg border border-[#E7E2DA] bg-white px-3 py-2 text-sm font-medium text-[#5C5854] dark:border-white/12 dark:bg-[#181625] dark:text-[#9B96AC]"
                >
                  Cancelar
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={pending}
                onClick={() => setConfirmDisconnect(true)}
                className="inline-flex items-center gap-2 rounded-lg border border-[#E7E2DA] bg-white px-3 py-2 text-sm font-medium text-[#5C5854] disabled:opacity-50 dark:border-white/12 dark:bg-[#181625] dark:text-[#9B96AC]"
              >
                <Unplug className="size-4" /> Desconectar
              </button>
            )}
          </div>
          {confirmDisconnect ? (
            <p className={`mt-3 ${muted}`}>
              Al desconectar, LYRA borra el token y las conversaciones de este número guardadas en LYRA. Tu número y tus chats en
              WhatsApp no cambian. LYRA no quita la suscripción de tu app en Meta; si ya no la usarás, quítala en tu app de Meta.
            </p>
          ) : null}
        </section>
      ) : (
        <section className={card}>
          <p className="text-[11px] font-medium tracking-[0.22em] text-[#7C3AED] uppercase">Conexión manual</p>
          <h2 className="mt-2 text-lg font-bold tracking-tight text-[#1E1E24] dark:text-[#F2F0F7]">Conecta tu número</h2>
          <p className={`mt-2 max-w-2xl ${muted}`}>
            Pega los datos de tu número desde tu app de Meta for Developers (WhatsApp → Configuración de la API). LYRA los
            comprueba con Meta antes de guardarlos. El token se guarda cifrado y nunca se vuelve a mostrar.
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-sm text-[#5C5854] dark:text-[#9B96AC]">
              <span>Identificador del número (phone_number_id)</span>
              <input value={phoneNumberId} onChange={(e) => setPhoneNumberId(e.target.value)} inputMode="numeric" autoComplete="off" spellCheck={false} className={input} />
            </label>
            <label className="space-y-1 text-sm text-[#5C5854] dark:text-[#9B96AC]">
              <span>Identificador de la cuenta de WhatsApp Business (waba_id)</span>
              <input value={wabaId} onChange={(e) => setWabaId(e.target.value)} inputMode="numeric" autoComplete="off" spellCheck={false} className={input} />
            </label>
            <label className="space-y-1 text-sm text-[#5C5854] sm:col-span-2 dark:text-[#9B96AC]">
              <span>Token de acceso permanente (usuario del sistema)</span>
              <input type="password" value={accessToken} onChange={(e) => setAccessToken(e.target.value)} autoComplete="off" spellCheck={false} className={input} />
            </label>
            <label className="space-y-1 text-sm text-[#5C5854] sm:col-span-2 dark:text-[#9B96AC]">
              <span>App Secret de tu app de Meta (obligatorio si el token es de tu propia app)</span>
              <input type="password" value={appSecret} onChange={(e) => setAppSecret(e.target.value)} autoComplete="off" spellCheck={false} className={input} />
            </label>
          </div>
          <button
            type="button"
            disabled={pending || !ready || !encryptionReady}
            onClick={connect}
            className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#7C3AED] px-4 py-2 text-sm font-medium text-white hover:bg-[#6D28D9] disabled:opacity-50"
          >
            <PlugZap className="size-4" /> {pending ? "Comprobando con Meta…" : "Comprobar y conectar"}
          </button>
        </section>
      )}

      {status.connected ? <ReplyRules initial={initialReplySettings} /> : null}

      {status.connected && webhookPending ? (
        <section className={card}>
          <p className="text-[11px] font-medium tracking-[0.22em] text-[#7C3AED] uppercase">Recibir mensajes</p>
          <h2 className="mt-2 text-lg font-bold tracking-tight text-[#1E1E24] dark:text-[#F2F0F7]">Configura el webhook en tu app de Meta</h2>
          <p className={`mt-2 ${muted}`}>
            {status.webhookSubscribedAt
              ? "Tu app ya está suscrita a tu cuenta de WhatsApp, pero Meta no aceptó mandar los mensajes directo a LYRA."
              : "Meta no aceptó suscribir tu app automáticamente."}{" "}
            Para que Vega reciba mensajes, en tu app de Meta ve a WhatsApp → Configuración → Webhook y escribe:
          </p>
          <dl className="mt-3 space-y-2 text-sm">
            <div>
              <dt className="text-[#8A8680]">URL de devolución de llamada</dt>
              <dd className="font-mono break-all text-[#1E1E24] dark:text-[#F2F0F7]">{webhookUrl ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-[#8A8680]">Token de verificación (lo generó LYRA; no es tu token de Meta)</dt>
              <dd className="font-mono break-all text-[#1E1E24] dark:text-[#F2F0F7]">{status.webhookVerifyToken ?? "—"}</dd>
            </div>
          </dl>
          <p className={`mt-3 ${muted}`}>Después suscribe el campo «messages» y vuelve a conectar aquí para que LYRA reintente la suscripción.</p>
        </section>
      ) : null}

      <section className={card}>
        <p className="text-[11px] font-medium tracking-[0.22em] text-[#7C3AED] uppercase">Antes de conectar</p>
        <h2 className="mt-2 flex items-center gap-2 text-lg font-bold tracking-tight text-[#1E1E24] dark:text-[#F2F0F7]">
          <Link2 className="size-4" /> Lo que necesitas en Meta
        </h2>
        <ol className={`mt-3 list-decimal space-y-1 pl-5 ${muted}`}>
          <li>Una cuenta en Meta Business y una app de tipo «Negocios» en developers.facebook.com con el producto WhatsApp.</li>
          <li>Tu número agregado y verificado en esa cuenta de WhatsApp Business (Meta te guía para registrarlo).</li>
          <li>
            Un usuario del sistema (Configuración del negocio → Usuarios del sistema) con acceso a tu app y a tu cuenta de WhatsApp, y un
            token sin vencimiento con los permisos <span className="font-mono">whatsapp_business_messaging</span> y{" "}
            <span className="font-mono">whatsapp_business_management</span>.
          </li>
          <li>El App Secret de tu app (Configuración de la app → Básica), para que LYRA compruebe que los mensajes vienen de Meta.</li>
        </ol>
        <h3 className="mt-5 text-sm font-semibold text-[#1E1E24] dark:text-[#F2F0F7]">Límites que pone Meta</h3>
        <ul className={`mt-2 list-disc space-y-1 pl-5 ${muted}`}>
          <li>
            Si tu negocio aún no está verificado en Meta, Meta limita cuántas conversaciones nuevas puedes iniciar y cuántos números
            puedes registrar. Los límites exactos de tu cuenta los ves en WhatsApp Manager; LYRA no puede cambiarlos.
          </li>
          <li>
            Solo puedes mandar texto libre a un contacto durante las 24 horas siguientes a su último mensaje. Fuera de esa ventana, solo
            plantillas aprobadas por Meta; LYRA te avisará si intentas otra cosa.
          </li>
          <li>Meta cobra los mensajes según su tarifa vigente directamente a tu cuenta de WhatsApp Business.</li>
        </ul>
      </section>
    </div>
  );
}
