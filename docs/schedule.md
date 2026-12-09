# Rovo Shield: χρονοδιάγραμμα (9/12 έως 21/12/2026)

5–6 ώρες τη μέρα, μόνη. Υποβολή 21/12, εφεδρεία 22/12 (προθεσμία 22:00 Ελλάδας).

| Μέρα | Milestone |
|---|---|
| Τετ 9/12 | Setup repo (ESLint, Prettier, vitest). Κανόνες Unicode (zero-width, bidi, tags) και links (ορατό κείμενο vs href, εξωτερικά URLs με παραμέτρους) + tests |
| Πεμ 10/12 | Parser ADF/storage σε segments. Κανόνες κρυφού κειμένου (χρώμα, μέγεθος) και μοτίβων injection. Test set v1 |
| Παρ 11/12 | Ρίσκο #1: spike Forge LLMs (Haiku 5.5) + classifier με θωράκιση. Απόφαση για billing |
| Σαβ 12/12 | Jira end-to-end: trigger, fetch, κανόνες, KVS, dedup, label |
| Κυρ 13/12 | Jira issue panel + "Mark as reviewed" + security issue |
| Δευ 14/12 | Confluence σελίδες και footer comments + byline item |
| Τρι 15/12 | Attachments txt/PDF (ρίσκο #2), όριο μία μέρα. Fallback: PDF χωρίς ανάλυση χρωμάτων |
| Τετ 16/12 | Rovo agent Shield Analyst (2–3 actions) |
| Πεμ 17/12 | Classifier μόνο στα ασαφή. Πλήρες test set + precision/recall |
| Παρ 18/12 | Buffer: bugs, false positives, npm audit |
| Σαβ 19/12 | Feature freeze. forge deploy -e production, distribution/installation link για κριτές + οδηγίες εγκατάστασης, ημερήσιο όριο κλήσεων LLM. Demo setup (team space, ticket, PDF) + πρόβα |
| Κυρ 20/12 | Βίντεο 3' (αγγλικά, public YouTube, χωρίς μουσική με copyright) |
| Δευ 21/12 | README (με σημείωση για Claude Code), Devpost, repo public, δοκιμή installation link σε καθαρό site, υποβολή |

## Εκτός scope
Ειδοποιήσεις υπεύθυνου, Live Docs, inline comments, updated:attachment, Jira attachments, collapsed macros, MCP, Teamwork Graph, Bitbucket, dashboard, σάρωση υπάρχοντος περιεχομένου.

## Αρχιτεκτονική (σύνοψη)
- Triggers (Jira, Confluence): fetch body, βάζουν τη δουλειά σε ουρά (@forge/events).
- Consumer: segments -> κανόνες -> classifier αν ασαφές -> αποθήκευση -> label, issue property, security issue (high+).
- KVS: findings, dedup hash (sha256 κανονικοποιημένου περιεχομένου), settings (aiEnabled).
- Issue property rovoShield: σύνοψη, αναζητήσιμη με JQL.
- UI: jira:issuePanel, confluence:contentBylineItem, rovo:agent.

## Αποφάσεις 8/12
- Ροή: Claude Code τοπικά, private repo faypap/rovo-shield, public 21/12.
- Classifier: Forge LLMs, Haiku 5.5, προαιρετικός, προϋπολογισμός ως $5. Δεν βρέθηκαν δωρεάν credits για το hackathon.

## Από τους κανόνες (8/12)
- Installation link υποχρεωτικό, με οδηγίες ρύθμισης για τους κριτές.
- Κρίση 5/1 έως 3/2/2027: το app πρέπει να δουλεύει ως τότε. Όριο κλήσεων LLM ανά μέρα.
- Κριτήριο: όχι "single hardcoded demo path". Το test set και το precision/recall το αποδεικνύουν.
- Βίντεο <5', public YouTube, αγγλικά. Χωρίς κανόνα για AI εργαλεία.
