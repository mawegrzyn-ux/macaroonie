// src/services/textProviders/index.js: who sends the texts. A provider is
// { key, label, problem(typed), check(account), send(account, message),
// readReport(account, request) }: twilio.js says what each answers. account is
// { account_id, auth_token, sender }, its token already unsealed.

import twilio from './twilio.js'

const PROVIDERS = { twilio }
export const providerOf = key => PROVIDERS[key] || null
