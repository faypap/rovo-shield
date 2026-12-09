# Rovo Shield: αποφάσεις και πρόοδος

Προθεσμία: 22/12/2026, 22:00 ώρα Ελλάδας. Στόχος υποβολής: 21/12.

## Αποφάσεις
| Ημερομηνία | Απόφαση | Γιατί |
|---|---|---|
| 8/12 | Ιδέα: Rovo Shield (ανίχνευση prompt injection σε Jira/Confluence) | Επίκαιρο, χωρίς προφανή ανταγωνισμό στο Marketplace, ταιριάζει στο θέμα "context" |
| 8/12 | Κατηγορία: Apps for Software Teams | Σενάριο coding agents που υλοποιούν Jira tickets |
| 8/12 | Jira πρώτα, μετά Confluence, attachments στο MVP | Τα tickets τα διαβάζουν οι coding agents· τα attachments είναι το ανοιχτό vector |
| 8/12 | Ανίχνευση URL σε ορατό κείμενο ΚΑΙ href | Τα links στο Confluence δεν είναι σταθερά (βλ. spike-results.md) |
| 8/12 | Ροή: Claude Code τοπικά, απευθείας στο main, commit μόνο με εντολή μου. Repo faypap/rovo-shield (private ως 21/12) | Δουλεύω μόνη, deploy μόνο από το Mac |
| 8/12 | Classifier: Forge LLMs, Haiku 5.5, προαιρετικός (aiEnabled), ως $5 | Κρατά Runs on Atlassian. Δεν υπάρχουν δωρεάν credits για το hackathon |
| 8/12 | Zero-width: strict στα URLs, στο κείμενο μόνο μέσα σε λέξη (Latin/Greek/Cyrillic) | Χαμηλά FP (emoji, περσικά, ταϊλανδικά) |
| 8/12 | Percent-decode ανά %XX, όχι decodeURIComponent | Ένα χαλασμένο escape δεν κρύβει το υπόλοιπο href |
| 8/12 | Εκτός scope: ειδοποιήσεις, Live Docs, inline comments, Jira attachments, MCP, Teamwork Graph, Bitbucket | Δεν χωράνε σε 13 μέρες (βλ. 4-schedule.md) |

## Πρόοδος
- [x] 8/12: Spike: triggers, ανάγνωση body, αόρατοι χαρακτήρες, attachments
- [x] 8/12: Ρίσκο #1 λύθηκε σε επίπεδο απόφασης (Forge LLMs), spike κώδικα την Παρ 11/12
- [x] 8/12: Repo στο GitHub, Claude Code, ESLint/Prettier/vitest
- [x] 8/12: Κανόνας invisible (tags, bidi, zero-width) + HTML/ADF walkers, 51 tests
- [x] 8/12: End-to-end στο Jira: KAN-3 βρέθηκε U+200B, KAN-4 καθαρό
- [ ] Εξαγωγή κειμένου από πραγματικά PDF (ρίσκο #2)
- [ ] Ντετερμινιστικοί κανόνες ανίχνευσης + tests (invisible: έτοιμο)
- [ ] Test set (καθαρά/κακόβουλα) + precision/recall
- [ ] Εγγραφή: labels, security issues
- [ ] Panel "Safe for agents" στο Jira
- [ ] Rovo agent "Shield Analyst"
- [ ] Confluence panel
- [ ] Demo video (3')
- [ ] README + περιγραφή Devpost
- [ ] npm audit καθαρό
- [ ] Υποβολή

## Επόμενο βήμα
Τετ 9/12: κανόνες links (ορατό κείμενο vs href, εξωτερικά URLs με παραμέτρους) + σάρωση Jira summary.
Πεμ 10/12: parser ADF/storage σε segments (ri:url, status node, τίτλοι Confluence), κρυφό κείμενο, μοτίβα injection.

## Σημειώσεις
- Logs: `forge logs -n 50` (το tunnel δεν δουλεύει στο WiFi της σχολής).
- Για δοκιμές με αόρατους χαρακτήρες: `node -e "process.stdout.write('...​...')" | pbcopy`,
  και να μην αντιγράφω τίποτα άλλο πριν το paste.
- Σελίδες στο Confluence: από το "+" του sidebar → Page (όχι το μπλε + Create).
