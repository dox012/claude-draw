import { useEffect, useRef, useState } from 'react';
import { useCanvasStore } from '../store/canvasStore';
import { isStroke } from '../types';

const SPEED_OPTIONS = [0.5, 1, 2, 4];

// Inter-stroke pause (between events)
const INTER_STROKE_MIN = 30;
const INTER_STROKE_MAX = 250;

// Per-frame duration during a stroke (before speed)
const FRAME_MS = 14;
// Target frames per stroke so we don't render too many or too few times.
// Step size = ceil(points / FRAMES_PER_STROKE).
const FRAMES_PER_STROKE = 24;

export function Playback() {
  const events = useCanvasStore((s) => s.events);
  const playbackIndex = useCanvasStore((s) => s.playbackIndex);
  const isPlaying = useCanvasStore((s) => s.isPlaying);
  const setPlaybackIndex = useCanvasStore((s) => s.setPlaybackIndex);
  const setInStrokePoints = useCanvasStore((s) => s.setInStrokePoints);
  const startPlayback = useCanvasStore((s) => s.startPlayback);
  const pausePlayback = useCanvasStore((s) => s.pausePlayback);
  const undo = useCanvasStore((s) => s.undo);
  const status = useCanvasStore((s) => s.status);

  const [speed, setSpeed] = useState(1);
  const speedRef = useRef(speed);
  speedRef.current = speed;

  // Playback driver — animates point-by-point within each stroke,
  // then pauses briefly between strokes.
  useEffect(() => {
    if (!isPlaying) return;
    let cancelled = false;

    const sleep = (ms: number) =>
      new Promise<void>((r) => {
        if (ms <= 0) r();
        else setTimeout(r, ms);
      });

    async function tick() {
      const total = useCanvasStore.getState().events.length;
      let i = useCanvasStore.getState().playbackIndex;
      if (i >= total) {
        setPlaybackIndex(0);
        i = 0;
      }
      const eventsSnap = useCanvasStore.getState().events;
      while (!cancelled && i < eventsSnap.length) {
        const ev = eventsSnap[i]!;
        // Animate stroke point-by-point. Clears are instant.
        if (isStroke(ev) && ev.points.length >= 2) {
          const step = Math.max(1, Math.ceil(ev.points.length / FRAMES_PER_STROKE));
          for (let j = step; j < ev.points.length && !cancelled; j += step) {
            setInStrokePoints(j);
            await sleep(FRAME_MS / speedRef.current);
          }
          // ensure final state shows all points before committing the stroke
          if (!cancelled) setInStrokePoints(ev.points.length);
        }
        if (cancelled) break;
        // Commit: bump playback index to fully include this event.
        i += 1;
        setPlaybackIndex(i);
        if (i >= eventsSnap.length) break;
        // Inter-stroke pause based on real-time gap between events.
        const prev = eventsSnap[i - 1]!;
        const next = eventsSnap[i]!;
        const rawGap = Math.max(0, next.createdAt - prev.createdAt);
        const gap =
          Math.min(INTER_STROKE_MAX, Math.max(INTER_STROKE_MIN, rawGap)) /
          speedRef.current;
        await sleep(gap);
      }
      if (!cancelled) pausePlayback();
    }
    void tick();
    return () => {
      cancelled = true;
    };
  }, [isPlaying]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keyboard shortcut: Ctrl/Cmd+Z for undo
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        const s = useCanvasStore.getState();
        if (s.status === 'streaming' || s.isPlaying) return;
        e.preventDefault();
        undo();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo]);

  const undoDisabled = status === 'streaming' || isPlaying || events.length === 0;
  const playDisabled = events.length === 0 || status === 'streaming';

  return (
    <div className="playback">
      <button className="btn" onClick={undo} disabled={undoDisabled} title="Undo (Ctrl/Cmd+Z)">
        Undo
      </button>
      <button
        className="btn"
        onClick={() => (isPlaying ? pausePlayback() : startPlayback())}
        disabled={playDisabled}
      >
        {isPlaying ? 'Pause' : 'Play'}
      </button>
      <input
        type="range"
        min={0}
        max={events.length}
        value={playbackIndex}
        onChange={(e) => setPlaybackIndex(Number(e.target.value))}
        disabled={status === 'streaming' || events.length === 0}
        className="playback-scrub"
      />
      <span className="playback-pos">
        {playbackIndex}/{events.length}
      </span>
      <select
        className="playback-speed"
        value={speed}
        onChange={(e) => setSpeed(Number(e.target.value))}
      >
        {SPEED_OPTIONS.map((s) => (
          <option key={s} value={s}>{s}×</option>
        ))}
      </select>
    </div>
  );
}
