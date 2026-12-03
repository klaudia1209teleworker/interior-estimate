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
    <main className="flex h-dvh max-h-dvh flex-1 flex-col overflow-hidden bg-[#e8edf2] text-slate-900">
      <Suspense
        fallback={
          <div className="flex flex-1 items-center justify-center bg-white text-slate-700">
            載入專案…
          </div>
        }
      >
        <ProjectBody params={params} />
      </Suspense>
    </main>
  );
}
