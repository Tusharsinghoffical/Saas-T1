import { ProjectWorkspace } from "@/components/projects/ProjectWorkspace";

export default async function ManagerProjectDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <ProjectWorkspace
      projectId={id}
      role="manager"
      backPath="/manager/projects"
    />
  );
}
