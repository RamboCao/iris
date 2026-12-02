import { invoke } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';
import exifr from 'exifr';
import { createDefaultRecipe, type IrisRecipe } from '@iris/color-engine';
import type { FlagState, PhotoGroup, PhotoItem } from '../types/app';
import { loadPersistedEditsMap } from './storage';

const SUPPORTED_WEB_EXTS = new Set(['jpg', 'jpeg', 'png', 'webp', 'avif']);
const RAW_EXTS = new Set(['arw', 'dng', 'cr3', 'cr2', 'nef', 'raf', 'orf', 'rw2']);

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

interface TauriScannedPhoto {
  id: string;
  path: string;
  name: string;
  ext: string;
  isRaw: boolean;
  sizeBytes: number;
  camera: string;
  lens: string;
  focalLength: string;
  aperture: string;
  shutter: string;
  iso: string;
  capturedAtMs: number;
  groupId: string;
  thumbDataUrl: string | null;
}

interface TauriPersistedEdit {
  photoId: string;
  folderPath: string;
  recipeJson: string;
  flag: string;
  stars: number;
  groupId: string;
}

/** Native macOS/Desktop zero-copy folder import via Tauri Rust backend (LibRaw/sips + SQLite) */
export async function importTauriFolder(): Promise<{
  projectName: string;
  folderPath: string;
  groups: PhotoGroup[];
  photos: PhotoItem[];
} | null> {
  const selected = await open({
    directory: true,
    multiple: false,
    title: '选择照片文件夹（零拷贝扫描，不改动原目录）',
  });
  if (!selected || Array.isArray(selected)) return null;

  const folderPath = selected;
  const scanned = await invoke<TauriScannedPhoto[]>('scan_folder', { dirPath: folderPath });
  if (scanned.length === 0) {
    return {
      projectName: folderPath.split(/[\\/]/).pop() || folderPath,
      folderPath,
      groups: [{ id: 'all', name: '全部照片' }],
      photos: [],
    };
  }

  let savedById = new Map<string, TauriPersistedEdit>();
  try {
    const edits = await invoke<TauriPersistedEdit[]>('get_folder_edits', { folderPath });
    savedById = new Map(edits.map((e) => [e.photoId, e]));
  } catch {
    // ignore first-time folder
  }

  const groupIds = new Set<string>();
  const photos: PhotoItem[] = scanned.map((s, idx) => {
    const hit = savedById.get(s.id);
    let recipe: IrisRecipe = createDefaultRecipe(`rcp_${s.id}_${idx}`);
    if (hit?.recipeJson) {
      try {
        recipe = JSON.parse(hit.recipeJson) as IrisRecipe;
      } catch {
        // fallback to default recipe
      }
    }
    const settingsParts = [s.focalLength, s.aperture, s.shutter, s.iso].filter(Boolean);
    const groupId = hit?.groupId || s.groupId || 'group_1';
    groupIds.add(groupId);
    const flag: FlagState =
      hit?.flag === 'pick' || hit?.flag === 'reject' ? hit.flag : 'none';

    return {
      id: s.id,
      name: s.name,
      path: s.path,
      src: s.thumbDataUrl || '',
      ext: s.ext,
      isRaw: s.isRaw,
      camera: s.camera || (s.isRaw ? 'Camera RAW' : 'Camera'),
      lens: s.lens || '',
      settings: settingsParts.join(' · ') || `${(s.sizeBytes / 1024 / 1024).toFixed(1)} MB`,
      capturedAtMs: s.capturedAtMs,
      groupId,
      flag,
      stars: hit?.stars ?? 0,
      recipe,
      aiHistory: [],
    };
  });

  const folderName = folderPath.split(/[\\/]/).pop() || '本地项目';
  const groups: PhotoGroup[] = [
    { id: 'all', name: '全部照片' },
    ...Array.from(groupIds).map((gid, i) => ({
      id: gid,
      name: `场景组 ${i + 1}`,
    })),
  ];

  return { projectName: folderName, folderPath, groups, photos };
}

const hiResPreviewCache = new Map<string, string>();

/** Upgrades a native Tauri photo from 320px thumbnail to cached 2048px JPEG preview */
export async function loadTauriHiResPreview(filePath: string): Promise<string | null> {
  if (!isTauriRuntime() || !filePath || filePath.startsWith('demo/')) return null;
  const cached = hiResPreviewCache.get(filePath);
  if (cached) return cached;
  try {
    const dataUrl = await invoke<string>('decode_preview', { filePath, maxEdge: 2048 });
    hiResPreviewCache.set(filePath, dataUrl);
    return dataUrl;
  } catch {
    return null;
  }
}

export function createBuiltinDemoWorkspace(): {
  projectName: string;
  groups: PhotoGroup[];
  photos: PhotoItem[];
} {
  const saved = loadPersistedEditsMap();
  const basePhotos: PhotoItem[] = [
    {
      id: 'demo_snow_1',
      name: 'DSC04812.ARW',
      path: 'demo/DSC04812.ARW',
      src: '/samples/sample_snow_lake.jpg',
      ext: 'ARW',
      isRaw: true,
      camera: 'SONY ILCE-7M4',
      lens: 'FE 35mm F1.4 GM',
      settings: '35mm · f/8 · 1/250s · ISO 100',
      capturedAtMs: Date.UTC(2026, 9, 12, 9, 15, 0),
      groupId: 'grp_snow',
      flag: 'pick',
      stars: 4,
      recipe: createDefaultRecipe('rcp_demo_snow_1'),
      aiHistory: [],
    },
    {
      id: 'demo_snow_2',
      name: 'DSC04819.ARW',
      path: 'demo/DSC04819.ARW',
      src: '/samples/sample_snow_lake.jpg',
      ext: 'ARW',
      isRaw: true,
      camera: 'SONY ILCE-7RM5',
      lens: 'FE 24-70mm F2.8 GM II',
      settings: '28mm · f/8 · 1/320s · ISO 100',
      capturedAtMs: Date.UTC(2026, 9, 12, 9, 22, 0),
      groupId: 'grp_snow',
      flag: 'none',
      stars: 3,
      recipe: createDefaultRecipe('rcp_demo_snow_2'),
      aiHistory: [],
    },
    {
      id: 'demo_snow_3',
      name: 'IMG_9024.HEIC',
      path: 'demo/IMG_9024.HEIC',
      src: '/samples/sample_snow_lake.jpg',
      ext: 'HEIC',
      isRaw: false,
      camera: 'iPhone 16 Pro',
      lens: 'Main 24mm f/1.78',
      settings: '24mm · f/1.8 · 1/1200s · ISO 64',
      capturedAtMs: Date.UTC(2026, 9, 12, 9, 26, 0),
      groupId: 'grp_snow',
      flag: 'reject',
      stars: 0,
      recipe: createDefaultRecipe('rcp_demo_snow_3'),
      aiHistory: [],
    },
    {
      id: 'demo_forest_1',
      name: 'DSC04901.ARW',
      path: 'demo/DSC04901.ARW',
      src: '/samples/sample_pine_forest.jpg',
      ext: 'ARW',
      isRaw: true,
      camera: 'SONY ILCE-7CM2',
      lens: 'FE 70-200mm F2.8 GM II',
      settings: '85mm · f/4 · 1/160s · ISO 400',
      capturedAtMs: Date.UTC(2026, 9, 12, 11, 10, 0),
      groupId: 'grp_forest',
      flag: 'pick',
      stars: 5,
      recipe: createDefaultRecipe('rcp_demo_forest_1'),
      aiHistory: [],
    },
    {
      id: 'demo_forest_2',
      name: 'DSC04914.ARW',
      path: 'demo/DSC04914.ARW',
      src: '/samples/sample_pine_forest.jpg',
      ext: 'ARW',
      isRaw: true,
      camera: 'SONY ILCE-6700',
      lens: 'E 16-55mm F2.8 G',
      settings: '35mm · f/5.6 · 1/125s · ISO 320',
      capturedAtMs: Date.UTC(2026, 9, 12, 11, 18, 0),
      groupId: 'grp_forest',
      flag: 'none',
      stars: 3,
      recipe: createDefaultRecipe('rcp_demo_forest_2'),
      aiHistory: [],
    },
    {
      id: 'demo_sunset_1',
      name: 'TL_0001.ARW',
      path: 'demo/TL_0001.ARW',
      src: '/samples/sample_lake_sunset.jpg',
      ext: 'ARW',
      isRaw: true,
      camera: 'SONY ILCE-7M4',
      lens: 'FE 24-70mm F2.8 GM II',
      settings: '24mm · f/8 · 1/60s · ISO 100',
      capturedAtMs: Date.UTC(2026, 9, 12, 18, 12, 0),
      groupId: 'grp_sunset',
      flag: 'pick',
      stars: 5,
      isKeyframe: true,
      recipe: createDefaultRecipe('rcp_demo_sunset_1'),
      aiHistory: [],
    },
    {
      id: 'demo_sunset_2',
      name: 'TL_0068.ARW',
      path: 'demo/TL_0068.ARW',
      src: '/samples/sample_lake_sunset.jpg',
      ext: 'ARW',
      isRaw: true,
      camera: 'SONY ILCE-7M4',
      lens: 'FE 24-70mm F2.8 GM II',
      settings: '24mm · f/8 · 1/30s · ISO 160',
      capturedAtMs: Date.UTC(2026, 9, 12, 18, 22, 0),
      groupId: 'grp_sunset',
      flag: 'pick',
      stars: 4,
      isKeyframe: true,
      recipe: createDefaultRecipe('rcp_demo_sunset_2'),
      aiHistory: [],
    },
  ];

  // Hydrate any 500ms auto-saved edits from local persistence
  const hydrated = basePhotos.map((p) => {
    const hit = saved[p.id];
    if (!hit) return p;
    return { ...p, recipe: hit.recipe, flag: hit.flag, stars: hit.stars, groupId: hit.groupId };
  });

  return {
    projectName: '川西秋色_2026（内置风光样片）',
    groups: [
      { id: 'all', name: '全部照片' },
      { id: 'grp_snow', name: '组 1 · 雪山晴天' },
      { id: 'grp_forest', name: '组 2 · 晨雾松林' },
      { id: 'grp_sunset', name: '组 3 · 湖畔日落延时', isTimelapse: true },
    ],
    photos: hydrated,
  };
}

async function tryDecodeRawOrHeicViaDevServer(
  file: File,
): Promise<{ url: string; blob: Blob } | null> {
  try {
    const res = await fetch('/api/dev-decode-raw', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-Iris-Filename': encodeURIComponent(file.name),
      },
      body: file,
    });
    if (!res.ok) return null;
    const blob = await res.blob();
    return { url: URL.createObjectURL(blob), blob };
  } catch {
    return null;
  }
}

/** Imports user-selected local files/folder zero-copy, parses EXIF, and auto-clusters by capture time */
export async function importBrowserFiles(files: FileList | File[]): Promise<{
  projectName: string;
  groups: PhotoGroup[];
  photos: PhotoItem[];
  skippedRawCount: number;
}> {
  const arr = Array.from(files);
  const candidates: Array<{ file: File; needsDecode: boolean; isRaw: boolean }> = [];

  for (const f of arr) {
    const ext = f.name.split('.').pop()?.toLowerCase() ?? '';
    if (SUPPORTED_WEB_EXTS.has(ext)) {
      candidates.push({ file: f, needsDecode: false, isRaw: false });
    } else if (RAW_EXTS.has(ext) || ext === 'heic' || ext === 'heif') {
      candidates.push({ file: f, needsDecode: true, isRaw: RAW_EXTS.has(ext) });
    }
  }

  let skippedRawCount = 0;
  const saved = loadPersistedEditsMap();
  const parsed: PhotoItem[] = [];

  for (let idx = 0; idx < candidates.length; idx++) {
    const { file, needsDecode, isRaw } = candidates[idx];
    let previewUrl: string | null = null;
    let decodedBlob: Blob | null = null;

    if (needsDecode) {
      const decoded = await tryDecodeRawOrHeicViaDevServer(file);
      if (!decoded) {
        skippedRawCount++;
        continue;
      }
      previewUrl = decoded.url;
      decodedBlob = decoded.blob;
    } else {
      previewUrl = URL.createObjectURL(file);
    }

    const ext = (file.name.split('.').pop() || 'JPG').toUpperCase();
    let camera = isRaw ? 'Camera RAW' : 'Camera';
    let lens = '';
    let settings = `${(file.size / 1024 / 1024).toFixed(1)} MB`;
    let capturedAtMs = file.lastModified || Date.now() + idx * 1000;

    try {
      const exifTags = [
        'Model',
        'LensModel',
        'FocalLength',
        'FNumber',
        'ExposureTime',
        'ISO',
        'DateTimeOriginal',
      ];
      let meta = await exifr.parse(file, exifTags).catch(() => null);
      if (!meta && decodedBlob) {
        meta = await exifr.parse(decodedBlob, exifTags).catch(() => null);
      }
      if (meta) {
        if (meta.Model) camera = String(meta.Model);
        if (meta.LensModel) lens = String(meta.LensModel);
        const parts: string[] = [];
        if (meta.FocalLength) parts.push(`${Math.round(meta.FocalLength)}mm`);
        if (meta.FNumber) parts.push(`f/${meta.FNumber}`);
        if (meta.ExposureTime) {
          parts.push(
            meta.ExposureTime < 1
              ? `1/${Math.round(1 / meta.ExposureTime)}s`
              : `${meta.ExposureTime}s`,
          );
        }
        if (meta.ISO) parts.push(`ISO ${meta.ISO}`);
        if (parts.length) settings = parts.join(' · ');
        if (meta.DateTimeOriginal instanceof Date) {
          capturedAtMs = meta.DateTimeOriginal.getTime();
        }
      }
    } catch {
      // Non-EXIF PNG/WebP or unsupported maker header
    }

    const relPath = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    const id = `local_${file.name}_${file.size}_${file.lastModified}`;
    const hit = saved[id];

    parsed.push({
      id,
      name: file.name,
      path: relPath,
      src: previewUrl,
      ext,
      isRaw,
      camera,
      lens,
      settings,
      capturedAtMs,
      groupId: hit?.groupId ?? 'grp_1',
      flag: hit?.flag ?? 'none',
      stars: hit?.stars ?? 0,
      recipe: hit?.recipe ?? createDefaultRecipe(`rcp_${idx}`),
      aiHistory: [],
    });
  }

  parsed.sort((a, b) => a.capturedAtMs - b.capturedAtMs || a.name.localeCompare(b.name));

  // Auto-cluster into groups when gap between consecutive shots > 20 minutes
  let groupIndex = 1;
  let prevTime: number | null = null;
  const groupIds = new Set<string>();
  for (const p of parsed) {
    if (prevTime !== null && Math.abs(p.capturedAtMs - prevTime) > 20 * 60 * 1000) {
      groupIndex++;
    }
    p.groupId = `grp_${groupIndex}`;
    groupIds.add(p.groupId);
    prevTime = p.capturedAtMs;
  }

  const folderName =
    ((candidates[0]?.file as (File & { webkitRelativePath?: string }) | undefined)?.webkitRelativePath?.split('/')[0]) ||
    '本地导入项目';

  const groups: PhotoGroup[] = [
    { id: 'all', name: '全部照片' },
    ...Array.from(groupIds).map((gid, i) => ({
      id: gid,
      name: `场景组 ${i + 1}`,
    })),
  ];

  return { projectName: folderName, groups, photos: parsed, skippedRawCount };
}
