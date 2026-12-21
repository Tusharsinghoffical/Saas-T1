import { ProjectWorkspace } from "@/components/projects/ProjectWorkspace";

export default async function AdminProjectDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <ProjectWorkspace
      projectId={id}
      role="admin"
      backPath="/admin/projects"
    />
  );
}
