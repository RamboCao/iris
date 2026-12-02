import type { IrisRecipe } from '@iris/color-engine';

export type FlagState = 'none' | 'pick' | 'reject';
export type ViewMode = 'grid' | 'single' | 'split' | 'side' | 'multi';
export type RightTab = 'ai' | 'edit' | 'mask' | 'crop';
export type EditSubTab = 'light' | 'curve' | 'color' | 'cal';

export interface AIEditRecord {
  id: string;
  mode?: 'color_grade' | 'pixel_edit';
  prompt: string;
  summary: string;
  explanation?: string;
  modelUsed?: string;
  tokensUsed?: number;
  referenceUsed?: boolean;
  beforeRecipe: IrisRecipe;
  beforeSrc?: string;
  createdAt: number;
}

export interface PhotoItem {
  id: string;
  name: string;
  path: string;
  src: string;
  /** Original untouched image URL preserved whenever AI pixel editing creates a new layer */
  originalSrc?: string;
  ext: string;
  isRaw: boolean;
  camera: string;
  lens: string;
  settings: string;
  capturedAtMs: number;
  groupId: string;
  flag: FlagState;
  stars: number;
  isKeyframe?: boolean;
  recipe: IrisRecipe;
  aiHistory: AIEditRecord[];
}

export interface PhotoGroup {
  id: string;
  name: string;
  isTimelapse?: boolean;
}

export interface SavedPreset {
  id: string;
  name: string;
  tag: string;
  recipe: IrisRecipe;
}
