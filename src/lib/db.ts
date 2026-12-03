"use client";

import Dexie, { type EntityTable } from "dexie";
import type {
  AnnotationRecord,
  FloorPlanRecord,
  ProjectRecord,
} from "./types";
import { newId, todayISO } from "./units";

class InteriorEstimateDB extends Dexie {
  projects!: EntityTable<ProjectRecord, "id">;
  floorPlans!: EntityTable<FloorPlanRecord, "id">;
  annotations!: EntityTable<AnnotationRecord, "id">;

  constructor() {
    super("interior-estimate");
    this.version(1).stores({
      projects: "id, updatedAt, name",
      floorPlans: "id, projectId, updatedAt",
      annotations: "id, projectId, floorPlanId, updatedAt",
    });
  }
}

export const db = new InteriorEstimateDB();

export async function listProjects(): Promise<ProjectRecord[]> {
  return db.projects.orderBy("updatedAt").reverse().toArray();
}

export async function getProject(id: string): Promise<ProjectRecord | undefined> {
  return db.projects.get(id);
}

export async function createProject(input?: {
  name?: string;
  clientName?: string;
}): Promise<ProjectRecord> {
  const now = Date.now();
  const project: ProjectRecord = {
    id: newId(),
    name: input?.name?.trim() || "未命名專案",
    clientName: input?.clientName?.trim() || "",
    startDate: todayISO(),
    defaultWallHeightM: 2.8,
    workItems: [],
    payments: [],
    schedule: [],
    createdAt: now,
    updatedAt: now,
  };
  await db.projects.add(project);
  return project;
}

export async function saveProject(project: ProjectRecord): Promise<void> {
  await db.projects.put({ ...project, updatedAt: Date.now() });
}

export async function deleteProject(id: string): Promise<void> {
  await db.transaction(
    "rw",
    db.projects,
    db.floorPlans,
    db.annotations,
    async () => {
      await db.annotations.where("projectId").equals(id).delete();
      await db.floorPlans.where("projectId").equals(id).delete();
      await db.projects.delete(id);
    },
  );
}

export async function getFloorPlanByProject(
  projectId: string,
): Promise<FloorPlanRecord | undefined> {
  return db.floorPlans.where("projectId").equals(projectId).first();
}

export async function saveFloorPlan(plan: FloorPlanRecord): Promise<void> {
  await db.floorPlans.put({ ...plan, updatedAt: Date.now() });
}

export async function getAnnotationByFloorPlan(
  floorPlanId: string,
): Promise<AnnotationRecord | undefined> {
  return db.annotations.where("floorPlanId").equals(floorPlanId).first();
}

export async function saveAnnotation(
  annotation: AnnotationRecord,
): Promise<void> {
  await db.annotations.put({ ...annotation, updatedAt: Date.now() });
}

export function emptyAnnotation(
  projectId: string,
  floorPlanId: string,
): AnnotationRecord {
  return {
    id: newId(),
    projectId,
    floorPlanId,
    walls: [],
    floors: [],
    overrides: {},
    updatedAt: Date.now(),
  };
}
