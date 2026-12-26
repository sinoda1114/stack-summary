import { Hono } from "hono";
import { clientDocumentResponse, isClientDocumentPath } from "./client-document";
import { fail, ok } from "./http";
import { accessAuth } from "./middleware/access-auth";
import { originCheck } from "./middleware/origin-check";
import { registerArrangementRoutes } from "./routes/arrangement";
import { registerCategoryRoutes } from "./routes/categories";
import { registerExportRoutes } from "./routes/export";
import { registerImportRoutes } from "./routes/imports";
import { registerInquiryRoutes } from "./routes/inquiries";
import { registerInboxRoutes } from "./routes/inbox";
import { registerMemoRoutes } from "./routes/memos";
import { registerMentionRoutes } from "./routes/mentions";
import { registerOverviewRoutes } from "./routes/overview";
import { registerRelationRoutes } from "./routes/relations";
import { registerStatusRoutes } from "./routes/statuses";
import { registerSubcategoryRoutes } from "./routes/subcategories";
import { registerTechRoutes } from "./routes/techs";

export const app = new Hono<{ Bindings: Env }>();

app.use("*", async (c, next) => {
  if (isApiPath(c.req.path)) {
    return accessAuth(c, next);
  }
  await next();
  return;
});

app.use("/api/*", originCheck);

app.get("/api/health", (c) => {
  return c.json(ok({ ok: true }));
});

registerArrangementRoutes(app);
registerCategoryRoutes(app);
registerExportRoutes(app);
registerImportRoutes(app);
registerInquiryRoutes(app);
registerInboxRoutes(app);
registerMemoRoutes(app);
registerMentionRoutes(app);
registerOverviewRoutes(app);
registerRelationRoutes(app);
registerStatusRoutes(app);
registerTechRoutes(app);
registerSubcategoryRoutes(app);

app.onError((error, c) => {
  console.error(error);
  return c.json(
    fail("internal", "サーバーで問題が起きました。少し待ってからもう一度お試しください"),
    500,
  );
});

app.notFound(async (c) => {
  if (
    isDocumentMethod(c.req.method) &&
    !isApiPath(c.req.path) &&
    isClientDocumentPath(c.req.path)
  ) {
    return clientDocumentResponse(c.req.raw, c.env);
  }
  return c.json(fail("not_found", "見つかりません"), 404);
});

function isDocumentMethod(method: string): boolean {
  return method === "GET" || method === "HEAD";
}

function isApiPath(pathname: string): boolean {
  const path = pathname.toLowerCase();
  return path === "/api" || path.startsWith("/api/");
}
