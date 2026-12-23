"use client";

import { SignInButton } from "@clerk/nextjs";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { useEffect, type ReactNode } from "react";
import { api } from "@/convex/_generated/api";
import styles from "./MemberOnly.module.scss";
import { Button, ErrorText, Loading, useAction } from "./ui";

/** Waits until the signed-in person also exists in our own users table. */
export function MemberOnly({
  children,
  fallback = <SignInPrompt />,
}: {
  children: ReactNode;
  fallback?: ReactNode;
}) {
  const { isLoading, isAuthenticated } = useConvexAuth();
  if (isLoading) return <Loading />;
  if (!isAuthenticated) return fallback;
  return <Synced>{children}</Synced>;
}

function Synced({ children }: { children: ReactNode }) {
  const me = useQuery(api.users.me);
  const sync = useMutation(api.users.sync);
  const { error, run } = useAction();

  useEffect(() => {
    void run(() => sync());
    // Once per sign-in. `run` is new on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sync]);

  if (me) return children;
  return error ? <ErrorText>{error}</ErrorText> : <Loading />;
}

function SignInPrompt() {
  return (
    <div className={styles.prompt}>
      <h1>Sign in to see this page</h1>
      <SignInButton mode="modal">
        <Button>Sign in</Button>
      </SignInButton>
    </div>
  );
}
