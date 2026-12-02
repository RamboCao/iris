import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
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

      // Dev-only local FFmpeg timelapse synthesis endpoint
      server.middlewares.use('/api/dev-timelapse', async (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end('Method Not Allowed');
          return;
        }

        const jobId = `tl_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const workDir = join(tmpdir(), 'iris-dev-timelapse', jobId);

        try {
          const chunks: Buffer[] = [];
          for await (const chunk of req) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
          }
          const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
            fps?: number;
            resolution?: '1080p' | '4k';
            codec?: 'h264_mp4' | 'h265_mp4' | 'prores_mov';
            frames?: string[];
          };

          const frames = body.frames ?? [];
          if (!Array.isArray(frames) || frames.length === 0) {
            res.statusCode = 400;
            res.end('No frames provided');
            return;
          }

          mkdirSync(workDir, { recursive: true });
          for (let i = 0; i < frames.length; i++) {
            const match = frames[i].match(/^data:image\/[^;]+;base64,(.+)$/);
            if (!match) continue;
            const framePath = join(workDir, `frame_${String(i + 1).padStart(5, '0')}.jpg`);
            writeFileSync(framePath, Buffer.from(match[1], 'base64'));
          }

          const fps = Math.max(12, Math.min(60, Number(body.fps) || 30));
          const targetW = body.resolution === '4k' ? 3840 : 1920;
          const targetH = body.resolution === '4k' ? 2160 : 1080;
          const codec = body.codec || 'h264_mp4';
          const outExt = codec === 'prores_mov' ? 'mov' : 'mp4';
          const outPath = join(workDir, `output.${outExt}`);

          const scaleFilter = `scale=${targetW}:${targetH}:force_original_aspect_ratio=decrease,pad=${targetW}:${targetH}:(ow-iw)/2:(oh-ih)/2:black`;
          const codecArgs =
            codec === 'h265_mp4'
              ? ['-c:v', 'libx265', '-crf', '20', '-pix_fmt', 'yuv420p', '-tag:v', 'hvc1', '-movflags', '+faststart']
              : codec === 'prores_mov'
                ? ['-c:v', 'prores_ks', '-profile:v', '2', '-pix_fmt', 'yuv422p10le']
                : ['-c:v', 'libx264', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart'];

          await execFileAsync('ffmpeg', [
            '-y',
            '-framerate',
            String(fps),
            '-i',
            join(workDir, 'frame_%05d.jpg'),
            '-vf',
            scaleFilter,
            ...codecArgs,
            outPath,
          ]);

          const videoBuf = readFileSync(outPath);
          res.statusCode = 200;
          res.setHeader('Content-Type', outExt === 'mov' ? 'video/quicktime' : 'video/mp4');
          res.end(videoBuf);
        } catch (err) {
          res.statusCode = 500;
          res.end(err instanceof Error ? err.message : 'FFmpeg timelapse synthesis failed');
        } finally {
          if (existsSync(workDir)) {
            rmSync(workDir, { recursive: true, force: true });
          }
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
