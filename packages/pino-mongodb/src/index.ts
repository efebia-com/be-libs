import { MongoClient, type MongoClientOptions } from 'mongodb';
import build from 'pino-abstract-transport';
import { finished, Writable } from 'stream';
import log from './log.js';
import { createMessageQueue, type Options as QueueOptions } from './queue.js';

export type Options = {
    uri?: string;
    database?: string;
    collection?: string;
    unified?: boolean;
    clientOptions?: MongoClientOptions;
    onError?: (messages: unknown[], error: unknown) => void;
} & ({ queueOptions?: Omit<QueueOptions<unknown>, 'callback'>; } | { immediate: true})

export const defaultOption: Options = {
    uri: 'mongodb://localhost:27017/logs',
    collection: 'logs',
    unified: false,
    queueOptions: {
        cache: [],
        interval: 1000,
        maxMessages: 10
    }
};

const bulkTransport = async (opts: Options) => {

    const {
        uri,
        database: databaseName,
        collection: collectionName,
        clientOptions,
        queueOptions,
        onError
    } = { ...defaultOption, ...opts };

    const isImmediate = 'immediate' in opts && opts.immediate;

    if (!uri) throw new Error(`@efebia/pino-mongodb: URI_NOT_SPECIFIED`);
    if (!collectionName) throw new Error(`@efebia/pino-mongodb: COLLECTION_NAME_NOT_SPECIFIED`);


    const client = new MongoClient(uri, clientOptions);
    await client.connect();

    const db = client.db(databaseName);
    const collection = db.collection(collectionName);

    if (isImmediate) {
        return build(async (source) => {
            for await (let obj of source) {
                await collection.insertOne(log(obj), { forceServerObjectId: true }).catch((e) => {
                    if (e instanceof Error) {
                        console.error(e);
                    }
                })
            }
        }, {
            async close (_err) {
                await client.close();
            }
        });
    }

    const messageQueue = createMessageQueue({
        callback: (messages) => collection.bulkWrite(messages.map(e => ({
            insertOne: {
                document: log(e)
            }
        })), { forceServerObjectId: true }).catch((e) => {
            // Never fail the stream: it would stop every later line. Only the message, as the error holds the lines.
            if (onError) onError(messages, e);
            else console.error(`@efebia/pino-mongodb: ${messages.length} lines not written: ${e instanceof Error ? e.message : e}`);
        }),
        ...queueOptions
    });

    const stream = new Writable({
        objectMode: true,
        autoDestroy: true,
        write(chunk, _encoding, callback) {
            messageQueue.push(chunk, () => callback());
        },
        final(callback) {
            messageQueue.flush().then(() => callback());
        },
        destroy(err, callback) {
            messageQueue.stop();
            client.close().then(() => callback(err), callback);
        }
    });


    return build((source) => {
        source.pipe(stream);
    }, {
        close (err, cb) {
            finished(stream, () => cb(err));
            stream.end();
        }
    });
};

export default bulkTransport;