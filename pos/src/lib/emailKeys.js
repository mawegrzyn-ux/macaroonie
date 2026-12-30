// The keys for typing an email address on a guest's screen: the kiosk's keyboard
// (kiosk/parts.jsx EmailKeyboard) and the customer display's (display/Sheets.jsx).

export const MAIL_ROWS = ['1234567890', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm']
export const MAIL_ENDS = ['@gmail.com', '@hotmail.com', '@outlook.com', '@icloud.com', '.com', '.co.uk']
/** The endings that fit what is typed so far. */
export const mailEnds = value => MAIL_ENDS.filter(e => (e.startsWith('@') ? !value.includes('@') : value.includes('@')))
