export type RemonaPhase = 'lobby' | 'call' | 'done';

export interface RemonaUser {
  uid?: string;
  email?: string;
  name?: string;
  company?: string;
}

export interface RemonaLead {
  email: string;
  name?: string;
  note?: string;
}

export interface RemonaCreateOptions {
  /** Demo slug, token or id. */
  demo: string;
  /** Remona instance origin, e.g. https://remona.example.com. Defaults to the script origin or current origin. */
  origin?: string;
  /** CSS selector or element. When provided the demo mounts inline instead of using the floating launcher. */
  mount?: string | Element;
  mode?: 'inline' | 'floating';
  label?: string;
  title?: string;
  askEmail?: boolean;
  user?: RemonaUser;
  tags?: Record<string, string>;
  /** Query params from the host page to forward as tags (utm_* is always forwarded). */
  forward?: string[];
  /** Additional query parameters appended to the demo URL. */
  params?: Record<string, string>;
  autoIdentify?: boolean;
  branding?: boolean;
}

export interface RemonaEventMap {
  open: { mode: 'inline' | 'floating' };
  close: { mode: 'inline' | 'floating' };
  ready: { phase: 'lobby' };
  phase: { phase: RemonaPhase };
  start: { phase: 'call' };
  end: { phase: 'done' };
  lead: RemonaLead;
  rating: { rating: number };
  handoff: { reason?: string };
  message: unknown;
}

export type RemonaEventName = keyof RemonaEventMap;

export interface RemonaInstance {
  readonly version: string;
  readonly demo: string;
  readonly origin: string;
  readonly mode: 'inline' | 'floating';
  readonly iframe: HTMLIFrameElement | null;
  readonly isOpen: boolean;
  readonly element: HTMLElement | null;
  open(): void;
  close(): void;
  start(): void;
  identify(user: RemonaUser): void;
  reload(): void;
  destroy(): void;
  on<K extends RemonaEventName>(event: K, handler: (detail: RemonaEventMap[K]) => void): () => void;
  off<K extends RemonaEventName>(event: K, handler?: (detail: RemonaEventMap[K]) => void): void;
}

export interface RemonaStatic {
  readonly version: string;
  create(options: RemonaCreateOptions): RemonaInstance;
}

declare const Remona: RemonaStatic;
export default Remona;

declare global {
  interface Window {
    Remona?: RemonaStatic;
  }
}
