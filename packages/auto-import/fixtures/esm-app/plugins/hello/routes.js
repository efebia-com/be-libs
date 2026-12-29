export default async (fastify) => {
  fastify.get("/hello", async () => "hi");
};
