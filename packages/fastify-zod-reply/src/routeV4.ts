/* eslint-disable @typescript-eslint/no-explicit-any */
import { z } from "zod/v4";
import { FastifyZodReplyError } from "./error.js";
import { buildZodJsonSchemaParams, findStatusCode, mapZodError, parse, parseStrict, strictifySchema } from "./routeHelpers.js";
import { sendValidationError, ValidationErrorFormatter, ValidationSource } from "./validationError.js";
import { APIHandler, APIOptions, RouteSecurity, RouteTag } from "./types.js";

// Core types on purpose: `z.ZodTypeAny` makes TypeScript expand every method of every route schema.
export type BaseZodV4Schema = {
  Body?: z.core.$ZodType;
  Params?: z.core.$ZodType;
  Query?: z.core.$ZodType;
  Headers?: z.core.$ZodType;
  Reply: z.core.$ZodObject<{
    [key: string | number]: z.core.$ZodType;
  }>;
  Security?: RouteSecurity[keyof RouteSecurity][];
  Tags?: (keyof RouteTag)[];
  Description?: string;
  Summary?: string;
  Notes?: string;
};

type ErrorReplyFallback<TReply> = {
  [K in Exclude<400 | 401 | 403 | 404 | 406 | 409 | 500, keyof TReply>]?: { message: string };
};

export type FastifyZodV4Schema<TZodSchema extends BaseZodV4Schema> = {
  Body: TZodSchema["Body"] extends z.core.$ZodType ? z.output<TZodSchema["Body"]> : undefined;
  Params: TZodSchema["Params"] extends z.core.$ZodType ? z.output<TZodSchema["Params"]> : undefined;
  Querystring: TZodSchema["Query"] extends z.core.$ZodType ? z.output<TZodSchema["Query"]> : undefined;
  Reply: TZodSchema["Reply"] extends z.core.$ZodType
    ? z.input<TZodSchema["Reply"]> & ErrorReplyFallback<z.input<TZodSchema["Reply"]>>
    : undefined;
};

export type RouteV4Options = {
  /**
   * Set strict mode.
   * If true, it applies to body, query, params and headers.
   * If an object is passed, you can make it more granular
   */
  strict?: boolean | { body: boolean; query: boolean; params: boolean; headers: boolean };
  /**
   * Builds the reply sent when request validation fails.
   * Precedence: route option, then this factory option, then the plugin option, then the built-in text formatter.
   */
  validationErrorFormatter?: ValidationErrorFormatter;
};

export const createRouteV4 =
  <RequestAugmentation extends object = {}, ReplyAugmentation extends object = {}>({
    strict: globalStrict = false,
    validationErrorFormatter: globalFormatter,
  }: RouteV4Options = {}) =>
  <TSchema extends BaseZodV4Schema, FastifySchema extends FastifyZodV4Schema<TSchema> = FastifyZodV4Schema<TSchema>>(
    schema: TSchema,
    handler: NoInfer<APIHandler<FastifySchema, RequestAugmentation, ReplyAugmentation>>,
    /**
     * If set, these options will override the global route options
     */
    options?: RouteV4Options,
  ): APIOptions<FastifySchema> & {
    handler: APIHandler<FastifySchema>;
  } => {
    const validationErrorFormatter = options?.validationErrorFormatter ?? globalFormatter;
    const strict = typeof options?.strict !== "undefined" ? options?.strict : globalStrict;

    // `partial()` is not part of the core type
    const replySchema = schema.Reply as z.ZodObject;

    const finalResult: {
      body?: Record<string, unknown>;
      params?: Record<string, unknown>;
      querystring?: Record<string, unknown>;
      headers?: Record<string, unknown>;
      response?: Record<number, unknown>;
      security?: any;
      summary?: string;
      description?: string;
      notes?: string;
    } = {
      ...(schema.Body && {
        body: z.toJSONSchema(strictifySchema(schema.Body, parseStrict("body", strict)), buildZodJsonSchemaParams('input')),
      }),
      ...(schema.Params && {
        params: z.toJSONSchema(strictifySchema(schema.Params, parseStrict("params", strict)), buildZodJsonSchemaParams('input')),
      }),
      ...(schema.Query && {
        querystring: z.toJSONSchema(strictifySchema(schema.Query, parseStrict("query", strict)), buildZodJsonSchemaParams('input')),
      }),
      ...(schema.Headers && {
        headers: z.toJSONSchema(strictifySchema(schema.Headers, parseStrict("headers", strict)), buildZodJsonSchemaParams('input')),
      }),
      response: (
        z.toJSONSchema(replySchema.partial(), buildZodJsonSchemaParams('output')) as { properties: Record<number, unknown> }
      )["properties"],
      ...(schema.Security && { security: schema.Security }),
      ...(schema.Tags && { tags: schema.Tags }),
      ...(schema.Description && { description: schema.Description }),
      ...(schema.Summary && { summary: schema.Summary }),
      ...(schema.Notes && { notes: schema.Notes }),
    };

    return {
      schema: finalResult,
      //@ts-ignore
      handler,
      preHandler: async (request, reply) => {
        const results = await Promise.all([
          ...(schema.Body ? [parse(schema.Body, request.body, "body")] : []),
          ...(schema.Params ? [parse(schema.Params, request.params, "params")] : []),
          ...(schema.Query ? [parse(schema.Query, request.query, "query")] : []),
        ]);

        for (const result of results) {
          if (!result.success) {
            return sendValidationError(request, reply, result.error.issues, result.tag as ValidationSource, validationErrorFormatter);
          }
        }

        request.body = (results.find((r) => r.tag === "body") as any)?.data || {};
        request.params = (results.find((r) => r.tag === "params") as any)?.data || {};
        request.query = (results.find((r) => r.tag === "query") as any)?.data || {};
      },
      preSerialization: (request, reply, payload, done) => {
        const foundSchema = findStatusCode(reply.statusCode, Object.entries(replySchema.shape));
        if (!foundSchema) {
          if (reply.statusCode >= 400) return done(null, payload);
          request.log.warn(
            `[@efebia/fastify-zod-reply]: Reply schema of: ${request.routeOptions.url} does not have the specified status code: ${reply.statusCode}.`,
          );
          return done(
            new FastifyZodReplyError(
              `Reply schema of: ${request.routeOptions.url} does not have the specified status code: ${reply.statusCode}.`,
              500,
            ),
          );
        }
        const serialized = (foundSchema[1] as z.ZodType).safeParse(payload);
        if (serialized.success) {
          return done(null, serialized.data);
        }
        return done(new FastifyZodReplyError(mapZodError(serialized.error, "reply"), 500));
      },
    };
  };

export const routeV4 = createRouteV4({ strict: false });
