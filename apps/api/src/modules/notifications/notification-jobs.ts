import type { Dependencies } from "../../container.ts";
import type { JobDefinition } from "../../ports/job-queue.ts";
import { NOTIFICATION_EMAIL_JOB, notificationService } from "./notifications.ts";

/** The Notifications jobs, for `src/jobs.ts`: the email copy of each new notification (`{ notificationId }`). */
export function notificationJobs(deps: Dependencies): JobDefinition[] {
  const notifications = notificationService(deps);
  return [
    {
      name: NOTIFICATION_EMAIL_JOB,
      handler: async (data) => {
        await notifications.sendEmail(String(data.notificationId));
      },
    },
  ];
}
