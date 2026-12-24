import { useEffect, useRef, useState } from 'react';
import turtleStill from '@/assets/mascots/turtle-cutout.png';
import turtleBlink from '@/assets/mascots/turtle-blink.mp4';
// Use the still until the blink has a transparent, matching crop.
const transparentBlinkReady = false;

export function ToriEmptyState() {
  const container = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [allowed, setAllowed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [finished, setFinished] = useState(false);

  useEffect(() => {
    if (
      !transparentBlinkReady ||
      typeof IntersectionObserver === 'undefined' ||
      typeof window.matchMedia !== 'function'
    )
      return;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let visible = false;
    const update = () => {
      const next = visible && !motion.matches && document.visibilityState === 'visible';
      setAllowed(next);
      if (next) setLoaded(true);
    };
    const observer = new IntersectionObserver(
      ([entry]) => {
        visible = entry.isIntersecting;
        update();
      },
      { threshold: 0.25 },
    );
    if (container.current) observer.observe(container.current);
    motion.addEventListener('change', update);
    document.addEventListener('visibilitychange', update);
    return () => {
      observer.disconnect();
      motion.removeEventListener('change', update);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || finished) return;
    if (allowed) void video.play().catch(() => {});
    else video.pause();
  }, [allowed, loaded, finished]);

  return (
    <div ref={container} className="aspect-square w-full overflow-hidden rounded-2xl">
      {(!loaded || !allowed || finished) && (
        <img
          src={turtleStill}
          alt=""
          draggable={false}
          loading="lazy"
          className="h-full w-full object-contain"
        />
      )}
      {loaded && !finished && (
        <video
          ref={videoRef}
          src={turtleBlink}
          poster={turtleStill}
          muted
          playsInline
          preload="none"
          className={allowed ? 'block w-full aspect-square object-cover' : 'hidden'}
          onEnded={() => setFinished(true)}
          onError={() => setFinished(true)}
        />
      )}
    </div>
  );
}
