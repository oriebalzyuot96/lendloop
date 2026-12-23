import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import { env, httpAction, type ActionCtx } from "./_generated/server";
import { utcToday } from "./lib/dates";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, verify } from "./lib/signature";

const MAX_BODY = 10_000;
const http = httpRouter();

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

/** An endpoint for n8n. The handler runs only for a valid, recent signature. */
function n8nEndpoint(
  path: string,
  handler: (ctx: ActionCtx, body: Record<string, unknown>) => Promise<Response>,
) {
  http.route({
    path,
    method: "POST",
    handler: httpAction(async (ctx, request) => {
      const raw = await request.text();
      if (raw.length > MAX_BODY) return json({ error: "Too large" }, 413);
      const trusted = await verify(
        env.N8N_TO_LENDLOOP_SECRET,
        request.headers.get(TIMESTAMP_HEADER),
        request.headers.get(SIGNATURE_HEADER),
        // The path is signed too, so a request can't be replayed elsewhere.
        `${path}.${raw}`,
      );
      if (!trusted) return json({ error: "Unauthorized" }, 401);

      let body: unknown;
      try {
        body = JSON.parse(raw);
      } catch {
        return json({ error: "Invalid JSON" }, 400);
      }
      if (typeof body !== "object" || body === null || Array.isArray(body)) {
        return json({ error: "Invalid body" }, 400);
      }
      return await handler(ctx, body as Record<string, unknown>);
    }),
  });
}

n8nEndpoint("/n8n/overdue-loans", async (ctx) => {
  const reminders = await ctx.runQuery(internal.reminders.due, {
    today: utcToday(),
  });
  return json({ reminders });
});

n8nEndpoint("/n8n/reminder-status", async (ctx, { reminderKey, status }) => {
  if (
    typeof reminderKey !== "string" ||
    (status !== "sent" && status !== "failed")
  ) {
    return json({ error: "Invalid body" }, 400);
  }
  const result = await ctx.runMutation(internal.reminders.record, {
    reminderKey,
    status,
  });
  return result === "unknown"
    ? json({ error: "Unknown reminder" }, 404)
    : json({ result });
});

n8nEndpoint("/n8n/workflow-failure", async (ctx, body) => {
  const { executionId, workflowName, failedNode } = body;
  if (
    typeof executionId !== "string" ||
    typeof workflowName !== "string" ||
    typeof failedNode !== "string"
  ) {
    return json({ error: "Invalid body" }, 400);
  }
  await ctx.runMutation(internal.reminders.recordWorkflowFailure, {
    executionId: executionId.slice(0, 100),
    workflowName: workflowName.slice(0, 100),
    failedNode: failedNode.slice(0, 100),
  });
  return json({ result: "recorded" });
});

export default http;
