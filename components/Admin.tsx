"use client";

import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import { utcToday } from "@/convex/lib/dates";
import { formatTime, messages } from "./labels";
import { LoanCard } from "./LoanCard";
import styles from "./page.module.scss";
import { Badge, Button, Empty, ErrorText, Loading, useAction } from "./ui";
import ui from "./ui.module.scss";

export function Admin() {
  const me = useQuery(api.users.me);
  if (!me) return <Loading />;
  // Hides the page only. The functions below check the role themselves.
  if (me.role !== "admin") return <Empty>This page is for admins.</Empty>;
  return (
    <div className={styles.page}>
      <h1>Admin</h1>
      <Problems />
      <Members />
      <Listings />
      <AllLoans />
    </div>
  );
}

function Problems() {
  const problems = useQuery(api.notifications.problems);
  const retry = useMutation(api.notifications.retry);
  const { busy, error, run } = useAction();
  return (
    <section>
      <h2 className={ui.sectionTitle}>Automation problems</h2>
      <ErrorText>{error}</ErrorText>
      {problems === undefined ? (
        <Loading />
      ) : problems.notifications.length + problems.runs.length === 0 ? (
        <Empty>No problems. Every message was delivered.</Empty>
      ) : (
        <ul className={ui.stack}>
          {problems.notifications.map((n) => (
            <li key={n._id} className={ui.row}>
              <span>
                {messages[n.type]}. <span className={ui.error}>{n.error}</span>
              </span>
              {n.type !== "loan.overdue" && (
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() => run(() => retry({ id: n._id }))}
                >
                  Send again
                </Button>
              )}
            </li>
          ))}
          {problems.runs.map((r) => (
            <li key={r._id} className={ui.row}>
              <span>
                Workflow “{r.workflowName}” stopped at “{r.failedNode}” (run{" "}
                {r.executionId})
              </span>
              <span className={ui.muted}>{formatTime(r.at)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Members() {
  const users = useQuery(api.users.list);
  const setTrusted = useMutation(api.users.setTrustedLender);
  const { busy, error, run } = useAction();
  return (
    <section>
      <h2 className={ui.sectionTitle}>Members</h2>
      <ErrorText>{error}</ErrorText>
      {users === undefined ? (
        <Loading />
      ) : (
        <ul className={ui.stack}>
          {users.map((user) => (
            <li key={user._id} className={ui.row}>
              <span>
                {user.name} {user.role === "admin" && <Badge>Admin</Badge>}{" "}
                {user.trustedLender && (
                  <Badge tone="good">Trusted lender</Badge>
                )}
              </span>
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() =>
                  run(() =>
                    setTrusted({
                      userId: user._id,
                      trusted: !user.trustedLender,
                    }),
                  )
                }
              >
                {user.trustedLender ? "Remove trusted mark" : "Mark as trusted"}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Listings() {
  const [today] = useState(() => utcToday());
  const tools = useQuery(api.tools.list, { today });
  const remove = useMutation(api.tools.removeAsAdmin);
  const { busy, error, run } = useAction();
  return (
    <section>
      <h2 className={ui.sectionTitle}>Listings</h2>
      <ErrorText>{error}</ErrorText>
      {tools === undefined ? (
        <Loading />
      ) : tools.length === 0 ? (
        <Empty>No tools are listed.</Empty>
      ) : (
        <ul className={ui.stack}>
          {tools.map((tool) => (
            <li key={tool._id} className={ui.row}>
              <span>
                <strong>{tool.name}</strong> from {tool.lenderName}
              </span>
              <Button
                variant="danger"
                disabled={busy}
                aria-label={`Remove ${tool.name}`}
                onClick={() => run(() => remove({ toolId: tool._id }))}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function AllLoans() {
  const [today] = useState(() => utcToday());
  const { results, status, loadMore } = usePaginatedQuery(
    api.loans.listAll,
    {},
    { initialNumItems: 20 },
  );
  return (
    <section>
      <h2 className={ui.sectionTitle}>All loans</h2>
      {status === "LoadingFirstPage" ? (
        <Loading />
      ) : results.length === 0 ? (
        <Empty>No loans yet.</Empty>
      ) : (
        <ul className={ui.stack}>
          {results.map((loan) => (
            <LoanCard
              key={loan._id}
              loan={loan}
              today={today}
              people={`${loan.lenderName} to ${loan.borrowerName}`}
            />
          ))}
        </ul>
      )}
      {status === "CanLoadMore" && (
        <Button variant="secondary" onClick={() => loadMore(20)}>
          Show more
        </Button>
      )}
    </section>
  );
}
