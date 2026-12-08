/**
 * Contenido de la Presentación LYRA (web animada y PDF descargable).
 *
 * Reglas del copy:
 * - Español de México, claro y honesto.
 * - Sin cifras inventadas, sin usuarios ni testimonios, sin promesas de ingresos.
 * - Los números (precios, créditos, porcentajes) salen de la configuración real.
 */
import { toolkitLabels, userToolkits } from "@/lib/vega/apps";
import {
  compensationPlan,
  creditUsd,
  minimumCreditRecharge,
  promotionalRechargeBonus,
  promotionalRechargeCredits,
  signupPlans,
} from "@/config/compensation-plan";

export const presentationPdfPath = "/lyra-presentacion.pdf";
export const presentationPdfFileName = "LYRA-presentacion.pdf";

export type SlideId =
  | "portada"
  | "reto"
  | "lyra"
  | "vega"
  | "proyectos"
  | "marketplace"
  | "whatsapp"
  | "pasos"
  | "planes"
  | "partners"
  | "beneficios"
  | "unete";

export type Slide = {
  id: SlideId;
  /** Nombre corto para la navegación. */
  nav: string;
  kicker: string;
  title: string;
  lead: string;
};

export const slides: readonly Slide[] = [
  {
    id: "portada",
    nav: "Inicio",
    kicker: "Inteligencia Aumentada & Red Global",
    title: "Crea con IA. Automatiza con Vega. Crece en comunidad.",
    lead: "LYRA reúne en un solo lugar un super agente, un generador de sitios, apps y juegos, y una red de partners para llevar tus ideas al mundo real.",
  },
  {
    id: "reto",
    nav: "El reto",
    kicker: "El reto",
    title: "Las ideas sobran. Lo difícil es hacerlas realidad.",
    lead: "Emprender hoy exige estar en todos lados a la vez: crear, atender, publicar y dar seguimiento. Casi nadie tiene el tiempo ni el equipo para hacerlo todo.",
  },
  {
    id: "lyra",
    nav: "Qué es LYRA",
    kicker: "Qué es LYRA",
    title: "Un solo lugar para crear, automatizar y crecer.",
    lead: "Tus proyectos, tu asistente y tu red viven juntos. Sin saltar entre diez herramientas y sin necesidad de saber programar.",
  },
  {
    id: "vega",
    nav: "Vega",
    kicker: "Conoce a Vega",
    title: "Tu super agente, conectado a tus apps.",
    lead: "Vega organiza, redacta, investiga y da seguimiento por ti. Recuerda lo importante, trabaja con rutinas programadas y siempre te pide confirmación antes de enviar o publicar.",
  },
  {
    id: "proyectos",
    nav: "Proyectos",
    kicker: "Proyectos",
    title: "Describe tu idea. Vega la construye.",
    lead: "Pide un sitio web, una app o un juego en tus propias palabras. Revisa la vista previa, pide cambios en lenguaje natural, descarga el código o publícalo en una dirección pública para compartir.",
  },
  {
    id: "marketplace",
    nav: "Marketplace",
    kicker: "Marketplace",
    title: "No empieces desde cero.",
    lead: "Plantillas de sitios web, apps, agentes y juegos listas para usar. Elige una, cópiala a tus Proyectos y personalízala con Vega. También puedes publicar las tuyas.",
  },
  {
    id: "whatsapp",
    nav: "WhatsApp",
    kicker: "WhatsApp Business",
    title: "Atiende a tus clientes donde ya están.",
    lead: "Conecta tu propio número de WhatsApp Business y deja que Vega responda a los contactos que tú elijas. Tú mantienes el control en todo momento.",
  },
  {
    id: "pasos",
    nav: "Cómo funciona",
    kicker: "Cómo funciona",
    title: "De la idea al resultado en cinco pasos.",
    lead: "Empiezas pequeño, pruebas con personas reales y mejoras con Vega a tu lado.",
  },
  {
    id: "planes",
    nav: "Planes",
    kicker: "Planes y créditos",
    title: "Elige cómo empezar. Paga solo lo que usas.",
    lead: "Todos los planes incluyen los mismos servicios. Cambian los créditos de entrada y hasta qué nivel participas en el Bono Órbita.",
  },
  {
    id: "partners",
    nav: "Partners",
    kicker: "Partners · Bono Órbita",
    title: "Recomienda lo que usas. Acompaña a tu red.",
    lead: "Cada partner tiene un enlace personal. Cuando las personas que invitas compran un plan o recargan créditos, se calculan bonos con reglas claras y públicas.",
  },
  {
    id: "beneficios",
    nav: "Qué obtienes",
    kicker: "Qué obtienes",
    title: "Todo lo que necesitas para empezar hoy.",
    lead: "Herramientas profesionales de IA, un agente que trabaja contigo y una comunidad que comparte lo que aprende.",
  },
  {
    id: "unete",
    nav: "Únete",
    kicker: "Tu siguiente paso",
    title: "Sé parte de LYRA.",
    lead: "Crea tu cuenta, elige tu plan y dile a Vega qué quieres construir. Empieza con una idea; nosotros ponemos las herramientas.",
  },
];

export const challenges = [
  { title: "Demasiadas herramientas", text: "Una app para diseñar, otra para escribir, otra para agendar y otra para cobrar." },
  { title: "Saber programar", text: "Un sitio o una app parecen fuera de alcance sin un equipo técnico." },
  { title: "Seguimiento que se pierde", text: "Mensajes sin responder y clientes que se enfrían por falta de tiempo." },
] as const;

export const pillars = [
  { title: "Crear", text: "Proyectos y Marketplace: sitios web, apps, juegos y agentes con IA.", tags: ["Proyectos", "Marketplace", "Imágenes"] },
  { title: "Automatizar", text: "Vega, tus apps conectadas, rutinas y WhatsApp Business.", tags: ["Vega", "Rutinas", "WhatsApp"] },
  { title: "Crecer", text: "Partners, tu enlace personal y una comunidad que se acompaña.", tags: ["Partners", "Red", "Bonos"] },
] as const;

export const vegaSkills = [
  { title: "Memoria", text: "Recuerda tus datos, tu negocio y tus preferencias." },
  { title: "Rutinas", text: "Tareas programadas que se repiten solas." },
  { title: "Correo y agenda", text: "Lee correos, prepara respuestas y eventos." },
  { title: "Archivos", text: "Busca en Drive, llena hojas y crea documentos." },
  { title: "Imágenes", text: "Genera imágenes para tus redes y proyectos." },
  { title: "Web", text: "Investiga en internet y te resume lo importante." },
] as const;

/** Apps que Vega puede usar cuando las conectas (fuente: src/lib/vega/apps.ts). */
export const connectedApps: readonly string[] = userToolkits.map((toolkit) => toolkitLabels[toolkit]);

export const projectKinds = [
  { title: "Sitios web", text: "Landing pages, portafolios y sitios para tu marca." },
  { title: "Apps", text: "Herramientas para tu negocio, con datos en línea si los necesitas." },
  { title: "Juegos", text: "Juegos para tu audiencia, con ranking en línea opcional." },
] as const;

export const projectFlow = ["Describe", "Vega construye", "Vista previa", "Ajusta", "Publica"] as const;

export const marketplaceTemplates = [
  { kind: "Sitio web", title: "Estudio creativo" },
  { kind: "App", title: "Agenda de citas" },
  { kind: "Agente", title: "Atención a clientes" },
  { kind: "Juego", title: "Trivia de marca" },
] as const;

export const whatsappFeatures = [
  { title: "Tu propio número", text: "Conectas tu WhatsApp Business (API de la nube de Meta)." },
  { title: "Tú eliges a quién", text: "Vega solo responde a los contactos que autorices." },
  { title: "Pausa automática", text: "Si respondes a mano, Vega se hace a un lado en ese chat." },
  { title: "Lista de no molestar", text: "Quien pida no recibir mensajes, no los vuelve a recibir." },
] as const;

export const steps = [
  { title: "Crea tu cuenta", text: "Regístrate y elige el plan que va contigo." },
  { title: "Conecta tus apps", text: "Gmail, Calendar, Drive, WhatsApp y más, cuando quieras." },
  { title: "Habla con Vega", text: "Cuéntale tu idea o tu tarea en tus palabras." },
  { title: "Crea y publica", text: "Construye tu proyecto, revísalo y compártelo." },
  { title: "Recarga según uses", text: `Créditos desde ${minimumCreditRecharge}, sin compra mensual fija.` },
] as const;

export const plans = signupPlans.map((plan) => ({
  id: plan.id,
  label: plan.label,
  price: plan.price,
  credits: plan.credits,
  levels: plan.levels,
  featured: plan.id === "PRO",
}));

export const creditFacts = [
  `1 crédito = ${creditUsd} USD`,
  `Recarga desde ${minimumCreditRecharge} créditos`,
  `Compra ${promotionalRechargeCredits} y recibe ${promotionalRechargeCredits + promotionalRechargeBonus}`,
] as const;

/** Porcentajes por nivel del Bono Órbita (fuente: compensationPlan.unilevel). */
export const orbitLevels = compensationPlan.unilevel.map((rate, index) => ({
  level: index + 1,
  percent: Math.round(rate * 100),
}));

export const orbitTotalPercent = Math.round(compensationPlan.unilevel.reduce((sum, rate) => sum + rate, 0) * 100);
export const globalPoolPercent = Math.round(compensationPlan.globalPoolRate * 100);
export const globalPoolPlanPrice = compensationPlan.globalPoolPrice;
export const minimumRecharge = minimumCreditRecharge;

export const earningsDisclaimer =
  "LYRA no garantiza ingresos. Los bonos dependen de compras reales de planes y créditos, de tu plan, de tu actividad y del cierre mensual. Consulta los Términos y condiciones.";

export const benefits = [
  "Vega, tu super agente, con memoria y rutinas",
  "Generador de sitios web, apps y juegos",
  "Marketplace de plantillas listas para usar",
  "Generación de imágenes con IA",
  `${connectedApps.length} apps conectables, incluido WhatsApp Business`,
  "Publicación en una dirección pública para compartir",
  "Créditos flexibles, sin compra mensual fija",
  "Enlace personal de partner y Bono Órbita",
] as const;
