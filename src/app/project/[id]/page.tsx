import { Suspense } from "react";
import { ProjectWorkspace } from "@/components/ProjectWorkspace";

async function ProjectBody({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ProjectWorkspace projectId={id} />;
}

export default function ProjectPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <main className="flex min-h-screen flex-1 flex-col">
      <Suspense
        fallback={
          <div className="flex flex-1 items-center justify-center text-slate-400">
            載入專案…
          </div>
        }
      >
        <ProjectBody params={params} />
      </Suspense>
    </main>
  );
}
