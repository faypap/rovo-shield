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

## Forge LLMs (έρευνα στα docs, 9/12/2026, χωρίς κώδικα ακόμα)
- Πακέτο: `@forge/llm` (npm latest 1.1.1, εξαρτάται από `@forge/api` ^8.6.0,
  που ήδη έχουμε). `import { chat } from '@forge/llm'`, επίσης `stream`, `list`.
  https://developer.atlassian.com/platform/forge/runtime-reference/forge-llms-api-reference/
- Κλήση: `chat({ model, messages, max_completion_tokens?, temperature?, top_p?,
  tools?, tool_choice? })`. Messages με role system/user/assistant/tool. Απάντηση:
  `choices[].message`, `choices[].finish_reason`, `usage.input_tokens/output_tokens`.
  Μόνο κείμενο.
- Manifest: module `llm`, μία φορά ανά app, `model: [claude]` (μόνο η οικογένεια
  claude υποστηρίζεται). Κανένα scope ή permission δεν αναφέρεται.
  https://developer.atlassian.com/platform/forge/manifest-reference/modules/llm/
- Η προσθήκη του module = major version, ο admin κάθε υπάρχουσας εγκατάστασης
  πρέπει να την εγκρίνει. Στο Marketplace και στην εγκατάσταση δηλώνεται ότι
  το app χρησιμοποιεί Forge LLMs. https://developer.atlassian.com/platform/forge/runtime-reference/forge-llms-api/
- Μοντέλα: υπάρχει `claude-haiku-5-5` (ACTIVE, απόσυρση όχι πριν τις 7/10/2027) και
  `claude-haiku-4-5-20251001`. Επίσης Sonnet 4.6/5/5.5, Opus 4.6 έως 5.5.
  Ειδοποίηση απόσυρσης τουλάχιστον 6 μήνες όπου γίνεται.
  https://developer.atlassian.com/platform/forge/runtime-reference/forge-llms-models/
- Το Haiku 5.5 ΔΕΝ δέχεται temperature ούτε top_p: τα παραλείπουμε.
- Δεν υπάρχει JSON mode / response_format. Το JSON το ζητάμε στο prompt και το
  επικυρώνουμε εμείς (ήδη κανόνας στο CLAUDE.md). Tools υπάρχουν, δεν τα δίνουμε.
- Όρια ανά εγκατάσταση: 100 requests/λεπτό, 500K tokens/λεπτό ανά μοντέλο,
  Haiku context 200K in / 64K out. Inference ως 5 λεπτά μόνο με Async events,
  αλλιώς ισχύει το timeout της function. https://developer.atlassian.com/platform/forge/limits-llm/
- Κόστος: ΚΑΝΕΝΑ δωρεάν όριο, όλα χρεώνονται στον developer (στον Forge
  λογαριασμό). Haiku 5.5: $0.50 / 1M input, $2.50 / 1M output tokens.
  https://developer.atlassian.com/platform/forge/runtime-reference/forge-llms-api-pricing/
  Εκτίμηση (δική μας, όχι από τα docs): ~2.000 tokens in + 150 out ανά κλήση
  ≈ $0.0014, άρα τα $5 φτάνουν για ~3.500 κλήσεις.
- Runs on Atlassian: "The app retains its Runs on Atlassian eligibility after the
  module is added." https://developer.atlassian.com/platform/forge/runtime-reference/forge-llms-api-reference/
- Moderation: τα requests περνούν τους ίδιους ελέγχους με το Rovo, τα high-risk
  μπλοκάρονται. https://developer.atlassian.com/platform/forge/runtime-reference/forge-llms-api/
  Πιθανό πρόβλημα για εμάς: στέλνουμε σκόπιμα κακόβουλο κείμενο.

### Ανοιχτά (δεν βρέθηκαν στα docs)
- EAP / preview / GA και διαθεσιμότητα ανά region.
- Αν υπάρχει ρύθμιση "AI enabled" στο site και τι γίνεται αν το AI είναι κλειστό.
- Default μοντέλο (δίνουμε πάντα ρητά `claude-haiku-5-5`).
- Λίστα κωδικών σφάλματος, και τι επιστρέφει το moderation όταν μπλοκάρει.
- Retention δεδομένων και αν το περιεχόμενο φεύγει σε τρίτους.
- Αν το `forge tunnel` υποστηρίζει κλήσεις LLM.
- Μέγιστο μέγεθος payload πέρα από το context window.

## Scopes που χρησιμοποιήθηκαν
read:confluence-content.summary, read:confluence-content.all,
read:page:confluence, read:comment:confluence, read:attachment:confluence,
read:jira-work

Το app είναι "eligible for Runs on Atlassian" (καμία κλήση εκτός Atlassian).

## Ανοιχτά ρίσκα (με σειρά προτεραιότητας)
1. Κλήση LLM μέσα από το Forge: native λύση υπάρχει (Forge LLMs, βλ. πάνω) και
   κρατά το Runs on Atlassian. Μένει spike κώδικα: latency, moderation σε
   κακόβουλο κείμενο, πραγματικό κόστος ανά κλήση.
2. Εξαγωγή κειμένου από συμπιεσμένα PDF μέσα στα όρια μνήμης και χρόνου του Forge.
3. Live Docs: στέλνουν κάποιο event;
4. Inline comments: /wiki/api/v2/inline-comments/{id} (δεν δοκιμάστηκε).
5. Attachments στο Jira (δεν δοκιμάστηκε).
6. Εγγραφή: labels, δημιουργία issues, UI panels (δεν δοκιμάστηκε).
7. Collapsed/expand macros ως τρόπος απόκρυψης (δεν δοκιμάστηκε).
8. npm audit: 11 vulnerabilities σε dev dependencies, να καθαριστούν πριν την
   υποβολή (χωρίς --force).
