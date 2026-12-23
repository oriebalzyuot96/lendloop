import type { Metadata } from "next";
import { MemberOnly } from "@/components/MemberOnly";
import { Loans } from "@/components/Loans";

export const metadata: Metadata = { title: "Loans" };

export default function Page() {
  return (
    <MemberOnly>
      <Loans />
    </MemberOnly>
  );
}
