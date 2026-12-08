import {
  ArrowRight,
  AppWindow,
  Bot,
  Brain,
  CalendarClock,
  Check,
  Code2,
  Download,
  FileText,
  Gamepad2,
  Globe,
  ImageIcon,
  Layers,
  LayoutTemplate,
  Mail,
  MessageCircle,
  MessageSquareOff,
  Network,
  PauseCircle,
  Search,
  ShieldCheck,
  Sparkles,
  Store,
  UserCheck,
  Users,
  Wallet,
  Wand2,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";

import { brand } from "@/config/brand";
import { cn } from "@/lib/utils";

import {
  benefits,
  challenges,
  connectedApps,
  creditFacts,
  earningsDisclaimer,
  globalPoolPercent,
  globalPoolPlanPrice,
  marketplaceTemplates,
  minimumRecharge,
  orbitLevels,
  orbitTotalPercent,
  pillars,
  plans,
  presentationPdfFileName,
  presentationPdfPath,
  projectFlow,
  projectKinds,
  slides,
  steps,
  vegaSkills,
  whatsappFeatures,
  type Slide,
  type SlideId,
} from "./content";
import styles from "./presentation.module.css";
import { VegaRound } from "./vega-round";

export type DeckMode = "web" | "print";

export const siteHost = "lyyra.vercel.app";

/** Props para un elemento que aparece con el scroll (escalonado por índice). */
function reveal(index: number, extra?: string) {
  return {
    className: cn(styles.reveal, extra),
    style: { "--i": index } as CSSProperties,
  };
}

function Kicker({ slide, index }: { slide: Slide; index: number }) {
  return (
    <p {...reveal(0, styles.kicker)}>
      <span className={styles.kickerNumber}>{String(index + 1).padStart(2, "0")}</span>
      <span className={styles.kickerLine} aria-hidden />
      {slide.kicker}
    </p>
  );
}

function Copy({ slide, index, children, heading = "h2" }: { slide: Slide; index: number; children?: ReactNode; heading?: "h1" | "h2" }) {
  const Heading = heading;
  return (
    <div className={styles.copy}>
      <Kicker slide={slide} index={index} />
      <Heading {...reveal(1, styles.title)}>{slide.title}</Heading>
      <p {...reveal(2, styles.lead)}>{slide.lead}</p>
      {children}
    </div>
  );
}

function IconBadge({ icon: Icon, tone = "violet" }: { icon: LucideIcon; tone?: "violet" | "cyan" }) {
  return (
    <span className={cn(styles.iconBadge, tone === "cyan" ? styles.iconCyan : null)} aria-hidden>
      <Icon size={20} strokeWidth={1.9} />
    </span>
  );
}

function PrimaryCta({ mode }: { mode: DeckMode }) {
  if (mode === "print") {
    return (
      <p {...reveal(3, styles.printUrl)}>
        Regístrate en <strong>{siteHost}/register</strong>
      </p>
    );
  }
  return (
    <div {...reveal(3, styles.ctaRow)}>
      <Link href={brand.links.register} className={styles.ctaPrimary}>
        Crear mi cuenta <ArrowRight size={17} aria-hidden />
      </Link>
      <a href={presentationPdfPath} download={presentationPdfFileName} className={styles.ctaGhost}>
        <Download size={17} aria-hidden /> Descargar PDF
      </a>
    </div>
  );
}

/* ---------- Diapositivas ---------- */

function Cover({ slide, index, mode }: SlideProps) {
  const chips = [
    { label: "Sitios web", icon: Globe },
    { label: "Apps", icon: AppWindow },
    { label: "Agentes", icon: Bot },
    { label: "WhatsApp", icon: MessageCircle },
  ];
  return (
    <div className={styles.split}>
      <Copy slide={slide} index={index} heading="h1">
        <PrimaryCta mode={mode} />
      </Copy>
      <div {...reveal(2, styles.coverArt)}>
        <span className={cn(styles.orbit, styles.orbitOuter)} aria-hidden />
        <span className={cn(styles.orbit, styles.orbitInner)} aria-hidden />
        <span className={styles.glow} aria-hidden />
        <VegaRound className={styles.coverVega} still={mode === "print"} />
        {chips.map((chip, chipIndex) => (
          <span key={chip.label} className={styles.floatChip} data-pos={chipIndex} style={{ "--i": chipIndex } as CSSProperties}>
            <chip.icon size={15} aria-hidden /> {chip.label}
          </span>
        ))}
      </div>
    </div>
  );
}

function Challenge({ slide, index }: SlideProps) {
  const icons = [Layers, Code2, MessageSquareOff];
  return (
    <div className={styles.split}>
      <Copy slide={slide} index={index}>
        <p {...reveal(3, styles.note)}>
          <Sparkles size={16} aria-hidden /> LYRA nace para quitar esas barreras.
        </p>
      </Copy>
      <div className={styles.stack}>
        {challenges.map((item, itemIndex) => (
          <article key={item.title} {...reveal(itemIndex + 2, styles.card)}>
            <IconBadge icon={icons[itemIndex]} tone={itemIndex === 1 ? "cyan" : "violet"} />
            <div>
              <h3 className={styles.cardTitle}>{item.title}</h3>
              <p className={styles.cardText}>{item.text}</p>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}

function WhatIsLyra({ slide, index }: SlideProps) {
  const icons = [Wand2, Bot, Users];
  return (
    <div className={styles.split}>
      <Copy slide={slide} index={index} />
      <div className={styles.stack}>
        {pillars.map((pillar, pillarIndex) => (
          <article key={pillar.title} {...reveal(pillarIndex + 2, cn(styles.card, styles.pillar))}>
            <IconBadge icon={icons[pillarIndex]} tone={pillarIndex === 1 ? "cyan" : "violet"} />
            <div>
              <h3 className={styles.cardTitle}>{pillar.title}</h3>
              <p className={styles.cardText}>{pillar.text}</p>
              <div className={styles.tagRow}>
                {pillar.tags.map((tag) => (
                  <span key={tag} className={styles.tag}>{tag}</span>
                ))}
              </div>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}

function MeetVega({ slide, index, mode }: SlideProps) {
  const icons = [Brain, CalendarClock, Mail, FileText, ImageIcon, Search];
  return (
    <div className={styles.split}>
      <Copy slide={slide} index={index}>
        <div {...reveal(3)}>
          <p className={styles.smallLabel}>Apps que puedes conectar</p>
          <div className={styles.chipCloud}>
            {connectedApps.map((app) => (
              <span key={app} className={styles.appChip}>{app}</span>
            ))}
          </div>
        </div>
      </Copy>
      <div className={styles.vegaPanel}>
        <div {...reveal(2, styles.vegaHeader)}>
          <VegaRound className={styles.vegaSmall} still={mode === "print"} />
          <div>
            <p className={styles.vegaName}>Vega</p>
            <p className={styles.vegaStatus}><span className={styles.liveDot} aria-hidden /> Lista para ayudarte</p>
          </div>
        </div>
        <div className={styles.skillGrid}>
          {vegaSkills.map((skill, skillIndex) => {
            const Icon = icons[skillIndex];
            return (
              <article key={skill.title} {...reveal(skillIndex + 3, styles.skill)}>
                <Icon size={18} aria-hidden className={styles.skillIcon} />
                <h3 className={styles.skillTitle}>{skill.title}</h3>
                <p className={styles.skillText}>{skill.text}</p>
              </article>
            );
          })}
        </div>
        <p {...reveal(9, styles.confirmNote)}>
          <ShieldCheck size={16} aria-hidden /> Tú confirmas antes de cada envío o publicación.
        </p>
      </div>
    </div>
  );
}

function Projects({ slide, index }: SlideProps) {
  const icons = [Globe, AppWindow, Gamepad2];
  return (
    <div className={styles.split}>
      <Copy slide={slide} index={index}>
        <ul className={styles.kindList}>
          {projectKinds.map((kind, kindIndex) => {
            const Icon = icons[kindIndex];
            return (
              <li key={kind.title} {...reveal(kindIndex + 3, styles.kindItem)}>
                <Icon size={18} aria-hidden className={styles.kindIcon} />
                <span><strong>{kind.title}.</strong> {kind.text}</span>
              </li>
            );
          })}
        </ul>
      </Copy>
      <div {...reveal(2, styles.window)}>
        <div className={styles.windowBar} aria-hidden>
          <span /><span /><span />
          <p>Proyectos · Vega</p>
        </div>
        <div className={styles.windowBody}>
          <p className={styles.promptBubble}>“Quiero un sitio para mi cafetería con menú, horarios y ubicación.”</p>
          <ol className={styles.flow} aria-label="Flujo de un proyecto">
            {projectFlow.map((step, stepIndex) => (
              <li key={step} className={styles.flowStep} style={{ "--i": stepIndex } as CSSProperties}>
                <span className={styles.flowDot} aria-hidden>{stepIndex + 1}</span>
                {step}
              </li>
            ))}
          </ol>
          <div className={styles.preview} aria-hidden>
            <div className={styles.previewHero}>
              <span className={styles.skelTitle} />
              <span className={styles.skelLine} />
              <span className={styles.skelButton} />
            </div>
            <div className={styles.previewCards}>
              <span /><span /><span />
            </div>
          </div>
          <p className={styles.illustrative}>Ejemplo ilustrativo</p>
        </div>
      </div>
    </div>
  );
}

function Marketplace({ slide, index }: SlideProps) {
  const icons = [Globe, AppWindow, Bot, Gamepad2];
  return (
    <div className={styles.split}>
      <Copy slide={slide} index={index}>
        <p {...reveal(3, styles.note)}>
          <Store size={16} aria-hidden /> Elige · Copia · Personaliza con Vega
        </p>
      </Copy>
      <div className={styles.templateGrid}>
        {marketplaceTemplates.map((template, templateIndex) => {
          const Icon = icons[templateIndex];
          return (
            <article key={template.title} {...reveal(templateIndex + 2, styles.template)}>
              <div className={styles.templateThumb} data-tone={templateIndex} aria-hidden>
                <Icon size={30} strokeWidth={1.6} />
              </div>
              <div className={styles.templateMeta}>
                <span className={styles.tag}>{template.kind}</span>
                <h3 className={styles.cardTitle}>{template.title}</h3>
                <p className={styles.templateAction}><LayoutTemplate size={14} aria-hidden /> Usar plantilla</p>
              </div>
            </article>
          );
        })}
        <p className={cn(styles.illustrative, styles.gridNote)}>Plantillas de ejemplo</p>
      </div>
    </div>
  );
}

function WhatsApp({ slide, index }: SlideProps) {
  const icons = [MessageCircle, UserCheck, PauseCircle, MessageSquareOff];
  return (
    <div className={styles.split}>
      <Copy slide={slide} index={index}>
        <ul className={styles.featureList}>
          {whatsappFeatures.map((feature, featureIndex) => {
            const Icon = icons[featureIndex];
            return (
              <li key={feature.title} {...reveal(featureIndex + 3, styles.featureItem)}>
                <Icon size={18} aria-hidden className={styles.kindIcon} />
                <span><strong>{feature.title}.</strong> {feature.text}</span>
              </li>
            );
          })}
        </ul>
      </Copy>
      <div {...reveal(2, styles.phone)}>
        <div className={styles.phoneTop}>
          <span className={styles.phoneAvatar} aria-hidden>C</span>
          <div>
            <p className={styles.phoneName}>Cliente</p>
            <p className={styles.phoneSub}>WhatsApp Business</p>
          </div>
        </div>
        <div className={styles.chat}>
          <p className={cn(styles.bubble, styles.bubbleIn)}>Hola, ¿abren el sábado?</p>
          <p className={cn(styles.bubble, styles.bubbleOut)}>¡Hola! Sí, el sábado abrimos de 10 a 14 h. ¿Quieres que te aparte un lugar?</p>
          <p className={cn(styles.bubble, styles.bubbleIn)}>Sí, para dos personas, por favor.</p>
          <p className={styles.typing} aria-hidden><span /><span /><span /></p>
        </div>
        <p className={styles.illustrative}>Ejemplo ilustrativo · Vega responde según tus reglas</p>
      </div>
    </div>
  );
}

function Steps({ slide, index }: SlideProps) {
  return (
    <div className={styles.wide}>
      <Copy slide={slide} index={index} />
      <ol className={styles.timeline}>
        {steps.map((step, stepIndex) => (
          <li key={step.title} {...reveal(stepIndex + 3, styles.timelineItem)}>
            <span className={styles.timelineNumber}>{stepIndex + 1}</span>
            <h3 className={styles.cardTitle}>{step.title}</h3>
            <p className={styles.cardText}>{step.text}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}

function Plans({ slide, index }: SlideProps) {
  return (
    <div className={styles.wide}>
      <Copy slide={slide} index={index} />
      <div className={styles.planGrid}>
        {plans.map((plan, planIndex) => (
          <article key={plan.id} {...reveal(planIndex + 3, cn(styles.plan, plan.featured ? styles.planFeatured : null))}>
            <div className={styles.planHead}>
              <h3 className={styles.planName}>{plan.label}</h3>
              {plan.featured ? <span className={styles.planBadge}>Recomendado</span> : null}
            </div>
            <p className={styles.planPrice}>
              ${plan.price}
              <span> USD</span>
            </p>
            <ul className={styles.planList}>
              <li><Check size={15} aria-hidden /> {plan.credits.toLocaleString("es-MX")} créditos de entrada</li>
              <li><Check size={15} aria-hidden /> Bono Órbita hasta el nivel {plan.levels}</li>
              <li><Check size={15} aria-hidden /> Vega, Proyectos y todos los servicios</li>
            </ul>
          </article>
        ))}
      </div>
      <div {...reveal(6, styles.factRow)}>
        <Wallet size={17} aria-hidden />
        {creditFacts.map((fact) => (
          <span key={fact} className={styles.fact}>{fact}</span>
        ))}
      </div>
    </div>
  );
}

function Partners({ slide, index }: SlideProps) {
  const max = Math.max(...orbitLevels.map((level) => level.percent));
  return (
    <div className={styles.split}>
      <Copy slide={slide} index={index}>
        <p {...reveal(3, styles.disclaimer)}>
          <ShieldCheck size={18} aria-hidden />
          <span>{earningsDisclaimer}</span>
        </p>
      </Copy>
      <div {...reveal(2, styles.orbitPanel)}>
        <div className={styles.orbitHead}>
          <Network size={18} aria-hidden />
          <p>Bono Órbita · {orbitLevels.length} niveles · hasta {orbitTotalPercent}% en total</p>
        </div>
        <ul className={styles.levelList}>
          {orbitLevels.map((level) => (
            <li key={level.level} className={styles.levelRow}>
              <span className={styles.levelLabel}>Nivel {level.level}</span>
              <span className={styles.levelTrack} aria-hidden>
                <span className={styles.levelBar} style={{ "--w": `${(level.percent / max) * 100}%`, "--i": level.level } as CSSProperties} />
              </span>
              <span className={styles.levelValue}>{level.percent}%</span>
            </li>
          ))}
        </ul>
        <div className={styles.planLevels}>
          {plans.map((plan) => (
            <span key={plan.id} className={styles.planLevel}>
              <strong>{plan.label}</strong> niveles 1–{plan.levels}
            </span>
          ))}
        </div>
        <p className={styles.orbitFoot}>
          Porcentajes sobre el volumen elegible de compras de planes y recargas, según los Términos. Bono mundial: el {globalPoolPercent}% de las ventas del mes se reparte en partes iguales entre partners Pro (${globalPoolPlanPrice} USD) con una recarga mensual mínima de {minimumRecharge} créditos.
        </p>
      </div>
    </div>
  );
}

function Benefits({ slide, index, mode }: SlideProps) {
  return (
    <div className={styles.split}>
      <Copy slide={slide} index={index}>
        <div {...reveal(3, styles.benefitsVega)}>
          <VegaRound className={styles.vegaMedium} still={mode === "print"} />
        </div>
      </Copy>
      <ul className={styles.benefitGrid}>
        {benefits.map((benefit, benefitIndex) => (
          <li key={benefit} {...reveal(benefitIndex + 2, styles.benefit)}>
            <span className={styles.checkDot} aria-hidden><Check size={14} strokeWidth={2.6} /></span>
            {benefit}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Join({ slide, index, mode }: SlideProps) {
  return (
    <div className={styles.center}>
      <div {...reveal(0, styles.joinArt)}>
        <span className={cn(styles.orbit, styles.orbitInner)} aria-hidden />
        <span className={styles.glow} aria-hidden />
        <VegaRound className={styles.joinVega} still={mode === "print"} />
      </div>
      <Kicker slide={slide} index={index} />
      <h2 {...reveal(1, cn(styles.title, styles.joinTitle))}>{slide.title}</h2>
      <p {...reveal(2, cn(styles.lead, styles.joinLead))}>{slide.lead}</p>
      {mode === "print" ? (
        <div {...reveal(3, styles.joinPrint)}>
          <p className={styles.joinUrl}>{siteHost}/register</p>
          <p className={styles.joinSmall}>Presentación completa en {siteHost}/presentacion · Términos en {siteHost}/legal/terminos</p>
        </div>
      ) : (
        <>
          <PrimaryCta mode={mode} />
          <p {...reveal(4, styles.joinSmall)}>
            Al registrarte aceptas los <Link href="/legal/terminos">Términos y condiciones</Link>.
          </p>
        </>
      )}
    </div>
  );
}

type SlideProps = { slide: Slide; index: number; mode: DeckMode };

const views: Record<SlideId, (props: SlideProps) => ReactNode> = {
  portada: Cover,
  reto: Challenge,
  lyra: WhatIsLyra,
  vega: MeetVega,
  proyectos: Projects,
  marketplace: Marketplace,
  whatsapp: WhatsApp,
  pasos: Steps,
  planes: Plans,
  partners: Partners,
  beneficios: Benefits,
  unete: Join,
};

/** Todas las diapositivas en orden. Se usa igual en la web y en el PDF. */
export function SlideSections({ mode }: { mode: DeckMode }) {
  return (
    <>
      {slides.map((slide, index) => {
        const View = views[slide.id];
        return (
          <section
            key={slide.id}
            id={slide.id}
            data-slide={slide.id}
            data-index={index}
            aria-label={slide.nav}
            className={styles.slide}
          >
            <span className={styles.slideGlow} aria-hidden />
            <View slide={slide} index={index} mode={mode} />
            {mode === "print" ? (
              <footer className={styles.printFooter}>
                <span className={styles.printBrand}><Sparkles size={13} aria-hidden /> LYRA · {brand.slogan}</span>
                <span>{siteHost}</span>
                <span>{String(index + 1).padStart(2, "0")} / {String(slides.length).padStart(2, "0")}</span>
              </footer>
            ) : null}
          </section>
        );
      })}
    </>
  );
}
