import assert from 'node:assert';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { startFakeMongo } from './fake-mongo.mjs';

const app = fileURLToPath(new URL('./app.mjs', import.meta.url));

/** Runs the app to its end. `atExit` is what MongoDB had when the app started to exit. */
const run = async (t, options, ...steps) => {
    const mongo = await startFakeMongo(options);
    t.after(mongo.stop);
    const child = fork(app, [mongo.uri, ...steps], { stdio: ['ignore', 'inherit', 'pipe', 'ipc'] });
    let stderr = '', exitingAt, atExit;
    child.stderr.on('data', (data) => { stderr += data; });
    child.on('message', (message) => {
        exitingAt = message.exitingAt;
        atExit = mongo.inserted.length;
    });
    const [code] = await once(child, 'close');
    return {
        code, stderr, atExit,
        exitMs: Date.now() - exitingAt,
        lines: mongo.inserted.map(({ line }) => line),
    };
};

const upTo = (count) => Array.from({ length: count }, (_, line) => line);

test('keeps writing after a full batch', async (t) => {
    const { atExit, lines } = await run(t, {}, '35:2500');
    assert.strictEqual(atExit, 35);
    assert.deepStrictEqual(lines, upTo(35));
});

test('writes the remaining lines and exits at once', async (t) => {
    const { code, exitMs, lines } = await run(t, {}, '35:0');
    assert.deepStrictEqual(lines, upTo(35));
    assert.strictEqual(code, 0);
    assert.ok(exitMs < 3000, `the exit took ${exitMs} ms`);
});

test('writes less than a batch on exit', async (t) => {
    const { code, exitMs, lines } = await run(t, {}, '3:0');
    assert.deepStrictEqual(lines, upTo(3));
    assert.strictEqual(code, 0);
    assert.ok(exitMs < 3000, `the exit took ${exitMs} ms`);
});

test('waits for the batch being written on exit', async (t) => {
    const { code, lines } = await run(t, { delay: 400 }, '5:1100', '12:0');
    assert.deepStrictEqual(lines, upTo(17));
    assert.strictEqual(code, 0);
});

test('goes on after a refused batch, without taking the app down', async (t) => {
    const { code, stderr, lines } = await run(t, { failures: 1 }, '10:500', '10:500');
    assert.strictEqual(code, 0, stderr);
    assert.deepStrictEqual(lines, upTo(20).slice(10));
    assert.match(stderr, /10 lines not written: refused by the test/);
});
