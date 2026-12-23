"use client";

import { SignInButton } from "@clerk/nextjs";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { utcToday } from "@/convex/lib/dates";
import styles from "./Home.module.scss";
import { categories, conditions, type Category } from "./labels";
import { MemberOnly } from "./MemberOnly";
import {
  Badge,
  Button,
  Dialog,
  Empty,
  ErrorText,
  Field,
  Loading,
  useAction,
} from "./ui";
import ui from "./ui.module.scss";

export function Home() {
  return (
    <MemberOnly fallback={<Visitor />}>
      <Browse />
    </MemberOnly>
  );
}

function Visitor() {
  const [today] = useState(() => utcToday());
  const tools = useQuery(api.tools.listPublic, { today });
  return (
    <>
      <section className={styles.hero}>
        <h1>Borrow what you need. Lend what you don&apos;t.</h1>
        <p>
          LendLoop is where neighbors share tools, from cordless drills to
          camping stoves.
        </p>
        <SignInButton mode="modal">
          <Button>Sign in to lend or borrow</Button>
        </SignInButton>
      </section>
      <h2 className={ui.sectionTitle}>Available now</h2>
      {tools === undefined ? (
        <Loading />
      ) : tools.length === 0 ? (
        <Empty>
          No tools are free right now. Sign in to list one of yours.
        </Empty>
      ) : (
        <ul className={styles.publicList}>
          {tools.map((tool, i) => (
            <li key={i}>
              <p className={styles.toolName}>{tool.name}</p>
              <p className={ui.muted}>{categories[tool.category]}</p>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

type Selection = { _id: Id<"tools">; name: string };

function Browse() {
  const [today] = useState(() => utcToday());
  const [category, setCategory] = useState<Category | "">("");
  const [selected, setSelected] = useState<Selection | null>(null);
  const [requested, setRequested] = useState<string | null>(null);
  const tools = useQuery(api.tools.list, {
    today,
    category: category || undefined,
  });

  return (
    <>
      <div className={ui.pageHead}>
        <h1>Borrow a tool</h1>
        <Field label="Category">
          <select
            className={ui.input}
            value={category}
            onChange={(e) => setCategory(e.target.value as Category | "")}
          >
            <option value="">All categories</option>
            {Object.entries(categories).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <p role="status" className={styles.status}>
        {requested &&
          `Request sent for ${requested}. You can follow it under Loans.`}
      </p>
      {tools === undefined ? (
        <Loading />
      ) : tools.length === 0 ? (
        <Empty>Nothing here yet. Try another category, or list a tool.</Empty>
      ) : (
        <ul className={styles.grid}>
          {tools.map((tool) => (
            <li key={tool._id} className={styles.tool}>
              <div className={styles.toolHead}>
                <h2>{tool.name}</h2>
                <Badge tone={tool.available ? "good" : "wait"}>
                  {tool.available ? "Available" : "On\u00a0loan"}
                </Badge>
              </div>
              <p className={ui.muted}>
                {categories[tool.category]},{" "}
                {conditions[tool.condition].toLowerCase()}
              </p>
              <p className={styles.description}>{tool.description}</p>
              <p className={styles.lender}>
                {tool.isMine ? "Your tool" : `From ${tool.lenderName}`}{" "}
                {tool.trustedLender && (
                  <Badge tone="good">Trusted lender</Badge>
                )}
              </p>
              {!tool.isMine && (
                <Button
                  variant={tool.available ? "primary" : "secondary"}
                  onClick={() => {
                    setRequested(null);
                    setSelected(tool);
                  }}
                >
                  {tool.available ? "Request to borrow" : "Request later dates"}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {selected && (
        <RequestDialog
          tool={selected}
          today={today}
          onClose={() => setSelected(null)}
          onSent={() => {
            setRequested(selected.name);
            setSelected(null);
          }}
        />
      )}
    </>
  );
}

function RequestDialog({
  tool,
  today,
  onClose,
  onSent,
}: {
  tool: Selection;
  today: string;
  onClose: () => void;
  onSent: () => void;
}) {
  const request = useMutation(api.loans.request);
  const { busy, error, run } = useAction();
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);

  return (
    <Dialog title={`Borrow: ${tool.name}`} onClose={onClose}>
      <form
        className={ui.form}
        onSubmit={async (e) => {
          e.preventDefault();
          const ok = await run(() =>
            request({ toolId: tool._id, startDate, endDate }),
          );
          if (ok) onSent();
        }}
      >
        <div className={ui.formRow}>
          <Field label="First day">
            <input
              type="date"
              required
              min={today}
              className={ui.input}
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                if (e.target.value > endDate) setEndDate(e.target.value);
              }}
            />
          </Field>
          <Field label="Last day">
            <input
              type="date"
              required
              min={startDate}
              className={ui.input}
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
            />
          </Field>
        </div>
        <p className={ui.muted}>Up to 30 days. The lender has to approve it.</p>
        <ErrorText>{error}</ErrorText>
        <div className={ui.actions}>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          <Button type="submit" disabled={busy}>
            Send request
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
