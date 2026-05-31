import { useCanvasStore } from './store/canvasStore';

const TOOLS: { color: string; label: string; title: string }[] = [
  { color: '#000000', label: 'Pen', title: 'Black ink' },
  { color: '#ffffff', label: 'Eraser', title: 'White (paints over ink)' },
];

export function Toolbar() {
  const selectedColor = useCanvasStore((s) => s.selectedColor);
  const setColor = useCanvasStore((s) => s.setColor);
  const selectedWidth = useCanvasStore((s) => s.selectedWidth);
  const setWidth = useCanvasStore((s) => s.setWidth);
  const appendClear = useCanvasStore((s) => s.appendClear);
  const status = useCanvasStore((s) => s.status);
  const isPlaying = useCanvasStore((s) => s.isPlaying);
  const disabled = status === 'streaming' || isPlaying;

  return (
    <div className="toolbar">
      <div className="palette">
        {TOOLS.map((t) => {
          const active = t.color.toLowerCase() === selectedColor.toLowerCase();
          return (
            <button
              key={t.color}
              type="button"
              className={`tool-btn ${active ? 'tool-btn-active' : ''}`}
              onClick={() => setColor(t.color)}
              title={t.title}
              disabled={disabled}
            >
              <span className="tool-swatch-dot" style={{ background: t.color }} />
              {t.label}
            </button>
          );
        })}
      </div>

      <div className="width-group" title={`Stroke width: ${selectedWidth}px`}>
        <span
          className="width-preview"
          style={{
            background: selectedColor === '#ffffff' ? '#999' : selectedColor,
            width: `${selectedWidth}px`,
            height: `${selectedWidth}px`,
          }}
        />
        <input
          type="range"
          min={1}
          max={12}
          step={1}
          value={selectedWidth}
          onChange={(e) => setWidth(Number(e.target.value))}
          disabled={disabled}
          className="width-slider"
        />
        <span className="width-num">{selectedWidth}px</span>
      </div>

      <button
        type="button"
        className="btn"
        onClick={() => appendClear('user')}
        disabled={disabled}
      >
        Clear
      </button>
    </div>
  );
}
