import { useRef, useState } from 'react';
import { useApp } from '../lib/app';
import { sb, q, fmtBytes, fmtDate } from '../lib/sb';
import { uploadImage, mediaUrl } from '../lib/media';
import { Card, Btn, Empty, Loading, ErrorBox, useLoad, useAction, Modal, Input } from '../ui/kit';

export function useMedia(ws) {
  return useLoad(() => q(sb.from('media_assets').select('id, storage_path, mime, size_bytes, width, height, alt, created_at').eq('workspace_id', ws).order('created_at', { ascending: false })), [ws]);
}

export function UploadButton({ ws, onDone, label }) {
  const ref = useRef(); const [busy, run] = useAction();
  const onFiles = (files) => run(async () => { const out = []; for (const f of files) out.push(await uploadImage(ws, f)); onDone && onDone(out); return out; }, files.length > 1 ? files.length + ' images envoyées.' : 'Image envoyée.');
  return <><input ref={ref} type="file" accept="image/*" multiple hidden onChange={(e) => { const f = [...e.target.files]; e.target.value = ''; if (f.length) onFiles(f); }} /><Btn busy={busy} onClick={() => ref.current.click()}>{label || 'Envoyer des images'}</Btn></>;
}

/* Sélecteur utilisé par l'éditeur */
export function MediaPicker({ ws, onPick, onClose }) {
  const m = useMedia(ws);
  return <Modal title="Choisir une image" onClose={onClose} wide>
    <div className="row end"><UploadButton ws={ws} onDone={(l) => { m.reload(); if (l.length === 1) onPick(l[0].ref); }} /></div>
    {m.loading ? <Loading /> : <ErrorBox error={m.error} />}
    <div className="media-grid">{(m.data || []).map((x) => <button key={x.id} className="media-item" onClick={() => onPick('media:' + x.storage_path)}><img src={mediaUrl('media:' + x.storage_path)} alt={x.alt} loading="lazy" /></button>)}</div>
    {m.data && !m.data.length && <Empty title="Aucune image" text="Envoyez une image depuis votre appareil." />}
  </Modal>;
}

export function MediaPage() {
  const app = useApp(); const ws = app.workspace.id; const m = useMedia(ws); const [busy, run] = useAction(); const [edit, setEdit] = useState(null);
  return <>
    <div className="page-head"><h1>Médias</h1><UploadButton ws={ws} onDone={m.reload} /></div>
    <ErrorBox error={m.error} retry={m.reload} />
    <Card>{m.loading ? <Loading /> : m.data && m.data.length ? <div className="media-grid">{m.data.map((x) => (
      <figure key={x.id} className="media-item"><img src={mediaUrl('media:' + x.storage_path)} alt={x.alt} loading="lazy" /><figcaption>{fmtBytes(x.size_bytes)}{x.width ? ` · ${x.width}×${x.height}` : ''}<br />{fmtDate(x.created_at)}<div className="row sm"><button className="link" onClick={() => setEdit({ ...x })}>Texte alternatif</button><button className="link danger" onClick={() => confirm('Supprimer cette image ? Elle disparaîtra des pages qui l’utilisent après republication.') && run(async () => { await sb.storage.from('site-media').remove([x.storage_path]); await q(sb.from('media_assets').delete().eq('id', x.id)); m.reload(); }, 'Image supprimée.')}>Supprimer</button></div></figcaption></figure>))}</div>
      : <Empty title="Aucune image" text="Les images envoyées ici sont disponibles dans l’éditeur de tous vos sites." />}</Card>
    {edit && <Modal title="Texte alternatif" onClose={() => setEdit(null)}><p className="muted">Décrit l’image pour les personnes malvoyantes et les moteurs de recherche.</p><Input value={edit.alt} maxLength={300} onChange={(e) => setEdit({ ...edit, alt: e.target.value })} /><div className="row end"><Btn busy={busy} onClick={() => run(async () => { await q(sb.from('media_assets').update({ alt: edit.alt }).eq('id', edit.id)); setEdit(null); m.reload(); }, 'Enregistré.')}>Enregistrer</Btn></div></Modal>}
  </>;
}
