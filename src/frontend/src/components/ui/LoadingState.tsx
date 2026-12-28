import { useState, type ReactNode } from 'react';
import {
  LOADING_MASCOT_CLIPS,
  resolveMascot,
  type MascotKey,
} from '@/assets/mascots';
import { cn } from '@/utils/cn';
import { Mascot } from './Mascot';

export type LoadingStateSize = 'sm' | 'md' | 'lg';

export interface LoadingStateProps {
  title?: string;
  description?: ReactNode;
  mascot?: MascotKey;
  videoSrc?: string;
  size?: LoadingStateSize;
  className?: string;
}

function pickRandomLoadingClip() {
  const idx = Math.floor(Math.random() * LOADING_MASCOT_CLIPS.length);
  return LOADING_MASCOT_CLIPS[idx] ?? LOADING_MASCOT_CLIPS[0];
}

export function LoadingState({
  title = 'Loading...',
  description,
  mascot,
  videoSrc,
  size = 'md',
  className,
}: LoadingStateProps) {
  const [defaultClip] = useState(pickRandomLoadingClip);
  const resolvedMascotKey = mascot ?? defaultClip.mascot;
  const info = resolveMascot(resolvedMascotKey);
  const matchingClip = mascot
    ? LOADING_MASCOT_CLIPS.find((clip) => clip.mascot === info.name.toLowerCase())
    : defaultClip;
  const resolvedVideoSrc = videoSrc ?? matchingClip?.video ?? defaultClip.video;
  const mascotSize = size === 'sm' ? 'md' : size === 'lg' ? 'xl' : 'lg';

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn('loading-state', `loading-state--${size}`, className)}
    >
      <div
        className="loading-state-media"
        style={{ backgroundColor: info.tintBg }}
        aria-hidden="true"
      >
        <video
          className="loading-state-video"
          src={resolvedVideoSrc}
          poster={info.image}
          autoPlay
          loop
          muted
          playsInline
          preload="auto"
        />
        <Mascot name={resolvedMascotKey} size={mascotSize} className="loading-state-static" />
      </div>
      {title && <strong className="loading-state-title">{title}</strong>}
      {description && <p className="loading-state-description">{description}</p>}
    </div>
  );
}
