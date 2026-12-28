# WhatsApp for guests: the research and its sources

The evidence behind `docs/WHATSAPP.md`, gathered on 28 Dec 2026. Reference only.

## How far to trust it

- **Opened and read**: GOV.UK (FSA, CMA) and legislation.gov.uk.
- **Refused by this environment's network** (the name doesn't resolve): `developers.facebook.com`, `www.whatsapp.com`,
  `business.whatsapp.com`, `whatsappbusiness.com`, `ico.org.uk`, `www.twilio.com`, `360dialog.com`, `docs.360dialog.com`,
  `techcrunch.com` and the vendors' blogs tried. Nothing was done to get round it.
- **Index**: a web search limited to the official site, which answers with a summary and some quotes. The page itself was not seen. Wording,
  dates and exceptions can be lost, so these are leads to confirm, not proof.
- **Report**: articles by companies that mostly sell WhatsApp services. Several copy one another.
- To settle the index claims, a person opens the links below, or the owner allows the first five hosts in the environment's network settings
  and a session reads them (item 801).

## Meta and WhatsApp

| Claim | How known | Source |
|---|---|---|
| Free-form replies are charged since 1 Oct 2026; 1,000 free per business phone number a month, no carrying over; same rate as utility; no volume tiers; reactions free; without a payment method nothing is delivered past the free ones; utility templates inside the 24 hours are charged too | Index. Some of Meta's pages still speak of October in the future tense, and one article says parts of Meta's pages still called replies free on 13 Oct | developers.facebook.com/documentation/business-messaging/whatsapp/pricing and .../pricing/non-template-messages |
| UK rates from 1 Oct 2026: 4.58p marketing, 1.59p utility, authentication and service, before VAT | Report, several agreeing. One (conferbot.com) says about 3.8p for utility | whautomate.com/whatsapp-business-api-pricing-uk, hyperdriveai.co.uk/blog/whatsapp-business-cost-uk, allset.chat/guides/whatsapp-business-pricing-uk |
| Terms paragraph 4.7: AI providers may not use the platform where AI is the "primary (rather than incidental or ancillary)" function, as Meta judges; no training on the data except a model for the business's exclusive use | Index | www.whatsapp.com/legal/business-solution-terms |
| The separate price for AI providers doesn't change what other businesses pay | Index | .../whatsapp/pricing/ai-providers |
| 24 hour window; templates outside it; automation needs "prompt, clear, and direct escalation paths"; opt-in naming the business; conditional limit on health information | Index | whatsappbusiness.com/policy, .../whatsapp/getting-opt-in |
| Accepted ways to a person: handover in the chat, phone, email, web support, a visit, a form. Policy last changed 23 Sep 2026 | Report, several agreeing | monochat.ai/blog/ai-to-human-handoff, naatchat.com/blog/whatsapp-business-messaging-policy-rules-enforcement |
| `X-Hub-Signature-256` is an HMAC-SHA256 of the body with the app secret; retries up to 7 days, repeats are the receiver's to catch; batches of up to 1,000 | Index. Largest body and promised order: not found | .../whatsapp/webhooks/create-webhook-endpoint, developers.facebook.com/docs/whatsapp/cloud-api/guides/set-up-webhooks |
| Buttons 3 of 20 characters, body 1,024; lists 10 rows of 24, body 4,096; typing sign up to 25 seconds. Longest plain text: not found | Index | .../messages/interactive-reply-buttons-messages, .../interactive-list-messages, .../cloud-api/typing-indicators |
| Usernames: the phone number can be missing; an id per person and business in webhooks since April 2026, sending to it since July 2026; notice when a person's number or id changes | Index | .../whatsapp/business-scoped-user-ids |
| Coexistence: UK added 23 Oct 2025 (the date is from a report, cosend.app); app 2.24.17 or later; only through a Solution Partner or Tech Provider; 20 messages a second; app messages free, copied by `smb_message_echoes`, outside the 24 hours; broadcast lists, disappearing, view-once and live location off; linked devices unlinked; a new phone cuts the link | Index | .../embedded-signup/onboarding-business-app-users, .../whatsapp/changelog, .../reconnect-offboarded-coexistence-clients |
| The app must be opened about every 14 days; groups not copied | Report. Searched for on Meta's site and not found | sendseven.com/en/blog/whatsapp-coexistence-guide-2026 and others |
| A business using its own number needs no app review; a Tech Provider needs business verification and app review with two videos; access verification ended (post of 9 Oct 2026); 200 new customers in 7 days (may be out of date) | Index | .../solution-providers/get-started-for-tech-providers, .../solution-providers/app-review, developers.facebook.com/blog/post/2026/10/09/retiring-access-verification-for-tech-provider-apps |
| A Tech Provider's customers add their own card and own their account | Index | .../embedded-signup/onboarding-customers-as-a-tech-provider, .../solution-providers/overview |
| Writing first: 250 people a day, 2,000 after verification | Index | .../whatsapp/messaging-limits |
| Meta keeps messages at most 30 days; it is the processor. Meta Platforms Ireland for the Cloud API terms, WhatsApp LLC with a UK addendum on another page | Index; the two pages disagree | .../whatsapp/data-privacy-and-security, www.facebook.com/legal/WhatsApp-Business-Platform-Cloud-API, www.whatsapp.com/legal/business-data-processing-terms |

(`...` stands for `developers.facebook.com/documentation/business-messaging`.)

## Providers (reports; prices not seen at the source)

| Claim | Source |
|---|---|
| Twilio: 0.005 dollars a message in and out, over Meta's price | landbot.io/blog/twilio-whatsapp-pricing, getkanal.com/blog/twilio-whatsapp-pricing |
| 360dialog: 49 euros a number a month, no mark-up on Meta's price | Index of 360dialog.com/pricing; the top plan's price differs between articles |

## UK

| Claim | How known | Source |
|---|---|---|
| Meta must let general AI assistants message UK numbers on terms no worse than other businesses had on 8 Dec 2026, change its terms within five working days and not enforce paragraph 4.7 meanwhile; in force from 14 Dec 2026, three years at most | **Read** in full (the directions, PDF) | GOV.UK, CMA case 51816, "Directions made under Section 35 of the Competition Act 1998" |
| The case is open since 9 Dec 2026. The directions say nothing about a business's own customer service assistant; no page read mentions an appeal | **Read** | www.gov.uk/cma-cases/suspected-abuse-of-a-dominant-position-by-meta-in-relation-to-its-treatment-of-third-party-ai-assistants-and-agents-on-its-whatsapp-platform-in-the-uk |
| "you are responsible for what an AI agent does in the same way you are responsible for what an employee does"; "if the fact they are dealing with AI rather than a person might affect people's decisions then you should tell them"; "Make sure there is a human in the loop" | **Read**, updated 30 Oct 2026 | www.gov.uk/government/publications/complying-with-consumer-law-when-using-ai-agents |
| "Electronic mail" is any text, voice, sound or image message that can be stored until collected | **Read** (amendments listed to 30 Sep 2026) | legislation.gov.uk/uksi/2003/2426/regulation/2 |
| Marketing by it needs consent, or the existing customer rule: got in a sale, similar products, a way to refuse then and in every message | **Read** (revised 5 Feb 2026) | legislation.gov.uk/uksi/2003/2426/regulation/22 |
| WhatsApp counts as electronic mail; an appointment reminder is a service message; any promotion in it makes it marketing | Index (training notes and guidance, some old) | ico.org.uk: module 14 PECR notes, "Marketing and data protection in detail" |
| Dietary requirements are special category data (the ICO's own event notice); a DPIA for new technology together with another sign of risk; explicit consent is one ground among several | Index | ico.org.uk: "Attend an event" privacy notice, "When do we need to do a DPIA?", "What are the rules on special category data?" |
| Allergen information for food sold at a distance: before the purchase is completed and when delivered, in writing or by phone | **Read**, updated 23 Nov 2026 | www.gov.uk/government/publications/allergen-guidance-for-food-businesses |
| Good practice: in writing at both moments, and ask the customer whether they need it | **Read**, published 24 Feb 2025 (review was due Sep 2026) | www.gov.uk/government/publications/allergen-information-for-non-prepacked-foods-best-practice |

## Not found or not confirmed

- Whether an allergy note in a booking falls under WhatsApp's limit on health information.
- Meta's own words saying that a business's customer service assistant is allowed. It follows from "incidental or ancillary"; no official sentence was seen.
- How long Meta takes for verification and app review; its rules for display names; the price of a transcription service.
- Whether Meta has changed its terms since the CMA's order, or appealed.
- The AI provider's present prices: the figures used are the ones in our code.
