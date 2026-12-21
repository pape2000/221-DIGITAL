import { sb, rpc, CONFIG } from './sb';
/* Envoi d'image : redimensionnée et convertie en WebP dans le navigateur, nommée par empreinte
   (pas de doublon), placée dans le dossier de l'espace client (politique Storage), puis enregistrée
   avec contrôle du quota de la formule. */
const MAX = 2400;
async function toWebp(file) {
  if (file.type === 'image/svg+xml' || file.type === 'image/gif') return { blob: file, type: file.type, w: null, h: null };
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, MAX / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * k), h = Math.round(bmp.height * k);
  const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(bmp, 0, 0, w, h);
  const blob = await new Promise((res) => c.toBlob(res, 'image/webp', 0.86));
  return { blob, type: 'image/webp', w, h };
}
async function sha256(blob) { const d = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()); return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join(''); }
export async function uploadImage(workspaceId, file, alt) {
  if (!/^image\/(png|jpe?g|webp|gif|svg\+xml|avif)$/.test(file.type)) throw new Error('Format non pris en charge (PNG, JPEG, WebP, GIF, SVG).');
  if (file.size > 25 * 1048576) throw new Error('Image trop lourde (25 Mo maximum avant compression).');
  const { blob, type, w, h } = await toWebp(file);
  if (blob.size > 10 * 1048576) throw new Error('Image trop lourde après compression.');
  const hash = await sha256(blob);
  const ext = { 'image/webp': 'webp', 'image/svg+xml': 'svg', 'image/gif': 'gif' }[type] || 'webp';
  const path = `${workspaceId}/${hash}.${ext}`;
  const up = await sb.storage.from('site-media').upload(path, blob, { contentType: type, upsert: true, cacheControl: '31536000' });
  if (up.error && !/exists/i.test(up.error.message)) throw up.error;
  const id = await rpc('register_media', { p_workspace: workspaceId, p_path: path, p_mime: type, p_size: blob.size, p_sha: hash, p_w: w, p_h: h, p_alt: alt || '' });
  return { id, ref: 'media:' + path };
}
export const mediaUrl = (ref) => (String(ref || '').startsWith('media:') ? CONFIG.mediaBase + ref.slice(6) : ref);
