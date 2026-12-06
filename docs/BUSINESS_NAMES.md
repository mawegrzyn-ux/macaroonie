# One name for the group: plan

> **Approved.** On 6 Dec 2026 the owner approved every recommendation in section 3 (decisions 1 to 16, the Recommended answers), with lighter reviews. All twelve pull requests are built (6 Dec 2026): number 1 made the names rule, the data and Settings > Your business (migration 337), numbers 2 to 11 moved each area's readers onto it, and number 12 dropped the group Site name (migration 338, `migrations/338_website_drop_site_name.sql`). What they left is outstanding item 134 (`docs/claude/outstanding/website.md`). Sections 1 and 4 to 6 describe the code as it was at 8f788fe, before the work, and "today" in sections 2 and 3 means then too. The rule is `shared/businessNames.js`, the server loader `api/src/services/businessNamesSvc.js`.

Read from main at commit 8f788fe (5 Dec 2026). Nothing was changed or run. Revised on 6 Dec 2026 after two skeptics checked the first draft against the code. Section 7 says what was taken from them and what was not.

**Why this plan exists.** The gift voucher shop's consent sentence named Wingstop on One Thai's site. Brand name held "Wingstop" (the example text from the original design) and Site name held "One Thai". The website header puts Site name first, and the voucher wording puts Brand name first. Each one was "right" by its own rule, and nothing on screen showed the clash.

**What it delivers:**
- one name rule everywhere: the website, vouchers, loyalty, online orders, emails, reports, printed menus and Pepper
- every blank name box shows the name it is using
- a Legal business name, with the details a Privacy page needs (a contact email, and a company number and registered office if you want them)
- consent and newsletter wording you can edit, with placeholders for the names, filled in wherever guests see the words

---

## 1. What existed before the work (8f788fe)

### The name fields

"Who can change it" is a module permission, not a role. Owner and admin are only the defaults, and each role can be given or refused each permission.

| Field | Where on screen | Who can change it | What it is for |
|---|---|---|---|
| **Account name** | Platform > Tenants > Create tenant / Edit > Name | Macaroonie platform admins only. A group cannot rename itself. | The group's account: the account switcher, sign-in and invitation screens. Also sent to Stripe once, when the group first connects Stripe (not when the account is made). |
| **Brand name** | Brand & theme > Brand identity > Brand name. Also the New location wizard's Brand step. | Website Manage | "Your restaurant group's name, shown across every location." The box has no grey text, so when it is empty it shows nothing. A group with the Website module switched off cannot set it at all. |
| **Site name** | Website > Look & layout > Website name and sharing > Site name | Website Manage | "Shown in the website header next to the logo and in the footer. Leave empty to use the brand name." |
| **A location's Site name** | Website > pick a location > Give a location its own look > Brand identity > Site name | Website Manage | Part of a location's own look. Making the look copies the group's Site name into it. The New location wizard copies Site name, or else Brand name. |
| **Header Brand text** | Website > Header > Brand display > Brand text (grey text "Auto: site name"). A page with its own header has one too. | Website Manage | The words beside the logo. Its hint points at "Brand identity", where Site name no longer lives. |
| **Footer Copyright text** | Website > Footer > Copyright | Website Manage | The hint says "Leave blank for © {year} {brand}". Nothing fills those braces: anything typed in braces shows exactly as typed. |
| **Booking widget Header text** | Website > Reservations widget > Header text. The page builder's booking block has one too. | Website Manage | The grey text shows Site name, then Brand name. The widget itself never uses Brand name. |
| **Gift voucher From name** | Gift vouchers > Settings > Emails > From name ("Empty: your brand name.") | Vouchers Manage | When a venue has an email From name, that one wins, so the hint is not always true. |
| **Loyalty words** | Loyalty > Programme > Joining: three boxes (what guests agree to, the newsletter box, the account-only words) | Loyalty Manage | Only the account-only words fill {brand}. The other two are shown and recorded exactly as typed: on the web, at the till and in the recorded consent. |
| **Legal business name** | Does not exist | n/a | No company name, company number, registered address or privacy contact email is stored for a group. |

Per-venue names also exist: Venue name, Name on receipts, and the Emails From name. They name a location, not the group, and stay as they are.

### Where each is used, and the orders that disagree

| What people see | Name used today, in order of preference |
|---|---|
| The website header | Header Brand text → Site name → Brand name → Account name |
| The website footer and its © line | Site name → Brand name → Account name |
| Browser tab titles, search results, social sharing, search engine data, the AI crawler file, order, loyalty and voucher page titles, the empty-site welcome, the staging password page | Site name → Account name (**Brand name skipped**) |
| Booking widget at a location | Site name → the venue's name |
| Booking widget for the whole group | Site name → Account name |
| Widget look-up used by other websites | Site name → the web address slug |
| Manage-booking page | The heading uses Site name → venue name. The tab title uses venue name → Site name. |
| **Gift voucher and online order consent and newsletter sentences** | **Brand name** → Site name → Account name → "We" |
| Voucher emails and pages, loyalty and wallet cards, Pepper's guest chat, the theme maker, report emails | Brand name → Site name → Account name |
| Printed and PDF reports | Brand name → Account name (Site name skipped) |
| Printed menus, supplier orders and returns, kiosk preview links, Pepper for staff, Pepper's new location planner | Account name only |
| Booking, order and receipt emails | The venue's name, then "Macaroonie". No group name at all. |
| Generated Terms, Privacy and Cookies pages | Brand name → Site name → Account name → "Our Restaurant". The name is typed into the page once, when it is generated, and never updated. |

That is at least eight orders across about 50 places.

**Published and live copies differ too.** The website shows the copy taken when you last pressed Publish. Vouchers, online orders, loyalty, Pepper and reports read the latest saved value at once. So an unpublished change to Brand name already reaches the consent sentence while the website still shows the old name. A location's own Site name is also read from the published copy.

### Other things found
- **Blank boxes say nothing.** Two hints are wrong:
  - Site name's "Leave empty to use the brand name" is true for the header and footer only. The tab title skips straight to the Account name.
  - The header's "site name from Brand identity" is out of date.
- **The page title hint never shows the site's name.** When Site name is empty, Pages > Search and sharing reads "Empty: Private dining." with no site name after it. The page asks for the Account name under a label that does not exist, so it always gets nothing.
- **Copies go stale.** Giving a location its own look, and the New location wizard, both copy the group's name into the location. Later renames never reach those locations.
- **The location's own name skips the header and footer.** It only reaches the browser tab and search results.
- **The Brand page claims too much.** It says the brand reaches kiosks, menu screens and printed menus. Printed menus use the Account name. Kiosks and menu screens show no group name at all, only the logo or the venue.
- **The voucher shop preview leaves out the wording.** In the page builder, the gift voucher shop does not draw the consent sentences, so nobody could see the Wingstop wording before it went live.
- **Consent wording is fixed in the code** for both gift vouchers and online orders.
- **There are three newsletter sentences.** Vouchers and online orders share one: it is fixed, and written twice word for word. Loyalty has its own, which is editable, uses other words and has no name. A newsletter sign-up block (N3) is planned. All of them feed the same newsletter tick on the customer.
- **A sale records the words worked out again at purchase, not the words the buyer saw.** The voucher shop and online checkout both rebuild the sentence when the purchase starts. If the group is renamed between page load and purchase, the sale records words the buyer never read.
- **Online orders link the Privacy page and record the link.** The voucher shop and the loyalty join form show no link and record none.
- **The generated Privacy page has no contact.** It says "Email us using the address below" and then "please contact us", with no address. It says "[name] is the controller of any personal data". It lists bookings, online orders, marketing and analytics, but not gift vouchers or loyalty accounts. It names only Stripe and the email provider as processors, but guest chat also sends what guests type to the AI provider.
- **Five placeholder sets exist already:** the online ordering block's {venue} and {address}, booking emails' {{venue_name}}, the voucher card designer's {value}, {from} and others, the kiosk's {name} and {n}, and loyalty's {brand}. There is also a filler with a typo finder for receipt QR codes ({check_no} and others).

---

## 2. The proposal

### 2.1 One name rule

Every place uses one rule:

- **Brand name** is the group's name. Empty: the Account name.
- **Website name**: a location's own Site name on that location's pages, otherwise the Brand name.
- **Legal business name**: empty uses the Brand name (see 2.3).

One tenant is one brand (decision 15).

**On each screen:**
- **Brand & theme > Brand identity > Brand name.** It stays where it is, with a new hint: "Your group's name: on the website, gift vouchers, loyalty, emails, printed menus and reports." The card's description loses the untrue "kiosks, menu screens".
- **Website > Look & layout > Website name and sharing.** Site name goes (decision 1). The card keeps only the sharing picture and is renamed "Sharing picture".
- **A location's own look > Site name.** It stays. It now starts empty instead of being copied, with a new hint: "This location's name on its own pages: the header, footer, browser tab and search results." The header and footer now read it on that location's pages (today they read the group's).
- **Website > Header > Brand text.** It goes (decision 2). The header always shows the website name. Subtitle stays.
- **Website > Reservations widget > Header text.** It stays, and the widget's own name now follows the rule.
- **Website > Footer > Copyright text.** It stays, and now accepts {year}, {brand} and {legal_name}, which are filled in. A misspelt placeholder is refused on Save, and the check before publishing warns about one.
- **Platform > Tenants > Name.** It becomes "Account name", with the hint "Used wherever a group has no Brand name."
- **Settings > Your business** (new, decision 14): Legal business name, privacy contact email, company number, registered office, and the newsletter sentence (2.3, 2.4).

**What a guest sees.** The same name in the header, footer, browser tab, search results, link previews, booking widget, manage-booking page, voucher shop, emails, loyalty card, printed menus and kiosk preview links. A location with its own Site name shows it on its own pages, header and footer included, for example "One Thai Soho".

**What happens to existing data** (we are pre-production, so this is a clean switch):
- **The group's Site name:**
  - copied into Brand name where Brand name is empty
  - where the two differ, decision 9 decides which wins
  - removed in the last pull request, once nothing reads it (section 5)
- **Location Site names that are copies of the group's name** are cleared, so they follow the Brand name. A copy is a location name equal to the group's Site name, Brand name or Account name as they were before the change. The migration compares first and only then overwrites Brand name. Names that really differ are kept.
- **Header Brand text** is no longer read. It is cleared from the group header settings and from the group's published copy. Otherwise the Publish window reports "Header" as changed on every site until the next publish. Pages that had their own header just ignore it.
- **Empty-but-saved names** (a blank space or empty text) are cleaned to "not set".
- **Published copies:** the names stop being read from them (decision 3). They are taken out of every saved published copy when Site name is removed.

### 2.2 Showing where a name comes from

Every name box that can be left empty shows the name it is using:
- as grey text inside the box
- on a line under it: "Using your brand name: One Thai"

When the box has a value, the line goes.

| Screen > field | Words shown when empty |
|---|---|
| Brand & theme > Brand name | "Using your account name: One Thai. Macaroonie sets the account name; type a Brand name to use another." |
| Settings > Your business > Legal business name (new) | "Using your brand name: One Thai" |
| Settings > Your business > Privacy contact email (new) | "Your Privacy page has no address to write to. Add one." |
| A location's own look > Site name | "Using your brand name: One Thai" |
| Website > Reservations widget > Header text, and the booking block's Header text | "Using your brand name: One Thai". On a location with its own name: "Using this location's name: One Thai Soho". |
| Website > Footer > Copyright text | "Using: © 2026 One Thai Restaurants Ltd." |
| Website > SEO > Meta title | "Using: One Thai" |
| Website > Pages > Search and sharing > page title | "Using: Private dining – One Thai" (this also fixes the missing site name) |
| Gift vouchers > Settings > Emails > From name | The real name the email would use, e.g. "Using: One Thai", or "Using the Soho venue's email From name: One Thai Soho" |
| Gift vouchers > Settings > What buyers agree to | "{brand} becomes One Thai. {legal_name} becomes One Thai Restaurants Ltd.", and under the box "Buyers see: ..." with the names filled in |
| Settings > Your business > The newsletter box | The same hint, and "Guests see: ..." |
| Loyalty > Programme > Joining: all three boxes | The same hint, and "Guests see: ..." under each box |
| Website > Legal & cookies | "Your legal pages name: One Thai Restaurants Ltd" |

The Brand & theme preview, the theme maker cards, the builder's header and footer, and the New location wizard summary show the Brand name, falling back to the Account name.

Optional, at no extra effort, the same pattern for two venue boxes:
- Store tech > Receipts and payments > Name on receipts: "Using the venue's name: Soho"
- Emails > Sender identity > From name: the same

### 2.3 A Legal business name and the details a Privacy page needs

**On screen.**
- **Settings > Your business** (a new card, decision 14):
  - **Legal business name.** Hint: "The company that looks after your guests' details, used in consent and privacy wording. For example: One Thai Restaurants Ltd." Empty: "Using your brand name: One Thai".
  - **Privacy contact email** (decision 12). The address the Privacy, Terms and Cookies pages give for questions and data requests.
  - **Company number** and **Registered office** (optional, decision 12). Shown on the Privacy and Terms pages and, when filled, in the footer.
  - **The newsletter box** (2.4, decision 13).
- **Website > Legal & cookies gets a "Make fresh copies" button** (with an "Are you sure?" step). It replaces the three generated pages (Terms, Privacy, Cookies) with new ones that hold placeholders (decision 7). If a page was rebuilt in the page builder, its blocks are cleared too, because a page with blocks never shows its HTML. A locked block refuses the refresh in words. The fresh copies go live on the next Publish.
- **The new template** lists gift vouchers and loyalty accounts among what is collected, names the AI provider for guest chat as a processor, and gives the contact email. Legal wording needs a careful review: the macaroonie.com legal pages ran 1.69 times their estimate for this reason.

**Where the Legal business name is used** (decision 4):
- the gift voucher consent sentence
- the online order consent sentence
- the loyalty words, in all three boxes, wherever the owner puts {legal_name}
- the Terms, Privacy and Cookies pages
- the footer's © line
- supplier purchase orders and returns

**What a guest sees.**
- On vouchers and online orders: "I agree that One Thai Restaurants Ltd uses my details...".
- The newsletter line: "Send me the One Thai newsletter".
- The Privacy page: "One Thai Restaurants Ltd is the controller...", with the contact email.
- The voucher shop and the loyalty join form get the same "See our privacy policy" link that online orders have (decision 12).

**Existing data.** The fields are new and empty for every group, so everything shows the Brand name until they are filled. Pages generated earlier keep the name typed into them until "Make fresh copies" is pressed and the site is published.

### 2.4 Consent and newsletter wording you can edit

**On screen.**
- **Gift vouchers > Settings gets a new card, "What buyers agree to",** between Website and Card payments. It has one box of up to 600 characters, with its default shown as grey text. An empty box uses the default:
  > I agree to the gift voucher's terms, and that {legal_name} uses my details, and those I give for the person it is for, only to sell, send and look after this gift voucher.

  Under it, read only, is the group's newsletter sentence as buyers see it, with a link to Settings > Your business.
- **Settings > Your business > The newsletter box,** up to 400 characters (decision 13). Default:
  > Send me the {brand} newsletter: occasional, carefully crafted emails with news and offers. Optional. I can unsubscribe at any time.

  Vouchers and online orders use it. Loyalty's own newsletter box uses it too when empty. The planned newsletter block (N3) will read it.
- **Loyalty > Programme > Joining.** All three boxes take {brand} and {legal_name}. They are filled in on the loyalty web app, on the till's join form, and in the consent recorded on the member.

Under each wording box:
- **The hint:** "{brand} becomes One Thai. {legal_name} becomes One Thai Restaurants Ltd."
- **A "Buyers see:" or "Guests see:" line,** with the real names filled in.
- **A check before Save.**
  - A misspelt placeholder is refused in words: "{brnad} isn't a name we can fill in: use {brand} or {legal_name}".
  - Text over the limit is refused in words, never cut short silently.
  - The problem shows under the box it belongs to.
  - Today's voucher settings check only knows the reply address, and the settings cleaner silently cuts long text.

The page builder's gift voucher shop block draws the two ticks with the filled-in words, so the wording can be seen before the site goes live.

**What a guest sees.** In the shop's "Your details" step: the group's own words with the names filled in, and the privacy link. Each sale records the words the buyer was shown. The shop sends back a short fingerprint of the words it showed. If the words have changed since the page loaded, the purchase asks the buyer to tick again (decision 8). Today a sale records the words worked out again at purchase, which can differ.

**Existing data.** Nothing moves. Every group starts on the defaults above. The only difference from today: the consent sentence names the Legal business name, falling back to the Brand name. Past sales, orders and loyalty joins keep the words they recorded.

**Online orders** use the same consent default, the group's newsletter sentence, the same name rule and the same "tick again" check. Their consent sentence stays fixed for now (decision 6).

---

## 3. Decisions for you

1. **Does a group-level Site name stay at all?**
   - **Recommended: remove it.** Keep Site name only for a location's own look.
   - Why: a whole-website name that differs from the brand is exactly what caused the Wingstop wording. If the site should say something else, change Brand name.
   - Alternative: keep it as an optional override, empty by default, with the "Using your brand name" line. Then no removal pull request is needed (section 5).
   - Related: a location's own name stays inside "Give a location its own look" for now. Letting any location set a name without its own colours needs a new settings place, and can come later.
2. **Does the header's Brand text stay?**
   - **Recommended: remove it.** It is a third layer over Site name and Brand name.
   - Alternative: keep it, with "Using your website name: One Thai".
3. **When does a name change show?**
   - **Recommended: at once, everywhere, the website included.** The names leave the published copy. That includes a location's own Site name. It is read live, together with whether the location's own look is switched on, so a location's name and its look never disagree. The look's logo, colours and fonts still wait for Publish.
   - Why: emails, vouchers, receipts and reports cannot wait for Publish. A site that was published once and then left alone would otherwise keep its old name forever.
   - What you give up: name changes no longer go through staging.
   - Alternative: names wait for Publish everywhere guests see them. That keeps staging for names, but every consent, email and loyalty reader must then read the published copy. The new Legal business name would also have to be written as empty into every old published copy.
4. **Where is the Legal business name used?**
   - **Recommended:** consent sentences (vouchers, online orders, and all three loyalty boxes where you put {legal_name}), the three legal pages, the footer © line, and supplier purchase orders and returns. Today supplier documents show the Account name, but suppliers invoice the company.
   - Not on till receipts. VAT receipts are per venue and keep "Name on receipts".
5. **Placeholder words.**
   - **Recommended: {brand} and {legal_name}** (and {year} in the footer only). Loyalty already uses {brand}, so the words match the field labels and stay one set.
   - They are not added now to the online ordering block's title or the voucher card designer, which have their own sets. The misspelt-placeholder check only looks at boxes that take these names, so {venue} or {from} elsewhere are never refused or filled by mistake.
   - Alternative: one {business} word that means the Legal business name.
6. **Make online order consent wording editable too?**
   - **Recommended: not in this piece.** It gets the same defaults, the group's editable newsletter sentence and the name rule now. Editing its consent sentence can come later, on the online ordering settings.
7. **The legal pages.**
   - **Recommended:** the generated pages hold {legal_name} and {brand}, filled in each time the page is shown.
     - The fill covers the page's HTML and any block text. The names are escaped so they are safe in HTML.
     - "Make fresh copies" replaces the three pages and clears their blocks (a locked block refuses). Then Publish.
     - The builder's canvas and the page editor show the same filled-in names.
   - Alternative (about 30 minutes cheaper): keep typing the name in when the pages are generated, and fill only on "Make fresh copies".
8. **Changed consent wording applies to new sales only.**
   - Yes. Past sales keep the words they recorded.
   - **Recommended small addition:** the shop and online checkout send back a fingerprint of the words they showed. If the wording changed while the buyer was on the page, the purchase asks them to tick again.
     - This also fixes today's gap, where the recorded words are worked out again at purchase.
     - The server accepts the fingerprint as optional. A shop page loaded before a deploy (its script is cached for 5 minutes) still works.
9. **Groups where Brand name and Site name hold different names today.**
   - **Recommended: Site name wins**, because it is what guests saw on the website. This also fixes One Thai: Brand name "Wingstop" becomes "One Thai".
   - Then check Brand & theme once on each test group.
   - Alternative: Brand name wins, and you fix each group by hand first. Location names copied from "One Thai" would still be cleared, because the comparison uses the old names.
10. **Names staff see.**
    - **Recommended:** Pepper's staff chat says the Brand name ("the app One Thai runs on").
    - Pepper's new location planner gets the Brand name as the company, so new locations are named "One Thai Soho", not after the Account name.
    - The office sidebar, the account switcher, sign-in, device pairing and remote support keep the Account name. They are about the account, not the brand.
11. **Printed menus and kiosk preview links.**
    - **Recommended: the Brand name** instead of the Account name. People outside the group see both.
12. **The legal details a group gives.** Macaroonie gives exactly these for its own site: company name, number, registered office and email.
    - **Recommended:**
      - a privacy contact email, because the generated Privacy page is wrong without one
      - an optional company number and registered office, shown on the Privacy and Terms pages and, when filled, in the footer
      - the "See our privacy policy" link on the voucher shop and the loyalty join form, recorded on the sale or member as online orders already do
    - Alternative: the Legal business name only, with the rest recorded as a follow-up. The regenerated Privacy page then still names a controller with no way to contact them.
13. **Where the newsletter wording lives.**
    - **Recommended: one group sentence** in Settings > Your business. These read it:
      - vouchers and online orders, which already share the same words
      - loyalty's newsletter box, when it is empty
      - the newsletter block (N3), later
    - Alternative: a box in Gift vouchers > Settings, as first drafted. That makes a fourth newsletter sentence.
14. **Where the group's business details live, and who changes them.**
    - **Recommended:** Brand name stays on Brand & theme (Website Manage).
      - The Legal business name, privacy contact email, company number, registered office and newsletter sentence go on a new "Your business" card in Settings, in their own small table.
      - Settings is a core module that cannot be switched off. Owners and admins have Manage by default.
      - Vouchers, loyalty and purchasing depend on these details, so they should not sit behind the Website module.
    - Alternative: all of them on Brand & theme, under Website Manage (about 15 to 20 minutes cheaper). A group with Website switched off, or someone who manages Vouchers but not Website, then cannot set the words their consent sentences use.
15. **One brand per group.**
    - **Recommended: state it.** One tenant is one brand. A master franchisee with two brands registers two tenants. A location's own Site name covers its web pages only. Vouchers, loyalty, emails and reports name the group's one brand.
    - Record multi-brand groups as a follow-up if one is expected.
16. **Order of work.**
    - **Recommended:** small pull requests, one per area (CLAUDE.md rules 29 and 30):
      - first the shared rule and the data
      - then each area moves its own readers
      - last, a small pull request that removes the group Site name
    - This work goes before website step S3 (publish history and rollback), so S3 is built on published copies that hold no names.
    - Alternative: two or three large pull requests naming every area in their titles. That is about 2 to 3 hours cheaper in reviews and merges (section 5). But a reader missed there breaks guest pages in the same release.

---

## 4. Risks and what could break

### Published sites
- **Old published copies.** Every saved published copy holds Brand name and Site name, and each location's copy holds its Site name. Under decision 3 as recommended, the names stop being read from these copies, and the last pull request takes them out of every saved copy. Otherwise:
  - The old names keep winning on the live site.
  - "Override staging with prod" breaks once Site name is removed, because it writes every field of the published copy back as a column. The fix also makes it write only columns that exist.
  - The Publish window compares field by field, so a field cleared in the draft but not in the copy shows as changed on every site.
- **Publish history and rollback (S3, the next website step)** store published copies and write them back the same way. If S3 lands first, a rollback either fails on the removed column or brings the old names back. Recommended: S3 after this work, reusing the same "write back only columns that exist" step (decision 16).
- **If names wait for Publish instead** (decision 3, alternative), the new Legal business name must be written as empty into every old published copy. Otherwise the unpublished value leaks onto the live site (a lesson from the search and sharing step).

### Legal pages
- A page's HTML is only drawn when the page has no blocks. So placeholders must also be filled in block text, or "Make fresh copies" must clear the blocks. Both are planned (decision 7).
- The page HTML is printed as is, so the names must be escaped before they go in. A name such as "Smith & Sons" would otherwise break the page.
- Fresh copies go live only after Publish, because the live site reads the published pages.

### Locations
Clearing copied location names is safe only where the copy matches one of the group's old names exactly: the Site name, Brand name or Account name before the change. A location whose name really differs keeps it.

### Missed readers
- About 15 places in the server name the Site name column in their own SQL. Several are on guest pages: the widget look-up and venue widget, manage booking, online checkout, voucher purchase, the staging gate, and Pepper's guest search.
- Once the column is removed, a missed one stops its page with an error. Other places read every column and silently lose the name.
- The last pull request starts with a search for every remaining use. The column goes only when the search finds none.

### Shared files in the browser
The voucher shop and the online ordering page load shared files in the browser with no bundler. If the shared vouchers or loyalty rules start using the new names file, that file must be added to the files those pages serve. Otherwise the shop or the ordering page stops loading. The browser-modules test catches it in CI.

### Consent check
- The purchase request's consent part is strict, so the new fingerprint is optional.
- The shop's script is cached for 5 minutes. A buyer on the old script is not refused after a deploy. Their purchase records the words worked out at purchase, as it does now.

### Devices, receipts and print
- **Kiosks and menu screens** show no group name, so nothing changes there.
- **The venue hub's status page and the Android remote-support screen** show the Account name saved at pairing. They are not part of the change.
- **Till and kiosk receipts** use each venue's "Name on receipts" and are unchanged. The receipt designer is unchanged.
- **The till's loyalty join form** shows the programme's words with the names filled in.
- **Printed menus** move from the Account name to the Brand name.
  - Menus already printed keep the old name. The menu print designer's preview changes with them.
  - The field keeps its current name, so the menu release comparison keeps ignoring it. A new field name would have to join that ignore list, or every menu would show as changed against its live release.

### Loyalty and wallet cards
Wallet passes, and the loyalty app saved to a phone's home screen, keep the old name until the pass updates or the app is added again.

### Pepper
- Staff conversations already started keep the old name; new ones get the new one.
- Pepper's guest chat finds a restaurant by venue name, Brand name, Site name, Account name, town or postcode.
  - The same search serves the public guest assistant that outside AI assistants use, which is on by default.
  - Removing Site name removes a search word. A location's own Site name is not searched today.
  - The search moves to the rule's name and adds the location's own Site name.

### Reports and emails
- **Reports:** emailed and printed reports will finally agree, using the Brand name, then the Account name.
- **Gift voucher emails** use the Brand name.
- **Booking, order and receipt emails** keep the venue's name. A group-name field for booking email templates is a follow-up.

### Stripe and sign-in
- Stripe's business name comes from the Account name when the group first connects Stripe.
- The sign-in organisation name comes from the Account name when the account is made.
- Renames never reach either. That is unchanged and outside this plan.

### Consent records
- Old sales, orders and loyalty joins keep the words they recorded.
- The office's Sales tab shows only "Ticked by the buyer", not the words. Showing them is a follow-up.

### Typos and long text
- A misspelt placeholder would show to guests exactly as typed.
- So every box that takes placeholders refuses one on Save (2.4). The check before publishing warns about one in the footer or a legal page.
- Text over a box's limit is refused in words, not cut.

### Booking widgets embedded on other websites
The name returned by the public widget look-up changes from the Site name, or the address slug, to the Brand name. The field keeps its name, and its description in the widget API's documentation changes.

### Tests and shared files
- **Tests that check a name** need updating: about eleven test files, listed in section 6. Two of them set the group Site name through the API. Once the field goes, it is silently dropped, so their title checks would change without a failure that points at why.
- **Many areas are touched.**
  - The online order wording code sits in the kitchen area on the area map, although the ordering notes call it ordering's.
  - The publish code belongs to core.
  - Each pull request's title names any file it touches outside its area (section 5).

---

## 5. Size

These figures are what I expect each pull request to take, review, fixes and merge included. They are calibrated against recent steps:
- Website-only steps took 0.25 to 0.6 of their estimates (S1: 45 min against 70 to 100; B0 to B2: 79 against 140 to 190).
- Cross-area and legal-wording steps ran over (the macaroonie.com legal pages: 1.69 times).
- Reviews, a skeptic and fixes were about half of each gift voucher web step.
- A merge takes 13 to 15 minutes.

So do not halve these figures.

| # | Pull request | Build | Reviews and fixes | Merge | Minutes | Areas (title names the rest) |
|---|---|---|---|---|---|---|
| 1 | **The names rule and the data.** One shared rule: the three names, where each comes from (for the "Using" lines), filling {brand}, {legal_name} and {year} (escaped for HTML where needed), and finding misspelt placeholders. It follows the receipt QR filler's shape, and loyalty's account words move onto it. A server loader that reads the names in one query, listed as public in the area map. Migration 337 and its test. Settings > Your business (table, route, card). Unit tests. | 40 to 55 | 25 to 35 | 15 | 80 to 105 | website (shared, public); core (areas.json; `api/src/config/modules.js`, the Settings module's description); shell (Settings); loyalty (`shared/loyalty.js`, the account words on the filler); ordering (`api/src/routes/orderApi.js`, the ordering page serves the new shared files); reports (`api/src/reports/catalogue/website.js`, the new table's decision) |
| 2 | **The website on the rule.** Header and footer read the merged config (a location's own name included, read live), the footer © fill, tab titles, search data, the AI crawler file, page titles, the staging page, both booking widgets, the theme maker, the builder canvas, the office boxes with "Using" lines, the page title hint and the Platform label. Names come out of the publish lists and the compare. Legal pages with placeholders, block text filled, "Make fresh copies" with the lock check, and the new template. The check before publishing warns about misspelt placeholders. The location look and the wizard stop copying the name. | 80 to 115 | 45 to 60 | 15 to 25 | 140 to 200 | website; core (publish lists, Platform label); shell (widget page); dashboards (widget template); pepper (wizard summary); kitchen (wizard look copy) |
| 3 | **Bookings.** The widget look-up, the venue widget and the manage-booking page on the rule; the widget API's documentation. | 10 to 15 | 5 to 10 | 15 | 30 to 40 | bookings |
| 4 | **Gift vouchers.** "What buyers agree to" with its check (placeholders and length, shown under its box). The shop uses it and the group newsletter sentence. The privacy link, the fingerprint and "tick again", "Buyers see", and the From name "Using" line. Voucher emails, pages and print on the rule. The builder's shop block draws the ticks. | 45 to 65 | 25 to 35 | 15 | 85 to 115 | vouchers; website (the shop block's canvas) |
| 5 | **Loyalty.** All three boxes filled (web app, till join form, recorded consent), with their checks and "Guests see" lines. The newsletter box falls back to the group sentence. The privacy link on the join form. Loyalty and wallet names on the rule. | 20 to 30 | 10 to 15 | 15 | 45 to 60 | loyalty |
| 6 | **Online orders.** The consent default, the group newsletter sentence, the Legal business name, the fingerprint check. | 10 to 15 | 5 to 10 | 15 | 30 to 40 | kitchen (order service); ordering (the ordering page) |
| 7 | **Pepper.** Guest search and guest chat name, staff chat name, the new location planner's company. | 15 to 20 | 5 to 10 | 15 | 35 to 45 | pepper |
| 8 | **Reports.** Report emails and printed reports on the rule. The reports test files alone take 10 to 15 minutes. | 15 to 25 | 5 to 10 | 15 | 35 to 50 | reports |
| 9 | **Printed menus.** The print menu's name on the rule; its designer preview. | 10 to 15 | 5 | 15 | 30 to 35 | menus |
| 10 | **Supplier documents.** Purchase orders and returns name the Legal business name. | 10 to 15 | 5 | 15 | 30 to 35 | purchasing |
| 11 | **Kiosk preview links.** The share page's company name. | 5 to 10 | 5 | 15 | 25 to 30 | till |
| 12 | **Remove the group Site name.** First a search for every remaining use. Migration 338 drops the column and takes the names out of every saved published copy (the group's and each location's). "Override staging with prod" writes only columns that exist. The admin field and the API's field go, and the tests that set it change. | 25 to 35 | 15 to 20 | 15 | 55 to 70 | website; core (publish) |
| - | **Browser checks** at 1280, 1015 and 390 px: the office (signed in), the public site with the widget and manage page, the voucher shop, and the loyalty app. Each pull request carries its own area's Help, Docs, notes and changelog. | 45 to 70 | - | - | 45 to 70 | |

**Total: about 665 to 895 minutes, so about 11 to 15 hours of agent time to merged**, across 12 pull requests.
- Building is about 5 to 7 hours of that, reviews and fixes about 2.5 to 3.5, merges about 3, and browser checks about 1.
- Pull requests 2 to 11 only need number 1, so they can be built side by side. That makes it about **7 to 9 hours end to end**.

These figures assume the recommended answers to decisions 12 to 14. They include the legal details, the group newsletter sentence, the privacy links and the Settings card, about 45 to 65 minutes of the build. Each one you decline takes its share off.

**The alternative shape** (decision 16): two or three large pull requests, about 6.5 to 9.5 hours to merged, against rules 29 and 30.

### Pull requests
- **Number 1 first.** Its title names the shared names rule, the shared location merge rule, `areas.json`, the Settings card (shell) and migration 337, and the files it touches in other areas: `shared/loyalty.js` (loyalty, a `shared/` rule another area owns: rule 30), `api/src/config/modules.js` (core, rule 30), `api/src/routes/orderApi.js` (ordering) and `api/src/reports/catalogue/website.js` (reports).
- **Numbers 2 to 11** in any order after it, each in its own area. Each title names any file the PR touches outside its area, as the search and sharing step's title named the publish file.
- **Number 12 last**, after every reader has moved, and before website step S3.
- If you keep the group Site name (decision 1, alternative), number 12 is not needed.

### Migrations
- **337** (in number 1; main's highest is 336_pepper_image_makers.sql):
  - the Settings > Your business table (row-level security forced, and a test fixture row)
  - Site name copied into Brand name (decision 9)
  - copied location names cleared, by comparing with the old names
  - Header Brand text cleared from the group header settings and its published copy
  - blanks cleaned
- **338** (in number 12; the next free number when its branch starts): the group Site name dropped, and the names taken out of every saved published copy.
  - Built as `338_website_drop_site_name.sql` (6 Dec 2026). It also takes the header's old Brand text (`brand_text`) out of every saved header block, at any depth in the home, location and extra pages' blocks and in the published copy: 337 cleared it from the group header settings only. The API drops a `site_name` sent for the group (the body schema is not strict) rather than refusing it.
- If another branch takes a number first, use the next free number when the branch starts. The voucher wording needs no migration: it lives in the existing voucher settings.

### The one shared rule
One file in the shared folder, public in the website area, is the only place that works out a group's name and fills the placeholders. The website, the office and every server reader call it, through one server loader listed as public in the area map. Loyalty's account words stop doing their own fill. Nothing works out the name again in a page, an email, a report or a Pepper tool.

---

## 6. Technical appendix

Paths are relative to the repository root at 8f788fe.

### Inputs (where a name is typed)
- **tenants.name**
  - Platform.jsx:258-261 (create, placeholder "Wingstop UK") and 440-448 (edit).
  - Saved by POST /api/platform/tenants (api/src/routes/platform.js:306-337, TenantBody 48-57) and PATCH /api/platform/tenants/:id (platform.js:368-382, UPDATE at 375).
  - The Auth0 display_name is set only at create (platform.js:317-320). Stripe gets the name only in onboardingLink(), when the group has no Stripe account yet (stripeConnect.js:577-590).
  - Column: migrations/001_tenants_users.sql:22, NOT NULL.
- **tenant_site.brand_name**
  - admin/src/pages/Website.jsx:4030-4033 (BrandIdentitySection, testid brand-name).
  - IDENTITY_PARTS.brand at Website.jsx:3971-3975. has() hides it for a venue at 3982.
  - Hosted on Brand.jsx:40 and venueSetup/steps.jsx:275.
  - Saved by PATCH/POST /api/website/brand-defaults (website.js:1047-1075) or PATCH /tenant-site (website.js:707), both behind requirePermission('website','manage') (website.js:41-44).
  - TenantSiteBody is at website.js:224-227: z.string().max(200).nullable(). The object is not strict, so an unknown key is silently dropped.
  - The admin save sends '' as null (Website.jsx:4000). The API itself would store ''.
  - Column: migrations/027_per_venue_websites.sql:71 (comment: e.g. "Wingstop").
- **tenant_site.site_name**
  - Website.jsx:4035-4038, part 'site' rendered at 3952.
  - Column: migrations/043_tenant_site.sql:48.
- **website_config.site_name**
  - Website.jsx:4035, part 'all' with venueId at 3957.
  - Copied in addOverride at Website.jsx:3846-3862 (tenantSite.site_name ?? null). removeOverride at 3871-3872 sets use_brand_override to false and keeps the name.
  - Copied by storeSetup.js:346-355 ownLook (site_name ?? brand_name; '' passes through).
  - VenueConfigBody is at website.js:377. PATCH /website/config?venue_id= is at website.js:1132-1158.
- **Header brand_text**
  - SiteBlockEditors.jsx:116-121 (placeholder "Auto: site name").
  - Defaults: blockRegistry.js:112 and 828. Anchor label: 691.
  - Saved as tenant_site.header_config (BrandHeaderSection.jsx:27) or in a page's own header block (home_blocks, website_config.page_blocks, website_pages.blocks).
- **Footer copyright_text**
  - Editor: SiteBlockEditors.jsx:233-236.
  - footer.eta:18 fills nothing. It builds its default with a template literal inside `<% %>`, which CLAUDE.md rule 26 forbids. The new default is built by joining strings through the shared fill.
  - Canvas footer: siteBlocks.jsx:118 (fallback 'Your brand').
- **Widget header_text**
  - ReservationsWidget.jsx:171-177 (placeholder site_name || brand_name || 'Site name').
  - Block version: SiteBlockEditors.jsx:1359-1362.
  - Rendered at reservations_widget.eta:75.
- **Voucher email.from_name**: SettingsTab.jsx:127-131 (hint "Empty: your brand name.").
- **Voucher settings**
  - normaliseVoucherSettings() at shared/vouchers.js:308-329 drops unknown keys. It is a whole-tree save (vouchers.md:50). Its text() at shared/vouchers.js:289 silently cuts long text (v.trim().slice(0, max)), against vouchers.md:59.
  - voucherSettingsProblems() is at shared/vouchers.js:335-339 (vouchers.md:59: refuse in words, never blank).
  - saveSettings() throws 422 with code 'reply_to' only (voucherSvc.js:184-186), and SettingsTab.jsx:133-135 shows problems under the reply box only. Both need generalising.
  - Routes: GET/PUT /api/vouchers/settings (vouchers.js:244-258; SettingsBody 126). PUT is behind requirePermission('vouchers','manage') (vouchers.js:251). saveSettings() is at voucherSvc.js:178-193.
- **Loyalty signup texts**
  - Loyalty.jsx:471-489. Only the account-only box (484-487) has a placeholder hint.
  - Defaults at shared/loyalty.js:128-136. DEFAULT_TERMS and DEFAULT_MARKETING have no name; DEFAULT_ACCOUNT_TERMS has {brand}.
  - normaliseProgramme signup at 166-173 (limits 600/400/300/600).
  - accountTerms() at 195-198 (split/join, fallback 'us') is the only fill.
  - terms_text and marketing_text go unfilled:
    - recorded at loyaltySvc.js:203-204 (join), 252 (joining later) and 273 (newsletter later)
    - sent by loyaltyApi.js:168
    - shown by loyaltyApp.js:234, 242, 448 and 474
    - sent to the till by loyaltySvc.js:1137 and shown at pos/src/components/LoyaltyModal.jsx:176-180
- **Per venue**
  - pos_settings receipt_name, receipt_address and vat_number (SettingsSection.jsx:79-88; migrations/156_pos.sql:55-57).
  - venue_email_settings.from_name (EmailTemplates.jsx:806-815).
  - venues.name (Venues.jsx:71).
- **Legal pages**
  - POST /api/website/legal-pages (website.js:1330-1378). brandName at 1340. email is always null (1341). Only missing slugs are created (1350-1360), as content only with no blocks (1363-1374).
  - Templates: defaultLegalContent at website.js:457-515.
    - Terms at 466.
    - Privacy at 481 ("is the controller"), with the processor list at 493 (Stripe and the email provider only) and "Email us using the address below" at 495.
    - Cookies at 503.
  - Rendering: page_body.eta:5-17.
    - Blocks win; content is output raw with `<%~ it.page.content %>`.
    - The page editor's HTML box is "Used only when the page has no blocks" (Website.jsx:3719-3721).
    - The live site reads snap.tenant_pages (siteDataSvc.js:363).
  - Admin: TenantLegalSection, Website.jsx:1601-1716. Every route that writes blocks needs the lock check (website.md:219).
  - Macaroonie's own details, for comparison: api/src/services/platformSite/company.js:9-16.
- **Dead code**: TenantNavSection at Website.jsx:1718-~1895 edits footer_copyright, which migration 047 dropped. It is never rendered.

### A. brand_text → site_name → brand_name → tenants.name
- api/src/views/site/blocks/header.eta:10 (logo alt 84, text 86). It reads it.tenant_site (:3), the group's row, never the merged location config.
- admin/src/components/website-builder/canvas/siteBlocks.jsx:26 brandFrom(). It has no tenants.name step: the fallback is 'Brand name' at 66, and the footer canvas at 118 falls back to 'Your brand'.
- The canvas is a second implementation of the partials (website.md:102): change both.

### B. site_name → brand_name → tenants.name
- footer.eta:11 (© line 18, brand block 60-61). It reads it.tenant_site (:3).
- Website.jsx:4153 ThemePreview, with no tenants.name step.
- ReservationsWidget.jsx:176, placeholder only.

### C. site_name → tenants.name (brand_name skipped)
- head.eta:168 _siteName (title 178-179), 210 (Restaurant JSON-LD; location: venue.name), 241 (breadcrumb), 276 (og:site_name).
- empty_state.eta:9.
- siteRenderer.js:224-235 stagingGate, which reads the draft.
- siteRenderer.js:599, 612, 652 and 714: order, order with blocks, loyalty and voucher page titles. They read bundle.config, so a location's own name reaches them.
- siteRenderer.js:811 and publicSite.js:71: llms.txt, two copies.
- siteRenderer.js:1061-1118 group widget (1106, 1118).
- Website.jsx:3717 PageSeoFields siteTitle. The hint at 3529 drops the dash and the name when siteTitle is empty.
  - The tenantName at Website.jsx:4425 reads me.tenant.name, but /api/me returns current_tenant (platform.js:229), so it is always ''.
  - PageBuilder.jsx:136 takes tenantName and never reads it.

### D. site_name → venue.name
- siteRenderer.js:940, 970, 979 (venue widget, reads the draft).
- widgetApi.js:316, 329.
- manage/index.eta:86 (h1: site_name → venue). The title at :6 is the other way round (venue → site_name → 'Restaurant'). The data comes from guestBookingSvc.js:19-42 (ts.site_name at 30).

### E. site_name → slug
- widgetApi.js:279: COALESCE(ts.site_name, t.slug), with no NULLIF, so '' is returned as ''. Returned at 292; documented in the OpenAPI schema at 142.

### F. brand_name → site_name → tenants.name
- **Vouchers**
  - voucherSales.js:145-157 shopWords() (NULLIF, 'We').
    - Recomputed at startPurchase (voucherSales.js:403-407), which stores voucher_sales.consent. The recorded words are worked out again there, not taken from what was shown (shopFacts at 214-217).
    - The purchase body's consent is z.object({terms, marketing}).strict() at voucherSales.js:350.
  - Shown by assets/voucherApp.js:397-398, with no privacy link.
  - voucherSvc.js:548-565 brand() (JS ||), used by:
    - voucherEmails.js:123-195. Business at 246; from at 254 = settings from_name → venue mail from_name → business.
    - voucherPage.js:180 and 259.
    - voucherPrint.js:336.
    - vouchers.js:262 (GET /api/vouchers/brand). In the admin this is CardFace.jsx:59 useVoucherBrand. shared/voucherLayout.js:742 and 779 carry the name, but the card never draws it.
  - The shop's script and its shared files: SHOP_FILES at voucherApi.js:67. They are read once at start and served with Cache-Control public, max-age=300 (voucherApi.js:82).
- **Online orders**
  - orderSvc.js:668-686 loadPrivacy() (NULLIF, 'We'; policy_url at 671-675).
  - Recomputed at orderSvc.js:804-810, which stores orders.consent with policy_url (808).
  - Shown at orderApi.js:180 and ordering.eta:1564-1569 (the privacy link at 1569).
  - Shared files served to the ordering page: SHARED_JS at orderApi.js:52-54 (includes 'loyalty'). api/test/browser-modules.test.mjs follows every import of these pages.
- **Loyalty**
  - loyaltySvc.js:1067-1088 tenantSite() (JS ||). joinMember at 203. Sign-in code email at 877-891 (business at 879).
  - loyaltyApi.js:154, 170, 189-190, 221-225, 360, 380.
  - loyaltyPage.js:52 and 67 (manifest name).
  - walletSvc.js:313 (organizationName) and 387 (issuerName).
- **Pepper**
  - aiApi.js:48-56 chatTenant (NULLIF).
  - ai/tools/guest.js:34 and 151. Plain COALESCE with no NULLIF, so '' wins.
  - The search at 164-169 matches v.name, brand_name, site_name, t.name, city and postcode, never website_config.site_name.
  - Guest MCP is on unless switched off (guest.js:162-163; migrations/148_ai_assistant.sql:34, default true).
- **Reports**: reports/send.js:276-279 (btrim and NULLIF; fallback 'Macaroonie').
- **Theme maker**: themes.js:79-84.
- **Legal pages**: website.js:1340 ('Our Restaurant').
- **Admin, with no tenants.name step**: ThemeMaker.jsx:282 ('Your restaurant') and venueSetup/steps.jsx:263 ('Your brand').

### G. brand_name → tenants.name (site_name skipped)
- reports/export/printPage.js:63-75 groupAbout(). Used by print.js:348-350, file.js:90 and send.js:524.

### H. Copies made once
- storeSetup.js:346-355 ownLook: site_name ?? brand_name, where '' passes through.
- Website.jsx:3846-3862 addOverride.
- website.js:1340 legal page HTML.
- stripeConnect.js:590 business_profile.name = tenants.name, at first Stripe onboarding.
- platform.js:317-320 Auth0 org display_name.
- ai/chat.js:275-278 stored system_prompt.
- Wallet passes; loyalty manifest.
- hub.json, from posApi.js:471-477 and 662-665.
- Android remote link (remoteSvc.js:61-67).

### I. tenants.name only
- **Pepper staff**: ai.js:271-277 and mcp.js:188, worded by ai/prompts.js:84-86.
- **Pepper's new location planner**: storeSetup.js:272 and 287 tenantContext() (company: tenant?.name), used by storeOpenings.js:164. storeOpeningAi.js:104 tells the model that a location's name is "usually the brand and the place".
- **Printed menus**
  - menus.js:723 (loadPrintMenu, 718-750; tenant_name at 748) → shared/menuLayout.js:365 and 368, menu_print*.eta.
  - shared/menuDiff.js:26-28 MENU_DROP lists 'tenant_name' as a print extra. Keep the key, or add the new one to MENU_DROP.
- **Supplier documents**: purchasingSvc.js:588 (documents) and purchaseReturnsSvc.js:208.
- **Kiosk preview**: posApi.js:515-520 (kiosk share 'company') → pos/src/kiosk/SharePage.jsx:71.
- **Account and device surfaces**:
  - posApi.js:471-477 and 662-665 (pairing, hub installer) → hub/src/statusPage.js:62.
  - android-app/remote/ui.js:66 and 122.
  - mcpOauth.js:87.
  - membershipSvc.js:11-20.
  - AppShell.jsx:210 and onward; MobileShell.jsx:113.
  - InstallerShell.jsx:81; TenantSwitcherModal.jsx:55.

### J. Venue name only (no group name)
- orderEmailWorker.js:91-131 (from: from_name → venue.name → 'Macaroonie').
- emailWorker.js:122-137.
- emailTemplates.js:218.
- emailSvc.js:340-396. renderTemplate fills {{key}} at 341-345. MERGE_FIELDS has only venue_name; the example is 'Wingstop Covent Garden' at 353.
- receiptSvc.js:69-74 and 230.
- ai/codes.js:85-105.
- shared/pos/printing.js:79 (receipt_name → venue.name).

### K. Publish copy and location merge
- siteDataSvc.js:62 and 72 (t.name AS tenant_name, always read live), 308 and 311, 337 ({...ts, ...snap.tenant_site}), 394 and 397.
- The sole venue: siteDataSvc.js:299 (draft) and 385 (published: mergeLocationConfig(tenantSiteFrozen, frozenVenueConfig)).
- loadLocationBundle (siteDataSvc.js:646-720):
  - It passes venueConfigOverride from published_snapshot.venue_configs (663-676) and keeps tenant_site as the group's row. That is why a location's site_name misses the header and footer.
  - To make a location's name live: read website_config.site_name and use_brand_override live in buildPublishedTenantBundle and loadLocationBundle for the name, and pass the merged name to the header and footer.
- publishSvc.js (core):
  - TENANT_SITE_CONTENT_FIELDS at 16-28 (brand_name, site_name, header_config).
  - WEBSITE_CONFIG_CONTENT_FIELDS at 34-47 (site_name at 35, use_brand_override at 47).
  - TENANT_AREAS: 'Header' (header_config) at 107; 'Brand & theme' at 110-111.
  - VENUE_BRAND_FIELDS at 123-126 (site_name).
  - Field-by-field compare at 173-180.
  - overrideStagingWithProduction at 236-250 writes every snapshot key back as a column (245 and 250). Dropped columns must be stripped from saved snapshots, and only known columns written. S3's rollback (docs/WEBSITE_BUILDER.md:221 and 255) will do the same.
- shared/siteConfig.js:13-17 BRAND_OVERRIDE_FIELDS (site_name, never brand_name) and 21-34 mergeLocationConfig (only with use_brand_override, non-null).
- The snapshot backfill pattern: migrations/335_website_page_seo.sql:14-21.

### L. Placeholder sets and fillers already in the code
- Online ordering block: ordering.eta:1855-1857 ({venue}, {address}); OnlineOrderingEditor.jsx:59-65.
- Booking emails: emailSvc.js:340-345 ({{key}}).
- Voucher card designer: shared/voucherLayout.js:124 PLACEHOLDERS.
- Kiosk words: shared/kioskText.js:5, 52, 57 ({name}, {n}).
- Loyalty: shared/loyalty.js:195-198 ({brand}).
- Receipt QR text, a filler with an unknown-key report and a typo matcher: shared/pos/ticketGraphics.js:394-401 (TOKEN, qrKeyLike) and 449-462 (fillQrText). The new names fill follows this shape (the text plus the unknown keys).
- The check before publishing: shared/publishCheck.js:206-221 (no text-placeholder rule yet).

### Tests that pin today's names
- api/test/website-brand.test.mjs:66-68 and 92-94.
- api/test/reports-print.test.mjs:324-335.
- api/test/themes.test.mjs:38-41.
- api/test/venue-wizard.test.mjs:40 and 98-102 (the location look's copied site_name).
- api/test/website-site-matches-builder.test.mjs:33.
- api/test/website-page-seo.test.mjs:53-56.
- api/test/website-links.test.mjs:32 and api/test/website-gallery-overlays.test.mjs:56 (PATCH tenant-site with site_name; silently dropped once the field goes).
- api/test/loyalty.test.mjs:150-151.
- shared/test/loyalty.test.mjs:213-220.
- shared/test/siteConfig.test.mjs:18-20.
- The voucher consent shape stays valid while the fingerprint is optional: api/test/support/fixtures/vouchers.mjs:78, vouchers-web.test.mjs:81, vouchers-account.test.mjs:84 and stripe-own-account.test.mjs:59.
- vouchers-web.test.mjs:167-168 and 215-216 match only /gift voucher/, /newsletter/ and /agree/, which the new defaults still match.

### Help and Docs that describe today's orders
- Help:
  - help/brand.jsx:17, 29 and 50
  - help/website.jsx:60, 466 (the Publish window lists Brand & theme), 645, 795, 973
  - help/online-orders.jsx:245
  - help/loyalty.jsx:264
  - help/reports.jsx:281
  - help/vouchers.jsx:90, 222, 254, 360
  - help/team.jsx:130 ("Enter the franchise name (e.g. "Wingstop UK")" for the Account name)
  - help/customers.jsx:87 (the newsletter only "when they order online")
  - a new Help section for Settings > Your business
- Docs:
  - docs/web-ordering.jsx:96-102
  - docs/website-cms.jsx:149, 174, 186-196, 224-227, 361 (title order), 541
  - docs/loyalty.jsx:116-117 (the accountTerms signature) and 247
  - docs/vouchers.jsx:669
  - docs/menus.jsx:608
  - docs/pos.jsx:1421
- In the app: Brand.jsx:34 ("The website shows brand changes once it is published", testid brand-publish-note), untrue under decision 3.
- Menu record: shared/nav/website.js:11 (Brand description).
- Public API: widgetApi.js:142 (OpenAPI site_name).

### Notes that apply
- website.md:
  - 102: canvas components are a second implementation of the partials.
  - 106: trace render paths, not save paths.
  - 123: publish lists and TENANT_AREAS.
  - 130: IDENTITY_PARTS; a new field joins a part.
  - 198 and 205: snapshot backfill, and the draft leaking through old snapshots.
  - 207: "site title is site_name || tenant name". Correct it under the new rule.
  - 219: every route that writes blocks needs the lock check.
- vouchers.md:50 (whole-tree save) and 59 (refuse in words).
- ordering.md:35: newsletter consent only from the guest; new guest-data places reuse loadPrivacy's wording.
- outstanding/vouchers.md:105: one public helper for the shop and order wording. This plan closes it.
- outstanding/shell.md:175: the booking widget has no privacy line. Not in this plan.
- outstanding/website.md:44: S3 is the next website step.
- Area map (areas.json):
  - core: publishSvc.js, platform.js
  - shell: ReservationsWidget.jsx, Settings.jsx
  - dashboards: api/src/views/site/reservations_widget.eta
  - pepper: admin/src/components/venueSetup/**, storeOpenings and storeOpeningAi
  - kitchen: orderSvc.js, storeSetup.js
  - ordering: ordering.eta, orderApi.js
  - bookings: widgetApi.js, guestBookingSvc.js
  - website: canvas/voucherBlocks.jsx, manage/index.eta, siteRenderer.js
  - till: posApi.js
  - menus: menus.js, menuLayout.js, menuDiff.js
  - reports: printPage.js, send.js
  - A new server loader in api/src/services belongs to no area until it is added there, as public.
- Next free numbers: migration 337; outstanding item 133.

---

## 7. Checked

The two skeptics sent 35 findings (21 and 14; four pairs say the same thing from both sides). I checked each against the code at 8f788fe. **33 were applied in full and 2 in part. None was dropped whole.** The parts dropped:

- **Report tests that check the group line (part of the tests finding).** Dropped. reports-pdf.test.mjs:144 and reports-pages.test.mjs:235 check "Thai House", the seeded tenant's Account name (support/seed.mjs:25), on a tenant with no Brand name. Printed reports keep Brand name then Account name, so those lines do not change.
- **The link to outstanding item 131 (part of the AI image makers finding).** Dropped. Item 131 is about macaroonie.com's own Terms and Privacy pages (outstanding/pepper.md:204), not a group's generated pages. The rest of the finding holds and was applied: the generated Privacy page's processor list names only Stripe and the email provider, though guest chat sends guest messages to the AI provider.

The findings also corrected these points in the draft:
- who can change each field: module permissions, not "owners and admins"
- what Pepper's guest search matches
- when the name reaches Stripe
- the page title hint's symptom
- that sales record words worked out again at purchase, not the words shown
- the area of each file and pull request
- vouchers-web.test.mjs, taken off the list of tests to change
- the estimate, now one figure that includes reviews, fixes and merges