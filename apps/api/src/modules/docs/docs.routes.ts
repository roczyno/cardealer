import { buildOpenApiDocument } from "@cardealer/contracts/openapi";
import { Router } from "express";
import swaggerUi from "swagger-ui-express";

/** Serves the OpenAPI document built from the contracts, and Swagger UI on top of it. */
export function docsRoutes(): Router {
  const document = buildOpenApiDocument();
  const router = Router();
  router.get("/openapi.json", (_req, res) => {
    res.json(document);
  });
  router.use("/docs", swaggerUi.serve, swaggerUi.setup(document, { customSiteTitle: "CarDealer API docs" }));
  return router;
}
