"use client";

import { useEffect, useRef, useState } from "react";
import {
  AnimatePresence,
  motion,
  useReducedMotion,
  type HTMLMotionProps,
} from "motion/react";
import { cn } from "@/lib/utils";

export const CORBEL_EASING = {
  EXPO: [0.16, 1, 0.3, 1] as const,
  IN_OUT: [0.65, 0, 0.35, 1] as const,
  CALM: [0.22, 1, 0.36, 1] as const,
};

/**
 * Calm entrance section container.
 */
export function MotionSection({
  children,
  className,
  delay = 0,
  ...props
}: HTMLMotionProps<"div"> & { delay?: number }) {
  const reduced = useReducedMotion();
  return (
    <motion.div
      initial={false}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        duration: reduced ? 0 : 0.38,
        delay: reduced ? 0 : delay,
        ease: CORBEL_EASING.EXPO,
      }}
      className={className}
      {...props}
    >
      {children}
    </motion.div>
  );
}

/**
 * Soft Bento card wrapper with subtle entrance and calm hover elevation.
 */
export function MotionCard({
  children,
  className,
  delay = 0,
  interactive = false,
  ...props
}: HTMLMotionProps<"div"> & { delay?: number; interactive?: boolean }) {
  const reduced = useReducedMotion();
  return (
    <motion.div
      initial={false}
      animate={{ opacity: 1, y: 0 }}
      whileHover={
        interactive && !reduced
          ? { y: -1, transition: { duration: 0.18, ease: CORBEL_EASING.CALM } }
          : undefined
      }
      transition={{
        duration: reduced ? 0 : 0.32,
        delay: reduced ? 0 : delay,
        ease: CORBEL_EASING.EXPO,
      }}
      className={className}
      {...props}
    >
      {children}
    </motion.div>
  );
}

/**
 * Modal / Dialog container with backdrop fade + short scale/translateY entrance.
 */
export function MotionModal({
  open,
  onClose,
  children,
  maxWidthClass = "max-w-lg",
}: {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
  maxWidthClass?: string;
}) {
  const reduced = useReducedMotion();

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 no-print">
          <motion.div
            initial={reduced ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={reduced ? undefined : { opacity: 0 }}
            transition={{ duration: reduced ? 0 : 0.18 }}
            className="fixed inset-0 bg-black/50 backdrop-blur-[2px]"
            onClick={onClose}
          />
          <motion.div
            initial={reduced ? false : { opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduced ? undefined : { opacity: 0, y: 8, scale: 0.98 }}
            transition={{
              duration: reduced ? 0 : 0.24,
              ease: CORBEL_EASING.EXPO,
            }}
            className={cn(
              "relative z-10 w-full bg-card text-card-foreground border border-border rounded-2xl shadow-surface-raised overflow-hidden",
              maxWidthClass
            )}
          >
            {children}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

/**
 * Corbel-style KPI count-up with tabular numerals, reduced-motion support,
 * and screen-reader-safe final aria-label.
 */
export function AnimatedCountUp({
  value,
  formatter,
  durationMs = 520,
  className,
}: {
  value: number;
  formatter: (n: number) => string;
  durationMs?: number;
  className?: string;
}) {
  const reduced = useReducedMotion();
  const [displayValue, setDisplayValue] = useState<number>(value);
  const prevValueRef = useRef<number>(value);
  const hasMountedRef = useRef(false);

  useEffect(() => {
    if (reduced) {
      setDisplayValue(value);
      prevValueRef.current = value;
      return;
    }

    const from = hasMountedRef.current ? prevValueRef.current : value * 0.72;
    hasMountedRef.current = true;
    const to = value;

    if (from === to) {
      setDisplayValue(to);
      return;
    }

    let rafId = 0;
    const start = performance.now();

    const step = (now: number) => {
      const elapsed = now - start;
      const progress = Math.min(1, elapsed / durationMs);
      // Expo ease-out curve
      const eased = progress === 1 ? 1 : 1 - Math.pow(2, -10 * progress);
      const current = from + (to - from) * eased;
      setDisplayValue(Math.round(current));
      if (progress < 1) {
        rafId = requestAnimationFrame(step);
      } else {
        setDisplayValue(to);
        prevValueRef.current = to;
      }
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [value, durationMs, reduced]);

  const finalFormatted = formatter(value);

  return (
    <span className={cn("tabular-nums", className)} aria-label={finalFormatted}>
      <span aria-hidden="true">{formatter(displayValue)}</span>
    </span>
  );
}

/**
 * Subtle live status indicator dot (only for genuinely active/live states).
 */
export function LivePulseDot({
  className,
  colorClass = "bg-emerald-500",
}: {
  className?: string;
  colorClass?: string;
}) {
  const reduced = useReducedMotion();
  return (
    <span className={cn("relative inline-flex h-2 w-2 shrink-0", className)}>
      {!reduced && (
        <span
          className={cn(
            "animate-ping absolute inline-flex h-full w-full rounded-full opacity-60",
            colorClass
          )}
        />
      )}
      <span
        className={cn("relative inline-flex rounded-full h-2 w-2", colorClass)}
      />
    </span>
  );
}
