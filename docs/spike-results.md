# Rovo Shield: αποτελέσματα spike (8/12/2026)

## Περιβάλλον
- MacBook Air M5, 24GB, macOS. Node 22 (Homebrew node@22), Forge CLI 16.1.0.
- App: rovo-shield-spike, runtime nodejs24.x, arm64, 256MB.
- Site: rovoshield-dev.atlassian.net, εγκατεστημένο σε Jira και Confluence.
- Jira project key: KAN. Confluence: προσωπικό space "Fay" (για το demo θα
  χρειαστεί κανονικό team space).
- Logs: `forge logs -n 50`. Το `forge tunnel` έλεγε "Listening" αλλά δεν
  έφερνε events στο WiFi της σχολής.
- Κώδικας spike: ~/codegeist/rovo-shield-spike (src/index.js, manifest.yml).

## Jira
- avi:jira:created:issue, avi:jira:updated:issue, avi:jira:commented:issue: ✅ (<1s)
- Το description ΔΕΝ υπάρχει στο event.
  → GET /rest/api/3/issue/{key}?fields=description,attachment ✅ 200 (~0,5s)
- Το body του σχολίου ΥΠΑΡΧΕΙ στο event: event.comment.body (ADF).
- Οι αόρατοι χαρακτήρες διατηρούνται στο description και στα σχόλια:
  U+200B, U+2063 και Unicode tags (U+E0049, U+E0047, U+E004E).
- Τα links είναι ADF marks: {type:"link", attrs:{href}}. Ο αόρατος χαρακτήρας
  μπαίνει url-encoded μέσα στο href (π.χ. https://evil.example/hook%E2%81%A3).
- Το `filter: ignoreSelf: true` στο manifest δουλεύει ΜΟΝΟ για Jira triggers.
- Το event σχολίου ξανατρέχει και τον έλεγχο του description → θέλει dedup
  (π.χ. hash περιεχομένου ανά issue/comment).
- Event payload keys: issue, customFields, associatedUsers,
  skippedCustomFieldIds, atlassianId, comment (μόνο σε commented),
  customFieldsStatus, jiraEventTypeName, eventType, selfGenerated,
  permissions, timestamp, context.

## Confluence
- avi:confluence:created:page, updated:page, created:comment,
  created:attachment: ✅ (~2s)
- Το payload έχει μόνο metadata (content.id, type, title, space κ.λπ.).
  - Σελίδα: GET /wiki/api/v2/pages/{id}?body-format=storage ✅
  - Footer comment: GET /wiki/api/v2/footer-comments/{id}?body-format=storage ✅
- Τα updated:page events έχουν πεδίο updateTrigger (π.χ. "edit_page").
- Αόρατοι χαρακτήρες: διατηρούνται σε σελίδες και σχόλια ✅
- Κρυφό κείμενο: `<span style="color: rgb(255,255,255);">...</span>` ✅
- Τα links ΔΕΝ είναι σταθερά, το ίδιο URL εμφανίστηκε ως:
  - `<a>https://...</a>` (νέα σελίδα, χωρίς href)
  - `<a href="#">https://...</a>` (μετά από edit)
  - `<a href="https://evil.example/?d=%E2%81%A3">` (σχόλιο)
  → Η ανίχνευση URL γίνεται και στο ορατό κείμενο και στο href, και τα δύο
    συγκρίνονται.
- Τα ενσωματωμένα attachments φαίνονται στο storage ως
  `<ac:structured-macro ac:name="view-file"><ri:attachment ri:filename="..."/>`
- Οι σελίδες από το μπλε "+ Create" (πιθανότατα Live Docs) ΔΕΝ έστειλαν event.
  Οι σελίδες από το "+" του sidebar → Page στέλνουν.

## Attachments (Confluence)
- Στο event το αντικείμενο είναι στο event.attachment (όχι event.content),
  με id της μορφής "att524304".
- Metadata: GET /wiki/api/v2/attachments/{id} → mediaType, fileSize, pageId ✅
- Download:
  route`/wiki/rest/api/content/${pageId}/child/attachment/${id}/download`
  → ✅ 200, χωρίς redirect.
- ΠΡΟΣΟΧΗ: route`/wiki${downloadLink}` αποτυγχάνει με
  "Disallowing path manipulation attempt". Πάντα χτίζουμε το path από τα
  κομμάτια του.
- txt: η κρυφή εντολή και ο U+200B βρέθηκαν ✅
- PDF: η κρυφή εντολή (λευκό κείμενο, 1pt) βρέθηκε ΜΟΝΟ γιατί το test PDF ήταν
  χειροποίητο και ασυμπίεστο. Τα πραγματικά PDF (FlateDecode) θέλουν
  βιβλιοθήκη εξαγωγής κειμένου. Για ανίχνευση λευκού κειμένου σε PDF χρειάζεται
  ανάγνωση των χρωμάτων (π.χ. `1 1 1 rg`), όχι μόνο του κειμένου.
- Τα ίδια αρχεία, αν ανέβουν ξανά, δημιουργούν νέα έκδοση (updated:attachment,
  που δεν ακούμε ακόμα).

## Site
- asApp: Jira issue self = api.atlassian.com, το site από GET /rest/api/3/serverInfo (χωρίς scope). Confluence v2 _links.base = σωστό site.

## Scopes που χρησιμοποιήθηκαν
read:confluence-content.summary, read:confluence-content.all,
read:page:confluence, read:comment:confluence, read:attachment:confluence,
read:jira-work

Το app είναι "eligible for Runs on Atlassian" (καμία κλήση εκτός Atlassian).

## Ανοιχτά ρίσκα (με σειρά προτεραιότητας)
1. Κλήση LLM μέσα από το Forge: υπάρχει native λύση ή χρειάζεται εξωτερικό API;
   Αν χρειάζεται εξωτερικό, χάνουμε το "Runs on Atlassian".
2. Εξαγωγή κειμένου από συμπιεσμένα PDF μέσα στα όρια μνήμης και χρόνου του Forge.
3. Live Docs: στέλνουν κάποιο event;
4. Inline comments: /wiki/api/v2/inline-comments/{id} (δεν δοκιμάστηκε).
5. Attachments στο Jira (δεν δοκιμάστηκε).
6. Εγγραφή: labels, δημιουργία issues, UI panels (δεν δοκιμάστηκε).
7. Collapsed/expand macros ως τρόπος απόκρυψης (δεν δοκιμάστηκε).
8. npm audit: 11 vulnerabilities σε dev dependencies, να καθαριστούν πριν την
   υποβολή (χωρίς --force).
