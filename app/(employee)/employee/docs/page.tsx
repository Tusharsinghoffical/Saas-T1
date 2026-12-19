"use client";

import dynamic from "next/dynamic";

const DocsWorkspace = dynamic(
  () => import("@/components/docs/DocsWorkspace").then((m) => m.DocsWorkspace),
  { ssr: false }
);

export default function EmployeeDocsPage() {
  return <DocsWorkspace role="employee" />;
}
