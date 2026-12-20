import { z } from "zod";

/**
 * The ten questions approved for Stockroom. This list is the only source of
 * truth for both the tool enum and the fixed SQL definitions.
 */
export const QUESTION_NAMES = [
  "total_revenue",
  "monthly_revenue",
  "top_products",
  "best_customers",
  "sales_by_category",
  "sales_by_city",
  "average_order_value",
  "total_orders",
  "units_sold",
  "repeat_customers",
] as const;

export type QuestionName = (typeof QUESTION_NAMES)[number];

/** Check the calendar itself, so 2025-02-31 is refused before it reaches SQL. */
function isRealCalendarDate(text: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || month < 1 || month > 12 || day < 1) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

const dateText = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2025-03-01")
  .refine(isRealCalendarDate, "Use a real calendar date");

// .strict() means an unexpected field such as org_id, userId or sql is refused
// before a handler ever runs. A model cannot smuggle in a company or SQL text.
export const describeSchemaInputSchema = z.object({}).strict();

export const answerQuestionInputSchema = z
  .object({
    question: z.enum(QUESTION_NAMES),
    from: dateText.optional(),
    to: dateText.optional(),
  })
  .strict()
  .refine(
    (value) =>
      (value.from === undefined && value.to === undefined) ||
      value.question === "monthly_revenue",
    {
      message: "Date filters are only supported for monthly_revenue.",
      path: ["question"],
    },
  )
  .refine((value) => !value.from || !value.to || value.from <= value.to, {
    message: "from must be on or before to.",
    path: ["from"],
  });

export const compareDesignsInputSchema = z
  .object({
    question: z.enum(QUESTION_NAMES),
  })
  .strict();

const orderedDates = (value: { from?: string; to?: string }) =>
  !value.from || !value.to || value.from <= value.to;

export const listOrdersInputSchema = z
  .object({
    from: dateText.optional(),
    to: dateText.optional(),
    customerEmail: z.string().email().optional(),
    productName: z.string().min(1).max(200).optional(),
    limit: z.number().int().min(1).max(100).default(20),
    cursor: z.string().min(1).max(500).optional(),
  })
  .strict()
  .refine(orderedDates, { message: "from must be on or before to.", path: ["from"] });

export const SALES_SUMMARY_GROUPS = ["month", "product", "customer"] as const;

export const getSalesSummaryInputSchema = z
  .object({
    group: z.enum(SALES_SUMMARY_GROUPS),
    from: dateText.optional(),
    to: dateText.optional(),
  })
  .strict()
  .refine(orderedDates, { message: "from must be on or before to.", path: ["from"] });

export const createOrderInputSchema = z
  .object({
    customerEmail: z.string().email(),
    orderDate: dateText,
    items: z
      .array(
        z.object({
          productName: z.string().min(1).max(200),
          quantity: z.number().int().min(1).max(10000),
        }),
      )
      .min(1)
      .max(50),
  })
  .strict();

// Company tools take an email (never a user or company ID) and tight settings.
export const emptyInputSchema = z.object({}).strict();

export const updateCompanySettingsInputSchema = z
  .object({
    currency: z.string().regex(/^[A-Z]{3}$/, "Use a three-letter currency code"),
    fiscalYearStart: z.number().int().min(1).max(12),
    salesThreshold: z.number().min(0).max(1_000_000),
  })
  .strict();

export const memberEmailInputSchema = z
  .object({
    email: z.string().email(),
  })
  .strict();

export const inviteMemberInputSchema = z
  .object({
    email: z.string().email(),
    role: z.enum(["admin", "member"]),
  })
  .strict();

// Semantic search takes only the user's words. .strict() refuses an org_id,
// userId or any other way to name a company: the company comes from the token.
export const searchSalesPolicyInputSchema = z
  .object({
    question: z.string().min(3).max(500),
  })
  .strict();

export const findProductsInputSchema = z
  .object({
    query: z.string().min(3).max(500),
    limit: z.number().int().min(1).max(10).default(5),
  })
  .strict();

export const addPolicyDocumentInputSchema = z
  .object({
    documentId: z
      .string()
      .min(1)
      .max(120)
      .regex(/^[\w.-]+$/, "Use letters, digits, dot, dash or underscore"),
    content: z.string().min(1).max(20000),
  })
  .strict();

// One schema for each structured result, so the shape is checked at runtime too.
export const passageHitSchema = z.object({
  documentId: z.string(),
  line: z.number().int(),
  content: z.string(),
  similarity: z.number(),
});

export const policySearchResultSchema = z.object({
  question: z.string(),
  abstained: z.boolean(),
  message: z.string(),
  passages: z.array(passageHitSchema),
});

export const productHitSchema = z.object({
  productName: z.string(),
  description: z.string().nullable(),
  similarity: z.number(),
});

export const productSearchResultSchema = z.object({
  query: z.string(),
  products: z.array(productHitSchema),
});

export const addPolicyDocumentResultSchema = z.object({
  documentId: z.string(),
  passageCount: z.number().int(),
  replaced: z.boolean(),
});
