import { ProjectWorkspace } from "@/components/projects/ProjectWorkspace";

export default async function EmployeeProjectDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <ProjectWorkspace
      projectId={id}
      role="employee"
      backPath="/employee/projects"
    />
  );
}
