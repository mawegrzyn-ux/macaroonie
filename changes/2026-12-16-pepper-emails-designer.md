# Design the booking change code email on the Emails page

- The email with the code a guest gives an AI assistant to change or cancel their booking (from the website chat or the guest connector) is now on the Emails page's designer under Pepper, as Booking change code: change the subject and words, add pictures and buttons, for the whole group or one location.
- It starts from a built-in design with the words it had before: Hi and the guest's name, why the code was sent, the code itself, and how many minutes it works for, with the line telling a guest who didn't ask to ignore it.
- The code sits in the design's details and can't be taken out of the design. It is never a field, so it can't be put in the subject, where an inbox would show it.
- Fields fill in for each email: the guest's name, the minutes the code works for and the location's name, address, phone and email. The Hi line is left out when the booking has no name.
- The AI assistant's Connect tab links to the design.
- The email now goes with a plain-text part beside the HTML, a preview line in the inbox, and the look's header and footer, from the location's email settings. It is still listed in Sent emails.
- No migration.
