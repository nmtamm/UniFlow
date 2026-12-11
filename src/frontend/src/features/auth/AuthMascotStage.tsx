import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { MASCOT_BY_ID, MASCOTS, type MascotId } from '@/assets/mascots';
import { BrandLogo } from '@/components/ui';
import { cn } from '@/utils/cn';

type AuthMode = 'login' | 'register';

export type AuthMascotMood = 'idle' | 'typing' | 'password_hidden' | 'password_visible';

function getReducedMotionPreference(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Interactive 3D Claymorphism video mascot stage for the Auth page.
 * Desktop: full-bleed sticky left column with a 16:9 looping hero video,
 * 4 floating companion medallions, and 5 compact selector pills.
 * Mobile: full-bleed fixed ambient video background behind the frosted-glass auth card.
 */
export function AuthMascotStage({
  mode,
  mood = 'idle',
}: {
  mode: AuthMode;
  mood?: AuthMascotMood;
}) {
  const [activeMascot, setActiveMascot] = useState<MascotId>('elephant');
  const [isPopping, setIsPopping] = useState(false);
  const [isInView, setIsInView] = useState(true);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(
    getReducedMotionPreference
  );

  const stageRef = useRef<HTMLElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const popTimerRef = useRef<number | null>(null);

  const current = MASCOT_BY_ID[activeMascot];
  const companions = MASCOTS.filter((mascot) => mascot.id !== activeMascot);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const handleChange = () => setPrefersReducedMotion(mediaQuery.matches);
    handleChange();
    mediaQuery.addEventListener('change', handleChange);
    return () => mediaQuery.removeEventListener('change', handleChange);
  }, []);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || typeof IntersectionObserver !== 'function') return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) {
          setIsInView(entry.isIntersecting);
        }
      },
      { threshold: 0.05 }
    );
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const syncPlayback = () => {
      const video = videoRef.current;
      if (!video) return;
      if (prefersReducedMotion || document.hidden || !isInView || mood === 'password_hidden') {
        video.pause();
      } else {
        void video.play().catch(() => {});
      }
    };

    syncPlayback();
    document.addEventListener('visibilitychange', syncPlayback);
    return () => document.removeEventListener('visibilitychange', syncPlayback);
  }, [activeMascot, isInView, mood, prefersReducedMotion]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
      if (popTimerRef.current !== null) {
        window.clearTimeout(popTimerRef.current);
      }
    };
  }, []);

  const triggerPop = () => {
    setIsPopping(false);
    requestAnimationFrame(() => {
      setIsPopping(true);
    });
    if (popTimerRef.current !== null) {
      window.clearTimeout(popTimerRef.current);
    }
    popTimerRef.current = window.setTimeout(() => {
      setIsPopping(false);
    }, 180);
  };

  const triggerMascot = (id: MascotId) => {
    if (id === activeMascot) {
      const video = videoRef.current;
      if (video && !prefersReducedMotion && mood !== 'password_hidden') {
        video.currentTime = 0;
        void video.play().catch(() => {});
      }
      triggerPop();
      return;
    }
    setActiveMascot(id);
    triggerPop();
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLElement>) => {
    if (prefersReducedMotion || e.pointerType !== 'mouse') return;
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const normX = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
    const normY = ((e.clientY - rect.top) / rect.height - 0.5) * 2;

    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
    }
    rafRef.current = requestAnimationFrame(() => {
      stage.style.setProperty('--px', normX.toFixed(3));
      stage.style.setProperty('--py', normY.toFixed(3));
    });
  };

  const handlePointerLeave = () => {
    const stage = stageRef.current;
    if (!stage) return;
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    stage.style.setProperty('--px', '0');
    stage.style.setProperty('--py', '0');
  };

  const stageStyle = {
    '--mascot-accent': current.accent,
    '--mascot-tint': current.tintBg,
  } as CSSProperties;

  return (
    <aside
      ref={stageRef}
      className="auth-stage"
      aria-label="UniFlow mascot showcase"
      data-mood={mood}
      data-mode={mode}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
    >
      <div className="auth-stage-header">
        <BrandLogo size="sm" />
      </div>

      <div className="auth-stage-center">
        <div className="auth-video-stage" style={stageStyle}>
          <div
            className={cn(
              'auth-hero-frame',
              isPopping && 'is-popping',
              mood === 'password_hidden' && 'is-mood-password-hidden'
            )}
          >
            {prefersReducedMotion ? (
              <img className="auth-hero-media" src={current.image} alt={current.alt} />
            ) : (
              <video
                key={current.id}
                ref={videoRef}
                className="auth-hero-media"
                src={current.video}
                poster={current.image}
                autoPlay
                loop
                muted
                playsInline
                preload="metadata"
              />
            )}

            {mood === 'password_hidden' && (
              <div className="auth-privacy-veil">
                <span className="auth-privacy-badge">Privacy mode</span>
              </div>
            )}

            <div className="auth-hero-caption">
              <span
                className="auth-squad-dot"
                style={{ backgroundColor: current.accent }}
              />
              <span className="auth-hero-name">{current.name}</span>
              <span className="auth-hero-role">{current.role}</span>
            </div>
          </div>

          {companions.map((mascot, index) => (
            <button
              key={mascot.id}
              type="button"
              onClick={() => triggerMascot(mascot.id)}
              className={cn('auth-orbit-medallion', `slot-${index}`)}
              style={{ '--medallion-tint': mascot.tintBg } as CSSProperties}
              title={`${mascot.name} — ${mascot.role}`}
              aria-label={`Show ${mascot.name} (${mascot.role})`}
            >
              <img src={mascot.image} alt={mascot.alt} />
            </button>
          ))}
        </div>
      </div>

      <div className="auth-stage-footer">
        <div className="auth-squad-pills">
          {MASCOTS.map((mascot) => (
            <button
              key={mascot.id}
              type="button"
              onClick={() => triggerMascot(mascot.id)}
              className={cn('auth-squad-pill', activeMascot === mascot.id && 'is-active')}
            >
              <span
                className="auth-squad-dot"
                style={{ backgroundColor: mascot.accent }}
              />
              <span>{mascot.name}</span>
            </button>
          ))}
        </div>
      </div>
    </aside>
  );
}
