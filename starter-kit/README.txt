SOLYIELD AI HACKATHON | CHALLENGE 1 STARTER KIT
Offline AI Translation & Intelligent Content Localization
Individual online event | 8:30 AM to 8:30 PM IST | 12 hours

START HERE
Read the accompanying participant problem statement. No prior knowledge of SolYield is required. All data is fictional. No production data, agent, speech components, database or tenant management are needed. Models and executable code are not included. You choose and obtain eligible local models and runtimes.

PHASE 1: PROPOSAL LOCALIZATION
- templates/: five English proposal JSON templates sharing a common schema.
- customers/: ten fictional customer records; each can be used with any template.
- dictionaries/categories.json: English categorical values plus partial illustrative regional seeds.
- dictionaries/glossary.json and context_examples.json: technical terminology and context guidance.
- packs/<locale>/: per-language category and glossary seed files. Empty preferred translations may be generated locally or edited manually.
Import one template and customer, generate translations in an installed regional language, edit and save the variant and dictionary as JSON, reopen and render with a different customer. Use one general renderer across the five templates; full workflow in one regional language suffices. Use local file import/export or browser storage; direct filesystem access is not required.

TEMPLATE SCHEMA AND CALCULATIONS
Translate titles, text blocks, table headings and totals labels. Protect {{variable}} placeholders; order may change by language. The variables map gives field and type. Literal names/IDs remain unchanged. Format numbers, dates and currency deterministically; enum values resolve by dictionary and canonical ID. Missing labels may be generated locally as drafts, edited and saved. Keep approved variants by template ID, source version and locale, separate from customer JSON. Do not overwrite manual edits. Conditional text appears only if the declared field equals the given value. Service tables iterate over customer.services; exclude battery_inspection when hasBattery is false. Line total = quantity * unitPrice; subtotal = sum of included line totals; discount = subtotal * discountPercent / 100; tax = (subtotal - discount) * taxPercent / 100; total = subtotal - discount + tax. Round line totals, discount and tax to two decimals using a consistent decimal rounding method (half-up recommended). Currency selection is formatting, not foreign exchange conversion. Approved proposals must render without loading the model.

PHASE 2: FREE-TEXT TRANSLATION
- evaluation/free_text_samples.json: index of five public scenario sets with source paths, optional context and semantic checks.
- evaluation/texts/: five passages each in English, Malayalam, Hindi, Tamil and Swahili. Select English and the two regional languages you implement. For each file, paste or import its UTF-8 text and choose the source/target language. Translate English to each chosen language and each chosen language to English. These parallel examples are illustrative, not exact-match references. Never feed the target file or expectedChecks to inference, or hardcode translations.
- T04: run the same English text under solar and sewing contexts, and without context. The regional sample is the solar interpretation. General text must not be forced into solar terminology.
- evaluation/optional_chunks.json: optional incremental text test; no agent or TTS needed. Sentence-level buffering is sufficient. Never split protected values or lose text.
Judges will supply new technical and unrelated text, not only these examples. Native-language review of public examples is recommended. Report both directions separately, with baseline and customized performance on identical inputs. Follow the problem statement for metrics.

LANGUAGE PACKS
- packs/catalog.json is an illustrative registry, not installed models. Complete it with actual model/runtime/tokenizer paths, versions, sizes, SHA-256 and licenses. Malayalam plus one of Hindi, Tamil or Swahili is required. Each pack must work independently in both directions with English, with only its required dependencies installed. Shared Indic model weights can be reused; don't duplicate them. Import/activate/remove packs locally, retain dependencies needed by another pack and preserve saved content. Optional languages need not be installed. Missing packs must produce an explicit warning, not a cloud request.

RULES
Scored inference must run on the device in the browser or a native app with external internet blocked. Local static asset hosting is permitted; server-side inference is not. No proprietary or paid translation API, including ML Kit as the scored engine. Model downloads before offline testing are allowed. All distributed components must permit commercial use and closed-source app redistribution. Provide a credible React Native Android/iOS Expo development-build and Hermes integration path. Do not claim mobile benchmarks from desktop measurements.
