import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createPdfRenderer, signPdf } from '../dist/index.js';
import { loadAssets } from './fixtures.mjs';

test('embeds a real CMS signature that verifies against the signed PDF bytes', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'parsi-sign-'));
  try {
    const key = join(dir, 'key.pem');
    const cert = join(dir, 'cert.pem');
    const file = join(dir, 'signed.pdf');
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key,
      '-out', cert, '-subj', '/CN=Parsi PDF test', '-days', '1'], { stdio: 'pipe' });
    const renderer = await createPdfRenderer(await loadAssets());
    const original = await renderer.render({ title: 'صورت‌جلسه', blocks: [] });
    await assert.rejects(signPdf(original, () => new Uint8Array(20)), /detached DER CMS/);
    await assert.rejects(signPdf(original, content => execFileSync('openssl',
      ['cms', '-sign', '-binary', '-signer', cert, '-inkey', key, '-outform', 'DER', '-nodetach'],
      { input: content })), /detached DER CMS/);
    const signed = await signPdf(original, content => execFileSync('openssl',
      ['cms', '-sign', '-binary', '-signer', cert, '-inkey', key, '-outform', 'DER', '-md', 'sha256'],
      { input: content }), { name: 'کارشناس بازدید', reason: 'تأیید گزارش' });
    await writeFile(file, signed);
    const output = execFileSync('pdfsig', ['-nocert', file], { encoding: 'utf8' });
    assert.match(output, /Signature is Valid/u);
    assert.match(output, /Total document signed/u);
    await assert.rejects(signPdf(signed, () => new Uint8Array()), /already has a signature/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
