export interface Options<TItem> {
    /** Writes one batch. It must handle its own failures. */
    callback: (messages: TItem[]) => any | Promise<any>;
    cache?: TItem[];
    interval?: number;
    maxMessages?: number;
}


export const createMessageQueue = <TItem>({ callback, cache = [], interval = 1000, maxMessages = 10 }: Options<TItem>) => {
    // Batches are written one at a time and in order, so the last one settles after all the others.
    let lastBatch: Promise<void> = Promise.resolve();

    const sendMessages = () => {
        const messages = cache.splice(0, maxMessages);
        if (messages.length > 0) {
            lastBatch = lastBatch.then(() => callback(messages)).catch(() => undefined);
        }
        return lastBatch;
    };

    /** `done` asks for the next message: a full batch is written first, so messages do not pile up here. */
    const push = (message: TItem, done: () => void) => {
        cache.push(message);
        if (cache.length >= maxMessages) {
            sendMessages().then(done);
        } else {
            done();
        }
    };

    /** Writes what is left, and waits for the batches already on their way. */
    const flush = () => {
        while (cache.length > 0) sendMessages();
        return lastBatch;
    };

    const intervalID = setInterval(sendMessages, interval);

    const stop = () => clearInterval(intervalID);


    return {
        push,
        flush,
        stop
    };
};
