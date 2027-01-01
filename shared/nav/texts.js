// shared/nav/texts.js: the Texts area's page in the admin's menu (fields: shared/nav/index.js).

export const pages = [
  {
    path: '/texts', label: 'Texts', icon: 'MessageSquareText', module: 'texts',
    section: 'Brand & web', order: 75, catalogOrder: 805,
    asks: ['text messages', 'sms'],
    keywords: 'text texts sms message messages mobile phone twilio booking confirm confirmation reminder on the day sender name no texts opt out cost limit sent log',
    description: 'Text messages to guests: when a booking is made and on the day to confirm it, what was sent, and the account they are sent from.',
  },
]
