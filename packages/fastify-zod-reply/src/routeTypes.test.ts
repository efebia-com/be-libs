import { describe, it } from "node:test";
import z from "zod/v4";
import { routeV4 } from "./routeV4";
import { sseRouteV4 } from "./sseRouteV4";

// Checked by `yarn typecheck`: an unused @ts-expect-error is an error.
describe("route types", () => {
  const schema = {
    Body: z.object({ count: z.number(), when: z.string().transform((value) => new Date(value)) }),
    Params: z.object({ id: z.string() }),
    Reply: z.object({
      200: z.object({ name: z.string() }),
      409: z.object({ message: z.literal("TAKEN") }),
    }),
  };

  it("infers request and reply", () => {
    routeV4(schema, async (request, reply) => {
      const count: number = request.body.count;
      const when: Date = request.body.when;
      return reply.ok({ name: `${request.params.id}${count}${when.toISOString()}` });
    });
  });

  it("rejects wrong handlers and schemas", () => {
    // @ts-expect-error name is a string
    routeV4(schema, async (_request, reply) => reply.ok({ name: 1 }));
    // @ts-expect-error the body has no `missing`
    routeV4(schema, async (request, reply) => reply.ok({ name: request.body.missing }));
    // @ts-expect-error the 409 message is a literal
    routeV4(schema, async (_request, reply) => reply.conflict({ message: "OTHER" }));
    // @ts-expect-error not a Zod schema
    const notZod: Parameters<typeof routeV4>[0] = { Body: { count: 1 }, Reply: z.object({ 200: z.string() }) };
    void notZod;
  });

  it("requires a valid SSE reply", () => {
    sseRouteV4({ Body: schema.Body, Reply: z.object({ SSE: z.object({ data: z.string() }) }) }, async (request, reply) => {
      const count: number = request.body.count;
      await reply.sse({
        stream: (async function* () {
          yield { data: `${count}` };
        })(),
      });
    });
    // @ts-expect-error an SSE event needs `data`
    const noData: Parameters<typeof sseRouteV4>[0] = { Reply: z.object({ SSE: z.object({ event: z.string() }) }) };
    void noData;
  });
});
