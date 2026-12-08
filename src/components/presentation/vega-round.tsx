import { cn } from "@/lib/utils";

import styles from "./presentation.module.css";

/**
 * Vega en su forma redonda (la misma del ícono de la app): círculo violeta
 * inclinado con dos ojos ovalados. Flota y parpadea con CSS; respeta
 * prefers-reduced-motion. Sin fondo, para usarse sobre el oscuro de LYRA.
 */
export function VegaRound({ className, still = false }: { className?: string; still?: boolean }) {
  return (
    <svg
      viewBox="140 160 800 800"
      className={cn(styles.vega, still ? styles.vegaStill : null, className)}
      role="img"
      aria-label="Vega, el super agente de LYRA"
    >
      <g transform="translate(540 560) rotate(-12)">
        <circle cx="0" cy="0" r="380" fill="#7C3AED" />
        <ellipse cx="-120" cy="-170" rx="150" ry="95" fill="#C4B5FD" opacity="0.16" transform="rotate(-30 -120 -170)" />
        <g fill="#0B0A10" className={styles.vegaEyes}>
          <rect x="-40" y="-200" width="78" height="200" rx="39" transform="rotate(-35 -1 -100)" />
          <rect x="160" y="-235" width="78" height="200" rx="39" transform="rotate(-35 199 -135)" />
        </g>
      </g>
    </svg>
  );
}
