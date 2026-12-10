import { prisma } from "../../lib/prisma.js";
import { HttpError } from "../../utils/httpError.js";
import type { Role } from "../../types/auth.js";

type Viewer = { id: string; role: Role } | undefined;

// Stage records (inspection, receiving, installation) can be edited by admins and editors on every project,
// and by any active user listed in that project's clients. The token carries only the role, so membership
// and account status are checked against the database.
export async function canEditProjectStages(user: Viewer, projectId: string): Promise<boolean> {
  if (!user) return false;
  if (user.role === "admin" || user.role === "editor") return true;
  const assigned = await prisma.project.count({
    where: { id: projectId, clients: { some: { id: user.id, status: "Active", isActive: true } } },
  });
  return assigned > 0;
}

export async function assertCanEditProjectStages(user: Viewer, projectId: string) {
  if (!(await canEditProjectStages(user, projectId))) {
    throw new HttpError(403, "You don't have permission to edit stage records on this project.");
  }
}
