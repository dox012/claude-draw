import { useCanvasStore } from '../store/canvasStore';

export function ReferencePanel() {
  const referenceImage = useCanvasStore((s) => s.referenceImage);
  if (!referenceImage) {
    return (
      <div className="ref-panel ref-empty">
        <div className="ref-title">Reference image</div>
        <div className="ref-hint">Upload one below to trace.</div>
      </div>
    );
  }
  return (
    <div className="ref-panel">
      <div className="ref-title">Reference image</div>
      <img className="ref-img" src={referenceImage} alt="reference" />
    </div>
  );
}
