import fs from 'node:fs';
import path from 'node:path';

const FILES = [
  'vision_wasm_internal.js',
  'vision_wasm_internal.wasm',
  'vision_wasm_module_internal.js',
  'vision_wasm_module_internal.wasm',
];

const root = process.cwd();
const srcDir = path.join(root, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');
const destDir = path.join(root, 'public', 'mediapipe', 'wasm');

try {
  if (!fs.existsSync(srcDir)) {
    console.warn(`[copy-mediapipe-wasm] Source directory not found: ${srcDir} — client will use CDN fallback.`);
    process.exit(0);
  }
  fs.mkdirSync(destDir, { recursive: true });
  let copied = 0;
  for (const file of FILES) {
    const src = path.join(srcDir, file);
    const dest = path.join(destDir, file);
    if (!fs.existsSync(src)) {
      console.warn(`[copy-mediapipe-wasm] Missing file: ${src}`);
      continue;
    }
    fs.copyFileSync(src, dest);
    copied += 1;
  }
  console.log(`[copy-mediapipe-wasm] Copied ${copied}/${FILES.length} files to public/mediapipe/wasm/`);
} catch (err) {
  console.warn('[copy-mediapipe-wasm] Warning:', err?.message || err);
  process.exit(0);
}
