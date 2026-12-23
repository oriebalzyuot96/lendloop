"use client";

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import {
  categories,
  conditions,
  type Category,
  type Condition,
} from "./labels";
import {
  Button,
  Dialog,
  Empty,
  ErrorText,
  Field,
  Loading,
  useAction,
} from "./ui";
import ui from "./ui.module.scss";

type Tool = FunctionReturnType<typeof api.tools.listMine>[number];

export function MyTools() {
  const tools = useQuery(api.tools.listMine);
  const [editing, setEditing] = useState<Tool | "new" | null>(null);
  const [removing, setRemoving] = useState<Tool | null>(null);

  return (
    <>
      <div className={ui.pageHead}>
        <h1>My listings</h1>
        <Button onClick={() => setEditing("new")}>List a tool</Button>
      </div>
      {tools === undefined ? (
        <Loading />
      ) : tools.length === 0 ? (
        <Empty>You haven&apos;t listed any tools yet.</Empty>
      ) : (
        <ul className={ui.stack}>
          {tools.map((tool) => (
            <li key={tool._id} className={ui.row}>
              <div className={ui.rowMain}>
                <h2>{tool.name}</h2>
                <p className={ui.muted}>
                  {categories[tool.category]},{" "}
                  {conditions[tool.condition].toLowerCase()}
                </p>
                <p>{tool.description}</p>
              </div>
              <div className={ui.actions}>
                <Button
                  variant="secondary"
                  aria-label={`Edit ${tool.name}`}
                  onClick={() => setEditing(tool)}
                >
                  Edit
                </Button>
                <Button
                  variant="danger"
                  aria-label={`Remove ${tool.name}`}
                  onClick={() => setRemoving(tool)}
                >
                  Remove
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <ToolDialog
          tool={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
      {removing && (
        <RemoveDialog tool={removing} onClose={() => setRemoving(null)} />
      )}
    </>
  );
}

function ToolDialog({
  tool,
  onClose,
}: {
  tool: Tool | null;
  onClose: () => void;
}) {
  const create = useMutation(api.tools.create);
  const update = useMutation(api.tools.update);
  const { busy, error, run } = useAction();

  return (
    <Dialog title={tool ? "Edit tool" : "List a tool"} onClose={onClose}>
      <form
        className={ui.form}
        onSubmit={async (e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          const fields = {
            name: String(data.get("name")),
            category: data.get("category") as Category,
            condition: data.get("condition") as Condition,
            description: String(data.get("description")),
          };
          const ok = await run(() =>
            tool ? update({ toolId: tool._id, ...fields }) : create(fields),
          );
          if (ok) onClose();
        }}
      >
        <Field label="Name">
          <input
            name="name"
            required
            minLength={2}
            maxLength={60}
            defaultValue={tool?.name}
            className={ui.input}
          />
        </Field>
        <div className={ui.formRow}>
          <Field label="Category">
            <select
              name="category"
              defaultValue={tool?.category}
              className={ui.input}
            >
              {Object.entries(categories).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Condition">
            <select
              name="condition"
              defaultValue={tool?.condition ?? "good"}
              className={ui.input}
            >
              {Object.entries(conditions).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field label="Description (optional)">
          <textarea
            name="description"
            rows={3}
            maxLength={300}
            defaultValue={tool?.description}
            className={ui.input}
          />
        </Field>
        <p className={ui.muted}>
          Other members see this, so leave out your address and phone number.
        </p>
        <ErrorText>{error}</ErrorText>
        <div className={ui.actions}>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          <Button type="submit" disabled={busy}>
            {tool ? "Save changes" : "List tool"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function RemoveDialog({ tool, onClose }: { tool: Tool; onClose: () => void }) {
  const remove = useMutation(api.tools.remove);
  const { busy, error, run } = useAction();
  return (
    <Dialog title={`Remove ${tool.name}?`} onClose={onClose}>
      <div className={ui.form}>
        <p>Open requests for it will be declined.</p>
        <ErrorText>{error}</ErrorText>
        <div className={ui.actions}>
          <Button variant="secondary" onClick={onClose}>
            Keep it
          </Button>
          <Button
            variant="danger"
            disabled={busy}
            onClick={async () => {
              if (await run(() => remove({ toolId: tool._id }))) onClose();
            }}
          >
            Remove tool
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
