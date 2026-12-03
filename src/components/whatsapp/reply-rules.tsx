"use client";

import { Bot, PauseCircle, PlayCircle, Plus, Trash2, UserCheck } from "lucide-react";
import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";

import {
  addReplyRuleContact,
  loadReplySettings,
  removeReplyRuleContact,
  saveHandoffHours,
  saveReplyMode,
  saveVegaPaused,
} from "@/app/dashboard/whatsapp/actions";
import { HANDOFF_OPTIONS, type ReplyMode } from "@/lib/whatsapp/reply-rules";
import type { ReplySettingsView } from "@/lib/whatsapp/reply-settings";

const card = "rounded-2xl border border-[#E7E2DA] bg-white p-6 dark:border-white/12 dark:bg-[#14121C]";
const input =
  "w-full min-w-0 rounded-lg border border-[#E7E2DA] bg-white px-3 py-2 text-sm text-[#1E1E24] outline-none focus:border-[#7C3AED] dark:border-white/12 dark:bg-[#181625] dark:text-[#F2F0F7]";
const muted = "text-sm leading-6 text-[#5C5854] dark:text-[#9B96AC]";
const heading = "text-[#1E1E24] dark:text-[#F2F0F7]";

const MODES: { value: ReplyMode; title: string; help: string }[] = [
  {
    value: "ALLOWLIST",
    title: "Solo a los contactos que yo elija",
    help: "Vega responde únicamente a los números de tu lista. Lo más seguro si usas este número también para tu familia y amigos.",
  },
  {
    value: "BLOCKLIST",
    title: "A todos, menos a los que yo elija",
    help: "Vega responde a cualquiera que te escriba, excepto a los números de tu lista.",
  },
  {
    value: "ALL",
    title: "A todos",
    help: "Vega responde a cualquiera que te escriba (menos a quien pidió no recibir mensajes). Si el número es personal, también contestará a tu familia y amigos.",
  },
];

function when(value: string | null) {
  if (!value) return null;
  return new Date(value).toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" });
}

export function ReplyRules({ initial }: { initial: ReplySettingsView | null }) {
  const [settings, setSettings] = useState<ReplySettingsView | null>(initial);
  const [phone, setPhone] = useState("");
  const [label, setLabel] = useState("");
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (settings) return;
    let alive = true;
    void loadReplySettings().then((result) => {
      if (alive && result.ok) setSettings(result.settings);
    });
    return () => {
      alive = false;
    };
  }, [settings]);

  type Outcome = Awaited<ReturnType<typeof saveReplyMode>>;
  function run(action: () => Promise<Outcome>, success?: string, onOk?: () => void) {
    startTransition(async () => {
      const result = await action();
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setSettings(result.settings);
      onOk?.();
      if (success) toast.success(success);
    });
  }

  if (!settings) {
    return (
      <section className={card}>
        <p className={muted}>Cargando las reglas de respuesta…</p>
      </section>
    );
  }

  const listMode = settings.replyMode !== "ALL";
  const emptyAllowlist = settings.replyMode === "ALLOWLIST" && settings.contacts.length === 0;
  const echoAt = when(settings.lastOwnerMessageAt);

  return (
    <section className={card}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-medium tracking-[0.22em] text-[#7C3AED] uppercase">Respuestas automáticas</p>
          <h2 className={`mt-2 flex items-center gap-2 text-lg font-bold tracking-tight ${heading}`}>
            <Bot className="size-4" /> ¿A quién le responde Vega?
          </h2>
        </div>
        <button
          type="button"
          disabled={pending}
          onClick={() => run(() => saveVegaPaused(!settings.paused), settings.paused ? "Vega vuelve a responder" : "Vega en pausa")}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium disabled:opacity-50 ${
            settings.paused ? "bg-[#FFF4E0] text-[#B54708]" : "bg-[#E8F7EE] text-[#067647]"
          }`}
        >
          {settings.paused ? <PlayCircle className="size-4" /> : <PauseCircle className="size-4" />}
          {settings.paused ? "Vega pausada · reanudar" : "Vega activa · pausar"}
        </button>
      </div>

      <p className={`mt-2 max-w-2xl ${muted}`}>
        {settings.paused
          ? "Vega está en pausa: LYRA sigue guardando los mensajes que llegan, pero Vega no contesta a nadie."
          : "Aquí decides con quién puede hablar Vega por su cuenta. Tus propios mensajes a Vega, desde tu número personal, siempre se contestan."}
      </p>

      {emptyAllowlist ? (
        <p className="mt-4 rounded-xl bg-[#FFF4E0] px-4 py-3 text-sm text-[#B54708]">
          Vega todavía no le responde a nadie: tu lista está vacía. Agrega los contactos a los que quieres que conteste, o cambia el modo.
        </p>
      ) : null}

      <fieldset className="mt-4 space-y-2" disabled={pending}>
        <legend className="sr-only">Modo de respuesta</legend>
        {MODES.map((mode) => (
          <label
            key={mode.value}
            className={`flex cursor-pointer gap-3 rounded-xl border p-3 text-sm ${
              settings.replyMode === mode.value
                ? "border-[#7C3AED] bg-[#F5F3FF] dark:bg-[#181625]"
                : "border-[#E7E2DA] dark:border-white/12"
            }`}
          >
            <input
              type="radio"
              name="reply-mode"
              className="mt-1"
              checked={settings.replyMode === mode.value}
              onChange={() => run(() => saveReplyMode(mode.value), "Modo actualizado")}
            />
            <span>
              <span className={`block font-medium ${heading}`}>{mode.title}</span>
              <span className={`block ${muted}`}>{mode.help}</span>
            </span>
          </label>
        ))}
      </fieldset>

      <div className={`mt-6 ${listMode ? "" : "opacity-60"}`}>
        <h3 className={`text-sm font-semibold ${heading}`}>
          {settings.replyMode === "BLOCKLIST" ? "Contactos a los que Vega NO responde" : "Contactos a los que Vega responde"}
        </h3>
        {!listMode ? <p className={muted}>La lista solo se usa en los modos «Solo a los contactos que yo elija» y «A todos, menos…».</p> : null}
        <form
          className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto]"
          onSubmit={(event) => {
            event.preventDefault();
            run(
              () => addReplyRuleContact({ phone, label }),
              "Contacto agregado",
              () => {
                setPhone("");
                setLabel("");
              },
            );
          }}
        >
          <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+52 771 136 4208" inputMode="tel" autoComplete="off" className={input} aria-label="Número de teléfono" />
          <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Nombre (opcional)" maxLength={60} autoComplete="off" className={input} aria-label="Nombre" />
          <button
            type="submit"
            disabled={pending || !phone.trim()}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#7C3AED] px-4 py-2 text-sm font-medium text-white hover:bg-[#6D28D9] disabled:opacity-50"
          >
            <Plus className="size-4" /> Agregar
          </button>
        </form>
        <p className={`mt-1 ${muted}`}>Incluye el código de país. Si escribes solo 10 dígitos, asumimos México (+52).</p>

        {settings.contacts.length ? (
          <ul className="mt-3 divide-y divide-[#F0ECE6] rounded-xl border border-[#E7E2DA] dark:divide-white/10 dark:border-white/12">
            {settings.contacts.map((contact) => (
              <li key={contact.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                <span className={heading}>
                  <span className="font-mono">{contact.display}</span>
                  {contact.label ? <span className="ml-2 text-[#8A8680]">{contact.label}</span> : null}
                </span>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => run(() => removeReplyRuleContact(contact.id), "Contacto quitado")}
                  className="rounded-md p-1 text-[#8A8680] hover:text-[#B42318] disabled:opacity-50"
                  aria-label={`Quitar ${contact.display}`}
                >
                  <Trash2 className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className={`mt-3 ${muted}`}>Tu lista está vacía.</p>
        )}

        {settings.recent.length ? (
          <div className="mt-4">
            <h4 className={`text-sm font-medium ${heading}`}>Han escrito a este número</h4>
            <ul className="mt-2 flex flex-wrap gap-2">
              {settings.recent.map((chat) => (
                <li key={chat.phone}>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => run(() => addReplyRuleContact({ phone: chat.phone, label: chat.name ?? "" }), "Contacto agregado")}
                    className="inline-flex items-center gap-1 rounded-full border border-[#E7E2DA] bg-white px-3 py-1 text-xs text-[#5C5854] hover:border-[#7C3AED] disabled:opacity-50 dark:border-white/12 dark:bg-[#181625] dark:text-[#9B96AC]"
                  >
                    <Plus className="size-3" /> {chat.name ? `${chat.name} · ` : ""}
                    {chat.display}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>

      <div className="mt-6 border-t border-[#F0ECE6] pt-5 dark:border-white/10">
        <h3 className={`flex items-center gap-2 text-sm font-semibold ${heading}`}>
          <UserCheck className="size-4" /> Cuando tú contestas a mano
        </h3>
        <p className={`mt-1 ${muted}`}>
          Si respondes a un contacto desde la app WhatsApp Business, Vega se queda callada en esa conversación durante:
        </p>
        <select
          value={settings.handoffHours}
          disabled={pending}
          onChange={(event) => run(() => saveHandoffHours(Number(event.target.value)), "Preferencia guardada")}
          className={`mt-2 w-full max-w-xs ${input}`}
          aria-label="Horas de silencio de Vega después de que respondes tú"
        >
          {HANDOFF_OPTIONS.map((hours) => (
            <option key={hours} value={hours}>
              {hours === 0 ? "No esperar (Vega puede responder enseguida)" : `${hours} horas`}
            </option>
          ))}
        </select>
        <p className={`mt-2 ${muted}`}>
          {echoAt ? `Última respuesta tuya detectada: ${echoAt}.` : "Todavía no hemos detectado ninguna respuesta tuya desde la app."} Esto solo funciona si Meta nos avisa de
          los mensajes que escribes en la app WhatsApp Business (el campo <span className="font-mono">smb_message_echoes</span>, disponible para
          números en modo coexistencia, y tu app de Meta debe estar suscrita a él). Si no llega ninguna, la lista de contactos es tu protección principal.
        </p>
      </div>

      <p className={`mt-5 ${muted}`}>
        LYRA guarda todos los mensajes que llegan a este número, también los de contactos a los que Vega no responde, para que los veas en tu bandeja.
        Vega no distingue a un familiar de un cliente: solo sigue esta lista.
      </p>
    </section>
  );
}
