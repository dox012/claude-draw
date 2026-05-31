import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { handleChat, handleToolResult } from './chat.js';

const app = express();

app.use(cors({ origin: true }));
// JSON body limit needs to fit a 768x576 PNG base64 (~1MB) plus reference images.
app.use(express.json({ limit: '20mb' }));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.post('/api/chat', (req, res) => {
  handleChat(req, res).catch((err) => {
    console.error('handleChat failed:', err);
    if (!res.headersSent) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    } else {
      try {
        res.write(`event: error\ndata: ${JSON.stringify({ message: String(err) })}\n\n`);
      } catch {
        // ignore
      }
      res.end();
    }
  });
});

app.post('/api/tool-result', handleToolResult);

const port = Number(process.env.PORT ?? 3001);

app.listen(port, () => {
  console.log(`[claude-draw] server listening on http://localhost:${port}`);
  if (!process.env.ANTHROPIC_API_KEY) {
    console.warn('[claude-draw] WARNING: ANTHROPIC_API_KEY is not set');
  }
});
