"use client";

import dynamic from "next/dynamic";

const HuddlesClipsPanel = dynamic(
  () => import("@/components/media/HuddlesClipsPanel").then((m) => m.HuddlesClipsPanel),
  { ssr: false }
);

export default function EmployeeMediaPage() {
  return <HuddlesClipsPanel role="employee" />;
}
