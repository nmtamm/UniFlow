import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Icon, Tag } from '@/components/ui';
import type { SummaryCheckpointItem } from '@/types';
import { cn } from '@/utils/cn';

interface CheckpointCarouselProps {
  checkpoints: SummaryCheckpointItem[];
  selectedId: number | null;
  onSelectCheckpoint: (checkpoint: SummaryCheckpointItem) => void;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  isLoading?: boolean;
}

function formatCheckpointDate(isoString: string): { dateStr: string; timeStr: string } {
  try {
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return { dateStr: isoString, timeStr: '' };
    const dateStr = d.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
    const timeStr = d.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    return { dateStr, timeStr };
  } catch {
    return { dateStr: isoString, timeStr: '' };
  }
}

function getPreviewSnippet(markdown: string): string {
  if (!markdown) return 'No content';
  // Strip markdown headers and symbols to get clean snippet
  const lines = markdown
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));
  const firstLine = lines[0] ?? markdown;
  const clean = firstLine.replace(/[*_#`[\]]/g, '').trim();
  return clean.length > 70 ? `${clean.slice(0, 67)}…` : clean;
}

function safeScrollTo(el: HTMLElement | null, left: number, smooth = false) {
  if (!el) return;
  if (typeof el.scrollTo === 'function') {
    el.scrollTo({ left, behavior: smooth ? 'smooth' : 'auto' });
  } else {
    el.scrollLeft = left;
  }
}

export function CheckpointCarousel({
  checkpoints,
  selectedId,
  onSelectCheckpoint,
  searchQuery,
  onSearchChange,
  isLoading = false,
}: CheckpointCarouselProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [startX, setStartX] = useState(0);
  const [scrollLeftState, setScrollLeftState] = useState(0);

  // Filter checkpoints by search query
  const filteredCheckpoints = useMemo(() => {
    if (!searchQuery.trim()) return checkpoints;
    const q = searchQuery.toLowerCase().trim();
    return checkpoints.filter((cp) => {
      const { dateStr, timeStr } = formatCheckpointDate(cp.checkpoint);
      return (
        cp.summary.toLowerCase().includes(q) ||
        dateStr.toLowerCase().includes(q) ||
        timeStr.toLowerCase().includes(q)
      );
    });
  }, [checkpoints, searchQuery]);

  // Update scroll boundaries indicator
  const updateScrollButtons = () => {
    const el = containerRef.current;
    if (!el) return;
    const tolerance = 4;
    setCanScrollLeft(el.scrollLeft > tolerance);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - tolerance);
  };

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    updateScrollButtons();
    el.addEventListener('scroll', updateScrollButtons, { passive: true });
    window.addEventListener('resize', updateScrollButtons);
    return () => {
      el.removeEventListener('scroll', updateScrollButtons);
      window.removeEventListener('resize', updateScrollButtons);
    };
  }, [filteredCheckpoints]);

  // Initial scroll to the latest checkpoint (right-most) on mount or when checkpoints list updates
  const hasScrolledInitial = useRef(false);
  useEffect(() => {
    const el = containerRef.current;
    if (!el || filteredCheckpoints.length === 0 || hasScrolledInitial.current) return;
    hasScrolledInitial.current = true;
    requestAnimationFrame(() => {
      safeScrollTo(el, el.scrollWidth, false);
      updateScrollButtons();
    });
  }, [filteredCheckpoints.length]);

  // Scroll step by clicking left/right arrows
  const scrollStep = (direction: 'left' | 'right') => {
    const el = containerRef.current;
    if (!el) return;
    const distance = 260; // card width + gap
    const targetLeft =
      direction === 'left' ? el.scrollLeft - distance : el.scrollLeft + distance;
    safeScrollTo(
      el,
      Math.max(0, Math.min(el.scrollWidth - el.clientWidth, targetLeft)),
      true,
    );
  };

  // Quick jump actions
  const jumpToOldest = () => {
    const el = containerRef.current;
    if (!el) return;
    safeScrollTo(el, 0, true);
    if (filteredCheckpoints.length > 0) {
      onSelectCheckpoint(filteredCheckpoints[0]);
    }
  };

  const jumpToLatest = () => {
    const el = containerRef.current;
    if (!el) return;
    safeScrollTo(el, el.scrollWidth, true);
    if (filteredCheckpoints.length > 0) {
      onSelectCheckpoint(filteredCheckpoints[filteredCheckpoints.length - 1]);
    }
  };

  // Mouse Drag to scroll handlers
  const handleMouseDown = (e: React.MouseEvent) => {
    const el = containerRef.current;
    if (!el) return;
    setIsDragging(true);
    setStartX(e.pageX - el.offsetLeft);
    setScrollLeftState(el.scrollLeft);
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDragging) return;
    e.preventDefault();
    const el = containerRef.current;
    if (!el) return;
    const x = e.pageX - el.offsetLeft;
    const walk = (x - startX) * 1.5; // Drag sensitivity
    el.scrollLeft = scrollLeftState - walk;
    updateScrollButtons();
  };

  const handleMouseUpOrLeave = () => {
    setIsDragging(false);
  };

  return (
    <div
      className="checkpoint-carousel-wrapper"
      role="region"
      aria-label="Historical checkpoints"
    >
      {/* Search and Quick Jump Toolbar */}
      <div className="checkpoint-toolbar">
        <div className="checkpoint-search-box">
          <Icon name="search" size={15} className="checkpoint-search-icon" />
          <input
            type="text"
            className="checkpoint-search-input"
            placeholder="Search checkpoints by keyword or date..."
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
          />
          {searchQuery && (
            <button
              type="button"
              className="checkpoint-search-clear"
              onClick={() => onSearchChange('')}
              aria-label="Clear search"
            >
              <Icon name="close" size={14} />
            </button>
          )}
        </div>

        <div className="checkpoint-quick-nav">
          <Button
            size="xs"
            variant="ghost"
            icon="chevronsLeft"
            disabled={filteredCheckpoints.length <= 1 || !canScrollLeft}
            onClick={jumpToOldest}
            title="Jump to oldest checkpoint"
          >
            Oldest
          </Button>

          <span className="checkpoint-count-badge">
            {searchQuery
              ? `${filteredCheckpoints.length} of ${checkpoints.length}`
              : `${checkpoints.length} checkpoints`}
          </span>

          <Button
            size="xs"
            variant="ghost"
            icon="chevronsRight"
            disabled={filteredCheckpoints.length <= 1 || !canScrollRight}
            onClick={jumpToLatest}
            title="Jump to latest checkpoint"
          >
            Latest
          </Button>
        </div>
      </div>

      {/* Carousel Track with Left/Right Navigation Arrows */}
      <div className="checkpoint-track-container">
        {/* Left Arrow Button */}
        <button
          type="button"
          className={cn(
            'checkpoint-nav-arrow checkpoint-nav-prev',
            !canScrollLeft && 'is-disabled',
          )}
          onClick={() => scrollStep('left')}
          disabled={!canScrollLeft}
          aria-label="Scroll to previous checkpoints"
          title="Scroll left (older)"
        >
          <Icon name="chevronLeft" size={18} />
        </button>

        {/* Scrollable Track */}
        <div
          ref={containerRef}
          className={cn(
            'checkpoint-cards-track',
            isDragging && 'is-dragging',
          )}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUpOrLeave}
          onMouseLeave={handleMouseUpOrLeave}
        >
          {isLoading && filteredCheckpoints.length === 0 ? (
            <div className="checkpoint-empty-note">
              <Icon name="refresh" size={16} className="animate-spin" />
              <span>Loading checkpoints...</span>
            </div>
          ) : filteredCheckpoints.length === 0 ? (
            <div className="checkpoint-empty-note">
              <Icon name="search" size={16} />
              <span>No matching checkpoints found for "{searchQuery}".</span>
            </div>
          ) : (
            filteredCheckpoints.map((cp, idx) => {
              const isSelected = cp.id === selectedId;
              const isLatest = idx === checkpoints.length - 1;
              const { dateStr, timeStr } = formatCheckpointDate(cp.checkpoint);
              const preview = getPreviewSnippet(cp.summary);

              return (
                <div
                  key={cp.id}
                  role="button"
                  aria-label={`Checkpoint #${idx + 1}`}
                  tabIndex={0}
                  className={cn(
                    'checkpoint-card-item',
                    isSelected && 'is-active',
                    isLatest && 'is-latest',
                  )}
                  onClick={() => onSelectCheckpoint(cp)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectCheckpoint(cp);
                    }
                  }}
                >
                  <div className="checkpoint-card-header">
                    <div className="checkpoint-meta">
                      <Icon name="calendar" size={13} className="text-muted" />
                      <span className="checkpoint-date">{dateStr}</span>
                      {timeStr && <span className="checkpoint-time">{timeStr}</span>}
                    </div>
                    {isLatest && (
                      <Tag tone="klein" className="checkpoint-latest-tag">
                        Latest
                      </Tag>
                    )}
                  </div>

                  <div className="checkpoint-preview" title={preview}>
                    {preview}
                  </div>

                  <div className="checkpoint-card-footer">
                    <span className="checkpoint-order-badge">#{idx + 1}</span>
                    {isSelected && (
                      <span className="checkpoint-viewing-label">
                        <Icon name="check" size={12} /> Viewing
                      </span>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Right Arrow Button */}
        <button
          type="button"
          className={cn(
            'checkpoint-nav-arrow checkpoint-nav-next',
            !canScrollRight && 'is-disabled',
          )}
          onClick={() => scrollStep('right')}
          disabled={!canScrollRight}
          aria-label="Scroll to next checkpoints"
          title="Scroll right (newer)"
        >
          <Icon name="chevronRight" size={18} />
        </button>
      </div>
    </div>
  );
}
