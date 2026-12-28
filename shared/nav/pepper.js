// shared/nav/pepper.js: the Pepper area's pages in the admin's menu
// (docs/PARALLEL_WORK.md 3.6). One record per page: shared/nav/index.js
// gathers every area's file and builds ROUTE_CATALOG, DEFAULT_NAV_TREE,
// NAV_KEYWORDS and NAV_DESCRIPTIONS from them; the fields are described there.

export const pages = [
  {
    path: '/new-location', label: 'New venue', icon: 'Store', module: 'venues',
    section: 'Venues', parent: '/venues', order: 10, catalogOrder: 750,
    keywords: 'new venue location restaurant opening wizard store setup pepper',
    description: "Set up a new venue step by step: details, brand, menu, opening hours, tables and the rest, with Pepper's help if you like.",
  },
  {
    path: '/ai', label: 'Pepper', icon: 'Sparkles', module: 'ai_assistant',
    section: 'Home', order: 60, catalogOrder: 840,
    keywords: 'pepper ai assistant chat connect tokens activity usage mcp claude',
    description: 'Chat with Pepper, the assistant: ask about bookings, the rota, cash, menus and more, connect other AI apps and see what Pepper did.',
  },
  {
    path: '/review', label: 'For review', icon: 'Inbox', module: 'ai_assistant',
    section: 'Home', order: 61, catalogOrder: 842,
    keywords: 'for review waiting approve approval inbox cards unanswered drafts pepper supplier orders invoices read confirm later',
    description: "What waits for you before it takes effect: Pepper's cards you haven't answered, supplier orders to approve and invoices to book in; and what Pepper changed.",
  },
  {
    path: '/pepper/done', label: 'Done by Pepper', icon: 'ListChecks', module: 'ai_assistant',
    section: 'Home', order: 62, catalogOrder: 845,
    keywords: 'pepper done changes log audit undo history what did pepper do confirmed actions',
    description: "The changes Pepper made: who confirmed each, what changed, and Undo while it's still open. Your own, or everyone's for a manager.",
  },
  {
    path: '/guest-chats', label: 'Guest chats', icon: 'MessagesSquare', module: 'guest_chats',
    section: 'Service', order: 35, catalogOrder: 847,
    asks: ['whatsapp', 'whatsapp number', 'guest messages'],
    keywords: 'guest chats whatsapp messages number meta assistant bot answer reply stop',
    description: 'What guests write to your WhatsApp number and what the assistant answers, who needs a person, and connecting a number.',
  },
]
