import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const execFileAsync = promisify(execFile);

/**
 * Dev-only middleware for macOS: decodes camera RAW (.ARW/.DNG/.CR3/.NEF/.RAF/.ORF)
 * and iPhone .HEIC/.HEIF previews via Apple ImageIO (/usr/bin/sips) into /tmp/iris-dev-cache.
 * Never writes anything to the user's photo folders.
 */
function irisMacRawDevDecoder(): Plugin {
  const cacheDir = join(tmpdir(), 'iris-dev-cache');
  const sipsPath = '/usr/bin/sips';
  const allowedExts = new Set(['.arw', '.dng', '.cr3', '.cr2', '.nef', '.raf', '.orf', '.rw2', '.heic', '.heif']);

  return {
    name: 'iris-mac-raw-dev-decoder',
    configureServer(server) {
      server.middlewares.use('/api/dev-decode-raw', async (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end('Method Not Allowed');
          return;
        }
        if (process.platform !== 'darwin' || !existsSync(sipsPath)) {
          res.statusCode = 501;
          res.end('macOS sips RAW decoder unavailable on this host');
          return;
        }

        const rawName = decodeURIComponent(String(req.headers['x-iris-filename'] || 'sample.arw'));
        const ext = extname(rawName).toLowerCase();
        if (!allowedExts.has(ext)) {
          res.statusCode = 400;
          res.end(`Unsupported RAW/HEIC extension: ${ext}`);
          return;
        }

        try {
          const chunks: Buffer[] = [];
          for await (const chunk of req) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
          }
          const payload = Buffer.concat(chunks);
          if (payload.length === 0) {
            res.statusCode = 400;
            res.end('Empty payload');
            return;
          }

          mkdirSync(cacheDir, { recursive: true });
          const digest = createHash('sha256').update(payload).digest('hex').slice(0, 20);
          const outPath = join(cacheDir, `${digest}.jpg`);

          if (!existsSync(outPath)) {
            const inPath = join(cacheDir, `${digest}${ext}`);
            writeFileSync(inPath, payload);
            try {
              await execFileAsync(sipsPath, [
                '-Z',
                '2048',
                '-s',
                'format',
                'jpeg',
                '-s',
                'formatOptions',
                '92',
                inPath,
                '--out',
                outPath,
              ]);
            } finally {
              if (existsSync(inPath)) unlinkSync(inPath);
            }
          }

          const jpeg = readFileSync(outPath);
          res.statusCode = 200;
          res.setHeader('Content-Type', 'image/jpeg');
          res.setHeader('Cache-Control', 'private, max-age=3600');
          res.end(jpeg);
        } catch (err) {
          res.statusCode = 422;
          res.end(err instanceof Error ? err.message : 'RAW decode failed');
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), irisMacRawDevDecoder()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
  },
  envPrefix: ['VITE_', 'TAURI_ENV_'],
});
