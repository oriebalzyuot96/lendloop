import type { Metadata } from "next";
import { MemberOnly } from "@/components/MemberOnly";
import { Admin } from "@/components/Admin";

export const metadata: Metadata = { title: "Admin" };

export default function Page() {
  return (
    <MemberOnly>
      <Admin />
    </MemberOnly>
  );
}
