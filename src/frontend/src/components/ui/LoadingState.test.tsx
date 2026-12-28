import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ELEPHANT_LOADING_VIDEO_SRC,
  LOADING_MASCOT_CLIPS,
  resolveMascot,
} from '@/assets/mascots';
import { LoadingState } from '@/components/ui';

describe('LOADING_MASCOT_CLIPS', () => {
  it('registers all five unique mascots with loading video sources', () => {
    expect(LOADING_MASCOT_CLIPS).toHaveLength(5);
    const names = LOADING_MASCOT_CLIPS.map((clip) => clip.mascot);
    expect(new Set(names)).toEqual(new Set(['elli', 'gigi', 'leo', 'momo', 'tori']));

    for (const clip of LOADING_MASCOT_CLIPS) {
      expect(clip.video).toBeTruthy();
      expect(resolveMascot(clip.mascot).name.toLowerCase()).toBe(clip.mascot);
    }

    const elliClip = LOADING_MASCOT_CLIPS.find((clip) => clip.mascot === 'elli');
    expect(elliClip?.video).toBe(ELEPHANT_LOADING_VIDEO_SRC);
  });
});

describe('LoadingState', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('selects matching clip, poster, static fallback, and pastel backdrop from random index', () => {
    const cases = [
      { randomValue: 0, expectedMascot: 'elli' },
      { randomValue: 0.45, expectedMascot: 'leo' },
      { randomValue: 0.99, expectedMascot: 'tori' },
    ] as const;

    for (const { randomValue, expectedMascot } of cases) {
      vi.spyOn(Math, 'random').mockReturnValue(randomValue);
      const expectedInfo = resolveMascot(expectedMascot);
      const expectedClip = LOADING_MASCOT_CLIPS.find((c) => c.mascot === expectedMascot);

      const { container, unmount } = render(<LoadingState />);
      const media = container.querySelector('.loading-state-media');
      const video = container.querySelector('video.loading-state-video');
      const fallback = container.querySelector('img.loading-state-static');

      expect(media).toHaveStyle({ backgroundColor: expectedInfo.tintBg });
      expect(video).toHaveAttribute('src', expectedClip?.video);
      expect(video).toHaveAttribute('poster', expectedInfo.image);
      expect(fallback).toHaveAttribute('data-mascot', expectedMascot);

      unmount();
      vi.restoreAllMocks();
    }
  });

  it('keeps the selected random clip stable across rerenders', () => {
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValueOnce(0.25).mockReturnValue(0.99);
    const { container, rerender } = render(<LoadingState title="Fetching tasks..." />);
    const initialSrc = container.querySelector('video')?.getAttribute('src');

    rerender(<LoadingState title="Still fetching..." />);
    expect(container.querySelector('video')?.getAttribute('src')).toBe(initialSrc);
    expect(screen.getByText('Still fetching...')).toBeInTheDocument();
    expect(randomSpy).toHaveBeenCalledTimes(1);
  });

  it('matches the mascot video when mascot prop is specified without videoSrc', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0); // defaults to elli if buggy
    const leoInfo = resolveMascot('leo');
    const leoClip = LOADING_MASCOT_CLIPS.find((c) => c.mascot === 'leo');

    const { container } = render(<LoadingState mascot="leo" />);
    expect(container.querySelector('video')).toHaveAttribute('src', leoClip?.video);
    expect(container.querySelector('video')).toHaveAttribute('poster', leoInfo.image);
    expect(container.querySelector('.loading-state-media')).toHaveStyle({
      backgroundColor: leoInfo.tintBg,
    });
    expect(container.querySelector('img.loading-state-static')).toHaveAttribute(
      'data-mascot',
      'leo',
    );
  });

  it('resolves legacy species IDs and respects explicit videoSrc override', () => {
    const turtleInfo = resolveMascot('turtle');
    const turtleClip = LOADING_MASCOT_CLIPS.find((c) => c.mascot === 'tori');

    const { container, rerender } = render(<LoadingState mascot="turtle" />);
    expect(container.querySelector('video')).toHaveAttribute('src', turtleClip?.video);
    expect(container.querySelector('img.loading-state-static')).toHaveAttribute(
      'data-mascot',
      'tori',
    );

    rerender(<LoadingState mascot="turtle" videoSrc="/custom-loop.mp4" />);
    expect(container.querySelector('video')).toHaveAttribute('src', '/custom-loop.mp4');
    expect(container.querySelector('video')).toHaveAttribute('poster', turtleInfo.image);
    expect(container.querySelector('.loading-state-media')).toHaveStyle({
      backgroundColor: turtleInfo.tintBg,
    });
  });

  it('renders accessible status semantics, sizes, and optional description', () => {
    const { container, rerender } = render(
      <LoadingState size="sm" title="Syncing..." description="Almost done." />,
    );
    const status = screen.getByRole('status');
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status).toHaveClass('loading-state', 'loading-state--sm');
    expect(container.querySelector('img.loading-state-static')).toHaveClass('ui-mascot--md');
    expect(screen.getByText('Syncing...')).toBeInTheDocument();
    expect(screen.getByText('Almost done.')).toBeInTheDocument();

    rerender(<LoadingState size="lg" />);
    expect(container.querySelector('img.loading-state-static')).toHaveClass('ui-mascot--xl');
    expect(screen.getByText('Loading...')).toBeInTheDocument();
  });
});
