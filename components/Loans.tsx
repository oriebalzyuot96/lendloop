"use client";

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import { utcToday } from "@/convex/lib/dates";
import { LoanCard, type Loan } from "./LoanCard";
import styles from "./page.module.scss";
import { Button, Empty, ErrorText, Loading, useAction } from "./ui";
import ui from "./ui.module.scss";

export function Loans() {
  const [today] = useState(() => utcToday());
  const incoming = useQuery(api.loans.incoming);
  const mine = useQuery(api.loans.myRequests);

  return (
    <div className={styles.page}>
      <h1>Loans</h1>
      <section>
        <h2 className={ui.sectionTitle}>Incoming requests</h2>
        {incoming === undefined ? (
          <Loading />
        ) : incoming.length === 0 ? (
          <Empty>No one has asked for one of your tools yet.</Empty>
        ) : (
          <ul className={ui.stack}>
            {incoming.map((loan) => (
              <Incoming key={loan._id} loan={loan} today={today} />
            ))}
          </ul>
        )}
      </section>
      <section>
        <h2 className={ui.sectionTitle}>My requests</h2>
        {mine === undefined ? (
          <Loading />
        ) : mine.length === 0 ? (
          <Empty>You haven&apos;t asked to borrow anything yet.</Empty>
        ) : (
          <ul className={ui.stack}>
            {mine.map((loan) => (
              <Mine key={loan._id} loan={loan} today={today} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Incoming({ loan, today }: { loan: Loan; today: string }) {
  const respond = useMutation(api.loans.respond);
  const markReturned = useMutation(api.loans.markReturned);
  const { busy, error, run } = useAction();
  const loanId = loan._id;
  return (
    <LoanCard loan={loan} today={today} people={`For ${loan.borrowerName}`}>
      {loan.status === "pending" && (
        <div className={ui.actions}>
          <Button
            disabled={busy}
            onClick={() => run(() => respond({ loanId, approve: true }))}
          >
            Approve
          </Button>
          <Button
            variant="danger"
            disabled={busy}
            onClick={() => run(() => respond({ loanId, approve: false }))}
          >
            Decline
          </Button>
        </div>
      )}
      {loan.status === "approved" && (
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => run(() => markReturned({ loanId }))}
        >
          Mark returned
        </Button>
      )}
      <ErrorText>{error}</ErrorText>
    </LoanCard>
  );
}

function Mine({ loan, today }: { loan: Loan; today: string }) {
  const cancel = useMutation(api.loans.cancel);
  const { busy, error, run } = useAction();
  return (
    <LoanCard loan={loan} today={today} people={`From ${loan.lenderName}`}>
      {loan.status === "pending" && (
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => run(() => cancel({ loanId: loan._id }))}
        >
          Cancel request
        </Button>
      )}
      <ErrorText>{error}</ErrorText>
    </LoanCard>
  );
}
