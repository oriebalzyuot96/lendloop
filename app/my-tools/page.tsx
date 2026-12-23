import type { Metadata } from "next";
import { MemberOnly } from "@/components/MemberOnly";
import { MyTools } from "@/components/MyTools";

export const metadata: Metadata = { title: "My listings" };

export default function Page() {
  return (
    <MemberOnly>
      <MyTools />
    </MemberOnly>
  );
}
