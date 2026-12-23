/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  SIGNATURE_HEADER,
  TIMESTAMP_HEADER,
  sign,
  verify,
} from "./lib/signature";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const TODAY = "2027-03-10";
const OUT_SECRET = "test-secret-to-n8n";
const IN_SECRET = "test-secret-from-n8n";

const fetchMock = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(`${TODAY}T10:00:00Z`));
  vi.stubEnv("CLERK_JWT_ISSUER_DOMAIN", "https://test.clerk.accounts.dev");
  vi.stubEnv(
    "N8N_WEBHOOK_URL",
    "https://n8n.test/webhook/lendloop-loan-events",
  );
  vi.stubEnv("LENDLOOP_TO_N8N_SECRET", OUT_SECRET);
  vi.stubEnv("N8N_TO_LENDLOOP_SECRET", IN_SECRET);
  fetchMock.mockReset().mockImplementation(async () => new Response("{}"));
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function setup() {
  const t = convexTest(schema, modules);
  const person = async (name: string) => {
    const as = t.withIdentity({
      name,
      email: `${name.toLowerCase()}@example.com`,
      tokenIdentifier: `clerk|${name}`,
    });
    await as.mutation(api.users.sync, {});
    return as;
  };
  const lender = await person("Lena");
  const borrower = await person("Bo");
  const other = await person("Omar");
  const admin = await person("Ada");
  await t.mutation(internal.users.setRole, {
    email: "ada@example.com",
    role: "admin",
  });
  const toolId = await lender.mutation(api.tools.create, {
    name: "Cordless drill",
    category: "power-tools",
    condition: "good",
    description: "Two batteries",
  });
  const settle = () => t.finishAllScheduledFunctions(vi.runAllTimers);
  const ask = (
    as = borrower,
    startDate = "2027-03-11",
    endDate = "2027-03-13",
  ) => as.mutation(api.loans.request, { toolId, startDate, endDate });
  return { t, lender, borrower, other, admin, toolId, settle, ask };
}

type World = Awaited<ReturnType<typeof setup>>;

async function callFromN8n(
  t: World["t"],
  path: string,
  body: unknown,
  opts: { secret?: string; timestamp?: number; signedPath?: string } = {},
) {
  const raw = JSON.stringify(body);
  const timestamp = String(opts.timestamp ?? Date.now());
  return await t.fetch(path, {
    method: "POST",
    headers: {
      [TIMESTAMP_HEADER]: timestamp,
      [SIGNATURE_HEADER]: await sign(
        opts.secret ?? IN_SECRET,
        timestamp,
        `${opts.signedPath ?? path}.${raw}`,
      ),
    },
    body: raw,
  });
}

describe("permissions", () => {
  test("visitors see names and categories only", async () => {
    const { t } = await setup();
    expect(await t.query(api.tools.listPublic, { today: TODAY })).toEqual([
      { name: "Cordless drill", category: "power-tools" },
    ]);
    await expect(t.query(api.tools.list, { today: TODAY })).rejects.toThrow(
      "sign in",
    );
    await expect(t.query(api.loans.incoming, {})).rejects.toThrow("sign in");
  });

  test("no one sees another person's email", async () => {
    const { borrower, lender, admin, ask, settle } = await setup();
    await ask();
    await settle();
    const seen = JSON.stringify([
      await borrower.query(api.tools.list, { today: TODAY }),
      await borrower.query(api.loans.myRequests, {}),
      await lender.query(api.loans.incoming, {}),
      await admin.query(api.users.list, {}),
      await admin.query(api.loans.listAll, {
        paginationOpts: { numItems: 10, cursor: null },
      }),
    ]);
    expect(seen).not.toContain("@example.com");
  });

  test("only the owner edits or removes a tool", async () => {
    const { borrower, admin, toolId } = await setup();
    const fields = {
      name: "Mine now",
      category: "other" as const,
      condition: "worn" as const,
      description: "",
    };
    for (const as of [borrower, admin]) {
      await expect(
        as.mutation(api.tools.update, { toolId, ...fields }),
      ).rejects.toThrow("not found");
      await expect(as.mutation(api.tools.remove, { toolId })).rejects.toThrow(
        "not found",
      );
    }
  });

  test("only the lender answers a request or confirms a return", async () => {
    const { lender, borrower, other, ask } = await setup();
    const loanId = await ask();
    for (const as of [borrower, other]) {
      await expect(
        as.mutation(api.loans.respond, { loanId, approve: true }),
      ).rejects.toThrow("not found");
    }
    await lender.mutation(api.loans.respond, { loanId, approve: true });
    for (const as of [borrower, other]) {
      await expect(
        as.mutation(api.loans.markReturned, { loanId }),
      ).rejects.toThrow("not found");
    }
    await lender.mutation(api.loans.markReturned, { loanId });
  });

  test("only the borrower cancels, and strangers see nothing", async () => {
    const { lender, borrower, other, ask } = await setup();
    const loanId = await ask();
    for (const as of [lender, other]) {
      await expect(as.mutation(api.loans.cancel, { loanId })).rejects.toThrow(
        "not found",
      );
    }
    expect(await other.query(api.loans.myRequests, {})).toEqual([]);
    expect(await other.query(api.loans.incoming, {})).toEqual([]);
    await borrower.mutation(api.loans.cancel, { loanId });
  });

  test("admin functions reject everyone else", async () => {
    const { t, lender, admin, toolId } = await setup();
    const paginationOpts = { numItems: 10, cursor: null };
    const [user] = await admin.query(api.users.list, {});
    for (const as of [t, lender]) {
      await expect(as.query(api.users.list, {})).rejects.toThrow();
      await expect(
        as.query(api.loans.listAll, { paginationOpts }),
      ).rejects.toThrow();
      await expect(as.query(api.notifications.problems, {})).rejects.toThrow();
      await expect(
        as.mutation(api.tools.removeAsAdmin, { toolId }),
      ).rejects.toThrow();
      await expect(
        as.mutation(api.users.setTrustedLender, {
          userId: user._id,
          trusted: true,
        }),
      ).rejects.toThrow();
    }
  });

  test("signing in again never changes a role", async () => {
    const { admin, lender } = await setup();
    await admin.mutation(api.users.sync, {});
    await lender.mutation(api.users.sync, {});
    expect((await admin.query(api.users.me, {}))?.role).toBe("admin");
    expect((await lender.query(api.users.me, {}))?.role).toBe("user");
  });

  test("an admin can remove any tool and mark a trusted lender", async () => {
    const { admin, borrower, toolId, ask } = await setup();
    await ask();
    const lena = (await admin.query(api.users.list, {})).find(
      (u) => u.name === "Lena",
    )!;
    await admin.mutation(api.users.setTrustedLender, {
      userId: lena._id,
      trusted: true,
    });
    expect(
      (await borrower.query(api.tools.list, { today: TODAY }))[0].trustedLender,
    ).toBe(true);
    await admin.mutation(api.tools.removeAsAdmin, { toolId });
    expect(await borrower.query(api.tools.list, { today: TODAY })).toEqual([]);
    expect((await borrower.query(api.loans.myRequests, {}))[0].status).toBe(
      "declined",
    );
  });
});

describe("loan rules", () => {
  test.each([
    ["2027-03-09", "2027-03-11", "past"],
    ["2027-03-13", "2027-03-11", "on or after"],
    ["2027-03-11", "2027-04-10", "30 days"],
    ["2027-02-30", "2027-03-11", "valid"],
    ["tomorrow", "2027-03-11", "valid"],
  ])("rejects %s to %s", async (start, end, message) => {
    const { ask, borrower } = await setup();
    await expect(ask(borrower, start, end)).rejects.toThrow(message);
  });

  test("accepts exactly 30 days", async () => {
    const { ask, borrower } = await setup();
    await ask(borrower, "2027-03-11", "2027-04-09");
  });

  test("you can't borrow your own tool or ask twice", async () => {
    const { ask, lender } = await setup();
    await expect(ask(lender)).rejects.toThrow("your own tool");
    await ask();
    await expect(ask()).rejects.toThrow("already have an open request");
  });

  test("overlapping loans can't both be approved, back to back can", async () => {
    const { lender, borrower, other, ask } = await setup();
    const first = await ask(borrower, "2027-03-11", "2027-03-13");
    const clash = await ask(other, "2027-03-13", "2027-03-15");
    await lender.mutation(api.loans.respond, { loanId: first, approve: true });
    await expect(
      lender.mutation(api.loans.respond, { loanId: clash, approve: true }),
    ).rejects.toThrow("already lent out");
    await other.mutation(api.loans.cancel, { loanId: clash });
    const next = await ask(other, "2027-03-14", "2027-03-15");
    await lender.mutation(api.loans.respond, { loanId: next, approve: true });
  });

  test("a late tool stays unavailable until it is returned", async () => {
    const { lender, borrower, other, ask } = await setup();
    const late = await ask(borrower, "2027-03-10", "2027-03-11");
    await lender.mutation(api.loans.respond, { loanId: late, approve: true });
    vi.setSystemTime(new Date("2027-03-14T10:00:00Z"));
    const today = "2027-03-14";
    const next = await ask(other, today, "2027-03-15");
    expect((await other.query(api.tools.list, { today }))[0].available).toBe(
      false,
    );
    expect(await other.query(api.tools.listPublic, { today })).toEqual([]);
    await expect(
      lender.mutation(api.loans.respond, { loanId: next, approve: true }),
    ).rejects.toThrow("already lent out");
    await lender.mutation(api.loans.markReturned, { loanId: late });
    expect((await other.query(api.tools.list, { today }))[0].available).toBe(
      true,
    );
    await lender.mutation(api.loans.respond, { loanId: next, approve: true });
  });

  test("a request is answered once, and a loan is returned once", async () => {
    const { lender, borrower, ask } = await setup();
    const loanId = await ask();
    await expect(
      lender.mutation(api.loans.markReturned, { loanId }),
    ).rejects.toThrow("in progress");
    await lender.mutation(api.loans.respond, { loanId, approve: true });
    await expect(
      lender.mutation(api.loans.respond, { loanId, approve: false }),
    ).rejects.toThrow("already answered");
    await expect(
      borrower.mutation(api.loans.cancel, { loanId }),
    ).rejects.toThrow("open request");
    await lender.mutation(api.loans.markReturned, { loanId });
    await expect(
      lender.mutation(api.loans.markReturned, { loanId }),
    ).rejects.toThrow("in progress");
  });

  test("a tool on loan can't be removed by its owner", async () => {
    const { lender, toolId, ask } = await setup();
    const loanId = await ask();
    await lender.mutation(api.loans.respond, { loanId, approve: true });
    await expect(lender.mutation(api.tools.remove, { toolId })).rejects.toThrow(
      "on loan",
    );
    await lender.mutation(api.loans.markReturned, { loanId });
    await lender.mutation(api.tools.remove, { toolId });
  });
});

describe("messages to n8n", () => {
  test("each event is signed, minimal and sent to the right person", async () => {
    const { lender, ask, settle } = await setup();
    const loanId = await ask();
    await settle();
    await lender.mutation(api.loans.respond, { loanId, approve: true });
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://n8n.test/webhook/lendloop-loan-events");
    expect(JSON.parse(init.body)).toEqual({
      eventId: `loan.requested:${loanId}`,
      type: "loan.requested",
      to: "lena@example.com",
      toolName: "Cordless drill",
      startDate: "2027-03-11",
      endDate: "2027-03-13",
    });
    const timestamp = init.headers[TIMESTAMP_HEADER];
    expect(
      await verify(
        OUT_SECRET,
        timestamp,
        init.headers[SIGNATURE_HEADER],
        init.body,
        Number(timestamp),
      ),
    ).toBe(true);
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toMatchObject({
      type: "loan.approved",
      to: "bo@example.com",
    });
  });

  test("a failure is retried with the same event id", async () => {
    const { borrower, ask, settle } = await setup();
    fetchMock
      .mockResolvedValueOnce(new Response("", { status: 500 }))
      .mockRejectedValueOnce(new Error("offline"));
    await ask();
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    const ids = fetchMock.mock.calls.map(
      ([, init]) => JSON.parse(init.body).eventId,
    );
    expect(new Set(ids).size).toBe(1);
    const [loan] = await borrower.query(api.loans.myRequests, {});
    expect(loan.activity[0].status).toBe("sent");
  });

  test("it gives up after 5 tries and an admin can retry", async () => {
    const { admin, borrower, ask, settle } = await setup();
    fetchMock.mockImplementation(async () => new Response("", { status: 503 }));
    await ask();
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(5);
    const { notifications } = await admin.query(api.notifications.problems, {});
    expect(notifications).toMatchObject([{ error: "n8n answered 503" }]);
    const id = notifications[0]._id;
    await expect(
      borrower.mutation(api.notifications.retry, { id }),
    ).rejects.toThrow("admins");
    fetchMock.mockImplementation(async () => new Response("{}"));
    await admin.mutation(api.notifications.retry, { id });
    await settle();
    expect(
      (await admin.query(api.notifications.problems, {})).notifications,
    ).toEqual([]);
  });

  test("a delivery that was cut off is picked up again", async () => {
    const { t, borrower, ask, settle } = await setup();
    await ask();
    await settle();
    fetchMock.mockClear();
    await t.run(async (ctx) => {
      const n = (await ctx.db.query("notifications").first())!;
      await ctx.db.patch("notifications", n._id, {
        status: "pending",
        dueAt: Date.now(),
      });
    });
    await t.mutation(internal.notifications.resumeStalled, {});
    await settle();
    expect(fetchMock).not.toHaveBeenCalled();
    vi.setSystemTime(Date.now() + 6 * 60 * 1000);
    await t.mutation(internal.notifications.resumeStalled, {});
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(
      (await borrower.query(api.loans.myRequests, {}))[0].activity[0].status,
    ).toBe("sent");
  });
});

describe("calls from n8n", () => {
  const PATH = "/n8n/overdue-loans";

  async function overdue(w: World): Promise<Id<"loans">> {
    const loanId = await w.ask(w.borrower, "2027-03-10", "2027-03-11");
    await w.lender.mutation(api.loans.respond, { loanId, approve: true });
    await w.settle();
    vi.setSystemTime(new Date("2027-03-14T10:00:00Z"));
    return loanId;
  }

  test("rejects a missing, wrong, old or redirected signature", async () => {
    const { t } = await setup();
    expect((await t.fetch(PATH, { method: "POST", body: "{}" })).status).toBe(
      401,
    );
    expect(
      (await callFromN8n(t, PATH, {}, { secret: OUT_SECRET })).status,
    ).toBe(401);
    const old = Date.now() - 6 * 60 * 1000;
    expect((await callFromN8n(t, PATH, {}, { timestamp: old })).status).toBe(
      401,
    );
    expect(
      (await callFromN8n(t, PATH, {}, { signedPath: "/n8n/workflow-failure" }))
        .status,
    ).toBe(401);
    expect((await callFromN8n(t, PATH, {})).status).toBe(200);
  });

  test("a loan is overdue from the day after it ends, once a day", async () => {
    const w = await setup();
    const loanId = await overdue(w);
    const list = async () => (await callFromN8n(w.t, PATH, {})).json();
    const reminderKey = `loan.overdue:${loanId}:2027-03-14`;
    expect(await list()).toEqual({
      reminders: [
        {
          reminderKey,
          to: "bo@example.com",
          toolName: "Cordless drill",
          dueDate: "2027-03-11",
          daysOverdue: 3,
        },
      ],
    });

    const report = async (status: string) =>
      (
        await callFromN8n(w.t, "/n8n/reminder-status", { reminderKey, status })
      ).json();
    expect(await report("failed")).toEqual({ result: "recorded" });
    expect((await list()).reminders).toHaveLength(1);
    expect(await report("sent")).toEqual({ result: "recorded" });
    expect(await report("sent")).toEqual({ result: "duplicate" });
    expect(await report("failed")).toEqual({ result: "duplicate" });
    expect((await list()).reminders).toEqual([]);

    vi.setSystemTime(new Date("2027-03-15T10:00:00Z"));
    expect((await list()).reminders).toHaveLength(1);
    await w.lender.mutation(api.loans.markReturned, { loanId });
    expect((await list()).reminders).toEqual([]);
  });

  test("a loan is not overdue on its last day", async () => {
    const w = await setup();
    await overdue(w);
    vi.setSystemTime(new Date("2027-03-11T23:59:00Z"));
    expect(await (await callFromN8n(w.t, PATH, {})).json()).toEqual({
      reminders: [],
    });
  });

  test("bad input is refused", async () => {
    const { t } = await setup();
    const status = async (body: unknown) =>
      (await callFromN8n(t, "/n8n/reminder-status", body)).status;
    expect(await status([])).toBe(400);
    expect(await status({ reminderKey: "x", status: "maybe" })).toBe(400);
    expect(
      await status({
        reminderKey: "loan.overdue:nope:2027-03-14",
        status: "sent",
      }),
    ).toBe(404);
    expect(
      (await callFromN8n(t, PATH, { pad: "x".repeat(10_001) })).status,
    ).toBe(413);
  });

  test("a failed run is reported to admins once", async () => {
    const { t, admin } = await setup();
    const failure = {
      executionId: "42",
      workflowName: "Overdue",
      failedNode: "Send",
    };
    await callFromN8n(t, "/n8n/workflow-failure", failure);
    await callFromN8n(t, "/n8n/workflow-failure", failure);
    expect(
      (await admin.query(api.notifications.problems, {})).runs,
    ).toMatchObject([failure]);
  });
});
