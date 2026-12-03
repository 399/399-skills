import { atomicJson, dataDirectory, handleHook } from './runtime.mjs';
import { join } from 'node:path';

const limit = 8 * 1024 * 1024;
let bytes = 0;
const chunks = [];
let protocolStarted = false;
process.stdout.on('error', () => {});

async function emit(value) {
  protocolStarted = true;
  await new Promise((resolve, reject) => {
    process.stdout.write(JSON.stringify(value) + '\n', error => error ? reject(error) : resolve());
  });
}

try {
  for await (const chunk of process.stdin) {
    bytes += chunk.length;
    if (bytes > limit) throw new Error('input_too_large');
    chunks.push(chunk);
  }
  const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  await handleHook(input, { emit });
} catch (error) {
  const known = new Set(['input_too_large', 'input_invalid', 'session_id_invalid', 'config_invalid',
    'asset_empty', 'state_read_failed', 'state_write_failed']);
  const code = error instanceof SyntaxError ? 'json_invalid' :
    known.has(error.message) ? error.message : 'hook_failed';
  process.stderr.write(`[taste-zcode] ${code}\n`);
  try {
    await atomicJson(join(dataDirectory(), 'last-error.json'), {
      observedAt: new Date().toISOString(), code,
    });
  } catch {
    process.stderr.write('[taste-zcode] error_record_unavailable\n');
  }
  if (!protocolStarted) await emit({}).catch(() => {});
}
