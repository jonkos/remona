import type * as React from 'react';
import type { RemonaLead, RemonaPhase, RemonaUser } from '../remona';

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

export declare function RemonaDemo(props: RemonaDemoProps): React.ReactElement;
export default RemonaDemo;
