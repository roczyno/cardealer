import { z } from "zod";

/**
 * A user's Reputation as others see it: the average of the Ratings they received and how many, plus
 * their Completion Rate (Completed Sales out of all resolved Sales, as Seller or Winner).
 */
export const ReputationSchema = z
  .object({
    averageRating: z
      .number()
      .min(1)
      .max(5)
      .nullable()
      .meta({ description: "Average score of the Ratings received, to 2 decimal places; null with no Ratings", example: 4.67 }),
    ratingCount: z.number().int().min(0).meta({ description: "How many Ratings they received", example: 3 }),
    completionRate: z
      .number()
      .int()
      .min(0)
      .max(100)
      .nullable()
      .meta({
        description: "Completed Sales as a whole percentage of resolved (Completed or Fell Through) Sales; null with none",
        example: 75,
      }),
    completedSales: z.number().int().min(0).meta({ example: 3 }),
    resolvedSales: z.number().int().min(0).meta({ description: "Completed plus Fell Through", example: 4 }),
  })
  .meta({ id: "Reputation" });
export type Reputation = z.infer<typeof ReputationSchema>;
