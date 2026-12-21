import test from 'node:test'; import assert from 'node:assert'; import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const SSO = require('../lib/owner-sso.js');
const J = await import('../integration/terangaresto/supabase/functions/_partage/jeton-proprietaire.ts');
const tr = SSO.generateKeyPair(), d221 = SSO.generateKeyPair();
test('TerangaResto (WebCrypto) signe → 221 Digital (Node) vérifie', async () => {
  const { jeton } = await J.signer('terangaresto', '221-digital', 'Proprio@Exemple.sn', tr.privateKeyPem);
  const v = SSO.verify(jeton, { expectedIssuer: 'terangaresto', expectedAudience: '221-digital', publicKeyPem: tr.publicKeyPem });
  assert.ok(v.ok, JSON.stringify(v)); assert.strictEqual(v.payload.sub, 'proprio@exemple.sn');
});
test('221 Digital (Node) signe → TerangaResto (WebCrypto) vérifie ; mauvaise clé refusée', async () => {
  const { token } = SSO.sign({ issuer: '221-digital', audience: 'terangaresto', subject: 'proprio@exemple.sn', privateKeyPem: d221.privateKeyPem });
  const ok = await J.verifier(token, '221-digital', 'terangaresto', d221.publicKeyPem); assert.ok(ok.ok, JSON.stringify(ok));
  const ko = await J.verifier(token, '221-digital', 'terangaresto', tr.publicKeyPem); assert.strictEqual(ko.raison, 'signature');
  const aud = await J.verifier(token, '221-digital', '221-digital', d221.publicKeyPem); assert.strictEqual(aud.raison, 'audience');
});
