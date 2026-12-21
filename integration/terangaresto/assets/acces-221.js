/* TerangaResto — accès privé vers l'administration propriétaire de 221 Digital (niveau « admin »).
   À ajouter à la fin de assets/js/admin/02-session-donnees.js, puis lancer node tools/maj-versions.js.
   La flèche et le double-clic ne sont que des raccourcis : l'autorisation est décidée par le serveur
   (fonction acces-221). Le menu n'apparaît que si le serveur répond « autorisé ». */
async function trAcces221Appel(action){
  const {data:{session}}=await supabaseClient.auth.getSession();
  if(!session) return {ok:false};
  const {data,error}=await supabaseClient.functions.invoke('acces-221',{body:{action},headers:{Authorization:`Bearer ${session.access_token}`}});
  return error?{ok:false}:(data||{ok:false});
}
async function trAcces221Ouvrir(){
  const r=await trAcces221Appel('emettre');
  if(!r||!r.ok||!r.token||!r.action){ if(typeof trAdminSetNotice==='function') trAdminSetNotice('Accès 221 Digital refusé ou indisponible.',true); return; }
  const f=document.createElement('form'); f.method='POST'; f.action=r.action; f.style.display='none';
  const i=document.createElement('input'); i.type='hidden'; i.name='token'; i.value=r.token; f.appendChild(i);
  document.body.appendChild(f); f.submit();
}
async function trAcces221Init(){
  const zone=document.getElementById('trAcces221'); const logo=document.querySelector('#view-admin-console .tr-admin-brand-mark');
  if(!zone||zone.dataset.pret) return; zone.dataset.pret='1';
  const r=await trAcces221Appel('statut').catch(()=>({ok:false}));
  if(!r||!r.autorise) return;                                  // invisible pour tout autre compte
  zone.hidden=false;
  const bouton=zone.querySelector('.tr-acces-fleche'), menu=zone.querySelector('.tr-acces-menu');
  bouton.addEventListener('click',(e)=>{e.stopPropagation(); const o=menu.hidden; menu.hidden=!o; bouton.setAttribute('aria-expanded',String(o));});
  document.addEventListener('click',(e)=>{ if(!zone.contains(e.target)){ menu.hidden=true; bouton.setAttribute('aria-expanded','false'); } });
  zone.querySelector('.tr-acces-221').addEventListener('click',trAcces221Ouvrir);
  if(logo){ logo.addEventListener('dblclick',(e)=>{ e.preventDefault(); trAcces221Ouvrir(); }); logo.title='Double-clic : administration 221 Digital'; }
}
