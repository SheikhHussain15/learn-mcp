/**
 * Short sales policies for two companies, one numbered rule per line.
 *
 * The company IDs are NOT hard-coded from anyone's account. Set POLICY_ORG_A
 * and POLICY_ORG_B in your git-ignored .dev.vars to the two companies you
 * signed up in this step. The demo fallbacks are only for local experiments and
 * will not appear in a real authenticated company.
 */

function required(name, fallback) {
  const value = process.env[name]?.trim();
  return value && value.length > 0 ? value : fallback;
}

export function samplePolicies() {
  const orgA = required("POLICY_ORG_A", "demo-company-a");
  const orgB = required("POLICY_ORG_B", "demo-company-b");
  if (orgA === orgB) {
    throw new Error("POLICY_ORG_A and POLICY_ORG_B must be two different companies.");
  }

  return [
    {
      orgId: orgA,
      documents: [
        {
          documentId: "discounts.md",
          rules: [
            "New customers may receive a discount of at most 5 percent on their first order.",
            "Returning customers may receive a discount of at most 10 percent on any order.",
            "Any discount above 10 percent needs written approval from the sales manager.",
          ],
        },
        {
          documentId: "returns.md",
          rules: [
            "Unopened items may be returned within 30 days of delivery for a full refund.",
            "Opened items may be returned within 14 days for store credit only.",
            "Special order items cannot be returned once they have been shipped.",
          ],
        },
        {
          documentId: "credit-terms.md",
          rules: [
            "Standard payment terms are net 14 days from the invoice date.",
            "Customers with more than two late payments must pay in advance.",
            "A late fee of 1.5 percent per month applies to overdue balances.",
          ],
        },
      ],
    },
    {
      orgId: orgB,
      documents: [
        {
          documentId: "discounts.md",
          rules: [
            "New customers may receive a discount of at most 20 percent on their first order.",
            "Returning customers may receive a discount of at most 25 percent on any order.",
            "Any discount above 25 percent needs written approval from the sales director.",
          ],
        },
        {
          documentId: "returns.md",
          rules: [
            "Unopened items may be returned within 60 days of delivery for a full refund.",
            "Opened items may be returned within 30 days for a full refund.",
            "Special order items may be returned within seven days with a 10 percent restocking fee.",
          ],
        },
        {
          documentId: "credit-terms.md",
          rules: [
            "Standard payment terms are net 30 days from the invoice date.",
            "Customers receive a 2 percent discount when they pay within 10 days.",
            "A late fee of 1 percent per month applies to overdue balances.",
          ],
        },
      ],
    },
  ];
}
