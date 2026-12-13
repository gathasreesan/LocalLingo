# Saved Example JSON Artifacts (Malayalam Draft)

These files were captured from genuine offline browser IndicTrans2 execution and deterministic rendering without modifying `starter-kit/`.

- `annual_maintenance.ml.draft.json`: Separate Malayalam template draft (`annual_maintenance`, schemaVersion `1`) preserving `{{...}}` placeholders. Left in `draft` state so human review is never fabricated.
- `dictionary.ml.json`: Separate Malayalam category and terminology dictionary exported independently of template files and customer records.
- `proposal-customer_01-ml.draft.json`: Customer proposal JSON rendered deterministically against `starter-kit/customers/customer_01.json` without AI inference.

To create an approved production copy, import `annual_maintenance.ml.draft.json` and `dictionary.ml.json` in Proposal Studio / Glossary & Context, verify all terms and numbers interactively, confirm Human Review, and click **Approve & Save Variant**.
