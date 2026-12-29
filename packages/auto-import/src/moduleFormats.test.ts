import assert from "node:assert";
import { execFileSync } from "node:child_process";
import { describe, it } from "node:test";

// A separate process without tsx, which would load the build even with the wrong module type.
const run = (inputType: "commonjs" | "module", code: string) =>
  execFileSync(process.execPath, [`--input-type=${inputType}`, "-e", code], {
    encoding: "utf-8",
    env: { ...process.env, NODE_OPTIONS: "" },
  }).trim();

describe("built package", () => {
  it("loads with require", () => {
    assert.equal(run("commonjs", 'console.log(typeof require("@efebia/fastify-auto-import").default)'), "function");
  });

  it("loads with import", () => {
    assert.equal(run("module", 'import plugin from "@efebia/fastify-auto-import"; console.log(typeof plugin)'), "function");
  });
});
