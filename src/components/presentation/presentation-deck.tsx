"use client";

import { ArrowRight, ChevronDown, Download } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { Logo } from "@/components/brand/logo";
import { brand } from "@/config/brand";
import { cn } from "@/lib/utils";

import { presentationPdfFileName, presentationPdfPath, slides } from "./content";
import styles from "./presentation.module.css";

/**
 * Envoltura interactiva de la presentación: barra superior, progreso,
 * navegación por puntos, teclado y animaciones al hacer scroll.
 * Las diapositivas llegan como children (se renderizan en el servidor).
 */
export function PresentationDeck({ children }: { children: ReactNode }) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const progressRef = useRef<HTMLSpanElement>(null);
  const [ready, setReady] = useState(false);
  const [active, setActive] = useState(0);

  const sections = useCallback(
    () => Array.from(scrollerRef.current?.querySelectorAll<HTMLElement>("section[data-slide]") ?? []),
    [],
  );

  const goTo = useCallback(
    (index: number) => {
      const list = sections();
      const target = list[Math.max(0, Math.min(list.length - 1, index))];
      if (!target) return;
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      target.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    },
    [sections],
  );

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const list = sections();

    // Aparición al entrar en pantalla (una sola vez por diapositiva).
    const revealObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.setAttribute("data-inview", "");
            revealObserver.unobserve(entry.target);
          }
        }
      },
      { root: scroller, threshold: 0.18 },
    );

    // Diapositiva activa: la que ocupa más pantalla.
    const ratios = new Map<Element, number>();
    const activeObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) ratios.set(entry.target, entry.intersectionRatio);
        let best = 0;
        let bestRatio = -1;
        list.forEach((section, index) => {
          const ratio = ratios.get(section) ?? 0;
          if (ratio > bestRatio) {
            best = index;
            bestRatio = ratio;
          }
        });
        setActive(best);
      },
      { root: scroller, threshold: [0, 0.25, 0.5, 0.75, 1] },
    );

    list.forEach((section) => {
      revealObserver.observe(section);
      activeObserver.observe(section);
    });

    const frame = window.requestAnimationFrame(() => setReady(true));

    const onScroll = () => {
      const max = scroller.scrollHeight - scroller.clientHeight;
      const value = max > 0 ? scroller.scrollTop / max : 0;
      progressRef.current?.style.setProperty("--progress", String(value));
    };
    scroller.addEventListener("scroll", onScroll, { passive: true });
    onScroll();

    return () => {
      window.cancelAnimationFrame(frame);
      revealObserver.disconnect();
      activeObserver.disconnect();
      scroller.removeEventListener("scroll", onScroll);
    };
  }, [sections]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))) return;
      if (event.key === "ArrowRight" || event.key === "PageDown") {
        event.preventDefault();
        goTo(active + 1);
      } else if (event.key === "ArrowLeft" || event.key === "PageUp") {
        event.preventDefault();
        goTo(active - 1);
      } else if (event.key === "Home") {
        event.preventDefault();
        goTo(0);
      } else if (event.key === "End") {
        event.preventDefault();
        goTo(slides.length - 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, goTo]);

  const last = active === slides.length - 1;

  return (
    <div className={styles.deck} data-ready={ready || undefined}>
      <header className={styles.topbar}>
        <Link href={brand.links.home} className={styles.topBrand} aria-label="Ir al inicio de LYRA">
          <Logo />
          <span className={styles.topLabel}>Presentación</span>
        </Link>
        <div className={styles.topActions}>
          <a href={presentationPdfPath} download={presentationPdfFileName} className={styles.topGhost}>
            <Download size={16} aria-hidden />
            <span>Descargar PDF</span>
          </a>
          <Link href={brand.links.register} className={styles.topPrimary}>
            Únete <ArrowRight size={15} aria-hidden />
          </Link>
        </div>
        <span ref={progressRef} className={styles.progress} aria-hidden />
      </header>

      <nav className={styles.dots} aria-label="Secciones de la presentación">
        {slides.map((slide, index) => (
          <button
            key={slide.id}
            type="button"
            className={cn(styles.dot, index === active ? styles.dotActive : null)}
            aria-label={`Ir a ${slide.nav}`}
            aria-current={index === active ? "step" : undefined}
            onClick={() => goTo(index)}
          >
            <span className={styles.dotLabel}>{slide.nav}</span>
          </button>
        ))}
      </nav>

      <div ref={scrollerRef} className={styles.scroller} tabIndex={-1}>
        {children}
      </div>

      <div className={styles.bottomBar}>
        <span className={styles.counter} aria-live="polite">
          {String(active + 1).padStart(2, "0")} / {String(slides.length).padStart(2, "0")} · {slides[active]?.nav}
        </span>
        {last ? null : (
          <button type="button" className={styles.nextButton} onClick={() => goTo(active + 1)} aria-label="Siguiente sección">
            <ChevronDown size={20} aria-hidden />
          </button>
        )}
      </div>
    </div>
  );
}
