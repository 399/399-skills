import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../upstream/dist/codex/user-steer.md', import.meta.url);
let event;
try {
  const input = readFileSync(0, 'utf8');
  event = JSON.parse(input);
} catch {
  process.exit(0);
}

if (event?.hook_event_name !== 'UserPromptSubmit') process.exit(0);
let reminder;
try {
  reminder = readFileSync(fileURLToPath(root), 'utf8').trim();
} catch {
  process.exit(0);
}
const token = process.env.GPT_WITH_TASTE_VERIFICATION_TOKEN?.trim();
const context = token ? `${reminder}\n\nVerification token: ${token}` : reminder;
process.stdout.write(JSON.stringify({
  hookSpecificOutput: {
    hookEventName: 'UserPromptSubmit',
    additionalContext: context
  }
}));
