// node app.mjs URI LINES:WAIT... : logs LINES lines at once, waits WAIT ms, goes on with the next pair, then exits.
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import pino from 'pino';

const [uri, ...steps] = process.argv.slice(2);
const transport = pino.transport({
    target: fileURLToPath(new URL('../lib/index.js', import.meta.url)),
    options: { uri, collection: 'logs' },
});
await once(transport, 'ready');
const logger = pino(transport);

let line = 0;
for (const step of steps) {
    const [lines, wait] = step.split(':').map(Number);
    for (let i = 0; i < lines; i++) logger.info({ line: line++ }, 'line');
    await new Promise((resolve) => setTimeout(resolve, wait));
}

process.send({ exitingAt: Date.now() });
process.exit(0);
