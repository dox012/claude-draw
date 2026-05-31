// Manual integration test: drives /api/chat + /api/tool-result end-to-end,
// faking the browser's tool dispatch logic.
// Run: cd server && npx tsx src/testClient.ts

const BASE = process.env.TEST_BASE ?? 'http://localhost:3001';

type Parsed = { event: string; data: any };

async function* readSse(res: Response): AsyncGenerator<Parsed> {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buf.indexOf('\n\n')) !== -1) {
      const block = buf.slice(0, idx);
      buf = buf.slice(idx + 2);
      let event = 'message';
      const dataLines: string[] = [];
      for (const line of block.split('\n')) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
      }
      if (dataLines.length === 0) continue;
      let data: any = dataLines.join('\n');
      try { data = JSON.parse(data); } catch {}
      yield { event, data };
    }
  }
}

async function postToolResult(turnId: string, toolUseId: string, result: any) {
  const r = await fetch(`${BASE}/api/tool-result`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ turnId, toolUseId, result }),
  });
  if (!r.ok) console.error('tool-result POST failed', r.status, await r.text());
}

// Build a valid 256x256 white PNG programmatically (Anthropic refuses very small images).
import { deflateSync } from 'node:zlib';
function makeWhitePng(size: number): string {
  // raw RGB rows, each prefixed with a 0x00 filter byte
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(size * 3, 0xff)]);
  const raw = Buffer.concat(Array.from({ length: size }, () => row));
  const idat = deflateSync(raw);
  // CRC32 table
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  const crc32 = (b: Buffer) => {
    let c = 0xffffffff;
    for (const v of b) c = (table[(c ^ v) & 0xff]! ^ (c >>> 8)) >>> 0;
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
    const t = Buffer.from(type, 'ascii');
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
    return Buffer.concat([len, t, data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const png = Buffer.concat([signature, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
  return png.toString('base64');
}
const TINY_PNG_B64 = makeWhitePng(256);

async function main() {
  const conversationId = 'integration-' + Date.now();
  const userText = process.argv[2] ?? '画一个非常简单的笑脸，最多5笔，画完后用 view_canvas 看一眼，然后告诉我你画了什么。';

  console.log('POST /api/chat ...');
  const res = await fetch(`${BASE}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ conversationId, userText }),
  });
  if (!res.ok) {
    console.error('HTTP', res.status, await res.text());
    process.exit(1);
  }

  let turnId = '';
  let assistantText = '';
  const toolUseSeen = new Set<string>();
  const pendingResults: Promise<void>[] = [];

  for await (const { event, data } of readSse(res)) {
    if (event === 'turn_started') {
      turnId = data.turnId;
      console.log('turn_started', turnId);
    } else if (event === 'assistant_text_delta') {
      assistantText += data.delta;
      process.stdout.write(data.delta);
    } else if (event === 'tool_use') {
      console.log('\ntool_use', data.name, 'id=', data.toolUseId);
      toolUseSeen.add(data.toolUseId);
      if (data.name === 'draw_stroke') {
        const pts = data.input?.points ?? [];
        const minX = Math.min(...pts.map((p: number[]) => p[0]));
        const minY = Math.min(...pts.map((p: number[]) => p[1]));
        const maxX = Math.max(...pts.map((p: number[]) => p[0]));
        const maxY = Math.max(...pts.map((p: number[]) => p[1]));
        const result = {
          strokeId: 'stroke-' + data.toolUseId.slice(-6),
          bounds: { x: minX, y: minY, w: maxX - minX, h: maxY - minY },
          clipped: false,
        };
        pendingResults.push(postToolResult(turnId, data.toolUseId, { kind: 'json', data: result }));
      } else if (data.name === 'view_canvas') {
        pendingResults.push(postToolResult(turnId, data.toolUseId, {
          kind: 'image',
          dataUrl: 'data:image/png;base64,' + TINY_PNG_B64,
        }));
      } else if (data.name === 'clear_canvas') {
        pendingResults.push(postToolResult(turnId, data.toolUseId, { kind: 'json', data: { ok: true } }));
      }
    } else if (event === 'assistant_done') {
      console.log('\nassistant_done stopReason=', data.stopReason);
    } else if (event === 'turn_done') {
      console.log('\nturn_done', data.turnId);
    } else if (event === 'error') {
      console.error('\nSSE error:', data);
    }
  }

  await Promise.all(pendingResults);
  console.log('\n=== DONE ===');
  console.log('total tool_uses:', toolUseSeen.size);
  console.log('final assistant text length:', assistantText.length);
}

main().catch((e) => { console.error(e); process.exit(1); });
