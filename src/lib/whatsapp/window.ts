/**
 * Ventana de atención al cliente de Meta (24 horas desde el último mensaje del contacto).
 * Dentro de la ventana se puede mandar texto libre; fuera de ella, solo plantillas aprobadas.
 */
export const CUSTOMER_WINDOW_MS = 24 * 60 * 60_000;

export const WINDOW_CLOSED_ERROR =
  "Fuera de la ventana de 24 horas de Meta solo puedes enviar una plantilla aprobada. El contacto no te ha escrito en las últimas 24 horas.";

export function isCustomerWindowOpen(lastInboundAt: Date | null | undefined, at: Date = new Date()) {
  if (!lastInboundAt) return false;
  const elapsed = at.getTime() - lastInboundAt.getTime();
  return elapsed >= -60_000 && elapsed < CUSTOMER_WINDOW_MS;
}

/** `null` si el envío está permitido; si no, el motivo en español. Las plantillas siempre pasan (Meta valida su aprobación). */
export function customerWindowError(message: { text: string } | { template: string }, lastInboundAt: Date | null | undefined, at: Date = new Date()) {
  if ("template" in message) return null;
  return isCustomerWindowOpen(lastInboundAt, at) ? null : WINDOW_CLOSED_ERROR;
}
