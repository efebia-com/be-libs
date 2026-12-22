import net from 'node:net';
import { BSON } from 'mongodb';

const hello = () => ({
    ok: 1, helloOk: true, ismaster: true, isWritablePrimary: true, readOnly: false, connectionId: 1,
    minWireVersion: 0, maxWireVersion: 21, localTime: new Date(), logicalSessionTimeoutMinutes: 30,
    maxBsonObjectSize: 16777216, maxMessageSizeBytes: 48000000, maxWriteBatchSize: 100000,
});

const OP_REPLY = 1, OP_QUERY = 2004, OP_MSG = 2013;

const reply = (opCode, responseTo, prefix, document) => {
    const body = Buffer.concat([prefix, BSON.serialize(document)]);
    const header = Buffer.alloc(16);
    header.writeInt32LE(16 + body.length, 0);
    header.writeInt32LE(responseTo, 8);
    header.writeInt32LE(opCode, 12);
    return Buffer.concat([header, body]);
};

/** The command of an OP_MSG, with the documents that travel beside it. */
const parse = (message) => {
    let command = {}, offset = 20;
    const documents = [];
    while (offset < message.length) {
        const kind = message[offset++];
        const end = offset + message.readInt32LE(offset);
        if (kind === 0) {
            command = BSON.deserialize(message.subarray(offset, end));
        } else {
            let at = message.indexOf(0, offset + 4) + 1;
            while (at < end) {
                const size = message.readInt32LE(at);
                documents.push(BSON.deserialize(message.subarray(at, at + size)));
                at += size;
            }
        }
        offset = end;
    }
    return { command, documents: [...(command.documents ?? []), ...documents] };
};

/** A MongoDB that keeps the inserted documents. `delay` slows each insert, the first `failures` are refused. */
export const startFakeMongo = async ({ delay = 0, failures = 0 } = {}) => {
    const inserted = [];
    const sockets = new Set();

    const answer = async (socket, message) => {
        const id = message.readInt32LE(4);
        if (message.readInt32LE(12) === OP_QUERY) {
            const prefix = Buffer.alloc(20);
            prefix.writeInt32LE(8, 0);
            prefix.writeInt32LE(1, 16);
            return socket.write(reply(OP_REPLY, id, prefix, hello()));
        }
        const { command, documents } = parse(message);
        let document = { ok: 1 };
        if (command.hello || command.ismaster) document = hello();
        if (command.insert) {
            if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
            if (failures > 0) {
                failures--;
                document = { ok: 0, code: 8000, errmsg: 'refused by the test' };
            } else {
                inserted.push(...documents);
                document = { ok: 1, n: documents.length };
            }
        }
        if (!socket.destroyed) socket.write(reply(OP_MSG, id, Buffer.alloc(5), document));
    };

    const server = net.createServer((socket) => {
        let pending = Buffer.alloc(0);
        sockets.add(socket);
        socket.on('error', () => {});
        socket.on('close', () => sockets.delete(socket));
        socket.on('data', (data) => {
            pending = Buffer.concat([pending, data]);
            while (pending.length >= 16 && pending.length >= pending.readInt32LE(0)) {
                const length = pending.readInt32LE(0);
                answer(socket, pending.subarray(0, length));
                pending = pending.subarray(length);
            }
        });
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

    return {
        uri: `mongodb://127.0.0.1:${server.address().port}/logs`,
        inserted,
        stop: () => {
            for (const socket of sockets) socket.destroy();
            return new Promise((resolve) => server.close(resolve));
        },
    };
};
