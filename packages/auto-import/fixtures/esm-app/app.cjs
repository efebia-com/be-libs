const { pathToFileURL } = require("node:url");
const fastify = require("fastify");
const autoImport = require("@efebia/fastify-auto-import").default;

const [options, url] = process.argv.slice(2);

(async () => {
  const app = fastify();
  await app.register(autoImport, {
    directory: "plugins",
    startingDirectory: pathToFileURL(__filename).href,
    ...JSON.parse(options),
  });
  console.log((await app.inject(url)).body);
})();
