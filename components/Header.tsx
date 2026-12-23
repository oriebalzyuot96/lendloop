"use client";

import { SignInButton, UserButton } from "@clerk/nextjs";
import { useConvexAuth, useQuery } from "convex/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { api } from "@/convex/_generated/api";
import styles from "./Header.module.scss";
import { Button } from "./ui";

export function Header() {
  const { isLoading, isAuthenticated } = useConvexAuth();
  const me = useQuery(api.users.me, isAuthenticated ? {} : "skip");
  const pathname = usePathname();
  const links = [
    { href: "/", label: "Browse" },
    { href: "/my-tools", label: "My listings" },
    { href: "/loans", label: "Loans" },
    ...(me?.role === "admin" ? [{ href: "/admin", label: "Admin" }] : []),
  ];

  return (
    <header className={styles.header}>
      <div className={styles.inner}>
        <Link href="/" className={styles.logo}>
          LendLoop
        </Link>
        {isAuthenticated && (
          <nav aria-label="Main" className={styles.nav}>
            {links.map(({ href, label }) => (
              <Link
                key={href}
                href={href}
                aria-current={pathname === href ? "page" : undefined}
                className={styles.link}
              >
                {label}
              </Link>
            ))}
          </nav>
        )}
        <div className={styles.account}>
          {isAuthenticated ? (
            <UserButton />
          ) : (
            !isLoading && (
              <SignInButton mode="modal">
                <Button variant="secondary">Sign in</Button>
              </SignInButton>
            )
          )}
        </div>
      </div>
    </header>
  );
}
