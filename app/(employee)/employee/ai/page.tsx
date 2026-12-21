"use client";

import dynamic from "next/dynamic";

const AiParityWorkspace = dynamic(
  () => import("@/components/ai/AiParityWorkspace").then((m) => m.AiParityWorkspace),
  { ssr: false }
);

export default function EmployeeAiPage() {
  return <AiParityWorkspace role="employee" />;
}
