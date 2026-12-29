import assert from "node:assert";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";

// A separate process without tsx, which would load the build even with the wrong module type.
const runNode = (...args: string[]) =>
  execFileSync(process.execPath, args, {
    encoding: "utf-8",
    env: { ...process.env, NODE_OPTIONS: "" },
  }).trim();

describe("built package", () => {
  it("loads with require", () => {
    const code = 'console.log(typeof require("@efebia/fastify-auto-import").default)';
    assert.equal(runNode("--input-type=commonjs", "-e", code), "function");
  });

  it("loads with import", () => {
    const code = 'import plugin from "@efebia/fastify-auto-import"; console.log(typeof plugin)';
    assert.equal(runNode("--input-type=module", "-e", code), "function");
  });

  for (const field of ["main", "types"]) {
    it(`has an existing file in "${field}"`, () => {
      const path = JSON.parse(readFileSync("package.json", "utf-8"))[field];
      assert.ok(existsSync(path), `${path} does not exist`);
    });
  }

  for (const [options, url] of [
    [{}, "/hello"],
    [{ recursive: true }, "/hello"],
    [{ fileBasedRouting: true }, "/hello/hello"],
  ] as const) {
    it(`imports ES module routes when loaded with require, options ${JSON.stringify(options)}`, () => {
      assert.equal(runNode("fixtures/esm-app/app.cjs", JSON.stringify(options), url), "hi");
    });
  }
});
