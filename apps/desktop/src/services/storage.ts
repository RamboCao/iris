import type { IrisRecipe } from '@iris/color-engine';
import type { FlagState } from '../types/app';

export interface PersistedEditPayload {
  photoId: string;
  folderPath: string;
  recipe: IrisRecipe;
  flag: FlagState;
  stars: number;
  groupId: string;
}

const LOCAL_STORAGE_KEY = 'iris_local_edits_v1';

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

/**
 * Persists photo edits locally (Tauri SQLite in native desktop app,
 * or browser localStorage in Vite dev/web preview). Never writes files into source photo folders.
 */
export async function persistPhotoEdit(payload: PersistedEditPayload): Promise<void> {
  if (isTauriRuntime()) {
    try {
      const invoke = (window as unknown as {
        __TAURI_INTERNALS__: { invoke: (cmd: string, args: Record<string, unknown>) => Promise<unknown> };
      }).__TAURI_INTERNALS__.invoke;
      await invoke('persist_photo_edit', {
        edit: {
          photoId: payload.photoId,
          folderPath: payload.folderPath,
          recipeJson: JSON.stringify(payload.recipe),
          flag: payload.flag,
          stars: payload.stars,
          groupId: payload.groupId,
          updatedAtMs: Date.now(),
        },
      });
      return;
    } catch {
      // Fallback gracefully to localStorage if invoke fails
    }
  }

  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    const map: Record<string, PersistedEditPayload & { updatedAtMs: number }> = raw
      ? JSON.parse(raw)
      : {};
    map[payload.photoId] = { ...payload, updatedAtMs: Date.now() };
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors in private mode
  }
}

export function loadPersistedEditsMap(): Record<string, PersistedEditPayload> {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}
