import { deleteAudit, getAudit } from "@/lib/pipeline";
import { BodyError, bodyErrorResponse, readJsonBody } from "@/lib/limits";
import { isValidAuditId, loadAudit, saveTodoLayout, setFavourite } from "@/lib/storage";
import { parseTodoLayout } from "@/lib/todo";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  const { id } = await params;
  if (!isValidAuditId(id)) return Response.json({ error: "Audit not found" }, { status: 404 });
  const rec = await getAudit(id);
  if (!rec) return Response.json({ error: "Audit not found" }, { status: 404 });
  return Response.json(rec, { headers: { "Cache-Control": "no-store" } });
}

/** Delete an audit (a running one is cancelled first). */
export async function DELETE(_req: Request, { params }: Ctx) {
  const { id } = await params;
  if (!isValidAuditId(id)) return Response.json({ error: "Audit not found" }, { status: 404 });
  const deleted = await deleteAudit(id);
  return deleted ? new Response(null, { status: 204 }) : Response.json({ error: "Audit not found" }, { status: 404 });
}

/**
 * Update an audit's own settings:
 * - { "favourite": true | false }
 * - { "todoLayout": { "order": [check ids], "hidden": [check ids] } }, or null to go back to the default order.
 */
export async function PATCH(req: Request, { params }: Ctx) {
  const { id } = await params;
  if (!isValidAuditId(id)) return Response.json({ error: "Audit not found" }, { status: 404 });
  let body: { favourite?: unknown; todoLayout?: unknown } | null;
  try {
    body = (await readJsonBody(req, 16 * 1024)) as { favourite?: unknown; todoLayout?: unknown } | null;
  } catch (e) {
    if (e instanceof BodyError) return bodyErrorResponse(e);
    throw e;
  }
  if (body && "todoLayout" in body) {
    const layout = body.todoLayout === null ? null : parseTodoLayout(body.todoLayout);
    if (body.todoLayout !== null && !layout) return Response.json({ error: "That to-do order isn't valid." }, { status: 400 });
    const result = await saveTodoLayout(id, layout);
    if (result === "missing") return Response.json({ error: "Audit not found" }, { status: 404 });
    if (result === "unfinished") return Response.json({ error: "The audit hasn't finished yet." }, { status: 409 });
    return Response.json({ id, todoLayout: layout });
  }
  if (typeof body?.favourite !== "boolean") return Response.json({ error: 'Send { "favourite": true } or { "favourite": false }' }, { status: 400 });
  if (!(await loadAudit(id))) return Response.json({ error: "Audit not found" }, { status: 404 });
  await setFavourite(id, body.favourite);
  return Response.json({ id, favourite: body.favourite });
}
