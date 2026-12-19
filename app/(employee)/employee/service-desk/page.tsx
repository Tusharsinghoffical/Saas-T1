"use client";

import dynamic from "next/dynamic";

const ServiceDeskWorkspace = dynamic(
  () =>
    import("@/components/serviceDesk/ServiceDeskWorkspace").then(
      (m) => m.ServiceDeskWorkspace
    ),
  { ssr: false }
);

export default function EmployeeServiceDeskPage() {
  return <ServiceDeskWorkspace role="employee" />;
}
