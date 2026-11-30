# Cash Recon: money in that counts in the cash-up but isn't sales (gift vouchers sold)

- An income source can now be marked as not sales: Cash Recon settings, Income Sources, edit the source and turn off **Counts as sales**. Use it for money that comes into the till without being a sale, such as gift vouchers sold for cash or deposits. Its amounts still count in the cash-up, so the day balances, but they stay out of Total Income, so a voucher and the meal it later pays for are not counted as income twice.
- The day view shows **Other money in** under Total Income, with a **Not sales** tag on the source. The week grid has an Other money in row under Total Income, and the Cash Dashboard's Day balance, Week balance and Week summary show it beside Total income, as **Other money in**. The settings list tags such a source **Not sales**.
- Reports: Cash days and Cash weeks have **Other money in**; Income entries have **Counts as sales** and an **Other money in** total (Income counted is sales only now); Income sources have **Counts as sales**.
- Pepper's answers about a Cash Recon day or week, and its card for submitting a day, give **other money in** beside income, so income, other money in, takings and the variance add up, and say which source isn't sales.
- Migration 326 (`cash_income_sources.counts_as_sales`, on by default, so every existing source stays sales).
