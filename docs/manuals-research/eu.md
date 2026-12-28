# EU baseline

Read on 28 Dec 2026. EU law gives every restaurant the same short list of duties and almost no numbers. Regulation (EC) 852/2004 says: follow the general hygiene rules of Annex II (the "prerequisites"), run a permanent procedure based on the HACCP principles, keep documents and records "commensurate with the nature and size" of the business, train people, and since 2021 manage allergens in the kitchen and be able to show a food safety culture. A restaurant may meet the HACCP duty by following a recognised guide to good practice instead of writing its own HACCP study; the Commission's 2022 Notice says small businesses may keep records by exception and may keep them electronically. Temperatures, record periods, the form of allergen information for guests and training certificates are left to the member states and their guides, with a few EU-level exceptions (fish eaten raw, quick-frozen food, acrylamide, traceability).

**How this was researched, and what the confidence marks mean here.** WebFetch could not open a single page from this session: eur-lex.europa.eu, food.ec.europa.eu, www.efsa.europa.eu, www.fsai.ie and www.legislation.gov.uk all failed with "host not found: outside the session's allowed network domains". I stopped trying further hosts, as the tool instructs, and did not use curl or any way round it. Everything below therefore rests on WebSearch, whose results quote fragments of the pages they index. So:

- **(high)** is not used anywhere in this report: nothing was read in full on the authority's page.
- **(medium)** = the wording or fact was shown to me today in a search extract of the primary page named (EUR-Lex, or legislation.gov.uk's copy of the EU regulation, or the authority's own site), or of a reputable secondary source. The page itself was not opened.
- **(low)** = from my memory of the text, not confirmed today. The article texts are well known and I believe them accurate, but every (low) quotation must be checked against EUR-Lex before it is printed anywhere.

Legislation.gov.uk's "adopted" versions are the original EU text; its "latest" versions carry UK exit amendments (mainly in articles 7 to 9 and wherever a Community procedure is named). Where a fragment came from there I say so.

No page tried to give me instructions.

---

## 1. Regulation (EC) 852/2004 on the hygiene of foodstuffs

Link: https://eur-lex.europa.eu/eli/reg/2004/852/oj (original), https://eur-lex.europa.eu/eli/reg/2004/852/2021-03-24/eng (consolidated to 24 Mar 2021, the version that includes 2021/382) [1].

### Recital 15 (flexibility)

> "The HACCP requirements should take account of the principles contained in the Codex Alimentarius. They should provide sufficient flexibility to be applicable in all situations, including in small businesses. In particular, it is necessary to recognise that, in certain food businesses, it is not possible to identify critical control points and that, in some cases, good hygienic practices can replace the monitoring of critical control points. Similarly, the requirement of establishing 'critical limits' does not imply that it is necessary to fix a numerical limit in every case. In addition, the requirement of retaining documents needs to be flexible in order to avoid undue burdens for very small businesses."

Sentences 1 to 3 and 5 confirmed today in search extracts of EUR-Lex and legislation.gov.uk [1][2] (medium). Sentence 4 ("critical limits ... numerical limit") from memory (low).

### Article 4: general and specific hygiene requirements

- 4(2): operators after primary production "shall comply with the general hygiene requirements laid down in Annex II" and any specific requirements of Regulation 853/2004 (low).
- 4(3): operators "shall, as appropriate, adopt the following specific hygiene measures": (a) compliance with microbiological criteria for foodstuffs; (b) procedures necessary to meet targets; (c) compliance with temperature control requirements for foodstuffs; (d) maintenance of the cold chain; (e) sampling and analysis (low).
- 4(6): "Food business operators may use the guides provided for in Articles 7, 8 and 9 as an aid to compliance with their obligations under this Regulation." Confirmed today as article 4(6) on legislation.gov.uk and the EUR-Lex 2009 consolidation [1][2] (medium).

### Article 5: hazard analysis and critical control points

Text as I hold it (low as a whole; the phrases listed after it were confirmed today):

> "1. Food business operators shall put in place, implement and maintain a permanent procedure or procedures based on the HACCP principles.
> 2. The HACCP principles referred to in paragraph 1 consist of the following:
> (a) identifying any hazards that must be prevented, eliminated or reduced to acceptable levels;
> (b) identifying the critical control points at the step or steps at which control is essential to prevent or eliminate a hazard or to reduce it to acceptable levels;
> (c) establishing critical limits at critical control points which separate acceptability from unacceptability for the prevention, elimination or reduction of identified hazards;
> (d) establishing and implementing effective monitoring procedures at critical control points;
> (e) establishing corrective actions when monitoring indicates that a critical control point is not under control;
> (f) establishing procedures, which shall be carried out regularly, to verify that the measures outlined in subparagraphs (a) to (e) are working effectively; and
> (g) establishing documents and records commensurate with the nature and size of the food business to demonstrate the effective application of the measures outlined in subparagraphs (a) to (f).
> When any modification is made in the product, process, or any step, food business operators shall review the procedure and make the necessary changes to it.
> 3. Paragraph 1 shall apply only to food business operators carrying out any stage of production, processing and distribution of food after primary production and those associated operations listed in Annex I.
> 4. Food business operators shall:
> (a) provide the competent authority with evidence of their compliance with paragraph 1 in the manner that the competent authority requires, taking account of the nature and size of the food business;
> (b) ensure that any documents describing the procedures developed in accordance with this Article are up-to-date at all times;
> (c) retain any other documents and records for an appropriate period.
> 5. Detailed arrangements for the implementation of this Article may be laid down in accordance with the procedure referred to in Article 14(2). Such arrangements may facilitate the implementation of this Article by certain food business operators, in particular by providing for the use of procedures set out in guides for the application of HACCP principles, in order to comply with paragraph 1. Such arrangements may also specify the period during which food business operators shall retain documents and records in accordance with paragraph 4(c)."

Confirmed today in search extracts of legislation.gov.uk's article 5 page [2] (medium): 2(g) "establishing documents and records commensurate with the nature and size of the food business to demonstrate the effective application of the measures"; 4(b) documents "up-to-date at all times"; 4(c) "retain any other documents and records for an appropriate period"; and that implementing arrangements "may also specify the period during which food business operators shall retain documents and records".

What this means for the design:

- The law fixes **no retention period** and no format. "Appropriate period" is filled in by national law or the national guide (medium, from the text above). No EU implementing act under 5(5) has ever fixed one (low).
- The operator must give evidence "in the manner that the competent authority requires": the national authority, not the EU, decides what an inspector may insist on (low on wording, see above).
- The plan must be reviewed whenever product, process or a step changes. A digital manual needs a review trigger and a dated history (my reading).

### Annex II: the prerequisites

Chapters (low, from memory; chapter Va and XIa confirmed as inserted by 2021/382 [3], medium): I general requirements for food premises; II rooms where food is prepared, treated or processed; III movable and temporary premises, vending machines; IV transport; V equipment; Va redistribution of food; VI food waste; VII water supply; VIII personal hygiene; IX provisions applicable to foodstuffs; X wrapping and packaging; XI heat treatment (hermetically sealed containers); XIa food safety culture; XII training.

**Chapter IX, the temperature and cooling points.** There is not one number in them.

- Point 5: foods "likely to support the reproduction of pathogenic micro-organisms or the formation of toxins are not to be kept at temperatures that might result in a risk to health. The cold chain is not to be interrupted. However, limited periods outside temperature control are permitted, to accommodate the practicalities of handling during preparation, transport, storage, display and service of food, provided that it does not result in a risk to health." "The cold chain is not to be interrupted" and "limited periods outside temperature control are permitted" confirmed today on legislation.gov.uk's chapter IX copy [2] (medium); the rest (low).
- Point 6: food to be held or served chilled is "to be cooled as quickly as possible following the heat-processing stage, or final preparation stage if no heat process is applied, to a temperature which does not result in a risk to health" (low; the search did not return this sentence).
- Point 7: thawing is done "in such a way as to minimise the risk of growth of pathogenic microorganisms or the formation of toxins", run-off liquid drained, and thawed food handled to minimise the same risk (low).
- Points 1 to 4 and 8: do not accept contaminated raw materials; store to prevent deterioration; protect from contamination at all stages; pest control procedures and no domestic animals in food rooms; hazardous substances labelled and stored apart (low).

**Chapter VIII, personal hygiene** (low): high degree of personal cleanliness and suitable clean clothing; nobody with a disease likely to be transmitted through food, infected wounds, skin infections, sores or diarrhoea may handle food, and a person so affected must report the illness or symptoms to the operator at once. This is the EU root of every "fitness to work" sheet.

**Chapter XII, training** (low on wording; the chapter and its third point confirmed today in the UK copy, which reads "United Kingdom law" where the EU text reads "national law" [2], medium):

> "Food business operators are to ensure: 1. that food handlers are supervised and instructed and/or trained in food hygiene matters commensurate with their work activity; 2. that those responsible for the development and maintenance of the procedure referred to in Article 5(1) of this Regulation or for the operation of relevant guides have received adequate training in the application of the HACCP principles; and 3. compliance with any requirements of national law concerning training programmes for persons working in certain food sectors."

EU law asks for no certificate and no refresher interval. Those are national.

### Articles 7 to 9: guides to good practice

- **Article 7** (medium; confirmed today, the last two sentences from the EUR-Lex Official Journal text [1][2]): "Member States shall encourage the development of national guides to good practice for hygiene and for the application of HACCP principles in accordance with Article 8. Community guides shall be developed in accordance with Article 9. The dissemination and use of both national and Community guides shall be encouraged. Nevertheless, food business operators may use these guides on a voluntary basis."
- **Article 8, national guides** (first sentence confirmed today [2], medium; the rest low): they "shall be developed and disseminated by food business sectors", (a) in consultation with representatives of parties whose interests may be substantially affected, such as competent authorities and consumer groups, (b) having regard to the Codex codes of practice. They may be developed under a national standards institute. **Member States assess them** to ensure (a) they were developed that way, (b) "their contents are practicable for the sectors to which they refer", and (c) they are "suitable as guides for compliance with Articles 3, 4 and 5 in the sectors and for the foodstuffs covered". Member States forward assessed guides to the Commission, which "shall set up and run a registration system for such guides and make it available to Member States" (this last sentence confirmed today [24], medium). Guides drawn up under the old Directive 93/43/EEC continue to apply if compatible (art. 8(5), low).
- **Article 9, Community (EU) guides** (low): developed by European food sector representatives with other interested parties after the Commission consults the standing committee; assessed by that committee against the same three tests; titles and references published in the C series of the Official Journal. None exists for restaurants (the EU guides found today cover packaged water, wholesale markets, sausage casings, egg products, bivalve areas and similar [24][28], medium).
- **The register**: "Register of National Guides to Good Hygiene Practice", https://webgate.ec.europa.eu/dyna2/hygienelegislation/ [24] (medium: individual record pages were returned by search; the Commission's guidance platform tells users to check it for national guides). I could not open it to list the restaurant guides of the six countries.

**Legal standing.** Voluntary (art. 7). A guide is "an aid to compliance" (art. 4(6)). The regulation does **not** say that an operator who follows a recognised guide is deemed to comply: there is no presumption of conformity in the text (medium for the two quoted phrases; the absence of a presumption is my reading). What the regulation does is (a) let the HACCP duty be met through "the use of procedures set out in guides for the application of HACCP principles" (art. 5(5)), and (b) make the member state certify the guide as "suitable ... for compliance with Articles 3, 4 and 5" (art. 8(3)(c)). In practice inspectors then check that the guide is used correctly and fits what the kitchen really does: the 2022 Notice says "When a FBO applies flexibility on the implementation of HACCP-based procedures, the audit should be carried out considering this flexibility" [5] (medium). The old rule that an audit of a business using a guide "shall cover the correct use of these guides" (Regulation 854/2004 art. 4(5), now in Implementing Regulation (EU) 2019/627) was written for establishments handling products of animal origin (low). The consequence for a product: following the national guide is the strongest position a restaurant can be in, but only for the activities the guide covers. Anything outside it (sous vide, raw fish, fermentation, vacuum packing) needs the restaurant's own hazard analysis.

Other 852/2004 articles a manual touches (low): art. 1(1)(a) primary responsibility rests with the operator; art. 6(2) register each establishment with the authority and keep the registration up to date; art. 13(3) member states may adapt Annex II nationally.

## 2. Commission Regulation (EU) 2021/382

Link: https://eur-lex.europa.eu/eli/reg/2021/382/oj [3]. In force (medium). It amended the Annexes of 852/2004 from 24 March 2021 (low on the date) in three places: a new point 9 in Annex II chapter IX, a new chapter Va, a new chapter XIa (structure confirmed today [3], medium).

**Allergen management, Annex II chapter IX point 9** (low on wording):

> "Equipment, conveyances and/or containers used for the processing, handling, transport or storage of one of the substances or products causing allergies or intolerances, referred to in Annex II to Regulation (EU) No 1169/2011, shall not be used for the processing, handling, transport or storage of any food not containing that substance or product, unless the equipment, conveyances and/or containers have been cleaned and checked at least for the absence of any visible debris of that substance or product."

So cross-contact control is a hygiene law duty, not only a labelling one. The 2022 Notice states that allergens are to be treated as part of the food safety management system [5] (medium, via the University of Reading summary of the Notice). A restaurant must be able to show: which allergens are in the kitchen, how shared equipment is cleaned between allergen and non-allergen use, and that someone looks before reusing it.

**Redistribution of food, chapter Va** (first sentence confirmed today [3], medium; the conditions low): "Food business operators may redistribute food for the purpose of food donation subject to" conditions: routinely check the food is not injurious to health and is fit to eat; food with a use-by date may be given away only before that date; food with a best-before date may be given away up to and after it; and the operator must evaluate at least the remaining shelf life, packaging integrity, storage and transport conditions including temperature, the date of freezing where relevant, organoleptic condition, and traceability for products of animal origin. A restaurant that donates surplus needs a donation check sheet.

**Food safety culture, chapter XIa** (opening words confirmed today [3][4], medium; lists low on exact wording, confirmed in substance by the FSAI page [4], medium):

> "1. Food business operators shall establish, maintain and provide evidence of an appropriate food safety culture by fulfilling the following requirements: (a) commitment of the management, in accordance with point 2, and all employees to the safe production and distribution of food; (b) leadership towards the production of safe food and to engage all employees in food safety practices; (c) awareness of food safety hazards and of the importance of food safety and hygiene by all employees in the business; (d) open and clear communication between all employees in the business, within an activity and between consecutive activities, including communication of deviations and expectations; (e) availability of sufficient resources to ensure the safe and hygienic handling of food.
> 2. Management commitment shall include: (a) ensuring that roles and responsibilities are clearly communicated within each activity of the food business; (b) maintaining the integrity of the food hygiene system when changes are planned and implemented; (c) verifying that controls are being performed timely and efficiently and documentation is up to date; (d) ensuring that the appropriate training and supervision are in place for personnel; (e) ensuring compliance with relevant regulatory requirements; (f) encouraging continual improvement of the food safety management system of the business, where appropriate, taking into account developments in science, technology and best practices.
> 3. The implementation of the food safety culture shall take account of the nature and size of the food business."

What a restaurant must now be able to **show** (the word in the law is "evidence"): named responsibilities; that a manager checks the checks are done on time and the documents are current (2(c)); training and supervision records (2(d)); that deviations are communicated and acted on (1(d)); that the system was looked at when something changed (2(b)); some sign of improvement over time (2(f)). The 2022 Notice has a section and an appendix of example indicators for assessing culture [5] (medium: appendix title seen in the Italian text). AGRINFO reports that a first Commission report on official controls of food safety culture was published in June 2026 and that the guidance was updated in 2026 [27] (medium, not opened). A product that records who verified which day's checks, and when, is direct evidence for 2(c).

## 3. The Commission's guidance, and EFSA

### The 2022 Notice (current)

"Commission Notice on the implementation of food safety management systems covering Good Hygiene Practices and procedures based on the HACCP principles, including the facilitation/flexibility of the implementation in certain food businesses" (2022/C 355/01), OJ C 355, 16.9.2022, p. 1. https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:52022XC0916(01) [5]. Title, date and that it "replaces the 2016 Notice" confirmed today (medium). Status in its own words: "This guidance is not legally binding in contrast with the legal requirements referred to in Section 4" (medium).

Structure (medium): **Annex I** Good Hygiene Practices (GHP, the new name for prerequisite programmes), with flexibility examples placed inside each topic; **Annex II** procedures based on the HACCP principles; **Annex III** auditing of food safety management systems. Note that flexibility no longer has its own annex as it did in 2016.

**Its list of GHPs** (Annex I section 3, "a non-exhaustive list"). Confirmed today (medium): 3.1 "Infrastructure (building, equipment)"; cleaning and disinfection; pest control (focus on prevention); 3.4 "Raw materials (supplier selection, specifications)"; technical maintenance and calibration; physical and chemical contamination from the production environment; allergens (cited as section 3.7 by FoodTimes); waste management; personnel (hygiene, health status); food redistribution and donation and food safety culture as new topics. From memory, completing the list (low): water and air control; temperature control of the storage environment; working methodology; product information and consumer awareness. I could not confirm the numbering of anything but 3.1 and 3.4.

**What it says a small business may simplify** (all medium, quoted from today's search extracts of the EUR-Lex text):

- Flexibility is "mainly reflected in a reduction of administrative burden (use of generic guides, extent of documentation, records, etc.)".
- "a number of requirements such as documentation and record keeping, can be simplified in small business compared to larger ones carrying out the same activity".
- "In particular for small businesses keeping the right temperature is far more important than actually recording it and records can be produced only in case of deviations or when non-compliance has been measured". This is the Commission's own statement of record keeping by exception. A "checklist might be a suitable way of record keeping in such cases."
- "HACCP/FSMS activities might be carried out by one person" in a small business.
- "Delivery checks of prepacked food at retail can be limited to checking if packages are" intact (the extract cut off; the Italian text adds a visual check of delivery temperatures).
- Where nothing is processed, "the description of the product can be limited to information available on the label".
- HACCP documentation is "adapted to the nature and size of the business, use of generic guidance, nominated responsible person, period kept, etc."
- Limits: "flexibility may be applied to the documents and records kept, but never to the objectives of the GHP", and "Flexibility is not primarily intended to reduce the number of CCP and should not compromise food safety."

**Records, signatures, format, retention** (medium unless marked):

- "Records associated with monitoring CCP must be signed by the person(s) doing the monitoring". (Guidance, not law, but it is what auditors read.)
- The documentation is to be kept permanently available "in any format" for the HACCP team and for the authorities on request (the French text has "sous quelque forme que ce soit"; the English phrase was returned by one extract and not re-confirmed).
- **An explicit flexibility example on digital records**: "records can be kept electronically as long as they can be made available to the competent authorities at their request". This is the clearest EU-level statement I found. Confirmed twice today (English extract of EUR-Lex, and the French text "les registres peuvent être conservés sous forme électronique pour autant qu'ils puissent être mis à la disposition des autorités compétentes à leur demande").
- Retention: I could not find a period in the 2022 text. See the 2016 wording below.

### The 2016 Notice (replaced) and the 2005 guidance

- "Commission Notice on the implementation of food safety management systems covering prerequisite programs (PRPs) and procedures based on the HACCP principles, including the facilitation/flexibility of the implementation in certain food businesses" (2016/C 278/01), OJ C 278, 30.7.2016. https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:52016XC0730(01) [6]. Number and subject confirmed today from the German and Latvian OJ copies (medium); OJ date and CELEX number from memory (low). It had three annexes: I prerequisite programmes (12 of them: infrastructure; cleaning and disinfection; pest control; technical maintenance and calibration; physical and chemical contamination from the production environment; allergens; waste management; water and air control; personnel; raw materials; temperature control of storage environment; working methodology) (low), II HACCP, III flexibility.
- Its record-keeping passage, which national guides still echo. Confirmed today in two EU-funded training copies that reproduce the Commission text [8] (medium): records should be kept long enough "to ensure information to be available in case of an alert that can be traced back to the food in question, e.g. two months after the date of consumption, if such date exists. For certain foods the date of consumption is certain, e.g. in the case of food catering consumption takes place shortly after the time of production. For food for which the date of consumption is uncertain, records should be kept for a reasonably short period after the expiry date of the food." From memory, the same passage says that with visual monitoring "it may be considered to limit the need to keep a record to measurements of non-compliance only" and that "a diary or a checklist might be a suitable way of record keeping" (low; the 2022 Notice keeps the idea, see above).
- **The 2005 guidance**: "Guidance document on the implementation of procedures based on the HACCP principles, and on the facilitation of the implementation of the HACCP principles in certain food businesses", DG SANCO, 16 Nov 2005 (low on the date). Replaced by the 2016 Notice (low). It is no longer current but is still hosted and quoted by trade bodies: a copy sits on the Austrian chamber of commerce site [7] (medium that the copy exists; search returned it for the article 5 wording). The "two months after consumption" example originates there (low). A design should cite the 2022 Notice, not this.

### The 2020 retail Notice

"Commission Notice providing guidance on food safety management systems for food retail activities, including food donations" (2020/C 199/01), OJ C 199, 12.6.2020, https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:52020XC0612(08) [11] (medium that it exists and that it carries the PRP 13 "product information" text; details low). It turns the two EFSA opinions below into Commission guidance. Its scope includes restaurants, pubs and caterers. For the design it is the most directly useful Commission document, and it could not be opened.

### EFSA's simplified approach for small retailers

- EFSA BIOHAZ Panel, "Hazard analysis approaches for certain small retail establishments in view of the application of their food safety management systems", EFSA Journal 2017;15(3):4697, adopted 18 January 2017, doi:10.2903/j.efsa.2017.4697 [9] (medium). Five shops: butcher, grocery, bakery, fish shop, ice cream shop. Finding: "the hazards that might occur could be most efficiently controlled using PRPs", and "the development of tabulations throughout this opinion represents the new simplified approach" (medium). From memory (low): the retailer needs only to know whether a biological, chemical, physical or allergen hazard may occur at each stage, without ranking hazards; no CCPs were identified for the five shops; record keeping is reduced to what the PRPs need. Each shop has a flow diagram and a table with columns of the kind stage, hazard, activity that makes the hazard more or less likely, control (which PRP).
- Second opinion: "Hazard analysis approaches for certain small retail establishments and food donations: second scientific opinion", EFSA Journal 2018;16(11):5432, doi:10.2903/j.efsa.2018.5432 [10] (medium). Scope: small distribution centres, supermarkets, "restaurants (including pubs and other catering activities)" and food donation; premise: these businesses "usually lack the resources required to implement a full HACCP programme" (medium). It adds PRPs to the Notice's twelve (medium for the names): PRP 13 product information and customer awareness; PRP 14 shelf-life (expiry date) control; PRP 15 handling returned foods; PRP 16 evaluation for food donation and allocation of remaining shelf life; PRP 17 freezing food intended for donation. I could not confirm the restaurant hazard table (the stages, and how cooking and cooling are treated); from memory the restaurant table runs receiving, storage (ambient, chilled, frozen), preparation, cooking, cooling, reheating, hot and cold holding, service (low).

## 4. Regulation (EU) 1169/2011 on food information to consumers

Link: https://eur-lex.europa.eu/eli/reg/2011/1169/oj [12].

- **Article 9(1)(c)**, a mandatory particular (low on wording): "any ingredient or processing aid listed in Annex II or derived from a substance or product listed in Annex II causing allergies or intolerances used in the manufacture or preparation of a food and still present in the finished product, even if in an altered form".
- **Article 21** (low): on prepacked food the allergen is named in the ingredients list "with a clear reference to the name of the substance or product as listed in Annex II" and "emphasised through a typeset that clearly distinguishes it from the rest of the list of ingredients"; where there is no ingredients list, the word "contains" followed by the name.
- **Annex II, the 14** (medium for entries 1, 13 and 14 and the exemptions under 1, confirmed today on legislation.gov.uk's 2014 version, which carries the Delegated Regulation (EU) 78/2014 wording; the other entries low on exact wording):
  1. Cereals containing gluten, namely: wheat (such as spelt and khorasan wheat), rye, barley, oats or their hybridised strains, and products thereof, except: (a) wheat based glucose syrups including dextrose; (b) wheat based maltodextrins; (c) glucose syrups based on barley; (d) cereals used for making alcoholic distillates including ethyl alcohol of agricultural origin
  2. Crustaceans and products thereof
  3. Eggs and products thereof
  4. Fish and products thereof, except: (a) fish gelatine used as carrier for vitamin or carotenoid preparations; (b) fish gelatine or Isinglass used as fining agent in beer and wine
  5. Peanuts and products thereof
  6. Soybeans and products thereof, except: (a) fully refined soybean oil and fat; (b) natural mixed tocopherols (E306), natural D-alpha tocopherol, natural D-alpha tocopherol acetate, and natural D-alpha tocopherol succinate from soybean sources; (c) vegetable oils derived phytosterols and phytosterol esters from soybean sources; (d) plant stanol ester produced from vegetable oil sterols from soybean sources
  7. Milk and products thereof (including lactose), except: (a) whey used for making alcoholic distillates including ethyl alcohol of agricultural origin; (b) lactitol
  8. Nuts, namely: almonds (Amygdalus communis L.), hazelnuts (Corylus avellana), walnuts (Juglans regia), cashews (Anacardium occidentale), pecan nuts (Carya illinoinensis (Wangenh.) K. Koch), Brazil nuts (Bertholletia excelsa), pistachio nuts (Pistacia vera), macadamia or Queensland nuts (Macadamia ternifolia), and products thereof, except for nuts used for making alcoholic distillates including ethyl alcohol of agricultural origin
  9. Celery and products thereof
  10. Mustard and products thereof
  11. Sesame seeds and products thereof
  12. Sulphur dioxide and sulphites at concentrations of more than 10 mg/kg or 10 mg/litre in terms of the total SO2 which are to be calculated for products as proposed ready for consumption or as reconstituted according to the instructions of the manufacturers
  13. Lupin and products thereof
  14. Molluscs and products thereof

  Design note: the cereal and the nut must be named ("wheat", "almonds"), not "gluten" or "nuts" (medium, FSA/FSAI guidance via search). A dish record therefore needs the specific cereal and the specific nut, eight nuts and (at least) four cereals, not 14 tick boxes.
- **Article 44, non-prepacked food** (heading "National measures for non-prepacked food" and point 1(a) confirmed today [12], medium; the rest low): for food sold without prepackaging, packed at the consumer's request or prepacked for direct sale, "(a) the provision of the particulars specified in point (c) of Article 9(1) is mandatory; (b) the provision of other particulars referred to in Articles 9 and 10 is not mandatory unless Member States adopt national measures". Paragraph 2: "Member States may adopt national measures concerning the means through which the particulars or elements of those particulars specified in paragraph 1 are to be made available and, where appropriate, their form of expression and presentation."
- **The Commission's reading**, Commission Notice of 13 July 2017 (2017/C 428/01), https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:52017XC1213(01) [13] (medium, from extracts of the English and Italian texts): allergen information is mandatory for non-prepacked food; member states choose the means; and where a member state has adopted no national measures, the rules for prepacked food apply, so the information cannot be given only when a guest asks. In effect the EU default is written information, and oral-with-a-sign regimes exist only where national law creates them.
- **Distance selling** (low on the article number, which I hold as article 14(2); the cross-reference to article 44 for distance selling was confirmed today, medium): for non-prepacked food sold at a distance the article 44 particulars must be available before the purchase is concluded and at delivery. This binds the online ordering side of any platform, in every member state.

## 5. Traceability, 853/2004, microbiological criteria, official controls

### Regulation (EC) 178/2002, article 18, and Implementing Regulation (EU) 931/2011

- 178/2002: https://eur-lex.europa.eu/eli/reg/2002/178/oj [14]. Article 18(2) (low on wording): operators "shall be able to identify any person from whom they have been supplied with a food ... To this end, such operators shall have in place systems and procedures which allow for this information to be made available to the competent authorities on demand." 18(3): the same for "the other businesses to which their products have been supplied". A restaurant serving guests needs one step back only; one that supplies other businesses (a central kitchen, wholesale catering) needs one step forward too. Article 19: withdraw or recall unsafe food and tell the authority (low).
- The Commission's guidance on 178/2002 (Standing Committee conclusions, 26 January 2010) [15] (medium, via search extracts and a Commission statement to a UK parliamentary committee): article 18 sets no retention period; "a five-year period following the date of manufacturing or delivery" would likely meet its aim; the regulation "does not compel operators to establish a link between incoming and outgoing products" (no internal traceability duty). A training copy of EU guidance adds: six months after manufacture or delivery for highly perishable food sold directly to consumers, and shelf life plus six months for food with a best-before date [8] (medium, secondary).
- 931/2011: https://eur-lex.europa.eu/eli/reg_impl/2011/931/oj [16] (medium, confirmed today on legislation.gov.uk and EUR-Lex). Applies from 1 July 2012 to food of animal origin (not to composite food of plant and processed animal products). The supplier must make available to the receiving operator: "an accurate description of the food", volume or quantity, name and address of the dispatching and receiving operators (and of the owners if different), "a reference identifying the lot, batch or consignment, as appropriate", and "the date of dispatch". It "shall be updated on a daily basis and kept at least available until it can be reasonably assumed that the food has been consumed", provided "without undue delay" on request, in a form that "is up to the choice of the supplier". For a restaurant: keep the delivery note or invoice for meat, fish, dairy and eggs, with the batch reference, and be able to find it fast. A photo of the delivery note attached to the delivery check meets this.

### Regulation (EC) 853/2004 where it touches restaurants

Link: https://eur-lex.europa.eu/eli/reg/2004/853/oj [17].

- Article 1(5)(a): "Unless expressly indicated to the contrary, this Regulation shall not apply to retail", and retail includes restaurants (low). So its temperatures for meat, fish and dairy do not bind a restaurant directly; national law or the national guide usually imports them. Article 1(5)(b): it does apply when a retail business supplies food of animal origin to another establishment, unless that supply is only storage or transport or is "marginal, localised and restricted" under national law (low). **A group's central production kitchen supplying its own restaurants can fall under 853/2004 and need approval. Each country defines "marginal, localised and restricted" differently.**
- **Fish to be eaten raw**, Annex III section VIII chapter III part D, replaced by Commission Regulation (EU) No 1276/2011, https://eur-lex.europa.eu/eli/reg/2011/1276/oj (medium that 1276/2011 replaced part D, that it has the "–20 °C for not less than 24 hours" option, the exemptions and the document rule; the rest low):
  - Who: operators placing on the market fishery products from finfish or cephalopods that are (a) "intended to be consumed raw", or (b) marinated, salted or otherwise treated where the treatment does not kill viable parasites.
  - The treatment, for parasites other than trematodes: all parts of the product to at least **–20 °C for not less than 24 hours**, or **–35 °C for not less than 15 hours** (the second figure from memory, low).
  - Exemptions: product heated before eating to a core of 60 °C or more for at least one minute; product kept frozen long enough to kill parasites; wild catch from grounds shown by epidemiological data to present no hazard, if the competent authority authorises; farmed fish cultured from embryos and fed only on a parasite-free diet under stated rearing conditions (the recitals single out farmed Atlantic salmon as negligible risk on EFSA's advice) (medium for the list in outline).
  - Paper: frozen-for-parasites fish must be accompanied by a document from the operator who froze it stating the treatment, "except when supplied to the final consumer"; for exempt wild or farmed fish, the buyer needs information (in the commercial document or otherwise) that it comes from a qualifying ground or farm (medium).
  - Section VIII states that chapter III parts A, C and D apply to retail (low: I hold this from the section's opening points; today's search could not show it). If so, this is one of the few 853/2004 numbers binding a restaurant directly. An adviser should confirm.
- Also retail-facing in 853/2004 (all low): live bivalve molluscs, the retailer keeps the identification label for at least 60 days after splitting a batch; eggs to be delivered to the consumer within 21 days of laying; the date of freezing must be passed along the chain for frozen food of animal origin.

### Regulation (EC) 2073/2005 on microbiological criteria

Link: https://eur-lex.europa.eu/eli/reg/2005/2073/oj [18]. It applies to all food business operators, restaurants included (low). What matters for a restaurant (low unless marked):

- Article 3: food must meet the Annex I criteria throughout its shelf life; operators making ready-to-eat food that can support Listeria growth are responsible for the shelf life they give it.
- Article 4: testing against the criteria is done "when they are validating or verifying the correct functioning of their procedures based on HACCP principles and good hygiene practice", at a frequency the operator decides unless Annex I fixes one. There is **no EU duty of routine sampling for a restaurant**; some national laws or guides ask for periodic surface or dish testing.
- Listeria monocytogenes in ready-to-eat food: 100 cfu/g during shelf life is the familiar limit. **Regulation (EU) 2024/2895**, https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=OJ:L_202402895, "shall apply from 1 July 2026" and extends the "not detected in 25 g" criterion to ready-to-eat products able to support growth "placed on the market during their shelf-life" unless the operator can show the 100 cfu/g limit will hold to the end of shelf life (medium, EUR-Lex extract and trade summaries). For a restaurant this bites on house-made ready-to-eat items kept for days (sliced cooked meats, smoked fish, soft cheese preparations, sandwiches, prepared salads): the shelf life written on the kitchen label must be defensible. It strengthens the case for the manual to hold a shelf-life rule per prepared item.

### Regulation (EU) 2017/625 on official controls

Link: https://eur-lex.europa.eu/eli/reg/2017/625/oj [19].

- **Article 15, "Obligations of operators"** (heading, the opening words of paragraph 1 and three of the four list items confirmed today on legislation.gov.uk [19], medium; the joining words low):

  > "1. To the extent that this is necessary for the performance of official controls or of other official activities, operators shall, where required by the competent authorities, give staff of the competent authorities access to: (a) equipment, means of transport, premises and other places under their control and their surroundings; (b) their computerised information management systems; (c) animals and goods under their control; (d) their documents and any other relevant information.
  > 2. During official controls and other official activities, operators shall assist and cooperate with the staff of the competent authorities ..."

  An inspector may therefore ask to see the system itself, not only a printout. A product should have an inspector view (read-only, dated, complete) rather than rely on exports alone.
- Article 14, methods of control (low): inspectors examine "the controls that operators have put in place and … the results obtained", assess "procedures based on the principles of hazard analysis critical control points (HACCP)", examine "documents, traceability records and other records", interview "operators and … their staff", and verify "measurements taken by the operator". Staff interviews are a control method in law: the manual must be something staff can explain, not only something a manager filed.
- Article 9 (low): controls are risk-based, take account of "the reliability and results of own controls", and are made without prior notice unless notice is necessary. Article 11(3) lets authorities publish ratings of individual operators under conditions. Article 13 has the authority's own written records of controls, which "may be on paper or in electronic form".

### Two more EU rules with numbers that reach a restaurant (both low, from memory; an adviser should confirm)

- **Acrylamide, Regulation (EU) 2017/2158** [25]: restaurants are "food business operators performing retail activities" and must apply the mitigation measures of Annex II part A (for fried potato: suitable varieties, storage above 6 °C, frying below 175 °C and to a golden colour, colour guides) and be able to show they do. Operators that are part of, or a franchise of, a larger interconnected operation under one trademark and centrally supplied must also apply part B (fryer settings, standard operating procedures, calibrated fryers). **This distinction is made for franchise groups by name.**
- **Quick-frozen food, Directive 89/108/EEC and Regulation (EC) 37/2005** [26]: –18 °C or colder, with brief upward tolerances of 3 °C in transport and in retail display cabinets; temperature recording in storage and transport with records kept at least a year; small cold stores and retail cabinets need only a visible thermometer.

## 6. Electronic and digital records

- **EU law does not require paper anywhere in this field.** Article 5 of 852/2004 speaks only of "documents and records"; no article names a medium (medium for the quoted words; the absence is my reading of the texts above).
- **The Commission says so expressly**, as a flexibility example in the 2022 Notice: "records can be kept electronically as long as they can be made available to the competent authorities at their request" [5] (medium, confirmed twice today). The same Notice wants CCP monitoring records "signed by the person(s) doing the monitoring" [5] (medium) and does not say what a signature is in an electronic system. A named, authenticated user and a time stamp is the natural reading; no EU text confirms or denies it.
- **The inspector's right of access covers the system**: "their computerised information management systems" (2017/625 art. 15(1)(b)) [19] (medium).
- **931/2011** leaves the form of traceability information to "the choice of the supplier" as long as it is retrievable [16] (medium).
- **eIDAS, Regulation (EU) No 910/2014**, https://eur-lex.europa.eu/eli/reg/2014/910/oj [20] (medium, confirmed today): article 25(1) "An electronic signature shall not be denied legal effect and admissibility as evidence in legal proceedings solely on the grounds that it is in an electronic form or that it does not meet the requirements for qualified electronic signatures"; a qualified electronic signature has "the equivalent legal effect of a handwritten signature"; article 46 gives electronic documents the same protection. Nothing in food law requires a qualified or advanced signature for internal food safety records, and I found no Commission or national text applying eIDAS to them. It is not needed. What matters in practice is evidential weight: who entered the record, when, and whether a later change is visible.
- **Nothing at EU level** on: offline working, time-stamp rules, audit trails, data location, or how long a vendor must keep records after a customer leaves. These are open at EU level and, from what the country reports will show, mostly open nationally too.
- Codex: I could not confirm what the Codex General Principles of Food Hygiene (CXC 1-1969, 2020 revision) say about electronic records (search returned nothing).

## 7. Copyright and reuse of EU documents

- **Commission Decision 2011/833/EU** of 12 December 2011 "on the reuse of Commission documents", OJ L 330, 14.12.2011, p. 39, https://eur-lex.europa.eu/legal-content/en/ALL/?uri=CELEX:32011D0833 [21] (medium). It makes Commission documents reusable for commercial and non-commercial purposes without an individual application, subject to conditions such as acknowledging the source and not distorting the meaning (low on the conditions' wording). It excludes "software or documents covered by industrial property rights, such as patents, trademarks, registered designs, logos and names" and third-party content (medium, quoted on a page that reproduces the EUR-Lex notice).
- **CC BY 4.0**: the standard Europa legal notice reads, as quoted today from the CORDIS notice: "the reuse of the editorial content on this website owned by the EU is authorized under the Creative Commons Attribution 4.0 International (CC BY 4.0) licence", and the policy "is implemented by Commission Decision 2011/833/EU" [22] (medium). The Commission adopted CC BY 4.0 as its default licence by a decision of 22 February 2019, C(2019) 1655 (low).
- **EUR-Lex's legal notice**, https://eur-lex.europa.eu/content/legal-notice/legal-notice.html [22] (medium, wording as quoted by two pages that reproduce it; the notice itself was not opened and its wording has changed between years): "Unless otherwise specified, you can re-use the legal documents published in EUR-Lex for commercial or non-commercial purposes", on condition that the source is acknowledged; for consolidated texts and summaries, reuse under CC BY 4.0 "provided you acknowledge the source and indicate any changes you have made". "To use or reproduce content not owned by the EU, you may need to seek permission directly from the rights holders." Only the Official Journal (since 1 July 2013 its electronic edition) "is authentic and produces legal effects".
- **EFSA** [23] (medium): EFSA Journal opinions carry "This is an open access article under the terms of the Creative Commons Attribution-NoDerivs License, which permits use and distribution in any medium, provided the original work is properly cited and no modifications or adaptations are made." EFSA's own PDFs carry "© European Food Safety Authority ... Reproduction is authorised provided the source is acknowledged", with third-party photos excluded; its website legal notice says "re-use is authorised, provided that EFSA is acknowledged as the source".

What this allows a product:

- EU regulations and Commission Notices (text): may be quoted, reproduced, translated and built into a paid product with a source line. The official translations in all EU languages already exist on EUR-Lex and are equally reusable, which saves translating the legal references.
- EFSA's hazard tables: may be reproduced **unchanged** with citation (CC BY-ND). Adapting them (merging, rewording, translating) is a modification and falls outside the licence; writing one's own tables from the same facts is the safe route, or ask EFSA.
- Not covered: EU logos and emblems; national guides (each has its own owner and licence, see the country reports); pictures credited to third parties.

## What every EU country's manual must cover because EU law says so

The common skeleton. Each line gives the EU source; the numbers and frequencies come from the country.

1. **The business and its scope**: what is made and served, for whom, and any activity outside the national guide; registration with the authority kept current (852/2004 art. 6; art. 5(2) last paragraph for review on change).
2. **Who is responsible**: named person for the procedures, roles communicated (Annex II ch. XIa point 2(a); ch. XII point 2).
3. **Premises, equipment, maintenance, calibration** (Annex II ch. I, II, V).
4. **Cleaning and disinfection** (ch. I, II, V).
5. **Pest control** (ch. IX point 4).
6. **Water and ice; waste** (ch. VII; ch. VI).
7. **Personal hygiene and fitness to work**, including reporting illness (ch. VIII).
8. **Suppliers, deliveries and traceability one step back**: acceptance checks, delivery documents kept, batch reference for food of animal origin (ch. IX point 1; 178/2002 art. 18; 931/2011).
9. **Storage and the cold chain**: chilled, frozen, ambient; limited time out of temperature control (ch. IX points 2, 3, 5; quick-frozen rules).
10. **Preparation and cross-contamination** (ch. IX point 3).
11. **Cooking, cooling, thawing, reheating, hot and cold holding**: the control points where national limits apply (ch. IX points 5 to 7; art. 5(2)(b) to (e)).
12. **Special processes** if used: fish to be eaten raw (853/2004 Annex III s. VIII ch. III part D), frying and acrylamide (2017/2158), shelf life of house-made ready-to-eat food (2073/2005 as amended by 2024/2895).
13. **Allergens**: the 14, which dish holds which, cross-contact control of equipment, how guests are told, including online (1169/2011 art. 9(1)(c), 44 and Annex II; 852/2004 Annex II ch. IX point 9).
14. **Monitoring, limits and corrective actions**: what is checked, the limit, what to do when it fails, and the record of the failure (art. 5(2)(c) to (e)).
15. **Verification**: a manager confirming that checks were done on time and documents are current; periodic review (art. 5(2)(f); ch. XIa point 2(c)).
16. **Documents and records**: sized to the business, current, kept for the national period, available to an inspector including in the computer system (art. 5(2)(g), 5(4); 2017/625 art. 15).
17. **Training and supervision**: who was trained in what, HACCP training for whoever runs the system, national certificates (ch. XII; ch. XIa point 2(d)).
18. **Food safety culture evidence**: commitment, communication of deviations, resources, improvement (ch. XIa).
19. **Withdrawal, recall and complaints**: what to do if unsafe food was served or supplied (178/2002 art. 19).
20. **Food donation**, if done (Annex II ch. Va).

## Could not open or confirm

- **No page could be opened.** Hosts refused by the session's network: eur-lex.europa.eu, food.ec.europa.eu, www.efsa.europa.eu, www.fsai.ie, www.legislation.gov.uk. They need to be allowed in the session's network settings before the quotations here can be raised to (high).
- Full, checked wording of: 852/2004 article 5 (parts), article 8(2) to (5), article 9, Annex II chapters VIII, IX points 6 to 9, XII; 2021/382 chapters Va and XIa (exact lists); 1169/2011 articles 9(1)(c), 21, 44(2), Annex II entries 2 to 12, and the distance-selling article number; 178/2002 article 18; 853/2004 Annex III section VIII (the –35 °C option, and the statement that part D applies to retail); 2073/2005 articles 3 and 4; 2017/625 articles 9, 11, 13, 14.
- 2022 Notice: the full numbered list of GHPs; whether a retention period or the "two months after consumption" example survives; the exact English of "kept permanently available in any format"; the appendix on food safety culture indicators; anything on photographs, time stamps or audit trails.
- 2016 Notice: OJ date and CELEX number; its Annex III text in English.
- 2005 guidance: its date and current status on the Commission's site.
- 2020 retail Notice (2020/C 199/01): contents.
- EFSA 2017 and 2018: the hazard tables themselves, and what the restaurant table says about cooking and cooling.
- The Register of National Guides: the entries for restaurants in France, Italy, the Netherlands and Spain.
- The current EUR-Lex legal notice wording (it differs between the 2019, 2020 and 2026 versions quoted by others) and the text of Decision 2011/833/EU articles 6 and 2.
- Regulation (EU) 2017/2158 and the quick-frozen rules: entirely from memory.
- The June 2026 Commission report on official controls of food safety culture, and the "2026 update" of guidance that AGRINFO mentions.
- Codex CXC 1-1969 on electronic records.

## For an adviser to check

- That the national guide chosen for each country is the one assessed under article 8 and still on the register, and which activities of the group fall outside it.
- Whether a central or commissary kitchen supplying the group's own restaurants is "marginal, localised and restricted" in that country, or needs approval under 853/2004.
- Raw fish: that part D applies at retail in that country as read here, and the national list of exempt farmed species or fishing grounds.
- The national retention period that fills "appropriate period", per record type.
- What the national authority accepts as "signed" for a CCP record kept electronically.
- Whether house-made ready-to-eat items with a shelf life of several days need a shelf-life study after 1 July 2026.
- Acrylamide part B: whether the group counts as a "larger, interconnected operation" centrally supplied.
- This report is not legal advice.

## Sources

All read on 28 Dec 2026 through search extracts only (see the note at the top).

1. Regulation (EC) No 852/2004 of the European Parliament and of the Council on the hygiene of foodstuffs. EUR-Lex. https://eur-lex.europa.eu/eli/reg/2004/852/oj ; consolidated version of 24 Mar 2021 https://eur-lex.europa.eu/eli/reg/2004/852/2021-03-24/eng . Used for recital 15, articles 4, 5, 7 to 9, Annex II.
2. The same regulation as held by legislation.gov.uk (original "adopted" text and UK-amended latest text). https://www.legislation.gov.uk/eur/2004/852/article/5 , /article/4 , /chapter/III , /annex/II/chapter/IX , /annex/II/chapter/XII . Used to confirm phrases; the latest versions carry UK amendments.
3. Commission Regulation (EU) 2021/382 of 3 March 2021. EUR-Lex. https://eur-lex.europa.eu/eli/reg/2021/382/oj . Allergen point 9, chapters Va and XIa.
4. Food Safety Authority of Ireland, "Food Safety Culture" page and Guidance Note 44. https://www.fsai.ie/Business-Advice/Starting-a-Food-Business/Food-Safety-Culture ; https://www.fsai.ie/publications/guidance-note-44-food-safety-culture . Undated in extract. Confirmation of chapter XIa in substance.
5. Commission Notice 2022/C 355/01, OJ C 355, 16.9.2022. EUR-Lex. https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:52022XC0916(01) (French text: same CELEX, FR). Summaries used alongside: University of Reading food law news https://www.reading.ac.uk/foodlaw/news/22130.htm ; FoodTimes https://www.foodtimes.eu/food-system/food-safety-management-systems-ec-guidelines-2022/ ; iSeven Servizi (Italian) https://www.isevenservizi.it/commissione-europea-c355-ghp/ . Flexibility, records, GHP list, electronic records.
6. Commission Notice 2016/C 278/01, OJ C 278, 30.7.2016. EUR-Lex. https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:52016XC0730(01) (CELEX number from memory). Seen today only as German and Latvian OJ copies.
7. European Commission, DG SANCO, Guidance document on the implementation of procedures based on the HACCP principles (2005), copy hosted by the Austrian Economic Chamber. https://www.wko.at/oe/handel/agrarhandel/guidancehaccp.pdf . Existence only.
8. EU-funded technical assistance training material, "Principle 7: documentation and record keeping", reproducing the Commission's record-retention guidance. https://kibso.org/sites/default/files/projects/eu-food-safety/10eum81lSfulf9-xpBVTqvHUToS1Bl8mK/07Principle%207%20documentation%20and%20record%20keeping.pdf . Secondary. Retention examples.
9. EFSA BIOHAZ Panel, EFSA Journal 2017;15(3):4697. https://efsa.onlinelibrary.wiley.com/doi/10.2903/j.efsa.2017.4697 (also https://www.ncbi.nlm.nih.gov/pmc/articles/PMC7010028/ ). Adopted 18 Jan 2017.
10. EFSA BIOHAZ Panel, EFSA Journal 2018;16(11):5432. https://efsa.onlinelibrary.wiley.com/doi/10.2903/j.efsa.2018.5432 (also https://www.ncbi.nlm.nih.gov/pmc/articles/PMC7009570/ ).
11. Commission Notice 2020/C 199/01, OJ C 199, 12.6.2020. EUR-Lex. https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX%3A52020XC0612%2808%29 .
12. Regulation (EU) No 1169/2011. EUR-Lex https://eur-lex.europa.eu/eli/reg/2011/1169/oj ; legislation.gov.uk copies https://www.legislation.gov.uk/eur/2011/1169/annex/II and /article/44 .
13. Commission Notice of 13 July 2017 on allergen information (2017/C 428/01), OJ C 428, 13.12.2017. https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX%3A52017XC1213%2801%29 .
14. Regulation (EC) No 178/2002. EUR-Lex. https://eur-lex.europa.eu/eli/reg/2002/178/oj .
15. Standing Committee on the Food Chain and Animal Health, Guidance on the implementation of articles 11, 12, 14, 17, 18, 19 and 20 of Regulation (EC) No 178/2002, 26 January 2010. https://food.ec.europa.eu/document/download/4cea21a6-ec96-49a7-a3a0-e1747c2c595d_en?filename=gfl_req_implementation-guidance_en.pdf ; and European Commission written evidence to the UK EFRA Committee https://publications.parliament.uk/pa/cm201314/cmselect/cmenvfru/141/141we08.htm .
16. Commission Implementing Regulation (EU) No 931/2011. https://eur-lex.europa.eu/eli/reg_impl/2011/931/oj ; https://www.legislation.gov.uk/eur/2011/931/article/3 .
17. Regulation (EC) No 853/2004 https://eur-lex.europa.eu/eli/reg/2004/853/oj ; Commission Regulation (EU) No 1276/2011 https://eur-lex.europa.eu/eli/reg/2011/1276/oj (and https://www.legislation.gov.uk/eur/2011/1276 ).
18. Commission Regulation (EC) No 2073/2005 https://eur-lex.europa.eu/eli/reg/2005/2073/oj ; Commission Regulation (EU) 2024/2895 https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=OJ%3AL_202402895 .
19. Regulation (EU) 2017/625 https://eur-lex.europa.eu/eli/reg/2017/625/oj ; legislation.gov.uk copy of article 15 https://legislation.gov.uk/eur/2017/625/article/15 .
20. Regulation (EU) No 910/2014 (eIDAS) https://eur-lex.europa.eu/eli/reg/2014/910/oj ; legislation.gov.uk copy of chapters III and IV https://www.legislation.gov.uk/eur/2014/910/chapter/IV .
21. Commission Decision 2011/833/EU of 12 December 2011 on the reuse of Commission documents. https://eur-lex.europa.eu/legal-content/en/ALL/?uri=CELEX%3A32011D0833 .
22. EUR-Lex legal notice https://eur-lex.europa.eu/content/legal-notice/legal-notice.html (URL from memory), as quoted by https://legislation.github.io/data-documentation/reuse-licence.html ; CORDIS legal notice https://cordis.europa.eu/about/legal .
23. EFSA legal notice https://www.efsa.europa.eu/en/legalnotice ; licence statement on EFSA Journal articles (sources 9 and 10) and copyright line in EFSA PDFs, e.g. https://www.efsa.europa.eu/sites/default/files/2023-02/202302-eu-fora-series-5.pdf .
24. European Commission, Register of National Guides to Good Hygiene Practice https://webgate.ec.europa.eu/dyna2/hygienelegislation/ (record pages such as /show/1541/1 ); Guidance platform https://food.ec.europa.eu/food-safety/biological-safety/food-hygiene/guidance-platform_en .
25. Commission Regulation (EU) 2017/2158 (acrylamide) https://eur-lex.europa.eu/eli/reg/2017/2158/oj . Not seen today.
26. Council Directive 89/108/EEC and Commission Regulation (EC) No 37/2005 (quick-frozen foodstuffs). EUR-Lex. Not seen today.
27. AGRINFO, "Commission guidance on implementing EU legislation on food safety". https://agrinfo.eu/book-of-reports/commission-guidance-on-implementing-eu-legislation-on-food-safety/pdf . Secondary.
28. FSAI, "Guides to Good Hygiene Practice". https://www.fsai.ie/enforcement-and-legislation/legislation/food-legislation/food-hygiene/guides-to-good-hygiene-practice . EU-level guides list.
