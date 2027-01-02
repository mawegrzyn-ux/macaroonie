// shared/loginAsks.js: what stopping or deleting a login asks first, in words:
// { question, detail, yes, no }. For the Logins page (admin/src/lib/accessAsks.js)
// and Pepper's card (api/src/ai/tools/roles.js set_login).

/** Deactivate on a person's row. */
export function deactivateAsk({ name, group }) {
  return {
    question: 'Stop ' + name + ' signing in?',
    detail: 'They can\'t sign in to ' + (group || 'this group') + ' until an owner lets them back in. Nothing they did is deleted.',
    yes: 'Yes, stop them',
    no:  'Keep their login',
  }
}

/** Delete on a person's window: the login goes, not what they did. */
export function deleteLoginAsk({ name }) {
  return {
    question: 'Delete the login of ' + name + '?',
    detail: 'They can\'t sign in any more and leave this list. To let them back you would have to invite them again. This can\'t be undone.',
    yes: 'Yes, delete it',
    no:  'Keep it',
  }
}
