import { useRef } from 'react';
import { Canvas, type CanvasHandle } from './canvas/Canvas';
import { ChatPanel } from './chat/ChatPanel';
import { Composer } from './chat/Composer';
import { ReferencePanel } from './chat/ReferencePanel';
import { Toolbar } from './Toolbar';
import { Playback } from './playback/Playback';
import './styles.css';

export default function App() {
  const canvasRef = useRef<CanvasHandle | null>(null);

  return (
    <div className="app">
      <header className="header">
        <h1>Claude Draw</h1>
        <span className="header-hint">A shared canvas. Both of you can draw.</span>
      </header>
      <main className="main">
        <aside className="left-col">
          <ReferencePanel />
        </aside>
        <section className="center-col">
          <Toolbar />
          <Canvas ref={canvasRef} />
          <Playback />
        </section>
        <aside className="right-col">
          <ChatPanel />
          <Composer canvasRef={canvasRef} />
        </aside>
      </main>
    </div>
  );
}
