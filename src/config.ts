/// <reference types="vite/client" />

export const IS_DEV_BUILD = import.meta.env.DEV;

const PROD_PREVIEW_KEY = 'iherd_prod_preview_v1';

function readInitialProdPreview(): boolean {
  if (!IS_DEV_BUILD) return true;
  try {
    const params = new URLSearchParams(window.location.search);
    const mode = params.get('mode');
    if (mode === 'prod') return true;
    if (mode === 'dev') return false;
    return window.localStorage.getItem(PROD_PREVIEW_KEY) === '1';
  } catch {
    return false;
  }
}

let prodPreviewEnabled = readInitialProdPreview();

export function isProdMode(): boolean {
  return !IS_DEV_BUILD || prodPreviewEnabled;
}

export function isDebugLevelSwitcherEnabled(): boolean {
  return !isProdMode();
}

export function toggleProdPreview(): boolean {
  if (!IS_DEV_BUILD) return true;
  prodPreviewEnabled = !prodPreviewEnabled;
  try {
    window.localStorage.setItem(PROD_PREVIEW_KEY, prodPreviewEnabled ? '1' : '0');
  } catch {
    // Ignore storage errors in restricted contexts
  }
  return prodPreviewEnabled;
}
