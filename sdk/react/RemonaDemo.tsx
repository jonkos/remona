import * as React from 'react';
import type { RemonaCreateOptions, RemonaInstance, RemonaLead, RemonaPhase, RemonaStatic, RemonaUser } from '../remona';

export interface RemonaDemoProps {
  demo: string;
  origin?: string;
  mode?: 'inline' | 'floating';
  className?: string;
  style?: React.CSSProperties;
  label?: string;
  title?: string;
  askEmail?: boolean;
  user?: RemonaUser;
  tags?: Record<string, string>;
  forward?: string[];
  params?: Record<string, string>;
  branding?: boolean;
  /** Automatically load /sdk/remona.js from origin and create the embed. Default true. */
  autoLoad?: boolean;
  onOpen?: () => void;
  onClose?: () => void;
  onReady?: () => void;
  onPhase?: (phase: RemonaPhase) => void;
  onStart?: () => void;
  onEnd?: () => void;
  onLead?: (lead: RemonaLead) => void;
  onRating?: (rating: number) => void;
  onHandoff?: (reason?: string) => void;
  onError?: (error: Error) => void;
}

function loadSdk(origin: string): Promise<RemonaStatic> {
  if (typeof window === 'undefined') return Promise.reject(new Error('RemonaDemo renders on the client only.'));
  if (window.Remona) return Promise.resolve(window.Remona);
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[data-remona-sdk="${origin}"]`);
    const script = existing || document.createElement('script');
    const finish = () => {
      if (window.Remona) resolve(window.Remona);
      else reject(new Error('Remona SDK loaded but window.Remona is missing.'));
    };
    if (existing) {
      existing.addEventListener('load', finish, { once: true });
      existing.addEventListener('error', () => reject(new Error(`Failed to load ${origin}/sdk/remona.js`)), { once: true });
      if (existing.dataset.remonaLoaded === '1') finish();
      return;
    }
    script.src = `${origin}/sdk/remona.js`;
    script.async = true;
    script.dataset.remonaSdk = origin;
    script.addEventListener(
      'load',
      () => {
        script.dataset.remonaLoaded = '1';
        finish();
      },
      { once: true }
    );
    script.addEventListener('error', () => reject(new Error(`Failed to load ${origin}/sdk/remona.js`)), { once: true });
    document.head.appendChild(script);
  });
}

/**
 * React wrapper around the Remona embed SDK.
 * It loads `/sdk/remona.js` from the Remona origin, mounts an inline demo (or a floating launcher),
 * and exposes typed events for phase changes, leads, ratings and handoff requests.
 */
export function RemonaDemo(props: RemonaDemoProps) {
  const {
    demo,
    origin,
    mode = 'inline',
    className,
    style,
    label,
    title,
    askEmail,
    user,
    tags,
    forward,
    params,
    branding,
    autoLoad = true,
    ...callbacks
  } = props;
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const instanceRef = React.useRef<RemonaInstance | null>(null);
  const callbacksRef = React.useRef(callbacks);
  callbacksRef.current = callbacks;
  const resolvedOrigin =
    origin || (typeof window !== 'undefined' ? window.location.origin : '');
  const userKey = JSON.stringify(user || null);
  const tagsKey = JSON.stringify(tags || null);
  const forwardKey = JSON.stringify(forward || null);
  const paramsKey = JSON.stringify(params || null);

  React.useEffect(() => {
    let cancelled = false;
    if (!autoLoad) {
      if (window.Remona) create(window.Remona);
      return () => {
        cancelled = true;
        instanceRef.current?.destroy();
        instanceRef.current = null;
      };
    }
    loadSdk(resolvedOrigin)
      .then((sdk) => {
        if (cancelled) return;
        create(sdk);
      })
      .catch((err) => {
        if (!cancelled) callbacksRef.current.onError?.(err instanceof Error ? err : new Error(String(err)));
      });
    return () => {
      cancelled = true;
      instanceRef.current?.destroy();
      instanceRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demo, resolvedOrigin, mode, label, title, askEmail, branding, autoLoad, userKey, tagsKey, forwardKey, paramsKey]);

  function create(sdk: RemonaStatic) {
    if (mode === 'inline' && !containerRef.current) return;
    const options: RemonaCreateOptions = {
      demo,
      origin: resolvedOrigin,
      ...(mode === 'inline' ? { mount: containerRef.current as HTMLDivElement } : {}),
      ...(label ? { label } : {}),
      ...(title ? { title } : {}),
      ...(askEmail !== undefined ? { askEmail } : {}),
      ...(user ? { user } : {}),
      ...(tags ? { tags } : {}),
      ...(forward ? { forward } : {}),
      ...(params ? { params } : {}),
      ...(branding !== undefined ? { branding } : {}),
    };
    const instance = sdk.create(options);
    instanceRef.current = instance;
    instance.on('open', () => callbacksRef.current.onOpen?.());
    instance.on('close', () => callbacksRef.current.onClose?.());
    instance.on('ready', () => callbacksRef.current.onReady?.());
    instance.on('phase', (detail) => callbacksRef.current.onPhase?.(detail.phase));
    instance.on('start', () => callbacksRef.current.onStart?.());
    instance.on('end', () => callbacksRef.current.onEnd?.());
    instance.on('lead', (lead) => callbacksRef.current.onLead?.(lead));
    instance.on('rating', (detail) => callbacksRef.current.onRating?.(detail.rating));
    instance.on('handoff', (detail) => callbacksRef.current.onHandoff?.(detail.reason));
  }

  return React.createElement('div', {
    ref: containerRef,
    className,
    style:
      mode === 'floating'
        ? { display: 'none', ...style }
        : { width: '100%', minHeight: 520, ...style },
  });
}

export default RemonaDemo;
