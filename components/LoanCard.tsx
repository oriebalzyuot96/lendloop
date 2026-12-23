"use client";

import type { FunctionReturnType } from "convex/server";
import type { ReactNode } from "react";
import type { api } from "@/convex/_generated/api";
import {
  formatDates,
  formatTime,
  loanStatuses,
  messages,
  type LoanStatus,
} from "./labels";
import styles from "./LoanCard.module.scss";
import { Badge, type Tone } from "./ui";
import ui from "./ui.module.scss";

export type Loan = FunctionReturnType<typeof api.loans.incoming>[number];

const tones: Record<LoanStatus, Tone> = {
  pending: "wait",
  approved: "good",
  declined: "bad",
  cancelled: "neutral",
  returned: "neutral",
};

const delivery = { pending: "sending", sent: "sent", failed: "not delivered" };

export function LoanCard({
  loan,
  people,
  today,
  children,
}: {
  loan: Loan;
  people: string;
  today: string;
  children?: ReactNode;
}) {
  const overdue = loan.status === "approved" && loan.endDate < today;
  return (
    <li className={styles.card}>
      <div className={styles.top}>
        <div className={ui.rowMain}>
          <h3>{loan.toolName}</h3>
          <p className={ui.muted}>
            {people}, {formatDates(loan.startDate, loan.endDate)}
          </p>
        </div>
        <Badge tone={overdue ? "bad" : tones[loan.status]}>
          {overdue ? "Overdue" : loanStatuses[loan.status]}
        </Badge>
        {children}
      </div>
      {loan.activity.length > 0 && (
        <details className={styles.messages}>
          <summary>Messages</summary>
          <ul>
            {loan.activity.map((item) => (
              <li key={item._id}>
                {messages[item.type]}: {delivery[item.status]},{" "}
                <span className={ui.muted}>{formatTime(item.at)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </li>
  );
}
