import * as React from 'react';
import { animate, motion, useInView } from 'motion/react';

/**
 * Magic UI inspired building blocks, implemented with Motion.
 * Small, dependency-light pieces used across the Remona dashboard.
 */

export function NumberTicker({
  value,
  suffix = '',
  prefix = '',
  className,
  duration = 1.1,
}: {
  value: number;
  suffix?: string;
  prefix?: string;
  className?: string;
  duration?: number;
}) {
  const ref = React.useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, margin: '0px 0px -15% 0px' });
  const [display, setDisplay] = React.useState(0);

  React.useEffect(() => {
    if (!inView) return;
    const controls = animate(0, value, {
      duration,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (latest) => setDisplay(latest),
    });
    return () => controls.stop();
  }, [inView, value, duration]);

  const rounded = Number.isInteger(value) ? Math.round(display) : Number(display.toFixed(1));
  return (
    <span ref={ref} className={className}>
      {prefix}
      {rounded}
      {suffix}
    </span>
  );
}

export function ShinyText({ children, className }: { children: React.ReactNode; className?: string }) {
  return <span className={`magic-shiny ${className || ''}`}>{children}</span>;
}

export function BorderBeam({
  className,
  duration = 7,
  from = '#6366f1',
  to = '#22d3ee',
}: {
  className?: string;
  duration?: number;
  from?: string;
  to?: string;
}) {
  const style = {
    '--beam-duration': `${duration}s`,
    '--beam-from': from,
    '--beam-to': to,
  } as React.CSSProperties;
  return <span aria-hidden className={`magic-border-beam ${className || ''}`} style={style} />;
}

export function FadeIn({
  children,
  delay = 0,
  className,
}: {
  children: React.ReactNode;
  delay?: number;
  className?: string;
}) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, delay, ease: [0.16, 1, 0.3, 1] }}
    >
      {children}
    </motion.div>
  );
}
